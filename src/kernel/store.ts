// The program store: one authoritative revision per program, an append-only
// log, and a session record for resuming human work.
//
// The store is the only writer. Humans (through the workspace), agents (through
// MCP) and running graphs (through sys/patch) all commit through `patch`, so
// there is exactly one interpretation of "what the program is now".

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";
import { type Program, type I18n, asProgram, cloneProgram, newProgram, programHash, text as i18nText } from "./ir.ts";
import { checkProgram, type CheckResult } from "./validate.ts";
import { applyOps, type PatchOp, type PatchDiff } from "./patch.ts";
import { VERSION } from "./version.ts";

export interface RevisionRecord {
  rev: number;
  hash: string;
  time: string;
  author: "seed" | "human" | "agent" | "graph" | "system";
  note: string;
  summary: string;
}

export interface GraphRecord {
  program: Program;
  revision: number;
  hash: string;
  log: RevisionRecord[];
}

export interface ProgramSummary {
  id: string;
  title: I18n;
  revision: number;
  hash: string;
  units: number;
  icons: number;
  runnable: boolean;
  draft: boolean;
  task: I18n | null;
  author: string;
  note: string;
}

export interface ProjectRevision {
  rev: number;
  hash: string;
  time: string;
  author: RevisionRecord["author"];
  note: string;
  summary: string;
  program: Program;
}

export interface ProjectProgram {
  id: string;
  title: I18n;
  revisions: ProjectRevision[];
}

export interface ProjectPackage {
  format: "ordaxis/project@1";
  id: string;
  title: I18n;
  version: string;
  exportedAt: string;
  assets: { path: string; text: string }[];
  programs: ProjectProgram[];
}

export interface ProjectInfo {
  format: "ordaxis/project@1";
  id: string;
  title: I18n;
  version: string;
  updated: string;
}

export interface ImportResult {
  imported: string[];
  skipped: string[];
  renamed: string[];
  replaced: string[];
}

export interface SessionState {
  program: string | null;
  unit: string | null;
  depth: number;
  lang: "en" | "zh";
  note: string;
  selected: string | null;
  gentle: boolean;
  updated: string;
  lastRun: { program: string; unit: string; args: unknown[]; step: number; status: string; hash: string; replayable?: boolean } | null;
}

const DEFAULT_SESSION: SessionState = {
  program: null,
  unit: null,
  depth: 1,
  lang: "en",
  note: "",
  selected: null,
  gentle: false,
  updated: "",
  lastRun: null,
};

export const RESERVED_PROGRAM_IDS: readonly string[] = ["system"];

export function isReservedProgramId(id: string): boolean {
  return RESERVED_PROGRAM_IDS.includes(id);
}

let tempCounter = 0;
function tempSuffix(): string {
  tempCounter += 1;
  return `${process.pid}-${Date.now()}-${tempCounter}`;
}

function cloneRecord(rec: GraphRecord): GraphRecord {
  return {
    program: cloneProgram(rec.program),
    revision: rec.revision,
    hash: rec.hash,
    log: rec.log.map((e) => ({ ...e })),
  };
}

function sleepSpin(ms: number): void {
  const until = Date.now() + ms;
  while (Date.now() < until) { /* short lock retry spin */ }
}

interface CacheEntry {
  rec: GraphRecord;
  sig: string;
}

export interface CommitRequest {
  id: string;
  program: Program;
  author: RevisionRecord["author"];
  note: string;
  diff?: PatchDiff;
  baseRevision?: number;
}

export interface CommitResult {
  record: GraphRecord;
  diff: PatchDiff;
  check: CheckResult;
  changed: boolean;
}

export class Store {
  dir: string;
  seeds: string;
  private cache = new Map<string, CacheEntry>();

  private withLock<T>(fn: () => T): T {
    fs.mkdirSync(this.dir, { recursive: true, mode: 448 });
    const lockPath = path.join(this.dir, ".lock");
    const start = Date.now();
    while (true) {
      try {
        fs.mkdirSync(lockPath);
        break;
      } catch {
        if (Date.now() - start > 20_000) {
          try {
            const st = fs.statSync(lockPath);
            if (Date.now() - st.mtimeMs > 30_000) {
              fs.rmSync(lockPath, { recursive: true, force: true });
              continue;
            }
          } catch {
            /* another process may have released it */
          }
          if (Date.now() - start > 25_000) throw new Error("store is busy: could not acquire lock");
        }
        sleepSpin(4);
      }
    }
    try {
      return fn();
    } finally {
      try {
        fs.rmSync(lockPath, { recursive: true, force: true });
      } catch {
        /* lock already gone */
      }
    }
  }

  private diskSig(dir: string): string {
    try {
      const h = fs.statSync(path.join(dir, "head.json"));
      const l = fs.statSync(path.join(dir, "log.jsonl"));
      return `${h.mtimeMs}:${h.size}|${l.mtimeMs}:${l.size}`;
    } catch {
      return "";
    }
  }

  constructor(dir?: string, seedsDir?: string) {
    this.dir = dir ?? process.env.ORDAXIS_DATA ?? path.join(os.homedir(), ".local", "share", "ordaxis");
    this.seeds = seedsDir ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../graphs");
  }

  init(): void {
    fs.mkdirSync(this.dir, { recursive: true, mode: 448 });
    fs.mkdirSync(path.join(this.dir, "programs"), { recursive: true, mode: 448 });
    try { fs.chmodSync(this.dir, 448); } catch { /* best effort */ }
    try { fs.chmodSync(path.join(this.dir, "programs"), 448); } catch { /* best effort */ }
    this.withLock(() => this.seedFromDisk());
  }

