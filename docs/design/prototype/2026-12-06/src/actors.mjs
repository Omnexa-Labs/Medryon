export function actorFor(id) {
  if (["WF03", "WF04", "WF05"].includes(id)) return "admin";
  if (["WF15", "WF16", "WF18", "WF36", "CF03"].includes(id))
    return "laboratory";
  if (["WF40", "WF41"].includes(id)) return "access";
  if (["WF13"].includes(id)) return "pharmacy";
  if (["WF14"].includes(id)) return "nursing";
  if (id === "WF37") return "receiving";
  if (
    [
      "WF08",
      "WF09",
      "WF10",
      "WF11",
      "WF12",
      "WF22",
      "WF35",
      "WF38",
      "WF42",
      "WF43",
      "CF02",
      "CF05",
    ].includes(id)
  )
    return "clinical";
  return id;
}
export const actors = {
  admin: [
    "Institution administration",
    "Hospital configuration",
    "Jordan Lee",
    "Administrative appointment",
    "JL",
  ],
  clinical: [
    "General Medicine",
    "Clinical workspace",
    "Dr Alex Morgan",
    "Clinical appointment",
    "AM",
  ],
  laboratory: [
    "Laboratory services",
    "Diagnostic workspace",
    "Sam Taylor",
    "Laboratory appointment",
    "ST",
  ],
  access: [
    "Patient access",
    "Registration workspace",
    "Riley James",
    "Patient-access appointment",
    "RJ",
  ],
  pharmacy: [
    "Pharmacy services",
    "Medicines workspace",
    "Robin Chen",
    "Pharmacy appointment",
    "RC",
  ],
  nursing: [
    "General Medicine",
    "Nursing workspace",
    "Casey Mensah",
    "Nursing appointment",
    "CM",
  ],
  receiving: [
    "Receiving care team",
    "Clinical workspace",
    "Dr Jamie Ellis",
    "Receiving appointment",
    "JE",
  ],
};
export function actorDetails(s) {
  return [
    ...(actors[actorFor(s.id)] || [
      s.context,
      s.area,
      s.role,
      "Scoped appointment",
      "SP",
    ]),
  ];
}
const clinicalMap = {
  "My work": "WF08",
  "My care work": "WF08",
  "Patient & team lists": "WF09",
  "Assigned patients": "WF09",
  Requests: "WF10",
  "Evidence review": "WF11",
  Handover: "WF22",
  Responsibilities: "WF22",
  "Medication orders": "WF12",
  Assessment: "WF42",
  Observations: "WF42",
  "Continuing care": "WF43",
  "Pending follow-up": "WF43",
};
export function navTarget(s, label, index) {
  if (actorFor(s.id) === "admin")
    return ["WF03", "WF04", "WF05", "WF24", "WF26"][index];
  if (actorFor(s.id) === "laboratory")
    return ["WF15", "WF16", "WF16", "WF18", "WF18"][index];
  if (actorFor(s.id) === "access")
    return ["WF40", "WF40", "WF41", "WF41", "WF43"][index];
  return clinicalMap[label] || null;
}
export const journeys = [
  ["Institution setup", ["WF03", "WF04", "WF05", "WF06"]],
  ["Arrival to continuing care", ["WF40", "WF41", "WF07", "WF08", "WF42", "WF09", "WF43"]],
  [
    "Request, result & review",
    ["WF09", "WF10", "WF36", "WF16", "WF18", "WF11"],
  ],
  ["Procedure & recovery", ["WF19", "WF20", "WF21", "WF22", "WF37"]],
  ["Medicines lifecycle", ["WF12", "WF38", "WF13", "WF14"]],
  ["Operations & governance", ["WF24", "WF25", "WF26", "WF27", "WF35"]],
  [
    "Science & learning",
    ["WF28", "WF29", "WF30", "WF31", "WF32", "WF33", "WF34"],
  ],
  ["Institution configurations", ["CF02", "CF03", "CF04", "CF05"]],
  ["Access & recovery", ["WF01", "WF02", "WF39", "WF35"]],
];
