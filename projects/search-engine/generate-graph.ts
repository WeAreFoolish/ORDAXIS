// Generates the authoritative ORDAXIS graph for the whitelisted search engine.
// The generated graphs/search.ord.json is the program; this file is only a
// readable authoring/build helper and contains no runtime engine logic.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Block, Expr, Program, Unit } from "../../src/kernel/ir.ts";
import { checkProgram } from "../../src/kernel/validate.ts";
import { allOps } from "../../src/kernel/ops.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));

const lit = (v: unknown): Expr => ({ lit: v });
const vr = (name: string): Expr => ({ var: name });
const PARAM_ORDER = new Map(allOps().map((o) => [o.name, o.params.map((p) => p.name)]));
const op = (name: string, args: Record<string, Expr>): Expr => {
  const order = PARAM_ORDER.get(name);
  if (!order) throw new Error("unknown operator in generator: " + name);
  return { op: name, args: order.map((k) => {
    const v = args[k];
    if (v === undefined) throw new Error(`operator ${name} missing arg ${k}`);
    return v;
  }) };
};

const eq = (left: Expr, right: Expr): Expr => op("core/eq", { left, right });
const and = (left: Expr, right: Expr): Expr => op("core/and", { left, right });
const or = (left: Expr, right: Expr): Expr => op("core/or", { left, right });
const not = (value: Expr): Expr => op("core/not", { value });
const coreOr = or;
const add = (left: Expr, right: Expr): Expr => op("int/add", { left, right });
const sub = (left: Expr, right: Expr): Expr => op("int/sub", { left, right });
const mul = (left: Expr, right: Expr): Expr => op("int/mul", { left, right });
const div = (left: Expr, right: Expr): Expr => op("int/div", { left, right });
const imin = (left: Expr, right: Expr): Expr => op("int/min", { left, right });
const imax = (left: Expr, right: Expr): Expr => op("int/max", { left, right });
const lt = (left: Expr, right: Expr): Expr => op("int/lt", { left, right });
const le = (left: Expr, right: Expr): Expr => op("int/le", { left, right });
const gt = (left: Expr, right: Expr): Expr => op("int/gt", { left, right });
const ge = (left: Expr, right: Expr): Expr => op("int/ge", { left, right });
const ofInt = (value: Expr): Expr => op("text/of-int", { value });
const tconcat = (left: Expr, right: Expr): Expr => op("text/concat", { left, right });
const tlen = (text: Expr): Expr => op("text/len", { text });
const tslice = (text: Expr, start: Expr, end: Expr): Expr => op("text/slice", { text, start, end });
const tcontains = (text: Expr, fragment: Expr): Expr => op("text/contains", { text, fragment });
const tsplit = (text: Expr, separator: Expr): Expr => op("text/split", { text, separator });
const tlower = (text: Expr): Expr => op("text/lower", { text });
const ttrim = (text: Expr): Expr => op("text/trim", { text });
const tindex = (text: Expr, fragment: Expr): Expr => op("text/index-of", { text, fragment });
const tstarts = (text: Expr, prefix: Expr): Expr => op("text/starts-with", { text, prefix });
const tends = (text: Expr, suffix: Expr): Expr => op("text/ends-with", { text, suffix });
const twords = (text: Expr): Expr => op("text/words", { text });
const llen = (items: Expr): Expr => op("list/len", { items });
const lget = (items: Expr, index: Expr): Expr => op("list/get", { items, index });
const lpush = (items: Expr, value: Expr): Expr => op("list/push", { items, value });
const lslice = (items: Expr, start: Expr, end: Expr): Expr => op("list/slice", { items, start, end });
const lconcat = (left: Expr, right: Expr): Expr => op("list/concat", { left, right });
const lcontains = (items: Expr, value: Expr): Expr => op("list/contains", { items, value });
const rget = (record: Expr, key: string, fallback: Expr): Expr => op("core/get", { record, key: lit(key), default: fallback });
const rset = (record: Expr, key: string, value: Expr): Expr => op("core/set-key", { record, key: lit(key), value });
const allowed = (url: Expr, list: Expr): Expr => op("net/allowed", { url, allowed: list });
const normHost = (entry: Expr): Expr => op("net/normalize-host", { entry });
const seedUrl = (entry: Expr): Expr => op("net/seed-url", { entry });
const htmlTitle = (html: Expr): Expr => op("html/title", { html });
const htmlText = (html: Expr): Expr => op("html/text", { html });
const htmlLinks = (base: Expr, html: Expr): Expr => op("html/links", { base, html });
const hostSave = (name: Expr, value: Expr): Expr => op("host/save", { name, value });
const hostLoad = (name: Expr, fallback: Expr): Expr => op("host/load", { name, default: fallback });
const netGet = (url: Expr, list: Expr): Expr => op("net/get", { url, allowed: list });

const records = (fields: [string, Expr][]): Expr => fields.reduce((acc, [k, v]) => rset(acc, k, v), lit({}));
const lists = (items: Expr[]): Expr => items.reduce((acc, x) => lpush(acc, x), lit([]));
const astRule = (kind: string, arg?: Expr): Expr => (arg !== undefined ? records([["kind", lit(kind)], ["arg", arg]]) : records([["kind", lit(kind)]]));
const astBranch = (kind: string, left: Expr, right: Expr): Expr => records([["kind", lit(kind)], ["left", left], ["right", right]]);
const MATCH_ALL = astRule("matchall");
const MATCH_NONE = astRule("matchnone");
const SETTINGS_DEFAULT = lit({ whitelist: [], seeds: [], maxPages: 20, topK: 10, minQuality: 25 });

let seq = 0;
const bid = (): string => `b${++seq}`;

