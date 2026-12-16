// The operator registry: every computation an icon may name.
//
// An operator is a mathematical signature plus a total (or faulting) meaning.
// Programs never contain source text; an action icon names an operator and
// binds its parameters to expressions. That is why the graph cannot hide a
// second, textual semantics.

import fs from "node:fs";
import path from "node:path";
import { encodeValue, eqValue, isRecordValue, recordOf, repr, valueOfLiteral, type RecordValue, type Value } from "./value.ts";
import { parseTy, showTy, type Ty } from "./types.ts";
import { programHash, type Program } from "./ir.ts";
import { allowedBy, fetchAllowed, netResult, normalizeEntry, normalizeSeedUrl, seedUrlFor } from "./net.ts";
import { htmlLinks, htmlText, htmlTitle } from "./html.ts";

export interface OpParam {
  name: string;
  ty: string;
}

export interface OpDef {
  name: string;
  cat: "core" | "int" | "text" | "list" | "sys" | "net" | "host";
  kind: "pure" | "effect";
  params: OpParam[];
  result: string;
  doc: { en: string; zh: string };
  law: string;
  eval?: (args: Value[], ctx: EvalCtx) => Value;
  effect?: (args: Value[], ctx: EvalCtx) => Value;
}

export interface EvalCtx {
  program: Program;
  unit: string;
  revision: number;
  dataDir?: string;
  live: {
    units: string[];
    ops: string[];
    rules: string[];
    machine: string[];
    methods: string[];
    values: string[];
    kinds: string[];
    spec: string[];
  };
}

export class Fault extends Error {
  code: string;
  en: string;
  zh: string;
  constructor(code: string, en: string, zh: string) {
    super(en);
    this.code = code;
    this.en = en;
    this.zh = zh;
  }
}

export function fault(code: string, en: string, zh: string): never {
  throw new Fault(code, en, zh);
}

function p(name: string, ty: string): OpParam {
  return { name, ty };
}

const D = {
  eq: { en: "structural equality of two values of one type", zh: "同类型两个值的结构相等" },
  add: { en: "integer addition", zh: "整数加法" },
  sub: { en: "integer subtraction", zh: "整数减法" },
  mul: { en: "integer multiplication", zh: "整数乘法" },
  div: { en: "integer division, truncated toward zero", zh: "整数除法，向零截断" },
  mod: { en: "integer remainder (sign of the dividend)", zh: "整数取余（符号随被除数）" },
  pow: { en: "integer exponentiation, exponent ≥ 0", zh: "整数幂，指数 ≥ 0" },
  neg: { en: "integer negation", zh: "整数取负" },
  abs: { en: "absolute value", zh: "绝对值" },
  min: { en: "smaller of two integers", zh: "两个整数中的较小者" },
  max: { en: "larger of two integers", zh: "两个整数中的较大者" },
  cmp: { en: "integer comparison", zh: "整数比较" },
  ofText: { en: "read a decimal integer from text", zh: "从文本读入十进制整数" },
  ofInt: { en: "write an integer as decimal text", zh: "把整数写成十进制文本" },
  concat: { en: "concatenate two texts", zh: "拼接两段文本" },
  tlen: { en: "number of characters", zh: "字符数" },
  slice: { en: "sub-text between two positions", zh: "两个位置之间的子文本" },
  contains: { en: "does the text contain the fragment", zh: "文本是否包含片段" },
  split: { en: "split text at every occurrence of a separator", zh: "按分隔符切分文本" },
  join: { en: "join texts with a separator", zh: "用分隔符连接文本" },
  llen: { en: "number of elements", zh: "元素个数" },
  get: { en: "element at an index (0-based)", zh: "指定下标的元素（从 0 开始）" },
  set: { en: "replace one element, producing a new list", zh: "替换一个元素，产生新列表" },
  push: { en: "append one element, producing a new list", zh: "追加一个元素，产生新列表" },
  lslice: { en: "contiguous sub-list", zh: "连续子列表" },
  lconcat: { en: "concatenate two lists", zh: "拼接两个列表" },
  not: { en: "boolean negation", zh: "布尔取反" },
  and: { en: "boolean conjunction", zh: "布尔合取" },
  or: { en: "boolean disjunction", zh: "布尔析取" },
  units: { en: "the units of the running program", zh: "正在运行的程序的过程名" },
  ops: { en: "every operator in the live registry", zh: "实时注册表中的全部算子" },
  rules: { en: "every well-formedness rule the checker applies", zh: "检查器应用的全部良构规则" },
  machine: { en: "the steps of the live machine cycle", zh: "实时机器周期的各个步骤" },
  methods: { en: "every method of the shared dispatcher", zh: "共享调度器的全部方法" },
  pash: { en: "identity (hash) of the running program revision", zh: "正在运行的程序版本的标识（哈希）" },
  rev: { en: "revision number of the running program", zh: "正在运行的程序版本号" },
  setv: { en: "bind a name to a value", zh: "把名字绑定到一个值" },
  print: { en: "append a line to the run output", zh: "向运行输出追加一行" },
  write: { en: "append text to the run output without a newline", zh: "向运行输出追加文本（不换行）" },
  assert: { en: "stop the run unless the condition holds", zh: "条件不成立时停止运行" },
  patch: { en: "apply validated graph edits to the live program", zh: "对实时程序应用经过校验的图编辑" },
  note: { en: "record a note in the run trace", zh: "在运行轨迹中记录一条注释" },
} as const;

