export const MIN_CHAT_INTERVAL_MS = 2500;
export const BASE_RATE_LIMIT_BACKOFF_MS = 5000;
export const MAX_RATE_LIMIT_BACKOFF_MS = 60_000;

export interface CooldownSnapshot {
  cooldownUntil: number;
  consecutiveRateLimits: number;
  reason: string | null;
}

export function getCooldownRemainingSeconds(cooldownUntil: number, now = Date.now()): number {
  if (!cooldownUntil || cooldownUntil <= now) return 0;
  return Math.ceil((cooldownUntil - now) / 1000);
}

export function computeNextSpacingCooldown(now = Date.now()): number {
  return now + MIN_CHAT_INTERVAL_MS;
}

export function computeRateLimitBackoff(
  previousRateLimits: number,
  now = Date.now()
): CooldownSnapshot {
  const nextCount = Math.min(5, Math.max(1, previousRateLimits + 1));
  const delayMs = Math.min(
    MAX_RATE_LIMIT_BACKOFF_MS,
    BASE_RATE_LIMIT_BACKOFF_MS * Math.pow(2, nextCount - 1)
  );
  const secs = Math.round(delayMs / 1000);
  return {
    cooldownUntil: now + delayMs,
    consecutiveRateLimits: nextCount,
    reason: `Rate limit reached — cooling down for ${secs}s to protect free-tier quota.`,
  };
}
