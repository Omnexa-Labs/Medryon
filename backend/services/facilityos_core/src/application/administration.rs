//! Governed local configuration, workforce and service coverage workflows.

use std::collections::BTreeSet;

use serde_json::{json, Value};

use super::commands::Context;
use super::inputs::*;
use super::orders::{open_work, transfer_work};
use super::queries::{page, prepare};
use crate::domain::administration::*;
use crate::domain::policies::{
    authorize, eligible, is_clinical, is_eligible, role_actions, role_actions_value,
};
use crate::domain::records::*;
use crate::error::{require, AppError, AppResult};
use crate::infrastructure::db::Uow;
use crate::services::Workspace;
use crate::time::{now, Timestamp};

pub async fn enabled_service(uow: &mut Uow, facility_id: &str, code: &str) -> AppResult<Service> {
    let services = uow.services_by_code(facility_id, code, true).await?;
    let service = services
        .into_iter()
        .next()
        .ok_or(AppError::rule("service_unavailable", 409))?;
    let unit: Unit = uow.get(&service.unit_id).await?;
    require(
        unit.active && unit.facility_id == facility_id,
        "service_unavailable",
        409,
    )?;
    Ok(service)
}

pub async fn configure(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<FacilityInput>()?;
    let mut facility: Facility = c.load_target().await?;
    facility.display_name = p.display_name.clone();
    facility.organization_name = p.organization_name.clone();
    facility.country = p.country.clone();
    facility.timezone = p.timezone.clone();
    facility.registration_reference = p.registration_reference.clone();
    c.change(&mut facility).await?;
    Ok(facility.into())
}

pub async fn unit_create(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<UnitInput>()?;
    let unit = Unit {
        facility_id: c.actor.facility_id.clone(),
        code: p.code.clone(),
        display_name: p.display_name.clone(),
        ..Default::default()
    };
    c.insert(&unit).await?;
    Ok(unit.into())
}

pub async fn unit_update(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<UnitUpdate>()?;
    let mut unit: Unit = c.load_target().await?;
    if !p.active {
        let active = c
            .uow
            .exists::<Service>(&[
                ("facility_id", c.actor.facility_id.to_sql()),
                ("unit_id", unit.id.to_sql()),
                ("active", true.to_sql()),
            ])
            .await?;
        require(!active, "unit_has_active_services", 409)?;
    }
    unit.display_name = p.display_name.clone();
    unit.active = p.active;
    c.change(&mut unit).await?;
    Ok(unit.into())
}

/// A service lead is a clinician of that same service.
async fn require_lead(c: &mut Context<'_>, lead_id: Option<&str>, code: &str) -> AppResult<()> {
    if let Some(lead_id) = lead_id.filter(|l| !l.is_empty()) {
        let lead: Membership = c.load(lead_id).await?;
        require(
            lead.active && lead.role == "clinician" && lead.service == code,
            "escalation_lead_ineligible",
            422,
        )?;
    }
    Ok(())
}

pub async fn service_create(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ServiceInput>()?;
    let unit: Unit = c.load(&p.unit_id).await?;
    require(unit.active, "unit_inactive", 409)?;
    require_lead(c, p.escalation_lead_id.as_deref(), &p.code).await?;
    let service = Service {
        facility_id: c.actor.facility_id.clone(),
        code: p.code.clone(),
        display_name: p.display_name.clone(),
        unit_id: p.unit_id.clone(),
        waiting_limits: p.waiting_limits.clone(),
        queue_capacity: p.queue_capacity,
        clinician_capacity: p.clinician_capacity,
        escalation_lead_id: p.escalation_lead_id.clone(),
        escalation_after_minutes: p.escalation_after_minutes,
        result_limit_minutes: p.result_limit_minutes,
        ..Default::default()
    };
    c.insert(&service).await?;
    Ok(service.into())
}