const OPS: OpDef[] = [
  { name: "core/eq", cat: "core", kind: "pure", params: [p("left", "a"), p("right", "a")], result: "Bool", doc: D.eq, law: "⟦eq⟧(a,b) ⇔ a ≡ b", eval: (a) => eqValue(a[0] as Value, a[1] as Value) },
  { name: "core/not", cat: "core", kind: "pure", params: [p("value", "Bool")], result: "Bool", doc: D.not, law: "¬b", eval: (a) => !(a[0] as boolean) },
  { name: "core/and", cat: "core", kind: "pure", params: [p("left", "Bool"), p("right", "Bool")], result: "Bool", doc: D.and, law: "a ∧ b", eval: (a) => (a[0] as boolean) && (a[1] as boolean) },
  { name: "core/or", cat: "core", kind: "pure", params: [p("left", "Bool"), p("right", "Bool")], result: "Bool", doc: D.or, law: "a ∨ b", eval: (a) => (a[0] as boolean) || (a[1] as boolean) },

  { name: "int/add", cat: "int", kind: "pure", params: [p("left", "Int"), p("right", "Int")], result: "Int", doc: D.add, law: "n + m", eval: (a) => {
      const x = a[0] as bigint; const y = a[1] as bigint;
      guardIntBits(Math.max(bitLen(x), bitLen(y)) + 1);
      return x + y;
    } },
  { name: "int/sub", cat: "int", kind: "pure", params: [p("left", "Int"), p("right", "Int")], result: "Int", doc: D.sub, law: "n − m", eval: (a) => {
      const x = a[0] as bigint; const y = a[1] as bigint;
      guardIntBits(Math.max(bitLen(x), bitLen(y)) + 1);
      return x - y;
    } },
  { name: "int/mul", cat: "int", kind: "pure", params: [p("left", "Int"), p("right", "Int")], result: "Int", doc: D.mul, law: "n × m", eval: (a) => {
      const x = a[0] as bigint; const y = a[1] as bigint;
      if (x === 0n || y === 0n) return 0n;
      guardIntBits(bitLen(x) + bitLen(y));
      return x * y;
    } },
  { name: "int/div", cat: "int", kind: "pure", params: [p("left", "Int"), p("right", "Int")], result: "Int", doc: D.div, law: "n ÷ m  (m ≠ 0)", eval: (a) => divInt(a[0] as bigint, a[1] as bigint) },
  { name: "int/mod", cat: "int", kind: "pure", params: [p("left", "Int"), p("right", "Int")], result: "Int", doc: D.mod, law: "n mod m  (m ≠ 0)", eval: (a) => modInt(a[0] as bigint, a[1] as bigint) },
  { name: "int/pow", cat: "int", kind: "pure", params: [p("base", "Int"), p("exponent", "Int")], result: "Int", doc: D.pow, law: "nᵐ  (m ≥ 0)", eval: (a) => powInt(a[0] as bigint, a[1] as bigint) },
  { name: "int/neg", cat: "int", kind: "pure", params: [p("value", "Int")], result: "Int", doc: D.neg, law: "−n", eval: (a) => -(a[0] as bigint) },
  { name: "int/abs", cat: "int", kind: "pure", params: [p("value", "Int")], result: "Int", doc: D.abs, law: "|n|", eval: (a) => { const n = a[0] as bigint; return n < 0n ? -n : n; } },
  { name: "int/min", cat: "int", kind: "pure", params: [p("left", "Int"), p("right", "Int")], result: "Int", doc: D.min, law: "min(n,m)", eval: (a) => ((a[0] as bigint) < (a[1] as bigint) ? a[0] : a[1]) as bigint },
  { name: "int/max", cat: "int", kind: "pure", params: [p("left", "Int"), p("right", "Int")], result: "Int", doc: D.max, law: "max(n,m)", eval: (a) => ((a[0] as bigint) > (a[1] as bigint) ? a[0] : a[1]) as bigint },
  { name: "int/lt", cat: "int", kind: "pure", params: [p("left", "Int"), p("right", "Int")], result: "Bool", doc: D.cmp, law: "n < m", eval: (a) => (a[0] as bigint) < (a[1] as bigint) },
  { name: "int/le", cat: "int", kind: "pure", params: [p("left", "Int"), p("right", "Int")], result: "Bool", doc: D.cmp, law: "n ≤ m", eval: (a) => (a[0] as bigint) <= (a[1] as bigint) },
  { name: "int/gt", cat: "int", kind: "pure", params: [p("left", "Int"), p("right", "Int")], result: "Bool", doc: D.cmp, law: "n > m", eval: (a) => (a[0] as bigint) > (a[1] as bigint) },
  { name: "int/ge", cat: "int", kind: "pure", params: [p("left", "Int"), p("right", "Int")], result: "Bool", doc: D.cmp, law: "n ≥ m", eval: (a) => (a[0] as bigint) >= (a[1] as bigint) },
  { name: "int/of-text", cat: "int", kind: "pure", params: [p("text", "Text")], result: "Int", doc: D.ofText, law: "ℤ(text)", eval: (a) => {
      const s = (a[0] as string).trim();
      if (!/^[+-]?\d+$/.test(s)) fault("E-INT-TEXT", `not an integer: ${JSON.stringify(s)}`, `不是整数：${JSON.stringify(s)}`);
      guardIntBits(Math.ceil(s.replace(/^[+-]/, "").length * 3.322) + 1);
      return BigInt(s);
    } },

  { name: "text/of-int", cat: "text", kind: "pure", params: [p("value", "Int")], result: "Text", doc: D.ofInt, law: "str(n)", eval: (a) => (a[0] as bigint).toString() },
  { name: "text/concat", cat: "text", kind: "pure", params: [p("left", "Text"), p("right", "Text")], result: "Text", doc: D.concat, law: "s ⧺ t", eval: (a) => {
      const s = a[0] as string; const t = a[1] as string;
      guardTextBytes(Buffer.byteLength(s) + Buffer.byteLength(t));
      return s + t;
    } },
  { name: "text/len", cat: "text", kind: "pure", params: [p("text", "Text")], result: "Int", doc: D.tlen, law: "|s|", eval: (a) => BigInt(Array.from(a[0] as string).length) },
  { name: "text/slice", cat: "text", kind: "pure", params: [p("text", "Text"), p("start", "Int"), p("end", "Int")], result: "Text", doc: D.slice, law: "s[start:end]", eval: (a) => {
      const chars = Array.from(a[0] as string);
      const [lo, hi] = clampRange(chars.length, a[1] as bigint, a[2] as bigint);
      return chars.slice(lo, hi).join("");
    } },
  { name: "text/contains", cat: "text", kind: "pure", params: [p("text", "Text"), p("fragment", "Text")], result: "Bool", doc: D.contains, law: "fragment ∈ s", eval: (a) => (a[0] as string).includes(a[1] as string) },
  { name: "text/split", cat: "text", kind: "pure", params: [p("text", "Text"), p("separator", "Text")], result: "List Text", doc: D.split, law: "split(s, sep)", eval: (a) => {
      const s = a[0] as string;
      const sep = a[1] as string;
      guardTextBytes(Buffer.byteLength(s));
      if (sep === "") guardListLength(Array.from(s).length);
      else {
        let count = 1;
        let at = 0;
        while (true) {
          const next = s.indexOf(sep, at);
          if (next < 0) break;
          count += 1;
          guardListLength(count);
          at = next + sep.length;
        }
      }
      return (sep === "" ? Array.from(s) : s.split(sep)) as Value[];
    } },
  { name: "text/join", cat: "text", kind: "pure", params: [p("parts", "List Text"), p("separator", "Text")], result: "Text", doc: D.join, law: "join(xs, sep)", eval: (a) => {
      const parts = a[0] as Value[];
      const sep = a[1] as string;
      guardListLength(parts.length);
      let bytes = Math.max(0, parts.length - 1) * Buffer.byteLength(sep);
      for (const x of parts) {
        if (typeof x !== "string") fault("E-TYPE", "join expects List Text", "join 需要 List Text");
        bytes += Buffer.byteLength(x);
        guardTextBytes(bytes);
      }
      return (parts as string[]).join(sep);
    } },

  { name: "list/len", cat: "list", kind: "pure", params: [p("items", "List a")], result: "Int", doc: D.llen, law: "|xs|", eval: (a) => BigInt((a[0] as Value[]).length) },
  { name: "list/get", cat: "list", kind: "pure", params: [p("items", "List a"), p("index", "Int")], result: "a", doc: D.get, law: "xs[i]  (0 ≤ i < |xs|)", eval: (a) => {
      const xs = a[0] as Value[];
      const i = Number(a[1] as bigint);
      if (!Number.isSafeInteger(i) || i < 0 || i >= xs.length) fault("E-INDEX", `index ${String(a[1])} outside 0..${xs.length - 1}`, `下标 ${String(a[1])} 超出 0..${xs.length - 1}`);
      return xs[i] as Value;
    } },
  { name: "list/set", cat: "list", kind: "pure", params: [p("items", "List a"), p("index", "Int"), p("value", "a")], result: "List a", doc: D.set, law: "xs[i ↦ v]", eval: (a) => {
      const xs = (a[0] as Value[]).slice();
      const i = Number(a[1] as bigint);
      if (!Number.isSafeInteger(i) || i < 0 || i >= xs.length) fault("E-INDEX", `index ${String(a[1])} outside 0..${xs.length - 1}`, `下标 ${String(a[1])} 超出 0..${xs.length - 1}`);
      xs[i] = a[2] as Value;
      return xs;
    } },
  { name: "list/push", cat: "list", kind: "pure", params: [p("items", "List a"), p("value", "a")], result: "List a", doc: D.push, law: "xs ⧺ [v]", eval: (a) => {
      const xs = a[0] as Value[];
      guardListLength(xs.length + 1);
      return xs.concat([a[1] as Value]);
    } },
  { name: "list/slice", cat: "list", kind: "pure", params: [p("items", "List a"), p("start", "Int"), p("end", "Int")], result: "List a", doc: D.lslice, law: "xs[start:end]", eval: (a) => {
      const xs = a[0] as Value[];
      const [lo, hi] = clampRange(xs.length, a[1] as bigint, a[2] as bigint);
      return xs.slice(lo, hi);
    } },
  { name: "list/concat", cat: "list", kind: "pure", params: [p("left", "List a"), p("right", "List a")], result: "List a", doc: D.lconcat, law: "xs ⧺ ys", eval: (a) => {
      const xs = a[0] as Value[]; const ys = a[1] as Value[];
      guardListLength(xs.length + ys.length);
      return xs.concat(ys);
    } },

  { name: "sys/units", cat: "sys", kind: "pure", params: [], result: "List Text", doc: D.units, law: "units(P)", eval: (_a, c) => c.program.units.map((u) => u.id) },
  { name: "sys/ops", cat: "sys", kind: "pure", params: [], result: "List Text", doc: D.ops, law: "registry", eval: (_a, c) => c.live.ops.slice() },
  { name: "sys/rules", cat: "sys", kind: "pure", params: [], result: "List Text", doc: D.rules, law: "rules", eval: (_a, c) => c.live.rules.slice() },
  { name: "sys/machine", cat: "sys", kind: "pure", params: [], result: "List Text", doc: D.machine, law: "cycle", eval: (_a, c) => c.live.machine.slice() },
  { name: "sys/methods", cat: "sys", kind: "pure", params: [], result: "List Text", doc: D.methods, law: "dispatcher", eval: (_a, c) => c.live.methods.slice() },
  { name: "sys/values", cat: "sys", kind: "pure", params: [], result: "List Text", doc: { en: "the six value shapes of the machine and their descriptions", zh: "机器的六种值形态及其说明" }, law: "V", eval: (_a, c) => c.live.values.slice() },
  { name: "sys/kinds", cat: "sys", kind: "pure", params: [], result: "List Text", doc: { en: "the nine node kinds, their ports and descriptions", zh: "九种节点、它们的端口与说明" }, law: "K", eval: (_a, c) => c.live.kinds.slice() },
  { name: "sys/spec", cat: "sys", kind: "pure", params: [], result: "List Text", doc: { en: "the specification characteristics and V5.4.2 mission notes", zh: "规范特征与 V5.4.2 使命说明" }, law: "spec", eval: (_a, c) => c.live.spec.slice() },
  { name: "sys/program-hash", cat: "sys", kind: "pure", params: [], result: "Text", doc: D.pash, law: "hash(P)", eval: (_a, c) => programHash(c.program) },
  { name: "sys/revision", cat: "sys", kind: "pure", params: [], result: "Int", doc: D.rev, law: "rev(P)", eval: (_a, c) => BigInt(c.revision) },

  { name: "core/show", cat: "core", kind: "pure", params: [p("value", "Any")], result: "Text", doc: { en: "ORDAXIS notation for any value", zh: "任意值的 ORDAXIS 记法" }, law: "repr(v)", eval: (a) => repr(a[0] as Value) },

  { name: "core/get", cat: "core", kind: "pure", params: [p("record", "Record"), p("key", "Text"), p("default", "Any")], result: "Any", doc: { en: "look up a key in a record, with a default", zh: "在记录中查找键，找不到时返回默认值" }, law: "r[k] ?? d", eval: (a) => {
      const r = asRecord(a[0]);
      const k = a[1] as string;
      return Object.prototype.hasOwnProperty.call(r, k) ? (r[k] as Value) : (a[2] as Value);
    } },
  { name: "core/set-key", cat: "core", kind: "pure", params: [p("record", "Record"), p("key", "Text"), p("value", "Any")], result: "Record", doc: { en: "return a copy of a record with one key set", zh: "返回设置了一个键的记录副本" }, law: "r[k ↦ v]", eval: (a) => {
      const r = asRecord(a[0]);
      const out: RecordValue = recordOf(Object.entries(r) as [string, Value][]);
      out[a[1] as string] = a[2] as Value;
      return out;
    } },
  { name: "core/keys", cat: "core", kind: "pure", params: [p("record", "Record")], result: "List Text", doc: { en: "the keys of a record, sorted", zh: "记录的键，已排序" }, law: "keys(r)", eval: (a) => Object.keys(asRecord(a[0])).sort() },
  { name: "core/has", cat: "core", kind: "pure", params: [p("record", "Record"), p("key", "Text")], result: "Bool", doc: { en: "does the record have this key", zh: "记录是否含有该键" }, law: "k ∈ keys(r)", eval: (a) => Object.prototype.hasOwnProperty.call(asRecord(a[0]), a[1] as string) },
  { name: "core/merge", cat: "core", kind: "pure", params: [p("left", "Record"), p("right", "Record")], result: "Record", doc: { en: "shallow merge; the right record wins", zh: "浅合并；右侧记录优先" }, law: "l ⊕ r", eval: (a) => {
      const l = asRecord(a[0]);
      const r = asRecord(a[1]);
      const out: RecordValue = recordOf(Object.entries(l) as [string, Value][]);
      for (const [k, v] of Object.entries(r)) out[k] = v as Value;
      return out;
    } },

  { name: "json/parse", cat: "core", kind: "pure", params: [p("text", "Text")], result: "Any", doc: { en: "parse JSON exactly (integers keep full precision; {\"$int\":\"…\"} decodes to Int)", zh: "精确解析 JSON（整数保持完整精度；{\"$int\":\"…\"} 还原为 Int）" }, law: "parse(s)", eval: (a) => {
      try {
        return parseJsonExact(a[0] as string);
      } catch (e) {
        if (e instanceof JsonError) fault(e.code, e.message, `JSON 无效：${e.message}`);
        fault("E-JSON", "invalid JSON", "JSON 无效");
      }
    } },
  { name: "json/stringify", cat: "core", kind: "pure", params: [p("value", "Any")], result: "Text", doc: { en: "canonical compact JSON for any value (object keys sorted)", zh: "任意值的规范紧凑 JSON（对象键已排序）" }, law: "json(v)", eval: (a) => {
      ensureValueBudget(a[0] as Value);
      const s = JSON.stringify(encodeValue(a[0] as Value));
      guardTextBytes(Buffer.byteLength(s));
      return s;
    } },

  { name: "text/lower", cat: "text", kind: "pure", params: [p("text", "Text")], result: "Text", doc: { en: "lower-case text", zh: "转为小写" }, law: "lower(s)", eval: (a) => (a[0] as string).toLowerCase() },
  { name: "text/trim", cat: "text", kind: "pure", params: [p("text", "Text")], result: "Text", doc: { en: "remove surrounding whitespace", zh: "去掉两端空白" }, law: "trim(s)", eval: (a) => (a[0] as string).trim() },
  { name: "text/replace", cat: "text", kind: "pure", params: [p("text", "Text"), p("from", "Text"), p("to", "Text")], result: "Text", doc: { en: "replace every occurrence", zh: "替换所有出现" }, law: "s[f ↦ t]", eval: (a) => {
      const from = a[1] as string;
      const text = a[0] as string;
      const to = a[2] as string;
      if (from === "") return text;
      let count = 0;
      let at = 0;
      while (true) {
        const next = text.indexOf(from, at);
        if (next < 0) break;
        count += 1;
        if (count > VALUE_LIMITS.listItems) fault("E-BUDGET", "too many replacements in one step", "单步替换次数过多");
        at = next + from.length;
      }
      const estimated = Buffer.byteLength(text) + count * (Buffer.byteLength(to) - Buffer.byteLength(from));
      guardTextBytes(Math.max(0, estimated));
      return text.split(from).join(to);
    } },
  { name: "text/index-of", cat: "text", kind: "pure", params: [p("text", "Text"), p("fragment", "Text")], result: "Int", doc: { en: "first index of a fragment, or -1 (code points)", zh: "片段首次出现的下标，若无则为 -1（按码点）" }, law: "index(s, f)", eval: (a) => {
      const idx = (a[0] as string).indexOf(a[1] as string);
      return BigInt(idx < 0 ? -1 : Array.from((a[0] as string).slice(0, idx)).length);
    } },
  { name: "text/starts-with", cat: "text", kind: "pure", params: [p("text", "Text"), p("prefix", "Text")], result: "Bool", doc: { en: "does the text start with the prefix", zh: "文本是否以该前缀开始" }, law: "s ↾ p", eval: (a) => (a[0] as string).startsWith(a[1] as string) },
  { name: "text/ends-with", cat: "text", kind: "pure", params: [p("text", "Text"), p("suffix", "Text")], result: "Bool", doc: { en: "does the text end with the suffix", zh: "文本是否以该后缀结束" }, law: "s ↿ p", eval: (a) => (a[0] as string).endsWith(a[1] as string) },
  { name: "text/words", cat: "text", kind: "pure", params: [p("text", "Text")], result: "List Text", doc: { en: "lower-case word tokens", zh: "小写词元" }, law: "words(s)", eval: (a) => (a[0] as string).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((x) => x.length > 0) as Value[] },
  { name: "text/lines", cat: "text", kind: "pure", params: [p("text", "Text")], result: "List Text", doc: { en: "split text into lines", zh: "按行切分文本" }, law: "lines(s)", eval: (a) => (a[0] as string).split(/\r?\n/) as Value[] },

  { name: "list/contains", cat: "list", kind: "pure", params: [p("items", "List a"), p("value", "a")], result: "Bool", doc: { en: "does the list contain this value", zh: "列表是否含有该值" }, law: "v ∈ xs", eval: (a) => (a[0] as Value[]).some((x) => eqValue(x, a[1] as Value)) },

  { name: "net/allowed", cat: "net", kind: "pure", params: [p("url", "Text"), p("allowed", "List Text")], result: "Bool", doc: { en: "is this URL on the whitelist", zh: "该网址是否在白名单中" }, law: "host(u) ∈ W", eval: (a) => allowedTextList(a[1]) && allowedUrl(a[0] as string, a[1] as Value[]) },
  { name: "net/normalize-host", cat: "net", kind: "pure", params: [p("entry", "Text")], result: "Text", doc: { en: "normalise a whitelist entry to host[:port]", zh: "把白名单条目规范化为 主机[:端口]" }, law: "host(e)", eval: (a) => normalizeEntry(a[0] as string) },
  { name: "net/seed-url", cat: "net", kind: "pure", params: [p("entry", "Text")], result: "Text", doc: { en: "the starting URL for a whitelisted host (http for local hosts)", zh: "白名单主机的起始网址（本机主机用 http）" }, law: "seed(e)", eval: (a) => seedUrlFor(a[0] as string) },
  { name: "net/normalize-seed", cat: "net", kind: "pure", params: [p("entry", "Text")], result: "Text", doc: { en: "normalise a seed URL (drop credentials/query/fragment)", zh: "规范化起始网址（去掉凭据、查询与片段）" }, law: "seedUrl(e)", eval: (a) => normalizeSeedUrl(a[0] as string) },
  { name: "html/title", cat: "net", kind: "pure", params: [p("html", "Text")], result: "Text", doc: { en: "the document title", zh: "文档标题" }, law: "title(h)", eval: (a) => htmlTitle(a[0] as string) },
  { name: "html/text", cat: "net", kind: "pure", params: [p("html", "Text")], result: "Text", doc: { en: "visible text of an HTML document", zh: "HTML 文档的可见文本" }, law: "text(h)", eval: (a) => htmlText(a[0] as string) },
  { name: "html/links", cat: "net", kind: "pure", params: [p("base", "Text"), p("html", "Text")], result: "List Text", doc: { en: "absolute links in an HTML document", zh: "HTML 文档中的绝对链接" }, law: "links(base, h)", eval: (a) => htmlLinks(a[0] as string, a[1] as string) as Value[] },

  { name: "host/save", cat: "host", kind: "effect", params: [p("name", "Text"), p("value", "Any")], result: "Unit", doc: { en: "persist a value in the workspace data directory", zh: "把值持久化到工作区数据目录" }, law: "store[name] ← v", effect: (a, c) => {
      saveHost(c, a[0] as string, a[1] as Value);
      return null;
    } },
  { name: "host/load", cat: "host", kind: "effect", params: [p("name", "Text"), p("default", "Any")], result: "Any", doc: { en: "load a persisted value, or a default", zh: "读取持久化的值，或默认值" }, law: "store[name] ?? d", effect: (a, c) => loadHost(c, a[0] as string, a[1] as Value) },
  { name: "net/get", cat: "net", kind: "effect", params: [p("url", "Text"), p("allowed", "List Text")], result: "Record", doc: { en: "fetch one page, enforcing the whitelist on every hop", zh: "抓取一个页面，并在每一跳执行白名单" }, law: "GET u  (u ∈ W)", effect: (a) => {
      const allowed = a[1] as Value[];
      if (!allowedTextList(allowed)) fault("E-WHITELIST", "the whitelist must be a list of hosts", "白名单必须是主机列表");
      return netResult(fetchAllowed(a[0] as string, allowed as string[]));
    } },

  { name: "core/set", cat: "core", kind: "effect", params: [p("value", "a")], result: "a", doc: D.setv, law: "x ← v" },
  { name: "core/print", cat: "core", kind: "effect", params: [p("value", "Any")], result: "Unit", doc: D.print, law: "emit(v)" },
  { name: "core/write", cat: "core", kind: "effect", params: [p("text", "Text")], result: "Unit", doc: D.write, law: "emit(s)" },
  { name: "core/assert", cat: "core", kind: "effect", params: [p("ok", "Bool"), p("message", "Text")], result: "Unit", doc: D.assert, law: "ok ∨ abort" },
  { name: "sys/patch", cat: "sys", kind: "effect", params: [p("ops", "Any")], result: "Int", doc: D.patch, law: "P′ = apply(P, Δ)" },
  { name: "sys/note", cat: "sys", kind: "effect", params: [p("text", "Text")], result: "Unit", doc: D.note, law: "trace ← trace ⧺ [s]" },
];

