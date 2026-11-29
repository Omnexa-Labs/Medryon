//! Byte-level parity with the Python service. Every expected value below was produced by
//! running the Python implementation (`app.domain.frontdoor`, `app.domain.prescribing`,
//! `app.application.commands.digest` and pydantic `model_dump()`) on 2026-11-14.
//! A mismatch means stored name keys, frozen signing payload hashes or idempotency
//! receipts would stop agreeing across the implementation change.

use facilityos::application::catalog;
use facilityos::application::commands::payload_hash;
use facilityos::canonical::digest;
use facilityos::domain::frontdoor::{name_key, normalize_identifier};
use facilityos::domain::policies::Actor;
use facilityos::domain::prescribing::words;
use serde_json::{json, Value};

#[test]
fn name_keys_match_python() {
    let cases = [
        ("Ama Demo", "ama demo"),
        ("  Kofi  ANNAN-Mensah ", "annan kofi mensah"),
        ("Ẹ̀yọ́ Àdùnní", "adunni eyo"),
        ("Straße Kofi", "kofi strasse"),
        ("Ｚｏｅ　Ｗｉｄｅ", "wide zoe"),
        ("O'Brien, Mary-Jane", "brien jane mary o"),
        ("Nguyễn Văn A", "a nguyen van"),
        ("Æsa Ørsted", "æsa ørsted"),
        ("Ama_Demo 2nd", "2nd ama demo"),
        ("İlker ŞAHİN", "ilker sahin"),
        ("ǅemal ǈuba", "dzemal ljuba"),
        ("Ⅻ Louis", "louis xii"),
        ("Kwame 42", "42 kwame"),
    ];
    for (input, expected) in cases {
        assert_eq!(name_key(input), expected, "name_key({input:?})");
    }
}

#[test]
fn identifiers_normalize_like_python() {
    let cases = [
        ("phone", "+233 (0)24 412-3456", "244123456"),
        ("phone", "024 412 3456", "244123456"),
        ("phone", "٠٢٤٤١٢٣٤٥٦", "٢٤٤١٢٣٤٥٦"),
        ("national_id", "gha-123 456.7/8", "GHA12345678"),
        ("health_insurance", "nhis ß-12", "NHISSS12"),
        ("external_mrn", "  mrn\t77 ", "MRN77"),
    ];
    for (system, value, expected) in cases {
        assert_eq!(
            normalize_identifier(system, value),
            expected,
            "{system} {value:?}"
        );
    }
}

#[test]
fn allergy_name_words_match_python() {
    let words_of = |text: &str| words(text).into_iter().collect::<Vec<_>>();
    assert_eq!(
        words_of("Amoxicillin 500 mg capsule"),
        ["amoxicillin", "capsule"]
    );
    assert_eq!(
        words_of("Penicillin-V potassium"),
        ["penicillin", "potassium"]
    );
}

#[test]
fn signing_payload_digest_matches_python() {
    let payload = json!({
        "authority": "a", "epoch": 1, "content": "Héllo\n\"quoted\" — note ✓ 😀", "amends_id": null,
        "items": [{"medication": "Amoxicillin", "quantity": "21"}],
        "safety": {"checks": {"x": "y"}, "name_matches": [], "n": [1, 2.5]},
    });
    assert_eq!(
        digest(&payload),
        "38dca627a6e254475e2622b0bee92b775220e3148064551bb2700023ebea49c3"
    );
}

/// action, payload, target, version, expected hash
type Case = (
    &'static str,
    Value,
    Option<&'static str>,
    Option<i32>,
    &'static str,
);

/// The digest of action + `model_dump()` + target + version + actor, after validation
/// (whitespace stripping, defaults, ISO date normalization, the caller's UTC offset).
#[test]
fn idempotency_payload_hashes_match_python() {
    let actor = Actor::new(
        "6f1c2c3e-0000-4000-8000-000000000001",
        "m-1",
        "f-1",
        "auth",
        3,
    );
    let cases: [Case; 4] = [
        (
            "observation.record",
            json!({"concept": "temperature", "value": " 36.8 ", "unit": "Cel", "effective_at": "2026-11-14T10:15:30.25+01:00"}),
            Some("v-1"),
            Some(2),
            "cc5e673e6f2c4045ffc6ffbd99511b32ef96bb360bda49373462ca1be9ecc068",
        ),
        (
            "patient.register",
            json!({"mrn": " MRN-9 ", "display_name": "Ama  Demo", "date_of_birth": "19900102", "identifiers": [{"system": "phone", "value": "024 412 3456"}]}),
            None,
            None,
            "07be5dec6718453bbcf5d1b870964de8559c9db2f5e349d1d59aa1031cd52f51",
        ),
        (
            "task.create",
            json!({"title": "Call back", "due_at": "2026-11-15T08:00:00Z"}),
            Some("v-2"),
            Some(5),
            "0b5ffea5575d1ee24321847d8d6aea7ec081f1c975c6f60aa7c9c15eb2ccb1d9",
        ),
        (
            "prescription.draft",
            json!({"items": [{"medication": "Amoxicillin", "form": "capsule", "strength": "500 mg", "dose": "1", "route": "oral",
                "frequency": "tid", "duration": "7 days", "quantity": "21", "indication": "infection"}], "valid_until": "2026-12-01"}),
            Some("v-3"),
            Some(4),
            "99379c4e778b8b314151dd2d1c238bb6ca6c190d42aa501c80f57ff0b3189ff0",
        ),
    ];
    for (action, payload, target, version, expected) in cases {
        let command = catalog::build(action, "key", &payload, target, version).unwrap();
        assert_eq!(payload_hash(&actor, &command), expected, "{action}");
    }
}