  private seedFromDisk(): void {
    let files: string[] = [];
    try {
      files = fs.readdirSync(this.seeds).filter((f) => f.endsWith(".json"));
    } catch {
      return;
    }
    for (const f of files.sort()) {
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(this.seeds, f), "utf8")) as unknown;
        const p = asProgram(raw);
        const dir = this.programDir(p.id);
        const headFile = path.join(dir, "head.json");
        const hash = programHash(p);
        if (fs.existsSync(headFile)) {
          // Respect every valid program the user or an import has touched.
          // Only a bundled seed with an explicit origin marker and exactly one
          // untouched seed revision is upgraded when the bundled seed changes.
          const log = readLog(path.join(dir, "log.jsonl"));
          let oldHash = "";
          let oldOk = false;
          try {
            const oldProgram = asProgram(JSON.parse(fs.readFileSync(headFile, "utf8")));
            oldHash = programHash(oldProgram);
            oldOk = checkProgram(oldProgram).ok;
          } catch {
            oldOk = false;
          }
          let originHash = "";
          try {
            const origin = JSON.parse(fs.readFileSync(path.join(dir, "origin.json"), "utf8")) as { bundled?: unknown; hash?: unknown };
            if (origin.bundled === true && typeof origin.hash === "string") originHash = origin.hash;
          } catch {
            originHash = "";
          }
          const untouchedSeed = log.length === 1 && log[0]?.author === "seed" && originHash !== "" && originHash === oldHash;
          if (oldOk) {
            if (!untouchedSeed || oldHash === hash) continue;
            fs.rmSync(path.join(dir, "rev"), { recursive: true, force: true });
          } else {
            // Never wipe user/agent-authored revisions. Only legacy seeds whose
            // history is seed/graph generated are migrated, with the old
            // revisions quarantined outside programs/ for recovery.
            const graphOnly = log.length > 0 && log.every((l) => l.author === "seed" || l.author === "graph");
            if (!graphOnly || oldHash === hash) continue;
            const qdir = path.join(this.dir, "quarantine");
            fs.mkdirSync(qdir, { recursive: true });
            const stamp = new Date().toISOString().replace(/[:.]/g, "-");
            fs.renameSync(dir, path.join(qdir, `${p.id}-${stamp}-${process.pid}`));
          }
        }
        const check = checkProgram(p);
        fs.mkdirSync(path.join(dir, "rev"), { recursive: true });
        this.writeJson(path.join(dir, "rev", "0001.json"), p);
        this.writeJson(headFile, p);
        const rec: RevisionRecord = {
          rev: 1,
          hash,
          time: new Date().toISOString(),
          author: "seed",
          note: i18nText(p.title, "en"),
          summary: `seed · ${check.units.length} units · ${check.units.reduce((a, u) => a + u.icons, 0)} icons`,
        };
        this.writeLog(path.join(dir, "log.jsonl"), [rec]);
        this.writeJson(path.join(dir, "origin.json"), { bundled: true, id: p.id, hash });
        this.cache.delete(p.id);
      } catch (e) {
        process.stderr.write(`ordaxis: skipping seed ${f}: ${(e as Error).message}\n`);
      }
    }
  }

  programDir(id: string): string {
    if (!/^[a-z][a-z0-9-]*$/i.test(id)) throw new Error("invalid program id: " + id);
    return path.join(this.dir, "programs", id);
  }

  list(): ProgramSummary[] {
    const base = path.join(this.dir, "programs");
    let ids: string[] = [];
    try {
      ids = fs.readdirSync(base).filter((d) => fs.existsSync(path.join(base, d, "head.json")));
    } catch {
      return [];
    }
    const out: ProgramSummary[] = [];
    for (const id of ids.sort()) {
      if (isReservedProgramId(id)) continue;
      const rec = this.rawGet(id);
      if (!rec) continue;
      const check = checkProgram(rec.program);
      const last = rec.log[rec.log.length - 1];
      out.push({
        id,
        title: { ...rec.program.title },
        revision: rec.revision,
        hash: rec.hash,
        units: rec.program.units.length,
        icons: check.units.reduce((a, u) => a + u.icons, 0),
        runnable: check.runnable,
        draft: check.drafts.length > 0,
        task: rec.program.task ? { ...rec.program.task } : null,
        author: last?.author ?? "seed",
        note: last?.note ?? "",
      });
    }
    return out;
  }

  private rawGet(id: string): GraphRecord | undefined {
    if (!/^[a-z][a-z0-9-]*$/i.test(id) || isReservedProgramId(id)) return undefined;
    let dir: string;
    try {
      dir = this.programDir(id);
    } catch {
      return undefined;
    }
    const sig = this.diskSig(dir);
    const cached = this.cache.get(id);
    if (cached && sig && cached.sig === sig) return cached.rec;
    try {
      let program = asProgram(JSON.parse(fs.readFileSync(path.join(dir, "head.json"), "utf8")));
      const log = readLog(path.join(dir, "log.jsonl"));
      const last = log[log.length - 1];
      if (last && last.hash !== programHash(program)) {
        // Crash recovery: commit writes the revision, then the log, then the
        // head. If a crash happened between log and head, the revision named
        // by the last log entry is authoritative and repairs the head.
        try {
          const revFile = path.join(dir, "rev", String(last.rev).padStart(4, "0") + ".json");
          const recovered = asProgram(JSON.parse(fs.readFileSync(revFile, "utf8")));
          if (programHash(recovered) === last.hash) {
            program = recovered;
            this.writeJson(path.join(dir, "head.json"), program);
          }
        } catch {
          /* keep the head we could read */
        }
      }
      const rec: GraphRecord = { program, revision: last?.rev ?? 1, hash: programHash(program), log };
      this.cache.set(id, { rec, sig: this.diskSig(dir) });
      return rec;
    } catch {
      return undefined;
    }
  }

  get(id: string): GraphRecord | undefined {
    const rec = this.rawGet(id);
    return rec ? cloneRecord(rec) : undefined;
  }

  mustGet(id: string): GraphRecord {
    const rec = this.get(id);
    if (!rec) throw new Error("no such program: " + id);
    return rec;
  }

  create(id: string, title: I18n, author: RevisionRecord["author"] = "human"): GraphRecord {
    if (!/^[a-z][a-z0-9-]*$/i.test(id)) throw new Error("invalid program id");
    if (isReservedProgramId(id)) throw new Error("reserved program id: " + id);
    return this.withLock(() => {
      if (this.rawGet(id) || fs.existsSync(path.join(this.programDir(id), "head.json"))) throw new Error("program already exists: " + id);
      const p = newProgram(id, title);
      const dir = this.programDir(id);
      fs.mkdirSync(path.join(dir, "rev"), { recursive: true, mode: 448 });
      this.writeJson(path.join(dir, "rev", "0001.json"), p);
      this.writeJson(path.join(dir, "head.json"), p);
      const rec: RevisionRecord = {
        rev: 1,
        hash: programHash(p),
        time: new Date().toISOString(),
        author,
        note: "created",
        summary: "1 unit · 1 icon",
      };
      this.writeLog(path.join(dir, "log.jsonl"), [rec]);
      this.cache.delete(id);
      return this.mustGet(id);
    });
  }

  patch(id: string, ops: PatchOp[], author: RevisionRecord["author"], note: string): { record: GraphRecord; diff: PatchDiff; check: CheckResult } {
    return this.withLock(() => {
      const rec = this.rawGet(id);
      if (!rec) throw new Error("no such program: " + id);
      const { program, diff } = applyOps(rec.program, ops);
      const out = this.commitUnlocked(id, program, author, note, diff, rec.revision);
      return { record: out.record, diff: out.diff, check: out.check };
    });
  }

  commit(id: string, program: Program, author: RevisionRecord["author"], note: string, diff?: PatchDiff, baseRevision?: number): { record: GraphRecord; diff: PatchDiff; check: CheckResult } {
    return this.withLock(() => {
      const out = this.commitUnlocked(id, program, author, note, diff, baseRevision);
      return { record: out.record, diff: out.diff, check: out.check };
    });
  }

  private commitUnlocked(id: string, program: Program, author: RevisionRecord["author"], note: string, diff?: PatchDiff, baseRevision?: number): CommitResult {
    const prior = this.cache.get(id)?.rec;
    const rec = this.rawGet(id);
    if (!rec) throw new Error("no such program: " + id);
    const safeProgram = cloneProgram(program);
    const check = checkProgram(safeProgram);
    if (!check.ok) {
      const first = check.errors[0];
      throw new Error(`patch rejected: ${first?.rule ?? ""} ${first?.en ?? "invalid program"}`);
    }
    const hash = programHash(safeProgram);
    if (baseRevision !== undefined && rec.revision !== baseRevision) {
      throw new Error(`stale revision: expected base ${baseRevision}, disk has ${rec.revision}`);
    }
    if (prior && prior.revision !== rec.revision && hash !== rec.hash) {
      throw new Error(`stale revision: program changed on disk (${prior.revision} → ${rec.revision}); reload before editing`);
    }
    const diffOut: PatchDiff = diff ?? { added: [], removed: [], changed: [], summary: "replace" };
    if (hash === rec.hash) {
      return { record: cloneRecord(rec), diff: diffOut, check, changed: false };
    }
    const dir = this.programDir(id);
    fs.mkdirSync(path.join(dir, "rev"), { recursive: true, mode: 448 });
    const rev = rec.revision + 1;
    const file = String(rev).padStart(4, "0") + ".json";
    this.writeJson(path.join(dir, "rev", file), safeProgram);
    const entry: RevisionRecord = {
      rev,
      hash,
      time: new Date().toISOString(),
      author,
      note,
      summary: diffOut.summary,
    };
    this.writeLog(path.join(dir, "log.jsonl"), [...rec.log, entry]);
    this.writeJson(path.join(dir, "head.json"), safeProgram);
    this.cache.delete(id);
    return { record: this.mustGet(id), diff: diffOut, check, changed: true };
  }

  /** Atomically commit several programs: all staged, swapped, and rolled back on failure. */
  commitManyAtomic(requests: CommitRequest[]): CommitResult[] {
    return this.withLock(() => {
      type Stage = {
        req: CommitRequest;
        rec: GraphRecord;
        safe: Program;
        check: CheckResult;
        hash: string;
        diff: PatchDiff;
        changed: boolean;
        rev: number;
        entry?: RevisionRecord;
        stageDir?: string;
        backupDir?: string;
      };
      const stages: Stage[] = [];
      for (const req of requests) {
        const prior = this.cache.get(req.id)?.rec;
        const rec = this.rawGet(req.id);
        if (!rec) throw new Error("no such program: " + req.id);
        const safe = cloneProgram(req.program);
        const check = checkProgram(safe);
        if (!check.ok) throw new Error(`${req.id}: patch rejected: ${check.errors[0]?.rule ?? ""} ${check.errors[0]?.en ?? "invalid program"}`);
        const hash = programHash(safe);
        if (req.baseRevision !== undefined && rec.revision !== req.baseRevision) throw new Error(`${req.id}: stale revision (expected ${req.baseRevision}, disk has ${rec.revision})`);
        if (prior && prior.revision !== rec.revision && hash !== rec.hash) throw new Error(`${req.id}: stale revision on disk`);
        const diff = req.diff ?? { added: [], removed: [], changed: [], summary: "replace" };
        const changed = hash !== rec.hash;
        stages.push({ req, rec, safe, check, hash, diff, changed, rev: rec.revision + 1 });
      }
      const changedStages = stages.filter((s) => s.changed);
      if (changedStages.length === 0) {
        return stages.map((s) => ({ record: cloneRecord(s.rec), diff: s.diff, check: s.check, changed: false }));
      }
      const stagingRoot = path.join(this.dir, "staging");
      fs.mkdirSync(stagingRoot, { recursive: true, mode: 448 });
      const suffix = tempSuffix();
      const swapped: Stage[] = [];
      try {
        for (const st of changedStages) {
          const oldDir = this.programDir(st.req.id);
          const stageDir = path.join(stagingRoot, `${st.req.id}-atomic-${suffix}`);
          const backupDir = path.join(stagingRoot, `${st.req.id}-atomic-old-${suffix}`);
          st.stageDir = stageDir;
          st.backupDir = backupDir;
          fs.mkdirSync(path.join(stageDir, "rev"), { recursive: true, mode: 448 });
          try {
            for (const f of fs.readdirSync(path.join(oldDir, "rev"))) {
              if (!f.endsWith(".json")) continue;
              fs.writeFileSync(path.join(stageDir, "rev", f), fs.readFileSync(path.join(oldDir, "rev", f)));
            }
          } catch { /* no previous revisions */ }
          const entry: RevisionRecord = {
            rev: st.rev,
            hash: st.hash,
            time: new Date().toISOString(),
            author: st.req.author,
            note: st.req.note,
            summary: st.diff.summary,
          };
          st.entry = entry;
          fs.mkdirSync(path.dirname(oldDir), { recursive: true, mode: 448 });
          if (fs.existsSync(oldDir)) fs.renameSync(oldDir, backupDir);
          swapped.push(st);
          fs.renameSync(stageDir, oldDir);
        }
        for (const st of changedStages) {
          const oldDir = this.programDir(st.req.id);
          this.writeJson(path.join(oldDir, "rev", String(st.rev).padStart(4, "0") + ".json"), st.safe);
          this.writeLog(path.join(oldDir, "log.jsonl"), [...st.rec.log, st.entry as RevisionRecord]);
          this.writeJson(path.join(oldDir, "head.json"), st.safe);
          this.cache.delete(st.req.id);
        }
        for (const st of changedStages) {
          if (st.backupDir && fs.existsSync(st.backupDir)) fs.rmSync(st.backupDir, { recursive: true, force: true });
        }
      } catch (e) {
        // Roll back every program already swapped.
        for (const st of swapped.reverse()) {
          try {
            const oldDir = this.programDir(st.req.id);
            if (fs.existsSync(oldDir)) fs.rmSync(oldDir, { recursive: true, force: true });
            if (st.backupDir && fs.existsSync(st.backupDir)) fs.renameSync(st.backupDir, oldDir);
            if (st.stageDir && fs.existsSync(st.stageDir)) fs.rmSync(st.stageDir, { recursive: true, force: true });
            this.cache.delete(st.req.id);
          } catch { /* keep original error */ }
        }
        throw e;
      } finally {
        for (const st of changedStages) {
          if (st.stageDir && fs.existsSync(st.stageDir)) fs.rmSync(st.stageDir, { recursive: true, force: true });
          if (st.backupDir && fs.existsSync(st.backupDir) && fs.existsSync(this.programDir(st.req.id))) fs.rmSync(st.backupDir, { recursive: true, force: true });
        }
      }
      return stages.map((s) => ({
        record: s.changed ? this.mustGet(s.req.id) : cloneRecord(s.rec),
        diff: s.diff,
        check: s.check,
        changed: s.changed,
      }));
    });
  }

  renameProgram(id: string, newId: string, title?: I18n, author: RevisionRecord["author"] = "human"): { record: GraphRecord; check: CheckResult; affected?: string[] } {
    return this.withLock(() => this.renameProgramUnlocked(id, newId, title, author));
  }

  private renameProgramUnlocked(id: string, newId: string, title?: I18n, author: RevisionRecord["author"] = "human"): { record: GraphRecord; check: CheckResult; affected?: string[] } {
    const rec = this.rawGet(id);
    if (!rec) throw new Error("no such program: " + id);
    if (!/^[a-z][a-z0-9-]*$/i.test(newId)) throw new Error("invalid program id: " + newId);
    if (isReservedProgramId(newId)) throw new Error("reserved program id: " + newId);
    if (newId === id) {
      if (!title) return { record: rec, check: checkProgram(rec.program) };
      const next = cloneProgram(rec.program);
      next.title = title;
      const out = this.commitUnlocked(id, next, author, "rename program title");
      return { record: out.record, check: out.check };
    }
    if (this.get(newId) || fs.existsSync(path.join(this.programDir(newId), "head.json"))) throw new Error("program already exists: " + newId);
    const dir = this.programDir(id);
    type RevData = { entry: RevisionRecord; program: Program };
    const revs: RevData[] = [];
    for (const entry of rec.log) {
      let program: Program;
      try {
        program = this.revisionProgram(id, entry.rev);
      } catch {
        continue;
      }
      const copy = cloneProgram(program);
      copy.id = newId;
      const hash = programHash(copy);
      revs.push({ entry: { ...entry, hash }, program: copy });
    }
    if (revs.length === 0) {
      const copy = cloneProgram(rec.program);
      copy.id = newId;
      revs.push({
        entry: { rev: 1, hash: programHash(copy), time: new Date().toISOString(), author: "system", note: "renamed program", summary: "rename program" },
        program: copy,
      });
    }
    const latestRev = revs[revs.length - 1] as RevData;
    const nextProgram = cloneProgram(latestRev.program);
    if (title) nextProgram.title = title;
    const nextRev = Math.max(...revs.map((r) => r.entry.rev)) + 1;
    const nextCheck = checkProgram(nextProgram);
    if (!nextCheck.ok) throw new Error(`rename rejected: ${nextCheck.errors[0]?.en ?? "invalid program"}`);
    const nextEntry: RevisionRecord = {
      rev: nextRev,
      hash: programHash(nextProgram),
      time: new Date().toISOString(),
      author,
      note: `rename program ${id} -> ${newId}`,
      summary: "rename program",
    };
    const entries = [...revs.map((r) => r.entry), nextEntry].sort((a, b) => a.rev - b.rev);
    const stagingRoot = path.join(this.dir, "staging");
    fs.mkdirSync(stagingRoot, { recursive: true });
    const suffix = tempSuffix();
    const stageDir = path.join(stagingRoot, `rename-${newId}-${suffix}`);
    const backupDir = path.join(stagingRoot, `rename-${newId}-old-${suffix}`);
    const newDir = this.programDir(newId);
    try {
      fs.mkdirSync(path.join(stageDir, "rev"), { recursive: true });
      for (const rv of revs) this.writeJson(path.join(stageDir, "rev", String(rv.entry.rev).padStart(4, "0") + ".json"), rv.program);
      this.writeJson(path.join(stageDir, "rev", String(nextRev).padStart(4, "0") + ".json"), nextProgram);
      this.writeJson(path.join(stageDir, "head.json"), nextProgram);
      this.writeLog(path.join(stageDir, "log.jsonl"), entries);
      fs.mkdirSync(path.dirname(newDir), { recursive: true });
      if (fs.existsSync(dir)) fs.renameSync(dir, backupDir);
      try {
        fs.renameSync(stageDir, newDir);
      } catch (e) {
        if (fs.existsSync(backupDir) && !fs.existsSync(dir)) fs.renameSync(backupDir, dir);
        throw e;
      }
      if (fs.existsSync(backupDir)) fs.rmSync(backupDir, { recursive: true, force: true });
    } finally {
      if (fs.existsSync(stageDir)) fs.rmSync(stageDir, { recursive: true, force: true });
      if (fs.existsSync(backupDir) && fs.existsSync(newDir)) fs.rmSync(backupDir, { recursive: true, force: true });
    }
    this.cache.delete(id);
    this.cache.delete(newId);
    const renamedRec = this.rawGet(newId);
    const affected: string[] = [];
    if (renamedRec) {
      const targets: string[] = [];
      try {
        for (const otherId of fs.readdirSync(path.join(this.dir, "programs"))) {
          if (otherId === id || otherId === newId || isReservedProgramId(otherId)) continue;
          targets.push(otherId);
        }
      } catch { /* no programs */ }
      for (const otherId of targets) {
        const other = this.rawGet(otherId);
        if (!other || !(other.program.components ?? []).length) continue;
        const updated = cloneProgram(other.program);
        let changed = false;
        for (const comp of updated.components ?? []) {
          if (comp.source.id !== id) continue;
          comp.source.id = newId;
          if (comp.source.revision !== undefined) {
            const ent = entries.find((e) => e.rev === comp.source.revision);
            if (ent) comp.source.hash = ent.hash;
          } else if (comp.source.hash === rec.hash) {
            comp.source.hash = renamedRec.hash;
          }
          changed = true;
        }
        if (!changed) continue;
        try {
          this.commitUnlocked(otherId, updated, author, `update component source rename ${id} -> ${newId}`);
          affected.push(otherId);
        } catch { /* keep the rename even if a stale other program could not be updated */ }
      }
    }
    try {
      const sessionFile = path.join(this.dir, "session.json");
      if (fs.existsSync(sessionFile)) {
        const rawSession = JSON.parse(fs.readFileSync(sessionFile, "utf8")) as Record<string, unknown>;
        let changed = false;
        if (rawSession.program === id) { rawSession.program = newId; changed = true; }
        const lr = rawSession.lastRun as Record<string, unknown> | null | undefined;
        if (lr && typeof lr === "object" && lr.program === id) { lr.program = newId; changed = true; }
        if (changed) this.writeJson(sessionFile, rawSession);
      }
    } catch { /* session best effort */ }
    return { record: this.mustGet(newId), check: nextCheck, affected };
  }

  revert(id: string, rev: number, author: RevisionRecord["author"] = "human"): { record: GraphRecord; check: CheckResult } {
    return this.withLock(() => {
      const rec = this.rawGet(id);
      if (!rec) throw new Error("no such program: " + id);
      const dir = this.programDir(id);
      const file = String(rev).padStart(4, "0") + ".json";
      const program = asProgram(JSON.parse(fs.readFileSync(path.join(dir, "rev", file), "utf8")));
      const out = this.commitUnlocked(id, program, author, `revert to revision ${rev}`, undefined, rec.revision);
      return { record: out.record, check: out.check };
    });
  }

  revisionProgram(id: string, rev: number): Program {
    const dir = this.programDir(id);
    const file = String(rev).padStart(4, "0") + ".json";
    return asProgram(JSON.parse(fs.readFileSync(path.join(dir, "rev", file), "utf8")));
  }

  session(): SessionState {
    let raw: unknown;
    try {
      raw = JSON.parse(fs.readFileSync(path.join(this.dir, "session.json"), "utf8"));
    } catch {
      return { ...DEFAULT_SESSION };
    }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ...DEFAULT_SESSION };
    const r = raw as Record<string, unknown>;
    const out: SessionState = { ...DEFAULT_SESSION };
    if (typeof r.program === "string" && /^[a-z][a-z0-9-]*$/i.test(r.program) && !isReservedProgramId(r.program) && this.rawGet(r.program)) out.program = r.program;
    else if (r.program === null) out.program = null;
    if (typeof r.unit === "string" || r.unit === null) out.unit = r.unit;
    if (typeof r.depth === "number" && Number.isInteger(r.depth) && r.depth >= 0 && r.depth <= 3) out.depth = r.depth;
    if (r.lang === "en" || r.lang === "zh") out.lang = r.lang;
    if (typeof r.note === "string") out.note = r.note;
    if (typeof r.selected === "string" || r.selected === null) out.selected = r.selected;
    if (typeof r.gentle === "boolean") out.gentle = r.gentle;
    if (typeof r.updated === "string") out.updated = r.updated;
    out.lastRun = sanitizeLastRun(r.lastRun);
    return out;
  }

  saveSession(patch: Partial<SessionState>): SessionState {
    return this.withLock(() => this.saveSessionUnlocked(patch));
  }

  private saveSessionUnlocked(patch: Partial<SessionState>): SessionState {
    const cur = this.session();
    const next: SessionState = { ...cur, ...patch, updated: new Date().toISOString() };
    if (!isLangValue(next.lang)) next.lang = "en";
    if (!Number.isInteger(next.depth) || next.depth < 0 || next.depth > 3) next.depth = 1;
    if (typeof next.gentle !== "boolean") next.gentle = false;
    if (next.program !== null && (typeof next.program !== "string" || !/^[a-z][a-z0-9-]*$/i.test(next.program) || isReservedProgramId(next.program))) next.program = null;
    if (next.unit !== null && typeof next.unit !== "string") next.unit = null;
    if (next.selected !== null && typeof next.selected !== "string") next.selected = null;
    if (typeof next.note !== "string") next.note = "";
    next.lastRun = sanitizeLastRun(next.lastRun);
    this.writeJson(path.join(this.dir, "session.json"), next);
    return next;
  }

  projectInfo(): ProjectInfo {
    try {
      const raw = JSON.parse(fs.readFileSync(path.join(this.dir, "project.json"), "utf8")) as Partial<ProjectInfo>;
      const okTitle = raw.title && typeof raw.title.en === "string" && typeof raw.title.zh === "string";
      return {
        format: "ordaxis/project@1",
        id: typeof raw.id === "string" && /^[a-z][a-z0-9-]*$/i.test(raw.id) ? raw.id : "ordaxis",
        title: okTitle ? { en: raw.title?.en ?? "ORDAXIS project", zh: raw.title?.zh ?? "ORDAXIS 项目" } : { en: "ORDAXIS project", zh: "ORDAXIS 项目" },
        version: typeof raw.version === "string" ? raw.version : VERSION,
        updated: typeof raw.updated === "string" ? raw.updated : "",
      };
    } catch {
      return { format: "ordaxis/project@1", id: "ordaxis", title: { en: "ORDAXIS project", zh: "ORDAXIS 项目" }, version: VERSION, updated: "" };
    }
  }

  private saveProjectInfo(info: ProjectInfo): void {
    this.writeJson(path.join(this.dir, "project.json"), info);
  }

  exportProject(opts: { id?: string; title?: I18n; ids?: string[] } = {}): ProjectPackage {
    const info = this.projectInfo();
    const ids = opts.ids && opts.ids.length ? opts.ids : this.list().map((p) => p.id);
    const programs: ProjectProgram[] = [];
    for (const id of ids) {
      if (isReservedProgramId(id)) continue;
      const dir = this.programDir(id);
      const log = readLog(path.join(dir, "log.jsonl"));
      const revisions: ProjectRevision[] = [];
      for (const r of log) {
        const file = path.join(dir, "rev", String(r.rev).padStart(4, "0") + ".json");
        let program: Program;
        try {
          program = asProgram(JSON.parse(fs.readFileSync(file, "utf8")));
        } catch {
          continue;
        }
        revisions.push({ rev: r.rev, hash: programHash(program), time: r.time, author: r.author, note: r.note, summary: r.summary, program });
      }
      if (!revisions.length) {
        const rec = this.get(id);
        if (!rec) continue;
        revisions.push({ rev: rec.revision, hash: rec.hash, time: new Date().toISOString(), author: "seed", note: "exported head", summary: "head", program: rec.program });
      }
      revisions.sort((a, b) => a.rev - b.rev);
      const head = this.get(id);
      programs.push({ id, title: head?.program.title ?? revisions[revisions.length - 1]?.program.title ?? { en: id, zh: id }, revisions });
    }
    const title = opts.title && typeof opts.title.en === "string" && typeof opts.title.zh === "string" ? opts.title : info.title;
    const pid = opts.id && /^[a-z][a-z0-9-]*$/i.test(opts.id) ? opts.id : info.id;
    const assets: { path: string; text: string }[] = [];
    try {
      const hostDir = path.join(this.dir, "host");
      for (const f of fs.readdirSync(hostDir).sort()) {
        if (!/^[A-Za-z0-9_-]{1,64}\.json$/.test(f)) continue;
        assets.push({ path: `host/${f}`, text: fs.readFileSync(path.join(hostDir, f), "utf8") });
      }
    } catch { /* no host state */ }
    return {
      format: "ordaxis/project@1",
      id: pid,
      title,
      version: info.version,
      exportedAt: new Date().toISOString(),
      assets,
      programs,
    };
  }

  importProject(raw: unknown, conflict: "skip" | "rename" | "replace" = "skip"): ImportResult {
    return this.withLock(() => this.importProjectUnlocked(raw, conflict));
  }

  private importProjectUnlocked(raw: unknown, conflict: "skip" | "rename" | "replace" = "skip"): ImportResult {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("project package must be a JSON object");
    const pkg = raw as Record<string, unknown>;
    if (pkg.format !== "ordaxis/project@1") throw new Error("unsupported project format: " + String(pkg.format));
    if (!Array.isArray(pkg.programs) || pkg.programs.length === 0) throw new Error("project package has no programs");
    if (pkg.assets !== undefined && !Array.isArray(pkg.assets)) throw new Error("project assets must be a list");
    const assetItems: { path: string; text: string }[] = [];
    if (Array.isArray(pkg.assets)) {
      for (const rawAsset of pkg.assets) {
        if (!rawAsset || typeof rawAsset !== "object" || Array.isArray(rawAsset)) throw new Error("project asset must be an object");
        const asset = rawAsset as Record<string, unknown>;
        const ap = typeof asset.path === "string" ? asset.path : "";
        if (!/^host\/[A-Za-z0-9_-]{1,64}\.json$/.test(ap)) throw new Error("unsupported project asset path: " + ap);
        if (typeof asset.text !== "string") throw new Error("project asset text must be text");
        try { JSON.parse(asset.text); } catch { throw new Error("project asset is not valid JSON: " + ap); }
        assetItems.push({ path: ap, text: asset.text });
      }
    }
    const pkgTitle = isI18n(pkg.title) ? pkg.title : { en: "ORDAXIS project", zh: "ORDAXIS 项目" };
    const pkgId = typeof pkg.id === "string" && /^[a-z][a-z0-9-]*$/i.test(pkg.id) ? pkg.id : "ordaxis";

    type Prepared = { id: string; title: I18n; revisions: ProjectRevision[]; mode: "new" | "skip" | "rename" | "replace" };
    const prepared: Prepared[] = [];
    const seen = new Set<string>();
    for (const rawProg of pkg.programs) {
      if (!rawProg || typeof rawProg !== "object" || Array.isArray(rawProg)) throw new Error("each project program must be an object");
      const pp = rawProg as Record<string, unknown>;
      const id = typeof pp.id === "string" ? pp.id : "";
      if (!/^[a-z][a-z0-9-]*$/i.test(id)) throw new Error("invalid program id in project package: " + id);
      if (isReservedProgramId(id)) throw new Error("reserved program id in project package: " + id);
      if (seen.has(id)) throw new Error("duplicate program id in project package: " + id);
      seen.add(id);
      const title = isI18n(pp.title) ? pp.title : null;
      if (!title) throw new Error(`program ${id} needs a bilingual title in the package`);
      if (!Array.isArray(pp.revisions) || pp.revisions.length === 0) throw new Error(`program ${id} has no revisions`);
      const revisions: ProjectRevision[] = [];
      const revSeen = new Set<number>();
      for (const rr of pp.revisions) {
        if (!rr || typeof rr !== "object" || Array.isArray(rr)) throw new Error(`program ${id} has a malformed revision`);
        const rv = rr as Record<string, unknown>;
        const rev = typeof rv.rev === "number" && Number.isInteger(rv.rev) && rv.rev >= 1 ? rv.rev : 0;
        if (!rev || revSeen.has(rev)) throw new Error(`program ${id} has an invalid or duplicate revision number`);
        revSeen.add(rev);
        let program: Program;
        try {
          program = asProgram(rv.program);
        } catch (e) {
          throw new Error(`program ${id} revision ${rev}: ${(e as Error).message}`);
        }
        if (program.id !== id) throw new Error(`program ${id} revision ${rev} has a mismatched internal id ${program.id}`);
        const check = checkProgram(program);
        if (!check.ok) throw new Error(`program ${id} revision ${rev} is not well-formed: ${check.errors[0]?.en ?? "invalid"}`);
        const hash = programHash(program);
        if (typeof rv.hash === "string" && rv.hash !== hash) throw new Error(`program ${id} revision ${rev} hash does not match its graph`);
        const authorRaw = typeof rv.author === "string" && ["seed", "human", "agent", "graph", "system"].includes(rv.author) ? rv.author : "seed";
        revisions.push({
          rev,
          hash,
          time: typeof rv.time === "string" ? rv.time : new Date().toISOString(),
          author: authorRaw as RevisionRecord["author"],
          note: typeof rv.note === "string" ? rv.note : "imported",
          summary: typeof rv.summary === "string" ? rv.summary : `imported · ${check.units.length} units`,
          program,
        });
      }
      revisions.sort((a, b) => a.rev - b.rev);
      const exists = fs.existsSync(path.join(this.programDir(id), "head.json"));
      let mode: Prepared["mode"] = "new";
      if (exists) mode = conflict;
      prepared.push({ id, title, revisions, mode });
    }

    const result: ImportResult = { imported: [], skipped: [], renamed: [], replaced: [] };
    const usedIds = new Set(this.list().map((p) => p.id));
    for (const item of prepared) {
      if (item.mode === "skip") {
        result.skipped.push(item.id);
        continue;
      }
      let targetId = item.id;
      let revisions = item.revisions;
      if (item.mode === "rename") {
        let n = 2;
        let candidate = `${item.id}-${n}`;
        while (usedIds.has(candidate) || fs.existsSync(path.join(this.programDir(candidate), "head.json")) || prepared.some((x) => x !== item && x.id === candidate)) {
          n += 1;
          candidate = `${item.id}-${n}`;
        }
        targetId = candidate;
        revisions = revisions.map((r) => {
          const program = cloneProgram(r.program);
          program.id = targetId;
          return { ...r, hash: programHash(program), note: `imported as ${targetId}`, program };
        });
        result.renamed.push(targetId);
      } else if (item.mode === "replace") {
        result.replaced.push(targetId);
      } else {
        result.imported.push(targetId);
      }
      usedIds.add(targetId);
      const dir = this.programDir(targetId);
      const stagingRoot = path.join(this.dir, "staging");
      fs.mkdirSync(stagingRoot, { recursive: true });
      const suffix = tempSuffix();
      const stageDir = path.join(stagingRoot, `${targetId}-new-${suffix}`);
      const backupDir = path.join(stagingRoot, `${targetId}-old-${suffix}`);
      try {
        fs.mkdirSync(path.join(stageDir, "rev"), { recursive: true });
        for (const rv of revisions) this.writeJson(path.join(stageDir, "rev", String(rv.rev).padStart(4, "0") + ".json"), rv.program);
        const head = revisions[revisions.length - 1] as ProjectRevision;
        this.writeJson(path.join(stageDir, "head.json"), head.program);
        const entries = revisions.map((r) => ({ rev: r.rev, hash: r.hash, time: r.time, author: r.author, note: r.note, summary: r.summary }));
        this.writeLog(path.join(stageDir, "log.jsonl"), entries);
        fs.mkdirSync(path.dirname(dir), { recursive: true });
        if (fs.existsSync(dir)) fs.renameSync(dir, backupDir);
        try {
          fs.renameSync(stageDir, dir);
        } catch (e) {
          if (fs.existsSync(backupDir) && !fs.existsSync(dir)) fs.renameSync(backupDir, dir);
          throw e;
        }
        if (fs.existsSync(backupDir)) fs.rmSync(backupDir, { recursive: true, force: true });
      } finally {
        if (fs.existsSync(stageDir)) fs.rmSync(stageDir, { recursive: true, force: true });
        if (fs.existsSync(backupDir) && fs.existsSync(dir)) fs.rmSync(backupDir, { recursive: true, force: true });
      }
      this.cache.delete(targetId);
    }
    for (const asset of assetItems) {
      const dest = path.join(this.dir, asset.path);
      const tmp = dest + ".tmp-" + tempSuffix();
      fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 448 });
      fs.writeFileSync(tmp, asset.text);
      try { fs.chmodSync(tmp, 384); } catch { /* best effort */ }
      fs.renameSync(tmp, dest);
    }
    const info = this.projectInfo();
    this.saveProjectInfo({ ...info, id: pkgId, title: pkgTitle, updated: new Date().toISOString() });
    return result;
  }

  private writeJson(file: string, value: unknown): void {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 448 });
    const tmp = file + ".tmp-" + tempSuffix();
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n");
    try { fs.chmodSync(tmp, 384); } catch { /* best effort */ }
    fs.renameSync(tmp, file);
  }

  private writeLog(file: string, entries: unknown[]): void {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 448 });
    const tmp = file + ".tmp-" + tempSuffix();
    const body = entries.map((e) => JSON.stringify(e)).join("\n") + (entries.length ? "\n" : "");
    fs.writeFileSync(tmp, body);
    try { fs.chmodSync(tmp, 384); } catch { /* best effort */ }
    fs.renameSync(tmp, file);
  }
}

