#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail

fail() {
  printf 'ULTRAX Proot installer: %s\n' "$*" >&2
  exit 1
}

if ! command -v pkg >/dev/null 2>&1 || [[ "${PREFIX:-}" != /data/data/com.termux/* ]]; then
  fail 'Run this installer from the normal Termux app, not inside Ubuntu or another shell.'
fi

printf '%s\n' 'Updating Termux packages and installing PRoot-Distro...'
pkg update -y
pkg upgrade -y
pkg install -y proot-distro curl git

if ! proot-distro list --quiet | grep -Fx 'ubuntu' >/dev/null; then
  printf '%s\n' 'Installing Ubuntu 24.04 in PRoot-Distro...'
  proot-distro install ubuntu:24.04
fi

printf '%s\n' 'Preparing Ubuntu, Node.js LTS, the ULTRAX checkout, and npm packages...'
proot-distro login ubuntu -- bash -s <<'UBUNTU_SETUP'
set -Eeuo pipefail
export DEBIAN_FRONTEND=noninteractive

apt-get update
apt-get upgrade -y
apt-get install -y --no-install-recommends ca-certificates curl ffmpeg git build-essential python3 pkg-config libsqlite3-dev libvips-dev

NVM_DIR=/root/.nvm
if [[ ! -s "$NVM_DIR/nvm.sh" ]]; then
  INSTALLER="$(mktemp)"
  trap 'rm -f -- "$INSTALLER"' EXIT
  curl -fsSL https://raw.githubusercontent.com/nvm-sh/nvm/v0.41.0/install.sh -o "$INSTALLER"
  PROFILE=/dev/null NVM_DIR="$NVM_DIR" bash "$INSTALLER"
  rm -f -- "$INSTALLER"
  trap - EXIT
fi
export NVM_DIR
# shellcheck disable=SC1091
. "$NVM_DIR/nvm.sh"
nvm install --lts
nvm alias default 'lts/*'

BOT_DIR=/root/Ultrax-Major
if [[ ! -d "$BOT_DIR/.git" ]]; then
  if [[ -e "$BOT_DIR" ]]; then
    printf 'Refusing to replace the existing non-Git directory %s\n' "$BOT_DIR" >&2
    exit 1
  fi
  git clone --branch main https://github.com/FEX592/Ultrax-Major.git "$BOT_DIR"
fi

cd "$BOT_DIR"
printf '\nInstalled versions:\n'
node --version
npm --version
git --version
printf '\nInstalling ULTRAX dependencies from %s...\n' "$BOT_DIR"
npm install
UBUNTU_SETUP

LAUNCHER="$PREFIX/bin/ultrax"
if [[ -e "$LAUNCHER" ]] && ! grep -qE '^# ULTRAX_(PROOT|MANAGED)_LAUNCHER$' "$LAUNCHER"; then
  fail "$LAUNCHER already exists and is not a ULTRAX-managed launcher; move it aside before continuing."
fi

TEMP_LAUNCHER="$(mktemp "$PREFIX/bin/.ultrax.XXXXXX")"
trap 'rm -f -- "$TEMP_LAUNCHER"' EXIT
cat >"$TEMP_LAUNCHER" <<'LAUNCHER_BODY'
#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
# ULTRAX_PROOT_LAUNCHER
exec proot-distro login ubuntu -- bash -lc 'set -Eeuo pipefail; export NVM_DIR=/root/.nvm; . "$NVM_DIR/nvm.sh"; cd /root/Ultrax-Major; exec node scripts/ultrax.js "$@"' ultrax "$@"
LAUNCHER_BODY
chmod 755 "$TEMP_LAUNCHER"
mv -f -- "$TEMP_LAUNCHER" "$LAUNCHER"
trap - EXIT

printf '\n%s\n' 'ULTRAX setup is complete.'
printf '%s\n' 'For first launch, run this in Ubuntu from the repository root:'
printf '%s\n' '  cd /root/Ultrax-Major && npm install && node index.js'
printf '%s\n' 'After that, open normal Termux and run: ultrax'
printf '%s\n' 'The first launch asks for the owner WhatsApp number. Keep the Termux session open while the bot runs.'