pub async fn service_update(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<ServiceUpdate>()?;
    let mut service: Service = c.load_target().await?;
    let code = service.code.clone();
    require_lead(c, p.escalation_lead_id.as_deref(), &code).await?;
    let unit: Unit = c.load(&p.unit_id).await?;
    require(unit.active || !p.active, "unit_inactive", 409)?;
    if !p.active {
        let facility = c.actor.facility_id.clone();
        let filters = [
            ("facility_id", facility.to_sql()),
            ("service", code.to_sql()),
        ];
        let visits: Vec<Visit> = c.uow.find(&filters).await?;
        let tasks: Vec<Task> = c.uow.find(&filters).await?;
        let open = |status: &str| matches!(status, "registered" | "active" | "requested");
        require(
            !visits.iter().any(|w| open(&w.status)) && !tasks.iter().any(|w| open(&w.status)),
            "service_has_open_work",
            409,
        )?;
        let holders = c
            .uow
            .exists::<Membership>(&[
                ("facility_id", facility.to_sql()),
                ("service", code.to_sql()),
                ("active", true.to_sql()),
                ("on_duty", true.to_sql()),
            ])
            .await?;
        require(!holders, "service_has_duty_holders", 409)?;
    }
    service.display_name = p.display_name.clone();
    service.active = p.active;
    service.unit_id = p.unit_id.clone();
    service.waiting_limits = p.waiting_limits.clone();
    service.queue_capacity = p.queue_capacity;
    service.clinician_capacity = p.clinician_capacity;
    service.escalation_lead_id = p.escalation_lead_id.clone();
    service.escalation_after_minutes = p.escalation_after_minutes;
    service.result_limit_minutes = p.result_limit_minutes;
    c.change(&mut service).await?;
    Ok(service.into())
}

pub async fn invite(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<InviteInput>()?;
    require(
        p.subject != c.member.subject,
        "self_administration_disallowed",
        403,
    )?;
    // An account this authority was purged of cannot be invited back by its old id.
    require(
        !c.uow.is_erased(&p.subject).await?,
        "invitee_unavailable",
        409,
    )?;
    let expires = p.expires_at.utc();
    let days = (expires.inner() - c.at.inner()).num_days();
    require(
        c.at < expires && days < 15,
        "invalid_invitation_expiry",
        422,
    )?;
    let facility = c.actor.facility_id.clone();
    enabled_service(&mut c.uow, &facility, &p.service).await?;
    let member = Membership {
        facility_id: facility,
        subject: p.subject.clone(),
        display_name: p.display_name.clone(),
        role: p.role.clone(),
        service: p.service.clone(),
        active: false,
        on_duty: false,
        status: "invited".into(),
        invited_by: Some(c.member.id.clone()),
        invitation_expires_at: Some(expires),
        credential_status: "unreviewed".into(),
        ..Default::default()
    };
    c.insert(&member).await?;
    Ok(member.into())
}

pub async fn respond(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<RespondInput>()?;
    let mut member: Membership = c.load_target().await?;
    require(
        member.subject == c.actor.subject && member.id == c.actor.membership_id,
        "resource_unavailable",
        404,
    )?;
    require(
        member.status == "invited" && member.invitation_expires_at.is_some_and(|e| e > c.at),
        "invitation_unavailable",
        409,
    )?;
    member.status = if p.accept { "active" } else { "declined" }.into();
    member.active = p.accept;
    member.accepted_at = Some(c.at);
    c.change(&mut member).await?;
    Ok(member.into())
}

async fn target_member(c: &mut Context<'_>) -> AppResult<Membership> {
    let member: Membership = c.load_target().await?;
    require(
        member.subject != c.member.subject,
        "self_administration_disallowed",
        403,
    )?;
    Ok(member)
}

