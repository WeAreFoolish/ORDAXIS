// Mechanical documentation and governance consistency gate.
// Checks claims that can be verified from the tree: version/Node declarations,
// referenced files, privacy delete claim -> real dispatcher/CLI/MCP/UI surface,
// CI platform/toolchain, package-manager lockfile and removed project references.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const violations: string[] = [];
const read = (rel: string): string => (fs.existsSync(path.join(ROOT, rel)) ? fs.readFileSync(path.join(ROOT, rel), "utf8") : "");
const fail = (msg: string): void => { violations.push(msg); };

const pkg = JSON.parse(read("package.json")) as {
  version?: string;
  scripts?: Record<string, string>;
  engines?: { node?: string };
  packageManager?: string;
  devDependencies?: Record<string, string>;
};
const rel = JSON.parse(read("release.json")) as { version?: string; package?: string; sha256?: string };
if (!pkg.engines?.node?.includes(">=26")) fail("package.json engines.node must require Node >=26");
if (!pkg.packageManager) fail("package.json packageManager must pin the package manager");
if (!pkg.devDependencies?.typescript) fail("package.json must pin typescript in devDependencies");
if (rel.version !== pkg.version) fail("release.json version differs from package.json");
if (rel.package !== `ordaxis_${pkg.version}_all.deb`) fail("release.json package name differs from version");
if (pkg.version && /5\.4\.[01]/.test(pkg.version)) fail("package.json version is stale");

const nodeFiles = ["README.md", "docs/CONTROLLED_TS.md", "docs/ARCHITECTURE.md", "src/main.ts", "scripts/build-deb.sh"];
for (const f of nodeFiles) {
  const s = read(f);
  if (/Node(\.js)?\s*(≥|>=|=)\s*24|Node 24|node ≥ 24|nodejs \(>= 24\)/.test(s)) fail(`${f}: stale Node 24 declaration`);
}
if (!/Node(\.js)?\s*26|Node 26/.test(read("README.md"))) fail("README.md should state the Node 26 baseline");

