import type { LabResult, ResultValue } from "@/lib/types";

const flags: Record<string, string> = {
  normal: "Within range",
  abnormal: "Abnormal",
  critical: "Critical",
  not_assessed: "Not assessed",
};

export function ValuesTable({ values }: { values: ResultValue[] }) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Test</th>
            <th>Value</th>
            <th>Reference</th>
            <th>Laboratory flag</th>
          </tr>
        </thead>
        <tbody>
          {values.map((v, index) => (
            <tr key={index}>
              <td>{v.analyte}</td>
              <td>
                {v.value} {v.unit}
              </td>
              <td>{v.reference_range || "Not stated"}</td>
              <td className={v.flag === "critical" ? "chart-warning" : ""}>
                {flags[v.flag] || v.flag}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One verified report version with who verified it. Flags are the laboratory's, not computed. */
export function ResultView({
  result,
  latest,
}: {
  result: LabResult;
  latest: boolean;
}) {
  return (
    <article className={`chart-fact ${latest ? "" : "chart-error-entry"}`}>
      <h3>
        {result.critical ? "Critical result · " : ""}
        {result.status === "amended"
          ? `Amended report, version ${result.revision}`
          : "Final report"}
        {latest ? "" : " (replaced by a later version)"}
      </h3>
      <ValuesTable values={result.values} />
      {result.comment ? <p>Laboratory comment: {result.comment}</p> : null}
      {result.amendment_reason ? (
        <p>Reason for amendment: {result.amendment_reason}</p>
      ) : null}
      <small>
        Verified by {result.verifier_name} ·{" "}
        {new Date(result.verified_at).toLocaleString()}
        {result.self_verified
          ? " · entered and verified by the same person"
          : ""}
      </small>
    </article>
  );
}
