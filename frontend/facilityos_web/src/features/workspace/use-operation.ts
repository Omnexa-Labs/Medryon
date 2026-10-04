"use client";
import { useRef, useState } from "react";
import { RequestError, request } from "@/lib/api";
import type { Receipt } from "@/lib/types";
interface Operation {
  path: string;
  body: unknown;
  version?: number;
  method: string;
  key: string;
}

/** Retain the exact operation until an uncertain outcome is resolved. PHI stays in tab memory. */
export function useOperation(scope: string, onCommit: () => Promise<void>) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [uncertain, setUncertain] = useState(false);
  const pending = useRef<Operation | null>(null),
    running = useRef(false);
  async function submit<T>(operation: Operation): Promise<Receipt<T> | null> {
    if (running.current) return null;
    running.current = true;
    setBusy(true);
    setError("");
    try {
      const response = await request<Receipt<T>>(
        `/api/facilityos/${operation.path}`,
        scope,
        {
          method: operation.method,
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": operation.key,
            ...(operation.version
              ? { "If-Match": String(operation.version) }
              : {}),
          },
          body: JSON.stringify(operation.body),
        },
      );
      pending.current = null;
      setUncertain(false);
      // A refresh failure must not make a committed command look uncommitted.
      await onCommit().catch(() =>
        setError(
          "The action committed, but the latest chart could not be loaded. Reload the workspace.",
        ),
      );
      return response;
    } catch (failure) {
      const unknown = failure instanceof RequestError && failure.uncertain;
      setError(
        failure instanceof Error
          ? failure.message
          : "The action could not be completed.",
      );
      setUncertain(unknown);
      if (!unknown) pending.current = null;
      return null;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }
  async function execute<T>(
    path: string,
    body: unknown = {},
    version?: number,
    method = "POST",
  ) {
    if (pending.current) {
      setError("Resolve the earlier request before starting another action.");
      return null;
    }
    const operation = { path, body, version, method, key: crypto.randomUUID() };
    pending.current = operation;
    return submit<T>(operation);
  }
  return {
    execute,
    busy,
    error,
    uncertain,
    retry: () =>
      pending.current ? submit(pending.current) : Promise.resolve(null),
  };
}
export type OperationRunner = ReturnType<typeof useOperation>;
