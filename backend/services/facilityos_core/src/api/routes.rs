//! The executable route inventory under `/v1/facilityos` and the internal purge route.
//! Same paths, methods, status codes, headers and bodies as the Python service.

use std::sync::Arc;

use axum::extract::{Path, State};
use axum::handler::Handler;
use axum::http::{HeaderMap, StatusCode};
use axum::routing::MethodRouter;
use axum::{Json, Router};
use serde_json::{json, Value};

use super::extract::*;
use crate::application::commands::{run, Command};
use crate::application::inputs::*;
use crate::application::{
    administration, chart, erasure, escalation, frontdoor, laboratory, links, notifications,
    orders, queries, scheduling,
};
use crate::error::{AppError, AppResult};
use crate::services::{Services, Workspace};
use crate::time::now;

pub type Reply = AppResult<(StatusCode, Json<Value>)>;

fn ok(value: Value) -> Reply {
    Ok((StatusCode::OK, Json(value)))
}

/// `run()` in the Python routes: key, body, target and `If-Match` for existing targets.
fn command<T: Send + Sync + 'static>(
    action: &'static str,
    key: IdemKey,
    body: Option<Body<T>>,
    id: Option<String>,
    matched: IfMatch,
) -> AppResult<Command> {
    let mut command = Command::new(action, idempotency(&key.0)?);
    if let Some(Body(input, dump)) = body {
        command = command.with_input(input, dump);
    }
    if let Some(id) = id {
        let version = revision(matched.0.as_deref())?;
        command = command.targeting(id, Some(version));
    }
    Ok(command)
}

async fn execute(ws: &Workspace, command: Command, status: StatusCode) -> Reply {
    Ok((status, Json(run(ws, command).await?)))
}

/// `POST /<collection>` creating a record from a body (201).
macro_rules! create_route {
    ($name:ident, $action:literal, $Input:ty) => {
        async fn $name(Current(ws): Current, key: IdemKey, body: Body<$Input>) -> Reply {
            let command = command($action, key, Some(body), None, IfMatch(None))?;
            execute(&ws, command, StatusCode::CREATED).await
        }
    };
}

/// A command on an existing target with a body (`If-Match` required).
macro_rules! target_route {
    ($name:ident, $action:literal, $status:ident, $Input:ty) => {
        async fn $name(
            Current(ws): Current,
            key: IdemKey,
            matched: IfMatch,
            Path(id): Path<String>,
            body: Body<$Input>,
        ) -> Reply {
            let id = uuid_path("id", &id)?;
            let command = command($action, key, Some(body), Some(id), matched)?;
            execute(&ws, command, StatusCode::$status).await
        }
    };
    ($name:ident, $action:literal, $status:ident) => {
        async fn $name(
            Current(ws): Current,
            key: IdemKey,
            matched: IfMatch,
            Path(id): Path<String>,
        ) -> Reply {
            let id = uuid_path("id", &id)?;
            let command = command::<()>($action, key, None, Some(id), matched)?;
            execute(&ws, command, StatusCode::$status).await
        }
    };
}

// --- contexts, directory and core flow (routes.py) ---------------------------------

async fn list_contexts(State(services): State<Arc<Services>>, Caller(user): Caller) -> Reply {
    ok(json!({"items": services.contexts.grants(&user).await?}))
}

async fn select_context(
    State(services): State<Arc<Services>>,
    Caller(user): Caller,
    Body(input, _): Body<ContextInput>,
) -> Reply {
    let mut context = services.contexts.create(&user, &input.grant_id).await?;
    let handle = context["handle"].as_str().unwrap_or_default().to_string();
    let actor = services.contexts.resolve(&user, &handle).await?;
    let ws = Workspace::new(Arc::clone(&services), actor)?;
    context["membership"] = queries::identity(&ws).await?;
    ok(context)
}

async fn patients(Current(ws): Current, mut q: QueryArgs) -> Reply {
    let (after, limit) = (q.uuid("after"), q.limit(30));
    q.finish()?;
    ok(queries::patients(&ws, after.as_deref(), limit).await?)
}

async fn patient_chart(Current(ws): Current, Path(id): Path<String>, mut q: QueryArgs) -> Reply {
    let id = uuid_path("id", &id)?;
    let visit = q.uuid("visit");
    q.finish()?;
    ok(queries::chart(&ws, &id, visit.as_deref()).await?)
}

