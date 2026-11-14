import type {
  CasSessionStore,
  LockedSessionRecord,
  Tokens,
} from "@facilityos/portal-server/session-types";

export interface Membership {
  status?: string;
  display_name?: string;
  on_duty?: boolean;
  credential_status?: string;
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
