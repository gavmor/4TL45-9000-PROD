import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

// A room with a fixed code, for tests and the e2e seed (RoomStore.create draws a random one). It gets its first
// event too, so the RoomStore opens it like any other room.
export function addRoom(
  db: DatabaseSync,
  room: { code: string; name: string; wardenId?: string; status?: "lobby" | "live" | "ended" }
): string {
  const id = randomUUID();
  const now = Date.now();
  const status = room.status ?? "lobby";
  db.prepare(
    "INSERT INTO rooms (id, code, name, mode, status, warden_id, created_at, last_active_at) VALUES (?, ?, ?, 'campaign', ?, ?, ?, ?)"
  ).run(id, room.code, room.name, status, room.wardenId ?? "nobody", now, now);
  const created = {
    id,
    code: room.code,
    name: room.name,
    mode: "campaign",
    status,
    kept: false,
    session: 0,
    createdAt: now,
    lastActiveAt: now,
    // DEFAULT_SETTINGS, written out: the e2e seed runs this file under plain Node, which can't load shared's source.
    settings: { sheetLock: false, selfDamage: false, defaultRollVisibility: "public" }
  };
  db.prepare("INSERT INTO events (room_id, seq, ts, actor_id, session, fact) VALUES (?, 1, ?, NULL, 0, ?)").run(
    id,
    now,
    JSON.stringify({ t: "room:created", room: created })
  );
  return id;
}
