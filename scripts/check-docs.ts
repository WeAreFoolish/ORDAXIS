// Mechanical documentation, contract and governance consistency gate.
// Verifies claims from the tree: version/Node declarations, referenced files,
// install-method policy, theme hooks, privacy delete -> real API/CLI/MCP/UI,
// CI platform/lockfile, client/server payload contracts and clean git state.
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
const rel = JSON.parse(read("release.json")) as { version?: string; artifact?: string; sha256?: string; build?: string };
if (!pkg.engines?.node?.includes(">=26")) fail("package.json engines.node must require Node >=26");
if (!pkg.packageManager) fail("package.json packageManager must pin the package manager");
if (!pkg.devDependencies?.typescript) fail("package.json must pin typescript in devDependencies");
if (rel.version !== pkg.version) fail("release.json version differs from package.json");
if (rel.artifact !== "ordaxis-linux-x64") fail("release.json artifact must be ordaxis-linux-x64");
if (!/^[0-9a-f]{64}$/.test(String(rel.sha256 ?? ""))) fail("release.json must pin the 64-hex artifact sha256");
if (!/^[0-9a-f]{16}$/.test(String(rel.build ?? ""))) fail("release.json must pin the 16-hex build id");
if (pkg.version && /5\.4\.[01]/.test(pkg.version)) fail("package.json version is stale");
for (const removed of ["capture", "deb", "lint:contracts"]) {
  if (pkg.scripts && removed in pkg.scripts) fail(`package.json still has removed script ${removed}`);
}
if (!pkg.scripts?.release) fail("package.json must expose the release binary build script");

const nodeFiles = ["CONTRIBUTING.md", "README.md", "docs/ARCHITECTURE.md", "src/main.ts", "scripts/build-release.sh"];
for (const f of nodeFiles) {
  const s = read(f);
  if (/Node(\.js)?\s*(≥|>=|=)\s*24|Node 24|node ≥ 24|nodejs \(>= 24\)/.test(s)) fail(`${f}: stale Node 24 declaration`);
}
if (!/Node(\.js)?\s*26|Node 26/.test(read("CONTRIBUTING.md"))) fail("CONTRIBUTING.md should state the Node 26 development baseline");
if (!/Node\.js\s+26|Node 26/.test(read("README.md"))) fail("README.md should mention the Node 26 contributor baseline");

const publicDocs = ["README.md", "MANUAL.md", "MANUAL.zh.md", "CONTRIBUTING.md", "SECURITY.md", "docs/ONBOARDING.md", "docs/ARCHITECTURE.md", "docs/ACCEPTANCE.md", "docs/SEMANTICS.md", "docs/MCP.md", "docs/VISION.md", "docs/PRIVACY.md"];
for (const f of publicDocs) {
  const s = read(f);
  if (/V?5\.4\.[01]/.test(s)) fail(`${f}: stale 5.4.0/5.4.1 reference`);
  if (/splits each description line|compares names position by position|split each.*:.*compares/.test(s)) fail(`${f}: stale self-model comparison description`);
  if (/five shapes/i.test(s)) fail(`${f}: stale five-shapes claim`);
  if (/10,000 icons is ~0\.25 s/.test(s)) fail(`${f}: hardcoded unverified benchmark claim`);
}
if (!read("docs/VISION.md").includes("single canonical")) fail("docs/VISION.md must be the canonical vision/scope/limits statement");
for (const f of ["README.md", "docs/ACCEPTANCE.md", "docs/ONBOARDING.md"]) {
  if (!read(f).includes("VISION.md")) fail(`${f}: must link to docs/VISION.md`);
}
if (/Audit Round [0-9].*findings closed|## Audit Round/.test(read("docs/ACCEPTANCE.md"))) fail("docs/ACCEPTANCE.md must be current-state only; move remediation history to CHANGELOG.md");
if (!read("docs/PRIVACY.md").includes("0700")) fail("docs/PRIVACY.md must document data permissions/retention");
if (!read("README.md").includes("PRIVACY.md")) fail("README.md must link privacy policy");
if (/USABILITY_STUDY|docs\/PROJECTS\.md|CONTROLLED_TS\.md|CODE_OF_CONDUCT|\.node-version|uninstall\.sh|build-deb|bin\/ordaxis-launcher|packaging\/ordaxis/.test(
  [read("README.md"), read("MANUAL.md"), read("MANUAL.zh.md"), read("CONTRIBUTING.md"), read("docs/ONBOARDING.md"), read("docs/ACCEPTANCE.md"), read("docs/ARCHITECTURE.md"), read("docs/MCP.md"), read("docs/VISION.md")].join("\n"),
)) fail("documentation references a removed/consolidated file or install method");

// Removed search project must not be claimed or scripted anywhere in product docs/scripts.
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
      if (name === "node_modules" || name === ".git" || name === ".jj" || name === "dist" || name === "var") continue;
      collect(abs, relPath);
    } else if (name.endsWith(".md")) mdFiles.push(relPath);
  }
};
collect(ROOT);
const roots = /^(README\.md|MANUAL\.zh?\.md|CHANGELOG\.md|CONTRIBUTING\.md|SECURITY\.md|LICENSE|package\.json|package-lock\.json|release\.json|install\.sh|tsconfig\.json|docs\/|scripts\/|src\/|graphs\/|public\/|tests\/|\.github\/|projects\/)/;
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