/// Called under the exclusive facility lock; access can stop before coverage accepts.
pub async fn retain_coverage(uow: &mut Uow, member: &Membership) -> AppResult<()> {
    let facility = member.facility_id.to_sql();
    let scopes = uow
        .exists::<Scope>(&[
            ("facility_id", facility.clone()),
            ("holder_id", member.id.to_sql()),
            ("ended_at", null()),
        ])
        .await?;
    let tasks: Vec<Task> = uow
        .find(&[
            ("facility_id", facility.clone()),
            ("owner_id", member.id.to_sql()),
        ])
        .await?;
    let pending = uow
        .exists::<CoverageCase>(&[
            ("facility_id", facility.clone()),
            ("membership_id", member.id.to_sql()),
            ("status", "awaiting_acceptance".to_sql()),
        ])
        .await?;
    let (orders, reviews) = open_work(uow, &member.facility_id, &member.id, None).await?;
    let work = scopes
        || !orders.is_empty()
        || !reviews.is_empty()
        || tasks.iter().any(|t| t.status != "completed");
    if !pending && work {
        uow.insert(&CoverageCase {
            facility_id: member.facility_id.clone(),
            membership_id: member.id.clone(),
            service: member.service.clone(),
            reason: "Staff unavailable; coverage required".into(),
            ..Default::default()
        })
        .await?;
    }
    Ok(())
}

pub async fn status(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<StatusInput>()?;
    let mut member = target_member(c).await?;
    let target = p.status.as_str();
    let allowed: &[&str] = match member.status.as_str() {
        "invited" => &["terminated"],
        "active" => &["leave", "suspended", "terminated"],
        "leave" => &["active", "suspended", "terminated"],
        "suspended" => &["active", "terminated"],
        _ => &[],
    };
    require(
        allowed.contains(&target),
        "invalid_membership_transition",
        409,
    )?;
    if member.role == "administrator" && member.active {
        let admins = c
            .uow
            .count::<Membership>(&[
                ("facility_id", member.facility_id.to_sql()),
                ("role", "administrator".to_sql()),
                ("active", true.to_sql()),
            ])
            .await?;
        require(admins > 1, "last_administrator_required", 409)?;
    }
    member.status = target.into();
    member.status_reason = p.reason.clone();
    member.active = target == "active";
    member.on_duty = false;
    member.duty_until = None;
    retain_coverage(&mut c.uow, &member).await?;
    c.change(&mut member).await?;
    Ok(member.into())
}

pub async fn privileges(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<PrivilegeInput>()?;
    let mut member = target_member(c).await?;
    require(
        member.active && is_clinical(&member.role),
        "clinical_membership_required",
        409,
    )?;
    let actions: BTreeSet<String> = p.privileges.iter().cloned().collect();
    let ceiling = role_actions(&member.role);
    require(
        actions.iter().all(|a| ceiling.contains(&a.as_str())),
        "privilege_outside_role",
        422,
    )?;
    if !actions.is_empty() {
        require(
            member.credential_status == "approved"
                && member.eligible_until.is_some_and(|e| e > c.at),
            "reviewed_credential_required",
            409,
        )?;
        require(
            actions
                .iter()
                .all(|a| member.credential_actions.contains(a)),
            "privilege_outside_credential",
            403,
        )?;
    }
    if member
        .privileges
        .iter()
        .any(|existing| !actions.contains(existing))
    {
        member.on_duty = false;
        member.duty_until = None;
        retain_coverage(&mut c.uow, &member).await?;
    }
    member.privileges = actions.into_iter().collect();
    member.status_reason = p.reason.clone();
    c.change(&mut member).await?;
    Ok(member.into())
}

pub async fn duty(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<DutyInput>()?;
    let mut member = target_member(c).await?;
    require(member.active, "membership_inactive", 409)?;
    if p.on_duty {
        enabled_service(&mut c.uow, &member.facility_id, &member.service).await?;
        let pending = c
            .uow
            .exists::<CoverageCase>(&[
                ("facility_id", member.facility_id.to_sql()),
                ("membership_id", member.id.to_sql()),
                ("status", "awaiting_acceptance".to_sql()),
            ])
            .await?;
        require(!pending, "coverage_acceptance_required", 409)?;
        let until = p.until.map(|u| u.utc());
        require(until.is_some_and(|u| c.at < u), "duty_end_required", 422)?;
        let until = until.expect("checked");
        if is_clinical(&member.role) {
            require(
                member.credential_status == "approved"
                    && member.eligible_until.is_some_and(|e| until <= e)
                    && !member.privileges.is_empty(),
                "reviewed_credential_required",
                409,
            )?;
        }
        member.duty_until = Some(until);
    } else {
        member.duty_until = None;
        retain_coverage(&mut c.uow, &member).await?;
    }
    member.on_duty = p.on_duty;
    member.status_reason = p.reason.clone();
    c.change(&mut member).await?;
    Ok(member.into())
}

