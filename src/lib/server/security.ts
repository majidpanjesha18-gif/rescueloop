import { NextRequest } from "next/server";

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

const rateLimitStore = new Map<string, RateLimitBucket>();

/**
 * Extracts a bounded client identifier from request headers for rate limiting.
 */
export function getClientIdentifier(req: NextRequest): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    return forwarded.split(",")[0].trim().slice(0, 64);
  }
  const realIp = req.headers.get("x-real-ip");
  if (realIp) {
    return realIp.trim().slice(0, 64);
  }
  return "local-client";
}

/**
 * In-memory fixed-window rate limiter with automatic stale bucket pruning.
 */
export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): { allowed: boolean; remaining: number; retryAfterSeconds: number } {
  const now = Date.now();

  // Prune stale entries if store grows large
  if (rateLimitStore.size > 500) {
    rateLimitStore.forEach((bucket, k) => {
      if (bucket.resetAt <= now) {
        rateLimitStore.delete(k);
      }
    });
  }

  const existing = rateLimitStore.get(key);
  if (!existing || existing.resetAt <= now) {
    rateLimitStore.set(key, { count: 1, resetAt: now + windowMs });
    return {
      allowed: true,
      remaining: maxRequests - 1,
      retryAfterSeconds: Math.ceil(windowMs / 1000),
    };
  }

  if (existing.count >= maxRequests) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
    };
  }

  existing.count += 1;
  return {
    allowed: true,
    remaining: Math.max(0, maxRequests - existing.count),
    retryAfterSeconds: Math.max(1, Math.ceil((existing.resetAt - now) / 1000)),
  };
}

/**
 * Sanitizes untrusted strings before embedding in structured LLM prompts.
 * Removes control characters, collapses newlines, and strips markdown fence tokens.
 */
export function sanitizePromptText(value: string, maxLength: number = 200): string {
  return value
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/```/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

/**
 * Verifies same-origin (when Origin header is supplied by browser) and JSON Content-Type,
 * then parses a bounded JSON request body up to maxBytes (default 64 KB).
 */
export async function parseBoundedJsonBody(
  req: NextRequest,
  maxBytes: number = 65_536
): Promise<
  | { ok: true; data: unknown }
  | { ok: false; status: 400 | 403 | 413 | 415; error: string }
> {
  const originHeader = req.headers.get("origin");
  const hostHeader = req.headers.get("host");
  if (originHeader && hostHeader) {
    try {
      const originHost = new URL(originHeader).host;
      if (originHost !== hostHeader) {
        return { ok: false, status: 403, error: "Cross-origin request rejected." };
      }
    } catch {
      return { ok: false, status: 403, error: "Invalid request origin." };
    }
  }

  const contentType = req.headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("application/json")) {
    return {
      ok: false,
      status: 415,
      error: "Content-Type must be application/json.",
    };
  }

  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader) {
    const declaredLen = Number(contentLengthHeader);
    if (Number.isFinite(declaredLen) && declaredLen > maxBytes) {
      return { ok: false, status: 413, error: "Request payload exceeds maximum allowed size." };
    }
  }

  let rawText: string;
  try {
    rawText = await req.text();
  } catch {
    return { ok: false, status: 400, error: "Unable to read request body." };
  }

  if (Buffer.byteLength(rawText, "utf8") > maxBytes) {
    return { ok: false, status: 413, error: "Request payload exceeds maximum allowed size." };
  }

  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return { ok: false, status: 400, error: "Malformed JSON request body." };
  }
}