// Installation policy: strictly curl script + precompiled binary only.
const installScript = read("install.sh");
for (const required of ["https://github.com/WeAreFoolish/ORDAXIS", "ordaxis-linux-x64", "SHA256SUMS", "--uninstall", "ID=\"?debian\"?", "x86_64"]) {
  if (!installScript.includes(required) && !new RegExp(required).test(installScript)) fail(`install.sh missing required install-policy element: ${required}`);
}
const releaseScript = read("scripts/build-release.sh");
if (!releaseScript.includes("--build-sea")) fail("scripts/build-release.sh must build the precompiled SEA binary");
if (!releaseScript.includes("SHA256SUMS")) fail("scripts/build-release.sh must write SHA256SUMS");
if (!releaseScript.includes("strip --strip-all")) fail("scripts/build-release.sh must strip the Node runtime deterministically");
if (!releaseScript.includes("hashes")) fail("scripts/build-release.sh must embed per-file SHA-256 hashes for cache verification");
for (const f of ["README.md", "docs/ONBOARDING.md", "MANUAL.md", "MANUAL.zh.md"]) {
  const s = read(f);
  if (!s.includes("https://github.com/WeAreFoolish/ORDAXIS")) fail(`${f}: missing public repository URL`);
  if (!/ordaxis-linux-x64|precompiled binary|预编译/i.test(s)) fail(`${f}: missing precompiled binary installation method`);
  if (/make install|build-deb\.sh|dpkg -i|sudo \.\/uninstall\.sh|\.\/bin\/ordaxis|\.\/install\.sh/.test(s)) fail(`${f}: advertises a removed alternate install method`);
  if (!/curl -fsSL/.test(s)) fail(`${f}: missing curl installer method`);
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

// Theme contract: selector, session persistence, CSS color-scheme/light-dark hooks.
const html = read("public/index.html");
const css = read("public/style.css");
const app = read("src/web/app.ts");
if (!html.includes('id="theme"')) fail("public/index.html missing theme selector");
if (!html.includes('name="color-scheme"')) fail("public/index.html missing color-scheme meta");
if (!css.includes("light-dark(") || !css.includes("color-scheme") || !css.includes('data-theme="dark"') || !css.includes('data-theme="contrast"')) fail("public/style.css missing theme palette hooks");
if (!app.includes('applyTheme') || !app.includes('"theme"')) fail("src/web/app.ts missing theme application/persistence");
const rulesSrc = read("src/kernel/rules.ts");
if (!rulesSrc.includes('"minimal", "dark", "system", "contrast"')) fail("src/kernel/rules.ts missing theme list");

// Client/server payload contracts must stay aligned by field name AND type,
// including optionality and nested inline shapes.
function normalizeType(t: string): string {
  return t
    .replace(/\bLang\b/g, '"en"|"zh"')
    .replace(/\bI18n\b/g, "{en:string;zh:string}")
    .replace(/\s+/g, " ")
    .replace(/\s*([|&{}()\[\]<>,:;?])\s*/g, "$1")
    .replace(/;+$/, "")
    .trim();
}
function fields(src: string, name: string): string[] | null {
  const re = new RegExp(`interface\\s+${name}\\s*\\{([\\s\\S]*?)\\n\\}`);
  const m = re.exec(src);
  if (!m) return null;
  const body = m[1] ?? "";
  const out: string[] = [];
  let depth = 0;
  for (const rawLine of body.split("\n")) {
    const line = rawLine.trim();
    if (!line || line.startsWith("//")) continue;
    if (depth === 0) {
      const fm = /^([A-Za-z_$][\w$]*)(\??)\s*:\s*(.+?)\s*;?$/.exec(line);
      if (fm) out.push(`${fm[1]}${fm[2] ?? ""}:${normalizeType(fm[3] as string)}`);
    }
    for (const ch of line) {
      if (ch === "{" || ch === "[" || ch === "(") depth += 1;
      else if (ch === "}" || ch === "]" || ch === ")") depth -= 1;
    }
  }
  return [...new Set(out)].sort();
}
const contractPairs: [string, string, string?][] = [
  ["src/kernel/ir.ts", "I18n"],
  ["src/kernel/layout.ts", "Port"],
  ["src/kernel/layout.ts", "LayoutNode"],
  ["src/kernel/layout.ts", "LayoutEdge"],
  ["src/kernel/layout.ts", "OverviewUnit"],
  ["src/kernel/layout.ts", "Overview"],
  ["src/kernel/layout.ts", "LayoutResult", "LaidOut"],
  ["src/kernel/machine.ts", "FrameView"],
  ["src/kernel/machine.ts", "RunState"],
  ["src/kernel/conformance.ts", "SelfCheckItem"],
  ["src/kernel/store.ts", "SessionState", "Session"],
];
for (const [file, name, clientName] of contractPairs) {
  const server = fields(read(file), name);
  const client = fields(app, clientName ?? name);
  if (!server || !client) {
    violations.push(`${name}: missing declaration (${server ? "server" : "client"})`);
    continue;
  }
  if (server.join(",") !== client.join(",")) {
    violations.push(`${name}: server [${server.join(",")}] != client [${client.join(",")}]`);
  }
}
// Onboarding instructions must quote labels that actually exist in the UI.
const onboarding = read("docs/ONBOARDING.md");
if (!onboarding.includes("add · int/add")) fail("docs/ONBOARDING.md must quote the actual picker label add · int/add");
if (onboarding.includes("int/add(left: Int, right: Int) → Int` (addition)")) fail("docs/ONBOARDING.md quotes a picker label the UI does not render");
if (onboarding.includes("click the `core/print` item")) fail("docs/ONBOARDING.md must quote the rendered print line · core/print picker label");
if (!onboarding.includes("print line · core/print")) fail("docs/ONBOARDING.md must quote the actual print line · core/print picker label");
if (!onboarding.includes("**English title:**")) fail("docs/ONBOARDING.md must quote the actual English title field label");

// CI must run the Debian-only checks inside Debian with pinned npm lockfile.
const ci = read(".github/workflows/ci.yml");
if (!/container:\s*debian:/i.test(ci)) fail(".github/workflows/ci.yml must run in a Debian container for Debian-only verification");
if (/npm install -g|dpkg -i/.test(ci)) fail(".github/workflows/ci.yml must not use global npm installs or removed deb workflows");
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

const isJj = fs.existsSync(path.join(ROOT, ".jj"));
if (isJj) {
  const jj = spawnSync("jj", ["diff", "--summary"], { cwd: ROOT, encoding: "utf8" });
  if (jj.status !== 0) fail("jj status is unavailable; a jj checkout is required for release checks");
  else if (jj.stdout.trim()) fail(`working tree is dirty: ${jj.stdout.trim().split("\n").slice(0, 6).join(" · ")}`);
} else {
  const git = spawnSync("git", ["-c", "safe.directory=*", "status", "--porcelain"], { cwd: ROOT, encoding: "utf8" });
  if (git.status !== 0) fail(`git status is unavailable (${String(git.status)}): ${(git.stderr ?? "").trim().slice(0, 200)}`);
  else if (git.stdout.trim()) fail(`working tree is dirty: ${git.stdout.trim().split("\n").slice(0, 6).join(" · ")}`);
}

for (const f of [".nvmrc", "LICENSE", "THIRD_PARTY_NOTICES.md", "CHANGELOG.md", "CONTRIBUTING.md", "SECURITY.md", ".github/workflows/ci.yml", "package-lock.json", "install.sh", "scripts/build-release.sh", "docs/PRIVACY.md", "docs/VISION.md", "docs/ONBOARDING.md"]) {
  if (!fs.existsSync(path.join(ROOT, f))) fail(`missing governance file ${f}`);
}

if (violations.length) {
  process.stdout.write(`docs consistency FAILED (${violations.length})\n`);
  for (const v of violations) process.stdout.write(`  ${v}\n`);
  process.exit(1);
}
process.stdout.write(`docs consistency clean · contracts clean (${contractPairs.length} payload interfaces)\n`);
