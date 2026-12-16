// Values of the ORDAXIS machine.
//
// Six shapes, no more: unit, boolean, arbitrary-precision integer, text,
// unbounded list, and record (a finite map from text keys to values). Equality
// is structural, so a record can be compared, stored, printed and hashed like
// any other value. There is still no null, no float and no reference.

import { createHash } from "node:crypto";

export interface RecordValue {
  [key: string]: Value;
}

export type Value = null | boolean | bigint | string | Value[] | RecordValue;

export function isRecordValue(v: Value): v is RecordValue {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

export function recordOf(entries: [string, Value][]): RecordValue {
  const r: RecordValue = Object.create(null) as RecordValue;
  for (const [k, v] of entries) r[k] = v;
  return r;
}

/** A JSON literal as authored in a graph, decoded into a value. */
export function valueOfLiteral(raw: unknown): Value {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "boolean") return raw;
  if (typeof raw === "number") {
    if (!Number.isInteger(raw)) throw new Error("integer literals must be whole numbers");
    if (!Number.isSafeInteger(raw)) throw new Error(`integer literal ${raw} loses precision`);
    return BigInt(raw);
  }
  if (typeof raw === "string") return raw;
  if (typeof raw === "bigint") return raw;
  if (Array.isArray(raw)) return raw.map(valueOfLiteral);
  if (typeof raw === "object") {
    const o = raw as Record<string, unknown>;
    const keys = Object.keys(o);
    // `{"$int": "…"}` is the transport form of an integer outside 2^53.
    if (keys.length === 1 && keys[0] === "$int" && typeof o.$int === "string" && /^-?\d+$/.test(o.$int)) {
      return BigInt(o.$int);
    }
    const rec: RecordValue = Object.create(null) as RecordValue;
    for (const k of keys) {
      if (o[k] === undefined) continue;
      rec[k] = valueOfLiteral(o[k]);
    }
    return rec;
  }
  throw new Error("not a value literal: " + JSON.stringify(raw));
}

/** The JSON-safe transport form of a value (big ints outside 2^53 are tagged). */
export function encodeValue(v: Value): unknown {
  if (v === null || typeof v === "boolean" || typeof v === "string") return v;
  if (typeof v === "bigint") {
    const n = Number(v);
    return Number.isSafeInteger(n) ? n : { $int: v.toString() };
  }
  if (Array.isArray(v)) return v.map(encodeValue);
  // Canonical key order: structurally equal records always encode identically,
  // so `json/stringify` never depends on construction history.
  const out: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  for (const k of Object.keys(v).sort()) out[k] = encodeValue((v as RecordValue)[k] as Value);
  return out;
}

export function eqValue(a: Value, b: Value): boolean {
  if (a === null || b === null) return a === b;
  if (typeof a === "bigint" || typeof b === "bigint") return typeof a === typeof b && a === b;
  if (typeof a !== typeof b) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => eqValue(x, b[i] as Value));
  }
  if (typeof a === "object") {
    const ra = a as RecordValue;
    const rb = b as RecordValue;
    const ka = Object.keys(ra).sort();
    const kb = Object.keys(rb).sort();
    if (ka.length !== kb.length) return false;
    for (let i = 0; i < ka.length; i++) {
      if (ka[i] !== kb[i]) return false;
      if (!eqValue(ra[ka[i] as string] as Value, rb[kb[i] as string] as Value)) return false;
    }
    return true;
  }
  return a === b;
}

/** Human-facing text, used by `print` and output panes. */
export function show(v: Value): string {
  if (v === null) return "·";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "string") return v;
  if (Array.isArray(v)) return "[" + v.map(repr).join(" ") + "]";
  const parts = Object.keys(v)
    .sort()
    .map((k) => k + ": " + repr((v as RecordValue)[k] as Value));
  return "{" + parts.join(", ") + "}";
}

/** Precise text for inspectors: strings quoted, lists and records delimited. */
export function repr(v: Value): string {
  if (v === null) return "·";
  if (typeof v === "boolean") return v ? "true" : "false";
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "string") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(repr).join(" ") + "]";
  const parts = Object.keys(v)
    .sort()
    .map((k) => JSON.stringify(k) + ": " + repr((v as RecordValue)[k] as Value));
  return "{" + parts.join(", ") + "}";
}

export function isValue(x: unknown): x is Value {
  if (x === null || x === undefined) return true;
  if (typeof x === "boolean" || typeof x === "string" || typeof x === "bigint") return true;
  if (typeof x === "number") return Number.isInteger(x);
  if (Array.isArray(x)) return x.every(isValue);
  if (typeof x === "object") {
    const o = x as Record<string, unknown>;
    return Object.keys(o).every((k) => isValue(o[k]));
  }
  return false;
}

/** Deterministic JSON: object keys sorted, no insignificant whitespace. */
export function canonicalJson(x: unknown): string {
  if (x === null || x === undefined) return "null";
  if (typeof x === "number") return Number.isFinite(x) ? JSON.stringify(x) : "null";
  if (typeof x === "bigint") return x.toString();
  if (typeof x === "boolean" || typeof x === "string") return JSON.stringify(x);
  if (Array.isArray(x)) return "[" + x.map(canonicalJson).join(",") + "]";
  if (typeof x === "object") {
    const o = x as Record<string, unknown>;
    const keys = Object.keys(o).filter((k) => o[k] !== undefined).sort();
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(o[k])).join(",") + "}";
  }
  return "null";
}

export function hashOf(x: unknown): string {
  return createHash("sha256").update(canonicalJson(x)).digest("hex");
}
