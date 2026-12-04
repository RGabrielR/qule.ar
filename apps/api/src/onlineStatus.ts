import type { OnlineStatus } from "@mortero/shared/onlineStatus";
import { isOnline } from "./shared.js";

/** El estado visible es una preferencia de la cuenta. Las conexiones siguen siendo necesarias para el chat. */
export function publicPresence({ userId, onlineStatus, incognito, suspendedAt, lastSeenAt }: {
  userId: string;
  onlineStatus: OnlineStatus;
  incognito?: boolean;
  suspendedAt?: Date | null;
  lastSeenAt?: Date | number;
}, now = Date.now()): "online" | "recent" | undefined {
  if (incognito || suspendedAt || onlineStatus === "never") return;
  if (isOnline(userId)) return "online";
  const seen = typeof lastSeenAt === "number" ? lastSeenAt : lastSeenAt?.getTime();
  if (seen !== undefined && now - seen < 15 * 60_000) return "recent";
}
