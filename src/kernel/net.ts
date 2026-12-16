// Host networking with a whitelist enforced at the boundary.
//
// The machine is synchronous, so a fetch runs in a short-lived Node child. The
// child returns one response without following redirects; the kernel follows
// redirects itself and checks *every* URL against the caller's whitelist. That
// keeps the "only whitelisted sites" property in one place and makes redirect
// escapes impossible.

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import type { RecordValue } from "./value.ts";
import { recordOf } from "./value.ts";

export interface NetResponse {
  ok: boolean;
  status: number;
  url: string;
  body: string;
  type: string;
  blocked: boolean;
  error: string;
}

const FETCHER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "net-fetch.ts");
const MAX_BYTES = 2_000_000;
const MAX_REDIRECTS = 5;

/** Normalise a whitelist entry: strip scheme, userinfo, path, query and fragment. */
export function normalizeEntry(entry: string): string {
  const s = entry.trim().toLowerCase();
  if (!s) return "";
  if (s.startsWith("*.")) {
    const rest = s.slice(2).replace(/[/?#].*$/, "").replace(/^@/, "").replace(/\.$/, "");
    if (!rest || !/^[a-z0-9.-]+(?::\d+)?$/.test(rest)) return "";
    return "*." + rest;
  }
  let candidate = s;
  if (!/^[a-z][a-z0-9+.-]*:\/\//.test(candidate)) candidate = "http://" + candidate;
  try {
    const u = new URL(candidate);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    if (u.username || u.password) {
      // Credentials are never kept in a whitelist entry; the host is still valid.
    }
    const host = u.hostname.toLowerCase().replace(/\.$/, "");
    if (!host || !/^[a-z0-9.[\]:-]+$/.test(host)) return "";
    // URL already omits a default port and keeps an explicit non-default one.
    return u.port ? host + ":" + u.port : host;
  } catch {
    return "";
  }
}

/** A sensible starting URL for a whitelisted host (http for local hosts).
 *  A wildcard entry `*.example.org` starts at its base `https://example.org/`. */
export function seedUrlFor(entry: string): string {
  let host = normalizeEntry(entry);
  if (!host) return "";
  if (host.startsWith("*.")) host = host.slice(2);
  const bare = host.replace(/:\d+$/, "");
  const local = bare === "localhost" || bare === "127.0.0.1" || bare === "::1" || bare === "[::1]" || bare.endsWith(".localhost");
  return (local ? "http://" : "https://") + host + "/";
}

/** Normalise a persisted seed URL: keep scheme/host/path, drop credentials,
 *  query and fragment; non-URLs derive a suitable root from the host. */
export function normalizeSeedUrl(entry: string): string {
  const s = entry.trim();
  if (!s) return "";
  if (s.startsWith("*.")) return seedUrlFor(s);
  try {
    const candidate = /^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : "https://" + s;
    const u = new URL(candidate);
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    if (!u.hostname) return "";
    u.username = "";
    u.password = "";
    u.search = "";
    u.hash = "";
    return u.toString();
  } catch {
    return seedUrlFor(s);
  }
}

export function hostOf(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    const hostname = u.hostname.toLowerCase().replace(/\.$/, "");
    return u.port ? hostname + ":" + u.port : hostname;
  } catch {
    return null;
  }
}

export function allowedBy(url: string, allowed: readonly string[]): boolean {
  const host = hostOf(url);
  if (!host) return false;
  for (const raw of allowed) {
    const entry = normalizeEntry(raw);
    if (!entry) continue;
    if (entry.startsWith("*.")) {
      const base = entry.slice(2);
      if (host === base || host.endsWith("." + base)) return true;
      continue;
    }
    if (entry.includes(":")) {
      if (host === entry) return true;
    } else {
      const bare = host.replace(/:\d+$/, "");
      if (bare === entry) return true;
    }
  }
  return false;
}

interface Raw {
  ok?: boolean;
  status?: number;
  body?: string;
  type?: string;
  location?: string | null;
  error?: string;
}

function fetchOnce(url: string): Raw {
  const r = spawnSync(process.execPath, ["--no-warnings", FETCHER, url], { encoding: "utf8", timeout: 9000, maxBuffer: MAX_BYTES * 8 });
  if (r.status !== 0 || !r.stdout) {
    return { ok: false, error: r.error ? "timeout or process failure" : "no response" };
  }
  try {
    return JSON.parse(r.stdout) as Raw;
  } catch {
    return { ok: false, error: "bad response from fetch helper" };
  }
}

export function fetchAllowed(url: string, allowed: readonly string[]): NetResponse {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!allowedBy(current, allowed)) {
      return { ok: false, status: 0, url: current, body: "", type: "", blocked: true, error: "host is not on the whitelist" };
    }
    const raw = fetchOnce(current);
    if (raw.ok !== true) {
      return { ok: false, status: 0, url: current, body: "", type: "", blocked: false, error: raw.error ?? "fetch failed" };
    }
    const status = raw.status ?? 0;
    if (status >= 300 && status < 400 && raw.location) {
      let next: string;
      try {
        next = new URL(raw.location, current).toString();
      } catch {
        return { ok: false, status, url: current, body: "", type: "", blocked: false, error: "invalid redirect" };
      }
      if (!allowedBy(next, allowed)) {
        return { ok: false, status, url: next, body: "", type: "", blocked: true, error: "redirect target is not on the whitelist" };
      }
      current = next;
      continue;
    }
    const body = (raw.body ?? "").slice(0, MAX_BYTES);
    return { ok: status >= 200 && status < 400, status, url: current, body, type: raw.type ?? "", blocked: false, error: "" };
  }
  return { ok: false, status: 0, url: current, body: "", type: "", blocked: true, error: "too many redirects" };
}

export function netResult(r: NetResponse): RecordValue {
  return recordOf([
    ["ok", r.ok],
    ["status", BigInt(r.status)],
    ["url", r.url],
    ["body", r.body],
    ["type", r.type],
    ["blocked", r.blocked],
    ["error", r.error],
  ]);
}
