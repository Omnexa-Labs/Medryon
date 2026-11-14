/**
 * Server-side Sentry: the options instrumentation.ts passes to `Sentry.init`
 * (`serverSentryOptions(process.env)`), exercised with the REAL @sentry/node
 * client; only the transport is replaced. Asserts on serialized envelopes.
 */
import { afterAll, describe, expect, it } from "vitest";
import * as Sentry from "@sentry/node";
import { serializeEnvelope } from "@sentry/core";
import { serverSentryOptions } from "@facilityos/portal-server/observability";

const PATIENT = "3f2a9c1e-1111-4222-8333-444455556666";
const DSN = "https://0123456789abcdef0123456789abcdef@sentry.test.medapp.example/7";

describe("server Sentry options (real @sentry/node)", () => {
  afterAll(() => Sentry.close(0));

  it("reads the runtime env and refuses SaaS or missing DSNs", () => {
    const env = { NODE_ENV: "production" };
    expect(serverSentryOptions(env)).toBeNull();
    expect(
      serverSentryOptions({ ...env, SENTRY_DSN: "https://0123456789abcdef@o1.ingest.sentry.io/4" }),
    ).toBeNull();
    expect(
      serverSentryOptions({ ...env, PUBLIC_SENTRY_DSN: DSN, SENTRY_RELEASE: "test123" }),
    ).toMatchObject({ dsn: DSN, release: "test123" });
  });

  it("sends no exception values, messages, user, extras or request data", async () => {
    const options = serverSentryOptions({
      NODE_ENV: "production",
      SENTRY_DSN: DSN,
      SENTRY_RELEASE: "test123",
      PUBLIC_APP_ENV: "test",
    });
    const envelopes: string[] = [];
    Sentry.init({
      ...options!,
      transport: () => ({
        send: async (envelope) => {
          const raw = serializeEnvelope(envelope);
          envelopes.push(typeof raw === "string" ? raw : new TextDecoder().decode(raw));
          return { statusCode: 200 };
        },
        flush: async () => true,
      }),
    });

    Sentry.withScope((scope) => {
      scope.setUser({ id: "user-42", email: "nurse@ward.example", ip_address: "10.0.0.1" });
      scope.setExtra("access_token", "eyJhbGciOiJIUzI1NiJ9.secret");
      scope.setContext("patient", { name: "Ama Mensah" });
      scope.setSDKProcessingMetadata({
        normalizedRequest: {
          method: "POST",
          url: `https://pms.test/api/pms/patients/${PATIENT}/notes?phone=0241234567`,
          headers: { cookie: "pms_session=eyJhbGciOiJIUzI1NiJ9.cookie", authorization: "Bearer eyJhbGciOiJIUzI1NiJ9.x" },
          data: "Ama Mensah HIV",
        },
      });
      Sentry.captureException(new Error("Ama Mensah 0241234567 HIV positive"));
      Sentry.captureMessage("Ama Mensah missed dialysis");
    });
    await Sentry.flush(2000);

    const all = envelopes.join("\n");
    expect(all).toContain('"value":"[filtered]"');
    expect(all).toContain('"message":"[filtered]"');
    expect(all).toContain('"release":"test123"');
    for (const leak of [PATIENT, "0241234567", "phone", "Ama", "Mensah", "HIV", "dialysis", "eyJhbGciOi", "access_token", "user-42", "nurse@ward.example", "10.0.0.1", "cookie", "Bearer"])
      expect(all, `leaked ${leak}`).not.toContain(leak);
    expect(all).toContain('"request":{"method":"POST","url":"/api/pms/patients/:id/notes"}');
  });
});
