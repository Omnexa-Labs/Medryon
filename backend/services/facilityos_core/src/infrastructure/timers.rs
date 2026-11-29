//! Bounded timer candidates; each application transition rechecks under its locks.

use sqlx::postgres::PgPool;
use sqlx::{Postgres, QueryBuilder};

use crate::application::duty_expiry::expire_member;
use crate::application::escalation::{open_escalation, raise_escalation};
use crate::domain::administration::Service;
use crate::domain::escalation::WAITING_CLASSES;
use crate::domain::policies::Actor;
use crate::error::AppResult;
use crate::infrastructure::db::select;
use crate::time::now;

async fn epoch(pool: &PgPool, authority_id: &str) -> AppResult<Option<i32>> {
    let row: Option<(i32, bool)> =
        sqlx::query_as("SELECT epoch, active FROM fos_authority WHERE id = $1")
            .bind(authority_id)
            .fetch_optional(pool)
            .await?;
    Ok(row.filter(|(_, active)| *active).map(|(epoch, _)| epoch))
}

pub async fn expire_due_members(pool: &PgPool, authority_id: &str) -> AppResult<usize> {
    let Some(epoch) = epoch(pool, authority_id).await? else {
        return Ok(0);
    };
    let at = now();
    let rows: Vec<(String, String)> = sqlx::query_as(
        "SELECT id, facility_id FROM fos_membership WHERE active IS TRUE AND on_duty IS TRUE \
         AND (duty_until <= $1 OR (role IN ('clinician', 'lab_technician', 'nurse') AND eligible_until <= $1)) \
         ORDER BY id LIMIT 100",
    )
    .bind(at)
    .fetch_all(pool)
    .await?;
    let mut count = 0;
    for (id, facility_id) in rows {
        let actor = Actor::with_purpose(
            "system:facilityos-duty",
            &id,
            &facility_id,
            authority_id,
            epoch,
            "workforce_maintenance",
        );
        count += usize::from(expire_member(pool, &actor).await?);
    }
    Ok(count)
}

fn waiting_condition(builder: &mut QueryBuilder<'_, Postgres>, name: &str) {
    match name {
        "untriaged" => builder.push("(acuity IS NULL AND arrival_mode <> 'emergency')"),
        "emergency" => builder
            .push("(acuity = 'emergency' OR (acuity IS NULL AND arrival_mode = 'emergency'))"),
        other => builder.push("acuity = ").push_bind(other.to_string()),
    };
}

fn unescalated(builder: &mut QueryBuilder<'_, Postgres>, kind: &str, column: &str) {
    builder
        .push(" AND NOT EXISTS (SELECT 1 FROM fos_escalation WHERE fos_escalation.subject_kind = ");
    builder.push_bind(kind.to_string());
    builder.push(format!(" AND fos_escalation.subject_id = {column})"));
}

