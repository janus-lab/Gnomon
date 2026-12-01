# Presenting Gnomon on GitHub

What to fill in when the repository is shown on GitHub. Nothing here is set automatically; these
go in the repository's settings by hand.

## About (the box at the top right)

**Description** (GitHub allows 350 characters):

> Private life tracking for Android and the web. Log your day in plain notes (#mood(4) @sam +work)
> and see it as timelines, stats, goals and a daily plan. Offline first, no accounts, reliable
> backups, optional end-to-end encrypted sync through a relay you run. Based on Nomie 6.

Short version (for places with less room, 120 characters):

> Private, offline-first life tracker for Android and the web, based on Nomie 6.

**Website:** leave empty, or your own web version's address if you run one (never commit it to the
code; see `docs/sync/CLOUDFLARE.md`).

**Topics:**

`life-tracker` `mood-tracker` `habit-tracker` `quantified-self` `journal` `self-tracking`
`privacy` `offline-first` `local-first` `end-to-end-encryption` `android` `capacitor` `pwa`
`svelte` `nomie`

Tick *Releases* off unless APKs are published there; tick *Packages* and *Deployments* off.

## Social preview

Settings → General → Social preview → Edit → upload `brand/kit/social/github-social-preview.png`
(1280 × 640). It is what links to the repository show in chats and posts.

## README

`README.md` uses the brand kit: the banner (`brand/kit/social/readme-banner.png`, with rounded
corners baked in, so it suits both GitHub themes) and the phones
(`brand/kit/screens/gnomon-screens-light.png` and `-dark.png`, chosen by GitHub's theme with
`<picture>`). Regenerate them with the commands in `brand/kit/README.md`; the screenshots use
demo data only.

## Wording

- The name is **Gnomon** in sentences; the logo's lower-case "gnomon" is drawn, not typed.
- Say "based on Nomie 6" (or "based on Nomie by Happy Data and DailyNomie") wherever the project
  is described at length. Don't use Nomie's elephant or call Gnomon "Nomie": Nomie and the Blue
  Elephant are Happy Data's trademarks.
- Claims stay true to the code: offline first, no accounts, no analytics; sync is optional,
  AES-256-GCM on the device, through a relay the user runs.
