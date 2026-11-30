#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail

fail() {
  printf 'ULTRAX Termux installer: %s\n' "$*" >&2
  exit 1
}

IN_TERMUX=0
if command -v pkg >/dev/null 2>&1 && [[ "${PREFIX:-}" == /data/data/com.termux/* ]]; then
  IN_TERMUX=1
fi
if [[ "$IN_TERMUX" -eq 0 ]] && ! command -v node >/dev/null 2>&1; then
  fail "Run this installer in Termux, or inside a proot Linux distro with its own node and npm."
fi

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ ! -f "$ROOT_DIR/package.json" || ! -f "$ROOT_DIR/index.js" ]]; then
  fail "Run this script from a ULTRAX-MAJOR repository checkout."
fi

printf '%s\n' 'Installing Termux prerequisites...'
if [[ "$IN_TERMUX" -eq 1 ]]; then
  pkg install -y git nodejs-lts npm python make clang pkg-config ffmpeg
else
  printf '%s\n' 'Detected non-Termux Linux/proot runtime; using the distro node/npm without Termux packages.'
fi

command -v node >/dev/null 2>&1 || fail "Node.js was not installed."
command -v npm >/dev/null 2>&1 || fail "npm was not installed."
node -e 'if (Number(process.versions.node.split(".")[0]) < 20) { console.error(`Node.js 20+ required; found ${process.version}`); process.exit(1); }' \
  || fail "Install a Termux Node.js version 20 or newer, then rerun this installer."

cd -- "$ROOT_DIR"
if [[ "$IN_TERMUX" -eq 1 ]]; then
  printf '%s\n' 'Installing JavaScript dependencies (skipping unsupported Android native install hooks)...'
  npm install --legacy-peer-deps --ignore-scripts
else
  printf '%s\n' 'Installing JavaScript dependencies with native install hooks enabled for proot Linux...'
  npm install --legacy-peer-deps
fi

printf '%s\n' 'Skipping the optional SQLite native build so it cannot block Termux setup.'
printf '%s\n' 'The bot can run in in-memory mode; chatbot history will not persist across restarts.'
printf '%s\n' 'To try enabling persistent SQLite memory later, run: npm rebuild better-sqlite3 --build-from-source'

LAUNCHER="$PREFIX/bin/ultrax"
if [[ -e "$LAUNCHER" ]] && ! grep -qF '# ULTRAX_MANAGED_LAUNCHER' "$LAUNCHER"; then
  fail "$LAUNCHER already exists and is not managed by this installer; move it aside before continuing."
fi

TEMP_LAUNCHER="$(mktemp "$PREFIX/bin/.ultrax.XXXXXX")"
trap 'rm -f -- "$TEMP_LAUNCHER"' EXIT
{
  printf '#!%s/bin/bash\n' "$PREFIX"
  printf '%s\n' '# ULTRAX_MANAGED_LAUNCHER'
  printf 'BOT_DIR=%q\n' "$ROOT_DIR"
  cat <<'LAUNCHER_BODY'
if [[ ! -f "$BOT_DIR/package.json" || ! -d "$BOT_DIR/node_modules" ]]; then
  printf 'ULTRAX is not installed completely at %s. Rerun scripts/install-termux.sh.\n' "$BOT_DIR" >&2
  exit 1
fi
cd -- "$BOT_DIR" || exit 1
if [[ "${1:-}" == "reset" ]]; then
  exec node "$BOT_DIR/scripts/ultrax.js" "$@"
fi
while true; do
  npm start
  status=$?
  if [[ "$status" -eq 75 ]]; then
    printf '%s\n' 'ULTRAX update finished; restarting the bot...'
    sleep 1
    continue
  fi
  exit "$status"
done
LAUNCHER_BODY
} > "$TEMP_LAUNCHER"
chmod 755 "$TEMP_LAUNCHER"
mv -f -- "$TEMP_LAUNCHER" "$LAUNCHER"
trap - EXIT

printf '\nInstallation complete. To start the bot now, run: ultrax\n'
printf '%s\n' 'Run the same command in future Termux sessions to start the bot again.'
printf 'Bot folder: %s\n' "$ROOT_DIR"
printf '%s\n' 'The bot runs in the foreground; keep the Termux session open while it is running.'
if [[ "$IN_TERMUX" -eq 1 ]]; then
  printf '%s\n' 'Sharp-powered image features may be unavailable on Android/Termux; use a proot Linux node for Sharp.'
else
  printf '%s\n' 'Proot Linux native modules were installed with scripts enabled; verify the [SHARP] boot diagnostic.'
fi