async fn patient_visits(Current(ws): Current, Path(id): Path<String>, mut q: QueryArgs) -> Reply {
    let id = uuid_path("id", &id)?;
    let (after, limit) = (q.cursor(), q.limit(30));
    q.finish()?;
    ok(queries::visits(&ws, &id, after.as_deref(), limit).await?)
}

async fn workforce(Current(ws): Current, mut q: QueryArgs) -> Reply {
    let (service, after, limit) = (q.text("service", 1, 64), q.uuid("after"), q.limit(100));
    q.finish()?;
    ok(queries::roster(&ws, service.as_deref(), after.as_deref(), limit).await?)
}

async fn my_work(Current(ws): Current, mut q: QueryArgs) -> Reply {
    let (after, limit) = (q.uuid("after"), q.limit(30));
    q.finish()?;
    ok(queries::work(&ws, after.as_deref(), limit).await?)
}

async fn operation(Current(ws): Current, Path(id): Path<String>) -> Reply {
    let id = uuid_path("id", &id)?;
    ok(queries::operation(&ws, &id).await?)
}

create_route!(register_patient, "patient.register", PatientInput);
create_route!(create_visit, "visit.create", VisitInput);
target_route!(assign, "visit.assign", OK, ReceiverInput);
target_route!(observation, "observation.record", CREATED, ObservationInput);
target_route!(encounter, "encounter.start", CREATED);
target_route!(note, "note.edit", CREATED, NoteInput);
target_route!(edit_note, "note.update", OK, EditNoteInput);
target_route!(freeze_note, "note.freeze", CREATED);
target_route!(sign_note, "note.sign", OK, SignInput);
target_route!(task, "task.create", CREATED, TaskInput);
target_route!(complete_task, "task.complete", OK, EvidenceInput);
target_route!(offer_handoff, "handoff.offer", CREATED, HandoffInput);
target_route!(accept_handoff, "handoff.accept", OK);
target_route!(decline_handoff, "handoff.decline", OK, ReasonInput);
target_route!(complete_visit, "visit.complete", OK, DispositionInput);

// --- administration ----------------------------------------------------------------

async fn configuration(Current(ws): Current) -> Reply {
    ok(administration::configuration(&ws).await?)
}

async fn members(Current(ws): Current, mut q: QueryArgs) -> Reply {
    let (after, limit) = (q.uuid("after"), q.limit(30));
    q.finish()?;
    ok(administration::staff(&ws, after.as_deref(), limit).await?)
}

async fn member(Current(ws): Current, Path(id): Path<String>, mut q: QueryArgs) -> Reply {
    let id = uuid_path("id", &id)?;
    let (after, limit) = (q.uuid("after"), q.limit(30));
    q.finish()?;
    ok(administration::detail(&ws, &id, after.as_deref(), limit).await?)
}

async fn coverage(Current(ws): Current, mut q: QueryArgs) -> Reply {
    let (after, limit) = (q.uuid("after"), q.limit(30));
    q.finish()?;
    ok(administration::coverage(&ws, after.as_deref(), limit).await?)
}

target_route!(configure, "facility.configure", OK, FacilityInput);
create_route!(create_unit, "unit.create", UnitInput);
target_route!(update_unit, "unit.update", OK, UnitUpdate);
create_route!(create_service, "service.create", ServiceInput);
target_route!(update_service, "service.update", OK, ServiceUpdate);
create_route!(invite, "member.invite", InviteInput);
target_route!(respond, "member.respond", OK, RespondInput);
target_route!(member_status, "member.status", OK, StatusInput);
target_route!(member_privileges, "member.privileges", OK, PrivilegeInput);
target_route!(member_duty, "member.duty", OK, DutyInput);
target_route!(
    member_review,
    "member.review",
    CREATED,
    CredentialReviewInput
);
target_route!(accept_coverage, "coverage.accept", OK);

// --- structured chart -----------------------------------------------------------------

target_route!(allergy, "allergy.record", CREATED, AllergyInput);
target_route!(medication, "medication.record", CREATED, MedicationInput);
target_route!(history, "history.record", CREATED, HistoryInput);
target_route!(condition, "condition.record", CREATED, ConditionInput);
target_route!(chart_review, "chart.review", CREATED, ChartReviewInput);