// Resource budgets: a single step cannot allocate unbounded values.
export const VALUE_LIMITS = {
  intBits: 1_000_000,
  textBytes: 1_000_000,
  listItems: 200_000,
  recordKeys: 100_000,
  nodes: 500_000,
  totalBytes: 4_000_000,
  totalBits: 4_000_000,
} as const;

export function bitLen(n: bigint): number {
  const x = n < 0n ? -n : n;
  return x === 0n ? 1 : x.toString(2).length;
}

export function guardIntBits(bits: number): void {
  if (bits > VALUE_LIMITS.intBits) fault("E-BUDGET", `integer exceeds ${VALUE_LIMITS.intBits} bits`, `整数超过 ${VALUE_LIMITS.intBits} 位`);
}

export function guardTextBytes(bytes: number): void {
  if (bytes > VALUE_LIMITS.textBytes) fault("E-BUDGET", `text exceeds ${VALUE_LIMITS.textBytes} bytes`, `文本超过 ${VALUE_LIMITS.textBytes} 字节`);
}

export function guardListLength(len: number): void {
  if (len > VALUE_LIMITS.listItems) fault("E-BUDGET", `list exceeds ${VALUE_LIMITS.listItems} items`, `列表超过 ${VALUE_LIMITS.listItems} 项`);
}

