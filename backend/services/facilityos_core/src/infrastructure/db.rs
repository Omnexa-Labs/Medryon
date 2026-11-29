//! Tenant unit of work: one PostgreSQL transaction with the generic record repository,
//! serialization locks, receipts, audit, outbox and the erasure fence checks.

use std::collections::HashSet;

use serde_json::{json, Value};
use sqlx::postgres::{PgArgumentBuffer, PgConnection, PgPool, PgTypeInfo};
use sqlx::types::Json;
use sqlx::{Encode, Postgres, QueryBuilder, Row, Transaction, Type};

use crate::canonical::digest;
use crate::domain::records::{is_immutable, AnyRecord, Membership, Record, SqlValue};
use crate::domain::{policies::Actor, RECORD_KINDS};
use crate::error::{require, AppError, AppResult};
use crate::time::{now, Timestamp};

/// A parameter typed as PostgreSQL `json` (oid 114), the type of every JSON column.
#[derive(Debug, Clone)]
pub struct JsonParam(pub Value);

impl Type<Postgres> for JsonParam {
    fn type_info() -> PgTypeInfo {
        PgTypeInfo::with_oid(sqlx::postgres::types::Oid(114))
    }
}

impl Encode<'_, Postgres> for JsonParam {
    fn encode_by_ref(
        &self,
        buf: &mut PgArgumentBuffer,
    ) -> Result<sqlx::encode::IsNull, sqlx::error::BoxDynError> {
        serde_json::to_writer(&mut **buf, &self.0)?;
        Ok(sqlx::encode::IsNull::No)
    }
}

pub fn push_value(builder: &mut QueryBuilder<'_, Postgres>, value: SqlValue) {
    match value {
        SqlValue::Text(v) => builder.push_bind(v),
        SqlValue::Int(v) => builder.push_bind(v),
        SqlValue::Bool(v) => builder.push_bind(v),
        SqlValue::Time(v) => builder.push_bind(v),
        SqlValue::Json(v) => builder.push_bind(JsonParam(v)),
    };
}

pub fn columns<T: Record>() -> String {
    T::COLUMNS
        .iter()
        .map(|c| format!("\"{c}\""))
        .collect::<Vec<_>>()
        .join(", ")
}

pub fn select<T: Record>() -> QueryBuilder<'static, Postgres> {
    QueryBuilder::new(format!(
        "SELECT {} FROM {} WHERE TRUE",
        columns::<T>(),
        T::TABLE
    ))
}

fn check_column<T: Record>(name: &str) -> AppResult<()> {
    if T::COLUMNS.contains(&name) {
        Ok(())
    } else {
        Err(AppError::internal(format!(
            "unknown column {name} on {}",
            T::TABLE
        )))
    }
}

/// `AND col = $n` (or `IS NULL`) for each filter.
pub fn push_filters<T: Record>(
    builder: &mut QueryBuilder<'_, Postgres>,
    filters: &[(&str, SqlValue)],
) -> AppResult<()> {
    for (name, value) in filters {
        check_column::<T>(name)?;
        if value.is_null() {
            builder.push(format!(" AND \"{name}\" IS NULL"));
        } else {
            builder.push(format!(" AND \"{name}\" = "));
            push_value(builder, value.clone());
        }
    }
    Ok(())
}

// --- erasure fences -------------------------------------------------------------

/// Columns whose value names an account (`shared.erasure.SUBJECT_COLUMNS`).
pub const SUBJECT_COLUMNS: &[&str] = &[
    "user_id",
    "patient_id",
    "patient_user_id",
    "subject_patient_id",
    "subject_user_id",
    "account_id",
    "owner_id",
    "owner_user_id",
    "recipient_id",
    "recipient_user_id",
    "author_id",
    "author_user_id",
    "actor_user_id",
    "member_id",
    "member_user_id",
    "sender_id",
    "sender_user_id",
    "practitioner_user_id",
    "doctor_user_id",
    "caregiver_user_id",
    "created_by",
    "requested_by",
    "provider_user_id",
    "created_by_user_id",
    "proposed_by_user_id",
    "decided_by_user_id",
    "accessor_user_id",
    "reviewer_user_id",
    "applicant_id",
    "actor_id",
    "clinician_id",
    "referrer_id",
    "inviter_id",
    "contributor_id",
    "uploader_user_id",
    "submitted_by_user_id",
    "reviewed_by_user_id",
    "requested_by_user_id",
    "subject",
];

