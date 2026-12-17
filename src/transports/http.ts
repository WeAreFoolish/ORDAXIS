// The HTTP transport: the workspace, the JSON dispatcher and an MCP endpoint.
//
// Everything that reads or writes a program goes through `api.call`, so the
// browser and an agent see exactly the same object. The only extra routes are
// static assets and a server-sent-events stream that tells open workspaces when
// a revision or a session changed.
//
// Because the server has no login and runs on localhost, state-changing POSTs
// enforce a JSON content type and same-origin Host/Origin checks (defeating
// simple cross-origin form posts and DNS rebinding). Request bodies are bounded
// in size and in number, and an over-limit stream is ignored rather than kept.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { spawnSync } from "node:child_process";
import { stripTypeScriptTypes } from "node:module";
import { Api, ApiError, type ApiEvent } from "../kernel/api.ts";
import { VERSION } from "../kernel/version.ts";
import { mcpHandle } from "./mcp.ts";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const BODY_LIMIT = 4 * 1024 * 1024;
const MAX_ACTIVE_BODIES = 16;
let activeBodies = 0;

export interface ServeOptions {
  host: string;
  port: number;
  openBrowser?: boolean;
  /** Number of nearby ports to try when the requested port is occupied (0 = fail cleanly). */
  fallbackPorts?: number;
}

function allowedHostHeaders(host: string, port: number): Set<string> {
  const names = new Set<string>(["127.0.0.1", "localhost", "[::1]"]);
  if (host && host !== "0.0.0.0" && host !== "::") names.add(host);
  const out = new Set<string>();
  for (const n of names) {
    out.add(`${n}:${port}`);
    if (port === 80) out.add(n);
  }
  return out;
}

function originAllowed(req: IncomingMessage, hosts: Set<string>): boolean {
  const origin = req.headers.origin;
  if (origin === undefined) return true;
  if (typeof origin !== "string") return false;
  const h = req.headers.host;
  if (typeof h !== "string" || !hosts.has(h)) return false;
  return origin === `http://${h}`;
}

function contentTypeJson(req: IncomingMessage): boolean {
  const ct = req.headers["content-type"];
  if (typeof ct !== "string") return false;
  return ct.split(";")[0]?.trim().toLowerCase() === "application/json";
}

const SECURITY_HEADERS: Record<string, string> = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
  "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

export function serve(api: Api, opts: ServeOptions): Promise<void> {
  return new Promise((resolve, reject) => {
  const clients = new Map<ServerResponse, boolean>();
  let hosts = allowedHostHeaders(opts.host, opts.port);
  const broadcast = (e: ApiEvent): void => {
    const data = `data: ${JSON.stringify(e)}\n\n`;
    for (const [c, blocked] of clients) {
      if (blocked) continue;
      try {
        const ok = c.write(data);
        if (!ok) clients.set(c, true);
      } catch {
        clients.delete(c);
      }
    }
  };
  api.onEvent(broadcast);
  const known = new Map<string, { revision: number; hash: string; author: string }>();
  try {
    for (const s of api.store.list()) known.set(s.id, { revision: s.revision, hash: s.hash, author: s.author });
  } catch { /* empty store */ }
  const externalPoll = setInterval(() => {
    try {
      const current = api.store.list();
      for (const s of current) {
        const prev = known.get(s.id);
        if (prev && prev.hash !== s.hash) {
          broadcast({ type: "revision", id: s.id, revision: s.revision, hash: s.hash, author: s.author });
        }
        known.set(s.id, { revision: s.revision, hash: s.hash, author: s.author });
      }
    } catch { /* keep serving */ }
  }, 2500);
  void externalPoll;
  const heartbeat = setInterval(() => {
    for (const [c, blocked] of clients) {
      if (blocked) continue;
      try {
        const ok = c.write(": ping\n\n");
        if (!ok) clients.set(c, true);
      } catch {
        clients.delete(c);
      }
    }
  }, 15_000);
  void heartbeat;

  const listen = (port: number, remaining: number): void => {
    hosts = allowedHostHeaders(opts.host, port);
    const server = createServer((req, res) => {
      route(api, req, res, clients, hosts).catch((e) => {
        const err = e instanceof ApiError ? e : new ApiError("E-INTERNAL", (e as Error).message, "内部错误");
        sendJson(res, statusFor(err), { ok: false, error: { code: err.code, message: err.en, messageZh: err.zh, details: err.details } });
      });
    });
    let retired = false;
    server.on("error", (raw: unknown) => {
      const err = raw as { code?: string; message?: string };
      if (err.code === "EADDRINUSE" && remaining > 0 && !retired) {
        retired = true;
        try { server.close(); } catch { /* not listening yet */ }
        listen(port + 1, remaining - 1);
        return;
      }
      clearInterval(externalPoll);
      clearInterval(heartbeat);
      const msg = err.code === "EADDRINUSE"
        ? `port ${port} is already in use; close the other process or pass --port <other>`
        : `could not start server: ${err.message ?? String(raw)}`;
      reject(new Error(msg));
    });
    server.listen(port, opts.host, () => {
      if (retired) return;
      const url = `http://${opts.host}:${port}`;
      process.stdout.write(`ORDAXIS ${VERSION} ready\n  workspace  ${url}\n  data       ${api.store.dir}\n  transports http · mcp-stdio · /mcp\n  languages  en · zh\n`);
      if (port !== opts.port) process.stdout.write(`  note       port ${opts.port} was busy; using nearby port ${port}\n`);
      if (opts.openBrowser === true) {
        setTimeout(() => {
          try { spawnSync("xdg-open", [url], { stdio: "ignore", timeout: 5000 }); } catch { /* no browser opener */ }
        }, 350);
      }
      resolve();
    });
  };
  listen(opts.port, Math.max(0, opts.fallbackPorts ?? 0));
  });
}