export function ensureValueBudget(v: Value): void {
  if (v === null || typeof v === "boolean") return;
  const stack: Value[] = [v];
  let nodes = 0;
  let totalBytes = 0;
  let totalBits = 0;
  while (stack.length) {
    const x = stack.pop() as Value;
    nodes += 1;
    if (nodes > VALUE_LIMITS.nodes) fault("E-BUDGET", `value exceeds ${VALUE_LIMITS.nodes} nodes`, `值超过 ${VALUE_LIMITS.nodes} 个节点`);
    if (typeof x === "bigint") {
      const bits = bitLen(x);
      guardIntBits(bits);
      totalBits += bits;
      if (totalBits > VALUE_LIMITS.totalBits) fault("E-BUDGET", "value exceeds the total integer budget", "值的整数总量超过预算");
    } else if (typeof x === "string") {
      const bytes = Buffer.byteLength(x);
      guardTextBytes(bytes);
      totalBytes += bytes;
      if (totalBytes > VALUE_LIMITS.totalBytes) fault("E-BUDGET", "value exceeds the total text budget", "值的文本总量超过预算");
    }
    else if (Array.isArray(x)) {
      guardListLength(x.length);
      for (let i = x.length - 1; i >= 0; i--) stack.push(x[i] as Value);
    } else if (x !== null && typeof x === "object") {
      const rec = x as RecordValue;
      const keys = Object.keys(rec);
      if (keys.length > VALUE_LIMITS.recordKeys) fault("E-BUDGET", `record exceeds ${VALUE_LIMITS.recordKeys} keys`, `记录超过 ${VALUE_LIMITS.recordKeys} 个键`);
      for (let i = keys.length - 1; i >= 0; i--) stack.push(rec[keys[i] as string] as Value);
    }
  }
}

