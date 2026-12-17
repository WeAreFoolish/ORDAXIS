#!/usr/bin/env bash
# ORDAXIS one-step installer / uninstaller.
# Supported user installation methods are strictly:
#   1) this curl script
#   2) the precompiled binary downloaded from releases
# Repository URL for the public GitHub project and its releases.
set -euo pipefail

REPO_URL=${ORDAXIS_REPO_URL:-https://github.com/WeAreFoolish/ORDAXIS}
RELEASE_BASE=${ORDAXIS_RELEASE_BASE:-${REPO_URL%/}/releases/latest/download}
BIN_DIR=${ORDAXIS_BIN_DIR:-$HOME/.local/bin}
APPS_DIR=${ORDAXIS_APPS_DIR:-${XDG_DATA_HOME:-$HOME/.local/share}/applications}
BINARY="$BIN_DIR/ordaxis"
DESKTOP="$APPS_DIR/ordaxis.desktop"

if [ "${1:-}" = "--uninstall" ] || [ "${1:-}" = "uninstall" ]; then
  rm -f "$BINARY" "$DESKTOP"
  CACHE_DIR=${XDG_CACHE_HOME:-$HOME/.cache}/ordaxis
  rm -rf "$CACHE_DIR"
  echo "ORDAXIS runtime and runtime cache removed. Your projects and notes were kept."
  exit 0
fi

if ! grep -qE '^ID="?debian"?$' /etc/os-release 2>/dev/null; then
  echo "ORDAXIS precompiled binaries support Debian GNU/Linux only (ID=debian required)." >&2
  exit 1
fi
ARCH=$(uname -m)
if [ "$ARCH" != "x86_64" ] && [ "$ARCH" != "amd64" ]; then
  echo "ORDAXIS precompiled binaries are currently built for x86_64 Debian (found $ARCH)." >&2
  exit 1
fi
for cmd in curl sha256sum install mktemp awk grep tr head uname cat rm mkdir chmod; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "Missing required command: $cmd" >&2
    exit 1
  fi
done

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
ASSET_URL="${RELEASE_BASE%/}/ordaxis-linux-x64"
SUM_URL="${RELEASE_BASE%/}/SHA256SUMS"
if ! curl -fsSL --max-time 300 "$ASSET_URL" -o "$TMP/ordaxis-linux-x64"; then
  echo "Could not download the precompiled ORDAXIS binary from $ASSET_URL" >&2
  echo "Check your network/GitHub access, or download the precompiled binary directly from $REPO_URL/releases." >&2
  exit 1
fi
if ! curl -fsSL --max-time 60 "$SUM_URL" -o "$TMP/SHA256SUMS"; then
  echo "Could not download SHA256SUMS from $SUM_URL" >&2
  exit 1
fi
EXPECTED=$(awk 'tolower($2) == "ordaxis-linux-x64" { print tolower($1) }' "$TMP/SHA256SUMS" | head -n 1)
if ! printf '%s' "$EXPECTED" | grep -qE '^[0-9a-fA-F]{64}$'; then
  echo "SHA256SUMS does not contain a valid hash for ordaxis-linux-x64; refusing to install." >&2
  exit 1
fi
ACTUAL=$(sha256sum "$TMP/ordaxis-linux-x64" | awk '{ print $1 }')
if [ "$EXPECTED" != "$ACTUAL" ]; then
  echo "Checksum mismatch for ordaxis-linux-x64; refusing to install." >&2
  exit 1
fi

install -d "$BIN_DIR" "$APPS_DIR"
install -m 0755 "$TMP/ordaxis-linux-x64" "$BINARY"
cat > "$DESKTOP" <<DESKTOP_ENTRY
[Desktop Entry]
Type=Application
Name=ORDAXIS
Name[zh]=ORDAXIS
Comment=Graph-native algorithm notebook with a calm workspace
Comment[zh]=图形原生算法笔记本，平静的工作区
Exec="$BINARY" launch
Terminal=false
Categories=Development;Education;
StartupNotify=true
DESKTOP_ENTRY
chmod 0644 "$DESKTOP"

echo "ORDAXIS installed to $BINARY"
echo "Next: double-click ORDAXIS in your applications menu, or run:"
echo "  \"$BINARY\" launch"
echo "Uninstall with: curl -fsSL ${REPO_URL}/raw/main/install.sh | bash -s -- --uninstall"
