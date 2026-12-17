#!/usr/bin/env bash
# Build the precompiled ORDAXIS binary (Node 26 Single Executable Application)
# and its SHA256SUMS. Output defaults to dist/ and can be redirected with
# ORDAXIS_RELEASE_OUT (used by hermetic verification).
#
# Reproducibility: the SEA staging path is fixed (/tmp/ordaxis-sea-build) so
# embedded source paths do not vary between builds; the output is stripped.
# The binary embeds a manifest of SHA-256 hashes for every extracted runtime
# file and verifies/repairs its cache at startup.
set -euo pipefail
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
OUT_DIR=${ORDAXIS_RELEASE_OUT:-$ROOT/dist}
STAGE=${ORDAXIS_SEA_STAGE:-/tmp/ordaxis-sea-build}
VERSION=$(node -p "JSON.parse(require('fs').readFileSync('package.json','utf8')).version")
if ! command -v strip >/dev/null 2>&1; then
  echo "strip (binutils) is required to build the release binary" >&2
  exit 1
fi
NODE_BIN=${ORDAXIS_NODE_BIN:-$(node -p "process.execPath")}
rm -rf "$STAGE"
mkdir -p "$STAGE"
trap 'rm -rf "$STAGE"' EXIT
# Strip a copy of the Node runtime BEFORE injecting the SEA blob: stripping the
# finished SEA removes/reorders the allocated .note.node.sea section and breaks
# startup. The stripped runtime is itself deterministic.
cp "$NODE_BIN" "$STAGE/node"
strip --strip-all "$STAGE/node"

VERSION="$VERSION" ROOT="$ROOT" STAGE="$STAGE" node <<'NODE'
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const root = process.env.ROOT;
const stage = process.env.STAGE;
const version = process.env.VERSION;
const files = [];
const addTree = (rel) => {
  const abs = path.join(root, rel);
  if (!fs.existsSync(abs)) return;
  const st = fs.statSync(abs);
  if (st.isDirectory()) {
    for (const name of fs.readdirSync(abs).sort()) addTree(path.join(rel, name));
  } else if (st.isFile()) {
    files.push(rel.split(path.sep).join("/"));
  }
};
for (const dir of ["src", "public", "graphs", "docs"]) addTree(dir);
for (const rel of ["package.json", "README.md", "MANUAL.md", "MANUAL.zh.md", "LICENSE", "THIRD_PARTY_NOTICES.md"]) {
  if (fs.existsSync(path.join(root, rel))) files.push(rel);
}
files.sort();
const sourceHash = crypto.createHash("sha256");
for (const rel of files) {
  sourceHash.update(rel + "\0");
  sourceHash.update(fs.readFileSync(path.join(root, rel)));
  sourceHash.update("\0");
}
const build = sourceHash.digest("hex").slice(0, 16);
// release.json is generated for the runtime cache and excluded from the build
// digest, so pinning the resulting binary SHA-256 in the repo release.json is
// not circular.
const stagedRelease = { version, artifact: "ordaxis-linux-x64", build };
fs.writeFileSync(path.join(stage, "release.json"), JSON.stringify(stagedRelease, null, 2) + "\n");
const allFiles = [...files, "release.json"].sort();
const hashes = {};
for (const rel of allFiles) {
  const abs = rel === "release.json" ? path.join(stage, rel) : path.join(root, rel);
  hashes[rel] = crypto.createHash("sha256").update(fs.readFileSync(abs)).digest("hex");
}
const manifest = { version, build, files: allFiles, hashes };
fs.writeFileSync(path.join(stage, "manifest.json"), JSON.stringify(manifest));
const assets = { manifest: path.join(stage, "manifest.json") };
for (const rel of allFiles) assets["f/" + rel] = rel === "release.json" ? path.join(stage, rel) : path.join(root, rel);

