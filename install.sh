#!/usr/bin/env bash
# Install agy-russifier into the Antigravity plugins directory.
set -euo pipefail

SRC_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
PLUGINS_DIR="${ANTIGRAVITY_PLUGINS_DIR:-$HOME/.gemini/config/plugins}"
DEST="$PLUGINS_DIR/agy-russifier"
LAUNCHER="$HOME/.local/bin/antigravity-ru"
DESKTOP="$HOME/.local/share/applications/antigravity-ru.desktop"
NO_LAUNCHER=0

for arg in "$@"; do
  case "$arg" in
    --no-launcher) NO_LAUNCHER=1 ;;
    -h|--help)
      cat <<'EOF'
Usage: bash install.sh [--no-launcher]

Environment:
  ANTIGRAVITY_PLUGINS_DIR  override plugins directory
  ANTIGRAVITY_BIN          path to the Antigravity binary
EOF
      exit 0
      ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

echo "==> Installing plugin"
if [[ "$SRC_DIR" == "$DEST" ]]; then
  echo "    Source and destination are the same, skipping copy."
else
  mkdir -p "$PLUGINS_DIR"
  rm -rf "$DEST"
  mkdir -p "$DEST"
  tar -C "$SRC_DIR" --exclude=.git --exclude=node_modules -cf - . | tar -C "$DEST" -xf -
  echo "    $DEST"
fi

if [[ "$NO_LAUNCHER" -eq 1 ]]; then
  echo "==> Launcher skipped (--no-launcher)"
  exit 0
fi

APP=""
for candidate in \
  "${ANTIGRAVITY_BIN:-}" \
  "$HOME/Downloads/Antigravity/Antigravity-x64/antigravity" \
  "$HOME/Applications/Antigravity.app/Contents/MacOS/Antigravity" \
  "/opt/Antigravity/antigravity" \
  "/usr/bin/antigravity"; do
  if [[ -n "$candidate" && -x "$candidate" ]]; then
    APP="$candidate"
    break
  fi
done

if [[ -z "$APP" ]]; then
  echo "==> Antigravity binary not found."
  echo "    Plugin installed. Launch Antigravity manually with:"
  echo "    <path-to-antigravity> --remote-debugging-port=0"
  echo "    Or re-run: ANTIGRAVITY_BIN=/path/to/antigravity bash install.sh"
  exit 0
fi

echo "==> Creating launcher"
mkdir -p "$HOME/.local/bin" "$HOME/.local/share/applications"
cat > "$LAUNCHER" <<EOF
#!/bin/sh
exec "$APP" --remote-debugging-port=0 "\$@"
EOF
chmod +x "$LAUNCHER"

cat > "$DESKTOP" <<EOF
[Desktop Entry]
Type=Application
Name=Antigravity (RU)
Comment=Antigravity with the Russian UI
Exec=$LAUNCHER %U
Terminal=false
Categories=Development;IDE;
StartupWMClass=Antigravity
EOF
chmod +x "$DESKTOP"

echo "==> Done"
echo
echo "Next:"
echo "  1. Fully quit Antigravity (including tray)."
echo "  2. Start it with: $LAUNCHER"
echo "  3. Enable the plugin in Customizations → Installed."
echo "  4. Open the «Русификатор» panel in the right Aux Pane."
