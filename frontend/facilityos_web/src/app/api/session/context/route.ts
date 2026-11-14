import { NextRequest } from "next/server";
import { boundedBody } from "@facilityos/portal-server/http";
import { HttpError } from "@facilityos/portal-server/errors";
import { http } from "@/server/http";
import { sessions } from "@/server/sessions";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  try {
    http.originCheck(request);
    const body = JSON.parse(
      new TextDecoder().decode(await boundedBody(request, 2048)),
    ) as { grantId?: string };
    if (!body.grantId || !/^[a-f0-9-]{36}$/i.test(body.grantId))
      throw new HttpError(422, "Choose a facility workspace.");
    return http.privateJson(
      await sessions.select(
        http.sessionId(request),
        request.headers.get("X-Session-Scope") || "",
        body.grantId,
      ),
    );
  } catch (error) {
    return http.errorResponse(error);
  }
}