async fn fact_history(
    Current(ws): Current,
    Path((section, id)): Path<(String, String)>,
    mut q: QueryArgs,
) -> Reply {
    if !["allergy", "medication", "history", "condition"].contains(&section.as_str()) {
        return Err(AppError::validation(vec![crate::error::FieldError::new(
            &["path", "section"],
            "literal_error",
            "Input should be 'allergy', 'medication', 'history' or 'condition'",
        )]));
    }
    let id = uuid_path("id", &id)?;
    let (after, limit) = (q.int("after", 0, 0, i64::MAX), q.limit(30));
    q.finish()?;
    ok(chart::history(&ws, &section, &id, after, limit).await?)
}

// --- front door ----------------------------------------------------------------------

async fn search(Current(ws): Current, Body(input, _): Body<SearchInput>) -> Reply {
    ok(frontdoor::search(
        &ws,
        &input.query,
        input.after.as_deref(),
        input.limit as usize,
    )
    .await?)
}

async fn matches(Current(ws): Current, Body(input, _): Body<MatchInput>) -> Reply {
    ok(frontdoor::matches(&ws, &input).await?)
}

async fn identity(Current(ws): Current, Path(id): Path<String>) -> Reply {
    let id = uuid_path("id", &id)?;
    ok(frontdoor::identity(&ws, &id).await?)
}

async fn queue(Current(ws): Current, mut q: QueryArgs) -> Reply {
    let (service, after, limit) = (q.text("service", 1, 64), q.cursor(), q.limit(30));
    q.finish()?;
    ok(frontdoor::queue(&ws, service.as_deref(), after.as_deref(), limit).await?)
}

target_route!(identify, "patient.identify", CREATED, IdentifierInput);
target_route!(correct, "patient.correct", CREATED, CorrectInput);
target_route!(retire, "identifier.retire", OK, ReasonInput);
target_route!(resolve_identity, "identity.resolve", OK, ResolveInput);
target_route!(triage, "triage.record", CREATED, TriageInput);
target_route!(claim, "visit.claim", OK);
target_route!(close, "visit.close", OK, CloseInput);

// --- escalation and notifications -------------------------------------------------------

async fn inbox(Current(ws): Current, mut q: QueryArgs) -> Reply {
    let (after, limit) = (q.cursor(), q.limit(30));
    q.finish()?;
    ok(escalation::inbox(&ws, after.as_deref(), limit).await?)
}

async fn escalation_summary(Current(ws): Current) -> Reply {
    ok(escalation::summary(&ws).await?)
}

async fn notification_list(Current(ws): Current, mut q: QueryArgs) -> Reply {
    let (unread, after, limit) = (q.boolean("unread"), q.cursor(), q.limit(30));
    q.finish()?;
    ok(notifications::mine(&ws, unread, after.as_deref(), limit).await?)
}

target_route!(
    acknowledge_escalation,
    "escalation.acknowledge",
    OK,
    AcknowledgeInput
);
target_route!(read_notification, "notification.read", OK);

// --- account links -------------------------------------------------------------------

target_route!(request_link, "link.request", CREATED);
target_route!(end_link, "link.end", OK, ReasonInput);

async fn confirm_link(
    State(services): State<Arc<Services>>,
    Caller(holder): Caller,
    Body(input, _): Body<ConfirmInput>,
) -> Reply {
    services.link_attempts.begin(&holder.subject).await?;
    for authority_id in services.authorities() {
        let lease = services.tenants.lease(&authority_id)?;
        if let Some(link) =
            links::confirm(&lease.pool, &authority_id, &holder.subject, &input.code).await?
        {
            services.link_attempts.succeeded(&holder.subject).await?;
            return ok(link);
        }
    }
    Err(AppError::rule("link_code_unavailable", 409))
}

async fn my_links(State(services): State<Arc<Services>>, Caller(holder): Caller) -> Reply {
    let mut items = Vec::new();
    for authority_id in services.authorities() {
        let lease = services.tenants.lease(&authority_id)?;
        items.extend(links::mine(&lease.pool, &holder.subject).await?);
    }
    ok(json!({"items": items}))
}

async fn revoke_link(
    State(services): State<Arc<Services>>,
    Caller(holder): Caller,
    Path(id): Path<String>,
) -> Reply {
    let id = uuid_path("id", &id)?;
    for authority_id in services.authorities() {
        let lease = services.tenants.lease(&authority_id)?;
        if links::revoke(&lease.pool, &authority_id, &holder.subject, &id).await? {
            return ok(json!({"status": "ended"}));
        }
    }
    Err(AppError::rule("resource_unavailable", 404))
}

