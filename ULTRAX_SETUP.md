# ULTRAX Single Installation

1. Install the declared dependencies with `npm ci --legacy-peer-deps` (or `npm install --legacy-peer-deps` only when no lockfile is available).
2. Set the administrator-issued `ULTRAX` environment key in your hosting panel.
3. Run `npm start` and enter the owner WhatsApp number at the first prompt.

## Bailey / plogme updates

Every `npm start` runs `npm run update:bailey` first. That command downloads only the newest revision from `https://github.com/crysnovax/bailey` (`main`) with `npm pack` and replaces only the `plogme` directory, without re-installing the whole dependency tree or rewriting `package.json` and the lockfiles. The candidate must successfully expose the bot socket before it is accepted; if it is malformed or GitHub/npm is temporarily unavailable, the updater restores the previous working version and starts the bot.

For an emergency or offline start, set `ULTRAX_SKIP_BAILEYS_UPDATE=1` before running `npm start`.

## Menu response control
The `.menu` and `.help` commands use a short WhatsApp composing indicator instead of repeatedly editing a loading message. They send one final menu payload and apply a 15-second per-sender cooldown to reduce repeated menu bursts. This is a conservative output limit, not a guarantee against account restrictions.

## FFmpeg installation

`ffmpeg-static` is configured as an optional dependency because it downloads a large platform-specific binary from GitHub during installation. A temporary download failure therefore no longer aborts `npm install`. The bot first uses a system `ffmpeg` executable (`/usr/bin/ffmpeg`, `/usr/local/bin/ffmpeg`, or `PATH`) and only uses `ffmpeg-static` as a fallback. Install FFmpeg in the hosting image or panel if video, audio, GIF, or animated-sticker conversion is required.

## SQLite native binding

The project uses `better-sqlite3` 13.0.3, which supports Node 24. If the hosting panel disables dependency install scripts, run `npm rebuild better-sqlite3 --build-from-source` once after `npm ci --legacy-peer-deps`. The bot keeps its existing database file and falls back to memory only if the native binding cannot be loaded.

## YouTube PO-token provider

The optional `bgutil-pot` provider is protected by a circuit breaker. After repeated internal provider errors, it is paused for 10 minutes and the existing YouTube fallback methods continue to run. This prevents repeated provider warnings from flooding the console while the provider is unhealthy.

Because this intentionally follows the upstream `main` branch, a breaking upstream change can affect the bot at startup. If you need reproducible deployments, remove the skip-free updater and pin a tested Git commit instead.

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