pub async fn review(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let p = c.input::<CredentialReviewInput>()?;
    let mut member = target_member(c).await?;
    require(
        member.active && is_clinical(&member.role),
        "clinical_membership_required",
        409,
    )?;
    let evidence = c.services.eligibility.verify(&p.assertion)?;
    require(
        (
            evidence.subject.as_str(),
            evidence.facility_id.as_str(),
            evidence.role.as_str(),
            evidence.service.as_str(),
        ) == (
            member.subject.as_str(),
            member.facility_id.as_str(),
            member.role.as_str(),
            member.service.as_str(),
        ),
        "credential_binding_mismatch",
        403,
    )?;
    require(
        evidence.sequence > member.credential_sequence as i64,
        "credential_version_stale",
        409,
    )?;
    require(evidence.expires_at > c.at, "credential_expired", 403)?;
    require(
        member.credential_sequence == 0
            || member.practitioner_id.as_deref() == Some(evidence.practitioner_id.as_str()),
        "credential_practitioner_changed",
        403,
    )?;
    let was_eligible = is_eligible(&member, c.at);
    let previous_duty_end: Option<Timestamp> = member.duty_until.or(member.eligible_until);
    let previous_privileges: BTreeSet<String> = member.privileges.iter().cloned().collect();
    let decision = p.decision.as_str();
    require(
        decision != "approved" || evidence.status == "active",
        "credential_not_active",
        403,
    )?;
    let actions: BTreeSet<String> = evidence.actions.iter().cloned().collect();
    let sequence = i32::try_from(evidence.sequence)
        .map_err(|_| AppError::rule("eligibility_claims_invalid", 403))?;
    let review = CredentialReview {
        facility_id: member.facility_id.clone(),
        membership_id: member.id.clone(),
        reviewer_id: c.member.id.clone(),
        evidence_reference: p.evidence_reference.clone(),
        decision: decision.into(),
        reason: p.reason.clone(),
        assertion_hash: evidence.assertion_hash.clone(),
        issuer: evidence.issuer.clone(),
        sequence,
        eligibility_snapshot: json!({
            "subject": evidence.subject,
            "practitioner_id": evidence.practitioner_id,
            "facility_id": evidence.facility_id,
            "role": evidence.role,
            "service": evidence.service,
            "reference": evidence.reference,
            "status": evidence.status,
            "expires_at": evidence.expires_at.isoformat(),
            "actions": actions,
            "key_id": evidence.key_id,
        })
        .as_object()
        .cloned()
        .unwrap_or_default(),
        ..Default::default()
    };
    c.insert(&review).await?;
    member.credential_status = decision.into();
    member.practitioner_id = Some(evidence.practitioner_id.clone());
    member.credential_reference = Some(evidence.reference.clone());
    member.credential_sequence = sequence;
    member.credential_version = Some(evidence.sequence.to_string());
    member.eligible_until = (decision == "approved").then_some(evidence.expires_at);
    member.credential_actions = if decision == "approved" {
        let ceiling = role_actions(&member.role);
        actions
            .iter()
            .filter(|a| ceiling.contains(&a.as_str()))
            .cloned()
            .collect()
    } else {
        vec![]
    };
    member.privileges = member
        .privileges
        .iter()
        .filter(|p| member.credential_actions.contains(p))
        .cloned()
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();
    let unchanged: BTreeSet<String> = member.privileges.iter().cloned().collect();
    if was_eligible && decision == "approved" && unchanged == previous_privileges {
        // Renew evidence without removing accepted work or extending an existing shift.
        member.duty_until = previous_duty_end.map(|end| end.min(evidence.expires_at));
    } else {
        member.on_duty = false;
        member.duty_until = None;
        retain_coverage(&mut c.uow, &member).await?;
    }
    c.change(&mut member).await?;
    Ok(review.into())
}