class Ctx {
  unit: Unit;
  body: Block[];
  constructor(unit: Unit, body?: Block[]) { this.unit = unit; this.body = body ?? unit.body; }
  push(b: Block): void { this.body.push(b); }
  set(name: string, value: Expr, en?: string): void {
    const b: Block = { k: "act", id: bid(), op: "core/set", args: { value }, into: name };
    if (en) b.note = { en, zh: en };
    this.push(b);
  }
  effect(name: string, args: Record<string, Expr>, en?: string, into?: string): void {
    const b: Block = { k: "act", id: bid(), op: name, args, ...(into ? { into } : {}) };
    if (en) b.note = { en, zh: en };
    this.push(b);
  }
  call(unit: string, args: Record<string, Expr>, into: string, en?: string): void {
    const b: Block = { k: "call", id: bid(), unit, args, into };
    if (en) b.note = { en, zh: en };
    this.push(b);
  }
  ifThen(cond: Expr, thenFn: (c: Ctx) => void, elseFn?: (c: Ctx) => void, en?: string): void {
    const thenBlocks: Block[] = [];
    const t = new Ctx(this.unit, thenBlocks);
    thenFn(t);
    const elseBlocks: Block[] = [];
    const e = new Ctx(this.unit, elseBlocks);
    if (elseFn) elseFn(e);
    const b: Block = { k: "if", id: bid(), cond, then: thenBlocks, else: elseBlocks };
    if (en) b.note = { en, zh: en };
    this.push(b);
  }
  loopWhile(cond: Expr, bodyFn: (c: Ctx) => void, en?: string): void {
    const loopBlocks: Block[] = [];
    const body = new Ctx(this.unit, loopBlocks);
    bodyFn(body);
    const b: Block = { k: "loop", id: bid(), while: cond, body: loopBlocks };
    if (en) b.note = { en, zh: en };
    this.push(b);
  }
  ret(value: Expr): void { this.push({ k: "ret", id: bid(), value }); }
}

function def(id: string, en: string, zh: string, params: { name: string; ty: string }[], result: string, fn: (c: Ctx) => void): Unit {
  const unit: Unit = { id, title: { en, zh }, params, result, body: [] };
  fn(new Ctx(unit, unit.body));
  return unit;
}

// -------------------------------------------------------------------------- config
function writeSettings(c: Ctx, wlVar: string, sdVar: string): void {
  c.set("settings", records([
    ["whitelist", vr(wlVar)],
    ["seeds", vr(sdVar)],
    ["maxPages", rget(vr("settings"), "maxPages", lit(20))],
    ["topK", rget(vr("settings"), "topK", lit(10))],
    ["minQuality", rget(vr("settings"), "minQuality", lit(25))],
  ]));
  c.effect("host/save", { name: lit("settings"), value: vr("settings") });
}

const configUnit = def("config", "whitelist settings", "白名单设置", [
  { name: "action", ty: "Text" }, { name: "entry", ty: "Text" },
], "Record", (c) => {
  c.effect("host/load", { name: lit("settings"), default: SETTINGS_DEFAULT }, undefined, "settings");
  c.set("act", tlower(vr("action")));
  c.set("host", normHost(vr("entry")));
  c.ifThen(eq(vr("act"), lit("reset")), (t) => {
    t.effect("host/save", { name: lit("settings"), value: SETTINGS_DEFAULT });
    t.effect("host/save", { name: lit("index"), value: lit([]) });
    t.set("settings", SETTINGS_DEFAULT);
    t.ret(vr("settings"));
  });
  c.ifThen(eq(vr("act"), lit("add")), (t) => {
    t.ifThen(not(eq(vr("host"), lit(""))), (a) => {
      a.set("wl", rget(vr("settings"), "whitelist", lit([])));
      a.set("sd", rget(vr("settings"), "seeds", lit([])));
      a.ifThen(not(lcontains(vr("wl"), vr("host"))), (b) => {
        b.set("wl", lpush(vr("wl"), vr("host")));
        b.set("seed", seedUrl(vr("host")));
        b.ifThen(and(not(eq(vr("seed"), lit(""))), not(lcontains(vr("sd"), vr("seed")))), (d) => {
          d.set("sd", lpush(vr("sd"), vr("seed")));
        });
        writeSettings(b, "wl", "sd");
      });
      a.ret(vr("settings"));
    });
  });
  c.ifThen(eq(vr("act"), lit("remove")), (t) => {
    t.set("wl", rget(vr("settings"), "whitelist", lit([])));
    t.set("sd", rget(vr("settings"), "seeds", lit([])));
    t.set("newWl", lit([]));
    t.set("newSd", lit([]));
    t.set("i", lit(0));
    t.set("n", llen(vr("wl")));
    t.loopWhile(lt(vr("i"), vr("n")), (b) => {
      b.set("item", lget(vr("wl"), vr("i")));
      b.ifThen(not(eq(vr("item"), vr("host"))), (x) => {
        x.set("newWl", lpush(vr("newWl"), vr("item")));
      });
      b.set("i", add(vr("i"), lit(1)));
    });
    t.set("j", lit(0));
    t.set("m", llen(vr("sd")));
    t.loopWhile(lt(vr("j"), vr("m")), (b) => {
      b.set("s", lget(vr("sd"), vr("j")));
      b.ifThen(not(eq(normHost(vr("s")), vr("host"))), (x) => {
        x.set("newSd", lpush(vr("newSd"), vr("s")));
      });
      b.set("j", add(vr("j"), lit(1)));
    });
    t.set("wl", vr("newWl"));
    t.set("sd", vr("newSd"));
    writeSettings(t, "wl", "sd");
    t.ret(vr("settings"));
  });
  c.ret(vr("settings"));
});

const statusUnit = def("status", "settings and index status", "设置与索引状态", [], "Record", (c) => {
  c.call("config", { action: lit("list"), entry: lit("") }, "settings");
  c.effect("host/load", { name: lit("index"), default: lit([]) }, undefined, "docs");
  c.set("wl", rget(vr("settings"), "whitelist", lit([])));
  c.set("sd", rget(vr("settings"), "seeds", lit([])));
  c.ret(records([
    ["whitelist", vr("wl")],
    ["seeds", vr("sd")],
    ["indexed", llen(vr("docs"))],
    ["maxPages", rget(vr("settings"), "maxPages", lit(20))],
    ["topK", rget(vr("settings"), "topK", lit(10))],
    ["minQuality", rget(vr("settings"), "minQuality", lit(25))],
  ]));
});

