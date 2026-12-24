import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { FastifyBaseLogger } from "fastify";

// The rooms' upload folders (MAP-01 tiles, AUD-03 sounds) and their quota (PRD #71): every file a room keeps counts,
// every deck's map, the replaced ones kept for the replay, an upload under way and its sounds. The count is read from
// the disk once per room and process, then kept as files come and go, so no upload walks the folder.

/** A room's uploads at most (PRD #71). */
export const ROOM_QUOTA = 256 * 1024 * 1024;
/** What a file takes on disk: whole 4 KB blocks, so a flood of tiny tiles can't hide from the quota. */
const onDisk = (bytes: number) => Math.ceil(bytes / 4096) * 4096;

export class RoomFiles {
  private used = new Map<string, number>();

  constructor(
    readonly dir: string,
    private log: FastifyBaseLogger,
    readonly quota = ROOM_QUOTA
  ) {
    // Made now, not at the first upload: the disk floor (http.ts) measures this folder's disk from the start.
    mkdirSync(dir, { recursive: true });
  }

  /** The refusal past the quota: what the room holds, and its limit. */
  full(roomId: string) {
    return { code: "ROOM_STORAGE_FULL", usedBytes: this.usedBy(roomId), limitBytes: this.quota };
  }

  folder(roomId: string): string {
    return path.join(this.dir, roomId);
  }

  usedBy(roomId: string): number {
    let n = this.used.get(roomId);
    if (n === undefined) {
      const folder = this.folder(roomId);
      const files = existsSync(folder) ? readdirSync(folder, { withFileTypes: true }).filter((e) => e.isFile()) : [];
      n = files.reduce((sum, f) => sum + onDisk(statSync(path.join(folder, f.name)).size), 0);
      this.used.set(roomId, n);
    }
    return n;
  }

  /** Stores a file, unless it would take the room past its quota: false then, and nothing is written. */
  write(roomId: string, name: string, body: Buffer): boolean {
    const after = this.usedBy(roomId) + onDisk(body.length);
    if (after > this.quota) return false;
    mkdirSync(this.folder(roomId), { recursive: true });
    writeFileSync(path.join(this.folder(roomId), name), body);
    this.used.set(roomId, after);
    return true;
  }

  /**
   * One file, or with no name the room's whole folder. Best effort: a file that won't go (a lock, a permission) is
   * logged and left. Thrown from a room's deletion, it stopped the listeners after this one, and the room's terminals
   * were never told it was gone.
   */
  remove(roomId: string, name?: string): void {
    const target = name ? path.join(this.folder(roomId), name) : this.folder(roomId);
    try {
      const size = name ? (statSync(target, { throwIfNoEntry: false })?.size ?? null) : null;
      rmSync(target, { recursive: !name, force: true });
      if (!name) this.used.delete(roomId);
      else if (size !== null && this.used.has(roomId)) this.used.set(roomId, this.used.get(roomId)! - onDisk(size));
    } catch (err) {
      this.log.warn({ err }, "upload cleanup failed");
    }
  }
}
