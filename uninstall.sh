#!/usr/bin/env bash
# Remove an ORDAXIS runtime installation (does not delete user data).
set -euo pipefail
PREFIX=${PREFIX:-/usr/local}
DESTDIR=${DESTDIR:-}
rm -rf "$DESTDIR$PREFIX/lib/ordaxis"
rm -f "$DESTDIR$PREFIX/bin/ordaxis" "$DESTDIR$PREFIX/bin/ordaxis-launcher"
rm -f "$DESTDIR$PREFIX/share/applications/ordaxis.desktop"
rm -rf "$DESTDIR$PREFIX/share/doc/ordaxis"
echo "ORDAXIS runtime removed from $DESTDIR$PREFIX (user data retained)."
