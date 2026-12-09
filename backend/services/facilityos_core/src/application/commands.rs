//! The shared command boundary: authority, serialization locks, live authorization,
//! person grouping, resource access, idempotent receipts and optimistic versions.

use std::any::Any;
use std::sync::Arc;

use serde_json::{json, Map, Value};
use sqlx::postgres::PgPool;

use super::access::require_resource_access;
use super::person::person_ids;
use super::{
    administration, care, chart, clinical, escalation, flow, frontdoor, laboratory, links,
    notifications, orders, prescribing, registry, scheduling,
};
use crate::canonical::digest;
use crate::domain::policies::{authorize, Actor};
use crate::domain::records::{AnyRecord, Membership, Patient, Record, Scope, ToSql};
use crate::error::{require, AppError, AppResult};
use crate::infrastructure::db::Uow;
use crate::services::{Services, Workspace};
use crate::time::{now, Timestamp};

#[derive(Clone)]
pub struct Command {
    pub action: &'static str,
    pub key: String,
    /// `model_dump()` of the input, for the payload digest.
    pub payload: Value,
    pub input: Option<Arc<dyn Any + Send + Sync>>,
    pub target_id: Option<String>,
    pub expected_version: Option<i32>,
    /// Evidence obtained outside the transaction (the institutional signature).
    pub signature: Option<String>,
}

impl Command {
    pub fn new(action: &'static str, key: impl Into<String>) -> Self {
        Command {
            action,
            key: key.into(),
            payload: json!({}),
            input: None,
            target_id: None,
            expected_version: None,
            signature: None,
        }
    }

    pub fn with_input<T: Send + Sync + 'static>(mut self, input: T, payload: Value) -> Self {
        self.input = Some(Arc::new(input));
        self.payload = payload;
        self
    }

    pub fn targeting(mut self, id: impl Into<String>, version: Option<i32>) -> Self {
        self.target_id = Some(id.into());
        self.expected_version = version;
        self
    }

    fn payload_str(&self, name: &str) -> Option<String> {
        self.payload
            .get(name)
            .and_then(Value::as_str)
            .map(str::to_string)
    }
}

pub struct Context<'a> {
    pub uow: Uow,
    pub services: &'a Services,
    pub actor: &'a Actor,
    pub member: Membership,
    pub command: &'a Command,
    pub at: Timestamp,
    /// Records of the same person as the command's patient, all locked.
    pub person: Vec<String>,
    /// Returned once with the receipt and never stored, such as a one-time code.
    pub once: Map<String, Value>,
}

impl Context<'_> {
    pub fn input<T: Send + Sync + 'static>(&self) -> AppResult<Arc<T>> {
        self.command
            .input
            .clone()
            .and_then(|input| input.downcast::<T>().ok())
            .ok_or_else(|| {
                AppError::internal(format!(
                    "{} received an unexpected input",
                    self.command.action
                ))
            })
    }

    pub fn target(&self) -> AppResult<String> {
        self.command
            .target_id
            .clone()
            .ok_or_else(|| AppError::internal("command target missing"))
    }

    pub async fn load<T: Record>(&mut self, id: &str) -> AppResult<T> {
        let record: T = self.uow.get(id).await?;
        require(
            record.facility_id() == self.actor.facility_id,
            "resource_unavailable",
            404,
        )?;
        Ok(record)
    }

    pub async fn load_target<T: Record>(&mut self) -> AppResult<T> {
        let id = self.target()?;
        self.load(&id).await
    }

    /// Load and require the reviewed version (`If-Match`).
    pub async fn load_matching<T: Record>(&mut self, id: &str) -> AppResult<T> {
        let record: T = self.load(id).await?;
        require(
            self.command.expected_version == Some(record.version()),
            "version_conflict",
            412,
        )?;
        Ok(record)
    }

    /// The caller's open responsibility for a visit.
    pub async fn owns(&mut self, visit_id: &str) -> AppResult<Scope> {
        let scopes: Vec<Scope> = self
            .uow
            .find(&[
                ("visit_id", visit_id.to_sql()),
                ("ended_at", crate::domain::records::null()),
                ("facility_id", self.actor.facility_id.to_sql()),
            ])
            .await?;
        scopes
            .into_iter()
            .find(|s| s.holder_id == self.member.id)
            .ok_or(AppError::rule("resource_unavailable", 404))
    }

    pub async fn change<T: Record>(&mut self, record: &mut T) -> AppResult<()> {
        self.uow.change(record).await
    }

    pub async fn insert<T: Record>(&mut self, record: &T) -> AppResult<()> {
        self.uow.insert(record).await
    }

    /// A merged view changes for every record of the person, so each frozen review is stale.
    pub async fn touch_chart(&mut self, patient_id: &str) -> AppResult<()> {
        let ids: Vec<String> = if self.person.iter().any(|p| p == patient_id) {
            self.person.clone()
        } else {
            vec![patient_id.to_string()]
        };
        for id in ids {
            let mut patient: Patient = self.load(&id).await?;
            patient.chart_revision += 1;
            self.change(&mut patient).await?;
        }
        Ok(())
    }
}

