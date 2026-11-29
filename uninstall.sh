#!/usr/bin/env bash
# Remove agy-russifier and optionally the launcher.
set -euo pipefail

PLUGINS_DIR="${ANTIGRAVITY_PLUGINS_DIR:-$HOME/.gemini/config/plugins}"
DEST="$PLUGINS_DIR/agy-russifier"
LAUNCHER="$HOME/.local/bin/antigravity-ru"
DESKTOP="$HOME/.local/share/applications/antigravity-ru.desktop"
REMOVE_LAUNCHER=0

for arg in "$@"; do
  case "$arg" in
    --launcher) REMOVE_LAUNCHER=1 ;;
    -h|--help)
      echo "Usage: bash uninstall.sh [--launcher]"
      exit 0
      ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

rm -rf "$DEST"
echo "Removed $DEST"

if [[ "$REMOVE_LAUNCHER" -eq 1 ]]; then
  rm -f "$LAUNCHER" "$DESKTOP"
  echo "Removed launcher and desktop entry"
fi