/// The fixed erased-account sentinel; never a caller and never newly referenced.
pub const ERASED_ACCOUNT_ID: &str = "00000000-0000-0000-0000-00000000dead";

/// `str(uuid.UUID(value))`, or None when the value is not an account id.
pub fn normal_subject(value: &str) -> Option<String> {
    uuid::Uuid::parse_str(value).ok().map(|u| u.to_string())
}

fn lock_key(subject: &str) -> String {
    format!("medapp.erasure:{subject}")
}

fn fenced(subject: Option<&str>) -> AppError {
    let _ = subject;
    AppError::Http {
        status: 401,
        detail: "account_erased",
    }
}

fn referenced() -> AppError {
    AppError::Http {
        status: 409,
        detail: "referenced_account_erased",
    }
}

/// Fence checks of one transaction, as `shared.erasure` does on guarded engines.
#[derive(Debug, Default)]
pub struct ErasureGuard {
    /// The account a request acts for (user tokens only).
    pub subject: Option<String>,
    /// An erasure session: its own writes are not checked.
    pub purge: bool,
    /// Subjects already checked under a shared lock held to the end of the transaction.
    checked: HashSet<String>,
}

/// Shared advisory lock on each subject (sorted), then the fenced ones among them.
pub async fn fenced_among(conn: &mut PgConnection, subjects: &[String]) -> AppResult<Vec<String>> {
    let mut sorted: Vec<String> = subjects.to_vec();
    sorted.sort();
    sorted.dedup();
    for subject in &sorted {
        sqlx::query("SELECT pg_advisory_xact_lock_shared(hashtext($1))")
            .bind(lock_key(subject))
            .execute(&mut *conn)
            .await?;
    }
    if sorted.is_empty() {
        return Ok(vec![]);
    }
    let rows: Vec<(String,)> = sqlx::query_as(
        "SELECT subject_id FROM erasure_fences WHERE subject_id = ANY($1) ORDER BY subject_id",
    )
    .bind(&sorted)
    .fetch_all(&mut *conn)
    .await?;
    Ok(rows.into_iter().map(|r| r.0).collect())
}

/// Caller check at the start of a transaction on behalf of an account.
pub async fn check_caller(
    conn: &mut PgConnection,
    subject: Option<&str>,
) -> AppResult<Option<String>> {
    let Some(subject) = subject.and_then(normal_subject) else {
        return Ok(None);
    };
    if subject == ERASED_ACCOUNT_ID {
        return Err(fenced(Some(&subject)));
    }
    if !fenced_among(conn, std::slice::from_ref(&subject))
        .await?
        .is_empty()
    {
        tracing::info!("erasure.fenced_caller");
        return Err(fenced(Some(&subject)));
    }
    Ok(Some(subject))
}

impl ErasureGuard {
    pub fn for_subject(subject: Option<String>) -> Self {
        ErasureGuard {
            subject,
            ..Default::default()
        }
    }

    /// Before writing rows that carry these account-referencing values.
    pub async fn check_writes(
        &mut self,
        conn: &mut PgConnection,
        values: Vec<String>,
    ) -> AppResult<()> {
        if self.purge {
            return Ok(());
        }
        let mut subjects: Vec<String> = values
            .iter()
            .filter_map(|v| normal_subject(v))
            .filter(|s| !self.checked.contains(s))
            .collect();
        if subjects.is_empty() {
            return Ok(());
        }
        if subjects.iter().any(|s| s == ERASED_ACCOUNT_ID) {
            tracing::info!("erasure.sentinel_write");
            return Err(referenced());
        }
        subjects.sort();
        subjects.dedup();
        let found = fenced_among(conn, &subjects).await?;
        if !found.is_empty() {
            tracing::info!(subjects = found.len(), "erasure.fenced_write");
            if self
                .subject
                .as_ref()
                .is_some_and(|caller| found.contains(caller))
            {
                return Err(fenced(self.subject.as_deref()));
            }
            return Err(referenced());
        }
        self.checked.extend(subjects);
        Ok(())
    }
}

fn subject_values<T: Record>(record: &T) -> Vec<String> {
    T::COLUMNS
        .iter()
        .zip(record.values())
        .filter(|(name, _)| SUBJECT_COLUMNS.contains(name))
        .filter_map(|(_, value)| value.as_text().map(str::to_string))
        .collect()
}

