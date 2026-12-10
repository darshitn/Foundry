import { randomInt } from "node:crypto";

const pickupLifetimeMs = 30 * 60 * 1000;
export const maxPickupAttempts = 5;

export function issuePickup(match, now) {
  const previous = match.code;
  do {
    match.code = String(randomInt(10_000_000, 100_000_000));
  } while (match.code === previous);
  match.codeExpires = now + pickupLifetimeMs;
}

export function hasPickupAttemptsRemaining(match) {
  return (match.redeemTries ?? 0) < maxPickupAttempts;
}

export function hasActivePickup(match, now) {
  return match.state === "verified" && hasPickupAttemptsRemaining(match) && match.codeExpires > now;
}
