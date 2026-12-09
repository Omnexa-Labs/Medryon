export const screens = [
  {
    "id": "WF01",
    "area": "Entry",
    "title": "Workspace access",
    "context": "Staff access",
    "role": "Authenticated staff",
    "kind": "access",
    "profiles": [
      "WS-01",
      "WS-06"
    ],
    "workflows": [],
    "primary": "Contact workforce support",
    "nav": [],
    "note": "No active appointment. Do not expose the hospital department catalogue.",
    "links": [
      [
        "WF02",
        "After an authorised assignment is established"
      ]
    ],
    "message": "No active workspace assignment",
    "description": "Your hospital workforce team manages department and service appointments. Existing recovery work remains protected."
  },
  {
    "id": "WF02",
    "area": "Entry",
    "title": "Your assigned workspaces",
    "context": "Staff access",
    "role": "Existing authorised appointments",
    "kind": "contexts",
    "profiles": [
      "WS-01",
      "WS-06"
    ],
    "workflows": [],
    "primary": "Enter selected workspace",
    "nav": [],
    "note": "Only explicit active appointments appear. A single appointment opens directly.",
    "links": [
      [
        "WF03",
        "Administration appointment"
      ],
      [
        "WF08",
        "Clinical appointment"
      ],
      [
        "WF15",
        "Diagnostic appointment"
      ]
    ],
    "rows": [
      [
        "Institution administration",
        "Administrative appointment",
        "Active"
      ],
      [
        "Assigned clinical service",
        "Professional appointment",
        "Active"
      ],
      [
        "Assigned diagnostic service",
        "Reporting appointment",
        "Active"
      ]
    ]
  },
  {
    "id": "WF03",
    "area": "Administration",
    "title": "Institution overview",
    "context": "Institution administration",
    "role": "Hospital administrator",
    "kind": "institution",
    "profiles": [
      "WS-01"
    ],
    "workflows": [
      "W10"
    ],
    "primary": "Review service readiness",
    "nav": [
      "Institution overview",
      "Departments & services",
      "Workforce",
      "Resources",
      "Governance"
    ],
    "selected": 0,
    "note": "Institution structure and readiness. Clinical charts are outside this appointment.",
    "links": [
      [
        "WF04",
        "Open a configured service"
      ],
      [
        "WF05",
        "Manage staff appointments"
      ],
      [
        "WF26",
        "Review institutional actions"
      ]
    ]
  },
  {
    "id": "WF04",
    "area": "Administration",
    "title": "Department & service configuration",
    "context": "Institution administration",
    "role": "Authorised service administrator",
    "kind": "form",
    "profiles": [
      "WS-01",
      "WS-04"
    ],
    "workflows": [
      "W10"
    ],
    "primary": "Submit configuration for review",
    "nav": [
      "Institution overview",
      "Departments & services",
      "Workforce",
      "Resources",
      "Governance"
    ],
    "selected": 1,
    "fields": [
      [
        "Service name",
        "Locally configured department or service"
      ],
      [
        "Delivery arrangement",
        "On site / network site / external / not offered"
      ],
      [
        "Accountable owner",
        "Named service lead"
      ],
      [
        "Readiness prerequisites",
        "Staff, privileges, resources and service links"
      ]
    ],
    "side": [
      [
        "Lifecycle",
        "Draft configuration"
      ],
      [
        "Existing work",
        "Retained during service changes"
      ],
      [
        "Approval",
        "Required before activation"
      ]
    ],
    "note": "A service can be combined or split locally. Activation is separate from a saved draft.",
    "links": [
      [
        "WF05",
        "Review staff appointments"
      ],
      [
        "WF24",
        "Resolve resource prerequisites"
      ],
      [
        "WF07",
        "Activated service workspace"
      ]
    ]
  },
  {
    "id": "WF05",
    "area": "Administration",
    "title": "Staff appointments",
    "context": "Workforce administration",
    "role": "Workforce manager",
    "kind": "assignment",
    "profiles": [
      "WS-02"
    ],
    "workflows": [
      "W10"
    ],
    "primary": "Add department assignment",
    "nav": [
      "Institution overview",
      "Departments & services",
      "Workforce",
      "Resources",
      "Governance"
    ],
    "selected": 2,
    "note": "Administrator assigns the service, function and validity. Professional privileges have separate approval.",
    "links": [
      [
        "WF06",
        "Request credential / privilege review"
      ],
      [
        "WF02",
        "Assignment appears at staff entry"
      ],
      [
        "WF22",
        "Resolve owned work before removing an assignment"
      ]
    ]
  },
  {
    "id": "WF06",
    "area": "Administration",
    "title": "Professional authority review",
    "context": "Professional governance",
    "role": "Designated credential / privilege reviewer",
    "kind": "review",
    "profiles": [
      "WS-03"
    ],
    "workflows": [
      "W10"
    ],
    "primary": "Record authorised decision",
    "nav": [
      "Review inbox",
      "Credentials",
      "Privileges",
      "Restrictions",
      "Decision history"
    ],
    "selected": 0,
    "fields": [
      [
        "Request",
        "Procedure or activity-specific scope"
      ],
      [
        "Professional evidence",
        "Verification, restrictions and validity"
      ],
      [
        "Reviewer authority",
        "Designated independent approval scope"
      ],
      [
        "Decision and reason",
        "Approve with conditions / request evidence / decline"
      ]
    ],
    "side": [
      [
        "Appointment",
        "Separate workforce record"
      ],
      [
        "Evidence",
        "Review required"
      ],
      [
        "Effect",
        "No self-granted privilege"
      ]
    ],
    "note": "An administrative assignment never proves professional eligibility.",
    "links": [
      [
        "WF05",
        "Return appointment / restriction outcome"
      ],
      [
        "WF35",
        "Revoked or expired authority state"
      ]
    ]
  },
  {
    "id": "WF07",
    "area": "Coordination",
    "title": "Service coordination",
    "context": "Assigned department / service",
    "role": "Service lead or duty coordinator",
    "kind": "queue",
    "profiles": [
      "WS-04"
    ],
    "workflows": [
      "W01",
      "W02",
      "W03",
      "W04",
      "W05",
      "W06",
      "W07",
      "W08",
      "W09",
      "W10"
    ],
    "primary": "Review incoming work",
    "nav": [
      "Service overview",
      "Incoming requests",
      "Team & duty coverage",
      "Capacity",
      "Escalations"
    ],
    "selected": 0,
    "heads": [
      "Work item",
      "Responsibility",
      "State",
      "Next action"
    ],
    "rows": [
      [
        "Incoming service request",
        "Receiving team",
        "Triage required",
        "Review"
      ],
      [
        "Coverage change",
        "Duty coordinator",
        "Handover pending",
        "Coordinate"
      ],
      [
        "Capacity exception",
        "Resource owner",
        "Alternative required",
        "Escalate"
      ]
    ],
    "side": [
      [
        "Duty coverage",
        "Explicit active assignments"
      ],
      [
        "Patient access",
        "Evaluated by purpose and relationship"
      ],
      [
        "Department role",
        "Does not grant all chart access"
      ]
    ],
    "note": "Allocate work only within delegated authority; clinical and resource ownership remain distinct.",
    "links": [
      [
        "WF08",
        "Open professional worklist"
      ],
      [
        "WF10",
        "Triage a request"
      ],
      [
        "WF21",
        "Coordinate capacity"
      ],
      [
        "WF22",
        "Review handover"
      ],
      [
        "WF40",
        "Coordinate patient intake through its own appointment"
      ]
    ]
  },
  {
    "id": "WF08",
    "area": "Professional care",
    "title": "My clinical work",
    "context": "Assigned clinical service",
    "role": "Practitioner appointment",
    "kind": "queue",
    "profiles": [
      "WS-06",
      "WS-10",
      "WS-26"
    ],
    "workflows": [
      "W01",
      "W02",
      "W03",
      "W09"
    ],
    "primary": "Open selected case",
    "nav": [
      "My work",
      "Patient & team lists",
      "Requests",
      "Evidence review",
      "Handover"
    ],
    "selected": 0,
    "heads": [
      "Case or task",
      "Responsibility",
      "State",
      "Next action"
    ],
    "rows": [
      [
        "Patient A · SYN-001",
        "Assigned care team",
        "Assessment due",
        "Open case"
      ],
      [
        "Consultation · SYN-002",
        "Consulting professional",
        "Accepted",
        "Review"
      ],
      [
        "Result review · SYN-003",
        "Named recipient",
        "Review required",
        "Open evidence"
      ]
    ],
    "side": [
      [
        "Current service",
        "Fixed assigned context"
      ],
      [
        "Professional function",
        "Active appointment"
      ],
      [
        "Pending work",
        "Retained across shift changes"
      ]
    ],
    "note": "Single appointment: no department selector. Multiple appointments use only the authorised chooser.",
    "links": [
      [
        "WF09",
        "Open assigned / authorised case"
      ],
      [
        "WF11",
        "Open result review"
      ],
      [
        "WF22",
        "Prepare handover"
      ],
      [
        "WF42",
        "Open authorised assessment or triage task"
      ]
    ]
  },
  {
    "id": "WF09",
    "area": "Professional care",
    "title": "Patient care workspace",
    "context": "Assigned clinical service",
    "role": "Practitioner appointment",
    "kind": "case",
    "profiles": [
      "WS-06",
      "WS-09",
      "WS-10",
      "WS-26"
    ],
    "workflows": [
      "W01",
      "W02",
      "W03",
      "W09"
    ],
    "primary": "Save unsigned draft",
    "nav": [
      "My work",
      "Patient & team lists",
      "Requests",
      "Evidence review",
      "Handover"
    ],
    "selected": 1,
    "fields": [
      [
        "Current assessment",
        "Professional documentation · unsigned"
      ],
      [
        "Care responsibilities",
        "Named care team and assigned duties"
      ],
      [
        "Outstanding work",
        "Linked requests, results and follow-up"
      ]
    ],
    "side": [
      [
        "Identity",
        "Confirm original patient and episode"
      ],
      [
        "Allergies",
        "Not recorded · review required"
      ],
      [
        "Evidence",
        "Source, time, author and status"
      ],
      [
        "Professional actions",
        "Resolved from current privileges"
      ]
    ],
    "note": "Patient banner stays with the task. Context switches preserve drafts under their original patient and author.",
    "links": [
      [
        "WF10",
        "Request another service"
      ],
      [
        "WF11",
        "Review evidence"
      ],
      [
        "WF12",
        "Prescribing, only when authorised"
      ],
      [
        "WF22",
        "Transfer / hand over responsibility"
      ],
      [
        "WF38",
        "Review a record requiring signature"
      ],
      [
        "WF42",
        "Capture observations with provenance"
      ],
      [
        "WF43",
        "Coordinate discharge and continuing care"
      ]
    ]
  },
  {
    "id": "WF10",
    "patient": true,
    "area": "Professional care",
    "title": "Service request",
    "context": "Original patient / case context",
    "role": "Authorised requester or recipient",
    "kind": "request",
    "profiles": [
      "WS-06",
      "WS-04",
      "WS-05"
    ],
    "workflows": [
      "W01",
      "W02",
      "W03",
      "W05",
      "W06",
      "W08",
      "W09",
      "W10"
    ],
    "primary": "Submit authorised request",
    "nav": [
      "My work",
      "Patient & team lists",
      "Requests",
      "Evidence review",
      "Handover"
    ],
    "selected": 2,
    "fields": [
      [
        "Requested service",
        "Configured local, network or external service"
      ],
      [
        "Purpose and urgency",
        "Clinical / service question and local urgency"
      ],
      [
        "Relevant information",
        "Minimum necessary context and dependencies"
      ],
      [
        "Accountable sender",
        "Named requesting team and review owner"
      ]
    ],
    "side": [
      [
        "Request state",
        "Draft · not delivered"
      ],
      [
        "Care responsibility",
        "Remains with requesting care team"
      ],
      [
        "Receiving responsibility",
        "Begins with accepted service scope"
      ]
    ],
    "note": "Requesting a service does not transfer overall patient care. Rejected or uncertain requests remain owned.",
    "links": [
      [
        "WF15",
        "Laboratory request intake"
      ],
      [
        "WF17",
        "Imaging request intake"
      ],
      [
        "WF23",
        "Allied-health referral"
      ],
      [
        "WF35",
        "Uncertain delivery / rejection"
      ],
      [
        "WF36",
        "Receiving service decision in its own authority scope"
      ]
    ]
  },
  {
    "id": "WF11",
    "patient": true,
    "area": "Professional care",
    "title": "Evidence & result review",
    "context": "Original patient / case context",
    "role": "Named clinical review recipient",
    "kind": "review",
    "profiles": [
      "WS-06",
      "WS-10"
    ],
    "workflows": [
      "W01",
      "W02",
      "W03",
      "W05",
      "W06",
      "W09"
    ],
    "primary": "Record review and follow-up",
    "nav": [
      "My work",
      "Patient & team lists",
      "Requests",
      "Evidence review",
      "Handover"
    ],
    "selected": 3,
    "fields": [
      [
        "Released report",
        "Verified / amended status and version"
      ],
      [
        "Source and provenance",
        "Service, reporting author and observation time"
      ],
      [
        "Clinical interpretation",
        "Reviewer assessment and recorded action"
      ],
      [
        "Follow-up responsibility",
        "Named owner and unresolved activities"
      ]
    ],
    "side": [
      [
        "Report delivery",
        "Separate from clinical acknowledgement"
      ],
      [
        "Critical information",
        "Use approved escalation path"
      ],
      [
        "Later correction",
        "Reopens review; retains original"
      ]
    ],
    "note": "Result release and notification delivery do not complete clinical review.",
    "links": [
      [
        "WF09",
        "Return to care plan"
      ],
      [
        "WF12",
        "Authorised medication decision"
      ],
      [
        "WF22",
        "Hand over pending review"
      ]
    ]
  },
  {
    "id": "WF12",
    "area": "Medicines",
    "title": "Medication order",
    "context": "Original patient / episode",
    "role": "Explicitly authorised prescriber",
    "kind": "form",
    "profiles": [
      "WS-06",
      "WS-16"
    ],
    "workflows": [
      "W07"
    ],
    "primary": "Review before signing",
    "nav": [
      "My work",
      "Patient & team lists",
      "Medication orders",
      "Evidence review",
      "Handover"
    ],
    "selected": 2,
    "patient": true,
    "fields": [
      [
        "Medication and formulation",
        "Choose a configured medicine"
      ],
      [
        "Dose, route and schedule",
        "Required prescription details"
      ],
      [
        "Duration / quantity and indication",
        "Record applicable treatment intent"
      ],
      [
        "Current safety evidence",
        "Review allergies, relevant findings and policy"
      ]
    ],
    "side": [
      [
        "Order",
        "Unsigned draft"
      ],
      [
        "Prescribing authority",
        "Action-specific privilege required"
      ],
      [
        "Next review",
        "Separate pharmacy responsibility"
      ]
    ],
    "note": "This drawing does not supply medication advice. Signing and required checks are a separate confirmation state.",
    "links": [
      [
        "WF13",
        "Signed order enters pharmacy review"
      ],
      [
        "WF09",
        "Save draft and return to case"
      ],
      [
        "WF35",
        "Authority / evidence unavailable"
      ],
      [
        "WF38",
        "Confirm the current medication-order version"
      ]
    ]
  },
  {
    "id": "WF13",
    "area": "Medicines",
    "title": "Pharmacy review & supply",
    "context": "Assigned pharmacy service",
    "role": "Pharmacist / permitted supply professional",
    "kind": "queue",
    "profiles": [
      "WS-16",
      "WS-17"
    ],
    "workflows": [
      "W07",
      "W10"
    ],
    "primary": "Open medication review",
    "nav": [
      "Medication work",
      "Reconciliation",
      "Dispensing & supply",
      "Stock exceptions",
      "Interventions"
    ],
    "selected": 0,
    "heads": [
      "Order / activity",
      "Owner",
      "State",
      "Next action"
    ],
    "rows": [
      [
        "Order A · synthetic",
        "Reviewing pharmacist",
        "Review required",
        "Review"
      ],
      [
        "Order B · synthetic",
        "Prescriber clarification",
        "Unresolved",
        "Follow up"
      ],
      [
        "Supply task · synthetic",
        "Permitted supply team",
        "Awaiting verification",
        "Open"
      ]
    ],
    "side": [
      [
        "Clinical review",
        "Separate from preparation"
      ],
      [
        "Dispensing",
        "Record permitted verification"
      ],
      [
        "Administration",
        "Separate recipient activity"
      ]
    ],
    "note": "Technician and pharmacist actions depend on separate privileges and verifier requirements.",
    "links": [
      [
        "WF12",
        "Request prescriber clarification"
      ],
      [
        "WF14",
        "Released supply informs administration"
      ],
      [
        "WF24",
        "Resolve stock / supply request"
      ]
    ]
  },
  {
    "id": "WF14",
    "area": "Medicines",
    "title": "Assigned medication administration",
    "context": "Original patient / episode",
    "role": "Authorised administering professional",
    "kind": "form",
    "profiles": [
      "WS-09"
    ],
    "workflows": [
      "W07"
    ],
    "primary": "Record administration outcome",
    "nav": [
      "My care work",
      "Assigned patients",
      "Administration",
      "Observations",
      "Handover"
    ],
    "selected": 2,
    "patient": true,
    "fields": [
      [
        "Current authorised order",
        "Confirm patient, medicine and current order"
      ],
      [
        "Required checks",
        "Record applicable administration prerequisites"
      ],
      [
        "Outcome",
        "Given / withheld / omitted / outcome unconfirmed"
      ],
      [
        "Evidence and reason",
        "Actor, timing and relevant documentation"
      ]
    ],
    "side": [
      [
        "Supply",
        "Dispensing does not prove administration"
      ],
      [
        "Uncertain outcome",
        "Reconcile actual action"
      ],
      [
        "Pending duty",
        "Named recipient / escalation owner"
      ]
    ],
    "note": "No repeat administration merely because a delivery or acknowledgement is missing.",
    "links": [
      [
        "WF13",
        "Clarify medicine / supply"
      ],
      [
        "WF22",
        "Carry unresolved administration into handover"
      ],
      [
        "WF35",
        "Reconcile unknown outcome"
      ]
    ]
  },
  {
    "id": "WF15",
    "area": "Diagnostics",
    "title": "Laboratory service work",
    "context": "Assigned laboratory service",
    "role": "Laboratory professional",
    "kind": "queue",
    "profiles": [
      "WS-11",
      "WS-12",
      "WS-13"
    ],
    "workflows": [
      "W05"
    ],
    "primary": "Open selected specimen",
    "nav": [
      "Service work",
      "Specimens",
      "Analytical work & QC",
      "Reporting",
      "Critical communication"
    ],
    "selected": 0,
    "heads": [
      "Request / specimen",
      "Work stage",
      "Responsibility",
      "Next action"
    ],
    "rows": [
      [
        "Specimen A · SYN-L001",
        "Received",
        "Reception team",
        "Check acceptance"
      ],
      [
        "Specimen B · SYN-L002",
        "Analytical work",
        "Assigned scientist",
        "Open workbench"
      ],
      [
        "Report C · SYN-L003",
        "Verification required",
        "Authorised reviewer",
        "Review report"
      ]
    ],
    "side": [
      [
        "Scope",
        "Accepted service requests"
      ],
      [
        "Clinical context",
        "Minimum required for this work"
      ],
      [
        "Referring services",
        "No general chart browsing"
      ]
    ],
    "note": "Laboratory work starts from requests and specimens; it does not reuse a nursing patient panel.",
    "links": [
      [
        "WF16",
        "Process specimen / QC"
      ],
      [
        "WF18",
        "Authorised report review"
      ],
      [
        "WF10",
        "Return rejection / clarification"
      ]
    ]
  },
  {
    "id": "WF16",
    "area": "Diagnostics",
    "title": "Specimen & analytical workbench",
    "context": "Assigned laboratory service",
    "role": "Assigned analytical professional",
    "kind": "lab",
    "profiles": [
      "WS-11",
      "WS-13"
    ],
    "workflows": [
      "W05"
    ],
    "primary": "Submit analytical work for review",
    "nav": [
      "Service work",
      "Specimens",
      "Analytical work & QC",
      "Reporting",
      "Critical communication"
    ],
    "selected": 2,
    "fields": [
      [
        "Original request and specimen",
        "SYN-L002 · synthetic specimen"
      ],
      [
        "Acceptance / traceability",
        "Collection, receipt and recorded handling"
      ],
      [
        "Analytical work and quality control",
        "Record service-specific process and evidence"
      ],
      [
        "Review requirement",
        "Named permitted verifier / reporting scope"
      ]
    ],
    "side": [
      [
        "Patient context",
        "Minimum relevant request information"
      ],
      [
        "Result state",
        "Draft analytical evidence"
      ],
      [
        "Traceability",
        "Original specimen and request retained"
      ]
    ],
    "note": "Acceptance, analytical completion, professional verification and recipient review remain separate.",
    "links": [
      [
        "WF18",
        "Send to authorised report verification"
      ],
      [
        "WF15",
        "Return to specimen queue"
      ],
      [
        "WF35",
        "Handle rejection, conflict or uncertain action"
      ]
    ]
  },
  {
    "id": "WF17",
    "area": "Diagnostics",
    "title": "Imaging acquisition work",
    "context": "Assigned imaging service",
    "role": "Acquisition professional",
    "kind": "queue",
    "profiles": [
      "WS-14"
    ],
    "workflows": [
      "W06"
    ],
    "primary": "Open acquisition task",
    "nav": [
      "Acquisition work",
      "Appointments",
      "Preparation",
      "Studies",
      "Equipment issues"
    ],
    "selected": 0,
    "heads": [
      "Study request",
      "Preparation",
      "State",
      "Next action"
    ],
    "rows": [
      [
        "Study A · SYN-I001",
        "Protocol review",
        "Pending",
        "Review dependency"
      ],
      [
        "Study B · SYN-I002",
        "Prerequisites recorded",
        "Ready for acquisition",
        "Open task"
      ],
      [
        "Study C · SYN-I003",
        "Acquisition documented",
        "Reporting pending",
        "Track"
      ]
    ],
    "side": [
      [
        "Source study",
        "Request and acquisition linked"
      ],
      [
        "Equipment",
        "Availability and status"
      ],
      [
        "Reporting",
        "Separate professional authority"
      ]
    ],
    "note": "Acquisition readiness and diagnostic report completion are distinct.",
    "links": [
      [
        "WF18",
        "Send acquired study to reporting"
      ],
      [
        "WF24",
        "Escalate equipment / capacity issue"
      ],
      [
        "WF10",
        "Request clinical clarification"
      ]
    ]
  },
  {
    "id": "WF18",
    "area": "Diagnostics",
    "title": "Diagnostic reporting & verification",
    "context": "Assigned reporting service",
    "role": "Authorised reporting professional",
    "kind": "report",
    "profiles": [
      "WS-12",
      "WS-15"
    ],
    "workflows": [
      "W05",
      "W06"
    ],
    "primary": "Review before report release",
    "nav": [
      "Reporting work",
      "Studies & specimens",
      "Reports",
      "Amendments",
      "Critical communication"
    ],
    "selected": 0,
    "fields": [
      [
        "Diagnostic source",
        "Original acquisition / specimen evidence"
      ],
      [
        "Interpretation and findings",
        "Draft professional report"
      ],
      [
        "Report version and status",
        "Preliminary / verified / amended"
      ],
      [
        "Communication and recipient",
        "Named review owner and critical communication"
      ]
    ],
    "side": [
      [
        "Source viewer",
        "Acquired / measured evidence"
      ],
      [
        "Signature",
        "Reporting privilege and current scope"
      ],
      [
        "Correction",
        "Preserve prior version and reason"
      ]
    ],
    "note": "Imaging and pathology use service-specific source viewers. This shared structure does not merge their privileges.",
    "links": [
      [
        "WF11",
        "Released report reaches clinical reviewer"
      ],
      [
        "WF15",
        "Return laboratory work"
      ],
      [
        "WF17",
        "Request further acquisition"
      ],
      [
        "WF38",
        "Confirm authorised report sign-off"
      ]
    ]
  },
  {
    "id": "WF19",
    "area": "Procedural care",
    "title": "Procedure case planning",
    "context": "Assigned procedural service",
    "role": "Procedural / anaesthetic professional",
    "kind": "procedure",
    "profiles": [
      "WS-07",
      "WS-08"
    ],
    "workflows": [
      "W04",
      "W11"
    ],
    "primary": "Record planning decision",
    "nav": [
      "Case work",
      "Readiness",
      "Procedure plans",
      "Follow-up",
      "Handover"
    ],
    "selected": 2,
    "patient": true,
    "fields": [
      [
        "Indication and assessment",
        "Case scope and accountable professionals"
      ],
      [
        "Readiness and consent evidence",
        "Required local assessment and review"
      ],
      [
        "Planning evidence",
        "Source imaging, relevant reports and options"
      ],
      [
        "Requested resources",
        "Staff, procedure space, supplies and recovery"
      ]
    ],
    "side": [
      [
        "Planning tool",
        "Approved intended use only"
      ],
      [
        "Clinical decision",
        "Separate from simulation outcome"
      ],
      [
        "Urgent care",
        "Independent of optional compute"
      ]
    ],
    "note": "Procedure planning has separate clinical, anaesthetic, resource and scientific responsibilities.",
    "links": [
      [
        "WF20",
        "Request theatre / procedure coordination"
      ],
      [
        "WF29",
        "Open approved planning tool"
      ],
      [
        "WF22",
        "Prepare recovery / ward handover"
      ]
    ]
  },
  {
    "id": "WF20",
    "area": "Procedural care",
    "title": "Theatre & procedure coordination",
    "context": "Assigned procedure-service coordination",
    "role": "Theatre / service coordinator",
    "kind": "capacity",
    "profiles": [
      "WS-20",
      "WS-08"
    ],
    "workflows": [
      "W04",
      "W10"
    ],
    "primary": "Review case readiness",
    "nav": [
      "Procedure lists",
      "Readiness",
      "Capacity & resources",
      "Exceptions",
      "History"
    ],
    "selected": 1,
    "heads": [
      "Dependency",
      "Responsible team",
      "State"
    ],
    "rows": [
      [
        "Clinical readiness",
        "Procedural / anaesthetic teams",
        "Review required"
      ],
      [
        "Staff and room",
        "Duty / capacity owners",
        "Confirmation pending"
      ],
      [
        "Equipment and sterile supply",
        "Support services",
        "Traceability required"
      ],
      [
        "Recovery destination",
        "Receiving service",
        "Acceptance pending"
      ]
    ],
    "side": [
      [
        "Booking",
        "Not proof of procedure"
      ],
      [
        "Unmet prerequisite",
        "Named owner and escalation"
      ],
      [
        "Change",
        "Reason and downstream reconciliation"
      ]
    ],
    "note": "Scheduling does not authorise an intervention or prove its completion.",
    "links": [
      [
        "WF19",
        "Return clinical readiness issue"
      ],
      [
        "WF24",
        "Resolve resource dependency"
      ],
      [
        "WF21",
        "Coordinate recovery / ward capacity"
      ]
    ]
  },
  {
    "id": "WF21",
    "area": "Inpatient care",
    "title": "Ward & bed coordination",
    "context": "Assigned care-flow service",
    "role": "Bed / ward coordinator",
    "kind": "capacity",
    "profiles": [
      "WS-19",
      "WS-04"
    ],
    "workflows": [
      "W02",
      "W03",
      "W04",
      "W09",
      "W10"
    ],
    "primary": "Review allocation request",
    "nav": [
      "Admissions & transfers",
      "Capacity",
      "Arrival & receipt",
      "Discharge coordination",
      "Exceptions"
    ],
    "selected": 0,
    "heads": [
      "Request / location",
      "Responsible owner",
      "State"
    ],
    "rows": [
      [
        "Admission request A",
        "Receiving clinical team",
        "Acceptance required"
      ],
      [
        "Suitable bed / location",
        "Capacity coordinator",
        "Check readiness"
      ],
      [
        "Transport / arrival",
        "Transport and receiving team",
        "Not confirmed"
      ],
      [
        "Pending discharge work",
        "Named professional owners",
        "Open"
      ]
    ],
    "side": [
      [
        "Bed location",
        "Separate from care department"
      ],
      [
        "Care responsibility",
        "Transfers through handover"
      ],
      [
        "Allocation",
        "Does not prove physical arrival"
      ]
    ],
    "note": "Capacity, arrival and clinical receipt are different facts.",
    "links": [
      [
        "WF22",
        "Confirm care handover"
      ],
      [
        "WF24",
        "Request transport / readiness"
      ],
      [
        "WF09",
        "Receiving professional case view"
      ]
    ]
  },
  {
    "id": "WF22",
    "area": "Continuity",
    "title": "Responsibility & handover",
    "context": "Original care / service responsibility",
    "role": "Named sending or receiving professional",
    "kind": "handover",
    "profiles": [
      "WS-04",
      "WS-06",
      "WS-07",
      "WS-08",
      "WS-09",
      "WS-10",
      "WS-19"
    ],
    "workflows": [
      "W01",
      "W02",
      "W03",
      "W04",
      "W07",
      "W09"
    ],
    "primary": "Send for receiving acceptance",
    "nav": [
      "My work",
      "Responsibilities",
      "Pending acceptance",
      "Escalations",
      "History"
    ],
    "selected": 2,
    "fields": [
      [
        "Scope being handed over",
        "Patient, episode, duties and current owner"
      ],
      [
        "Receiving team / professional",
        "Eligible recipient for the specified responsibility"
      ],
      [
        "Outstanding work",
        "Pending results, treatment issues and tasks"
      ],
      [
        "Summary and effective timing",
        "Required clinical / service context"
      ]
    ],
    "side": [
      [
        "Sending state",
        "Responsibility retained"
      ],
      [
        "Receiving state",
        "Awaiting explicit acceptance"
      ],
      [
        "Unanswered handover",
        "Escalate under local policy"
      ]
    ],
    "note": "Sending, receiving acceptance, physical arrival and responsibility transfer are tracked separately.",
    "links": [
      [
        "WF09",
        "Receiving care workspace after accepted scope"
      ],
      [
        "WF11",
        "Pending result-review duty"
      ],
      [
        "WF35",
        "Declined or interrupted handover"
      ],
      [
        "WF37",
        "Named receiver reviews and accepts responsibility"
      ]
    ]
  },
  {
    "id": "WF23",
    "area": "Allied health",
    "title": "Professional referral & care plan",
    "context": "Assigned allied-health service",
    "role": "Therapy / supportive-care professional",
    "kind": "form",
    "profiles": [
      "WS-18"
    ],
    "workflows": [
      "W08",
      "W09"
    ],
    "primary": "Record plan and next responsibility",
    "nav": [
      "Referral work",
      "Appointments",
      "Care plans",
      "Outcomes",
      "Community handover"
    ],
    "selected": 2,
    "fields": [
      [
        "Accepted referral and purpose",
        "Original referring team and agreed service scope"
      ],
      [
        "Assessment and goals",
        "Profession-specific assessment"
      ],
      [
        "Interventions and reassessment",
        "Permitted care activities and outcomes"
      ],
      [
        "Continuing responsibility",
        "Next review or community receiving team"
      ]
    ],
    "side": [
      [
        "Professional tools",
        "Resolved for actual discipline"
      ],
      [
        "Shared care",
        "Record contribution and scope"
      ],
      [
        "Privacy",
        "Minimum necessary case information"
      ]
    ],
    "note": "Therapy, nutrition, social work and supportive-care variants retain their distinct professional requirements.",
    "links": [
      [
        "WF10",
        "Respond to referring team"
      ],
      [
        "WF22",
        "Arrange continuing-care handover"
      ],
      [
        "WF24",
        "Request supporting equipment"
      ]
    ]
  },
  {
    "id": "WF24",
    "area": "Operations",
    "title": "Resource & support work",
    "context": "Assigned operational service",
    "role": "Resource / support professional",
    "kind": "operations",
    "profiles": [
      "WS-21"
    ],
    "workflows": [
      "W10"
    ],
    "primary": "Record fulfilment evidence",
    "nav": [
      "Assigned jobs",
      "Resources",
      "Availability",
      "Exceptions",
      "Traceability"
    ],
    "selected": 0,
    "fields": [
      [
        "Request and location",
        "Equipment / transport / supplies / environment"
      ],
      [
        "Suitability and availability",
        "Required capacity and current service status"
      ],
      [
        "Assigned fulfilment",
        "Responsible service team and dependencies"
      ],
      [
        "Outcome and traceability",
        "Actual completion, return or unresolved issue"
      ]
    ],
    "side": [
      [
        "Information scope",
        "Task-required context only"
      ],
      [
        "Patient chart",
        "No general clinical-content access"
      ],
      [
        "Completion",
        "Reservation is not fulfilment"
      ]
    ],
    "note": "Service-specific variants cover equipment, sterile supplies, transport, stores and environmental work.",
    "links": [
      [
        "WF20",
        "Update procedure resource status"
      ],
      [
        "WF21",
        "Update bed / transport readiness"
      ],
      [
        "WF07",
        "Escalate unavailable service"
      ],
      [
        "WF25",
        "Route a supply or purchasing dependency"
      ]
    ]
  },
  {
    "id": "WF25",
    "area": "Operations",
    "title": "Finance & procurement work",
    "context": "Assigned administrative operations",
    "role": "Finance / purchasing professional",
    "kind": "queue",
    "profiles": [
      "WS-22"
    ],
    "workflows": [
      "W10"
    ],
    "primary": "Review assigned item",
    "nav": [
      "Assigned work",
      "Financial records",
      "Purchasing",
      "Approvals",
      "Reconciliation"
    ],
    "selected": 0,
    "heads": [
      "Administrative item",
      "Owner",
      "State",
      "Next action"
    ],
    "rows": [
      [
        "Purchasing request A",
        "Delegated purchaser",
        "Review required",
        "Open"
      ],
      [
        "Approval item B",
        "Named approver",
        "Pending decision",
        "Review"
      ],
      [
        "Reconciliation item C",
        "Assigned professional",
        "Outcome unresolved",
        "Investigate"
      ]
    ],
    "side": [
      [
        "Clinical context",
        "Minimum necessary fields"
      ],
      [
        "Emergency care",
        "Not gated by payment"
      ],
      [
        "Approval scope",
        "Separate delegated limits"
      ]
    ],
    "note": "Administrative evidence cannot substitute for clinical completion.",
    "links": [
      [
        "WF24",
        "Respond to supply / purchasing dependency"
      ],
      [
        "WF26",
        "Route approval / policy issue"
      ],
      [
        "WF35",
        "Reconcile uncertain administrative outcome"
      ]
    ]
  },
  {
    "id": "WF26",
    "area": "Governance",
    "title": "Governance & review work",
    "context": "Assigned governance function",
    "role": "Safety / privacy / designated reviewer",
    "kind": "review",
    "profiles": [
      "WS-23",
      "WS-24"
    ],
    "workflows": [
      "W01",
      "W02",
      "W03",
      "W04",
      "W05",
      "W06",
      "W07",
      "W08",
      "W09",
      "W10",
      "W12"
    ],
    "primary": "Record scoped review outcome",
    "nav": [
      "Review inbox",
      "Evidence requests",
      "Decisions",
      "Actions & follow-up",
      "Audit history"
    ],
    "selected": 0,
    "fields": [
      [
        "Review purpose and delegation",
        "Safety, privacy or disclosure scope"
      ],
      [
        "Permitted evidence",
        "Minimum necessary records for approved purpose"
      ],
      [
        "Decision, conditions and reason",
        "Reviewer authority and required independence"
      ],
      [
        "Follow-up actions",
        "Named accountable owner and unresolved duties"
      ]
    ],
    "side": [
      [
        "Authority",
        "Purpose-bound review"
      ],
      [
        "Disclosure",
        "Recipient and scope recorded"
      ],
      [
        "Clinical care",
        "Separate treatment privileges"
      ]
    ],
    "note": "Safety, privacy and disclosure functions share a review pattern, not a merged permission set.",
    "links": [
      [
        "WF06",
        "Professional authority concern"
      ],
      [
        "WF07",
        "Route service corrective action"
      ],
      [
        "WF32",
        "Research-specific review when separately authorised"
      ]
    ]
  },
  {
    "id": "WF27",
    "area": "Operations",
    "title": "Integration & technical operations",
    "context": "Assigned technical operations",
    "role": "IT / integration operator",
    "kind": "recovery",
    "profiles": [
      "WS-25"
    ],
    "workflows": [
      "W01",
      "W02",
      "W03",
      "W04",
      "W05",
      "W06",
      "W07",
      "W08",
      "W09",
      "W10",
      "W11",
      "W12"
    ],
    "primary": "Check authoritative delivery outcome",
    "nav": [
      "Service health",
      "Delivery work",
      "Reconciliation",
      "Approved changes",
      "Audit"
    ],
    "selected": 2,
    "rows": [
      [
        "Delivery A",
        "Awaiting confirmed outcome"
      ],
      [
        "Operation B",
        "Reconciliation required"
      ],
      [
        "Change C",
        "Awaiting designated approval"
      ]
    ],
    "side": [
      [
        "Payload",
        "Protected content not shown by default"
      ],
      [
        "Retry",
        "Do not replay uncertain clinical effects"
      ],
      [
        "Authority",
        "No clinical signing or patient browsing"
      ]
    ],
    "note": "Technical delivery status is distinct from clinical acknowledgement or responsibility.",
    "links": [
      [
        "WF35",
        "Uncertain operation handling"
      ],
      [
        "WF07",
        "Notify service owner"
      ],
      [
        "WF26",
        "Approved change / incident review"
      ]
    ]
  },
  {
    "id": "WF28",
    "area": "Medical science",
    "title": "Education & simulation session",
    "context": "Education and training",
    "role": "Educator / supervised participant",
    "kind": "science",
    "profiles": [
      "WS-26",
      "WS-27"
    ],
    "workflows": [
      "W11"
    ],
    "primary": "Review session preparation",
    "nav": [
      "Training sessions",
      "Approved scenarios",
      "Participants",
      "Debriefing",
      "Learning records"
    ],
    "selected": 0,
    "fields": [
      [
        "Session and participants",
        "Assigned educational scope"
      ],
      [
        "Scenario inputs",
        "Synthetic or approved educational case"
      ],
      [
        "Learning objectives",
        "Team / professional training purpose"
      ]
    ],
    "side": [
      [
        "Purpose",
        "Training"
      ],
      [
        "Live clinical data",
        "Separate authorisation required"
      ],
      [
        "Outcome",
        "Educational artifact and debrief"
      ]
    ],
    "note": "Training does not grant live-care privileges or create patient-chart findings.",
    "links": [
      [
        "WF33",
        "Check permitted model / scenario"
      ],
      [
        "WF34",
        "Supervised work / feedback"
      ],
      [
        "WF35",
        "Unavailable training capability"
      ]
    ]
  },
  {
    "id": "WF29",
    "area": "Medical science",
    "title": "Approved scientific planning",
    "context": "Original patient-specific planning purpose",
    "role": "Qualified planning professional",
    "kind": "science",
    "profiles": [
      "WS-07",
      "WS-08",
      "WS-06",
      "WS-31"
    ],
    "workflows": [
      "W11"
    ],
    "primary": "Review scenario and limitations",
    "nav": [
      "Planning question",
      "Source & model",
      "Scenarios",
      "Results & provenance",
      "Review"
    ],
    "selected": 2,
    "patient": true,
    "fields": [
      [
        "Question and intended use",
        "Approved planning scope"
      ],
      [
        "Patient input snapshot",
        "Original source, version and reviewed suitability"
      ],
      [
        "Scenario and model",
        "Permitted capability, assumptions and limitations"
      ]
    ],
    "side": [
      [
        "Evidence class",
        "Simulated / hypothetical"
      ],
      [
        "Execution",
        "Not run in this design"
      ],
      [
        "Clinical action",
        "Independent professional authorisation"
      ]
    ],
    "note": "A scientific view is not a diagnosis, procedure authorisation or proof of clinical efficacy.",
    "links": [
      [
        "WF19",
        "Return reviewed evidence to procedure planning"
      ],
      [
        "WF09",
        "Return contextual evidence to care"
      ],
      [
        "WF33",
        "Model purpose / release evidence"
      ]
    ]
  },
  {
    "id": "WF30",
    "area": "Medical science",
    "title": "Study & protocol workspace",
    "context": "Separately authorised research study",
    "role": "Investigator / delegated study professional",
    "kind": "study",
    "profiles": [
      "WS-28"
    ],
    "workflows": [
      "W12"
    ],
    "primary": "Open assigned study responsibility",
    "nav": [
      "Study overview",
      "Protocol & approvals",
      "Delegated work",
      "Study data queries",
      "Safety & follow-up"
    ],
    "selected": 2,
    "heads": [
      "Study work",
      "Delegation",
      "State",
      "Next action"
    ],
    "rows": [
      [
        "Protocol / site review",
        "Designated study role",
        "Review required",
        "Open"
      ],
      [
        "Participant activity",
        "Permitted study delegation",
        "Scheduled",
        "Review scope"
      ],
      [
        "Study data query",
        "Assigned coordinator / reviewer",
        "Unresolved",
        "Respond"
      ]
    ],
    "side": [
      [
        "Research scope",
        "Protocol and site-specific"
      ],
      [
        "Data access",
        "Separate purpose-bound grant"
      ],
      [
        "Ordinary care",
        "Separate clinical authority"
      ]
    ],
    "note": "Investigator, coordinator and study-clinician duties remain separately delegated.",
    "links": [
      [
        "WF31",
        "Open authorised dataset / experiment"
      ],
      [
        "WF32",
        "Request governance / safety review"
      ],
      [
        "WF34",
        "Required supervisor / investigator sign-off"
      ]
    ]
  },
  {
    "id": "WF31",
    "area": "Medical science",
    "title": "Research data & experiments",
    "context": "Approved research project",
    "role": "Analytical / computational professional",
    "kind": "science",
    "profiles": [
      "WS-29"
    ],
    "workflows": [
      "W11",
      "W12"
    ],
    "primary": "Review experiment manifest",
    "nav": [
      "Approved datasets",
      "Experiments",
      "Execution status",
      "Artifacts & lineage",
      "Controlled export"
    ],
    "selected": 1,
    "fields": [
      [
        "Approved data manifest",
        "Purpose, fields, dataset version and scope"
      ],
      [
        "Experiment configuration",
        "Model / environment / parameters and seed"
      ],
      [
        "Output and reproducibility",
        "Versioned artifacts and review requirements"
      ]
    ],
    "side": [
      [
        "Source",
        "Authorised research dataset"
      ],
      [
        "Execution",
        "No run performed in this wireframe"
      ],
      [
        "Clinical records",
        "No direct writes or orders"
      ]
    ],
    "note": "Research outputs and compute run status remain separate from authoritative clinical facts.",
    "links": [
      [
        "WF32",
        "Request review or controlled export"
      ],
      [
        "WF33",
        "Inspect model provenance / restrictions"
      ],
      [
        "WF30",
        "Return reviewed study artifact"
      ]
    ]
  },
  {
    "id": "WF32",
    "area": "Medical science",
    "title": "Research governance & review",
    "context": "Explicit research-review delegation",
    "role": "Designated monitor / safety / ethics reviewer",
    "kind": "review",
    "profiles": [
      "WS-30"
    ],
    "workflows": [
      "W12"
    ],
    "primary": "Record delegated review",
    "nav": [
      "Review inbox",
      "Protocol / data scope",
      "Monitoring",
      "Safety actions",
      "Decision history"
    ],
    "selected": 0,
    "fields": [
      [
        "Review assignment and authority",
        "Specific governance, monitor or safety purpose"
      ],
      [
        "Evidence and access conditions",
        "Only approved study / participant scope"
      ],
      [
        "Findings and conditions",
        "Record rationale and required independence"
      ],
      [
        "Actions and continuing obligations",
        "Named owners, due work and restrictions"
      ]
    ],
    "side": [
      [
        "Subroles",
        "Remain separately delegated"
      ],
      [
        "Unblinding",
        "Independent controlled permission"
      ],
      [
        "Clinical treatment",
        "Separate professional authority"
      ]
    ],
    "note": "A shared review layout does not merge ethics, monitoring or safety powers.",
    "links": [
      [
        "WF30",
        "Return decision / conditions to study"
      ],
      [
        "WF31",
        "Approve or decline scoped data / export request"
      ],
      [
        "WF26",
        "Cross-governance issue within explicit scope"
      ]
    ]
  },
  {
    "id": "WF33",
    "area": "Medical science",
    "title": "Scientific capability governance",
    "context": "Assigned scientific-review function",
    "role": "Model / capability curator or reviewer",
    "kind": "review",
    "profiles": [
      "WS-31"
    ],
    "workflows": [
      "W11",
      "W12"
    ],
    "primary": "Record purpose-specific review",
    "nav": [
      "Capability registry",
      "Intended uses",
      "Evidence & validation",
      "Release conditions",
      "Version history"
    ],
    "selected": 2,
    "fields": [
      [
        "Model and version",
        "Registered capability and immutable evidence"
      ],
      [
        "Stated intended use",
        "Training / planning / research restrictions"
      ],
      [
        "Credibility evidence",
        "Inputs, validation, limitations and review"
      ],
      [
        "Release or restriction decision",
        "Designated authority and required independence"
      ]
    ],
    "side": [
      [
        "Availability",
        "Approval does not activate every site"
      ],
      [
        "Clinical use",
        "Specific context of use"
      ],
      [
        "Procedure",
        "Model release is not clinical authorisation"
      ]
    ],
    "note": "Reviewed capabilities can be exposed to permitted workspaces only within approved purposes.",
    "links": [
      [
        "WF28",
        "Permitted training capability"
      ],
      [
        "WF29",
        "Approved planning capability"
      ],
      [
        "WF31",
        "Permitted research capability"
      ]
    ]
  },
  {
    "id": "WF34",
    "area": "Supervision",
    "title": "Supervised work & sign-off",
    "context": "Original case / study / educational assignment",
    "role": "Trainee and named authorised supervisor",
    "kind": "review",
    "profiles": [
      "WS-26",
      "WS-06",
      "WS-28"
    ],
    "workflows": [
      "W01",
      "W02",
      "W03",
      "W04",
      "W05",
      "W06",
      "W07",
      "W08",
      "W09",
      "W11",
      "W12"
    ],
    "primary": "Submit for required review",
    "nav": [
      "Assigned contributions",
      "Pending review",
      "Feedback",
      "Supervision scope",
      "History"
    ],
    "selected": 1,
    "fields": [
      [
        "Original contribution",
        "Author and assigned case / task"
      ],
      [
        "Supervision requirements",
        "Named reviewer and permitted action scope"
      ],
      [
        "Review outcome",
        "Return for revision / approve within authority"
      ],
      [
        "Evidence state",
        "Draft / submitted / required co-signature"
      ]
    ],
    "side": [
      [
        "Trainee author",
        "Preserved separately"
      ],
      [
        "Supervisor",
        "Current required authority"
      ],
      [
        "Finality",
        "Submitted is not final signed work"
      ]
    ],
    "note": "Teaching, clinical and research contributions retain their own purposes and required sign-off.",
    "links": [
      [
        "WF09",
        "Return authorised clinical contribution"
      ],
      [
        "WF30",
        "Return delegated study contribution"
      ],
      [
        "WF28",
        "Record educational feedback"
      ]
    ]
  },
  {
    "id": "WF35",
    "area": "Continuity",
    "title": "Unresolved work & recovery",
    "context": "Original protected working context",
    "role": "Current authorised owner / escalation recipient",
    "kind": "recovery",
    "profiles": [
      "WS-02",
      "WS-04",
      "WS-06",
      "WS-09",
      "WS-11",
      "WS-16",
      "WS-25"
    ],
    "workflows": [
      "W01",
      "W02",
      "W03",
      "W04",
      "W05",
      "W06",
      "W07",
      "W08",
      "W09",
      "W10",
      "W11",
      "W12"
    ],
    "primary": "Review original outcome and next owner",
    "nav": [
      "Pending work",
      "Local recovery",
      "Awaiting confirmation",
      "Conflicts",
      "Escalation"
    ],
    "selected": 2,
    "rows": [
      [
        "Clinical draft",
        "Original patient and author retained"
      ],
      [
        "Request delivery",
        "Not confirmed · do not assume received"
      ],
      [
        "Physical action outcome",
        "Unknown · reconcile before any repeat"
      ],
      [
        "Assignment change",
        "Restricted access · route to authorised owner"
      ]
    ],
    "side": [
      [
        "Local recovery",
        "Not authoritative completion"
      ],
      [
        "Protected scope",
        "No access bypass after revocation"
      ],
      [
        "Outstanding duty",
        "Retain owner until safe disposition"
      ]
    ],
    "note": "Saving locally, delivery, authoritative commit and clinical acknowledgement are different states.",
    "links": [
      [
        "WF22",
        "Resolve responsibility / handover"
      ],
      [
        "WF27",
        "Technical outcome reconciliation"
      ],
      [
        "WF08",
        "Return to permitted professional work"
      ],
      [
        "WF39",
        "Restricted context after access changes"
      ]
    ]
  },
  {
    "id": "WF36",
    "area": "Shared-service decisions",
    "title": "Receiving service response",
    "context": "Assigned receiving service",
    "role": "Authorised receiving service professional",
    "kind": "request",
    "profiles": [
      "WS-04",
      "WS-11",
      "WS-14",
      "WS-18"
    ],
    "workflows": [
      "W05",
      "W06",
      "W08",
      "W10"
    ],
    "primary": "Record service response",
    "nav": [
      "Incoming work",
      "Accepted work",
      "Clarifications",
      "Capacity",
      "History"
    ],
    "selected": 0,
    "fields": [
      [
        "Original request and service scope",
        "Purpose, relevant context and accountable sender"
      ],
      [
        "Suitability and current capacity",
        "Record prerequisites and receiving owner"
      ],
      [
        "Response",
        "Accept service scope / clarify / decline with reason"
      ],
      [
        "Next action and responsibility",
        "Requested service owner or sender follow-up"
      ]
    ],
    "side": [
      [
        "Patient care",
        "Remains with current care team"
      ],
      [
        "Service owner",
        "Explicit on acceptance"
      ],
      [
        "Declined request",
        "Returns to named sender"
      ]
    ],
    "note": "Service acceptance assigns the requested service duty; it does not transfer overall patient care.",
    "links": [
      [
        "WF15",
        "Accepted laboratory work"
      ],
      [
        "WF17",
        "Accepted acquisition work"
      ],
      [
        "WF23",
        "Accepted allied-health work"
      ],
      [
        "WF10",
        "Return clarification or decline to sender"
      ]
    ]
  },
  {
    "id": "WF37",
    "area": "Continuity",
    "title": "Receiving handover review",
    "context": "Authorised receiving care scope",
    "role": "Named receiving professional / team",
    "kind": "handover",
    "profiles": [
      "WS-04",
      "WS-06",
      "WS-07",
      "WS-08",
      "WS-09",
      "WS-10",
      "WS-19"
    ],
    "workflows": [
      "W01",
      "W02",
      "W03",
      "W04",
      "W07",
      "W09"
    ],
    "primary": "Accept stated responsibility",
    "nav": [
      "My work",
      "Responsibilities",
      "Pending acceptance",
      "Escalations",
      "History"
    ],
    "selected": 2,
    "fields": [
      [
        "Responsibility offered",
        "Original case, sending owner and exact duties"
      ],
      [
        "Outstanding work and evidence",
        "Pending results, treatments, tasks and source freshness"
      ],
      [
        "Receiving scope and prerequisites",
        "Current authority, team, destination and availability"
      ],
      [
        "Receiving decision",
        "Accept / clarify / decline with recorded reason"
      ]
    ],
    "side": [
      [
        "Before acceptance",
        "Sending responsibility retained"
      ],
      [
        "Physical arrival",
        "Separate confirmation where relevant"
      ],
      [
        "After acceptance",
        "Record new owner and effective scope"
      ]
    ],
    "note": "The named receiver reviews and accepts a defined responsibility. Unconfirmed handover stays unresolved.",
    "links": [
      [
        "WF09",
        "Open newly accepted care scope"
      ],
      [
        "WF11",
        "Receive result-review duties"
      ],
      [
        "WF22",
        "Return clarification / refusal to sender"
      ],
      [
        "WF35",
        "Escalate an interrupted handover"
      ]
    ]
  },
  {
    "id": "WF38",
    "area": "Clinical sign-off",
    "title": "Review before clinical sign-off",
    "context": "Original patient / record version",
    "role": "Currently authorised signing professional",
    "kind": "review",
    "profiles": [
      "WS-06",
      "WS-07",
      "WS-08",
      "WS-09",
      "WS-12",
      "WS-15",
      "WS-16"
    ],
    "workflows": [
      "W01",
      "W02",
      "W03",
      "W04",
      "W05",
      "W06",
      "W07",
      "W08",
      "W09"
    ],
    "primary": "Sign current record version",
    "nav": [
      "Current work",
      "Required review",
      "Pending sign-off",
      "Amendments",
      "History"
    ],
    "selected": 2,
    "patient": true,
    "fields": [
      [
        "Record and version to sign",
        "Original document / order / report and current version"
      ],
      [
        "Author and required reviewer",
        "Preserve contribution and supervision requirements"
      ],
      [
        "Authority and prerequisites",
        "Current action-specific privilege and required checks"
      ],
      [
        "Final review",
        "Confirm intended record and outstanding restrictions"
      ]
    ],
    "side": [
      [
        "Before confirmation",
        "Unsigned / required review pending"
      ],
      [
        "Concurrent change",
        "Refresh and review changed version"
      ],
      [
        "After confirmation",
        "Signed evidence and durable outcome"
      ]
    ],
    "note": "This is an action-specific confirmation pattern. Signatures are not implemented by these drawings.",
    "links": [
      [
        "WF09",
        "Signed clinical documentation"
      ],
      [
        "WF13",
        "Authorised medication order proceeds to review"
      ],
      [
        "WF11",
        "Verified report reaches named recipient"
      ],
      [
        "WF34",
        "Return for required supervised review"
      ]
    ]
  },
  {
    "id": "WF39",
    "area": "Continuity",
    "title": "Working access has changed",
    "context": "Staff access and recovery",
    "role": "Staff session",
    "kind": "access",
    "profiles": [
      "WS-02",
      "WS-04",
      "WS-06",
      "WS-25"
    ],
    "workflows": [
      "W01",
      "W02",
      "W03",
      "W04",
      "W05",
      "W06",
      "W07",
      "W08",
      "W09",
      "W10",
      "W11",
      "W12"
    ],
    "primary": "Contact authorised service support",
    "nav": [],
    "message": "This working context is unavailable",
    "description": "Restricted content is hidden. Protected drafts and outstanding duties require authorised recovery or reassignment.",
    "note": "Revocation hides protected content. Recovery cannot bypass expired or removed privileges.",
    "links": [
      [
        "WF35",
        "Authorised recovery / reassignment process"
      ],
      [
        "WF02",
        "Other still-authorised appointments, if any"
      ]
    ]
  },
  {
    "id": "CF02",
    "area": "Institution configuration",
    "title": "Compact practice work",
    "context": "Combined clinical service",
    "role": "Explicit clinical appointment",
    "kind": "queue",
    "profiles": [
      "WS-06",
      "WS-09"
    ],
    "workflows": [
      "W01",
      "W05",
      "W06",
      "W07",
      "W09"
    ],
    "primary": "Open selected case",
    "nav": [
      "My work",
      "Patients & encounters",
      "External services",
      "Follow-up",
      "Handover"
    ],
    "selected": 0,
    "heads": [
      "Case or task",
      "Responsibility",
      "State",
      "Next action"
    ],
    "rows": [
      [
        "Patient A · SYN-001",
        "Assigned clinical professional",
        "Assessment due",
        "Open case"
      ],
      [
        "External diagnostic request",
        "Named referring owner",
        "Reply pending",
        "Track request"
      ],
      [
        "Follow-up task",
        "Assigned care owner",
        "Open",
        "Review"
      ]
    ],
    "side": [
      [
        "Institution structure",
        "One real combined clinical service"
      ],
      [
        "Diagnostic provision",
        "Configured external partner"
      ],
      [
        "Multiple functions",
        "Separate explicit professional scopes"
      ]
    ],
    "note": "Compact configuration uses real combined services and external partners, without fictional departments.",
    "links": [
      [
        "WF09",
        "Open authorised clinical case"
      ],
      [
        "CF05",
        "Request configured external service"
      ],
      [
        "WF22",
        "Hand over unfinished care where needed"
      ],
      [
        "WF40",
        "Combined-service configuration retains patient-access duties"
      ]
    ],
    "institution": "Community Practice"
  },
  {
    "id": "CF03",
    "area": "Institution configuration",
    "title": "Independent diagnostic work",
    "context": "Assigned diagnostic service",
    "role": "Diagnostic professional appointment",
    "kind": "queue",
    "profiles": [
      "WS-11",
      "WS-12",
      "WS-14",
      "WS-15"
    ],
    "workflows": [
      "W05",
      "W06"
    ],
    "primary": "Open selected specimen",
    "nav": [
      "Request intake",
      "Specimens / studies",
      "Analytical / acquisition work",
      "Reporting",
      "Recipient follow-up"
    ],
    "selected": 0,
    "heads": [
      "Request / specimen",
      "Work stage",
      "Responsibility",
      "Next action"
    ],
    "rows": [
      [
        "Specimen A · SYN-L001",
        "Received",
        "Reception team",
        "Check acceptance"
      ],
      [
        "Specimen B · SYN-L002",
        "Analytical work",
        "Assigned scientist",
        "Open workbench"
      ],
      [
        "Report C · SYN-L003",
        "Verification required",
        "Authorised reviewer",
        "Review report"
      ]
    ],
    "side": [
      [
        "Entry point",
        "Agreed external service requests"
      ],
      [
        "Clinical context",
        "Minimum required request evidence"
      ],
      [
        "Care responsibility",
        "Remains with referring institution"
      ]
    ],
    "note": "Independent diagnostics starts from service intake and reporting; no ward, bed or consultation workflow is imposed.",
    "links": [
      [
        "WF36",
        "Accept or clarify external request"
      ],
      [
        "WF16",
        "Perform analytical work"
      ],
      [
        "WF18",
        "Release permitted diagnostic report"
      ],
      [
        "WF11",
        "Referring recipient reviews returned report"
      ]
    ],
    "institution": "Diagnostic Centre"
  },
  {
    "id": "CF04",
    "area": "Institution configuration",
    "title": "Specialist service work",
    "context": "Assigned specialist service",
    "role": "Explicit professional / coordination scope",
    "kind": "queue",
    "profiles": [
      "WS-04",
      "WS-06",
      "WS-07",
      "WS-08",
      "WS-20"
    ],
    "workflows": [
      "W01",
      "W04",
      "W06",
      "W09",
      "W10"
    ],
    "primary": "Review incoming work",
    "nav": [
      "Specialist work",
      "Case readiness",
      "Shared resources",
      "Aftercare",
      "Escalations"
    ],
    "selected": 0,
    "heads": [
      "Work item",
      "Responsibility",
      "State",
      "Next action"
    ],
    "rows": [
      [
        "Specialist case A",
        "Assigned professional",
        "Assessment / planning",
        "Open case"
      ],
      [
        "Resource dependency",
        "Named resource owner",
        "Confirmation pending",
        "Coordinate"
      ],
      [
        "Continuing-care task",
        "Named receiving team",
        "Review required",
        "Follow up"
      ]
    ],
    "side": [
      [
        "Enabled scope",
        "Configured specialist services"
      ],
      [
        "Shared resources",
        "Real local or agreed partner provision"
      ],
      [
        "Unrelated departments",
        "Not required for this configuration"
      ]
    ],
    "note": "A specialist institution retains deep case, procedural and aftercare work without unrelated mandatory divisions.",
    "links": [
      [
        "WF19",
        "Open specialist procedure planning when applicable"
      ],
      [
        "WF20",
        "Coordinate local shared procedure resources"
      ],
      [
        "WF22",
        "Arrange aftercare handover"
      ]
    ],
    "institution": "Specialist Hospital"
  },
  {
    "id": "CF05",
    "patient": true,
    "area": "Institution configuration",
    "title": "Network / external service request",
    "context": "Original referring case context",
    "role": "Authorised requesting appointment",
    "kind": "request",
    "profiles": [
      "WS-06",
      "WS-04"
    ],
    "workflows": [
      "W01",
      "W05",
      "W06",
      "W08",
      "W09",
      "W10"
    ],
    "primary": "Submit authorised request",
    "nav": [
      "My work",
      "Patient & team lists",
      "Requests",
      "Evidence review",
      "Handover"
    ],
    "selected": 2,
    "fields": [
      [
        "Receiving service arrangement",
        "Approved network site or external provider"
      ],
      [
        "Question and authorised data",
        "Purpose, urgency and minimum necessary exchange"
      ],
      [
        "Sender and follow-up owner",
        "Original accountable referring team"
      ],
      [
        "Response and pending work",
        "Track acceptance, returned evidence and review"
      ]
    ],
    "side": [
      [
        "Care responsibility",
        "Retained by current care team"
      ],
      [
        "Delivery / acceptance",
        "Separately confirmed outcomes"
      ],
      [
        "Institution boundaries",
        "No unrestricted shared chart access"
      ]
    ],
    "note": "Cross-institution service exchange is scoped and acknowledged; a network relationship does not grant global access.",
    "links": [
      [
        "WF36",
        "Receiving service responds under its own authority"
      ],
      [
        "WF11",
        "Original recipient reviews returned evidence"
      ],
      [
        "WF35",
        "Reconcile delayed or uncertain exchange"
      ]
    ],
    "institution": "Referring Facility"
  },
  {
    "id": "WF40",
    "area": "Patient access",
    "title": "Patient access & arrivals",
    "context": "Assigned patient-access service",
    "role": "Registration / access professional",
    "kind": "queue",
    "profiles": [
      "WS-05"
    ],
    "workflows": [
      "W01",
      "W02",
      "W03",
      "W09"
    ],
    "primary": "Open selected intake",
    "nav": [
      "Appointments",
      "Arrivals & referrals",
      "Patient identity",
      "Record requests",
      "Follow-up"
    ],
    "selected": 1,
    "heads": [
      "Arrival / access task",
      "Owner",
      "State",
      "Next action"
    ],
    "rows": [
      [
        "Arrival A · synthetic",
        "Access professional",
        "Intake required",
        "Open"
      ],
      [
        "Identity query B",
        "Authorised identity reviewer",
        "Uncertain match",
        "Review"
      ],
      [
        "Referral C · synthetic",
        "Receiving service",
        "Routing required",
        "Coordinate"
      ]
    ],
    "side": [
      [
        "Information",
        "Permitted administrative fields"
      ],
      [
        "Clinical work",
        "Separate professional authority"
      ],
      [
        "Acute presentation",
        "Escalate care without optional admin delay"
      ]
    ],
    "note": "Patient access is distinct from staff appointments. Identity uncertainty and urgent escalation remain explicit.",
    "links": [
      [
        "WF41",
        "Identify / register and record episode intake"
      ],
      [
        "WF07",
        "Coordinate the configured receiving service"
      ],
      [
        "WF35",
        "Resolve identity / delivery uncertainty"
      ]
    ]
  },
  {
    "id": "WF41",
    "area": "Patient access",
    "title": "Patient identity & episode intake",
    "context": "Assigned patient-access service",
    "role": "Registration / access professional",
    "kind": "form",
    "profiles": [
      "WS-05"
    ],
    "workflows": [
      "W01",
      "W02",
      "W03",
      "W09"
    ],
    "primary": "Record permitted intake",
    "nav": [
      "Appointments",
      "Arrivals & referrals",
      "Patient identity",
      "Record requests",
      "Follow-up"
    ],
    "selected": 2,
    "fields": [
      [
        "Identity information",
        "Name, date of birth and locally approved identifiers"
      ],
      [
        "Existing record match",
        "Confirm authorised match or request identity review"
      ],
      [
        "Episode and reason for presentation",
        "Appointment, referral or acute presentation"
      ],
      [
        "Service routing and contact preference",
        "Configured receiving service; phone / account optional"
      ]
    ],
    "side": [
      [
        "Uncertain matching",
        "No silent merge of patient records"
      ],
      [
        "Clinical authority",
        "Not granted by registration"
      ],
      [
        "Urgency",
        "Appropriate care proceeds without optional admin gates"
      ]
    ],
    "note": "Recording intake routes care to its authorised team; it does not grant the access professional clinical privileges.",
    "links": [
      [
        "WF08",
        "Assigned clinical team receives its work item"
      ],
      [
        "WF42",
        "Appropriately authorised assessment follows"
      ],
      [
        "WF40",
        "Return to access worklist"
      ]
    ]
  },
  {
    "id": "WF42",
    "area": "Professional care",
    "title": "Assessment & observations",
    "context": "Original patient / care episode",
    "role": "Authorised assessing professional",
    "kind": "form",
    "profiles": [
      "WS-06",
      "WS-09",
      "WS-10"
    ],
    "workflows": [
      "W01",
      "W02",
      "W03"
    ],
    "primary": "Save assessment evidence",
    "nav": [
      "My care work",
      "Patient & team lists",
      "Assessment",
      "Requests",
      "Handover"
    ],
    "selected": 2,
    "patient": true,
    "fields": [
      [
        "Assessment purpose",
        "Configured clinical / triage assessment within scope"
      ],
      [
        "Observation and unit",
        "Measurement, value, unit and acquisition time"
      ],
      [
        "Evidence source and author",
        "Observed / reported / imported with provenance"
      ],
      [
        "Priority and escalation",
        "Use approved local clinical rules and named recipient"
      ]
    ],
    "side": [
      [
        "Missing values",
        "Not assumed normal or zero"
      ],
      [
        "Record scope",
        "Original patient and episode"
      ],
      [
        "Care responsibility",
        "Named professional and escalation owner"
      ]
    ],
    "note": "Assessment content is profession- and pathway-specific. This drawing invents no clinical thresholds or normal values.",
    "links": [
      [
        "WF09",
        "Return evidence to the care workspace"
      ],
      [
        "WF10",
        "Request further service work"
      ],
      [
        "WF22",
        "Hand over pending assessment duties"
      ],
      [
        "WF38",
        "Required professional sign-off where applicable"
      ]
    ]
  },
  {
    "id": "WF43",
    "area": "Continuity",
    "title": "Discharge & continuing care",
    "context": "Original patient / care episode",
    "role": "Authorised care / transition professional",
    "kind": "form",
    "profiles": [
      "WS-06",
      "WS-09",
      "WS-18",
      "WS-19"
    ],
    "workflows": [
      "W03",
      "W07",
      "W08",
      "W09"
    ],
    "primary": "Review transition plan",
    "nav": [
      "My work",
      "Care responsibilities",
      "Continuing care",
      "Pending follow-up",
      "History"
    ],
    "selected": 2,
    "patient": true,
    "fields": [
      [
        "Disposition and readiness",
        "Authorised care decision and required coordination"
      ],
      [
        "Summary and medicine reconciliation",
        "Reviewed information and permitted instructions"
      ],
      [
        "Outstanding results and tasks",
        "Explicit owners, follow-up and escalation"
      ],
      [
        "Receiving care and patient communication",
        "Next team, appointments and agreed handover"
      ]
    ],
    "side": [
      [
        "Pending work",
        "Retains ownership after discharge"
      ],
      [
        "Physical departure",
        "Separate from clinical / service completion"
      ],
      [
        "Patient integration",
        "Manual pathway remains available"
      ]
    ],
    "note": "Transition preserves unresolved work and named responsibilities. Completion follows local clinical and handover policy.",
    "links": [
      [
        "WF38",
        "Required discharge documentation sign-off"
      ],
      [
        "WF37",
        "Receiving handover where applicable"
      ],
      [
        "WF11",
        "Later results / corrections reach their named owner"
      ],
      [
        "WF40",
        "Coordinate follow-up appointment / access"
      ]
    ]
  }
];