// --- unit of work ---------------------------------------------------------------

pub struct Uow {
    tx: Transaction<'static, Postgres>,
    pub guard: ErasureGuard,
}

impl Uow {
    /// Begin a transaction; `subject` is the calling account (fenced callers are refused).
    pub async fn begin(pool: &PgPool, subject: Option<&str>) -> AppResult<Uow> {
        let mut tx = pool.begin().await?;
        let subject = check_caller(&mut tx, subject).await?;
        Ok(Uow {
            tx,
            guard: ErasureGuard {
                subject,
                ..Default::default()
            },
        })
    }

    pub async fn commit(self) -> AppResult<()> {
        self.tx.commit().await?;
        Ok(())
    }

    pub fn conn(&mut self) -> &mut PgConnection {
        &mut self.tx
    }

    // -- generic repository --

    pub async fn try_get<T: Record>(&mut self, id: &str) -> AppResult<Option<T>> {
        let mut builder = select::<T>();
        builder.push(" AND id = ").push_bind(id.to_string());
        Ok(builder
            .build_query_as::<T>()
            .fetch_optional(&mut *self.tx)
            .await?)
    }

    pub async fn get<T: Record>(&mut self, id: &str) -> AppResult<T> {
        self.try_get(id)
            .await?
            .ok_or(AppError::rule("resource_unavailable", 404))
    }

    pub async fn find<T: Record>(&mut self, filters: &[(&str, SqlValue)]) -> AppResult<Vec<T>> {
        let mut builder = select::<T>();
        push_filters::<T>(&mut builder, filters)?;
        builder.push(" ORDER BY id");
        Ok(builder
            .build_query_as::<T>()
            .fetch_all(&mut *self.tx)
            .await?)
    }

    pub async fn exists<T: Record>(&mut self, filters: &[(&str, SqlValue)]) -> AppResult<bool> {
        let mut builder = QueryBuilder::new(format!(
            "SELECT EXISTS (SELECT 1 FROM {} WHERE TRUE",
            T::TABLE
        ));
        push_filters::<T>(&mut builder, filters)?;
        builder.push(")");
        Ok(builder
            .build_query_scalar::<bool>()
            .fetch_one(&mut *self.tx)
            .await?)
    }

    /// Ordered by id, after an id cursor.
    pub async fn page<T: Record>(
        &mut self,
        filters: &[(&str, SqlValue)],
        after: Option<&str>,
        limit: i64,
    ) -> AppResult<Vec<T>> {
        let mut builder = select::<T>();
        push_filters::<T>(&mut builder, filters)?;
        if let Some(after) = after {
            builder.push(" AND id > ").push_bind(after.to_string());
        }
        builder.push(" ORDER BY id LIMIT ").push_bind(limit);
        Ok(builder
            .build_query_as::<T>()
            .fetch_all(&mut *self.tx)
            .await?)
    }

    pub async fn count<T: Record>(&mut self, filters: &[(&str, SqlValue)]) -> AppResult<i64> {
        let mut builder =
            QueryBuilder::new(format!("SELECT count(*) FROM {} WHERE TRUE", T::TABLE));
        push_filters::<T>(&mut builder, filters)?;
        Ok(builder
            .build_query_scalar::<i64>()
            .fetch_one(&mut *self.tx)
            .await?)
    }

    /// `save(record, new=True)`.
    pub async fn insert<T: Record>(&mut self, record: &T) -> AppResult<()> {
        self.guard
            .check_writes(&mut self.tx, subject_values(record))
            .await?;
        let mut builder = QueryBuilder::new(format!(
            "INSERT INTO {} ({}) VALUES (",
            T::TABLE,
            columns::<T>()
        ));
        let mut separated = false;
        for value in record.values() {
            if separated {
                builder.push(", ");
            }
            separated = true;
            push_value(&mut builder, value);
        }
        builder.push(")");
        builder.build().execute(&mut *self.tx).await?;
        Ok(())
    }

