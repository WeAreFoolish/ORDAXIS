// Mechanical client/server contract gate.
// The browser client is served as one stripped TypeScript file, so it keeps
// local interface declarations for JSON payloads. This gate compares the
// duplicated payload interfaces field-by-field with the authoritative server
// interfaces so drift fails verification instead of becoming a runtime bug.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), "utf8");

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
      const fm = /^([A-Za-z_$][\w$]*)\??\s*:/.exec(line);
      if (fm) out.push(fm[1] as string);
    }
    for (const ch of line) {
      if (ch === "{" || ch === "[" || ch === "(") depth += 1;
      else if (ch === "}" || ch === "]" || ch === ")") depth -= 1;
    }
  }
  return [...new Set(out)].sort();
}

const app = read("src/web/app.ts");
const pairs: [string, string][] = [
  ["src/kernel/ir.ts", "I18n"],
  ["src/kernel/layout.ts", "Port"],
  ["src/kernel/layout.ts", "LayoutNode"],
  ["src/kernel/layout.ts", "LayoutEdge"],
  ["src/kernel/layout.ts", "Overview"],
  ["src/kernel/machine.ts", "RunState"],
  ["src/kernel/conformance.ts", "SelfCheckItem"],
];
const violations: string[] = [];
for (const [file, name] of pairs) {
  const server = fields(read(file), name);
  const client = fields(app, name);
  if (!server || !client) {
    violations.push(`${name}: missing declaration (${server ? "server" : "client"})`);
    continue;
  }
  if (server.join(",") !== client.join(",")) {
    violations.push(`${name}: server [${server.join(",")}] != client [${client.join(",")}]`);
  }
}
const serverLayout = fields(read("src/kernel/layout.ts"), "LayoutResult");
const clientLayout = fields(app, "LaidOut");
if (!serverLayout || !clientLayout) violations.push("LayoutResult/LaidOut: missing declaration");
else if (serverLayout.join(",") !== clientLayout.join(",")) {
  violations.push(`LayoutResult/LaidOut: server [${serverLayout.join(",")}] != client [${clientLayout.join(",")}]`);
}

// Client overview unit fields must carry the server's optional missing marker.
if (!/interface OverviewUnit[\s\S]*?missing\?\s*:\s*boolean/.test(app)) violations.push("OverviewUnit: missing optional missing field");
if (violations.length) {
  process.stdout.write(`contracts FAILED (${violations.length})\n`);
  for (const v of violations) process.stdout.write(`  ${v}\n`);
  process.exit(1);
}
process.stdout.write(`contracts clean (${pairs.length + 1} payload interfaces)\n`);