/// The record kind a command targets, and whether live responsibility is required.
pub fn registration(action: &str) -> Option<(Option<&'static str>, bool)> {
    let entry = match action {
        "patient.register" | "visit.create" | "session.create" | "appointment.book"
        | "unit.create" | "service.create" | "member.invite" => (None, false),
        "visit.assign" | "visit.claim" | "visit.close" | "observation.record"
        | "allergy.record" | "medication.record" | "history.record" | "condition.record"
        | "chart.review" | "triage.record" | "visit.route" => (Some("visit"), false),
        "encounter.start" | "visit.complete" | "task.create" | "order.create"
        | "prescription.draft" => (Some("visit"), true),
        "task.complete" => (Some("task"), false),
        "handoff.offer" => (Some("scope"), true),
        "handoff.accept" | "handoff.decline" => (Some("handoff"), false),
        "note.edit" => (Some("encounter"), true),
        "note.update" | "note.freeze" => (Some("draft"), true),
        "note.sign" => (Some("sign_intent"), true),
        "patient.identify" | "patient.correct" | "link.request" => (Some("patient"), false),
        "identifier.retire" => (Some("patient_identifier"), false),
        "identity.resolve" => (Some("identity_review"), false),
        "escalation.acknowledge" => (Some("escalation"), false),
        "link.end" => (Some("patient_link"), false),
        "session.update" => (Some("clinic_session"), false),
        "appointment.cancel"
        | "appointment.no_show"
        | "appointment.reschedule"
        | "appointment.checkin" => (Some("appointment"), false),
        "notification.read" => (Some("notification"), false),
        "order.cancel" | "specimen.collect" | "result.record" => (Some("order"), false),
        "result.acknowledge" | "result.resolve" | "result.take" => (Some("result_review"), false),
        "specimen.receive" | "specimen.reject" => (Some("specimen"), false),
        "result.update" | "result.verify" => (Some("lab_report"), false),
        "prescription.update" | "prescription.freeze" | "prescription.cancel" => {
            (Some("prescription"), true)
        }
        "prescription.issue" => (Some("prescription_intent"), true),
        "facility.configure" => (Some("facility"), false),
        "unit.update" => (Some("unit"), false),
        "service.update" => (Some("service"), false),
        "member.respond" | "member.status" | "member.privileges" | "member.duty"
        | "member.review" => (Some("membership"), false),
        "coverage.accept" => (Some("coverage_case"), false),
        _ => return None,
    };
    Some(entry)
}

