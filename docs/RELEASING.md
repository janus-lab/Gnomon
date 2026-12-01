# Releasing Gnomon on GitHub

A release is a GitHub Release with a signed APK, built by GitHub Actions from a tag
(`.github/workflows/release.yml`). Nobody's computer builds or signs the published APK, and the
release notes show the APK's SHA-256 and the signing certificate, so anyone can check a download.

## The two Android apps

| | App ID | Signed with | Who |
|---|---|---|---|
| **release** | `io.github.janus_lab.gnomon` | the release key (below), only in GitHub secrets and your own safe places | everyone who installs Gnomon from GitHub |
| **preview** | `com.nomie6.personal.preview` | the pinned preview key (`docs/ANDROID_BUILD.md` §1) | the owner's phone since Preview 1; frozen, never published |

They are two different apps with separate data, and both can be installed on one phone. (Android
IDs can't contain hyphens, so the GitHub name janus-lab becomes `janus_lab`.)

## One-time setup

### 1. Create the release key (on your Mac, never in a chat or another agent)

macOS has `openssl` built in, so no Java is needed:

```bash
mkdir -p ~/.gnomon && chmod 700 ~/.gnomon && cd ~/.gnomon
openssl req -x509 -newkey rsa:4096 -sha256 -days 18250 -nodes \
  -keyout key.pem -out cert.pem -subj "/CN=Gnomon/O=janus-lab"
openssl pkcs12 -export -inkey key.pem -in cert.pem -name gnomon \
  -certpbe PBE-SHA1-3DES -keypbe PBE-SHA1-3DES -macalg sha1 -out gnomon-release.p12
rm key.pem
openssl x509 -in cert.pem -noout -fingerprint -sha256
```

- The second command asks for an **export password** twice: make it long and save it in your
  password manager. It is the key's only password (the key alias is `gnomon`).
- The last command prints `sha256 Fingerprint=AB:CD:…`: the certificate fingerprint, which is
  public. Keep it for step 3.
- Put `gnomon-release.p12` in your password manager too (as an attachment), and keep a second copy
  offline. **If the key is lost, no later release can update an installed Gnomon**: people would
  have to back up, uninstall and import. If it leaks, someone else could sign "updates".

### 2. Add the key to the repository's secrets

GitHub → the repository → **Settings → Secrets and variables → Actions**.

Tab **Secrets** → **New repository secret**, twice:

| Name | Value |
|---|---|
| `GNOMON_RELEASE_KEYSTORE_BASE64` | run `base64 -i ~/.gnomon/gnomon-release.p12 \| pbcopy` and paste |
| `GNOMON_RELEASE_STORE_PASSWORD` | the export password |

Secrets can't be read back, not even by you, and are never given to pull requests from forks.

### 3. Add the fingerprint as a variable

Same page, tab **Variables** → **New repository variable**:

| Name | Value |
|---|---|
| `GNOMON_RELEASE_CERT_SHA256` | the fingerprint from step 1 (colons are fine) |

The workflow stops if the APK isn't signed with exactly this certificate.

### 4. Turn on Actions

A fork starts with Actions off. **Actions** tab → *I understand my workflows, go ahead and
enable them*. Only `Release APK` is Gnomon's. If DailyNomie's Docker image workflows are listed
(they live on `master`), open each one → **⋯ → Disable workflow**.

## Making a release

1. Raise `versionCode` (always) and `versionName` in `android/app/version.properties`.
2. Write the notes in `docs/releases/<versionName>.md` (what changed, in plain words; the workflow
   adds the checksums and the certificate).
3. Commit, then tag and push:

   ```bash
   git tag -a gnomon-1.0.1 -m "Gnomon 1.0.1"
   git push origin gnomon gnomon-1.0.1
   ```

4. **Actions** shows the run (about 10 minutes): unit tests, web bundle, APK, `apk-check.mjs`
   (app ID, label, version, launcher icon, the release certificate), then the Release with
   `Gnomon-<version>.apk` and `Gnomon-<version>.apk.sha256`.

The tag must be `gnomon-` + `versionName`, or the run stops. To try the build without releasing,
use **Actions → Release APK → Run workflow**: the APK is attached to the run as a download.

## What a release never changes

The release app's ID `io.github.janus_lab.gnomon` and its key are frozen from the first release
on, like the preview app's (CLAUDE.md I9). Changing either makes Android refuse the update.