function isI18n(v: unknown): v is I18n {
  return !!v && typeof v === "object" && !Array.isArray(v) && typeof (v as Record<string, unknown>).en === "string" && typeof (v as Record<string, unknown>).zh === "string";
}

function isLangValue(v: unknown): v is "en" | "zh" {
  return v === "en" || v === "zh";
}

function sanitizeLastRun(v: unknown): SessionState["lastRun"] {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const r = v as Record<string, unknown>;
  const program = typeof r.program === "string" && r.program && !isReservedProgramId(r.program) ? r.program : "";
  const unit = typeof r.unit === "string" && r.unit ? r.unit : "";
  const args = Array.isArray(r.args) ? r.args : null;
  const step = typeof r.step === "number" && Number.isInteger(r.step) && r.step >= 0 ? r.step : -1;
  const status = typeof r.status === "string" && ["ready", "running", "done", "error", "paused"].includes(r.status) ? r.status : "";
  const hash = typeof r.hash === "string" && /^[0-9a-f]{64}$/.test(r.hash) ? r.hash : "";
  if (!program || !unit || !args || step < 0 || !status || !hash) return null;
  const replayable = typeof r.replayable === "boolean" ? r.replayable : undefined;
  return { program, unit, args, step, status, hash, ...(replayable !== undefined ? { replayable } : {}) };
}

function readLog(file: string): RevisionRecord[] {
  try {
    return fs
      .readFileSync(file, "utf8")
      .split("\n")
      .filter((l) => l.trim())
      .map((l) => JSON.parse(l) as RevisionRecord);
  } catch {
    return [];
  }
}