// -------------------------------------------------------------------------- quality + crawl
const qualityUnit = def("quality", "content quality score 0..100", "内容质量评分 0..100", [
  { name: "title", ty: "Text" }, { name: "text", ty: "Text" }, { name: "links", ty: "Int" },
], "Int", (c) => {
  c.set("tl", tlen(vr("title")));
  c.set("xl", tlen(vr("text")));
  c.set("base", add(add(imin(lit(60), div(vr("xl"), lit(20))), imin(lit(25), vr("tl"))), lit(10)));
  c.set("q", vr("base"));
  c.ifThen(lt(vr("xl"), lit(120)), (t) => { t.set("q", imin(vr("q"), lit(20))); });
  c.ifThen(and(gt(vr("links"), lit(4)), lt(vr("xl"), mul(vr("links"), lit(50)))), (t) => {
    t.set("q", imax(lit(0), sub(vr("q"), lit(30))));
  });
  c.ret(imax(lit(0), imin(lit(100), vr("q"))));
});

const hasDupeUnit = def("has-dupe", "is this fingerprint already indexed", "指纹是否已索引", [
  { name: "docs", ty: "List Any" }, { name: "fp", ty: "Text" },
], "Bool", (c) => {
  c.set("found", lit(false));
  c.set("i", lit(0));
  c.set("n", llen(vr("docs")));
  c.loopWhile(lt(vr("i"), vr("n")), (b) => {
    b.set("doc", lget(vr("docs"), vr("i")));
    b.ifThen(eq(rget(vr("doc"), "fingerprint", lit("")), vr("fp")), (t) => { t.set("found", lit(true)); });
    b.set("i", add(vr("i"), lit(1)));
  });
  c.ret(vr("found"));
});

const enqueueUnit = def("enqueue-links", "enqueue unseen whitelisted links", "加入未见过的白名单链接", [
  { name: "frontier", ty: "List Any" }, { name: "visited", ty: "List Any" }, { name: "links", ty: "List Any" },
  { name: "whitelist", ty: "List Any" }, { name: "maxFrontier", ty: "Int" },
], "List Any", (c) => {
  c.set("out", vr("frontier"));
  c.set("i", lit(0));
  c.set("n", llen(vr("links")));
  c.loopWhile(lt(vr("i"), vr("n")), (b) => {
    b.set("link", lget(vr("links"), vr("i")));
    b.ifThen(and(allowed(vr("link"), vr("whitelist")), and(not(lcontains(vr("visited"), vr("link"))), not(lcontains(vr("out"), vr("link"))))), (t) => {
      t.ifThen(lt(llen(vr("out")), vr("maxFrontier")), (u) => {
        u.set("out", lpush(vr("out"), vr("link")));
      });
    });
    b.set("i", add(vr("i"), lit(1)));
  });
  c.ret(vr("out"));
});

const crawlUnit = def("crawl", "whitelist-bounded crawl + index", "限定白名单的抓取与索引", [
  { name: "seed", ty: "Text" }, { name: "maxOverride", ty: "Int" },
], "Record", (c) => {
  c.call("config", { action: lit("list"), entry: lit("") }, "settings");
  c.set("whitelist", rget(vr("settings"), "whitelist", lit([])));
  c.set("seeds", rget(vr("settings"), "seeds", lit([])));
  c.set("maxPages", rget(vr("settings"), "maxPages", lit(20)));
  c.ifThen(gt(vr("maxOverride"), lit(0)), (t) => { t.set("maxPages", imin(vr("maxOverride"), lit(100))); });
  c.ifThen(lt(vr("maxPages"), lit(1)), (t) => { t.set("maxPages", lit(1)); });
  c.set("minQ", rget(vr("settings"), "minQuality", lit(25)));
  c.effect("host/load", { name: lit("index"), default: lit([]) }, undefined, "docs");
  c.set("visited", lit([]));
  c.set("frontier", lit([]));
  c.ifThen(eq(vr("seed"), lit("")), (t) => {
    t.set("frontier", vr("seeds"));
  }, (f) => {
    f.set("frontier", lpush(lit([]), vr("seed")));
  });
  c.set("maxFrontier", add(mul(vr("maxPages"), lit(4)), lit(50)));
  c.set("pages", lit(0));
  c.set("added", lit(0));
  c.set("blocked", lit(0));
  c.set("errors", lit(0));
  c.set("log", lit([]));
  c.set("addedDocs", lit([]));
  c.loopWhile(and(gt(llen(vr("frontier")), lit(0)), lt(vr("pages"), vr("maxPages"))), (b) => {
    b.set("url", lget(vr("frontier"), lit(0)));
    b.set("frontier", lslice(vr("frontier"), lit(1), llen(vr("frontier"))));
    b.ifThen(not(lcontains(vr("visited"), vr("url"))), (u) => {
      u.set("visited", lpush(vr("visited"), vr("url")));
      u.ifThen(not(allowed(vr("url"), vr("whitelist"))), (blk) => {
        blk.set("blocked", add(vr("blocked"), lit(1)));
        blk.set("log", lpush(vr("log"), records([["url", vr("url")], ["reason", lit("blocked: not on whitelist")]])));
      }, (go) => {
        go.effect("net/get", { url: vr("url"), allowed: vr("whitelist") }, undefined, "resp");
        go.set("bflag", rget(vr("resp"), "blocked", lit(false)));
        go.set("ok", rget(vr("resp"), "ok", lit(false)));
        go.set("status", rget(vr("resp"), "status", lit(0)));
        go.ifThen(vr("bflag"), (blk) => {
          blk.set("blocked", add(vr("blocked"), lit(1)));
          blk.set("log", lpush(vr("log"), records([["url", vr("url")], ["reason", lit("blocked by whitelist on hop/redirect")]])));
        }, (okBranch) => {
          okBranch.ifThen(vr("ok"), (page) => {
            page.set("pages", add(vr("pages"), lit(1)));
            page.set("body", rget(vr("resp"), "body", lit("")));
            page.set("finalUrl", rget(vr("resp"), "url", vr("url")));
            page.set("title", htmlTitle(vr("body")));
            page.set("raw", htmlText(vr("body")));
            page.set("text", tlower(vr("raw")));
            page.set("titleL", tlower(vr("title")));
            page.set("links", htmlLinks(vr("finalUrl"), vr("body")));
            page.call("quality", { title: vr("titleL"), text: vr("text"), links: llen(vr("links")) }, "qual");
            page.set("fp", tconcat(tconcat(vr("titleL"), lit("|")), tconcat(ofInt(tlen(vr("raw"))), tconcat(lit("|"), tslice(vr("text"), lit(0), lit(80))))));
            page.call("has-dupe", { docs: vr("docs"), fp: vr("fp") }, "dupe");
            page.ifThen(and(ge(vr("qual"), vr("minQ")), not(vr("dupe"))), (keep) => {
              keep.set("doc", records([
                ["url", vr("finalUrl")],
                ["title", vr("titleL")],
                ["text", vr("text")],
                ["domain", normHost(vr("finalUrl"))],
                ["quality", vr("qual")],
                ["fingerprint", vr("fp")],
              ]));
              keep.set("docs", lpush(vr("docs"), vr("doc")));
              keep.set("addedDocs", lpush(vr("addedDocs"), vr("doc")));
              keep.set("added", add(vr("added"), lit(1)));
            });
            page.call("enqueue-links", {
              frontier: vr("frontier"), visited: vr("visited"), links: vr("links"),
              whitelist: vr("whitelist"), maxFrontier: vr("maxFrontier"),
            }, "frontier");
          }, (err) => {
            err.set("errors", add(vr("errors"), lit(1)));
            err.set("log", lpush(vr("log"), records([["url", vr("url")], ["reason", tconcat(lit("fetch error "), ofInt(vr("status")))]])));
          });
        });
      });
    });
  });
  c.effect("host/save", { name: lit("index"), value: vr("docs") });
  c.ret(records([
    ["pages", vr("pages")],
    ["added", vr("added")],
    ["blocked", vr("blocked")],
    ["errors", vr("errors")],
    ["indexed", llen(vr("docs"))],
    ["log", vr("log")],
    ["docs", vr("addedDocs")],
  ]));
});