const BY_NAME = new Map<string, OpDef>(OPS.map((o) => [o.name, o]));

export function opByName(name: string): OpDef | undefined {
  return BY_NAME.get(name);
}

export function allOps(): OpDef[] {
  return OPS.slice();
}

export function opNames(): string[] {
  return OPS.map((o) => o.name);
}


export function resultTy(op: OpDef): Ty {
  return parseTy(op.result);
}

export function signatureText(op: OpDef): string {
  const ps = op.params.map((x) => x.name + ": " + x.ty).join(", ");
  return `${op.name}(${ps}) → ${op.result}`;
}

export function opDoc(op: OpDef, lang: string): string {
  return lang === "zh" ? op.doc.zh : op.doc.en;
}

export function applyPure(op: OpDef, args: Value[], ctx: EvalCtx): Value {
  if (op.kind !== "pure" || !op.eval) throw new Error(op.name + " is not a pure operator");
  const out = op.eval(args, ctx);
  ensureValueBudget(out);
  return out;
}

function divInt(n: bigint, m: bigint): bigint {
  if (m === 0n) fault("E-DIV0", "division by zero", "除以零");
  return n / m;
}
function modInt(n: bigint, m: bigint): bigint {
  if (m === 0n) fault("E-DIV0", "remainder by zero", "对零取余");
  return n % m;
}
function powInt(base: bigint, exp: bigint): bigint {
  if (exp < 0n) fault("E-POW", "negative exponent", "指数为负");
  if (exp > 100000n) fault("E-BUDGET", "exponent too large for one step", "单步指数过大");
  const abs = base < 0n ? -base : base;
  if (abs > 1n && bitLen(base) * Number(exp) > VALUE_LIMITS.intBits) {
    fault("E-BUDGET", "power result would exceed the integer budget", "幂运算结果将超过整数预算");
  }
  return base ** exp;
}