const publicDocs = ["README.md", "MANUAL.md", "MANUAL.zh.md", "docs/ARCHITECTURE.md", "docs/ACCEPTANCE.md", "docs/SEMANTICS.md", "docs/PROJECTS.md", "docs/MCP.md", "docs/CONTROLLED_TS.md", "docs/USABILITY_STUDY.md", "docs/VISION.md", "docs/PRIVACY.md"];
for (const f of publicDocs) {
  const s = read(f);
  if (/V?5\.4\.[01]/.test(s)) fail(`${f}: stale 5.4.0/5.4.1 reference`);
  if (/splits each description line|compares names position by position|split each.*:.*compares/.test(s)) fail(`${f}: stale self-model comparison description`);
  if (/five shapes/i.test(s)) fail(`${f}: stale five-shapes claim`);
  if (/10,000 icons is ~0\.25 s/.test(s)) fail(`${f}: hardcoded unverified benchmark claim`);
}
if (!read("docs/VISION.md").includes("single canonical")) fail("docs/VISION.md must be the canonical vision/scope/limits statement");
for (const f of ["README.md", "docs/ACCEPTANCE.md", "docs/USABILITY_STUDY.md"]) {
  if (!read(f).includes("VISION.md")) fail(`${f}: must link to docs/VISION.md`);
}
if (/Audit Round [0-9].*findings closed|## Audit Round/.test(read("docs/ACCEPTANCE.md"))) fail("docs/ACCEPTANCE.md must be current-state only; move remediation history to CHANGELOG.md");
if (!read("docs/PRIVACY.md").includes("0700")) fail("docs/PRIVACY.md must document data permissions/retention");
if (!read("README.md").includes("PRIVACY.md")) fail("README.md must link privacy policy");

// Removed project must not be claimed or scripted anywhere in product docs/scripts.
const removedRefs = [
  ["README.md", /projects\/search-engine|search:demo|search:acceptance/i],
  ["docs/VISION.md", /projects\/search-engine|search:demo|search:acceptance/i],
  ["docs/ACCEPTANCE.md", /projects\/search-engine|search:demo|search:acceptance|search-project/i],
  ["docs/PRIVACY.md", /projects\/search-engine/i],
  ["package.json", /search:demo|search:acceptance|projects\/search-engine/i],
  ["scripts/verify.ts", /projects\/search-engine|search-project|searchAccept/i],
] as [string, RegExp][];
for (const [f, re] of removedRefs) {
  if (re.test(read(f))) fail(`${f}: references the removed search project`);
}

// Every local repo path mentioned in docs/code spans or markdown links must exist.
const mdFiles: string[] = [];
const collect = (dir: string, relDir = ""): void => {
  if (!fs.existsSync(dir)) return;
  for (const name of fs.readdirSync(dir).sort()) {
    const abs = path.join(dir, name);
    const relPath = relDir ? relDir + "/" + name : name;
    const st = fs.statSync(abs);
    if (st.isDirectory()) {
      if (name === "node_modules" || name === ".git" || name === "dist" || name === "var") continue;
      collect(abs, relPath);
    } else if (name.endsWith(".md")) mdFiles.push(relPath);
  }
};
collect(ROOT);
const roots = /^(README\.md|MANUAL\.zh?\.md|CHANGELOG\.md|CONTRIBUTING\.md|SECURITY\.md|CODE_OF_CONDUCT\.md|LICENSE|Makefile|package\.json|package-lock\.json|release\.json|install\.sh|uninstall\.sh|tsconfig\.json|bin\/|docs\/|scripts\/|src\/|graphs\/|packaging\/|public\/|tests\/|\.github\/|projects\/)/;
for (const file of mdFiles) {
  if (file.startsWith(".git/")) continue;
  const text = read(file);
  const baseDir = path.dirname(path.join(ROOT, file));
  for (const m of text.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = (m[1] ?? "").split("#")[0] ?? "";
    if (!target || /^[a-z]+:/i.test(target) || target.startsWith("/")) continue;
    const abs = path.resolve(baseDir, target);
    const rootRel = path.join(ROOT, target);
    if (!fs.existsSync(abs) && !fs.existsSync(rootRel)) fail(`${file}: broken local link ${target}`);
  }
  for (const m of text.matchAll(/`([^`\n]+)`/g)) {
    let tok = (m[1] ?? "").trim().replace(/[.,;:)]+$/, "");
    if (!tok || tok.includes(" ")) continue;
    if (tok.startsWith("./")) tok = tok.slice(2);
    if (!roots.test(tok)) continue;
    if (/[<>{}*?…=|$~]/.test(tok) || tok.includes("...")) continue;
    if (/^https?:/.test(tok)) continue;
    if (!fs.existsSync(path.join(ROOT, tok))) fail(`${file}: references missing repo path ${tok}`);
  }
}

// Privacy promise must map to real API/CLI/MCP/UI support.
const privacy = read("docs/PRIVACY.md");
if (/delete through the workspace|workspace[^\n]*Delete program|graph\.delete/i.test(privacy)) {
  const rules = read("src/kernel/rules.ts");
  const api = read("src/kernel/api.ts");
  const cli = read("src/main.ts");
  const mcp = read("src/transports/mcp.ts");
  const ui = read("src/web/app.ts");
  if (!rules.includes('name: "graph.delete"')) fail("PRIVACY.md claims deletion but API_METHODS has no graph.delete");
  if (!api.includes('case "graph.delete"')) fail("PRIVACY.md claims deletion but api.ts has no graph.delete dispatch");
  if (!cli.includes('case "delete"')) fail("PRIVACY.md claims deletion but CLI has no delete command");
  if (!mcp.includes('"graph_delete"')) fail("PRIVACY.md claims deletion but MCP has no graph_delete tool");
  if (!ui.includes('"graph.delete"')) fail("PRIVACY.md claims workspace deletion but app.ts does not call graph.delete");
}

// CI must run the Debian-only checks inside Debian with pinned npm lockfile.
const ci = read(".github/workflows/ci.yml");
if (!/container:\s*debian:/i.test(ci)) fail(".github/workflows/ci.yml must run in a Debian container for Debian-only verification");
if (/npm install -g/.test(ci)) fail(".github/workflows/ci.yml must not use global npm installs");
if (!/npm ci/.test(ci)) fail(".github/workflows/ci.yml must use npm ci with the committed lockfile");
if (!fs.existsSync(path.join(ROOT, "package-lock.json"))) fail("missing package-lock.json for pinned CI toolchain");
if (!String(pkg.packageManager ?? "").startsWith("npm@")) fail("packageManager must match npm lockfile toolchain");
try {
  const lock = JSON.parse(read("package-lock.json")) as { packages?: Record<string, { devDependencies?: Record<string, string> }> };
  const lockedTs = lock.packages?.[""]?.devDependencies?.typescript;
  if (lockedTs !== pkg.devDependencies?.typescript) fail("package-lock.json typescript devDependency differs from package.json");
} catch {
  fail("package-lock.json is not valid JSON");
}

const git = spawnSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8" });
if (git.status !== 0) fail("git status is unavailable; a git checkout is required for release checks");
else if (git.stdout.trim()) fail(`working tree is dirty: ${git.stdout.trim().split("\n").slice(0, 6).join(" · ")}`);

for (const f of [".nvmrc", ".node-version", "LICENSE", "CHANGELOG.md", "CONTRIBUTING.md", "SECURITY.md", "CODE_OF_CONDUCT.md", ".github/workflows/ci.yml", "package-lock.json", "uninstall.sh", "docs/PRIVACY.md", "docs/VISION.md"]) {
  if (!fs.existsSync(path.join(ROOT, f))) fail(`missing governance file ${f}`);
}

if (violations.length) {
  process.stdout.write(`docs consistency FAILED (${violations.length})\n`);
  for (const v of violations) process.stdout.write(`  ${v}\n`);
  process.exit(1);
}
process.stdout.write("docs consistency clean\n");