pub async fn accept_coverage(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    let mut case: CoverageCase = c.load_target().await?;
    require(
        case.status == "awaiting_acceptance",
        "coverage_already_accepted",
        409,
    )?;
    require(
        c.member.role == "clinician"
            && c.member.service == case.service
            && c.member.id != case.membership_id,
        "coverage_receiver_ineligible",
        403,
    )?;
    eligible(&c.member, c.at)?;
    let needed = [
        "chart.read",
        "encounter.start",
        "note.edit",
        "note.sign",
        "task.complete",
    ];
    require(
        needed
            .iter()
            .all(|n| c.member.privileges.iter().any(|p| p == n)),
        "coverage_receiver_ineligible",
        403,
    )?;
    enabled_service(&mut c.uow, &case.facility_id, &case.service).await?;
    let facility = case.facility_id.clone();
    let scopes: Vec<Scope> = c
        .uow
        .find(&[
            ("facility_id", facility.to_sql()),
            ("holder_id", case.membership_id.to_sql()),
            ("ended_at", null()),
        ])
        .await?;
    let tasks: Vec<Task> = c
        .uow
        .find::<Task>(&[
            ("facility_id", facility.to_sql()),
            ("owner_id", case.membership_id.to_sql()),
        ])
        .await?
        .into_iter()
        .filter(|t| t.status != "completed")
        .collect();
    let patients: BTreeSet<String> = scopes
        .iter()
        .map(|s| s.patient_id.clone())
        .chain(tasks.iter().map(|t| t.patient_id.clone()))
        .collect();
    for patient_id in &patients {
        c.uow.lock_patient(patient_id, &facility).await?;
    }
    authorize(&c.member, c.actor, "coverage.accept", now())?;
    let receiver = c.member.id.clone();
    for mut scope in scopes {
        scope.holder_id = receiver.clone();
        c.change(&mut scope).await?;
        let encounters: Vec<Encounter> = c
            .uow
            .find(&[
                ("visit_id", scope.visit_id.to_sql()),
                ("author_id", case.membership_id.to_sql()),
            ])
            .await?;
        for mut encounter in encounters {
            if encounter.status == "in_progress" {
                encounter.status = "interrupted".into();
                c.change(&mut encounter).await?;
            }
        }
        let drafts: Vec<Draft> = c
            .uow
            .find(&[
                ("visit_id", scope.visit_id.to_sql()),
                ("author_id", case.membership_id.to_sql()),
                ("status", "draft".to_sql()),
            ])
            .await?;
        for mut draft in drafts {
            draft.status = "retained_after_reassignment".into();
            c.change(&mut draft).await?;
        }
        c.touch_chart(&scope.patient_id).await?;
    }
    for mut task in tasks {
        task.owner_id = receiver.clone();
        c.change(&mut task).await?;
    }
    let (orders, reviews) = open_work(&mut c.uow, &facility, &case.membership_id, None).await?;
    let more: BTreeSet<String> = orders
        .iter()
        .map(|o| o.patient_id.clone())
        .chain(reviews.iter().map(|r| r.patient_id.clone()))
        .collect();
    for patient_id in &more {
        c.uow.lock_patient(patient_id, &facility).await?;
    }
    let sender = case.membership_id.clone();
    transfer_work(c, &sender, &receiver, None).await?;
    case.status = "accepted".into();
    case.accepted_by = Some(receiver);
    case.accepted_at = Some(c.at);
    c.change(&mut case).await?;
    Ok(case.into())
}

// --- queries ---------------------------------------------------------------------