pub async fn escalate_overdue(pool: &PgPool, authority_id: &str, batch: i64) -> AppResult<usize> {
    let Some(epoch) = epoch(pool, authority_id).await? else {
        return Ok(0);
    };
    let at = now();
    let mut active = select::<Service>();
    active.push(" AND active IS TRUE ORDER BY id");
    let services: Vec<Service> = active.build_query_as().fetch_all(pool).await?;
    let mut due: Vec<(&'static str, String, String)> = Vec::new();

    let breaches: Vec<(&Service, &str, i64)> = services
        .iter()
        .flat_map(|s| {
            WAITING_CLASSES
                .iter()
                .filter_map(move |c| s.waiting_limit(c).filter(|m| *m != 0).map(|m| (s, *c, m)))
        })
        .collect();
    if !breaches.is_empty() {
        let mut q = QueryBuilder::new(
            "SELECT id, facility_id FROM fos_visit fv WHERE status = 'registered' AND (FALSE",
        );
        for (service, class, minutes) in &breaches {
            q.push(" OR (facility_id = ")
                .push_bind(service.facility_id.clone());
            q.push(" AND service = ")
                .push_bind(service.code.clone())
                .push(" AND ");
            waiting_condition(&mut q, class);
            q.push(" AND registered_at <= ")
                .push_bind(at.plus_minutes(-minutes))
                .push(")");
        }
        q.push(")");
        unescalated(&mut q, "visit_waiting", "fv.id");
        q.push(" ORDER BY registered_at, id LIMIT ")
            .push_bind(batch);
        let rows: Vec<(String, String)> = q.build_query_as().fetch_all(pool).await?;
        due.extend(rows.into_iter().map(|(id, f)| ("visit_waiting", id, f)));
    }

    let mut q = QueryBuilder::new(
        "SELECT id, facility_id FROM fos_task ft WHERE required IS TRUE AND status <> 'completed' AND due_at <= ",
    );
    q.push_bind(at);
    unescalated(&mut q, "task_overdue", "ft.id");
    q.push(" ORDER BY due_at, id LIMIT ").push_bind(batch);
    let rows: Vec<(String, String)> = q.build_query_as().fetch_all(pool).await?;
    due.extend(rows.into_iter().map(|(id, f)| ("task_overdue", id, f)));

    let mut limited = select::<Service>();
    limited.push(" AND result_limit_minutes IS NOT NULL ORDER BY id");
    let waits: Vec<Service> = limited.build_query_as().fetch_all(pool).await?;
    if !waits.is_empty() {
        let mut q = QueryBuilder::new(
            "SELECT id, facility_id FROM fos_result_review rr WHERE status = 'open' AND (FALSE",
        );
        for service in &waits {
            let minutes = service.result_limit_minutes.unwrap_or_default() as i64;
            q.push(" OR (facility_id = ")
                .push_bind(service.facility_id.clone());
            q.push(" AND service = ").push_bind(service.code.clone());
            q.push(" AND created_at <= ")
                .push_bind(at.plus_minutes(-minutes))
                .push(")");
        }
        q.push(")");
        unescalated(&mut q, "result_unacknowledged", "rr.id");
        q.push(" ORDER BY created_at, id LIMIT ").push_bind(batch);
        let rows: Vec<(String, String)> = q.build_query_as().fetch_all(pool).await?;
        due.extend(
            rows.into_iter()
                .map(|(id, f)| ("result_unacknowledged", id, f)),
        );
    }

    let mut count = 0;
    for (kind, id, facility_id) in due {
        let actor = Actor::with_purpose(
            "system:facilityos-escalation",
            "system",
            &facility_id,
            authority_id,
            epoch,
            "escalation",
        );
        count += usize::from(open_escalation(pool, &actor, kind, &id).await?);
    }
    Ok(count)
}

/// Open escalations nobody acknowledged within the service's configured time.
pub async fn raise_unacknowledged(
    pool: &PgPool,
    authority_id: &str,
    batch: i64,
) -> AppResult<usize> {
    let Some(epoch) = epoch(pool, authority_id).await? else {
        return Ok(0);
    };
    let at = now();
    let mut limited = select::<Service>();
    limited.push(" AND escalation_after_minutes IS NOT NULL ORDER BY id");
    let services: Vec<Service> = limited.build_query_as().fetch_all(pool).await?;
    if services.is_empty() {
        return Ok(0);
    }
    let mut q = QueryBuilder::new(
        "SELECT id, facility_id FROM fos_escalation WHERE status = 'open' AND level = 1 AND acknowledged_at IS NULL AND (FALSE",
    );
    for service in &services {
        let minutes = service.escalation_after_minutes.unwrap_or_default() as i64;
        q.push(" OR (facility_id = ")
            .push_bind(service.facility_id.clone());
        q.push(" AND service = ").push_bind(service.code.clone());
        q.push(" AND opened_at <= ")
            .push_bind(at.plus_minutes(-minutes))
            .push(")");
    }
    q.push(") ORDER BY opened_at, id LIMIT ").push_bind(batch);
    let rows: Vec<(String, String)> = q.build_query_as().fetch_all(pool).await?;
    let mut count = 0;
    for (id, facility_id) in rows {
        let actor = Actor::with_purpose(
            "system:facilityos-escalation",
            "system",
            &facility_id,
            authority_id,
            epoch,
            "escalation",
        );
        count += usize::from(raise_escalation(pool, &actor, &id).await?);
    }
    Ok(count)
}
