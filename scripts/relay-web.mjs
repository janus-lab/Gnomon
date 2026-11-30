#!/usr/bin/env node
/**
 * Put the web version of Nomie (docs/specs/SYNC.md §14) where the Cloudflare relay serves it.
 *   npm run relay:web      (builds dist-web, then copies it to relay/cloudflare/web)
 * The home server serves dist-web directly: node relay/node/server.mjs --web ./dist-web
 */
import { cpSync, existsSync, rmSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
const src = 'dist-web'
const dst = join('relay', 'cloudflare', 'web')
if (!existsSync(join(src, 'index.html'))) {
  console.error(`No web build in ${src}: run vite build --outDir ${src} first`)
  process.exit(1)
}
rmSync(dst, { recursive: true, force: true })
cpSync(src, dst, { recursive: true })
console.log(`Copied ${readdirSync(dst).length} entries to ${dst}. Deploy: cd relay/cloudflare && npx wrangler deploy`)
