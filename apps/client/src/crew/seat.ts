import { RoomCode } from "@4tl45/shared";

// The crew seat this browser holds (ACC-06): the room's code, the token that brings the seat back, the callsign typed at
// access, and for Home's and C-01's REJOIN the room's name, the character's and when the seat was last aboard. C-01
// writes it on joining and the terminal keeps it current; a seat that is gone is forgotten. Storage can throw (blocked
// site data, a full quota): C-01 checks it can keep a seat before taking one, since the terminal is another page.

const KEY = "atl45.seat";

export interface SavedSeat {
  code: string;
  resumeToken: string;
  callsign: string;
  roomName: string;
  /** The seat's character, once it has one. */
  name: string;
  lastSeen: number;
}

/** Whatever storage holds, only a whole, usable seat comes back (it is the browser's, not ours). */
export function savedSeat(): SavedSeat | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Partial<Record<keyof SavedSeat, unknown>> | null;
    if (!raw || !RoomCode.safeParse(raw.code).success || typeof raw.resumeToken !== "string" || !raw.resumeToken) return null;
    if (typeof raw.callsign !== "string" || typeof raw.roomName !== "string" || typeof raw.lastSeen !== "number" || !Number.isFinite(raw.lastSeen)) return null;
    return { code: raw.code as string, resumeToken: raw.resumeToken, callsign: raw.callsign, roomName: raw.roomName, name: typeof raw.name === "string" ? raw.name : "", lastSeen: raw.lastSeen };
  } catch {
    return null;
  }
}

/** Whether this browser can keep a seat across pages: checked before joining, so a seat is never taken only to be lost. */
export function canKeepSeat(): boolean {
  try {
    localStorage.setItem(`${KEY}.probe`, "1");
    localStorage.removeItem(`${KEY}.probe`);
    return true;
  } catch {
    return false;
  }
}

export function saveSeat(seat: SavedSeat): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(seat));
  } catch {
    /* kept for this page only */
  }
}

/**
 * Forgets the seat `resumeToken` names, and only that one: a tab left on another room must never erase the seat a
 * newer join saved (audit A08). The token stays the seat's for its life, so it names it.
 */
export function forgetSeat(resumeToken: string): void {
  try {
    if (savedSeat()?.resumeToken === resumeToken) localStorage.removeItem(KEY);
  } catch {
    /* nothing stored */
  }
}