// -------------------------------------------------------------------------- query tokenizer/parser
const tokenizeUnit = def("tokenize", "split a query into quoted/boolean tokens", "把查询拆成带引号的词元", [
  { name: "query", ty: "Text" },
], "List Text", (c) => {
  c.set("q", tlower(ttrim(vr("query"))));
  c.set("chars", tsplit(vr("q"), lit("")));
  c.set("n", llen(vr("chars")));
  c.set("i", lit(0));
  c.set("tokens", lit([]));
  c.set("cur", lit(""));
  c.set("inq", lit(false));
  c.loopWhile(lt(vr("i"), vr("n")), (b) => {
    b.set("ch", lget(vr("chars"), vr("i")));
    b.ifThen(eq(vr("ch"), lit("\"")), (q) => {
      q.set("cur", tconcat(vr("cur"), lit("\"")));
      q.set("inq", not(vr("inq")));
    }, (other) => {
      other.ifThen(vr("inq"), (inside) => {
        inside.set("cur", tconcat(vr("cur"), vr("ch")));
      }, (outside) => {
        outside.ifThen(eq(ttrim(vr("ch")), lit("")), (space) => {
          space.ifThen(not(eq(vr("cur"), lit(""))), (flush) => {
            flush.set("tokens", lpush(vr("tokens"), vr("cur")));
            flush.set("cur", lit(""));
          });
        }, (nonspace) => {
          nonspace.ifThen(or(eq(vr("ch"), lit("(")), eq(vr("ch"), lit(")"))), (paren) => {
            paren.ifThen(not(eq(vr("cur"), lit(""))), (flush) => {
              flush.set("tokens", lpush(vr("tokens"), vr("cur")));
              flush.set("cur", lit(""));
            });
            paren.set("tokens", lpush(vr("tokens"), vr("ch")));
          }, (plain) => {
            plain.set("cur", tconcat(vr("cur"), vr("ch")));
          });
        });
      });
    });
    b.set("i", add(vr("i"), lit(1)));
  });
  c.ifThen(not(eq(vr("cur"), lit(""))), (t) => { t.set("tokens", lpush(vr("tokens"), vr("cur"))); });
  c.ret(vr("tokens"));
});

const tokenAtUnit = def("token-at", "safe token lookup", "安全读取词元", [
  { name: "tokens", ty: "List Text" }, { name: "pos", ty: "Int" },
], "Text", (c) => {
  c.ifThen(lt(vr("pos"), llen(vr("tokens"))), (t) => {
    t.ret(lget(vr("tokens"), vr("pos")));
  });
  c.ret(lit(""));
});

const unquoteUnit = def("unquote", "strip surrounding double quotes", "去掉两端双引号", [
  { name: "text", ty: "Text" },
], "Text", (c) => {
  c.set("n", tlen(vr("text")));
  c.ifThen(and(and(gt(vr("n"), lit(1)), tstarts(vr("text"), lit("\""))), tends(vr("text"), lit("\""))), (t) => {
    t.ret(tslice(vr("text"), lit(1), sub(vr("n"), lit(1))));
  });
  c.ret(vr("text"));
});

const tokenAstUnit = def("token-ast", "single token to AST node", "单个词元转 AST 节点", [
  { name: "tok", ty: "Text" },
], "Record", (c) => {
  c.set("t", tlower(vr("tok")));
  c.set("n", tlen(vr("t")));
  c.ifThen(and(tstarts(vr("t"), lit("site:")), gt(vr("n"), lit(5))), (t) => {
    t.call("unquote", { text: tslice(vr("t"), lit(5), vr("n")) }, "val");
    t.ret(astRule("site", vr("val")));
  });
  c.ifThen(and(tstarts(vr("t"), lit("intitle:")), gt(vr("n"), lit(8))), (t) => {
    t.call("unquote", { text: tslice(vr("t"), lit(8), vr("n")) }, "val");
    t.ret(astRule("intitle", vr("val")));
  });
  c.ifThen(and(tstarts(vr("t"), lit("intext:")), gt(vr("n"), lit(7))), (t) => {
    t.call("unquote", { text: tslice(vr("t"), lit(7), vr("n")) }, "val");
    t.ret(astRule("intext", vr("val")));
  });
  c.ifThen(and(tends(vr("t"), lit("*")), gt(vr("n"), lit(1))), (t) => {
    t.ret(astRule("prefix", tslice(vr("t"), lit(0), sub(vr("n"), lit(1)))));
  });
  c.ifThen(and(tstarts(vr("t"), lit("\"")), and(tends(vr("t"), lit("\"")), gt(vr("n"), lit(1)))), (t) => {
    t.ret(astRule("phrase", vr("t")));
  });
  c.ret(astRule("term", vr("t")));
});

