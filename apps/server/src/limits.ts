import type { IncomingHttpHeaders } from "node:http";
import type { FastifyReply } from "fastify";
import type { ZodError } from "zod";

/**
 * Fixed-window counter per key (an IP, an email). Expired keys are swept at least once a minute, so an IP
 * is forgotten within its window plus a minute (NFR-06 and /privacy: "one hour at most"; keep windows ≤ 59 min).
 * shortcut: fixed window, not a token bucket (from the legacy build): a burst can straddle a boundary and
 * get 2× the budget for a moment. Fine for abuse control; swap if it needs to be exact.
 */
export class Window {
  private hits = new Map<string, { n: number; resetAt: number }>();

  constructor(
    private readonly max: number,
    private readonly ms: number
  ) {
    setInterval(() => this.sweep(Date.now()), Math.min(ms, 60_000)).unref();
  }

  private sweep(now: number): void {
    for (const [k, hit] of this.hits) if (hit.resetAt <= now) this.hits.delete(k);
  }

  /** Counts one hit. False once the key has spent its budget for this window. */
  take(key: string, now = Date.now()): boolean {
    const hit = this.hits.get(key);
    if (!hit || hit.resetAt <= now) {
      this.hits.set(key, { n: 1, resetAt: now + this.ms });
      return this.max >= 1;
    }
    hit.n += 1;
    return hit.n <= this.max;
  }

  /** True when the key has already spent its budget: checks without counting. */
  spent(key: string, now = Date.now()): boolean {
    const hit = this.hits.get(key);
    return !!hit && hit.resetAt > now && hit.n >= this.max;
  }

  /** Milliseconds until the key's window resets. */
  retryInMs(key: string, now = Date.now()): number {
    const hit = this.hits.get(key);
    return hit ? Math.max(1000, hit.resetAt - now) : 1000;
  }
}

/** 400 with the fields Zod refused, in the one shape the client reads. */
export const invalid = (reply: FastifyReply, error: ZodError) => reply.code(400).send({ code: "INVALID", fields: error.issues.map((i) => i.path.join(".")) });

/** 429 with the wait, in the one shape the client reads. */
export function tooMany(reply: FastifyReply, limit: Window, key: string) {
  return reply.code(429).send({ code: "RATE_LIMITED", retryInMs: limit.retryInMs(key) });
}

/**
 * The address a socket really came from: the legacy rule, the same as Fastify's trustProxy for HTTP. Behind a
 * proxy every connection arrives from the proxy, so a lockout or a kick ban would hit the whole table. With
 * TRUST_PROXY=<hops> the client is read from X-Forwarded-For, trusting only what our own proxies appended.
 */
export function clientIp(remote: string | undefined, headers: IncomingHttpHeaders, hops: number): string {
  const direct = remote ?? "?";
  if (hops <= 0) return direct;
  const xff = headers["x-forwarded-for"];
  const chain = (Array.isArray(xff) ? xff.join(",") : (xff ?? "")).split(",").map((s) => s.trim()).filter(Boolean);
  chain.push(direct);
  return chain[Math.max(0, chain.length - 1 - hops)]!;
}