// --- scheduling ------------------------------------------------------------------------

async fn sessions(Current(ws): Current, mut q: QueryArgs) -> Reply {
    let service = q.text("service", 1, 64);
    let starting = q.aware("starting");
    let (after, limit) = (q.cursor(), q.limit(30));
    q.finish()?;
    // Sessions still running count as available to check in.
    let starting = starting.unwrap_or_else(|| now().plus_minutes(-12 * 60));
    ok(scheduling::sessions(&ws, service.as_deref(), starting, after.as_deref(), limit).await?)
}

async fn session_appointments(
    Current(ws): Current,
    Path(id): Path<String>,
    mut q: QueryArgs,
) -> Reply {
    let id = uuid_path("id", &id)?;
    let (after, limit) = (q.uuid("after"), q.limit(30));
    q.finish()?;
    ok(scheduling::session_appointments(&ws, &id, after.as_deref(), limit).await?)
}

async fn patient_appointments(
    Current(ws): Current,
    Path(id): Path<String>,
    mut q: QueryArgs,
) -> Reply {
    let id = uuid_path("id", &id)?;
    let (after, limit) = (q.uuid("after"), q.limit(30));
    q.finish()?;
    ok(scheduling::patient_appointments(&ws, &id, after.as_deref(), limit).await?)
}

create_route!(create_session, "session.create", SessionInput);
target_route!(update_session, "session.update", OK, SessionUpdate);
create_route!(book, "appointment.book", BookInput);
target_route!(cancel_appointment, "appointment.cancel", OK, ReasonInput);
target_route!(no_show, "appointment.no_show", OK, ReasonInput);
target_route!(
    reschedule,
    "appointment.reschedule",
    CREATED,
    RescheduleInput
);
target_route!(check_in, "appointment.checkin", OK);
target_route!(route_visit, "visit.route", CREATED, RouteInput);

// --- orders and laboratory -------------------------------------------------------------

async fn worklist(Current(ws): Current, mut q: QueryArgs) -> Reply {
    let (after, limit) = (q.cursor(), q.limit(30));
    q.finish()?;
    ok(laboratory::worklist(&ws, after.as_deref(), limit, false).await?)
}

async fn reported(Current(ws): Current, mut q: QueryArgs) -> Reply {
    let (after, limit) = (q.cursor(), q.limit(30));
    q.finish()?;
    ok(laboratory::worklist(&ws, after.as_deref(), limit, true).await?)
}

async fn result_reviews(Current(ws): Current, mut q: QueryArgs) -> Reply {
    let (after, limit) = (q.uuid("after"), q.limit(30));
    q.finish()?;
    ok(orders::reviews(&ws, after.as_deref(), limit).await?)
}

target_route!(create_order, "order.create", CREATED, OrderInput);
target_route!(cancel_order, "order.cancel", OK, ReasonInput);
target_route!(collect, "specimen.collect", CREATED, CollectInput);
target_route!(receive, "specimen.receive", OK, ReceiveInput);
target_route!(reject, "specimen.reject", OK, ReasonInput);
target_route!(report, "result.record", CREATED, ReportInput);
target_route!(update_report, "result.update", OK, ReportUpdate);
target_route!(verify, "result.verify", CREATED);
target_route!(acknowledge_result, "result.acknowledge", OK);
target_route!(resolve_result, "result.resolve", OK, ResultResolveInput);
target_route!(take_result, "result.take", OK);

// --- prescribing -----------------------------------------------------------------------

target_route!(
    draft_prescription,
    "prescription.draft",
    CREATED,
    PrescriptionInput
);
target_route!(
    update_prescription,
    "prescription.update",
    OK,
    PrescriptionContent
);
target_route!(freeze_prescription, "prescription.freeze", CREATED);
target_route!(
    issue_prescription,
    "prescription.issue",
    CREATED,
    IssueInput
);
target_route!(cancel_prescription, "prescription.cancel", OK, ReasonInput);

// --- account deletion fan-out target -----------------------------------------------------

