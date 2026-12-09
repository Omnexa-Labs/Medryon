//! Ordered pages, searches and projections over the tenant store.

use std::collections::BTreeSet;

use serde_json::Value;
use sqlx::{Postgres, QueryBuilder};

use super::db::{select, Uow};
use crate::domain::administration::*;
use crate::domain::chart::*;
use crate::domain::escalation::*;
use crate::domain::frontdoor::*;
use crate::domain::orders::*;
use crate::domain::records::*;
use crate::domain::scheduling::*;
use crate::error::{AppError, AppResult};
use crate::time::Timestamp;

/// Visits a member may see (`SqlRepository.visit_visibility`); columns are `fos_visit`'s.
pub fn push_visit_visibility(builder: &mut QueryBuilder<'_, Postgres>, member: &Membership) {
    match member.role.as_str() {
        "registrar" => {
            builder
                .push(" AND facility_id = ")
                .push_bind(member.facility_id.clone());
        }
        "nurse" => {
            builder
                .push(" AND status IN ('registered', 'active') AND service = ")
                .push_bind(member.service.clone());
        }
        _ => {
            let open_orders = OPEN_ORDER
                .iter()
                .map(|s| format!("'{s}'"))
                .collect::<Vec<_>>()
                .join(", ");
            let open_reviews = OPEN_REVIEW
                .iter()
                .map(|s| format!("'{s}'"))
                .collect::<Vec<_>>()
                .join(", ");
            builder.push(" AND (id IN (SELECT visit_id FROM fos_scope WHERE holder_id = ");
            builder.push_bind(member.id.clone());
            builder.push(
                " AND ended_at IS NULL) OR id IN (SELECT visit_id FROM fos_task WHERE owner_id = ",
            );
            builder.push_bind(member.id.clone());
            builder.push(" AND status <> 'completed')");
            // Pending orders and unreviewed results keep their owner's access like open tasks do.
            builder.push(" OR id IN (SELECT visit_id FROM fos_order WHERE owner_id = ");
            builder.push_bind(member.id.clone());
            builder.push(format!(" AND status IN ({open_orders}))"));
            builder.push(" OR id IN (SELECT visit_id FROM fos_result_review WHERE owner_id = ");
            builder.push_bind(member.id.clone());
            builder.push(format!(" AND status IN ({open_reviews})))"));
        }
    }
}

fn push_visible_patients(builder: &mut QueryBuilder<'_, Postgres>, member: &Membership) {
    if member.role != "registrar" {
        builder.push(" AND id IN (SELECT patient_id FROM fos_visit WHERE facility_id = ");
        builder.push_bind(member.facility_id.clone());
        push_visit_visibility(builder, member);
        builder.push(")");
    }
}