const parseOrUnit = def("parse-or", "parse OR groups", "解析 OR 组", [
  { name: "tokens", ty: "List Text" }, { name: "pos", ty: "Int" },
], "Record", (c) => {
  c.call("parse-and", { tokens: vr("tokens"), pos: vr("pos") }, "r");
  c.set("ok", rget(vr("r"), "ok", lit(false)));
  c.set("ast", rget(vr("r"), "ast", MATCH_NONE));
  c.set("cur", rget(vr("r"), "pos", vr("pos")));
  c.call("token-at", { tokens: vr("tokens"), pos: vr("cur") }, "tok");
  c.loopWhile(and(vr("ok"), or(eq(vr("tok"), lit("or")), eq(vr("tok"), lit("|")))), (b) => {
    b.call("parse-and", { tokens: vr("tokens"), pos: add(vr("cur"), lit(1)) }, "nr");
    b.ifThen(not(rget(vr("nr"), "ok", lit(false))), (bad) => {
      bad.set("ok", lit(false));
    }, (good) => {
      good.set("ast", astBranch("or", vr("ast"), rget(vr("nr"), "ast", MATCH_NONE)));
      good.set("cur", rget(vr("nr"), "pos", add(vr("cur"), lit(1))));
    });
    b.call("token-at", { tokens: vr("tokens"), pos: vr("cur") }, "tok");
  });
  c.ret(records([["ok", vr("ok")], ["ast", vr("ast")], ["pos", vr("cur")]]));
});

const parseAndUnit = def("parse-and", "parse AND / implicit AND", "解析 AND 与隐式 AND", [
  { name: "tokens", ty: "List Text" }, { name: "pos", ty: "Int" },
], "Record", (c) => {
  c.call("parse-unary", { tokens: vr("tokens"), pos: vr("pos") }, "r");
  c.set("ok", rget(vr("r"), "ok", lit(false)));
  c.set("ast", rget(vr("r"), "ast", MATCH_NONE));
  c.set("cur", rget(vr("r"), "pos", vr("pos")));
  c.call("token-at", { tokens: vr("tokens"), pos: vr("cur") }, "tok");
  c.set("stop", or(eq(vr("tok"), lit("")), or(eq(vr("tok"), lit(")")), or(eq(vr("tok"), lit("or")), eq(vr("tok"), lit("|"))))));
  c.loopWhile(and(vr("ok"), not(vr("stop"))), (b) => {
    b.set("nextPos", vr("cur"));
    b.ifThen(eq(vr("tok"), lit("and")), (adv) => { adv.set("nextPos", add(vr("cur"), lit(1))); });
    b.call("parse-unary", { tokens: vr("tokens"), pos: vr("nextPos") }, "nr");
    b.ifThen(not(rget(vr("nr"), "ok", lit(false))), (bad) => {
      bad.set("ok", lit(false));
    }, (good) => {
      good.set("ast", astBranch("and", vr("ast"), rget(vr("nr"), "ast", MATCH_NONE)));
      good.set("cur", rget(vr("nr"), "pos", vr("nextPos")));
    });
    b.call("token-at", { tokens: vr("tokens"), pos: vr("cur") }, "tok");
    b.set("stop", or(eq(vr("tok"), lit("")), or(eq(vr("tok"), lit(")")), or(eq(vr("tok"), lit("or")), eq(vr("tok"), lit("|"))))));
  });
  c.ret(records([["ok", vr("ok")], ["ast", vr("ast")], ["pos", vr("cur")]]));
});

const parseUnaryUnit = def("parse-unary", "parse NOT and -exclusion", "解析 NOT 与 -排除", [
  { name: "tokens", ty: "List Text" }, { name: "pos", ty: "Int" },
], "Record", (c) => {
  c.call("token-at", { tokens: vr("tokens"), pos: vr("pos") }, "tok");
  c.ifThen(eq(vr("tok"), lit("not")), (t) => {
    t.call("parse-unary", { tokens: vr("tokens"), pos: add(vr("pos"), lit(1)) }, "r");
    t.ifThen(not(rget(vr("r"), "ok", lit(false))), (bad) => {
      bad.ret(records([["ok", lit(false)], ["ast", MATCH_NONE], ["pos", add(vr("pos"), lit(1))]]));
    });
    t.ret(records([["ok", lit(true)], ["ast", astRule("not", rget(vr("r"), "ast", MATCH_NONE))], ["pos", rget(vr("r"), "pos", add(vr("pos"), lit(1)))]]));
  });
  c.ifThen(and(tstarts(vr("tok"), lit("-")), gt(tlen(vr("tok")), lit(1))), (t) => {
    t.call("token-ast", { tok: tslice(vr("tok"), lit(1), tlen(vr("tok"))) }, "inner");
    t.ret(records([["ok", lit(true)], ["ast", astRule("not", vr("inner"))], ["pos", add(vr("pos"), lit(1))]]));
  });
  c.call("parse-atom", { tokens: vr("tokens"), pos: vr("pos") }, "r");
  c.ret(vr("r"));
});