function clampRange(len: number, start: bigint, end: bigint): [number, number] {
  const s = start < 0n ? 0 : Number(start);
  const e = end < 0n ? 0 : Number(end);
  const lo = Math.min(Math.max(s, 0), len);
  const hi = Math.min(Math.max(e, lo), len);
  return [lo, hi];
}

/** Describe an operator for the inspector, in one language. */
export function describeOp(op: OpDef, lang: string): Record<string, unknown> {
  return {
    name: op.name,
    cat: op.cat,
    kind: op.kind,
    signature: signatureText(op),
    params: op.params.map((x) => ({ name: x.name, ty: showTy(parseTy(x.ty)) })),
    result: showTy(resultTy(op)),
    law: op.law,
    doc: opDoc(op, lang),
  };
}


// ---------------------------------------------------------------- host helpers

function asRecord(v: Value | undefined): RecordValue {
  if (v === undefined || !isRecordValue(v)) fault("E-TYPE", "expected a record", "需要记录");
  return v;
}

class JsonError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** Exact JSON reader: integer tokens become BigInt (no 2^53 loss) and the
 *  transport form {"$int":"…"} decodes back to an Int. */
function parseJsonExact(text: string): Value {
  let i = 0;
  const n = text.length;
  const fail = (message: string, code = "E-JSON"): never => {
    throw new JsonError(code, message);
  };
  const ws = (): void => {
    while (i < n && /\s/.test(text[i] as string)) i += 1;
  };
  const parseString = (): string => {
    const start = i;
    if (text[i] !== '"') fail("expected a string");
    i += 1;
    while (i < n) {
      const c = text[i] as string;
      if (c === "\\") {
        i += 2;
        continue;
      }
      if (c === '"') {
        i += 1;
        const raw = text.slice(start, i);
        try {
          return JSON.parse(raw) as string;
        } catch {
          return fail("invalid string escape");
        }
      }
      i += 1;
    }
    return fail("unterminated string");
  };
  const parseArray = (): Value[] => {
    i += 1;
    ws();
    const out: Value[] = [];
    if (text[i] === "]") {
      i += 1;
      return out;
    }
    while (true) {
      out.push(parseValue());
      ws();
      if (text[i] === ",") {
        i += 1;
        ws();
        continue;
      }
      if (text[i] === "]") {
        i += 1;
        return out;
      }
      fail("expected , or ] in list");
    }
  };
  const parseObject = (): Value => {
    i += 1;
    ws();
    const entries: [string, Value][] = [];
    if (text[i] === "}") {
      i += 1;
      return recordOf(entries);
    }
    while (true) {
      const key = parseString();
      ws();
      if (text[i] !== ":") fail("expected : after key");
      i += 1;
      ws();
      entries.push([key, parseValue()]);
      ws();
      if (text[i] === ",") {
        i += 1;
        ws();
        continue;
      }
      if (text[i] === "}") {
        i += 1;
        break;
      }
      fail("expected , or } in record");
    }
    if (entries.length === 1 && entries[0]?.[0] === "$int" && typeof entries[0]?.[1] === "string" && /^-?\d+$/.test(entries[0]?.[1] as string)) {
      return BigInt(entries[0]?.[1] as string);
    }
    return recordOf(entries);
  };
  const parseValue = (): Value => {
    ws();
    if (i >= n) return fail("unexpected end of JSON");
    const c = text[i] as string;
    if (c === "{") return parseObject();
    if (c === "[") return parseArray();
    if (c === '"') return parseString();
    if (text.startsWith("true", i)) {
      i += 4;
      return true;
    }
    if (text.startsWith("false", i)) {
      i += 5;
      return false;
    }
    if (text.startsWith("null", i)) {
      i += 4;
      return null;
    }
    const m = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/.exec(text.slice(i));
    if (!m) return fail(`unexpected character ${JSON.stringify(c)}`);
    const token = m[0];
    i += token.length;
    if (/[.eE]/.test(token)) {
      const num = Number(token);
      if (!Number.isFinite(num) || !Number.isInteger(num)) fail("JSON floats are not values; use text", "E-JSON-FLOAT");
      if (!Number.isSafeInteger(num)) fail("JSON number loses precision", "E-JSON-FLOAT");
      return BigInt(num);
    }
    return BigInt(token);
  };
  const value = parseValue();
  ws();
  if (i !== n) fail("trailing characters after JSON value");
  return value;
}

