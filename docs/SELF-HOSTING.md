# Self-hosting 4TL45-9000

One container serves the built client, the API and the live connection; the state is one SQLite file and an upload
folder under `/data`. Every setting is optional. Every variable is in `.env.example` and PRD Appendix B.

## Run it

From the published image, with no clone and nothing to set (once the repository is public; PRD #81):

```bash
docker run -d -p 8080:8080 -v 4tl45-data:/data ghcr.io/gixar/4tl45-9000:latest     # http://localhost:8080
```

Or save `docker-compose.release.yml` (one file, from the repository) anywhere and run it there; a `.env` beside it
holds the settings you want:

```bash
docker compose -f docker-compose.release.yml up -d
docker compose -f docker-compose.release.yml --profile update up -d    # the same, and it follows new releases
```

From a clone, building the image yourself:

```bash
docker compose up -d        # http://localhost:8080
```

With no `SESSION_SECRET` the server makes one on its first boot and keeps it in the data volume
(`/data/session-secret`), so sign-ins and anonymous Wardens' rooms survive a restart. Set your own to move an instance
between volumes, and when you rely on Litestream: it restores the database, not that file. The boot log says which
secret is in use (`cookie secret: SESSION_SECRET`, `kept in …` or `new, kept in …`): a `new` you didn't expect means
earlier sign-ins no longer work.

## Playing at home, on the same Wi-Fi

The phones join over your network at the PC's address (for example `http://192.168.1.20:8080`), not `localhost`,
which on a phone means the phone.

- Open the console at that address and the invite's QR and link already carry it.
- Opened on the PC itself (`http://localhost:8080`), the invite (Q) has a **LOCAL NETWORK** switch. Run without
  Docker, the server knows the PC's address: the switch is on and the QR and the link carry it from the first look.
- Under Docker the server can't see its host's address. Start it with `scripts/up.ps1` (Windows PowerShell) or
  `scripts/up.sh` (Linux, macOS) instead of `docker compose up -d`: each start reads the PC's current address and the
  QR carries it. Other compose options go first (`scripts/up.ps1 -f docker-compose.release.yml`).
- Started any other way under Docker, the QR carries the PC's name (`http://desktop-name.local:8080`), which most
  phones on the same Wi-Fi open; if yours doesn't, turn the switch on and type the address (that browser keeps it).
- Let port 8080 through the PC's firewall for your private network.

Over plain `http://` the browser allows less, and nothing in this app can change it: phones can't install the app or
start it offline. Everything else works, COPY LINK included. For
the rest you need `https://`: a Cloudflare Tunnel or Tailscale's HTTPS in front of port 8080, or a reverse proxy with
a certificate (Caddy gets one by itself for a domain). Then set `PUBLIC_BASE_URL=https://…` and `TRUST_PROXY=1`
(below).

The image carries no `node_modules`: the server is one bundled file and `node:sqlite` is built into Node 24. It runs
as `node` (uid 1000) and reports `healthy` through its own healthcheck on `/healthz`. CI builds the image, boots it and
smoke-tests it on every push (`.github/workflows/ci.yml`, job `image`).

Worth setting on a real instance:

| Variable | Why |
|---|---|
| `PUBLIC_BASE_URL` | The address in emailed sign-in links; `https://…` also makes the session cookie Secure |
| `RESEND_API_KEY`, `MAGIC_LINK_FROM` | Sends the sign-in links. Unset, each link is written to the server log instead (`docker compose logs terminal`), and the sign-in page says so |
| `ADMIN_EMAIL` | The Warden who may write news at `/admin/news` |
| `INSTANCE_OWNER`, `INSTANCE_CONTACT` | Shown on `/privacy`, where people learn who runs this instance |

## Content pack

The image carries the generic pack. To use your own, mount it read-only and point `CONTENT_PACK_DIR` at it
(`-v /srv/my-pack:/pack:ro`, `CONTENT_PACK_DIR=/pack`; PRD §6). Keep it outside the folder you build the image in. `GET /api/content` serves a public pack to anyone; a pack
marked `"private": true` goes only to Wardens signed in by email and the seats of their rooms, everyone else getting
the generic pack. The server's own rolls follow the same rule: an anonymous Warden's room plays on the generic pack.
Anyone may sign in by email, though. On an instance where others can, name the Wardens who get the pack:

```env
PACK_EMAILS=you@example.com,cowarden@example.com
```

Only those Wardens (signed in with one of those addresses), their rooms and their rooms' players get it; everyone
else plays on the generic pack. Without `PACK_EMAILS`, never mount a pack you may not publish (such as one transcribed
from the books) on an instance where others can sign in (PRD #78, #82).

## Source

The image carries the source it was built from and serves it at `/source.tar.gz`; the footer's SOURCE link offers it
to your users, as the AGPL asks (PRD #80). Only the project's own folders and files go in (the `source` stage of the
`Dockerfile` names them), so nothing else you keep in the build folder is published. Built from a git checkout, a
file git doesn't track inside those folders stays out too; built from the archive itself (no git), everything in
them goes in. If you change the code, what you changed in tracked files is what your users are offered: a new file
has to be added to git (`git add`) to be part of it.

## Behind a tunnel or reverse proxy

Cloudflare Tunnel, Caddy and nginx all make every player arrive from the proxy's address. Tell the server how many
proxy hops to trust, or one kick bans the whole table and one person guessing codes locks everyone out:

```env
TRUST_PROXY=1               # one tunnel or proxy in front of the container
PUBLIC_BASE_URL=https://terminal.example.com
```

With `TRUST_PROXY=0` (the default) `X-Forwarded-For` is ignored, so it can't be spoofed to dodge a rate limit. Only
raise it when a proxy really sits in front.

## Storage limits

So one account can't fill the disk (PRD #71):

- A Warden holds at most **20 rooms**.
- A room's uploads (every deck's map, replaced maps kept for the replay, sounds) stop at **256 MB**.
- A room's log has a **100 MB** budget (`ROOM_LOG_MB`), never trimmed: the Warden is warned at 80%; at 100% no new
  session, upload or import starts, while a session already running plays to its end.
- While the data disk has under **1 GB** free, nothing new is stored (rooms, imports, uploads) and `/healthz` answers
  `"status": "LOW DISK"` (still 200, so the container stays healthy): point your monitor at it.

A Warden deletes their account, and every room with it, from SETTINGS → DELETE ACCOUNT.

## Backups (Litestream)

The `backup` profile runs Litestream beside the app and streams the database to any S3-compatible bucket (Cloudflare
R2's free tier is plenty):

```env
S3_ENDPOINT=https://<account>.r2.cloudflarestorage.com
S3_BUCKET=4tl45
S3_REGION=auto              # R2; your bucket's region on AWS
S3_KEY=...
S3_SECRET=...
```

```bash
docker compose --profile backup up -d
```

Litestream syncs every 10 s and keeps a week of snapshots (`litestream.yml`). The image is pinned (0.5.17): 0.5
changed the config format, so upgrade deliberately. Litestream backs up the database only: the upload folder
(`/data/uploads`, deckplans and sounds) needs your volume's own snapshots.

### Restoring after a lost volume

```bash
docker compose stop terminal
docker compose run --rm restore
docker compose --profile backup up -d
```

`restore` is a one-shot service in `docker-compose.yml`. It runs as root, because a lost volume comes back root-owned
and the sidecar's uid 1000 couldn't write into it, then hands the files to the app's user. It won't overwrite an
existing database: if the app already booted on the new volume and made an empty one, the command stops with *output
path already exists*. Overwrite it deliberately:

```bash
docker compose run --rm restore -force -if-replica-exists /data/4tl45.db
```

`-if-replica-exists` makes it a no-op when the bucket is empty, so it is safe as the first step of a move. Anything
written in the last sync interval (10 s) before the loss may be missing; everything older is back.

From Git Bash on Windows, put `MSYS_NO_PATHCONV=1` before that command, or Git Bash turns `/data/4tl45.db` into a
Windows path.

Proven (2026-10-23) with this compose file against a local S3-compatible store (SeaweedFS's S3 gateway, as MinIO no
longer publishes images): replicate, write a room, **delete the data volume**, run the commands above, boot: the
room, the Warden's notes, the crew and every roll came back under the same Warden's cookie; a restore over an existing
database was refused, and `-force` overwrote it; Litestream resumed replicating.

### The drill

`pnpm drill` proves the restore end to end, against the built server and a local file replica (the same replication
code as S3, minus the transport):

1. boots the server with Litestream beside it;
2. writes a room: a crew member, the Warden's notes, a dozen rolls;
3. kills the server and deletes the whole data directory;
4. restores from the replica and checks `PRAGMA integrity_check`;
5. boots on the restored file and checks, through the API and the live connection as the same Warden, that the room,
   the notes, the crew and every roll came back.

```bash
pnpm build
LITESTREAM=/path/to/litestream pnpm drill     # or litestream on PATH
```

With Docker but no Litestream (or on Windows), run it in Linux as it ships:

```bash
docker build -f scripts/drill.Dockerfile -t 4tl45-drill . && docker run --rm 4tl45-drill
```

Last run (2026-10-23, that container, Litestream 0.5.17): **PASS**, restored in 35 ms; the room, the notes, the crew and
all 12 rolls came back. On Windows itself, Litestream can't fsync a directory and says so after the restored file is already in place; the drill
accepts exactly that case, then relies on the integrity check and the API checks.

## Telemetry

Off unless you set it. Both go out from the **server** only; browsers never talk to a third party, and `/privacy`
states what this instance actually does (OPS-01, OPS-02).

| Variable | Sends |
|---|---|
| `POSTHOG_KEY` (+ `POSTHOG_HOST`) | Anonymous counts: rooms created, deckplan and sound uploads, and the first use of each feature in a room's session (never the safety tools) |
| `SENTRY_DSN` | Server errors and browser crashes (relayed through `/api/client-error`, rate-limited; the page's path without its query, room ids as `:id`; a player's page sends where it crashed, never its message) |

Events carry the Warden's random id, never names, emails, addresses, seats or anything typed at the table. With
neither set, the server makes no outbound requests for them (`apps/server/test/telemetry.test.ts` pins that).

## Updates

Pushing a `v*` tag publishes `ghcr.io/<owner>/<repo>:<version>`, `:<major>.<minor>` and `:latest`
(`.github/workflows/release.yml`), once the tagged commit has passed the whole of CI (the release runs it first; a red
run publishes nothing). To deploy tagged releases, point the compose service at the image instead of
`build: .` (`docker-compose.release.yml` already does), and let its `update` profile follow it: a maintained
Watchtower fork (`nickfedor/watchtower`; the original was archived in December 2025) that checks once a day and
touches only the terminal. It is given the host's Docker socket (`/var/run/docker.sock`), which is control of every
container on that machine: use the profile only where you would trust such a tool, or the cron instead. A cron running
`docker compose pull && docker compose up -d` does the same. The package is
private while the repository is: the day the repository opens, the package's visibility is set to public too (GitHub →
Packages → 4tl45-9000 → Package settings).

A new version upgrades the database on its first boot, one step at a time, each all or none. The upgrade is one-way:
an older image refuses a database a newer one has upgraded (it says so in the log and exits). Litestream's replica
follows the upgrade, so to be able to roll back, copy `4tl45.db` from the stopped volume before you update, and put
that copy back to return to the older image.

## Capacity

One process, one SQLite writer: at most 8 crew and a Warden per room (NFR-12). `pnpm load` seats 10 rooms × 6 clients
and has every player roll once a second for 30 s (`LOAD_ROOMS`, `LOAD_CLIENTS`, `LOAD_SECONDS`, `LOAD_INTERVAL_MS`,
`LOAD_URL` tune it); it fails unless p95 propagation stays under 500 ms with nothing lost (NFR-03). CI runs it on every
push. Its first run (2026-10-23, a desktop): 1 543 rolls, 9 258 deliveries, none missing; p50 2.6 ms, p95 5.2 ms. The intent budget (60 per 10 s per seat, shared by its tabs) keeps any one terminal from flooding a room.
