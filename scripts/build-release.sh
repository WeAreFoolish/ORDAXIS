#!/usr/bin/env bash
# Build the precompiled ORDAXIS binary (Node 26 Single Executable Application)
# and its SHA256SUMS. Output defaults to dist/ and can be redirected with
# ORDAXIS_RELEASE_OUT (used by hermetic verification).
set -euo pipefail
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
OUT_DIR=${ORDAXIS_RELEASE_OUT:-$ROOT/dist}
VERSION=$(node -p "JSON.parse(require('fs').readFileSync('package.json','utf8')).version")
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

VERSION="$VERSION" ROOT="$ROOT" TMP="$TMP" node <<'NODE'
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const root = process.env.ROOT;
const tmp = process.env.TMP;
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
for (const rel of ["package.json", "release.json", "README.md", "MANUAL.md", "MANUAL.zh.md", "LICENSE"]) {
  if (fs.existsSync(path.join(root, rel))) files.push(rel);
}
files.sort();
const digest = crypto.createHash("sha256");
for (const rel of files) {
  digest.update(rel + "\0");
  digest.update(fs.readFileSync(path.join(root, rel)));
  digest.update("\0");
}
const build = digest.digest("hex").slice(0, 16);
const manifest = { version, build, files };
fs.writeFileSync(path.join(tmp, "manifest.json"), JSON.stringify(manifest));
const assets = { manifest: path.join(tmp, "manifest.json") };
for (const rel of files) assets["f/" + rel] = path.join(root, rel);

const wrapper = `'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const { getAsset } = require('node:sea');
const manifest = JSON.parse(Buffer.from(getAsset('manifest')).toString('utf8'));
const base = process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache');
const root = path.join(base, 'ordaxis', manifest.version + '-' + manifest.build);
const marker = path.join(root, '.complete');
function extract() {
  fs.mkdirSync(path.dirname(root), { recursive: true });
  const tmp = fs.mkdtempSync(path.join(path.dirname(root), '.extract-'));
  try {
    for (const rel of manifest.files) {
      const target = path.join(tmp, rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, Buffer.from(getAsset('f/' + rel)));
      try { fs.chmodSync(target, 0o644); } catch {}
    }
    fs.writeFileSync(path.join(tmp, '.complete'), manifest.build + '\\n');
    try { fs.renameSync(tmp, root); } catch (e) {
      if (!fs.existsSync(marker)) throw e;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  } catch (e) {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    throw e;
  }
}
if (!fs.existsSync(marker)) extract();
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
fs.writeFileSync(path.join(tmp, "sea-main.cjs"), wrapper);
const config = {
  main: path.join(tmp, "sea-main.cjs"),
  output: path.join(tmp, "ordaxis-linux-x64"),
  disableExperimentalSEAWarning: true,
  assets,
};
fs.writeFileSync(path.join(tmp, "sea-config.json"), JSON.stringify(config));
NODE

node --build-sea="$TMP/sea-config.json" >/dev/null
mkdir -p "$OUT_DIR"
install -m 0755 "$TMP/ordaxis-linux-x64" "$OUT_DIR/ordaxis-linux-x64"
(cd "$OUT_DIR" && sha256sum ordaxis-linux-x64 > SHA256SUMS)
echo "built $OUT_DIR/ordaxis-linux-x64 ($(du -h "$OUT_DIR/ordaxis-linux-x64" | cut -f1))"
echo "wrote $OUT_DIR/SHA256SUMS"