/// user_service's deletion executor only (platform service token). Fences the account in
/// the control store and every clinical store and answers a signed receipt.
async fn purge(
    State(services): State<Arc<Services>>,
    ServiceCaller(caller): ServiceCaller,
    headers: HeaderMap,
    Path(user_id): Path<String>,
) -> Reply {
    if !caller.is_service() || caller.service.as_deref().is_none_or(str::is_empty) {
        return Err(AppError::Http {
            status: 403,
            detail: "service token required",
        });
    }
    if caller.service.as_deref() != Some("user_service") {
        return Err(AppError::Http {
            status: 403,
            detail: "service not permitted",
        });
    }
    let user_id = uuid_path("user_id", &user_id)?;
    let request_id = match headers.get("x-medapp-deletion-request") {
        None => None,
        Some(value) => Some(
            value
                .to_str()
                .ok()
                .and_then(|v| uuid::Uuid::parse_str(v).ok())
                .map(|u| u.to_string())
                .ok_or(AppError::Http {
                    status: 400,
                    detail: "X-MedApp-Deletion-Request is not a UUID",
                })?,
        ),
    };
    match erasure::run(&services, &user_id, request_id.as_deref()).await {
        Ok(deleted) => ok(erasure::purge_response(
            &user_id,
            request_id.as_deref(),
            deleted,
            &services.settings.jwt_secret,
        )?),
        Err(_) => Err(AppError::Body {
            status: 503,
            body: json!({"code": "PURGE_INCOMPLETE", "message": "a clinical store could not be purged; retry later"}),
        }),
    }
}

/// The handlers of one path and the HTTP methods they answer.
struct Operations {
    methods: MethodRouter<Arc<Services>>,
    names: Vec<&'static str>,
}

macro_rules! method {
    ($name:ident) => {
        fn $name<H, T>(handler: H) -> Operations
        where
            H: Handler<T, Arc<Services>>,
            T: 'static,
        {
            Operations {
                methods: axum::routing::$name(handler),
                names: vec![stringify!($name)],
            }
        }
    };
}
method!(get);
method!(post);
method!(patch);

impl Operations {
    fn post<H, T>(mut self, handler: H) -> Self
    where
        H: Handler<T, Arc<Services>>,
        T: 'static,
    {
        self.methods = self.methods.post(handler);
        self.names.push("post");
        self
    }
}

/// A router that remembers what it routes, so the contract tooling can compare the
/// executable inventory with the published OpenAPI document in both directions.
struct Table {
    router: Router<Arc<Services>>,
    operations: Vec<(&'static str, &'static str)>,
}

impl Table {
    fn new() -> Self {
        Table {
            router: Router::new(),
            operations: Vec::new(),
        }
    }

    fn route(mut self, path: &'static str, operations: Operations) -> Self {
        self.operations
            .extend(operations.names.iter().map(|method| (*method, path)));
        self.router = self.router.route(path, operations.methods);
        self
    }
}

pub const PREFIX: &str = "/v1/facilityos";

