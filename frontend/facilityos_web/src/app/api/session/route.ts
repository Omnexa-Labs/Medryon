import { NextRequest } from "next/server";
import { http } from "@/server/http";
import { sessions } from "@/server/sessions";
export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  try {
    return http.privateJson(await sessions.identity(http.sessionId(request)));
  } catch (error) {
    return http.errorResponse(error);
  }
}
export async function DELETE(request: NextRequest) {
  try {
    http.originCheck(request);
    await sessions.logout(
      http.sessionId(request),
      request.headers.get("X-Session-Scope") || "",
    );
    return http.clearSession(http.privateJson({ signedOut: true }));
  } catch (error) {
    return http.errorResponse(error);
  }
}