const parseAtomUnit = def("parse-atom", "parse a term or parenthesized group", "解析词项或括号组", [
  { name: "tokens", ty: "List Text" }, { name: "pos", ty: "Int" },
], "Record", (c) => {
  c.call("token-at", { tokens: vr("tokens"), pos: vr("pos") }, "tok");
  c.ifThen(eq(vr("tok"), lit("(")), (t) => {
    t.call("parse-or", { tokens: vr("tokens"), pos: add(vr("pos"), lit(1)) }, "r");
    t.ifThen(not(rget(vr("r"), "ok", lit(false))), (bad) => {
      bad.ret(records([["ok", lit(false)], ["ast", MATCH_NONE], ["pos", add(vr("pos"), lit(1))]]));
    });
    t.set("closePos", rget(vr("r"), "pos", add(vr("pos"), lit(1))));
    t.call("token-at", { tokens: vr("tokens"), pos: vr("closePos") }, "closeTok");
    t.ifThen(eq(vr("closeTok"), lit(")")), (good) => {
      good.ret(records([["ok", lit(true)], ["ast", rget(vr("r"), "ast", MATCH_NONE)], ["pos", add(vr("closePos"), lit(1))]]));
    });
    t.ret(records([["ok", lit(false)], ["ast", MATCH_NONE], ["pos", vr("closePos")]]));
  });
  c.ifThen(or(eq(vr("tok"), lit("")), eq(vr("tok"), lit(")"))), (t) => {
    t.ret(records([["ok", lit(true)], ["ast", MATCH_ALL], ["pos", add(vr("pos"), lit(1))]]));
  });
  c.ifThen(or(eq(vr("tok"), lit("and")), or(eq(vr("tok"), lit("or")), eq(vr("tok"), lit("|")))), (t) => {
    t.ret(records([["ok", lit(false)], ["ast", MATCH_NONE], ["pos", vr("pos")]]));
  });
  c.call("token-ast", { tok: vr("tok") }, "ast");
  c.ret(records([["ok", lit(true)], ["ast", vr("ast")], ["pos", add(vr("pos"), lit(1))]]));
});

const parseQueryUnit = def("parse-query", "tokens to query AST", "词元转查询 AST", [
  { name: "tokens", ty: "List Text" },
], "Record", (c) => {
  c.call("parse-or", { tokens: vr("tokens"), pos: lit(0) }, "r");
  c.ret(records([
    ["ok", rget(vr("r"), "ok", lit(false))],
    ["ast", rget(vr("r"), "ast", MATCH_NONE)],
    ["pos", rget(vr("r"), "pos", lit(0))],
  ]));
});

// -------------------------------------------------------------------------- evaluation/scoring
const anyWordUnit = def("any-word-starts", "prefix match on words", "按词前缀匹配", [
  { name: "text", ty: "Text" }, { name: "prefix", ty: "Text" },
], "Bool", (c) => {
  c.set("words", twords(vr("text")));
  c.set("i", lit(0));
  c.set("n", llen(vr("words")));
  c.set("found", lit(false));
  c.loopWhile(lt(vr("i"), vr("n")), (b) => {
    b.ifThen(tstarts(lget(vr("words"), vr("i")), vr("prefix")), (t) => { t.set("found", lit(true)); });
    b.set("i", add(vr("i"), lit(1)));
  });
  c.ret(vr("found"));
});

const evalAstUnit = def("eval-ast", "evaluate a query AST on one doc", "在单个文档上求值查询 AST", [
  { name: "ast", ty: "Record" }, { name: "doc", ty: "Record" },
], "Bool", (c) => {
  c.set("kind", rget(vr("ast"), "kind", lit("")));
  c.set("title", rget(vr("doc"), "title", lit("")));
  c.set("text", rget(vr("doc"), "text", lit("")));
  c.set("domain", rget(vr("doc"), "domain", lit("")));
  c.ifThen(eq(vr("kind"), lit("term")), (t) => {
    t.set("val", rget(vr("ast"), "arg", lit("")));
    t.ret(or(tcontains(vr("title"), vr("val")), tcontains(vr("text"), vr("val"))));
  });
  c.ifThen(eq(vr("kind"), lit("phrase")), (t) => {
    t.set("raw", rget(vr("ast"), "arg", lit("")));
    t.set("val", tslice(vr("raw"), lit(1), sub(tlen(vr("raw")), lit(1))));
    t.ret(or(tcontains(vr("title"), vr("val")), tcontains(vr("text"), vr("val"))));
  });
  c.ifThen(eq(vr("kind"), lit("intitle")), (t) => {
    t.ret(tcontains(vr("title"), rget(vr("ast"), "arg", lit(""))));
  });
  c.ifThen(eq(vr("kind"), lit("intext")), (t) => {
    t.ret(tcontains(vr("text"), rget(vr("ast"), "arg", lit(""))));
  });
  c.ifThen(eq(vr("kind"), lit("prefix")), (t) => {
    t.set("val", rget(vr("ast"), "arg", lit("")));
    t.call("any-word-starts", { text: vr("title"), prefix: vr("val") }, "th");
    t.call("any-word-starts", { text: vr("text"), prefix: vr("val") }, "xh");
    t.ret(or(vr("th"), vr("xh")));
  });
  c.ifThen(eq(vr("kind"), lit("site")), (t) => {
    t.set("val", rget(vr("ast"), "arg", lit("")));
    t.ret(or(eq(vr("domain"), vr("val")), tends(vr("domain"), tconcat(lit("."), vr("val")))));
  });
  c.ifThen(eq(vr("kind"), lit("not")), (t) => {
    t.call("eval-ast", { ast: rget(vr("ast"), "arg", lit("")), doc: vr("doc") }, "child");
    t.ret(not(vr("child")));
  });
  c.ifThen(eq(vr("kind"), lit("and")), (t) => {
    t.call("eval-ast", { ast: rget(vr("ast"), "left", MATCH_NONE), doc: vr("doc") }, "left");
    t.call("eval-ast", { ast: rget(vr("ast"), "right", MATCH_NONE), doc: vr("doc") }, "right");
    t.ret(and(vr("left"), vr("right")));
  });
  c.ifThen(eq(vr("kind"), lit("or")), (t) => {
    t.call("eval-ast", { ast: rget(vr("ast"), "left", MATCH_NONE), doc: vr("doc") }, "left");
    t.call("eval-ast", { ast: rget(vr("ast"), "right", MATCH_NONE), doc: vr("doc") }, "right");
    t.ret(or(vr("left"), vr("right")));
  });
  c.ret(eq(vr("kind"), lit("matchall")));
});

