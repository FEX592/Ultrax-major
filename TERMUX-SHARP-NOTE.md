# ULTRAX v12.8 Termux-safe patch

This patch prevents optional Sharp-based features from crashing bot startup when Sharp cannot load its native binary on Termux/Android. The Telegram sticker tray generator, image-editing commands, and Sharp-assisted media conversion report as unavailable; other bot functions can start normally.

It does not supply or build a Sharp Android native binary. Features that require Sharp remain unavailable until a compatible Sharp build is installed.

## Termux install notes

1. Back up the existing bot folder and saved WhatsApp session before replacing files. Do not delete `sessions/` or `session/`.
2. Extract this archive over a separate copy of your existing v12.8 folder, or replace only the patched files listed below.
3. In Termux, run `npm install --os=linux sharp` if you want to try Sharp's Linux-targeted build path. This may still fail or be ABI-incompatible on Android/Bionic; the patch intentionally lets the bot start without it.
4. Start with the existing phone/session configuration. Do not pair again if the saved session remains registered.

Patched files: `lib/stickerBridge.js`, `commands/imageTools.js`, `commands/mediaTools.js`.
