#!/usr/bin/env bash
# Install ORDAXIS runtime on Debian GNU/Linux.
# Honors PREFIX (default /usr/local) and DESTDIR (packaging staging root).
set -euo pipefail
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
PREFIX=${PREFIX:-/usr/local}
DESTDIR=${DESTDIR:-}

if ! grep -qE '^ID="?debian"?$' /etc/os-release 2>/dev/null; then
  echo "ORDAXIS supports Debian GNU/Linux only (ID=debian required)." >&2
  exit 1
fi
if ! command -v node >/dev/null 2>&1; then
  echo "ORDAXIS requires Node.js 26 on PATH (Debian ships an older nodejs; install Node 26 via nvm/NodeSource/backport first)." >&2
  exit 1
fi
NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0)
if [ "${NODE_MAJOR:-0}" -lt 26 ]; then
  echo "ORDAXIS requires Node.js 26 or newer (found $(node --version 2>/dev/null || echo unknown))." >&2
  exit 1
fi

LIB="$DESTDIR$PREFIX/lib/ordaxis"
BIN="$DESTDIR$PREFIX/bin"
APPS="$DESTDIR$PREFIX/share/applications"
DOCS="$DESTDIR$PREFIX/share/doc/ordaxis"

# Upgrade hygiene: remove legacy artifacts/dev payloads from older installs.
rm -rf "$LIB/artifacts" "$LIB/scripts" "$LIB/tests" "$LIB/bin"
rm -f "$LIB/Makefile" "$LIB/tsconfig.json" "$LIB/install.sh"
rm -f "$LIB/docs"/ORDAXIS_PRODUCT_SPEC_V*.txt

install -d "$LIB" "$LIB/src" "$LIB/public" "$LIB/graphs" "$LIB/docs" "$LIB/bin" "$LIB/packaging" "$BIN" "$APPS" "$DOCS"
cp -R "$ROOT/src/." "$LIB/src/"
cp -R "$ROOT/public/." "$LIB/public/"
cp -R "$ROOT/graphs/." "$LIB/graphs/"
cp -R "$ROOT/docs/." "$LIB/docs/"
cp "$ROOT/package.json" "$ROOT/release.json" "$ROOT/README.md" "$ROOT/MANUAL.md" "$ROOT/MANUAL.zh.md" "$ROOT/uninstall.sh" "$LIB/"
cp "$ROOT/bin/ordaxis-launcher" "$BIN/ordaxis-launcher"
cp "$ROOT/bin/ordaxis-launcher" "$LIB/bin/ordaxis-launcher"
cp "$ROOT/packaging/ordaxis.desktop" "$LIB/packaging/ordaxis.desktop"
cp "$ROOT/packaging/ordaxis.desktop" "$APPS/ordaxis.desktop"

cat > "$BIN/ordaxis" <<WRAP
#!/bin/sh
exec node --no-warnings "$PREFIX/lib/ordaxis/src/main.ts" "\$@"
WRAP

# Normalize permissions: directories traversable, text/docs readable, launchers executable.
find "$LIB" "$DOCS" -type d -exec chmod 0755 {} +
find "$LIB" "$DOCS" -type f -exec chmod 0644 {} +
chmod 0755 "$LIB/bin/ordaxis-launcher" "$LIB/uninstall.sh" "$BIN/ordaxis-launcher" "$BIN/ordaxis"

cp "$ROOT/README.md" "$ROOT/MANUAL.md" "$ROOT/MANUAL.zh.md" "$ROOT/release.json" "$DOCS/"
find "$DOCS" -type f -exec chmod 0644 {} +
exit 0