function allowedTextList(v: Value | undefined): boolean {
  return Array.isArray(v) && v.every((x) => typeof x === "string");
}

function allowedUrl(url: string, allowed: Value[]): boolean {
  return allowedTextList(allowed) && allowedBy(url, allowed as string[]);
}

function hostFile(ctx: EvalCtx, name: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(name)) fault("E-HOST-NAME", "host storage names use letters, digits, _ and -", "宿主存储名只能包含字母、数字、_ 与 -");
  if (!ctx.dataDir) fault("E-HOST", "this host has no data directory", "该宿主没有数据目录");
  return path.join(ctx.dataDir, "host", name + ".json");
}

let hostTempSeq = 0;

function saveHost(ctx: EvalCtx, name: string, value: Value): void {
  const file = hostFile(ctx, name);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 448 });
  hostTempSeq += 1;
  const tmp = file + ".tmp-" + process.pid + "-" + hostTempSeq;
  fs.writeFileSync(tmp, JSON.stringify(encodeValue(value), null, 2) + "\n");
  try { fs.chmodSync(tmp, 384); } catch { /* best effort */ }
  fs.renameSync(tmp, file);
}

function loadHost(ctx: EvalCtx, name: string, fallback: Value): Value {
  const file = hostFile(ctx, name);
  try {
    return valueOfLiteral(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch {
    return fallback;
  }
}