    /// `save(record)`: compare-and-set on the previous version. The caller has already
    /// incremented `version`. Immutable evidence is refused.
    pub async fn update<T: Record>(&mut self, record: &T) -> AppResult<()> {
        if is_immutable(T::KIND) {
            return Err(AppError::rule("immutable_clinical_record", 409));
        }
        let mut builder = QueryBuilder::new(format!("UPDATE {} SET ", T::TABLE));
        for (index, (name, value)) in T::COLUMNS.iter().zip(record.values()).enumerate() {
            if index > 0 {
                builder.push(", ");
            }
            builder.push(format!("\"{name}\" = "));
            push_value(&mut builder, value);
        }
        builder
            .push(" WHERE id = ")
            .push_bind(record.id().to_string());
        builder
            .push(" AND version = ")
            .push_bind(record.version() - 1);
        let changed = builder
            .build()
            .execute(&mut *self.tx)
            .await?
            .rows_affected();
        require(changed == 1, "version_conflict", 412)
    }

    /// Increment the version and save (`Context.change`).
    pub async fn change<T: Record>(&mut self, record: &mut T) -> AppResult<()> {
        *record.version_mut() += 1;
        self.update(record).await
    }

    /// Delete mutable rows (never clinical evidence: immutable kinds refuse).
    pub async fn delete<T: Record>(&mut self, filters: &[(&str, SqlValue)]) -> AppResult<u64> {
        if is_immutable(T::KIND) {
            return Err(AppError::rule("immutable_clinical_record", 409));
        }
        let mut builder = QueryBuilder::new(format!("DELETE FROM {} WHERE TRUE", T::TABLE));
        push_filters::<T>(&mut builder, filters)?;
        Ok(builder
            .build()
            .execute(&mut *self.tx)
            .await?
            .rows_affected())
    }

    /// Load a record by its kind name (registration targets, operation lookup).
    pub async fn get_any(&mut self, kind: &str, id: &str) -> AppResult<AnyRecord> {
        crate::dispatch_kind!(kind, T => {
            let record: T = self.get(id).await?;
            Ok(AnyRecord::of(&record))
        }, _ => Err(AppError::rule("resource_unavailable", 404)))
    }

    // -- serialization locks --

    pub async fn check_authority(&mut self, actor: &Actor) -> AppResult<()> {
        let row: Option<(i32, bool)> =
            sqlx::query_as("SELECT epoch, active FROM fos_authority WHERE id = $1 FOR SHARE")
                .bind(&actor.authority_id)
                .fetch_optional(&mut *self.tx)
                .await?;
        require(
            row.is_some_and(|(epoch, active)| active && epoch == actor.epoch),
            "authority_changed",
            409,
        )
    }

    pub async fn authority_epoch(&mut self, authority_id: &str) -> AppResult<Option<i32>> {
        let row: Option<(i32, bool)> =
            sqlx::query_as("SELECT epoch, active FROM fos_authority WHERE id = $1")
                .bind(authority_id)
                .fetch_optional(&mut *self.tx)
                .await?;
        Ok(row.filter(|(_, active)| *active).map(|(epoch, _)| epoch))
    }

    pub async fn heartbeat(&mut self, component: &str) -> AppResult<Option<Timestamp>> {
        Ok(
            sqlx::query_scalar("SELECT beat_at FROM fos_heartbeat WHERE component = $1")
                .bind(component)
                .fetch_optional(&mut *self.tx)
                .await?,
        )
    }

    /// Configuration/lifecycle work is exclusive; clinical reads/commands share the lock.
    pub async fn lock_facility(&mut self, facility_id: &str, exclusive: bool) -> AppResult<()> {
        let mode = if exclusive { "FOR UPDATE" } else { "FOR SHARE" };
        let row: Option<String> = sqlx::query_scalar(&format!(
            "SELECT id FROM fos_facility WHERE id = $1 AND facility_id = $1 {mode}"
        ))
        .bind(facility_id)
        .fetch_optional(&mut *self.tx)
        .await?;
        require(row.is_some(), "facility_setup_required", 409)
    }

    pub async fn lock_row(&mut self, kind: &str, id: &str) -> AppResult<()> {
        if !RECORD_KINDS.contains(&kind) {
            return Err(AppError::internal(format!("unknown record kind {kind}")));
        }
        let row: Option<String> = sqlx::query_scalar(&format!(
            "SELECT id FROM fos_{kind} WHERE id = $1 FOR UPDATE"
        ))
        .bind(id)
        .fetch_optional(&mut *self.tx)
        .await?;
        require(row.is_some(), "resource_unavailable", 404)
    }

    pub async fn lock_patient(&mut self, patient_id: &str, facility_id: &str) -> AppResult<()> {
        let row: Option<String> = sqlx::query_scalar(
            "SELECT id FROM fos_patient WHERE id = $1 AND facility_id = $2 FOR UPDATE",
        )
        .bind(patient_id)
        .bind(facility_id)
        .fetch_optional(&mut *self.tx)
        .await?;
        require(row.is_some(), "resource_unavailable", 404)
    }

