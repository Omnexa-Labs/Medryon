import { NextRequest } from "next/server";
import { boundedBody } from "@facilityos/portal-server/http";
import { HttpError } from "@facilityos/portal-server/errors";
import { http } from "@/server/http";
import { sessions } from "@/server/sessions";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  try {
    http.originCheck(request);
    if (
      process.env.NODE_ENV !== "development" ||
      process.env.ENV === "production" ||
      process.env.ENV === "prod" ||
      !process.env.FACILITYOS_WEB_DEMO_ACTORS
    )
      throw new HttpError(404, "This sign-in method is unavailable.");
    const body = JSON.parse(
      new TextDecoder().decode(await boundedBody(request, 1024)),
    ) as { actor?: string };
    const actors = JSON.parse(process.env.FACILITYOS_WEB_DEMO_ACTORS) as Record<
      string,
      { access_token: string; expires_at: number }
    >;
    const actor = actors[body.actor || ""];
    if (!actor || actor.expires_at <= Date.now())
      throw new HttpError(
        401,
        "The synthetic session expired. Reseed the demo.",
      );
    const previous = request.cookies.get(http.cookieName())?.value;
    if (previous)
      await sessions.logout(
        previous,
        request.headers.get("X-Session-Scope") ?? "",
      );
    const result = await sessions.begin(
      {
        access_token: actor.access_token,
        refresh_token: "synthetic-no-refresh",
        expires_in: Math.floor((actor.expires_at - Date.now()) / 1000),
      },
      true,
    );
    return http.setSession(
      http.privateJson({ scope: result.scope, grants: result.grants }),
      result.id,
    );
  } catch (error) {
    return http.errorResponse(error);
  }
}