pub async fn configuration(ws: &Workspace) -> AppResult<Value> {
    let actor = &ws.actor;
    let mut uow = ws.begin().await?;
    let member = prepare(&mut uow, actor, "workforce.read").await?;
    let facility: Facility = uow.get(&actor.facility_id).await?;
    let units: Vec<Unit> = uow
        .find(&[("facility_id", actor.facility_id.to_sql())])
        .await?;
    let services: Vec<Service> = uow
        .find(&[("facility_id", actor.facility_id.to_sql())])
        .await?;
    uow.commit().await?;
    Ok(json!({
        "facility": public(&facility),
        "units": units.iter().map(public).collect::<Vec<_>>(),
        "services": services.iter().map(public).collect::<Vec<_>>(),
        "role_actions": role_actions_value(),
        "viewer": public(&member),
    }))
}

pub async fn staff(ws: &Workspace, after: Option<&str>, limit: usize) -> AppResult<Value> {
    let mut uow = ws.begin().await?;
    prepare(&mut uow, &ws.actor, "workforce.read").await?;
    let rows: Vec<Membership> = uow
        .page(
            &[("facility_id", ws.actor.facility_id.to_sql())],
            after,
            limit as i64 + 1,
        )
        .await?;
    uow.commit().await?;
    Ok(page(&rows, limit, public, |r| r.id.clone()))
}

pub async fn detail(
    ws: &Workspace,
    id: &str,
    after: Option<&str>,
    limit: usize,
) -> AppResult<Value> {
    let actor = &ws.actor;
    let mut uow = ws.begin().await?;
    prepare(&mut uow, actor, "workforce.read").await?;
    let member: Membership = uow.get(id).await?;
    require(
        member.facility_id == actor.facility_id,
        "resource_unavailable",
        404,
    )?;
    let reviews: Vec<CredentialReview> = uow
        .page(
            &[
                ("facility_id", actor.facility_id.to_sql()),
                ("membership_id", id.to_sql()),
            ],
            after,
            limit as i64 + 1,
        )
        .await?;
    uow.commit().await?;
    Ok(json!({
        "member": public(&member),
        "reviews": reviews.iter().take(limit).map(public).collect::<Vec<_>>(),
        "reviews_next_cursor": (reviews.len() > limit).then(|| reviews[limit - 1].id.clone()),
    }))
}

pub async fn coverage(ws: &Workspace, after: Option<&str>, limit: usize) -> AppResult<Value> {
    let actor = &ws.actor;
    let mut uow = ws.begin().await?;
    let viewer: Membership = uow.get(&actor.membership_id).await?;
    let action = if actor.purpose == "direct_care"
        && matches!(
            viewer.role.as_str(),
            "administrator" | "credential_reviewer"
        ) {
        "workforce.read"
    } else {
        "coverage.read"
    };
    let member = prepare(&mut uow, actor, action).await?;
    let mut filters = vec![
        ("facility_id", actor.facility_id.to_sql()),
        ("status", "awaiting_acceptance".to_sql()),
    ];
    if member.role == "clinician" {
        filters.push(("service", member.service.to_sql()));
    }
    let rows: Vec<CoverageCase> = uow.page(&filters, after, limit as i64 + 1).await?;
    let mut items = Vec::new();
    for row in rows.iter().take(limit) {
        let scope_count = uow
            .count::<Scope>(&[
                ("facility_id", actor.facility_id.to_sql()),
                ("holder_id", row.membership_id.to_sql()),
                ("ended_at", null()),
            ])
            .await?;
        let tasks: Vec<Task> = uow
            .find(&[
                ("facility_id", actor.facility_id.to_sql()),
                ("owner_id", row.membership_id.to_sql()),
            ])
            .await?;
        let mut item = public(row);
        item["reason"] = json!(if member.role == "clinician" {
            "Staff unavailable; coverage required"
        } else {
            row.reason.as_str()
        });
        item["scope_count"] = json!(scope_count);
        item["task_count"] = json!(tasks.iter().filter(|t| t.status != "completed").count());
        items.push(item);
    }
    uow.commit().await?;
    Ok(
        json!({"items": items, "next_cursor": (rows.len() > limit).then(|| rows[limit - 1].id.clone())}),
    )
}
