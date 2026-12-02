# ULTRAX-MAJOR WhatsApp Bot

This repository contains the ULTRAX-MAJOR bot source. Runtime credentials and personal data are deliberately excluded: configure secrets through environment variables and keep WhatsApp session files and `data/` outside Git.

## Setup

For a standard server install, use Node.js 20 or newer and install the project dependencies from the repository root. Use `npm ci --legacy-peer-deps` when installing from the lockfile. Copy `.env.example` to `.env` only for local development, and never commit `.env`. See [ULTRAX_SETUP.md](ULTRAX_SETUP.md) for runtime details.

Each `npm start` runs the project update scripts before launching. Set `ULTRAX_SKIP_BAILEYS_UPDATE=1` for an offline or emergency start with the currently installed package.

### Termux with Ubuntu PRoot (recommended)

This setup runs Node.js inside Ubuntu rather than directly in Android's Termux environment. It installs Ubuntu 24.04 with PRoot-Distro, installs the current Node.js LTS release with npm and Git inside Ubuntu, downloads the bot to `/root/Ultrax-Major`, installs its dependencies, and adds an `ultrax` command to normal Termux.

Install Termux from [F-Droid](https://f-droid.org/en/packages/com.termux/) or the [official Termux GitHub releases](https://github.com/termux/termux-app/releases). Then, in normal Termux, run this setup command:

```sh
pkg update -y && pkg install -y curl && \
  curl -fsSL https://raw.githubusercontent.com/FEX592/Ultrax-Major/main/scripts/install-proot-termux.sh \
    -o "$HOME/install-ultrax-proot.sh" && bash "$HOME/install-ultrax-proot.sh"
```

The [installer script](scripts/install-proot-termux.sh) also upgrades Termux packages and installs PRoot-Distro. It prints the Node.js, npm, and Git versions after installing them. The equivalent Termux package commands are `pkg update -y && pkg upgrade -y` and `pkg install -y proot-distro curl git`. The official [PRoot-Distro quick start](https://github.com/termux/proot-distro#quick-start) documents the Ubuntu install and login commands.

For the first launch, enter Ubuntu from normal Termux:

```sh
proot-distro login ubuntu
```

At the Ubuntu prompt, run the install-and-start command **from the bot repository root** (the folder containing `package.json` and `index.js`):

```sh
cd /root/Ultrax-Major
npm install && node index.js
```

The first launch asks for the owner WhatsApp number. The bot prints the environment-settings page address and its one-time access token in the Termux output; keep the token private. If your ULTRAX account requires an issued `ULTRAX` key, add it through that settings page. The repo contains both `index.js` and `package.json` at its root; there is no `update/` directory to enter for installation.

After that, exit the Ubuntu session if desired. In a later normal Termux session, start the bot with:

```sh
ultrax
```

The Termux launcher enters Ubuntu and runs the bot's restart-aware launcher. Keep the Termux session open while the bot runs in the foreground.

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
