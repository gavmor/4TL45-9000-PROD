#!/bin/sh
# Starts the terminal under Docker with this machine's current network address in the invite's QR and link: a
# container can't see its host's address. Arguments go to `docker compose` before `up` (`-f docker-compose.release.yml`).
# Linux: the address of the route out; macOS: Wi-Fi's, else the cable's.
ip=$(ip route get 1.1.1.1 2>/dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p')
[ -n "$ip" ] || ip=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null)
[ -n "$ip" ] || { echo "No network address found: is this machine on a network?" >&2; exit 1; }
export PUBLIC_BASE_URL="http://$ip:8080"
echo "Phones join at $PUBLIC_BASE_URL"
exec docker compose "$@" up -d
