<p align="center">
  <img src="brand/kit/social/readme-banner.png" alt="Gnomon: private life tracking for Android and the web. Based on Nomie 6. Offline first. Your data stays on your devices." width="100%">
</p>

<p align="center">
  <b>Android</b> · <b>Web &amp; PWA</b> · <b>Offline first</b> · <b>No accounts</b> · <b>Optional end-to-end encrypted sync</b> · <b>MIT</b>
</p>

**Gnomon** is a life tracker that lives on your phone. You write what happened in plain notes,
`#mood(4) long walk with @maria +outside`, and Gnomon turns them into trackers, timelines,
charts, goals and a plan for your day. It is a careful continuation of
[Nomie 6](docs/NOMIE_README.md): the same way of tracking, rebuilt as a real Android app with
data safety, backups and private sync at its centre.

A gnomon is the pointer on a sundial. It reads the day from the shadow it casts. Every entry
you log is a mark like that: a small trace of the day, kept where you can read it later.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="brand/kit/screens/gnomon-screens-dark.png">
  <img src="brand/kit/screens/gnomon-screens-light.png" alt="Gnomon on a phone: the Track board, the Timeline, a planned day and a tracker's stats" width="100%">
</picture>

<sub>Track, Timeline, Plan and Stats. Screenshots use made-up demo data.</sub>

## How it works

Everything you log is a note. Tags in the note become data:

| You write | Gnomon records |
|---|---|
| `#water(2)` | 2 cups on the Water tracker |
| `#mood(4) slow morning` | Mood 4, with the words kept as they are |
| `@sam` | Time with a person |
| `+work` | A context, to group and compare days |

Tap a tracker button and the note is written for you. Type one yourself and it works the same.
Because the source of truth is readable text, your history stays understandable, searchable
and portable, with or without the app.

## What you can do

- **Track anything.** Taps, habits, numbers, ranges, timers, pick lists, notes and exercises, each
  with its own emoji, colour, unit and maths (total or average). Save-on-tap trackers log with one touch.
  *Also Include* adds one tracker's values to another, with formulas and quick amounts: log a
  breakfast, and its protein and calories are counted too.
- **See it.** A timeline of every day, history by date, stats per tracker (by day, by weekday, by
  hour, on a map), dashboards, goals, streaks and awards.
- **Plan your day.** A day planner built from your own trackers: recurring activities, one-time
  tasks, a "Now" line, done and skipped. Swipe left and right between days.
- **Work out.** Exercise trackers with sets of reps, weight, distance or time; routines; timed
  sessions, each exercise starting from what you did last time.
- **Start fast.** Built-in templates (Body, Mind, Life) set up trackers, tabs, dashboards and
  goals in one go. Build your own and share them as a file.
- **Make it yours.** Tabs of trackers you swipe through, Light and Dark, and your wallpaper's
  colours on Android 12+.

## Your data stays yours

- **On your device.** Gnomon works fully offline. There are no accounts, no ads and no analytics.
  It goes online only for extras you turn on: map tiles, an AI assistant with your own key,
  plugins, sync.
- **Saved means saved.** An entry shows as *Saved* only after it is written. A tap is never
  dropped or counted twice, and if a write fails your text comes back.
- **Backups you can trust.** A whole-app backup is one file. On Android it is saved to a folder
  you choose and checked after writing. Gnomon also keeps snapshots on the device, and on Android
  takes one before every restore.
- **Private sync, if you want it.** Keep a phone and a tablet in step through a small relay you
  run yourself, on a free Cloudflare account or a home server. Everything is encrypted on the
  device (AES-256-GCM, WebCrypto) before it leaves, so the relay holds only sealed batches it
  cannot read. Pair a device by scanning a QR code. When two devices change the same thing, the
  newer change wins and the other version is kept under *Kept copies*. Sync is off until you turn
  it on.

## Built carefully

Gnomon puts the order of things first: **data integrity, then stability, speed, backup and
recovery, and code that is easy to change safely.**

- About a thousand unit tests, plus scripted checks that drive the built app in a browser: saving,
  restoring, sync between two devices through a real relay, the planner, workouts, templates,
  layout in Light and Dark, the brand.
- New tests are shown to fail on the previous release before a fix counts.
- Speed is measured against the previous release, in alternating order, for every change that
  could affect it. Nothing is allowed to get slower.
- Nothing runs while the app is hidden: no timers, no polling, no battery drain.
- The storage format of Nomie 6 is kept, so an original Nomie backup imports as it is.

## Get it

**Android 10 or later.** Build the APK and install it on your phone.
See [docs/ANDROID_BUILD.md](docs/ANDROID_BUILD.md): one-time toolchain, your own signing key,
then

```bash
npm install
npm run build:native && npx cap sync android
cd android && ./gradlew assembleRelease
```

Later builds install over the earlier one and keep everything.

**Web.** Gnomon is also a static web app (a PWA) that runs on any web server:

```bash
npm install
npm run vbuild        # the app in dist/
```

To run sync, put the relay and the web version on Cloudflare's free plan
([docs/sync/CLOUDFLARE.md](docs/sync/CLOUDFLARE.md)) or on a home server
([docs/sync/HOME_SERVER.md](docs/sync/HOME_SERVER.md)).

**Develop.** `npm run dev` (port 5001), `npm test`. Node 22 or later.

## Documentation

| | |
|---|---|
| [CLAUDE.md](CLAUDE.md) | The rules for changing the code safely (start here) |
| [docs/PROJECT_GUIDE.md](docs/PROJECT_GUIDE.md) | What this is, the stack, the source map |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Which file does what |
| [docs/STORAGE_ARCHITECTURE.md](docs/STORAGE_ARCHITECTURE.md) | How data is stored, saved and recovered |
| [docs/FEATURE_DEVELOPMENT.md](docs/FEATURE_DEVELOPMENT.md) | How to add a feature |
| [docs/TESTING.md](docs/TESTING.md) | Every test and check, and the phone checklists |
| [docs/ANDROID_BUILD.md](docs/ANDROID_BUILD.md) | Building, signing and installing the Android app |
| [docs/specs/SYNC.md](docs/specs/SYNC.md) | How sync works, and its security |
| [docs/BRANDING.md](docs/BRANDING.md) · [brand/kit](brand/kit/README.md) | The name, the logo and the brand kit |

## Credits and licence

Gnomon is based on **Nomie** by Happy Data (Brandon Corbin), released as open source after
nomie.app closed, and on its maintained fork by **DailyNomie**
([dailynomie/nomie6-oss](https://github.com/dailynomie/nomie6-oss)). The original README, with the
story and the open-source projects Nomie is built on, is in
[docs/NOMIE_README.md](docs/NOMIE_README.md).

MIT licence: see [LICENSE](LICENSE) (Copyright 2019 Happy Data, LLC).

*Nomie and the Blue Elephant are registered trademarks of Happy Data, LLC. Gnomon is an
independent fork, with its own name and logo, and is not affiliated with or endorsed by Happy
Data.*
