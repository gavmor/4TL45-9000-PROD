import { useEffect, useState } from "react";

export type Lang2 = { en: string; es: string };

export type Load<T> = { state: "loading" } | { state: "ok"; data: T } | { state: "missing" } | { state: "error" };

/** GET a JSON endpoint. A 404 is "missing"; any other failure (network, 5xx) is "error". Refetches when `key` changes. */
export function useApi<T>(url: string, key: unknown = 0): Load<T> {
  const [load, setLoad] = useState<Load<T>>({ state: "loading" });
  useEffect(() => {
    let live = true;
    fetch(url)
      .then(async (res) => {
        if (!live) return;
        if (res.status === 404) setLoad({ state: "missing" });
        else if (!res.ok) setLoad({ state: "error" });
        else {
          const data = (await res.json()) as T;
          if (live) setLoad({ state: "ok", data });
        }
      })
      .catch(() => live && setLoad({ state: "error" }));
    return () => {
      live = false;
    };
  }, [url, key]);
  return load;
}

/** A JSON request. Resolves with any HTTP status; rejects only when the server can't be reached. */
export async function send<T>(method: string, url: string, body?: unknown): Promise<{ status: number; data: T }> {
  const res = await fetch(url, {
    method,
    // No content-type without a body: Fastify refuses an empty JSON body.
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as T };
}

/** The current time, ticking once a second while `active` (for countdowns). */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [active]);
  return now;
}

/** A number in two digits: 07. */
export const two = (n: number) => String(n).padStart(2, "0");

/** hh:mm:ss of a duration: session clocks, the one-shot expiry. */
export const hms = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(two).join(":");
};

/** mm:ss for countdowns. */
export const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${two(Math.floor(s / 60))}:${two(s % 60)}`;
};

/** Hands the browser a file to save. The URL is freed a second later: freed at once, some browsers drop the download. */
export function saveFile(blob: Blob, name: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
