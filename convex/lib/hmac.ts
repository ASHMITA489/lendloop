/**
 * HMAC-SHA256 request signing shared by both directions of the n8n integration.
 *
 *   signature = hex(HMAC_SHA256(secret, `${timestamp}.${rawBody}`))
 *   headers:   X-LendLoop-Timestamp: <unix seconds>
 *              X-LendLoop-Signature: sha256=<signature>
 *
 * Including the timestamp in the signed string and rejecting stale timestamps
 * prevents replaying a captured request later. Uses Web Crypto only, so it runs
 * in the default Convex runtime (no Node.js action needed).
 */
import { LIMITS } from "./constants";

export const SIGNATURE_HEADER = "X-LendLoop-Signature";
export const TIMESTAMP_HEADER = "X-LendLoop-Timestamp";
export const EVENT_ID_HEADER = "X-LendLoop-Event-Id";

const encoder = new TextEncoder();

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return Array.from(new Uint8Array(sig), (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function signRequest(secret: string, rawBody: string, nowMs = Date.now()) {
  const timestamp = Math.floor(nowMs / 1000).toString();
  const signature = await hmacHex(secret, `${timestamp}.${rawBody}`);
  return { timestamp, signature: `sha256=${signature}` };
}

/** Constant-time string comparison (avoids leaking how many leading chars matched). */
function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export type VerifyResult = { ok: true } | { ok: false; reason: string };

export async function verifyRequest(args: {
  secret: string;
  rawBody: string;
  timestamp: string | null;
  signature: string | null;
  nowMs?: number;
}): Promise<VerifyResult> {
  const { secret, rawBody, timestamp, signature, nowMs = Date.now() } = args;
  if (!timestamp || !signature) return { ok: false, reason: "missing signature headers" };
  if (!/^\d{1,12}$/.test(timestamp)) return { ok: false, reason: "malformed timestamp" };

  const ageSeconds = Math.abs(nowMs / 1000 - Number(timestamp));
  if (ageSeconds > LIMITS.signatureToleranceSeconds) {
    return { ok: false, reason: "timestamp outside tolerance" };
  }

  const expected = `sha256=${await hmacHex(secret, `${timestamp}.${rawBody}`)}`;
  return timingSafeEqual(expected, signature) ? { ok: true } : { ok: false, reason: "bad signature" };
}
