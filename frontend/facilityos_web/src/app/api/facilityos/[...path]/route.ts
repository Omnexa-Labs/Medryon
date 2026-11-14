import { NextRequest } from "next/server";
import { boundedBody } from "@facilityos/portal-server/http";
import { HttpError } from "@facilityos/portal-server/errors";
import { http } from "@/server/http";
import { sessions } from "@/server/sessions";
import { permitted } from "@/server/policy";
export const runtime = "nodejs";
async function proxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  try {
    if (request.method !== "GET") http.originCheck(request);
    const path = permitted((await context.params).path, request.method);
    if (!path) throw new HttpError(404, "This facility action is unavailable.");
    const headers = new Headers();
    let body: Uint8Array | undefined;
    if (request.method !== "GET") {
      if (
        request.headers.get("Content-Type")?.split(";")[0] !==
        "application/json"
      )
        throw new HttpError(415, "Send valid form details.");
      const key = request.headers.get("Idempotency-Key");
      if (!key || !/^[A-Za-z0-9_-]{1,128}$/.test(key))
        throw new HttpError(422, "The request needs an operation key.");
      headers.set("Idempotency-Key", key);
      headers.set("Content-Type", "application/json");
      const match = request.headers.get("If-Match");
      if (match) headers.set("If-Match", match);
      body = await boundedBody(request, 65536);
    }
    const query = new URLSearchParams();
    for (const name of [
      "after",
      "limit",
      "service",
      "visit",
      "unread",
      "starting",
    ]) {
      const value = request.nextUrl.searchParams.get(name);
      if (value !== null) query.set(name, value);
    }
    const response = await sessions.request(
      http.sessionId(request),
      request.headers.get("X-Session-Scope") || "",
      `${path}${query.size ? "?" + query : ""}`,
      {
        method: request.method,
        headers,
        body: body as BodyInit | undefined,
        signal: request.signal,
      },
    );
    return new Response(response.body, {
      status: response.status,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return http.errorResponse(error);
  }
}
export { proxy as GET, proxy as POST, proxy as PATCH };
