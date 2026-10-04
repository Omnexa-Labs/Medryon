import type {
  CasSessionStore,
  LockedSessionRecord,
  Tokens,
} from "@medapp/portal-server/session-types";

export interface Membership {
  id: string;
  role: string;
  service: string;
  privileges: string[];
  version: number;
}
export interface WorkspaceContext {
  handle: string;
  label: string;
  expires_at: string;
  grantId: string;
  membership: Membership;
}
export interface SessionRecord extends LockedSessionRecord {
  tokens: Tokens;
  deviceId: string;
  accessExpiresAt: number;
  demo: boolean;
  context: WorkspaceContext | null;
}
export type SessionStore = CasSessionStore<SessionRecord>;
