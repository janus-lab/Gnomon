# Presenting Gnomon on GitHub

The repository is **janus-lab/Gnomon**, a fork of
[dailynomie/nomie6-oss](https://github.com/dailynomie/nomie6-oss). Its default branch is
**`gnomon`** (this project); `master` stays DailyNomie's, untouched, so their later changes can be
compared and taken in by hand. Commits are authored as
`janus-lab <363692461+janus-lab@users.noreply.github.com>` (set in the repository's local git
config), which keeps a personal address out of the history.

Nothing below is set by the code; these go in the repository's settings by hand.

## About (the box at the top right, ⚙)

**Description** (GitHub allows 350 characters):

> Private life tracking for Android and the web. Log your day in plain notes (#mood(4) @sam +work)
> and see it as timelines, stats, goals and a daily plan. Offline first, no accounts, reliable
> backups, optional end-to-end encrypted sync through a relay you run. Based on Nomie 6.

Short version (120 characters), for places with less room:

> Private, offline-first life tracker for Android and the web, based on Nomie 6.

**Website:** leave empty, or your own web version's address if you want to show it. Never put it
in the code (`docs/sync/CLOUDFLARE.md`).

**Topics:**

`life-tracker` `mood-tracker` `habit-tracker` `quantified-self` `journal` `self-tracking`
`privacy` `offline-first` `local-first` `end-to-end-encryption` `android` `capacitor` `pwa`
`svelte` `nomie`

Tick **Releases** on (APKs are published there; `docs/RELEASING.md`); tick *Packages* and
*Deployments* off.

## Social preview

Settings → General → Social preview → Edit → upload `brand/kit/social/github-social-preview.png`
(1280 × 640). It is what links to the repository show in chats and posts.

## README

`README.md` uses the brand kit: the banner (`brand/kit/social/readme-banner.png`, rounded corners
baked in, so it suits both GitHub themes) and the phones
(`brand/kit/screens/gnomon-screens-light.png` and `-dark.png`, chosen by GitHub's theme with
`<picture>`). Regenerate them with the commands in `brand/kit/README.md`; the screenshots use
demo data only.

## Actions

Only `.github/workflows/release.yml` (Release APK) is Gnomon's; DailyNomie's Docker image
workflows were removed from `gnomon` but still exist on `master`. If they appear in the Actions
tab, disable them there (⋯ → Disable workflow). Setup and secrets: `docs/RELEASING.md`.

## Wording

- The name is **Gnomon** in sentences; the logo's lower-case "gnomon" is drawn, not typed.
- Say "based on Nomie 6" (or "based on Nomie by Happy Data and DailyNomie") wherever the project
  is described at length, and name what changed (README, *What changed from Nomie 6*). Don't use
  Nomie's elephant or call Gnomon "Nomie": Nomie and the Blue Elephant are Happy Data's
  trademarks.
- Claims stay true to the code: offline first, no accounts, no analytics; sync is optional,
  AES-256-GCM on the device, through a relay the user runs.