async fn dispatch(c: &mut Context<'_>) -> AppResult<AnyRecord> {
    match c.command.action {
        "patient.register" => registry::register_patient(c).await,
        "visit.create" => flow::create_visit(c).await,
        "visit.assign" => flow::assign_visit(c).await,
        "visit.claim" => flow::claim_visit(c).await,
        "visit.close" => flow::close_visit(c).await,
        "encounter.start" => flow::start_encounter(c).await,
        "visit.complete" => flow::complete_visit(c).await,
        "task.create" => care::create_task(c).await,
        "task.complete" => care::complete_task(c).await,
        "handoff.offer" => care::offer_handoff(c).await,
        "handoff.accept" => care::accept_handoff(c).await,
        "handoff.decline" => care::decline_handoff(c).await,
        "observation.record" => clinical::record_observation(c).await,
        "note.edit" => clinical::create_draft(c).await,
        "note.update" => clinical::edit_draft(c).await,
        "note.freeze" => clinical::create_sign_intent(c).await,
        "note.sign" => clinical::finalize_sign(c).await,
        "allergy.record" | "medication.record" | "history.record" | "condition.record" => {
            chart::record_fact(c).await
        }
        "chart.review" => chart::review(c).await,
        "patient.identify" => frontdoor::identify(c).await,
        "patient.correct" => frontdoor::correct_demographics(c).await,
        "identifier.retire" => frontdoor::retire_identifier(c).await,
        "identity.resolve" => frontdoor::resolve_review(c).await,
        "triage.record" => frontdoor::record_triage(c).await,
        "escalation.acknowledge" => escalation::acknowledge(c).await,
        "link.request" => links::request_link(c).await,
        "link.end" => links::end_link(c).await,
        "session.create" => scheduling::session_create(c).await,
        "session.update" => scheduling::session_update(c).await,
        "appointment.book" => scheduling::book(c).await,
        "appointment.cancel" => scheduling::cancel(c).await,
        "appointment.no_show" => scheduling::no_show(c).await,
        "appointment.reschedule" => scheduling::reschedule(c).await,
        "appointment.checkin" => scheduling::check_in(c).await,
        "visit.route" => scheduling::route(c).await,
        "notification.read" => notifications::mark_read(c).await,
        "order.create" => orders::create_order(c).await,
        "order.cancel" => orders::cancel_order(c).await,
        "result.acknowledge" => orders::acknowledge(c).await,
        "result.resolve" => orders::resolve(c).await,
        "result.take" => orders::take(c).await,
        "specimen.collect" => laboratory::collect(c).await,
        "specimen.receive" => laboratory::receive(c).await,
        "specimen.reject" => laboratory::reject(c).await,
        "result.record" => laboratory::record_report(c).await,
        "result.update" => laboratory::update_report(c).await,
        "result.verify" => laboratory::verify(c).await,
        "prescription.draft" => prescribing::draft(c).await,
        "prescription.update" => prescribing::update(c).await,
        "prescription.freeze" => prescribing::freeze(c).await,
        "prescription.issue" => prescribing::issue(c).await,
        "prescription.cancel" => prescribing::cancel(c).await,
        "facility.configure" => administration::configure(c).await,
        "unit.create" => administration::unit_create(c).await,
        "unit.update" => administration::unit_update(c).await,
        "service.create" => administration::service_create(c).await,
        "service.update" => administration::service_update(c).await,
        "member.invite" => administration::invite(c).await,
        "member.respond" => administration::respond(c).await,
        "member.status" => administration::status(c).await,
        "member.privileges" => administration::privileges(c).await,
        "member.duty" => administration::duty(c).await,
        "member.review" => administration::review(c).await,
        "coverage.accept" => administration::accept_coverage(c).await,
        other => Err(AppError::internal(format!("unregistered action {other}"))),
    }
}

/// The digest of a command: the same input repeated with the same key replays its receipt.
pub fn payload_hash(actor: &Actor, command: &Command) -> String {
    digest(&json!({
        "action": command.action,
        "payload": command.payload,
        "target": command.target_id,
        "version": command.expected_version,
        "context": actor.as_value(),
    }))
}

fn exclusive(action: &str) -> bool {
    [
        "facility.",
        "unit.",
        "service.",
        "member.",
        "coverage.accept",
    ]
    .iter()
    .any(|p| action.starts_with(p))
}

