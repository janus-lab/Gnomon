# Sync relay on Cloudflare (free plan)

The relay is a small mailbox for encrypted changes (`docs/specs/SYNC.md` §10). It can't read
anything you log: every batch is encrypted on your device before it leaves. It sees batch sizes
and times only.

The Worker also serves the **web version of Nomie** (for a desktop browser), so one address does both.

## What it costs and what it uses

- Free plan. Personal use is a few hundred requests a day; the free plan allows 100,000 a day,
  1 GB per sync group and 5 GB per account (checked 2026-11-30).
- One Worker named `nomie-sync`, with one Durable Object (SQLite storage) per sync group, and
  static assets (the web version).
- Your address becomes `https://nomie-sync.<your-subdomain>.workers.dev`.

## Once: account and deploy (about 15 minutes)

1. **Create a free account** at <https://dash.cloudflare.com/sign-up>.
2. Open **Workers & Pages** once. Cloudflare asks you to choose your `workers.dev` subdomain.
3. **Deploy**. On any computer with Node.js 20+ and this repository:

   ```sh
   npm ci                      # once, for the web version build
   npm run relay:web           # builds the web version into relay/cloudflare/web
   cd relay/cloudflare
   npm install                 # installs wrangler (Cloudflare's tool) here only
   npx wrangler login          # opens the browser: allow access
   npx wrangler deploy         # prints your https://nomie-sync.….workers.dev address
   ```

   No computer at hand? An API token works instead of `wrangler login`: in the dashboard, **My
   Profile → API Tokens → Create Token → "Edit Cloudflare Workers"** template, limited to your
   account. Then `CLOUDFLARE_API_TOKEN=… npx wrangler deploy`. Treat the token like a password,
   and delete it when you no longer need it. It is never stored in Nomie or in the repository.
4. **Check it**: `npm run relay:check -- https://nomie-sync.<you>.workers.dev` must print
   `11/11 passed`.

## In Nomie

- **Phone**: Settings → Data → **Sync** → Set up on this device → paste the address → Set up sync.
- **Tablet**: on the phone, Sync → **Add a device** shows a QR code. Scan it with the tablet's
  camera app and choose **Open in the Nomie app**. Or type the address and the code.
- **Desktop**: open `https://nomie-sync.<you>.workers.dev/` in Chrome or Edge → Settings → Sync →
  **Join with a code** (the address is filled in) → type the code. Install it as an app from the
  browser menu if you like.

## Updating

Pull the new code, then `npm run relay:web && cd relay/cloudflare && npx wrangler deploy`. Your data
stays: it lives in the Durable Objects, not in the code.

## Moving away

Every device holds all your data. To move to a home server (or another account): set it up
(`HOME_SERVER.md`), then on one device Sync → **Start over with a new key** → enter the new address.
The other devices join again with the new code. Then delete the Worker in the dashboard.
