/**
 * Error type shared by every portal BFF. `status` is the HTTP status the
 * browser receives, `code` an optional machine-readable hint the portal client
 * uses to react (`session_changed`, `workspace_required`, ...).
 */
export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export interface ResponseErrorOptions {
  /** Message shown when the upstream answered with a 5xx. */
  unavailable: string;
  /**
   * Status reported to the browser for an upstream 5xx. hms/pms collapse every
   * upstream failure to 503; partner/admin pass the upstream status through.
   */
  unavailableStatus?: number;
  /**
   * When set, an upstream 401 becomes `HttpError(401, unauthorized)` without
   * reading the body (hms/pms). When unset the body's `detail` is used.
   */
  unauthorized?: string;
  /** Accept `{ error: "..." }` bodies as well as `{ detail }` (partner/admin). */
  errorField?: boolean;
  /** Fallback message when the body has no usable detail. */
  fallback?: string;
}

/** Builds the portal's `responseError(response)` from its message policy. */
export function createResponseError(options: ResponseErrorOptions) {
  return async function responseError(response: Response): Promise<HttpError> {
    if (response.status >= 500)
      return new HttpError(
        options.unavailableStatus ?? response.status,
        options.unavailable,
      );
    if (response.status === 401 && options.unauthorized)
      return new HttpError(401, options.unauthorized);
    let message = options.fallback ?? "The request could not be completed.";
    try {
      const body = await response.json();
      if (typeof body.detail === "string") message = body.detail;
      else if (options.errorField && typeof body.error === "string")
        message = body.error;
      else if (Array.isArray(body.detail))
        message = body.detail
          .map(
            (item: { msg?: string }) => item.msg || "Check the form fields.",
          )
          .join(" ");
    } catch {
      /* Some upstream failures have no JSON body. */
    }
    return new HttpError(response.status, message);
  };
}