    /// Deterministic lock ordering prevents crossed handoff/assignment deadlocks.
    pub async fn lock_memberships(&mut self, ids: &[String]) -> AppResult<()> {
        for id in ids {
            sqlx::query("SELECT id FROM fos_membership WHERE id = $1 FOR UPDATE")
                .bind(id)
                .execute(&mut *self.tx)
                .await?;
        }
        Ok(())
    }

    /// Fence an erased account in this store first in the purge's transaction.
    pub async fn fence_subject(
        &mut self,
        subject: &str,
        request_id: Option<&str>,
    ) -> AppResult<bool> {
        fence_subject(&mut self.tx, subject, request_id)
            .await
            .inspect(|_| self.guard.purge = true)
    }

    /// Whether `subject` is erased here (takes the shared lock first).
    pub async fn is_erased(&mut self, subject: &str) -> AppResult<bool> {
        let Some(normal) = normal_subject(subject) else {
            return Ok(false);
        };
        Ok(!fenced_among(&mut self.tx, &[normal]).await?.is_empty())
    }

    // -- receipts, audit and outbox --

    pub async fn receipt(
        &mut self,
        actor: &Actor,
        action: &str,
        key: &str,
    ) -> AppResult<Option<(String, Value)>> {
        let row = sqlx::query(
            "SELECT facility_id, membership_id, payload_hash, response FROM fos_receipt \
             WHERE authority_id = $1 AND actor = $2 AND action = $3 AND key = $4 LIMIT 1",
        )
        .bind(&actor.authority_id)
        .bind(&actor.subject)
        .bind(action)
        .bind(key)
        .fetch_optional(&mut *self.tx)
        .await?;
        let Some(row) = row else { return Ok(None) };
        let facility: String = row.try_get("facility_id")?;
        let membership: String = row.try_get("membership_id")?;
        require(
            facility == actor.facility_id && membership == actor.membership_id,
            "resource_unavailable",
            404,
        )?;
        let response: Json<Value> = row.try_get("response")?;
        Ok(Some((row.try_get("payload_hash")?, response.0)))
    }

    /// Receipt, audit entry and outbox envelope for a committed effect.
    pub async fn commit_effect(
        &mut self,
        actor: &Actor,
        action: &str,
        key: &str,
        payload_hash: &str,
        record: &AnyRecord,
        at: Timestamp,
    ) -> AppResult<Value> {
        let operation_id = crate::domain::records::identifier();
        let patient_id = record.patient_id().map(str::to_string);
        let response = json!({
            "operation_id": operation_id,
            "state": "committed",
            "resource": record.public(),
            "authority": {"id": actor.authority_id, "epoch": actor.epoch},
            "delivery": {"events": "pending", "medapp": "not_enabled"},
        });
        self.guard
            .check_writes(&mut self.tx, patient_id.iter().cloned().collect())
            .await?;
        sqlx::query(
            "INSERT INTO fos_receipt (id, authority_id, actor, membership_id, facility_id, action, key, payload_hash, patient_id, response, created_at) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
        )
        .bind(&operation_id)
        .bind(&actor.authority_id)
        .bind(&actor.subject)
        .bind(&actor.membership_id)
        .bind(&actor.facility_id)
        .bind(action)
        .bind(key)
        .bind(payload_hash)
        .bind(&patient_id)
        .bind(JsonParam(response.clone()))
        .bind(at)
        .execute(&mut *self.tx)
        .await?;
        sqlx::query(
            "INSERT INTO fos_audit (id, operation_id, actor, membership_id, facility_id, patient_id, action, resource_id, resource_version, payload_hash, at) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)",
        )
        .bind(crate::domain::records::identifier())
        .bind(&operation_id)
        .bind(&actor.subject)
        .bind(&actor.membership_id)
        .bind(&actor.facility_id)
        .bind(&patient_id)
        .bind(action)
        .bind(record.id())
        .bind(record.version())
        .bind(payload_hash)
        .bind(at)
        .execute(&mut *self.tx)
        .await?;
        let event_id = crate::domain::records::identifier();
        // Minimal provenance envelope, not the full chart or signature challenge.
        let envelope = json!({
            "specversion": "1.0",
            "id": event_id,
            "type": format!("medapp.facilityos.{action}.v1"),
            "source": actor.authority_id,
            "subject": format!("{}/{}", record.kind, record.id()),
            "time": at.isoformat(),
            "data": {
                "operation_id": operation_id,
                "facility_id": actor.facility_id,
                "patient_id": patient_id,
                "resource_type": record.kind,
                "resource_id": record.id(),
                "resource_version": record.version(),
                "authority_epoch": actor.epoch,
            },
        });
        sqlx::query(
            "INSERT INTO fos_outbox (id, envelope, created_at, next_attempt_at, attempts) VALUES ($1, $2, $3, $3, 0)",
        )
        .bind(&event_id)
        .bind(JsonParam(envelope))
        .bind(at)
        .execute(&mut *self.tx)
        .await?;
        Ok(response)
    }

