#!/usr/bin/env bash
# Build a deterministic Debian package (.deb) for ORDAXIS using install.sh + dpkg-deb.
# ORDAXIS_DEB_OUT overrides the output directory (default: dist/).
# ORDAXIS_MANIFEST overrides the release manifest updated with the package SHA-256.
set -euo pipefail
cd "$(dirname "$0")/.." || exit 1
ROOT=$(pwd)
VERSION=$(node -p "JSON.parse(require('fs').readFileSync('package.json','utf8')).version")
EPOCH=${SOURCE_DATE_EPOCH:-1767225600}
OUT_DIR=${ORDAXIS_DEB_OUT:-$ROOT/dist}
MANIFEST=${ORDAXIS_MANIFEST:-$ROOT/release.json}
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
chmod 0755 "$STAGE"
mkdir -p "$STAGE/DEBIAN" "$STAGE/usr/bin" "$STAGE/usr/share/applications"
PREFIX=/usr DESTDIR="$STAGE" ./install.sh >/tmp/ordaxis-deb-install.log 2>&1
mkdir -p "$STAGE/usr/share/doc/ordaxis"
cp README.md "$STAGE/usr/share/doc/ordaxis/README.md"
cp MANUAL.md "$STAGE/usr/share/doc/ordaxis/MANUAL.md"
cp MANUAL.zh.md "$STAGE/usr/share/doc/ordaxis/MANUAL.zh.md"
STAMP=$(date -u -d "@$EPOCH" +"%a, %d %b %Y %H:%M:%S +0000")
cat > "$STAGE/usr/share/doc/ordaxis/changelog" <<CHANGELOG
ordaxis ($VERSION) unstable; urgency=medium

  * ORDAXIS $VERSION release.

 -- ORDAXIS <ordaxis@localhost>  $STAMP
CHANGELOG
cat > "$STAGE/DEBIAN/control" <<CTRL
Package: ordaxis
Version: $VERSION
Section: devel
Priority: optional
Architecture: all
Depends: nodejs, curl, xdg-utils
Maintainer: ORDAXIS <ordaxis@localhost>
Description: Graph-native algorithm notebook (DRAKON silhouettes, exact checker, self-modification)
 ORDAXIS is a general-purpose graph-native programming system. Programs are
 DRAKON silhouettes, executed directly by the graph machine, with a workbench,
 CLI, MCP agent interface, project import/export and component embedding.
CTRL
cat > "$STAGE/DEBIAN/postinst" <<'POST'
#!/bin/sh
set -e
if ! command -v node >/dev/null 2>&1; then
  echo "ORDAXIS: Node.js 26+ is required on PATH. Install Node 26 (nvm/NodeSource/backport) and run: ordaxis doctor" >&2
else
  NODE_MAJOR=$(node -p "process.versions.node.split('.')[0]" 2>/dev/null || echo 0)
  if [ "${NODE_MAJOR:-0}" -lt 26 ]; then
    echo "ORDAXIS: found Node $(node --version 2>/dev/null || echo unknown); ORDAXIS requires Node.js 26+. Install Node 26 and run: ordaxis doctor" >&2
  fi
fi
if command -v update-desktop-database >/dev/null 2>&1; then update-desktop-database /usr/share/applications >/dev/null 2>&1 || true; fi
exit 0
POST
# The shipped manifest omits its own package hash so rebuilding the same tree
# is deterministic and the package never contains a stale self-checksum.
VERSION="$VERSION" MANIFEST="$MANIFEST" STAGE="$STAGE" node -e '
const fs=require("fs"); const path=require("path");
let raw={};
try { raw=JSON.parse(fs.readFileSync(process.env.MANIFEST,"utf8")); } catch {}
const out={version:process.env.VERSION, package:"ordaxis_"+process.env.VERSION+"_all.deb", notes: typeof raw.notes==="string"?raw.notes:""};
const text=JSON.stringify(out,null,2)+"\n";
for (const rel of ["usr/lib/ordaxis/release.json","usr/share/doc/ordaxis/release.json"]) {
  const file=path.join(process.env.STAGE, rel);
  if (fs.existsSync(path.dirname(file))) fs.writeFileSync(file,text);
}
'
find "$STAGE" -type d -exec chmod 0755 {} +
find "$STAGE" -type f -exec chmod 0644 {} +
chmod 0755 "$STAGE/DEBIAN/postinst" "$STAGE/usr/bin/ordaxis" "$STAGE/usr/bin/ordaxis-launcher"
find "$STAGE" -exec touch -h -d "@$EPOCH" {} +
mkdir -p "$OUT_DIR"
OUT="$OUT_DIR/ordaxis_${VERSION}_all.deb"
SOURCE_DATE_EPOCH="$EPOCH" dpkg-deb --build --root-owner-group "$STAGE" "$OUT" >/dev/null
SUM=$(sha256sum "$OUT" | awk '{print $1}')
VERSION="$VERSION" SUM="$SUM" MANIFEST="$MANIFEST" node -e '
const fs=require("fs");
const file=process.env.MANIFEST;
let raw={};
try { raw=JSON.parse(fs.readFileSync(file,"utf8")); } catch {}
raw.version=process.env.VERSION;
raw.package="ordaxis_"+process.env.VERSION+"_all.deb";
raw.sha256=process.env.SUM;
fs.mkdirSync(require("path").dirname(file),{recursive:true});
fs.writeFileSync(file, JSON.stringify(raw,null,2)+"\n");
'
echo "built $OUT"