const wrapper = `'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createRequire } = require('node:module');
const { getAsset } = require('node:sea');
const manifest = JSON.parse(Buffer.from(getAsset('manifest')).toString('utf8'));
const base = process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache');
const cacheRoot = path.join(base, 'ordaxis');
const root = path.join(cacheRoot, manifest.version + '-' + manifest.build);
const marker = path.join(root, '.complete');
function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
function walk(dir, prefix) {
  let out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = prefix ? prefix + '/' + entry.name : entry.name;
    if (entry.isDirectory()) out = out.concat(walk(path.join(dir, entry.name), rel));
    else if (entry.isFile()) out.push(rel);
    else return null;
  }
  return out;
}
function verifyCache() {
  try {
    if (!fs.existsSync(marker)) return false;
    if (fs.readFileSync(marker, 'utf8').trim() !== manifest.build) return false;
    const actual = walk(root, '');
    if (actual === null) return false;
    const completeIdx = actual.indexOf('.complete');
    if (completeIdx !== -1) actual.splice(completeIdx, 1);
    const expected = [...manifest.files].sort();
    if (actual.length !== expected.length) return false;
    for (let i = 0; i < expected.length; i++) {
      if (actual[i] !== expected[i]) return false;
      if (sha256(path.join(root, expected[i])) !== manifest.hashes[expected[i]]) return false;
    }
    return true;
  } catch {
    return false;
  }
}
function extract() {
  fs.mkdirSync(cacheRoot, { recursive: true, mode: 0o700 });
  try { fs.chmodSync(cacheRoot, 0o700); } catch {}
  const tmp = fs.mkdtempSync(path.join(cacheRoot, '.extract-'));
  try {
    for (const rel of manifest.files) {
      const target = path.join(tmp, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
      fs.writeFileSync(target, Buffer.from(getAsset('f/' + rel)));
      try { fs.chmodSync(target, 0o600); } catch {}
    }
    fs.writeFileSync(path.join(tmp, '.complete'), manifest.build + '\\n');
    try { fs.chmodSync(path.join(tmp, '.complete'), 0o600); } catch {}
    try { fs.chmodSync(tmp, 0o700); } catch {}
    if (fs.existsSync(root)) fs.rmSync(root, { recursive: true, force: true });
    try {
      fs.renameSync(tmp, root);
    } catch (e) {
      if (!verifyCache()) throw e;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  } catch (e) {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    throw e;
  }
}
fs.mkdirSync(cacheRoot, { recursive: true, mode: 0o700 });
try { fs.chmodSync(cacheRoot, 0o700); } catch {}
if (!verifyCache()) {
  try { if (fs.existsSync(root)) fs.rmSync(root, { recursive: true, force: true }); } catch {}
  extract();
}
// Remove leftover extraction dirs and older version/build caches on upgrade.
try {
  const current = path.basename(root);
  for (const name of fs.readdirSync(cacheRoot)) {
    if (name === current) continue;
    if (name.startsWith('.extract-') || /^[0-9]+\\.[0-9]+\\.[0-9]+-[0-9a-f]+$/.test(name)) {
      try { fs.rmSync(path.join(cacheRoot, name), { recursive: true, force: true }); } catch {}
    }
  }
} catch {}
const req = createRequire(path.join(root, 'package.json'));
const args = process.argv.slice(2);
const fetcher = args.find((a) => a.endsWith('/src/kernel/net-fetch.ts'));
if (fetcher) {
  const idx = args.indexOf(fetcher);
  process.argv = [process.argv[0], fetcher, ...args.slice(idx + 1)];
  req(fetcher);
} else {
  req(path.join(root, 'src/main.ts'));
}
`;
fs.writeFileSync(path.join(stage, "sea-main.cjs"), wrapper);
const config = {
  main: path.join(stage, "sea-main.cjs"),
  output: path.join(stage, "ordaxis-linux-x64"),
  disableExperimentalSEAWarning: true,
  assets,
};
fs.writeFileSync(path.join(stage, "sea-config.json"), JSON.stringify(config));
fs.writeFileSync(path.join(stage, "build-id.txt"), build);
NODE

"$STAGE/node" --build-sea="$STAGE/sea-config.json" >/dev/null
mkdir -p "$OUT_DIR"
install -m 0755 "$STAGE/ordaxis-linux-x64" "$OUT_DIR/ordaxis-linux-x64"
(cd "$OUT_DIR" && sha256sum ordaxis-linux-x64 > SHA256SUMS)
BUILD=$(cat "$STAGE/build-id.txt")
echo "built $OUT_DIR/ordaxis-linux-x64 ($(du -h "$OUT_DIR/ordaxis-linux-x64" | cut -f1)) build $BUILD"
echo "wrote $OUT_DIR/SHA256SUMS"
