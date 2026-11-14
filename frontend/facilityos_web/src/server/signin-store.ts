import "server-only";
import Redis from "ioredis";
import { createAttemptStore } from "@facilityos/portal-server/signin-store";
import { createRedisClient, hashedKey } from "@facilityos/portal-server/store";

interface SigninAttempt {
  deviceId: string;
  challenge: string;
  scope: string;
  expiresAt: number;
}
// Challenges use the existing shared expiring, owner-bound Redis lease contract.
const redis = createRedisClient({
  url: () => process.env.FACILITYOS_WEB_REDIS_URL,
  unavailable: "Two-factor sign-in requires the session store.",
  Redis,
}) as () => Redis;
export const attempts = createAttemptStore<SigninAttempt>(redis, (id) =>
  hashedKey("medapp:facilityos:signin:")(id),
);