function statusFor(err: ApiError): number {
  if (err.code === "E-BODY") return 413;
  if (err.code === "E-JSON") return 400;
  if (err.code === "E-CONTENT-TYPE") return 415;
  if (err.code === "E-HOST" || err.code === "E-ORIGIN") return 403;
  if (err.code === "E-CONFIRM" || err.code === "E-RESERVED" || err.code === "E-PARAM") return 400;
  if (err.code === "E-BUSY") return 429;
  return 500;
}

async function route(api: Api, req: IncomingMessage, res: ServerResponse, clients: Map<ServerResponse, boolean>, hosts: Set<string>): Promise<void> {
  const hostHeader = req.headers.host;
  if (typeof hostHeader !== "string" || !hosts.has(hostHeader)) {
    return sendJson(res, 403, { ok: false, error: { code: "E-HOST", message: "unexpected Host header" } });
  }
  if (req.method === "POST" && !originAllowed(req, hosts)) {
    return sendJson(res, 403, { ok: false, error: { code: "E-ORIGIN", message: "cross-origin requests are not allowed" } });
  }
  const url = new URL(req.url, "http://localhost");
  const p = url.pathname;
  if (req.method === "GET" && (p === "/" || p === "/index.html")) return sendFile(res, path.join(ROOT, "public/index.html"), "text/html; charset=utf-8");
  if (req.method === "GET" && p === "/style.css") return sendFile(res, path.join(ROOT, "public/style.css"), "text/css; charset=utf-8");
  if (req.method === "GET" && p === "/app.js") return sendClient(res);
  if (req.method === "GET" && p.startsWith("/i18n/") && p.endsWith(".json")) {
    const id = p.slice(6, -5);
    if (id !== "en" && id !== "zh") return sendJson(res, 404, { ok: false, error: { code: "E-LANG", message: "only en and zh" } });
    return sendFile(res, path.join(ROOT, "src/i18n", id + ".json"), "application/json; charset=utf-8");
  }
  if (req.method === "GET" && p === "/health") return sendJson(res, 200, { ok: true, name: "ORDAXIS", version: VERSION });
  if (req.method === "GET" && p === "/api/events") {
    if (clients.size >= 32) return sendJson(res, 503, { ok: false, error: { code: "E-BUSY", message: "too many event streams" } });
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive", ...SECURITY_HEADERS });
    res.write(": connected\n\n");
    clients.set(res, false);
    res.on("drain", () => clients.set(res, false));
    req.on("close", () => clients.delete(res));
    return;
  }
  if (req.method === "POST" && p === "/api/call") {
    if (!contentTypeJson(req)) return sendJson(res, 415, { ok: false, error: { code: "E-CONTENT-TYPE", message: "Content-Type must be application/json" } });
    const body = await readJson(req);
    try {
      await api.store.waitForLock(25_000, async (ms) => { await new Promise<void>((resolve) => { setTimeout(resolve, ms); }); });
    } catch {
      return sendJson(res, 429, { ok: false, error: { code: "E-BUSY", message: "store is busy: another process is writing" } });
    }
    const method = typeof body.method === "string" ? body.method : "";
    const params = body.params && typeof body.params === "object" ? (body.params as Record<string, unknown>) : {};
    try {
      const result = api.call(method, params, "http");
      return sendJson(res, 200, { ok: true, result });
    } catch (e) {
      const err = e instanceof ApiError ? e : new ApiError("E-INTERNAL", (e as Error).message, "内部错误");
      return sendJson(res, 200, { ok: false, error: { code: err.code, message: err.en, messageZh: err.zh, details: err.details } });
    }
  }
  if (req.method === "POST" && p === "/mcp") {
    if (!contentTypeJson(req)) return sendJson(res, 415, { ok: false, error: { code: "E-CONTENT-TYPE", message: "Content-Type must be application/json" } });
    const body = await readJson(req);
    try {
      await api.store.waitForLock(25_000, async (ms) => { await new Promise<void>((resolve) => { setTimeout(resolve, ms); }); });
    } catch {
      return sendJson(res, 429, { ok: false, error: { code: "E-BUSY", message: "store is busy: another process is writing" } });
    }
    const out = mcpHandle(api, body);
    if (out === null) {
      res.writeHead(202, { "content-type": "application/json" });
      res.end();
      return;
    }
    return sendJson(res, 200, out);
  }
  sendJson(res, 404, { ok: false, error: { code: "E-NOT-FOUND", message: "not found" } });
}

