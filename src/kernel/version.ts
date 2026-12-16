// Single source of the product version.
//
// `package.json` is authoritative for the release number and the bundled
// `docs/ORDAXIS_PRODUCT_SPEC_V*.txt` file is authoritative for the baseline
// specification version. Every runtime surface (CLI, HTTP, MCP, model and
// self-description) reads them through this module instead of repeating strings.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function rootDir(): string {
  return path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
}

function readPackageVersion(): string {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(rootDir(), "package.json"), "utf8")) as { version?: unknown };
    if (typeof raw.version === "string" && /^\d+\.\d+\.\d+$/.test(raw.version)) return raw.version;
  } catch {
    /* fall back to the baseline below */
  }
  return "5.4.2";
}

function numericVersion(v: string): number[] {
  return v.split(".").map((x) => Number(x) || 0);
}

function newer(a: string, b: string): boolean {
  const pa = numericVersion(a);
  const pb = numericVersion(b);
  for (let i = 0; i < Math.max(pa.length, pb.length, 3); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0;
  }
  return false;
}

function readSpec(): { version: string; file: string } {
  try {
    const docs = path.join(rootDir(), "docs");
    let best = "";
    let file = "";
    for (const f of fs.readdirSync(docs)) {
      const m = /^ORDAXIS_PRODUCT_SPEC_V(\d+\.\d+\.\d+)_EN\.txt$/.exec(f);
      if (!m) continue;
      const v = m[1] as string;
      if (!best || newer(v, best)) {
        best = v;
        file = f;
      }
    }
    if (best) return { version: "V" + best, file };
  } catch {
    /* fall back below */
  }
  return { version: "V5.4.2", file: "ORDAXIS_PRODUCT_SPEC_V5.4.2_EN.txt" };
}

export const VERSION = readPackageVersion();
const spec = readSpec();
export const SPEC_VERSION = spec.version;
export const SPEC_FILE = spec.file;
