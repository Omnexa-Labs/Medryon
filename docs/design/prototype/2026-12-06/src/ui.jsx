import React, { useEffect, useRef, createContext, useContext } from "react";
export const FormFeedbackContext = createContext({
  error: "",
  clear: () => {},
});
export function Icon({ name = "arrow", size = 20 }) {
  const paths = {
    menu: "M4 6h16M4 12h16M4 18h16",
    arrow: "M5 12h14m-6-6 6 6-6 6",
    work: "M9 5V3h6v2M5 5h14v16H5z",
    people:
      "M16 21v-3a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v3m16 0v-3a4 4 0 0 0-3-3M13 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0m3-3a4 4 0 0 1 0 8",
    layers: "m3 7 9-5 9 5-9 5zm0 5 9 5 9-5M3 17l9 5 9-5",
    report: "M14 3H5v18h14V8zm0 0v6h5M8 13h8M8 17h6",
    handover: "M3 7h17m-4-4 4 4-4 4M21 17H4m4-4-4 4 4 4",
    building: "M3 21h18M6 21V5l7-3v19M13 8h5v13M9 7v1m0 3v1m0 3v1m7-4v1m0 3v1",
    box: "M4 8h16v13H4zm-1-5h18v5H3zm6 9h6",
    shield: "m12 2 8 3v6c0 5-8 10-8 10S4 16 4 11V5z",
    search: "M20 20l-5-5M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0",
    close: "m6 6 12 12M6 18 18 6",
    check: "m5 12 4 4L19 6",
    flask: "M9 3h6m-5 0v7l-6 9v2h16v-2l-6-9V3M7 15h10",
    chevron: "m9 5 7 7-7 7",
  };
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name] || paths.work} />
    </svg>
  );
}
export function Button({ children, variant = "", className = "", ...props }) {
  return (
    <button className={`button ${variant} ${className}`} {...props}>
      {children}
    </button>
  );
}
export function Badge({ children }) {
  const text = String(children);
  const tone = /due|review|unconfirmed|pending|awaiting|unresolved/i.test(text)
    ? "amber"
    : /active|accepted|released|signed|complete|reviewed/i.test(text)
      ? "green"
      : "";
  return <span className={`badge ${tone}`}>{children}</span>;
}
export function Dialog({ title, children, onClose, wide = false, context }) {
  const ref = useRef();
  const feedback = useContext(FormFeedbackContext);
  useEffect(() => {
    feedback.clear();
    const el = ref.current;
    const previousFocus =
      document.activeElement?.tagName !== "BODY"
        ? document.activeElement
        : document.querySelector(".review-strip button");
    el.showModal();
    return () => {
      el.close();
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? "wide" : ""}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === ref.current) onClose();
      }}
    >
      <header className="dialog-head">
        <div>
          <h2>{title}</h2>
          {context && <div className="dialog-context">{context}</div>}
        </div>
        <Button variant="icon" aria-label="Close dialog" onClick={onClose}>
          <Icon name="close" />
        </Button>
      </header>
      <div className="dialog-body">
        {feedback.error && (
          <p className="warning" role="alert">
            {feedback.error}
          </p>
        )}
        {children}
      </div>
    </dialog>
  );
}
export function Search({
  value,
  onChange,
  placeholder = "Find a patient or task",
}) {
  return (
    <label className="search">
      <Icon name="search" />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
export function Field({ label, children }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}
export function Details({ rows }) {
  return (
    <dl className="details">
      {rows.map(([a, b]) => (
        <div key={a}>
          <dt>{a}</dt>
          <dd>{b}</dd>
        </div>
      ))}
    </dl>
  );
}
export function PageTitle({ title, subtitle, children, level = 1 }) {
  const Heading = level === 2 ? "h2" : "h1";
  return (
    <div className="page-title">
      <div>
        <Heading>{title}</Heading>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children && <div className="page-actions">{children}</div>}
    </div>
  );
}
export function Tabs({ items, selected, onSelect }) {
  return (
    <div className="tabs" role="tablist">
      {items.map((t) => (
        <button
          key={t}
          type="button"
          role="tab"
          aria-selected={selected === t}
          onClick={() => onSelect(t)}
        >
          {t}
        </button>
      ))}
    </div>
  );
}
