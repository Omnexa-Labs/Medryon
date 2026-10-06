import type { SafetyReview } from "./types";

const reviews: Record<string, string> = {
  not_reviewed: "The allergy list has not been reviewed at this visit.",
  review_out_of_date:
    "The allergy list changed after it was reviewed at this visit.",
  reviewed: "The allergy list was reviewed at this visit.",
  none_reported: "No current allergies were reported at this visit's review.",
  unable_to_review: "The allergy list could not be reviewed at this visit.",
};

/** What was on the chart when the prescription was frozen, and what nobody checked. */
export function SafetyPanel({ safety }: { safety: SafetyReview }) {
  return (
    <section className="allergy-summary" aria-label="Safety information">
      <h3>Recorded allergies</h3>
      {safety.allergies.length ? (
        <ul>
          {safety.allergies.map((a) => (
            <li key={a.id}>
              {a.label} · {a.reaction} · {a.severity} · {a.certainty}
            </li>
          ))}
        </ul>
      ) : (
        <p>
          No current allergy is recorded. This is not a statement that the
          patient has none.
        </p>
      )}
      <p>{reviews[safety.allergy_review] || safety.allergy_review}</p>
      {safety.name_matches.map((m) => (
        <p
          className="chart-warning"
          role="alert"
          key={`${m.item}:${m.allergy}`}
        >
          {m.medication} has the same name as the recorded allergy “{m.allergy}
          ”. Issuing needs your stated reason.
        </p>
      ))}
      <h3>Medicines the patient is recorded as taking</h3>
      {safety.medications.length ? (
        <ul>
          {safety.medications.map((m) => (
            <li key={m.id}>
              {m.label} · {m.dose} · {m.frequency}
            </li>
          ))}
        </ul>
      ) : (
        <p>None recorded.</p>
      )}
      <h3>Not checked by the system</h3>
      <p>
        Interactions, duplicate therapy and dose range are not checked: no
        approved medicines knowledge source is connected. Allergies are compared
        by name only. Check these yourself.
      </p>
    </section>
  );
}
