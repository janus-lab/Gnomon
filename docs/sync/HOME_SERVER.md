# Sync relay on a home server

The same relay as on Cloudflare (`relay/core/relay.mjs`, one conformance suite), as one Node.js
file with no dependencies and no database. A Raspberry Pi, a NAS or any always-on computer works.

## Run it

```sh
# Node.js 18 or newer
node relay/node/server.mjs --data ./relay-data --web ./dist-web     # port 8787
# or with Docker
docker build -t nomie-relay -f relay/node/Dockerfile .
docker run -d --restart unless-stopped -p 8787:8787 -v nomie-relay-data:/data \
  -v "$PWD/dist-web:/web:ro" nomie-relay          # the second -v only for the web version
```

- `--data`: where batches are kept (append-only files with checksums, flushed to disk before each
  reply). Back this folder up if you like; your devices hold all the data anyway.
- `--web`: optional, the web version of Nomie (`npm run build:web` makes `dist-web`).

## HTTPS is required

Nomie on Android runs as `https://localhost` and cannot talk to plain `http://` addresses. Put
HTTPS in front of the relay, one of:

1. **Tailscale** (recommended; free for personal use). Install Tailscale on the server and on each
   device, then on the server: `tailscale serve --bg 8787`. The address is
   `https://<server>.<tailnet>.ts.net`, reachable only by your own devices.
2. **Caddy** with your own domain: `caddy reverse-proxy --from relay.example.com --to :8787`
   (automatic certificates; open ports 80 and 443 on your router).
3. **Cloudflare Tunnel**: `cloudflared tunnel --url http://localhost:8787`. Your data stays on your
   server; Cloudflare only forwards it.

Check it: `npm run relay:check -- https://<your address>` must print `11/11 passed`.

## In Nomie

As in `CLOUDFLARE.md` → "In Nomie", with your own address.
