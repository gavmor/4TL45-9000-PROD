# Starts the terminal under Docker with this PC's current network address in the invite's QR and link: a container
# can't see its host's address. Arguments go to `docker compose` before `up` (`-f docker-compose.release.yml`).
# The adapter with a default gateway is the home network's; VirtualBox's and WSL's have none.
$ip = (Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq "Up" } | Select-Object -First 1).IPv4Address.IPAddress
if (-not $ip) { Write-Error "No network address found: is this PC on a network?"; exit 1 }
$env:PUBLIC_BASE_URL = "http://${ip}:8080"
Write-Host "Phones join at $env:PUBLIC_BASE_URL"
docker compose @args up -d
exit $LASTEXITCODE