fn like(value: &str) -> String {
    let escaped = value
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

fn push_pairs(builder: &mut QueryBuilder<'_, Postgres>, pairs: &BTreeSet<IdentifierKey>) {
    builder.push("(");
    for (index, (system, normalized)) in pairs.iter().enumerate() {
        if index > 0 {
            builder.push(", ");
        }
        builder
            .push("(")
            .push_bind(system.clone())
            .push(", ")
            .push_bind(normalized.clone())
            .push(")");
    }
    builder.push(")");
}

fn push_holders(
    builder: &mut QueryBuilder<'_, Postgres>,
    facility_id: &str,
    pairs: &BTreeSet<IdentifierKey>,
) {
    builder.push("id IN (SELECT patient_id FROM fos_patient_identifier WHERE facility_id = ");
    builder.push_bind(facility_id.to_string());
    builder.push(" AND status = 'active' AND (system, normalized) IN ");
    push_pairs(builder, pairs);
    builder.push(")");
}

pub type EscalationCount = (String, i64, i64, Option<Timestamp>, i64, i64);

impl Uow {
    pub async fn patient_page(
        &mut self,
        member: &Membership,
        after: Option<&str>,
        limit: i64,
    ) -> AppResult<Vec<Patient>> {
        let mut builder = select::<Patient>();
        builder
            .push(" AND facility_id = ")
            .push_bind(member.facility_id.clone());
        push_visible_patients(&mut builder, member);
        if let Some(after) = after {
            builder.push(" AND id > ").push_bind(after.to_string());
        }
        builder.push(" ORDER BY id LIMIT ").push_bind(limit);
        Ok(builder.build_query_as().fetch_all(self.conn()).await?)
    }

    /// Same visibility as the directory; a search never widens a care scope.
    pub async fn patient_search(
        &mut self,
        member: &Membership,
        tokens: &[String],
        mrn: &str,
        identifiers: &[String],
        after: Option<&str>,
        limit: i64,
    ) -> AppResult<Vec<Patient>> {
        let mut builder = select::<Patient>();
        builder
            .push(" AND facility_id = ")
            .push_bind(member.facility_id.clone());
        builder
            .push(" AND (lower(mrn) LIKE ")
            .push_bind(like(mrn))
            .push(" ESCAPE '\\'");
        builder
            .push(" OR id IN (SELECT patient_id FROM fos_patient_identifier WHERE facility_id = ");
        builder.push_bind(member.facility_id.clone());
        builder
            .push(" AND status = 'active' AND normalized = ANY(")
            .push_bind(identifiers.to_vec())
            .push("))");
        if !tokens.is_empty() {
            builder.push(" OR (TRUE");
            for token in tokens {
                builder
                    .push(" AND name_key LIKE ")
                    .push_bind(like(token))
                    .push(" ESCAPE '\\'");
            }
            builder.push(")");
        }
        builder.push(")");
        push_visible_patients(&mut builder, member);
        if let Some(after) = after {
            builder.push(" AND id > ").push_bind(after.to_string());
        }
        builder.push(" ORDER BY id LIMIT ").push_bind(limit);
        Ok(builder.build_query_as().fetch_all(self.conn()).await?)
    }

    /// Rows that each carry a match reason, so the limit never hides a candidate.
    pub async fn patient_candidates(
        &mut self,
        facility_id: &str,
        name_key: &str,
        date_of_birth: Option<&str>,
        strong: &BTreeSet<IdentifierKey>,
        phones: &BTreeSet<IdentifierKey>,
        limit: i64,
    ) -> AppResult<Vec<Patient>> {
        if strong.is_empty() && name_key.is_empty() {
            return Ok(vec![]);
        }
        let mut builder = select::<Patient>();
        builder
            .push(" AND facility_id = ")
            .push_bind(facility_id.to_string())
            .push(" AND (FALSE");
        if !strong.is_empty() {
            builder.push(" OR ");
            push_holders(&mut builder, facility_id, strong);
        }
        if !name_key.is_empty() {
            builder
                .push(" OR (name_key = ")
                .push_bind(name_key.to_string())
                .push(" AND (");
            match date_of_birth.filter(|d| !d.is_empty()) {
                Some(born) => {
                    builder
                        .push("date_of_birth IS NULL OR date_of_birth = ")
                        .push_bind(born.to_string());
                }
                None => {
                    builder.push("name_key = ").push_bind(name_key.to_string());
                }
            }
            if !phones.is_empty() {
                builder.push(" OR ");
                push_holders(&mut builder, facility_id, phones);
            }
            builder.push("))");
        }
        builder.push(") ORDER BY id LIMIT ").push_bind(limit);
        Ok(builder.build_query_as().fetch_all(self.conn()).await?)
    }

    pub async fn identity_reviews(
        &mut self,
        patient_id: &str,
        facility_id: &str,
    ) -> AppResult<Vec<IdentityReview>> {
        let mut builder = select::<IdentityReview>();
        builder
            .push(" AND facility_id = ")
            .push_bind(facility_id.to_string());
        builder
            .push(" AND (patient_id = ")
            .push_bind(patient_id.to_string());
        builder
            .push(" OR candidate_id = ")
            .push_bind(patient_id.to_string());
        builder.push(") ORDER BY opened_at, id");
        Ok(builder.build_query_as().fetch_all(self.conn()).await?)
    }

    /// Waiting arrivals by priority, then arrival; stable under equal timestamps.
    pub async fn queue_page(
        &mut self,
        facility_id: &str,
        service: Option<&str>,
        after: Option<(i32, Timestamp, String)>,
        limit: i64,
    ) -> AppResult<Vec<Visit>> {
        let mut builder = select::<Visit>();
        builder
            .push(" AND facility_id = ")
            .push_bind(facility_id.to_string())
            .push(" AND status = 'registered'");
        if let Some(service) = service {
            builder
                .push(" AND service = ")
                .push_bind(service.to_string());
        }
        if let Some((priority, at, id)) = after {
            builder
                .push(" AND (queue_priority, registered_at, id) > (")
                .push_bind(priority);
            builder
                .push(", ")
                .push_bind(at)
                .push(", ")
                .push_bind(id)
                .push(")");
        }
        builder
            .push(" ORDER BY queue_priority, registered_at, id LIMIT ")
            .push_bind(limit);
        Ok(builder.build_query_as().fetch_all(self.conn()).await?)
    }

    /// Authorized visits, newest first; the cursor follows the same order.
    pub async fn recent_visits(
        &mut self,
        member: &Membership,
        patient_id: &str,
        after: Option<(Timestamp, String)>,
        limit: i64,
    ) -> AppResult<Vec<Visit>> {
        let mut builder = select::<Visit>();
        builder
            .push(" AND facility_id = ")
            .push_bind(member.facility_id.clone());
        builder
            .push(" AND patient_id = ")
            .push_bind(patient_id.to_string());
        push_visit_visibility(&mut builder, member);
        if let Some((at, id)) = after {
            builder
                .push(" AND (registered_at, id) < (")
                .push_bind(at)
                .push(", ")
                .push_bind(id)
                .push(")");
        }
        builder
            .push(" ORDER BY registered_at DESC, id DESC LIMIT ")
            .push_bind(limit);
        Ok(builder.build_query_as().fetch_all(self.conn()).await?)
    }

    pub async fn accessible_visits(
        &mut self,
        member: &Membership,
        patient_id: &str,
        limit: Option<i64>,
        visit_id: Option<&str>,
    ) -> AppResult<Vec<Visit>> {
        let mut builder = select::<Visit>();
        builder
            .push(" AND facility_id = ")
            .push_bind(member.facility_id.clone());
        builder
            .push(" AND patient_id = ")
            .push_bind(patient_id.to_string());
        push_visit_visibility(&mut builder, member);
        if let Some(visit_id) = visit_id {
            builder.push(" AND id = ").push_bind(visit_id.to_string());
        }
        builder.push(" ORDER BY id");
        if let Some(limit) = limit {
            builder.push(" LIMIT ").push_bind(limit);
        }
        Ok(builder.build_query_as().fetch_all(self.conn()).await?)
    }

    /// On-duty clinicians by identifier; current eligibility is decided by the caller.
    pub async fn roster_page(
        &mut self,
        facility_id: &str,
        service: Option<&str>,
        after: Option<&str>,
        limit: i64,
    ) -> AppResult<Vec<Membership>> {
        let mut builder = select::<Membership>();
        builder
            .push(" AND facility_id = ")
            .push_bind(facility_id.to_string());
        builder.push(" AND role = 'clinician' AND active IS TRUE AND on_duty IS TRUE");
        if let Some(service) = service {
            builder
                .push(" AND service = ")
                .push_bind(service.to_string());
        }
        if let Some(after) = after {
            builder.push(" AND id > ").push_bind(after.to_string());
        }
        builder.push(" ORDER BY id LIMIT ").push_bind(limit);
        Ok(builder.build_query_as().fetch_all(self.conn()).await?)
    }

    /// Visits a clinician is currently responsible for; completed visits do not count.
    pub async fn active_load(&mut self, member_id: &str) -> AppResult<i64> {
        Ok(sqlx::query_scalar(
            "SELECT count(*) FROM fos_scope JOIN fos_visit ON fos_visit.id = fos_scope.visit_id \
             WHERE fos_scope.holder_id = $1 AND fos_scope.ended_at IS NULL AND fos_visit.status = 'active'",
        )
        .bind(member_id)
        .fetch_one(self.conn())
        .await?)
    }

    pub async fn session_page(
        &mut self,
        facility_id: &str,
        service: Option<&str>,
        starting: Timestamp,
        after: Option<(Timestamp, String)>,
        limit: i64,
    ) -> AppResult<Vec<ClinicSession>> {
        let mut builder = select::<ClinicSession>();
        builder
            .push(" AND facility_id = ")
            .push_bind(facility_id.to_string());
        builder.push(" AND ends_at >= ").push_bind(starting);
        if let Some(service) = service {
            builder
                .push(" AND service = ")
                .push_bind(service.to_string());
        }
        if let Some((at, id)) = after {
            builder
                .push(" AND (starts_at, id) > (")
                .push_bind(at)
                .push(", ")
                .push_bind(id)
                .push(")");
        }
        builder
            .push(" ORDER BY starts_at, id LIMIT ")
            .push_bind(limit);
        Ok(builder.build_query_as().fetch_all(self.conn()).await?)
    }

    /// Open escalations of one service, longest overdue first.
    pub async fn escalation_page(
        &mut self,
        facility_id: &str,
        service: &str,
        after: Option<(Timestamp, String)>,
        limit: i64,
    ) -> AppResult<Vec<Escalation>> {
        let mut builder = select::<Escalation>();
        builder
            .push(" AND facility_id = ")
            .push_bind(facility_id.to_string());
        builder
            .push(" AND service = ")
            .push_bind(service.to_string())
            .push(" AND status = 'open'");
        if let Some((at, id)) = after {
            builder
                .push(" AND (due_at, id) > (")
                .push_bind(at)
                .push(", ")
                .push_bind(id)
                .push(")");
        }
        builder.push(" ORDER BY due_at, id LIMIT ").push_bind(limit);
        Ok(builder.build_query_as().fetch_all(self.conn()).await?)
    }

    /// Open orders oldest first, or reported orders newest first.
    pub async fn lab_page(
        &mut self,
        facility_id: &str,
        service: &str,
        after: Option<(Timestamp, String)>,
        limit: i64,
        reported: bool,
    ) -> AppResult<Vec<Order>> {
        let mut builder = select::<Order>();
        builder
            .push(" AND facility_id = ")
            .push_bind(facility_id.to_string());
        builder
            .push(" AND performing_service = ")
            .push_bind(service.to_string());
        if reported {
            builder.push(" AND status = 'reported'");
        } else {
            builder.push(" AND status IN ('collected', 'in_progress', 'requested')");
        }
        if let Some((at, id)) = after {
            let op = if reported { "<" } else { ">" };
            builder
                .push(format!(" AND (requested_at, id) {op} ("))
                .push_bind(at)
                .push(", ")
                .push_bind(id)
                .push(")");
        }
        if reported {
            builder.push(" ORDER BY requested_at DESC, id DESC LIMIT ");
        } else {
            builder.push(" ORDER BY requested_at, id LIMIT ");
        }
        builder.push_bind(limit);
        Ok(builder.build_query_as().fetch_all(self.conn()).await?)
    }

    pub async fn review_page(
        &mut self,
        owner_id: &str,
        after: Option<&str>,
        limit: i64,
    ) -> AppResult<Vec<ResultReview>> {
        let mut builder = select::<ResultReview>();
        builder
            .push(" AND owner_id = ")
            .push_bind(owner_id.to_string());
        builder.push(" AND status IN ('acknowledged', 'open')");
        if let Some(after) = after {
            builder.push(" AND id > ").push_bind(after.to_string());
        }
        builder.push(" ORDER BY id LIMIT ").push_bind(limit);
        Ok(builder.build_query_as().fetch_all(self.conn()).await?)
    }

    /// A member's notices, newest first.
    pub async fn notification_page(
        &mut self,
        recipient_id: &str,
        unread: bool,
        after: Option<(Timestamp, String)>,
        limit: i64,
    ) -> AppResult<Vec<Notification>> {
        let mut builder = select::<Notification>();
        builder
            .push(" AND recipient_id = ")
            .push_bind(recipient_id.to_string());
        if unread {
            builder.push(" AND read_at IS NULL");
        }
        if let Some((at, id)) = after {
            builder
                .push(" AND (created_at, id) < (")
                .push_bind(at)
                .push(", ")
                .push_bind(id)
                .push(")");
        }
        builder
            .push(" ORDER BY created_at DESC, id DESC LIMIT ")
            .push_bind(limit);
        Ok(builder.build_query_as().fetch_all(self.conn()).await?)
    }

    pub async fn escalation_counts(
        &mut self,
        facility_id: &str,
    ) -> AppResult<Vec<EscalationCount>> {
        Ok(sqlx::query_as(
            "SELECT service, count(*), count(acknowledged_at), min(due_at), \
             count(*) FILTER (WHERE level = 2), count(*) FILTER (WHERE level = 2 AND escalated_to IS NULL) \
             FROM fos_escalation WHERE facility_id = $1 AND status = 'open' GROUP BY service ORDER BY service",
        )
        .bind(facility_id)
        .fetch_all(self.conn())
        .await?)
    }

    pub async fn work_page(
        &mut self,
        member: &Membership,
        after: Option<&str>,
        limit: i64,
    ) -> AppResult<Vec<Task>> {
        let mut builder = select::<Task>();
        builder
            .push(" AND facility_id = ")
            .push_bind(member.facility_id.clone());
        builder
            .push(" AND owner_id = ")
            .push_bind(member.id.clone())
            .push(" AND status <> 'completed'");
        if let Some(after) = after {
            builder.push(" AND id > ").push_bind(after.to_string());
        }
        builder.push(" ORDER BY id LIMIT ").push_bind(limit);
        Ok(builder.build_query_as().fetch_all(self.conn()).await?)
    }

    pub async fn outgoing_handoffs(&mut self, member: &Membership) -> AppResult<Vec<Handoff>> {
        let mut builder = select::<Handoff>();
        builder.push(" AND facility_id = ").push_bind(member.facility_id.clone())
            .push(" AND sender_id = ").push_bind(member.id.clone())
            .push(" AND status IN ('offered', 'declined') AND scope_id IN (SELECT id FROM fos_scope WHERE holder_id = ")
            .push_bind(member.id.clone()).push(" AND ended_at IS NULL) ORDER BY id");
        Ok(builder.build_query_as().fetch_all(self.conn()).await?)
    }

    /// Current (unsuperseded) facts of one record, oldest first.
    pub async fn fact_heads(
        &mut self,
        kind: &str,
        patient_id: &str,
        facility_id: &str,
        limit: i64,
    ) -> AppResult<Vec<FactHead>> {
        macro_rules! heads {
            ($T:ty) => {{
                let mut builder = select::<$T>();
                builder.push(" AND patient_id = ").push_bind(patient_id.to_string());
                builder.push(" AND facility_id = ").push_bind(facility_id.to_string());
                builder.push(format!(
                    " AND NOT EXISTS (SELECT 1 FROM fos_{kind} successor WHERE successor.amends_id = fos_{kind}.id)"
                ));
                builder.push(" ORDER BY recorded_at, id LIMIT ").push_bind(limit);
                let rows: Vec<$T> = builder.build_query_as().fetch_all(self.conn()).await?;
                rows.iter()
                    .map(|r| FactHead {
                        id: r.id.clone(),
                        patient_id: r.patient_id.clone(),
                        recorded_at: r.recorded_at,
                        certainty: r.certainty.clone(),
                        status: r.status.clone(),
                        label: r.label.clone(),
                        public: public(r),
                    })
                    .collect()
            }};
        }
        Ok(match kind {
            "allergy" => heads!(Allergy),
            "medication" => heads!(Medication),
            "history" => heads!(History),
            "condition" => heads!(Condition),
            _ => return Err(AppError::rule("resource_unavailable", 404)),
        })
    }

    pub async fn fact_history(
        &mut self,
        kind: &str,
        root_id: &str,
        patient_id: &str,
        facility_id: &str,
        after: i64,
        limit: i64,
    ) -> AppResult<Vec<(i32, Value)>> {
        macro_rules! history {
            ($T:ty) => {{
                let mut builder = select::<$T>();
                builder
                    .push(" AND root_id = ")
                    .push_bind(root_id.to_string());
                builder
                    .push(" AND patient_id = ")
                    .push_bind(patient_id.to_string());
                builder
                    .push(" AND facility_id = ")
                    .push_bind(facility_id.to_string());
                builder.push(" AND revision > ").push_bind(after);
                builder.push(" ORDER BY revision LIMIT ").push_bind(limit);
                let rows: Vec<$T> = builder.build_query_as().fetch_all(self.conn()).await?;
                rows.iter().map(|r| (r.revision, public(r))).collect()
            }};
        }
        Ok(match kind {
            "allergy" => history!(Allergy),
            "medication" => history!(Medication),
            "history" => history!(History),
            "condition" => history!(Condition),
            _ => return Err(AppError::rule("resource_unavailable", 404)),
        })
    }

    /// The latest review per visit and section.
    pub async fn chart_reviews(
        &mut self,
        patient_id: &str,
        facility_id: &str,
        visit_ids: &[String],
    ) -> AppResult<Vec<ChartReview>> {
        let mut builder = select::<ChartReview>();
        builder.push(
            " AND id IN (SELECT id FROM (SELECT id, row_number() OVER (PARTITION BY visit_id, section \
             ORDER BY recorded_at DESC, id DESC) AS position FROM fos_chart_review WHERE patient_id = ",
        );
        builder.push_bind(patient_id.to_string());
        builder
            .push(" AND facility_id = ")
            .push_bind(facility_id.to_string());
        builder
            .push(" AND visit_id = ANY(")
            .push_bind(visit_ids.to_vec())
            .push(")) ranked WHERE position = 1)");
        builder.push(" ORDER BY id");
        Ok(builder.build_query_as().fetch_all(self.conn()).await?)
    }

    /// Several records by id in one round trip (list projections).
    pub async fn get_many<T: Record>(
        &mut self,
        ids: &[String],
    ) -> AppResult<std::collections::HashMap<String, T>> {
        if ids.is_empty() {
            return Ok(Default::default());
        }
        let mut builder = select::<T>();
        builder
            .push(" AND id = ANY(")
            .push_bind(ids.to_vec())
            .push(")");
        let rows: Vec<T> = builder.build_query_as().fetch_all(self.conn()).await?;
        Ok(rows.into_iter().map(|r| (r.id().to_string(), r)).collect())
    }

    /// Facility services as configured (used by many workflows).
    pub async fn services_by_code(
        &mut self,
        facility_id: &str,
        code: &str,
        active_only: bool,
    ) -> AppResult<Vec<Service>> {
        let mut filters = vec![
            ("facility_id", facility_id.to_sql()),
            ("code", code.to_sql()),
        ];
        if active_only {
            filters.push(("active", true.to_sql()));
        }
        self.find::<Service>(&filters).await
    }
}
