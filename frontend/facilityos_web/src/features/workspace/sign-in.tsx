"use client";
import { useEffect, useState } from "react";
import { request } from "@/lib/api";
import { analytics } from "@/lib/observability/analytics";
import type { Identity } from "@/lib/types";
import { Workspace } from "./workspace";
import { Administration } from "@/features/administration/administration";
import { LabWorkspace } from "@/features/laboratory/lab-workspace";
import { MembershipOnboarding } from "@/features/administration/onboarding";

export function FacilityApplication({
  demoAvailable,
}: {
  demoAvailable: boolean;
}) {
  const [identity, setIdentity] = useState<Identity | null>(null),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [actor, setActor] = useState("clinician");
  const [mfaScope, setMfaScope] = useState<string | null>(null),
    [code, setCode] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    request<Identity>("/api/session", "", { signal: controller.signal })
      .then(setIdentity)
      .catch((e) => {
        if (e.name !== "AbortError" && e.status !== 401) setError(e.message);
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, []);
  // A different signed-in session (or none) starts a new anonymous analytics
  // identity once the session state has settled, so two staff members on one
  // browser are never linked.
  useEffect(() => {
    if (!loading) analytics.sessionChanged(identity?.scope ?? null);
  }, [identity, loading]);
  async function select(scope: string, grantId: string) {
    await request("/api/session/context", scope, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grantId }),
    });
    setIdentity(await request<Identity>("/api/session", ""));
  }
  async function login(demo?: string) {
    setBusy(true);
    setError("");
    try {
      const result = await request<{
        scope: string;
        grants?: { id: string; label: string }[];
        mfa_required?: boolean;
      }>(
        demo
          ? "/api/session/demo"
          : mfaScope
            ? "/api/session/verify"
            : "/api/session/login",
        identity?.scope ?? "",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            demo
              ? { actor: demo }
              : mfaScope
                ? { scope: mfaScope, code }
                : { email, password },
          ),
        },
      );
      setPassword("");
      setCode("");
      if (demo) setActor(demo);
      if (result.mfa_required) {
        setMfaScope(result.scope);
        return;
      }
      setMfaScope(null);
      if (result.grants?.length === 1)
        await select(result.scope, result.grants[0].id);
      else setIdentity(await request<Identity>("/api/session", ""));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setBusy(true);
    try {
      await request("/api/session", identity!.scope, { method: "DELETE" });
      // New anonymous analytics identity and session for whoever signs in next.
      analytics.reset();
      setIdentity(null);
      setPassword("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign-out failed.");
    } finally {
      setBusy(false);
    }
  }
  if (loading)
    return (
      <main className="signin">
        <h1>MedAPP FacilityOS</h1>
        <p>Loading workspace…</p>
      </main>
    );
  if (identity?.context) {
    const member = identity.context.membership;
    if (
      member.status === "invited" ||
      (["nurse", "clinician", "lab_technician"].includes(member.role) &&
        member.on_duty === false)
    )
      return (
        <MembershipOnboarding
          identity={identity}
          onLogout={logout}
          onRefresh={async () =>
            setIdentity(await request<Identity>("/api/session", ""))
          }
        />
      );
    if (["administrator", "credential_reviewer"].includes(member.role))
      return (
        <Administration
          identity={identity}
          onLogout={logout}
          onDemoChange={demoAvailable ? login : undefined}
        />
      );
    if (member.role === "lab_technician")
      return (
        <LabWorkspace
          key={identity.scope}
          identity={identity}
          onLogout={logout}
          onDemoChange={demoAvailable ? login : undefined}
        />
      );
    return (
      <Workspace
        key={identity.scope}
        identity={identity}
        onLogout={logout}
        onDemoChange={demoAvailable ? login : undefined}
        demoActor={actor}
      />
    );
  }
  return (
    <main className="signin">
      <h1>MedAPP FacilityOS</h1>
      <p>Sign in to your facility workspace.</p>
      {identity ? (
        <section>
          <h2>Choose workspace</h2>
          {!identity.grants.length ? (
            <p>No active invitations or memberships are available.</p>
          ) : null}
          {identity.grants.map((g) => (
            <button
              className="primary full"
              key={g.id}
              disabled={busy}
              onClick={() => {
                setBusy(true);
                select(identity.scope, g.id)
                  .catch((e) => setError(e.message))
                  .finally(() => setBusy(false));
              }}
            >
              {g.label}
            </button>
          ))}
          <button className="quiet" onClick={logout}>
            Sign out
          </button>
        </section>
      ) : (
        <form
          className="form-column"
          onSubmit={(e) => {
            e.preventDefault();
            login();
          }}
        >
          {mfaScope ? (
            <>
              <label>
                Authenticator or recovery code
                <input
                  autoComplete="one-time-code"
                  required
                  minLength={6}
                  maxLength={32}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
              <button className="primary" disabled={busy}>
                Verify sign-in
              </button>
              <button
                type="button"
                className="quiet"
                disabled={busy}
                onClick={() => {
                  setMfaScope(null);
                  setCode("");
                }}
              >
                Restart sign-in
              </button>
            </>
          ) : (
            <>
              <label>
                Email
                <input
                  type="email"
                  autoComplete="username"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </label>
              <label>
                Password
                <input
                  type="password"
                  required
                  autoComplete="current-password"
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
              <button className="primary" disabled={busy}>
                Sign in
              </button>
            </>
          )}
        </form>
      )}
      {demoAvailable ? (
        <section className="section-rule">
          <h2>Synthetic demonstration</h2>
          <p>Explore the manual care workflow with training records.</p>
          <button
            className="secondary"
            disabled={busy}
            onClick={() => login("clinician")}
          >
            Open demonstration
          </button>
        </section>
      ) : null}
      {error ? (
        <p className="error-text" role="alert">
          {error}
        </p>
      ) : null}
    </main>
  );
}