const scoreAstUnit = def("score-ast", "relevance score for one doc", "单个文档的相关度评分", [
  { name: "ast", ty: "Record" }, { name: "doc", ty: "Record" },
], "Int", (c) => {
  c.set("kind", rget(vr("ast"), "kind", lit("")));
  c.set("title", rget(vr("doc"), "title", lit("")));
  c.set("text", rget(vr("doc"), "text", lit("")));
  c.ifThen(eq(vr("kind"), lit("term")), (t) => {
    t.set("val", rget(vr("ast"), "arg", lit("")));
    t.set("bonus", lit(0));
    t.ifThen(tcontains(vr("title"), vr("val")), (tb) => { tb.set("bonus", lit(30)); });
    t.set("occ", imin(lit(10), sub(llen(tsplit(vr("text"), vr("val"))), lit(1))));
    t.ret(add(vr("bonus"), mul(vr("occ"), lit(3))));
  });
  c.ifThen(eq(vr("kind"), lit("phrase")), (t) => {
    t.set("raw", rget(vr("ast"), "arg", lit("")));
    t.set("val", tslice(vr("raw"), lit(1), sub(tlen(vr("raw")), lit(1))));
    t.set("bonus", lit(0));
    t.ifThen(tcontains(vr("title"), vr("val")), (tb) => { tb.set("bonus", lit(25)); });
    t.set("occ", imin(lit(10), sub(llen(tsplit(vr("text"), vr("val"))), lit(1))));
    t.ret(add(vr("bonus"), mul(vr("occ"), lit(2))));
  });
  c.ifThen(eq(vr("kind"), lit("intitle")), (t) => {
    t.set("s", lit(0));
    t.ifThen(tcontains(vr("title"), rget(vr("ast"), "arg", lit(""))), (tb) => { tb.set("s", lit(25)); });
    t.ret(vr("s"));
  });
  c.ifThen(eq(vr("kind"), lit("intext")), (t) => {
    t.set("s", lit(0));
    t.ifThen(tcontains(vr("text"), rget(vr("ast"), "arg", lit(""))), (tb) => { tb.set("s", lit(15)); });
    t.ret(vr("s"));
  });
  c.ifThen(eq(vr("kind"), lit("prefix")), (t) => {
    t.set("val", rget(vr("ast"), "arg", lit("")));
    t.call("any-word-starts", { text: vr("title"), prefix: vr("val") }, "th");
    t.call("any-word-starts", { text: vr("text"), prefix: vr("val") }, "xh");
    t.set("s", lit(0));
    t.ifThen(coreOr(vr("th"), vr("xh")), (tb) => { tb.set("s", lit(15)); });
    t.ret(vr("s"));
  });
  c.ifThen(eq(vr("kind"), lit("site")), (t) => {
    t.set("s", lit(10));
    t.ret(vr("s"));
  });
  c.ifThen(eq(vr("kind"), lit("and")), (t) => {
    t.call("score-ast", { ast: rget(vr("ast"), "left", MATCH_NONE), doc: vr("doc") }, "left");
    t.call("score-ast", { ast: rget(vr("ast"), "right", MATCH_NONE), doc: vr("doc") }, "right");
    t.ret(add(vr("left"), vr("right")));
  });
  c.ifThen(eq(vr("kind"), lit("or")), (t) => {
    t.call("score-ast", { ast: rget(vr("ast"), "left", MATCH_NONE), doc: vr("doc") }, "left");
    t.call("score-ast", { ast: rget(vr("ast"), "right", MATCH_NONE), doc: vr("doc") }, "right");
    t.ret(add(vr("left"), vr("right")));
  });
  c.ret(lit(0));
});

const firstTermUnit = def("first-term", "first positive query term", "首个正向查询词", [
  { name: "ast", ty: "Record" },
], "Text", (c) => {
  c.set("kind", rget(vr("ast"), "kind", lit("")));
  c.ifThen(or(eq(vr("kind"), lit("term")), eq(vr("kind"), lit("prefix"))), (t) => {
    t.ret(rget(vr("ast"), "arg", lit("")));
  });
  c.ifThen(eq(vr("kind"), lit("phrase")), (t) => {
    t.set("raw", rget(vr("ast"), "arg", lit("")));
    t.ret(tslice(vr("raw"), lit(1), sub(tlen(vr("raw")), lit(1))));
  });
  c.ifThen(or(eq(vr("kind"), lit("intitle")), eq(vr("kind"), lit("intext"))), (t) => {
    t.ret(rget(vr("ast"), "arg", lit("")));
  });
  c.ifThen(or(eq(vr("kind"), lit("and")), eq(vr("kind"), lit("or"))), (t) => {
    t.call("first-term", { ast: rget(vr("ast"), "left", MATCH_NONE) }, "left");
    t.call("first-term", { ast: rget(vr("ast"), "right", MATCH_NONE) }, "right");
    t.set("out", vr("right"));
    t.ifThen(not(eq(vr("left"), lit(""))), (l) => { l.set("out", vr("left")); });
    t.ret(vr("out"));
  });
  c.ret(lit(""));
});

const snippetUnit = def("snippet", "short passage around the first match", "首个匹配附近的摘要", [
  { name: "doc", ty: "Record" }, { name: "ast", ty: "Record" },
], "Text", (c) => {
  c.set("text", rget(vr("doc"), "text", lit("")));
  c.set("title", rget(vr("doc"), "title", lit("")));
  c.call("first-term", { ast: vr("ast") }, "term");
  c.ifThen(eq(vr("term"), lit("")), (t) => { t.set("term", vr("title")); });
  c.set("idx", tindex(vr("text"), vr("term")));
  c.set("start", lit(0));
  c.ifThen(ge(vr("idx"), lit(0)), (t) => { t.set("start", imax(lit(0), sub(vr("idx"), lit(60)))); });
  c.set("end", imin(tlen(vr("text")), add(vr("start"), lit(180))));
  c.set("part", ttrim(tslice(vr("text"), vr("start"), vr("end"))));
  c.set("pre", lit(""));
  c.ifThen(gt(vr("start"), lit(0)), (t) => { t.set("pre", lit("…")); });
  c.set("suf", lit(""));
  c.ifThen(lt(vr("end"), tlen(vr("text"))), (t) => { t.set("suf", lit("…")); });
  c.ret(tconcat(vr("pre"), tconcat(vr("part"), vr("suf"))));
});

