// Mechanical documentation consistency gate.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const violations: string[] = [];
const read = (rel: string): string => (fs.existsSync(path.join(ROOT, rel)) ? fs.readFileSync(path.join(ROOT, rel), "utf8") : "");
const fail = (msg: string): void => { violations.push(msg); };

const pkg = JSON.parse(read("package.json")) as { version?: string; engines?: { node?: string }; packageManager?: string; devDependencies?: Record<string, string> };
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

const publicDocs = ["README.md", "MANUAL.md", "MANUAL.zh.md", "docs/ARCHITECTURE.md", "docs/ACCEPTANCE.md", "docs/SEMANTICS.md", "docs/PROJECTS.md", "docs/MCP.md", "docs/CONTROLLED_TS.md", "docs/USABILITY_STUDY.md"];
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
for (const f of [".nvmrc", ".node-version", "LICENSE", "CHANGELOG.md", "CONTRIBUTING.md", "SECURITY.md", "CODE_OF_CONDUCT.md", ".github/workflows/ci.yml"]) {
  if (!fs.existsSync(path.join(ROOT, f))) fail(`missing governance file ${f}`);
}

if (violations.length) {
  process.stdout.write(`docs consistency FAILED (${violations.length})\n`);
  for (const v of violations) process.stdout.write(`  ${v}\n`);
  process.exit(1);
}
process.stdout.write("docs consistency clean\n");
