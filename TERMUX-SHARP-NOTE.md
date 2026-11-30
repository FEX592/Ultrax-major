# ULTRAX v12.8 Termux-safe patch

This patch prevents optional Sharp-based features from crashing bot startup when Sharp cannot load its native binary on Termux/Android. The Telegram sticker tray generator, image-editing commands, and Sharp-assisted media conversion report as unavailable; other bot functions can start normally.

It does not supply or build a Sharp Android native binary. Features that require Sharp remain unavailable until a compatible Sharp build is installed.

## Termux install notes

1. Back up the existing bot folder and saved WhatsApp session before replacing files. Do not delete `sessions/` or `session/`.
2. Extract this archive over a separate copy of your existing v12.8 folder, or replace only the patched files listed below.
3. Do not use the Termux `node` binary from inside proot. Check the boot line beginning with `[SHARP]`; `node=` must point inside the distro (normally `/usr/bin/node`), not `/data/data/com.termux/...`, and `platform=linux` must be shown.
4. For real proot Linux, run `bash scripts/install-termux.sh` from inside the distro. The installer detects non-Termux Linux and runs `npm install --legacy-peer-deps` with native install hooks enabled. This is the supported path for Sharp.
5. For native Termux/Android, `npm install --os=linux sharp` may still fail or be ABI-incompatible on Android/Bionic. The bot intentionally falls back to Jimp/FFmpeg where possible instead of crashing.
6. Start with the existing phone/session configuration. Do not pair again if the saved session remains registered.

The boot diagnostic prints the resolved Sharp module and the complete native load error. If it says `resolved=(not found)`, npm installed dependencies into a different project or Node prefix. If it resolves Sharp but reports a native binding error, the process is using an incompatible binary or the install scripts did not run.

Patched files: `lib/stickerBridge.js`, `commands/imageTools.js`, `commands/mediaTools.js`.
