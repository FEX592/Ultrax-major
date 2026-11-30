# ULTRAX-MAJOR WhatsApp Bot

This repository contains the ULTRAX-MAJOR bot source. Runtime credentials and personal data are deliberately excluded: configure secrets through environment variables and keep WhatsApp session files and `data/` outside Git.

## Setup

1. Install Node.js 20 or newer and the project dependencies (`npm ci --legacy-peer-deps`).
2. Copy `.env.example` to `.env` for local development, then fill only the variables you have provisioned. Never commit `.env`.
3. Review [ULTRAX_SETUP.md](ULTRAX_SETUP.md) for runtime and Termux notes.
4. Start with `npm start`.

This branch vendors the audited Baileys-compatible `plogme` package under `vendor/plogme` and loads it directly. Startup only verifies that local copy; it does not run a network update or overwrite it.

### Fresh Termux installation

In Termux, install the system packages, clone the repository, and run its installer:

```sh
pkg update -y && pkg upgrade -y && pkg install -y git nodejs-lts npm python make clang pkg-config ffmpeg
git clone --branch main https://github.com/FEX592/Ultrax-Major.git "$HOME/Ultrax-Major"
cd "$HOME/Ultrax-Major" && bash scripts/install-termux.sh
```

After setup, open a new Termux session and run `ultrax` to start the bot. The installed launcher forwards every invocation to `scripts/ultrax.js`, so reset commands and normal startup use the same entry point. See [ULTRAX_SETUP.md](ULTRAX_SETUP.md#termux-installation) for details and Android limitations.

### Terminal reset commands

Use the installed `ultrax` command to recover a broken pairing or clear generated runtime state:

```sh
ultrax reset session       # delete sessions/ and data/ for a fresh pair
ultrax reset               # delete everything except .env
ultrax reset session --yes # non-interactive fresh-pair reset
```

`ultrax reset session` removes all paired credentials and data metadata. `ultrax reset` is a true fresh-install reset: it removes the project files, dependencies, source, caches, and generated state, preserving only `.env`; reinstall or clone the bot again afterward. Without `--yes`, type `RESET` when prompted. The reset command stops the recorded runtime before deleting state, so it does not recreate or rewrite the session while it is running.

## Recent v12.8 fixes

- Faster command dispatch with non-blocking LID-to-number resolution and bounded owner lookups.
- `.ping` measures a WhatsApp IQ round trip rather than local render time.
- Android arm64 Canvas optional dependency is pinned.
- Incoming ciphertext-only messages are logged and skipped safely; the linked-device session is preserved and retry counters are not reset on unrelated messages.

WhatsApp cannot dispatch a command from a message Baileys cannot decrypt. Missing or invalid Signal keys must be repaired by WhatsApp/Baileys; this code does not claim to recover plaintext.

## Vendored plogme audit and fixes

The files under `vendor/plogme/` belong to the `plogme` Baileys fork and are included here as a vendored, locally loaded copy. They are not original ULTRAX-MAJOR bot code. The same vendored plogme files are also published on the separate `plogme` branch for isolated Baileys review.

The audit compared `plogme@2.2.16` with `wolfsocket@1.1.0`. The vendored copy includes the wolfsocket-style view-once sender retry for retryable `view_once` unavailable messages. It also includes the Android pairing fixes: the login payload preserves `pushName`, unsupported Android history capability flags were removed, and successful pairing now persists `creds.registered: true`. These changes target the Android session that paired successfully, remained stuck loading, and then disconnected with `401 conflict`.

The package remains under the upstream `plogme` license and attribution. Changes to vendored files should be reviewed as Baileys/plogme changes, while changes outside `vendor/plogme/` are ULTRAX-MAJOR integration changes.
