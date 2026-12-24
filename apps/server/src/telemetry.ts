import { randomUUID } from "node:crypto";

// Telemetry is off unless the host turns it on (decision #20): POSTHOG_KEY enables
// product analytics, SENTRY_DSN enables error reports. Both leave from the server
// only — browsers never talk to a third party — and carry random ids, never names,
// emails, IPs or anything a player typed. Unset, nothing here touches the network.

type Props = Record<string, string | number | boolean>;

export type Send = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<unknown>;

export type Telemetry = ReturnType<typeof createTelemetry>;

export function createTelemetry(env: NodeJS.ProcessEnv = process.env, send: Send = fetch) {
  const posthogKey = env.POSTHOG_KEY || null;
  const posthogHost = (env.POSTHOG_HOST || "https://us.i.posthog.com").replace(/\/+$/, "");
  const sentry = env.SENTRY_DSN ? parseDsn(env.SENTRY_DSN) : null;

  // Fire and forget: a dead analytics endpoint must never take the table down.
  const post = (url: string, body: string, headers: Record<string, string>): void =>
    void send(url, { method: "POST", headers, body }).catch(() => undefined);

  return {
    analytics: !!posthogKey,
    errors: !!sentry,

    track(event: string, distinctId: string, props: Props = {}): void {
      if (!posthogKey) return;
      post(
        `${posthogHost}/i/v0/e/`,
        JSON.stringify({
          api_key: posthogKey,
          event,
          distinct_id: distinctId,
          properties: { ...props, $process_person_profile: false },
          timestamp: new Date().toISOString()
        }),
        { "content-type": "application/json" }
      );
    },

    error(err: unknown, context: Props = {}): void {
      if (!sentry) return;
      const e = err instanceof Error ? err : new Error(String(err));
      const eventId = randomUUID().replace(/-/g, "");
      const event = {
        event_id: eventId,
        timestamp: Date.now() / 1000,
        platform: "node",
        level: "error",
        release: env.RELEASE || undefined,
        environment: env.NODE_ENV || "development",
        exception: { values: [{ type: e.name, value: e.message, stacktrace: { frames: frames(e.stack) } }] },
        extra: context
      };
      post(
        sentry.url,
        [JSON.stringify({ event_id: eventId, sent_at: new Date().toISOString() }), JSON.stringify({ type: "event" }), JSON.stringify(event)].join("\n"),
        {
          "content-type": "application/x-sentry-envelope",
          "x-sentry-auth": `Sentry sentry_version=7, sentry_key=${sentry.key}, sentry_client=4tl45/1`
        }
      );
    }
  };
}

/** `https://<key>@<host>[/<prefix>]/<project>` → the envelope endpoint and its key. */
export function parseDsn(dsn: string): { url: string; key: string } | null {
  try {
    const u = new URL(dsn);
    const parts = u.pathname.split("/").filter(Boolean);
    const project = parts.pop();
    if (!u.username || !project) return null;
    const prefix = parts.length ? `/${parts.join("/")}` : "";
    return { url: `${u.protocol}//${u.host}${prefix}/api/${project}/envelope/`, key: u.username };
  } catch {
    return null;
  }
}

/** V8 stack text → Sentry frames, oldest call first. */
function frames(stack = ""): { function: string; filename: string; lineno: number; colno: number }[] {
  return stack
    .split("\n")
    .map((line) => /at (?:(.+?) \()?(.+?):(\d+):(\d+)\)?$/.exec(line.trim()))
    .filter((m): m is RegExpExecArray => m !== null)
    .map((m) => ({ function: m[1] ?? "?", filename: m[2]!, lineno: Number(m[3]), colno: Number(m[4]) }))
    .reverse();
}
