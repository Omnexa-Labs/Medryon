from datetime import timedelta

from app.domain.errors import require
from app.domain.records import Draft, Observation, SignedNote, SignIntent, identifier

from .commands import Commands, Context, digest
from .ports import Signer


def signature_payload(draft: Draft, intent: SignIntent, authority: str, epoch: int) -> dict:
    return {
        "authority": authority,
        "epoch": epoch,
        "facility_id": draft.facility_id,
        "patient_id": draft.patient_id,
        "visit_id": draft.visit_id,
        "encounter_id": draft.encounter_id,
        "author_id": draft.author_id,
        "draft_id": draft.id,
        "draft_version": draft.version,
        "content": draft.content,
        "amends_id": draft.amends_id,
        "challenge": intent.challenge,
        "chart_revision": intent.chart_revision,
        "scope_id": intent.scope_id,
        "scope_version": intent.scope_version,
        "membership_version": intent.membership_version,
        "signing_key_id": intent.signing_key_id,
        "signing_scheme": intent.signing_scheme,
        "signing_approval_reference": intent.signing_approval_reference,
    }


async def record_observation(c: Context) -> Observation:
    visit = await c.load("visit", c.command.target_id)
    require(visit.status in {"registered", "active"}, "visit_not_open", 409)
    if c.member.role != "nurse":
        await c.owns(visit.id)
    amends_id = c.command.payload.get("amends_id")
    if amends_id:
        original = await c.load("observation", amends_id)
        require(
            original.patient_id == visit.patient_id and original.visit_id == visit.id,
            "patient_context_mismatch",
        )
    observation = Observation(
        facility_id=visit.facility_id,
        patient_id=visit.patient_id,
        visit_id=visit.id,
        performer_id=c.member.id,
        **c.command.payload,
    )
    require(observation.effective_at <= c.at, "observation_time_in_future")
    await c.uow.records.save(observation, new=True)
    await c.touch_chart(visit.patient_id)
    return observation


async def create_draft(c: Context) -> Draft:
    encounter = await c.load("encounter", c.command.target_id)
    require(encounter.status in {"in_progress", "signed"}, "encounter_not_open", 409)
    amends_id = c.command.payload.get("amends_id")
    if amends_id:
        original = await c.load("signed_note", amends_id)
        require(
            original.patient_id == encounter.patient_id and original.encounter_id == encounter.id,
            "patient_context_mismatch",
        )
    else:
        require(encounter.status == "in_progress", "amendment_reference_required", 409)
    draft = Draft(
        facility_id=encounter.facility_id,
        patient_id=encounter.patient_id,
        visit_id=encounter.visit_id,
        encounter_id=encounter.id,
        author_id=c.member.id,
        **c.command.payload,
    )
    await c.uow.records.save(draft, new=True)
    return draft


async def edit_draft(c: Context) -> Draft:
    draft = await c.load("draft", c.command.target_id)
    require(draft.author_id == c.member.id and draft.status == "draft", "draft_not_editable", 409)
    draft.content = c.command.payload["content"]
    await c.change(draft)
    return draft


async def create_sign_intent(c: Context, signer: Signer) -> SignIntent:
    draft = await c.load("draft", c.command.target_id)
    require(draft.author_id == c.member.id and draft.status == "draft", "draft_not_signable", 409)
    scope = await c.owns(draft.visit_id)
    patient = await c.load("patient", draft.patient_id)
    intent = SignIntent(
        facility_id=draft.facility_id,
        patient_id=draft.patient_id,
        visit_id=draft.visit_id,
        draft_id=draft.id,
        author_id=c.member.id,
        challenge=identifier(),
        payload_hash="",
        draft_version=draft.version,
        chart_revision=patient.chart_revision,
        scope_id=scope.id,
        scope_version=scope.version,
        membership_version=c.member.version,
        signing_key_id=signer.key_id,
        signing_scheme=signer.scheme,
        signing_approval_reference=signer.approval_reference,
        expires_at=c.at + timedelta(minutes=5),
    )
    intent.payload_hash = digest(
        signature_payload(draft, intent, c.actor.authority_id, c.actor.epoch)
    )
    await c.uow.records.save(intent, new=True)
    return intent


def install(commands: Commands, signer: Signer) -> None:
    async def freeze(c: Context) -> SignIntent:
        return await create_sign_intent(c, signer)

    async def finalize_sign(c: Context) -> SignedNote:
        intent = await c.load("sign_intent", c.command.target_id)
        require(
            intent.author_id == c.member.id
            and intent.status == "frozen"
            and intent.expires_at > c.at,
            "sign_intent_unavailable",
            409,
        )
        require(
            c.command.payload["professional_confirmation"], "professional_confirmation_required"
        )
        require(c.command.payload["challenge"] == intent.challenge, "sign_challenge_mismatch", 409)
        require(
            (signer.key_id, signer.scheme, signer.approval_reference)
            == (intent.signing_key_id, intent.signing_scheme, intent.signing_approval_reference),
            "signing_authority_changed",
            409,
        )
        draft = await c.load("draft", intent.draft_id)
        scope = await c.owns(draft.visit_id)
        patient = await c.load("patient", draft.patient_id)
        require(
            draft.status == "draft"
            and draft.version == intent.draft_version
            and patient.chart_revision == intent.chart_revision
            and scope.id == intent.scope_id
            and scope.version == intent.scope_version
            and c.member.version == intent.membership_version,
            "sign_context_changed",
            409,
        )
        require(
            digest(signature_payload(draft, intent, c.actor.authority_id, c.actor.epoch))
            == intent.payload_hash,
            "sign_content_changed",
            409,
        )
        # Signature was obtained by SigningWorkflow before this transaction opened.
        signature = c.command.evidence["signature"]
        note = SignedNote(
            facility_id=draft.facility_id,
            patient_id=draft.patient_id,
            visit_id=draft.visit_id,
            encounter_id=draft.encounter_id,
            draft_id=draft.id,
            intent_id=intent.id,
            author_id=c.member.id,
            content=draft.content,
            amends_id=draft.amends_id,
            payload_hash=intent.payload_hash,
            signature=signature,
            signing_key_id=signer.key_id,
            signing_scheme=signer.scheme,
            signing_approval_reference=signer.approval_reference,
        )
        await c.uow.records.save(note, new=True)
        draft.status = "signed"
        intent.status = "consumed"
        await c.change(draft)
        await c.change(intent)
        encounter = await c.load("encounter", draft.encounter_id)
        encounter.status = "signed"
        await c.change(encounter)
        await c.touch_chart(patient.id)
        return note

    commands.register("observation.record", record_observation, "visit")
    commands.register("note.edit", create_draft, "encounter", scope_required=True)
    commands.register("note.update", edit_draft, "draft", scope_required=True)
    commands.register("note.freeze", freeze, "draft", scope_required=True)
    commands.register("note.sign", finalize_sign, "sign_intent", scope_required=True)