function sendClient(res: ServerResponse): void {
  try {
    const src = fs.readFileSync(path.join(ROOT, "src/web/app.ts"), "utf8");
    const js = stripTypeScriptTypes(src, { mode: "strip" });
    res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-cache" });
    res.end(js);
  } catch (e) {
    res.writeHead(500, { "content-type": "text/plain" });
    res.end("client build failed: " + (e as Error).message);
  }
}

function sendFile(res: ServerResponse, file: string, type: string): void {
  try {
    let body: string | Uint8Array;
    if (type.startsWith("text/html")) {
      body = fs.readFileSync(file, "utf8").replace(/\{\{VERSION\}\}/g, VERSION);
    } else {
      body = fs.readFileSync(file);
    }
    res.writeHead(200, {
      "content-type": type,
      "cache-control": "no-cache",
      ...SECURITY_HEADERS,
    });
    res.end(body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("not found");
  }
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": String(new TextEncoder().encode(body).length),
    "cache-control": "no-store",
    ...SECURITY_HEADERS,
  });
  res.end(body);
}

function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (activeBodies >= MAX_ACTIVE_BODIES) {
    return Promise.reject(new ApiError("E-BUSY", "too many concurrent request bodies", "并发请求过多"));
  }
  activeBodies += 1;
  return new Promise((resolve, reject) => {
    let size = 0;
    let done = false;
    let over = false;
    const chunks: Uint8Array[] = [];
    const finish = (fn: (v: never) => void, value?: unknown): void => {
      if (done) return;
      done = true;
      activeBodies = Math.max(0, activeBodies - 1);
      if (value instanceof Error) fn(value as never);
      else (fn as (v: unknown) => void)(value);
    };
    req.on("data", (c: Uint8Array) => {
      if (over || done) return;
      size += c.length;
      if (size > BODY_LIMIT) {
        over = true;
        chunks.length = 0;
        finish(reject as (v: never) => void, new ApiError("E-BODY", "request too large", "请求过大"));
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (over || done) return;
      try {
        const total = chunks.reduce((a, c) => a + c.length, 0);
        const all = new Uint8Array(total);
        let at = 0;
        for (const c of chunks) {
          all.set(c, at);
          at += c.length;
        }
        const text = new TextDecoder("utf-8").decode(all);
        const v = text ? JSON.parse(text) : {};
        if (!v || typeof v !== "object") throw new Error("body must be a JSON object");
        finish(resolve as (v: never) => void, v);
      } catch (e) {
        finish(reject as (v: never) => void, new ApiError("E-JSON", "invalid JSON: " + (e as Error).message, "JSON 无效"));
      }
    });
    req.on("close", () => {
      if (!done) finish(reject as (v: never) => void, new ApiError("E-BODY", "request aborted", "请求已中断"));
    });
  });
}