/// Execute a command in one transaction. With `receipt_only`, only an existing receipt
/// is returned (after the same live checks) and nothing changes.
pub async fn execute(
    services: &Services,
    pool: &PgPool,
    subject: Option<&str>,
    actor: &Actor,
    command: &Command,
    receipt_only: bool,
) -> AppResult<Option<Value>> {
    let (target_kind, scope_required) = registration(command.action)
        .ok_or_else(|| AppError::internal(format!("unregistered action {}", command.action)))?;
    let hash = payload_hash(actor, command);
    let mut uow = Uow::begin(pool, subject).await?;
    uow.check_authority(actor).await?;
    uow.lock_facility(&actor.facility_id, exclusive(command.action))
        .await?;
    // Deterministic lock ordering prevents crossed handoff/assignment deadlocks.
    let mut member_ids = vec![actor.membership_id.clone()];
    if matches!(command.action, "visit.assign" | "handoff.offer") {
        if let Some(receiver) = command.payload_str("receiver_id") {
            member_ids.push(receiver);
        }
    }
    member_ids.sort();
    member_ids.dedup();
    uow.lock_memberships(&member_ids).await?;
    let member: Membership = uow.get(&actor.membership_id).await?;
    let at = now();
    authorize(&member, actor, command.action, at)?;
    let mut c = Context {
        uow,
        services,
        actor,
        member,
        command,
        at,
        person: vec![],
        once: Map::new(),
    };
    let mut target: Option<AnyRecord> = None;
    let mut patient_id = command.payload_str("patient_id");
    if let Some(kind) = target_kind {
        let id = c.target()?;
        let record = c.uow.get_any(kind, &id).await?;
        require(
            record.facility_id() == actor.facility_id,
            "resource_unavailable",
            404,
        )?;
        patient_id = record.patient_id().map(str::to_string);
        target = Some(record);
    }
    if let Some(patient_id) = patient_id.filter(|p| !p.is_empty()) {
        // Merged records share one chart view; an identity decision spans two groups.
        let mut pair = vec![patient_id.clone()];
        if let Some(candidate) = target.as_ref().and_then(|t| t.str("candidate_id")) {
            pair.push(candidate.to_string());
        }
        c.person = person_ids(&mut c.uow, &pair).await?;
        for id in c.person.clone() {
            c.uow.lock_patient(&id, &actor.facility_id).await?;
        }
        require(
            person_ids(&mut c.uow, &pair).await? == c.person,
            "identity_changed",
            409,
        )?;
        // Re-read after acquiring the serialization lock.
        if let (Some(kind), Some(_)) = (target_kind, target.as_ref()) {
            let id = c.target()?;
            let record = c.uow.get_any(kind, &id).await?;
            require(
                record.facility_id() == actor.facility_id,
                "resource_unavailable",
                404,
            )?;
            require_resource_access(
                &mut c.uow,
                &c.member,
                command.action,
                &record,
                scope_required,
            )
            .await?;
            target = Some(record);
        }
    }
    // Row-lock waits can cross eligibility/intent deadlines: fresh time after the locks.
    c.at = now();
    authorize(&c.member, actor, command.action, c.at)?;
    if command.action == "chart.review" {
        let section = command.payload_str("section").unwrap_or_default();
        authorize(&c.member, actor, &format!("{section}.record"), c.at)?;
    }
    // Permission and resource scope are rechecked before returning a receipt.
    if let Some((stored_hash, response)) =
        c.uow.receipt(actor, command.action, &command.key).await?
    {
        require(stored_hash == hash, "idempotency_payload_conflict", 409)?;
        c.uow.commit().await?;
        return Ok(Some(response));
    }
    if let Some(record) = &target {
        require(
            command.expected_version == Some(record.version()),
            "version_conflict",
            412,
        )?;
    }
    if receipt_only {
        c.uow.commit().await?;
        return Ok(None);
    }
    let record = dispatch(&mut c).await?;
    let mut response = c
        .uow
        .commit_effect(actor, command.action, &command.key, &hash, &record, c.at)
        .await?;
    let once = std::mem::take(&mut c.once);
    c.uow.commit().await?;
    if let Value::Object(map) = &mut response {
        map.extend(once);
    }
    Ok(Some(response))
}

/// Commands finalized with an institutional signature, and the frozen review each signs.
pub fn signed_kind(action: &str) -> Option<&'static str> {
    match action {
        "note.sign" => Some("sign_intent"),
        "prescription.issue" => Some("prescription_intent"),
        _ => None,
    }
}

/// Run a command for a request workspace; signing commands obtain the signature first,
/// with no open transaction or row locks during key I/O.
pub async fn run(ws: &Workspace, mut command: Command) -> AppResult<Value> {
    let services = &ws.services;
    let subject = ws.subject.as_deref();
    if let Some(kind) = signed_kind(command.action) {
        // Resolve a lost successful response even if the key provider is now down.
        if let Some(receipt) =
            execute(services, ws.pool(), subject, &ws.actor, &command, true).await?
        {
            return Ok(receipt);
        }
        let target = command.target_id.clone().unwrap_or_default();
        let hash = super::queries::signing_material(ws, command.action, kind, &target).await?;
        command.signature = Some(services.signer.sign(&hash)?);
    }
    execute(services, ws.pool(), subject, &ws.actor, &command, false)
        .await?
        .ok_or_else(|| AppError::internal("command produced no receipt"))
}
