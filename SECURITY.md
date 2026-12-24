# Security

4TL45-9000 keeps secrets from the people at the table on purpose: what the Warden hides, who pulled the X-CARD, the
answer to a puzzle. A bug that leaks any of that is a security bug here, as much as one that lets a stranger in.

## Reporting a vulnerability

Please report it privately, never in a public issue:

1. Open the repository's **Security** tab.
2. Click **Report a vulnerability** and describe what you found.

Only the maintainer sees the report. Include the version (shown in the app's footer), what you did, what
you saw and what you expected; a short script or a list of steps is ideal. This is a personal project, kept up in spare
time: I'll answer as soon as I can, fix what is confirmed in the next release, and credit you in its notes unless you'd
rather not be named.

## What counts

- **Fog of war:** a player's phone receiving anything the Warden hasn't revealed (hidden zones, tokens, map tiles,
  hidden rolls, a death save, a puzzle's answer, another player's private channel or mail).
- **Anonymity:** anything that ties a safety signal or an anonymous suggestion to the player who sent it, by its
  content, its order or its timing.
- **Access:** someone reaching a room, a seat or a Warden account that isn't theirs; a room's files from outside it;
  the admin pages without being the admin.
- **The private content pack:** an instance serving a mounted private pack to anyone but its signed-in Warden and
  their rooms' players.
- **The server itself:** crashing it, filling its disk or memory, or slowing it for every table, from an ordinary
  browser or socket.

Not a vulnerability: an instance its own host has misconfigured against [`docs/SELF-HOSTING.md`](docs/SELF-HOSTING.md)
(for example, a private pack mounted on a server open to the internet), or a Warden seeing what Wardens are meant to see.

## Supported versions

Only the latest release gets fixes. If you host an instance, follow the `latest` image (`ghcr.io/gixar/4tl45-9000`) or
update to each new tag.