    /// A committed operation of this actor (never an access grant by itself).
    pub async fn operation(
        &mut self,
        actor: &Actor,
        operation_id: &str,
    ) -> AppResult<(String, Option<String>, Value)> {
        let row = sqlx::query(
            "SELECT authority_id, actor, facility_id, membership_id, action, patient_id, response FROM fos_receipt WHERE id = $1",
        )
        .bind(operation_id)
        .fetch_optional(&mut *self.tx)
        .await?;
        let Some(row) = row else {
            return Err(AppError::rule("resource_unavailable", 404));
        };
        let owned = row.try_get::<String, _>("authority_id")? == actor.authority_id
            && row.try_get::<String, _>("actor")? == actor.subject
            && row.try_get::<String, _>("facility_id")? == actor.facility_id
            && row.try_get::<String, _>("membership_id")? == actor.membership_id;
        require(owned, "resource_unavailable", 404)?;
        let response: Json<Value> = row.try_get("response")?;
        Ok((
            row.try_get("action")?,
            row.try_get("patient_id")?,
            response.0,
        ))
    }

    /// Every read is audited with its purpose; returns the audit entry id.
    pub async fn audit_read(
        &mut self,
        actor: &Actor,
        action: &str,
        resource_id: &str,
        version: i32,
        patient_id: Option<&str>,
    ) -> AppResult<String> {
        let id = crate::domain::records::identifier();
        let hash =
            digest(&json!({"resource": resource_id, "version": version, "purpose": actor.purpose}));
        self.guard
            .check_writes(
                &mut self.tx,
                patient_id.iter().map(|p| p.to_string()).collect(),
            )
            .await?;
        sqlx::query(
            "INSERT INTO fos_audit (id, operation_id, actor, membership_id, facility_id, patient_id, action, resource_id, resource_version, payload_hash, at) \
             VALUES ($1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)",
        )
        .bind(&id)
        .bind(&actor.subject)
        .bind(&actor.membership_id)
        .bind(&actor.facility_id)
        .bind(patient_id)
        .bind(format!("query.{action}"))
        .bind(resource_id)
        .bind(version)
        .bind(hash)
        .bind(now())
        .execute(&mut *self.tx)
        .await?;
        Ok(id)
    }

    pub async fn membership(&mut self, id: &str) -> AppResult<Membership> {
        self.get::<Membership>(id).await
    }
}

/// Erase-side: exclusive advisory lock, then the fence row (idempotent).
pub async fn fence_subject(
    conn: &mut PgConnection,
    subject: &str,
    request_id: Option<&str>,
) -> AppResult<bool> {
    let normal = normal_subject(subject).ok_or(AppError::rule("invalid_subject", 422))?;
    if normal == ERASED_ACCOUNT_ID {
        return Err(AppError::rule("invalid_subject", 422));
    }
    sqlx::query("SELECT pg_advisory_xact_lock(hashtext($1))")
        .bind(lock_key(&normal))
        .execute(&mut *conn)
        .await?;
    let held: Option<String> =
        sqlx::query_scalar("SELECT subject_id FROM erasure_fences WHERE subject_id = $1")
            .bind(&normal)
            .fetch_optional(&mut *conn)
            .await?;
    if held.is_some() {
        return Ok(false);
    }
    sqlx::query(
        "INSERT INTO erasure_fences (subject_id, request_id, fenced_at) VALUES ($1, $2, $3)",
    )
    .bind(&normal)
    .bind(request_id)
    .bind(now())
    .execute(&mut *conn)
    .await?;
    Ok(true)
}
