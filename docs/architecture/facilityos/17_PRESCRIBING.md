# Prescribing implementation contract

2026-10-06 · Stage B of the [completion plan](15_COMPLETION_PLAN.md) · F07/F12/F13/F15.

This additive contract implements part of the [reconciled specification](01_RECONCILED_SPECIFICATION.md); it does not change its frozen baseline or qualify a clinical release.

## What a prescription is

The responsible clinician of an active visit writes a prescription of one to twenty medicines. Each medicine has a name, form, strength, dose, route, frequency, duration, quantity to supply and indication, with optional instructions. The prescription has a valid-until date, a number of allowed repeats from 0 to 11 and an optional note.

**The medicine is named in text.** There is no medicines catalogue, no ingredient or strength normalisation and no terminology. An optional code is stored as unvalidated. The specification's canonical medication identity is not met by this increment.

| State | Meaning |
| --- | --- |
| `draft` | Editable by its author only; not visible to nursing |
| `issued` | An immutable issued record exists |
| `cancelled` | Withdrawn with a reason; a draft can be discarded the same way |
| `replaced` | A newer prescription issued in the same visit named this one |

## Review and issue

Issuing reuses the note-signing mechanism: a frozen review, then an institutional attestation.

1. **Freeze.** The server freezes the exact content with the safety information below, a challenge, the chart revision, the clinician's responsibility and membership versions, and the signing key in force. The review expires after five minutes.
2. **Issue.** The clinician confirms two things: the prescription itself, and that they have read the safety information and know what was not checked. The server then checks nothing changed since the freeze and writes the issued record with the attestation.

A changed draft, a new or corrected chart fact, a merge or split of the patient's records, a handoff, a changed credential or a changed signing key makes the review unusable; the clinician reviews again. Issuing changes the chart revision, so a note review frozen earlier must also be redone.

The issued record is append-only and PostgreSQL rejects update, delete and truncate on it. It keeps the content, the safety information the clinician saw, any override reason, the attestation and the prescriber's name. As with notes, the attestation is institutional, not a personal legal signature.

## Safety information

The frozen review contains, from the patient's chart at that moment and across merged records:

- every current recorded allergy, with reaction, severity and certainty;
- whether the allergy list was reviewed at this visit, not reviewed, or reviewed before it changed;
- every medicine the patient is recorded as currently taking;
- a **literal name comparison**: a prescribed medicine that shares a whole word of four or more letters with a recorded allergy is flagged, and issuing it requires a stated reason, which is kept on the issued record.

**That comparison is the only automated check.** It matches "Penicillin V" to a recorded "Penicillin" allergy. It does not know that amoxicillin is a penicillin, and no match is not evidence of safety. The review states this, and states that interactions, duplicate therapy and dose range are **not checked** because no approved medicines knowledge source is connected. Nothing is taken from model memory and no rule is invented. An empty allergy list is shown as "none recorded", never as "no allergies".

## Withdraw and replace

Whoever is currently responsible for the visit can withdraw an issued prescription with a reason; the issued record stays, marked withdrawn. A replacement is a new prescription that names the one it replaces. The earlier one becomes `replaced` only when the replacement is issued. Authority follows responsibility: after an accepted handoff the new clinician can withdraw, and the previous one cannot.

**Nothing tells a pharmacy.** There is no pharmacist review or supply yet (stage C), so a withdrawal reaches nobody outside the chart. A printed copy that has left the facility is not recalled.

## Access decision

| Action | Clinician | Nurse | Others |
| --- | --- | --- | --- |
| Draft, edit own draft, freeze, issue | Responsible for the active visit | No | No |
| Withdraw, replace | Currently responsible for the visit | No | No |
| See issued and withdrawn prescriptions in the chart | With chart access | With chart access | No |
| See an unissued draft | With chart access | No | No |

New clinician privileges: `prescription.draft`, `prescription.update`, `prescription.freeze`, `prescription.issue`, `prescription.cancel`. **Migration grants none.** They are also subject to the credential issuer's ceiling.

## Routes

`POST /visits/{id}/prescriptions`, `PATCH /prescriptions/{id}`, `POST /prescriptions/{id}/issue-intents`, `POST /prescription-intents/{id}/issue`, `POST /prescriptions/{id}/cancel`. The chart adds `prescriptions` and `issued_prescriptions` for the selected visit. The staff workspace adds a **Prescriptions** tab and prints one issued prescription at a time.

## Migration

Tenant head `fos_tenant_0012` adds the draft, review and issued tables. The existing EHR prescribing service and its pharmacy handoff are unchanged and not connected.

## Known limits

- No medicines catalogue, canonical identity, units or structured dose; all fields are text.
- No interaction, duplicate-therapy, dose, renal, pregnancy or age check.
- The allergy comparison is by shared word only.
- Repeats are a number on the prescription; nothing counts supplies against them until stage C.
- No future-dated start, no controlled-medicine rules and no prescriber-type restrictions beyond the privilege.
- A replacement must be written in the same visit as the prescription it replaces.
- The prescription is not sent to the patient's MedAPP record or to any pharmacy.

## Acceptance scope

Exercise role denials, draft and edit, the frozen safety content, issue with replay, immutability, the stale-review cases (new fact, edited draft), the override requirement, allergy-review states, validity, withdraw, replace, authority after handoff, and a populated schema upgrade. G07 is not passed: canonical identity, approved safety data and routing to a pharmacy remain open.
