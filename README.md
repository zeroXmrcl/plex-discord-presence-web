# Plex Discord Presence: install website

This is a one-page static site with the one-line installers for
[plex-discord-presence](https://github.com/zeroxmrcl/plex-discord-presence).

```
macOS / Linux:  curl -fsSL https://install.example.com/install.sh | sh
Windows:        irm https://install.example.com/install.ps1 | iex
```

## Set your host

`https://install.example.com` is a placeholder. You only need to change it in
one place:

- edit `INSTALL_BASE_URL` in [site.config.js](site.config.js), or
- set it for one build: `INSTALL_BASE_URL=https://get.example.org npm run build`

The build puts it into the commands on the page and into the usage comments
in `dist/install.sh` and `dist/install.ps1`.

## Build

```sh
npm ci
npm run build      # writes dist/
```

`dist/` is the whole site. Upload it to any static host:

```
dist/
  index.html
  favicon.svg
  install.sh        <- curl ... | sh
  install.ps1       <- irm ... | iex
  SHA256SUMS        <- hashes of the two installers, for people who verify first
  assets/           <- CSS, page JS, and the lazy-loaded shader bundle
```

Serve `install.sh`, `install.ps1` and `SHA256SUMS` as `text/plain` over HTTPS.

## Test locally

```sh
npm run build
npm run preview    # http://localhost:4173, serves dist/ as it would be deployed
```

`npm run dev` also works and serves the installers, but without the CSP.

To check an installer without signing in to Plex or changing your autostart,
set `PDP_DOWNLOAD_ONLY=1`. The installer then downloads and verifies Node.js
(if needed) and the app, and stops before `setup`. Use a throwaway home
directory:

```sh
curl -fsSL http://localhost:4173/install.sh | PDP_DOWNLOAD_ONLY=1 PLEX_DISCORD_PRESENCE_HOME=/tmp/pdp-test sh
```

```powershell
$env:PDP_DOWNLOAD_ONLY = "1"; $env:PLEX_DISCORD_PRESENCE_HOME = "$env:TEMP\pdp-test"
irm http://localhost:4173/install.ps1 | iex
```

The installers refuse non-HTTPS downloads. The Node.js and app URLs inside
them are always HTTPS; only fetching the installer itself from `localhost`
uses plain HTTP.

For a full run (Plex sign-in in the browser, autostart, status), leave out
`PDP_DOWNLOAD_ONLY`. To remove it again:

```sh
curl -fsSL http://localhost:4173/install.sh | sh -s -- uninstall
```

```powershell
& ([scriptblock]::Create((irm http://localhost:4173/install.ps1))) uninstall
```

## What the installers do

Both are built from the app's `scripts/install.sh` and `scripts/install.ps1`
and follow the same steps:

1. **Node.js 18+.** If `node` on your PATH is version 18 or newer, they use
   it. Otherwise they download Node.js **v24.22.1** from nodejs.org into
   `~/.plex-discord-presence/node` and check its SHA-256 against a value
   written into the script (taken from the release's `SHASUMS256.txt`).
   Nothing is installed system-wide.
2. **The app.** They download `presence.js` at commit `84a6880` (tag v2.1.0)
   from raw.githubusercontent.com and check a pinned SHA-256.
3. **Setup, install, status.** They run `presence.js setup`, `install` and
   `status`. `install` copies the script to `~/.plex-discord-presence/app/`,
   and the autostart uses the Node.js path found on PATH (the private copy is
   put first, so the path stays stable).

They also:

- refuse to run as root (sh) or in an elevated PowerShell (no sudo or admin
  needed, since the autostart is per user)
- use HTTPS only (`curl --proto '=https' --tlsv1.2`, `wget --https-only`, a
  check in `Get-Download`)
- send no telemetry and contact only nodejs.org and GitHub
- run nothing if the download breaks off (all code is in a function called on
  the last line)
- read setup prompts from `/dev/tty`, so `curl | sh` stays interactive
- never call `exit` in PowerShell, so an `iex` run does not close your window

### Updating the pins

When the app has a new release, update `APP_VERSION`, `APP_COMMIT` and
`APP_SHA256` in **both** installers:

```sh
git -C ../plex-discord-presence show vX.Y.Z:presence.js | sha256sum
```

For Node.js, update `NODE_VERSION` and the per-platform hashes from
`https://nodejs.org/dist/vX.Y.Z/SHASUMS256.txt` (the `.tar.gz` files for
darwin/linux x64/arm64, the `.zip` files for win x64/arm64).

## The page

- Vite, plain JS, no framework. The background is `MeshGradient` from
  [`shaders`](https://github.com/shader-effects-inc/shaders) 4.0.3 (pinned).
  It is bundled at build time and loaded only if `navigator.gpu` exists. It
  renders at half size, is blurred with CSS, and fades in over a static CSS
  gradient that is used when WebGPU is not available or fails.
- The shader library's telemetry is turned off (`disableTelemetry: true`).
  The built page also has a CSP with `connect-src 'self'`, so the page cannot
  reach any other host.
- No card: title, OS tabs, and a command shell exactly as wide as the
  command. The command always stays on one line. On narrow screens the font
  shrinks to fit (down to 8 px); below about 340 px wide the shell scrolls
  sideways. Switching tabs animates the shell to the new command's width.

## Shader gallery (local only)

```sh
npm run gallery    # http://127.0.0.1:4174
```

`gallery/` shows all 200 components of the installed `shaders` version, each
with a live example and a "Code" button for the preset. It is git-ignored,
not part of `dist/`, and has telemetry off and a CSP that allows only
127.0.0.1, so nothing leaves your machine.
- The OS tab is chosen from the user agent. `#windows` or `#unix` in the URL
  overrides it.
- Tabs follow the WAI-ARIA tabs pattern (arrow keys, Home, End). All buttons
  and links are at least 44 px tall. Copying is announced to screen readers.
- With `prefers-reduced-motion`, transitions are off and the shader shows a
  still frame.
- System fonts only, no web fonts, no trackers.
