# ULTRAX Single Installation

1. Install the declared dependencies with `npm ci --legacy-peer-deps` (or `npm install --legacy-peer-deps` only when no lockfile is available).
2. Set the administrator-issued `ULTRAX` environment key in your hosting panel.
3. Run `npm start` and enter the owner WhatsApp number at the first prompt.

## Termux with Ubuntu PRoot

Run these commands in normal Termux. The installer updates Termux, installs PRoot-Distro, installs Ubuntu 24.04, and sets up Git plus the current Node.js LTS version and npm inside Ubuntu. It installs the native build prerequisites, downloads the repository into `/root/Ultrax-Major`, installs the dependencies, and creates a Termux-side `ultrax` launcher.

```sh
pkg update -y && pkg install -y curl && \
  curl -fsSL https://raw.githubusercontent.com/FEX592/Ultrax-Major/main/scripts/install-proot-termux.sh \
    -o "$HOME/install-ultrax-proot.sh" && bash "$HOME/install-ultrax-proot.sh"
```

The installer prints the installed Node.js, npm, and Git versions. To perform the Termux package steps manually, use `pkg update -y && pkg upgrade -y` and `pkg install -y proot-distro curl git`. The official [PRoot-Distro guide](https://github.com/termux/proot-distro#quick-start) documents `proot-distro install ubuntu:24.04` and `proot-distro login ubuntu`. The setup script uses [nvm](https://github.com/nvm-sh/nvm) to install the current LTS release with npm; see the [Node.js release schedule](https://nodejs.org/en/about/previous-releases).

For the first launch, use Ubuntu's shell and run the command from the repository root—the directory containing `package.json` and `index.js`:

```sh
proot-distro login ubuntu
```

At the Ubuntu prompt, run:

```sh
cd /root/Ultrax-Major
npm install && node index.js
```

The first launch asks for the owner WhatsApp number. The settings-page address and its one-time access token are printed in the terminal. Keep the token private; use that page to save any issued `ULTRAX` key or other environment values. The repo contains both `index.js` and `package.json` at its root; there is no `update/` directory to enter for installation.

For later launches, open normal Termux and run:

```sh
ultrax
```

This command enters Ubuntu and starts `scripts/ultrax.js`, which runs the bot through `npm start` and handles the controlled update restart. The bot runs in the foreground, so keep the Termux session open while it is running. The saved WhatsApp session remains in the bot folder; do not delete `sessions/` when reinstalling. The older `scripts/install-termux.sh` is a separate direct-Termux installer and is not used for this Ubuntu PRoot setup.

## Bailey / plogme updates

Every `npm start` runs `npm run update:bailey` first. The updater runs `npm i plogme --no-save`, so npm checks the registry and installs the latest published `plogme` package at every startup without rewriting the manifest to a resolved version or using a GitHub checkout. If npm is temporarily unavailable, the updater logs a warning and starts with the package already installed.

For an emergency or offline start, set `ULTRAX_SKIP_BAILEYS_UPDATE=1` before running `npm start`.

## Menu response control
The `.menu` and `.help` commands use a short WhatsApp composing indicator instead of repeatedly editing a loading message. They send one final menu payload and apply a 15-second per-sender cooldown to reduce repeated menu bursts. This is a conservative output limit, not a guarantee against account restrictions.

## FFmpeg installation

`ffmpeg-static` is configured as an optional dependency because it downloads a large platform-specific binary from GitHub during installation. A temporary download failure therefore no longer aborts `npm install`. The bot first uses a system `ffmpeg` executable (`/usr/bin/ffmpeg`, `/usr/local/bin/ffmpeg`, or `PATH`) and only uses `ffmpeg-static` as a fallback. Install FFmpeg in the hosting image or panel if video, audio, GIF, or animated-sticker conversion is required.

## SQLite native binding

The project uses `better-sqlite3` 13.0.3. The Ubuntu PRoot installer includes the compiler and SQLite development packages needed for native dependencies. If SQLite still cannot be loaded, chatbot history falls back to in-memory mode and will not persist across restarts. The separate direct-Termux installer skips native compilation; on other hosting environments where install scripts are disabled, try `npm rebuild better-sqlite3 --build-from-source` from the bot folder after installing the dependencies.

## YouTube PO-token provider

The optional `bgutil-pot` provider is protected by a circuit breaker. After repeated internal provider errors, it is paused for 10 minutes and the existing YouTube fallback methods continue to run. This prevents repeated provider warnings from flooding the console while the provider is unhealthy.

Because this intentionally follows the latest npm publication, a breaking package change can affect the bot at startup. If you need reproducible deployments, set `ULTRAX_SKIP_BAILEYS_UPDATE=1` and install a tested package version separately.

## Configuration contract

The bot source uses this fixed contract. Do not add a platform URL or mode variable in the panel:

```js
const BASE_URL = 'https://ultraxapi-sr3wqc7m.manus.space';
const integrationKey = process.env.ULTRAX;
```

Only `ULTRAX` is set in the hosting-panel environment. The platform classifies the issued key as Single; this package sets its Single runtime internally and cannot start hosted pairing.

This package has no hosted pairing, multi-session supervisor, Telegram pairing bridge, session files, logs, or executable download binaries. The platform determines that the supplied ULTRAX key is a Single installation. Manual `.update` checks remain available only to the recognized owner.

Do not add `ULTRAX_RUNTIME_MODE`; this package sets Single mode internally.

## Release publishing API

The optional publisher uses `https://ultraxapi-sr3wqc7m.manus.space/api/release-api/v1`. Set `ULTRAX_RELEASE_API_KEY` only in the hosting panel's secure secret store; never put the key in this project, a prompt, logs, or a ZIP. `ULTRAX_RELEASE_API_URL` may override the built-in endpoint when required.

After building the approved root-layout release ZIP, publish it with:

```sh
ULTRAX_RELEASE_API_KEY='set-in-your-secret-store' npm run publish:release -- --zip /path/to/ULTRAX-MAJOR-v12.2.1.zip
```

The command verifies `/me`, then publishes one `ULTRAX-MAJOR` release to the `general`/`single` track with `publish: true`, `updateAvailable: true`, and `downloadAvailable: false` unless `--download-available` is supplied. It never prints the authorization header or the key.
