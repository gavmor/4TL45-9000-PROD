import { send, useApi } from "./api.js";

// Who is at this browser (ACC-03). Public pages only peek: they never mint an anonymous Warden.

export interface WardenView {
  /** Null for an anonymous Warden (rooms tied to this browser only). */
  email: string | null;
  admin: boolean;
  rooms: { total: number; live: number };
}

/** undefined while loading or unreachable; null when nobody is signed in. */
export type Session = WardenView | null | undefined;

export function useSession(epoch: number): Session {
  const me = useApi<{ warden: WardenView | null }>("/api/auth/me?peek=1", epoch);
  return me.state === "ok" ? me.data.warden : undefined;
}

export const signedIn = (s: Session): s is WardenView & { email: string } => !!s?.email;

/** "m.hale@example.com" → "M.HALE", the same byline the server writes under a post. */
export const displayName = (email: string) => email.split("@")[0]!.toUpperCase();

export async function signOut(): Promise<void> {
  await send("POST", "/api/auth/logout").catch(() => undefined);
  location.assign("/");
}
