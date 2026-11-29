# ULTRAX-MAJOR WhatsApp Bot

This repository contains the ULTRAX-MAJOR bot source. Runtime credentials and personal data are deliberately excluded: configure secrets through environment variables and keep WhatsApp session files and `data/` outside Git.

## Setup

1. Install Node.js 20 or newer and the project dependencies (`npm ci --legacy-peer-deps`).
2. Copy `.env.example` to `.env` for local development, then fill only the variables you have provisioned. Never commit `.env`.
3. Review [ULTRAX_SETUP.md](ULTRAX_SETUP.md) for runtime and Termux notes.
4. Start with `npm start`.

## Recent v12.8 fixes

- Faster command dispatch with non-blocking LID-to-number resolution and bounded owner lookups.
- `.ping` measures a WhatsApp IQ round trip rather than local render time.
- Android arm64 Canvas optional dependency is pinned.
- Incoming ciphertext-only messages are logged and skipped safely; the linked-device session is preserved and retry counters are not reset on unrelated messages.

WhatsApp cannot dispatch a command from a message Baileys cannot decrypt. Missing or invalid Signal keys must be repaired by WhatsApp/Baileys; this code does not claim to recover plaintext.
