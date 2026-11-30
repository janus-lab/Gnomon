#!/usr/bin/env node
/** node relay/conformance/run.mjs <relay address> [--no-live] */
import { runConformance } from './suite.mjs'
const base = process.argv[2]
if (!base) {
  console.error('usage: node relay/conformance/run.mjs https://your-relay.example [--no-live]')
  process.exit(2)
}
const { passed, failed } = await runConformance(base, { live: !process.argv.includes('--no-live'), log: console.log })
console.log(`${passed.length}/${passed.length + failed.length} passed`)
process.exit(failed.length ? 1 : 0)