const topResultsUnit = def("top-results", "select top-k by descending score", "按分数取前 k 个结果", [
  { name: "results", ty: "List Any" }, { name: "topK", ty: "Int" },
], "List Any", (c) => {
  c.set("pool", vr("results"));
  c.set("out", lit([]));
  c.set("guard", lit(0));
  c.loopWhile(and(gt(llen(vr("pool")), lit(0)), and(lt(llen(vr("out")), vr("topK")), lt(vr("guard"), lit(1000)))), (b) => {
    b.set("bestIdx", lit(0));
    b.set("bestScore", lit(-1));
    b.set("i", lit(0));
    b.set("n", llen(vr("pool")));
    b.loopWhile(lt(vr("i"), vr("n")), (scan) => {
      scan.set("item", lget(vr("pool"), vr("i")));
      scan.set("sc", rget(vr("item"), "score", lit(0)));
      scan.ifThen(gt(vr("sc"), vr("bestScore")), (take) => {
        take.set("bestScore", vr("sc"));
        take.set("bestIdx", vr("i"));
      });
      scan.set("i", add(vr("i"), lit(1)));
    });
    b.set("chosen", lget(vr("pool"), vr("bestIdx")));
    b.set("out", lpush(vr("out"), vr("chosen")));
    b.set("pool", lconcat(lslice(vr("pool"), lit(0), vr("bestIdx")), lslice(vr("pool"), add(vr("bestIdx"), lit(1)), llen(vr("pool")))));
    b.set("guard", add(vr("guard"), lit(1)));
  });
  c.ret(vr("out"));
});

const searchUnit = def("search", "full-syntax ranked whitelist search", "完整语法排序白名单搜索", [
  { name: "query", ty: "Text" }, { name: "topArg", ty: "Int" }, { name: "minArg", ty: "Int" },
], "Record", (c) => {
  c.call("config", { action: lit("list"), entry: lit("") }, "settings");
  c.set("whitelist", rget(vr("settings"), "whitelist", lit([])));
  c.set("topK", rget(vr("settings"), "topK", lit(10)));
  c.ifThen(gt(vr("topArg"), lit(0)), (t) => { t.set("topK", imin(vr("topArg"), lit(50))); });
  c.set("minQ", rget(vr("settings"), "minQuality", lit(25)));
  c.ifThen(ge(vr("minArg"), lit(0)), (t) => { t.set("minQ", vr("minArg")); });
  c.effect("host/load", { name: lit("index"), default: lit([]) }, undefined, "docs");
  c.set("q", tlower(ttrim(vr("query"))));
  c.call("tokenize", { query: vr("q") }, "tokens");
  c.call("parse-query", { tokens: vr("tokens") }, "parsed");
  c.set("ok", rget(vr("parsed"), "ok", lit(false)));
  c.set("ast", rget(vr("parsed"), "ast", MATCH_NONE));
  c.set("results", lit([]));
  c.set("scanned", lit(0));
  c.set("matched", lit(0));
  c.set("i", lit(0));
  c.set("n", llen(vr("docs")));
  c.ifThen(and(vr("ok"), not(eq(vr("q"), lit("")))), (searchBranch) => {
    searchBranch.loopWhile(lt(vr("i"), vr("n")), (b) => {
      b.set("doc", lget(vr("docs"), vr("i")));
      b.set("scanned", add(vr("scanned"), lit(1)));
      b.set("url", rget(vr("doc"), "url", lit("")));
      b.set("qual", rget(vr("doc"), "quality", lit(0)));
      b.ifThen(and(allowed(vr("url"), vr("whitelist")), ge(vr("qual"), vr("minQ"))), (eligible) => {
        eligible.call("eval-ast", { ast: vr("ast"), doc: vr("doc") }, "hit");
        eligible.ifThen(vr("hit"), (hitBranch) => {
          hitBranch.set("matched", add(vr("matched"), lit(1)));
          hitBranch.call("score-ast", { ast: vr("ast"), doc: vr("doc") }, "rel");
          hitBranch.set("score", add(mul(vr("rel"), lit(10)), vr("qual")));
          hitBranch.call("snippet", { doc: vr("doc"), ast: vr("ast") }, "snip");
          hitBranch.set("item", records([
            ["url", vr("url")],
            ["title", rget(vr("doc"), "title", lit(""))],
            ["snippet", vr("snip")],
            ["score", vr("score")],
            ["quality", vr("qual")],
            ["domain", rget(vr("doc"), "domain", lit(""))],
          ]));
          hitBranch.set("results", lpush(vr("results"), vr("item")));
        });
      });
      b.set("i", add(vr("i"), lit(1)));
    });
  });
  c.call("top-results", { results: vr("results"), topK: vr("topK") }, "top");
  c.ret(records([
    ["query", vr("q")],
    ["syntaxOk", vr("ok")],
    ["results", vr("top")],
    ["count", llen(vr("top"))],
    ["matched", vr("matched")],
    ["scanned", vr("scanned")],
    ["topK", vr("topK")],
    ["minQuality", vr("minQ")],
    ["whitelist", vr("whitelist")],
  ]));
});

const mainUnit = def("main", "run the whitelisted search engine", "运行白名单搜索引擎", [], "Record", (c) => {
  c.call("config", { action: lit("list"), entry: lit("") }, "settings");
  c.ret(vr("settings"));
});

const program: Program = {
  format: "ordaxis/graph@1",
  id: "search",
  title: { en: "ORDAXIS whitelisted search engine", zh: "ORDAXIS 白名单搜索引擎" },
  entry: "main",
  units: [
    mainUnit, configUnit, statusUnit, qualityUnit, hasDupeUnit, enqueueUnit, crawlUnit,
    tokenizeUnit, tokenAtUnit, tokenAstUnit, parseOrUnit, parseAndUnit, parseUnaryUnit, parseAtomUnit, parseQueryUnit,
    unquoteUnit, anyWordUnit, evalAstUnit, scoreAstUnit, firstTermUnit, snippetUnit, topResultsUnit, searchUnit,
  ],
};

const check = checkProgram(program);
if (!check.ok || !check.runnable) {
  console.error("generated graph is not runnable:", check.errors.map((e) => `${e.rule} ${e.block ?? ""} ${e.en}`).join("\n"));
  process.exit(1);
}
fs.mkdirSync(path.join(ROOT, "graphs"), { recursive: true });
fs.writeFileSync(path.join(ROOT, "graphs", "search.ord.json"), JSON.stringify(program, null, 2) + "\n");
console.log(`wrote graphs/search.ord.json · ${program.units.length} units · ${check.units.reduce((a, u) => a + u.icons, 0)} icons · hash ${check.hash.slice(0, 12)}`);
