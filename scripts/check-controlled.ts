// The controlled-TypeScript gate.
//
// Two things are checked: the program type-checks under the strict settings in
// tsconfig.json, and its source stays inside the small language subset declared
// in docs/CONTROLLED_TS.md. Both are mechanical; neither is a matter of taste.

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE_ROOTS = ["src", "tests", "scripts"];

interface Violation {
  file: string;
  line: number;
  rule: string;
  text: string;
}

const FORBIDDEN: { re: RegExp; rule: string }[] = [
  { re: /(^|[^\w$.])any\b/, rule: "no-any" },
  { re: /\bunknown\s+as\s+/, rule: "no-double-cast" },
  { re: /@ts-(ignore|expect-error|nocheck)/, rule: "no-ts-suppression" },
  { re: /(?<![\w$.])eval\s*\(/, rule: "no-eval" },
  { re: /new\s+Function\s*\(/, rule: "no-new-function" },
  { re: /\bwith\s*\(/, rule: "no-with" },
  { re: /(?<![\w$.])require\s*\(/, rule: "no-commonjs" },
  { re: /^\s*(export\s+)?(enum|namespace)\s+/m, rule: "no-enum-or-namespace" },
  { re: /(?<![\w$.])var\s+[A-Za-z_$][\w$]*\s*[:=;]/, rule: "no-var" },
  { re: /<any>/, rule: "no-any-cast" },
];

const ALLOWED_MODULES = new Set([
  "node:fs",
  "node:path",
  "node:os",
  "node:http",
  "node:url",
  "node:crypto",
  "node:readline",
  "node:module",
  "node:child_process",
  "node:test",
  "node:assert/strict",
]);

function walk(dir: string, out: string[]): void {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, out);
    else out.push(p);
  }
}

/** Remove comments and string/regex/template text while keeping code inside
 *  template interpolations visible to the rules. */
function codeOnly(src: string): string {
  let out = "";
  let i = 0;
  const n = src.length;
  const regexAllowed = (): boolean => {
    const trimmed = out.trimEnd();
    const prev = trimmed[trimmed.length - 1] ?? "";
    if (prev === "" || "(=,[!&|?:{;}".includes(prev)) return true;
    return /\b(return|case|throw|typeof|delete|void|new|in|of|yield|await)$/.test(trimmed);
  };
  const scan = (stopAtBrace: boolean): void => {
    let braceDepth = 0;
    while (i < n) {
      const c = src[i] as string;
      const d = src[i + 1] ?? "";
      if (stopAtBrace && c === "}" && braceDepth === 0) {
        i += 1;
        return;
      }
      if (c === "/" && d === "/") {
        while (i < n && src[i] !== "\n") i += 1;
        continue;
      }
      if (c === "/" && d === "*") {
        i += 2;
        while (i < n && !(src[i] === "*" && src[i + 1] === "/")) {
          if (src[i] === "\n") out += "\n";
          i += 1;
        }
        i += 2;
        continue;
      }
      if (c === "'" || c === "\"") {
        const q = c;
        out += " ";
        i += 1;
        while (i < n) {
          if (src[i] === "\\") {
            i += 2;
            continue;
          }
          if (src[i] === q) {
            i += 1;
            break;
          }
          if (src[i] === "\n") out += "\n";
          i += 1;
        }
        continue;
      }
      if (c === "`") {
        out += " ";
        i += 1;
        while (i < n) {
          if (src[i] === "\\") {
            i += 2;
            continue;
          }
          if (src[i] === "`") {
            i += 1;
            break;
          }
          if (src[i] === "$" && src[i + 1] === "{") {
            i += 2;
            out += " ";
            scan(true);
            continue;
          }
          if (src[i] === "\n") out += "\n";
          i += 1;
        }
        continue;
      }
      if (c === "/" && regexAllowed()) {
        out += " ";
        i += 1;
        let inClass = false;
        while (i < n) {
          const ch = src[i] as string;
          if (ch === "\\") {
            i += 2;
            continue;
          }
          if (ch === "[" ) inClass = true;
          else if (ch === "]") inClass = false;
          else if (ch === "/" && !inClass) {
            i += 1;
            break;
          } else if (ch === "\n") {
            break;
          }
          i += 1;
        }
        while (i < n && /[a-z]/i.test(src[i] as string)) {
          out += " ";
          i += 1;
        }
        continue;
      }
      if (c === "{") braceDepth += 1;
      else if (c === "}" && braceDepth > 0) braceDepth -= 1;
      out += c;
      i += 1;
    }
  };
  scan(false);
  return out;
}

function checkFile(file: string): Violation[] {
  const rel = path.relative(ROOT, file);
  const out: Violation[] = [];
  if (!file.endsWith(".ts")) return out;
  const raw = fs.readFileSync(file, "utf8");
  if (file.endsWith(".d.ts")) return out; // the declared host surface, reviewed by hand
  const code = codeOnly(raw);
  const lines = code.split("\n");
  lines.forEach((line, i) => {
    for (const f of FORBIDDEN) {
      if (f.re.test(line)) out.push({ file: rel, line: i + 1, rule: f.rule, text: line.trim().slice(0, 120) });
    }
    const imp = /from\s+["']([^"']+)["']/.exec(line);
    if (imp) {
      const mod = imp[1] as string;
      if (!mod.startsWith(".") && !ALLOWED_MODULES.has(mod)) out.push({ file: rel, line: i + 1, rule: "allowed-imports", text: mod });
    }
    if (/\bprocess\.exit\b/.test(line) && !/^src\/main\.ts$/.test(rel) && !/^src\/transports\/mcp\.ts$/.test(rel) && !rel.startsWith("scripts/") && !rel.startsWith("tests/")) {
      out.push({ file: rel, line: i + 1, rule: "no-exit-in-kernel", text: line.trim().slice(0, 120) });
    }
    if (/\b(setTimeout|setInterval)\b/.test(line) && !/^src\/web\//.test(rel) && !/^src\/transports\/http\.ts$/.test(rel) && !rel.startsWith("scripts/") && !rel.startsWith("tests/")) {
      out.push({ file: rel, line: i + 1, rule: "no-timers-in-kernel", text: line.trim().slice(0, 120) });
    }
    if (/\b(Math\.random|Date\.now)\b/.test(line) && !/^src\/kernel\/(store|machine)\.ts$/.test(rel) && !/^src\/web\//.test(rel) && !rel.startsWith("scripts/") && !rel.startsWith("tests/")) {
      out.push({ file: rel, line: i + 1, rule: "deterministic-kernel", text: line.trim().slice(0, 120) });
    }
  });
  // Parameter properties are non-erasable TypeScript.
  const ctor = /constructor\s*\(([\s\S]*?)\)/g;
  let cm: RegExpExecArray | null;
  while ((cm = ctor.exec(code)) !== null) {
    const params = cm[1] ?? "";
    if (/\b(public|private|protected|readonly)\s+[A-Za-z_$]/.test(params)) {
      out.push({ file: rel, line: 1, rule: "no-parameter-properties", text: "constructor parameter property" });
    }
  }
  // Node runs the sources with type stripping, so only erasable syntax is legal.
  if (/^\s*(export\s+)?(enum|namespace)\s+/m.test(code)) out.push({ file: rel, line: 1, rule: "erasable-only", text: "enum/namespace" });
  return out;
}

function main(): void {
  // Scanner self-check: interpolation code is visible, regex/string text is not.
  const probe = codeOnly("const a = `x${eval(\"x\")}`; const r = /eval(/; const s = 'eval(';");
  if ((probe.match(/eval/g) ?? []).length !== 1) {
    process.stdout.write("controlled-language scanner self-check failed\n");
    process.exit(1);
  }
  const files: string[] = [];
  for (const root of SOURCE_ROOTS) {
    const dir = path.join(ROOT, root);
    if (fs.existsSync(dir)) walk(dir, files);
  }
  const violations: Violation[] = [];
  for (const f of files) violations.push(...checkFile(f));

  const tsc = spawnSync("tsc", ["-p", path.join(ROOT, "tsconfig.json")], { encoding: "utf8", cwd: ROOT });
  const tscOk = tsc.status === 0;
  if (!tscOk) process.stdout.write(tsc.stdout + tsc.stderr);

  const tsFiles = files.filter((f) => f.endsWith(".ts"));
  let lines = 0;
  for (const f of tsFiles) lines += fs.readFileSync(f, "utf8").split("\n").length;
  process.stdout.write(`controlled TypeScript\n  files      ${tsFiles.length}\n  lines      ${lines}\n  settings   strict · noUncheckedIndexedAccess · noImplicitOverride · noEmit\n  imports    ${[...ALLOWED_MODULES].join(", ")}\n  typecheck  ${tscOk ? "clean" : "FAILED"}\n`);
  if (violations.length) {
    for (const v of violations.slice(0, 40)) process.stdout.write(`  ${v.file}:${v.line}  ${v.rule}  ${v.text}\n`);
    process.stdout.write(`${violations.length} controlled-language violation(s)\n`);
    process.exit(1);
  }
  process.stdout.write("  subset     clean\n");
}

main();