fn tables() -> (Table, Table) {
    let v1 = Table::new()
        .route("/contexts", get(list_contexts).post(select_context))
        .route("/patients", get(patients).post(register_patient))
        .route("/patients/search", post(search))
        .route("/patients/matches", post(matches))
        .route("/patients/{id}/chart", get(patient_chart))
        .route("/patients/{id}/visits", get(patient_visits))
        .route("/patients/{id}/identity", get(identity))
        .route("/patients/{id}/identifiers", post(identify))
        .route("/patients/{id}/demographics", post(correct))
        .route("/patients/{id}/medapp-link", post(request_link))
        .route("/patients/{id}/appointments", get(patient_appointments))
        .route("/patient-identifiers/{id}/retire", post(retire))
        .route("/identity-reviews/{id}/resolve", post(resolve_identity))
        .route("/patient-links/{id}/end", post(end_link))
        .route("/me/links", get(my_links))
        .route("/me/links/confirm", post(confirm_link))
        .route("/me/links/{id}/revoke", post(revoke_link))
        .route("/workforce", get(workforce))
        .route("/queue", get(queue))
        .route("/visits", post(create_visit))
        .route("/visits/{id}/assign", post(assign))
        .route("/visits/{id}/claim", post(claim))
        .route("/visits/{id}/close", post(close))
        .route("/visits/{id}/triage", post(triage))
        .route("/visits/{id}/route", post(route_visit))
        .route("/visits/{id}/observations", post(observation))
        .route("/visits/{id}/encounters", post(encounter))
        .route("/visits/{id}/tasks", post(task))
        .route("/visits/{id}/complete", post(complete_visit))
        .route("/visits/{id}/allergies", post(allergy))
        .route("/visits/{id}/medications", post(medication))
        .route("/visits/{id}/history", post(history))
        .route("/visits/{id}/conditions", post(condition))
        .route("/visits/{id}/chart-reviews", post(chart_review))
        .route("/visits/{id}/orders", post(create_order))
        .route("/visits/{id}/prescriptions", post(draft_prescription))
        .route("/chart-facts/{section}/{id}/history", get(fact_history))
        .route("/encounters/{id}/notes", post(note))
        .route("/notes/{id}", patch(edit_note))
        .route("/notes/{id}/sign-intents", post(freeze_note))
        .route("/sign-intents/{id}/finalize", post(sign_note))
        .route("/tasks/{id}/complete", post(complete_task))
        .route("/my-work", get(my_work))
        .route("/responsibility-scopes/{id}/handoffs", post(offer_handoff))
        .route("/handoffs/{id}/accept", post(accept_handoff))
        .route("/handoffs/{id}/decline", post(decline_handoff))
        .route("/operations/{id}", get(operation))
        .route("/administration/configuration", get(configuration))
        .route("/administration/escalations", get(escalation_summary))
        .route("/administration/facilities/{id}", patch(configure))
        .route("/administration/units", post(create_unit))
        .route("/administration/units/{id}", patch(update_unit))
        .route("/administration/services", post(create_service))
        .route("/administration/services/{id}", patch(update_service))
        .route("/administration/members", get(members).post(invite))
        .route("/administration/members/{id}", get(member))
        .route("/administration/members/{id}/status", post(member_status))
        .route(
            "/administration/members/{id}/privileges",
            post(member_privileges),
        )
        .route("/administration/members/{id}/duty", post(member_duty))
        .route("/administration/members/{id}/reviews", post(member_review))
        .route("/members/{id}/respond", post(respond))
        .route("/coverage", get(coverage))
        .route("/coverage/{id}/accept", post(accept_coverage))
        .route("/service-inbox", get(inbox))
        .route(
            "/escalations/{id}/acknowledge",
            post(acknowledge_escalation),
        )
        .route("/notifications", get(notification_list))
        .route("/notifications/{id}/read", post(read_notification))
        .route("/sessions", get(sessions).post(create_session))
        .route("/sessions/{id}", patch(update_session))
        .route("/sessions/{id}/appointments", get(session_appointments))
        .route("/appointments", post(book))
        .route("/appointments/{id}/cancel", post(cancel_appointment))
        .route("/appointments/{id}/no-show", post(no_show))
        .route("/appointments/{id}/reschedule", post(reschedule))
        .route("/appointments/{id}/check-in", post(check_in))
        .route("/orders/{id}/cancel", post(cancel_order))
        .route("/orders/{id}/specimens", post(collect))
        .route("/orders/{id}/reports", post(report))
        .route("/specimens/{id}/receive", post(receive))
        .route("/specimens/{id}/reject", post(reject))
        .route("/laboratory/worklist", get(worklist))
        .route("/laboratory/reported", get(reported))
        .route("/laboratory/reports/{id}", patch(update_report))
        .route("/laboratory/reports/{id}/verify", post(verify))
        .route("/result-reviews", get(result_reviews))
        .route("/result-reviews/{id}/acknowledge", post(acknowledge_result))
        .route("/result-reviews/{id}/resolve", post(resolve_result))
        .route("/result-reviews/{id}/take", post(take_result))
        .route("/prescriptions/{id}", patch(update_prescription))
        .route(
            "/prescriptions/{id}/issue-intents",
            post(freeze_prescription),
        )
        .route("/prescriptions/{id}/cancel", post(cancel_prescription))
        .route("/prescription-intents/{id}/issue", post(issue_prescription));
    let root = Table::new().route("/internal/accounts/{user_id}/purge", post(purge));
    (v1, root)
}

pub fn router() -> Router<Arc<Services>> {
    let (v1, root) = tables();
    root.router.nest(PREFIX, v1.router)
}

/// Every routed operation as (lower-case method, full path), in route order.
pub fn inventory() -> Vec<(&'static str, String)> {
    let (v1, root) = tables();
    v1.operations
        .into_iter()
        .map(|(method, path)| (method, format!("{PREFIX}{path}")))
        .chain(
            root.operations
                .into_iter()
                .map(|(method, path)| (method, path.to_string())),
        )
        .collect()
}
