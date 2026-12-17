// MCP transport (JSON-RPC 2.0 over stdio or HTTP).
//
// The tool names are a thin spelling of the shared dispatcher: `graph_patch`
// calls `graph.patch`, which is the same method the workspace calls. An agent
// therefore operates on the authoritative graph, not on a shadow text format.

import { createInterface } from "node:readline";
import type { Api } from "../kernel/api.ts";
import { ApiError } from "../kernel/api.ts";
import { METHOD_NAMES, API_METHODS, THEMES } from "../kernel/rules.ts";
import { SELF_ID } from "../kernel/model.ts";
import { VERSION } from "../kernel/version.ts";

interface ToolSchema {
  description: string;
  inputSchema: Record<string, unknown>;
}

function toolName(method: string): string {
  return method.replace(".", "_");
}

function methodFor(tool: string): string | undefined {
  return METHOD_NAMES.find((m) => toolName(m) === tool);
}

const ID = { type: "string", description: "program id" };
const LANG = { type: "string", enum: ["en", "zh"], description: "language of human-readable text" };
const DEPTH = { type: "integer", minimum: 0, maximum: 3, description: "observation depth: L0 overview, L1 silhouette, L2 detail, L3 runtime" };

const SCHEMAS: Record<string, ToolSchema> = {
  "system_info": { description: "Version, platform, languages, data location and engine summary.", inputSchema: { type: "object", properties: {} } },
  "system_kernel": { description: "The live kernel tables: value shapes, node kinds, rules, operators, machine cycle, dispatcher methods.", inputSchema: { type: "object", properties: {} } },
  "system_selfcheck": { description: "Run conformance checks against the live system (graphs, self-model, Turing demo, self-modification, identity).", inputSchema: { type: "object", properties: {} } },
  "system_registry": { description: "The operator registry with formal signatures, laws and bilingual documentation.", inputSchema: { type: "object", properties: { lang: LANG } } },
  "graph_list": { description: "List every program with revision, hash, unit/icon counts and runnability.", inputSchema: { type: "object", properties: {} } },
  "graph_read": { description: "Read the authoritative graph of a program (the full JSON object, not a rendering).", inputSchema: { type: "object", properties: { id: ID, lang: LANG }, required: ["id"] } },
  "graph_layout": { description: "Derive the DRAKON drawing of one unit at a depth. The drawing is derived, never stored.", inputSchema: { type: "object", properties: { id: ID, unit: { type: "string" }, depth: DEPTH, lang: LANG }, required: ["id"] } },
  "graph_view": { description: "Progressive observation payload. L0 is the call graph of units; L1–L3 are the silhouette at increasing detail; L3 can include a live run.", inputSchema: { type: "object", properties: { id: ID, unit: { type: "string" }, depth: DEPTH, lang: LANG, run: { type: "string" } }, required: ["id"] } },
  "graph_explain": { description: "Explain one icon: its kind, rule, type, operator signature and names in scope.", inputSchema: { type: "object", properties: { id: ID, block: { type: "string" }, lang: LANG }, required: ["id", "block"] } },
  "graph_validate": { description: "Check a stored program, or a candidate program object, without committing anything.", inputSchema: { type: "object", properties: { id: ID, program: { type: "object" }, lang: LANG } } },
  "graph_optimize": { description: "Apply traceable mathematics-based constant folding; returns the optimized graph, before/after hashes and each fold with its operator law. Set apply=true to commit a new revision.", inputSchema: { type: "object", properties: { id: ID, apply: { type: "boolean" }, author: { type: "string", enum: ["human", "agent"] }, note: { type: "string" } }, required: ["id"] } },
  "graph_patch": { description: "Apply atomic, validated graph edits and commit a new revision. Operations: set-op{block,opName}, set-arg{block,arg,expr}, set-lit{block,arg,value}, set-var{block,arg,name}, set-args{block,args}, set-call{block,unit,into?}, set-into{block,name}, set-ret{block,expr}, set-cond{block,expr}, set-op-at{block,arg,path,opName}, set-lit-at{block,arg,path,value}, set-title{unit?,title}, set-note{block,note}, insert{unit,after,block}, insert-before{unit,before,block}, insert-into{owner,arm,when?,block,index?}, add-unit{unit}, remove-unit{unit}, set-entry{unit}, set-params{unit,params}, set-result{unit,result}, delete{block}, wrap{block,kind:\"if\"|\"loop\"|\"case\",cond?,when?}, add-arm{block,when}, remove-arm{block,when}, remove-component{componentId}, update-component{componentId,program,title?,sourceId?,sourceHash?,sourceRevision?}, rename-var{unit,from,to}, rename-unit{from,to}, rename-var-all{from,to}, duplicate{block,newId,after?}, move-block{block,unit,after}. Expressions are {lit:v}, {var:name} or {op:name,args:[...]}.", inputSchema: { type: "object", properties: { id: ID, ops: { type: "array", items: { type: "object" } }, note: { type: "string" }, author: { type: "string", enum: ["human", "agent"] } }, required: ["id", "ops"] } },
  "graph_revert": { description: "Restore an earlier revision as a new head revision.", inputSchema: { type: "object", properties: { id: ID, revision: { type: "integer" } }, required: ["id", "revision"] } },
  "graph_delete": { description: "Delete a program, its revision history and its session references. Requires explicit confirm:true. Set trash=true to keep a recoverable copy under the data directory trash/ folder; reserved system/self-model ids are refused.", inputSchema: { type: "object", properties: { id: ID, confirm: { type: "boolean" }, trash: { type: "boolean" } }, required: ["id", "confirm"] } },
  "graph_create": { description: "Create a new empty program. The title must contain non-empty English and Chinese text.", inputSchema: { type: "object", properties: { id: ID, title: { type: "object", properties: { en: { type: "string" }, zh: { type: "string" } }, required: ["en", "zh"] } }, required: ["id", "title"] } },
  "graph_diff": { description: "Structural diff and call-site impact between two revisions.", inputSchema: { type: "object", properties: { id: ID, from: { type: "integer" }, to: { type: "integer" } }, required: ["id"] } },
  "graph_rename": { description: "Rename a program id and/or bilingual title.", inputSchema: { type: "object", properties: { id: ID, newId: ID, title: { type: ["string", "object"] }, author: { type: "string", enum: ["human", "agent"] } }, required: ["id"] } },
  "project_info": { description: "Project-level metadata (id, title, version, updated).", inputSchema: { type: "object", properties: {} } },
  "project_search": { description: "Search programs, units, icons, operators and expressions across the project.", inputSchema: { type: "object", properties: { query: { type: "string" }, programs: { type: "array", items: ID }, limit: { type: "integer", minimum: 1, maximum: 500 } }, required: ["query"] } },
  "project_refactor": { description: "Preview or apply a project-wide rename-unit or rename-var-all refactor with validation and per-program impact.", inputSchema: { type: "object", properties: { kind: { type: "string", enum: ["rename-unit", "rename-var-all"] }, from: { type: "string" }, to: { type: "string" }, programs: { type: ["array", "string"], items: ID }, apply: { type: "boolean" }, author: { type: "string", enum: ["human", "agent"] }, note: { type: "string" } }, required: ["kind", "from", "to"] } },
  "project_export": { description: "Export a portable project package containing programs with their full revision histories and metadata.", inputSchema: { type: "object", properties: { id: { type: "string" }, title: { type: ["string", "object"] }, ids: { type: "array", items: { type: "string" } } } } },
  "project_import": { description: "Import a project package (.ordpkg JSON) with skip/rename/replace conflict handling and full validation before any write.", inputSchema: { type: "object", properties: { package: { type: "object" }, conflict: { type: "string", enum: ["skip", "rename", "replace"] } }, required: ["package"] } },
  "run_start": { description: "Start a deterministic run of a program (or the derived self-model). Returns a run id and the first state. Optional seek fast-forwards deterministically.", inputSchema: { type: "object", properties: { id: ID, unit: { type: "string" }, args: { type: "array" }, maxSteps: { type: "integer" }, seek: { type: "integer" } }, required: ["id"] } },
  "run_step": { description: "Advance a run by n icons (default 1, at most 50000) and return the state, trace and output.", inputSchema: { type: "object", properties: { run: { type: "string" }, n: { type: "integer", minimum: 1, maximum: 50000 } }, required: ["run"] } },
  "run_finish": { description: "Run to completion or to a step budget. Returns the final state.", inputSchema: { type: "object", properties: { run: { type: "string" }, maxSteps: { type: "integer" } }, required: ["run"] } },
  "run_state": { description: "Current state, values, output, trace and patch history of a run.", inputSchema: { type: "object", properties: { run: { type: "string" } }, required: ["run"] } },
  "lesson_list": { description: "List algorithm-assignment exercises (task, blanks, checks).", inputSchema: { type: "object", properties: {} } },
  "lesson_check": { description: "Grade an exercise by running its checks; returns per-check results.", inputSchema: { type: "object", properties: { id: ID }, required: ["id"] } },
  "session_get": { description: "Read the human's saved working position (program, unit, depth, language, note, last run).", inputSchema: { type: "object", properties: {} } },
  "session_put": { description: "Save the human's working position and theme. lastRun, when present, must be null or a fully validated record.", inputSchema: { type: "object", properties: { program: { type: "string" }, unit: { type: "string" }, depth: { type: "integer", minimum: 0, maximum: 3 }, lang: { type: "string", enum: ["en", "zh"] }, note: { type: "string" }, selected: { type: "string" }, gentle: { type: "boolean" }, theme: { type: "string", enum: THEMES }, lastRun: { type: ["object", "null"], properties: { program: { type: "string" }, unit: { type: "string" }, args: { type: "array" }, step: { type: "integer", minimum: 0 }, status: { type: "string", enum: ["ready", "running", "done", "error", "paused"] }, hash: { type: "string" }, replayable: { type: "boolean" } }, required: ["program", "unit", "args", "step", "status", "hash"] } } } },
};

function tools(): Record<string, unknown>[] {
  return API_METHODS.map((m) => {
    const name = toolName(m.name);
    const s = SCHEMAS[name] ?? { description: m.en, inputSchema: { type: "object", properties: {} } };
    return {
      name,
      title: m.name,
      description: `${s.description} (dispatcher method: ${m.name})`,
      inputSchema: s.inputSchema,
      annotations: { readOnlyHint: /^(graph_read|graph_list|graph_view|graph_layout|graph_explain|graph_validate|graph_diff|project_search|system_|run_state|session_get|lesson_list)/.test(name) },
    };
  });
}

interface Rpc {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export function mcpHandle(api: Api, raw: unknown): unknown {
  if (Array.isArray(raw)) {
    const out = raw.map((m) => handleOne(api, m as Rpc)).filter((x) => x !== null);
    return out.length ? out : null;
  }
  return handleOne(api, raw as Rpc);
}

function handleOne(api: Api, msg: Rpc): unknown {
  const id = msg?.id ?? null;
  if (!msg || typeof msg !== "object" || typeof msg.method !== "string") return rpcError(id, -32600, "invalid request");
  const method = msg.method;
  const params = msg.params && typeof msg.params === "object" ? msg.params : {};
  try {
    switch (method) {
      case "initialize":
        return rpcResult(id, {
          protocolVersion: typeof params.protocolVersion === "string" ? params.protocolVersion : "2024-11-05",
          capabilities: { tools: { listChanged: false }, resources: { subscribe: false, listChanged: false } },
          serverInfo: { name: "ordaxis", title: "ORDAXIS", version: VERSION },
          instructions: "ORDAXIS is a graph-native programming system. Read the authoritative graph with graph_read, edit it with graph_patch (validated atomic revisions), inspect it with graph_view/graph_explain, and run it with run_start/run_step. The same methods serve the human workspace; revisions you make appear there immediately.",
        });
      case "notifications/initialized":
      case "notifications/cancelled":
      case "notifications/roots/list_changed":
        return null;
      case "ping":
        return rpcResult(id, {});
      case "tools/list":
        return rpcResult(id, { tools: tools() });
      case "tools/call": {
        const name = typeof params.name === "string" ? params.name : "";
        const m = methodFor(name);
        if (!m) return rpcError(id, -32602, "unknown tool: " + name);
        const args = params.arguments && typeof params.arguments === "object" ? (params.arguments as Record<string, unknown>) : {};
        try {
          const result = api.call(m, args, "mcp");
          return rpcResult(id, {
            content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
            structuredContent: result,
            isError: false,
          });
        } catch (e) {
          const err = e instanceof ApiError ? e : new ApiError("E-INTERNAL", (e as Error).message, "内部错误");
          return rpcResult(id, {
            content: [{ type: "text", text: `${err.code}: ${err.en}\n${err.zh}` }],
            structuredContent: { error: { code: err.code, en: err.en, zh: err.zh, details: err.details } },
            isError: true,
          });
        }
      }
      case "resources/list": {
        const programs = api.store.list();
        const list = [
          { uri: "ordaxis://programs", name: "programs", title: "Program index", mimeType: "application/json" },
          { uri: `ordaxis://program/${SELF_ID}`, name: SELF_ID, title: "ORDAXIS self-description", mimeType: "application/json" },
          { uri: "ordaxis://registry", name: "registry", title: "Operator registry", mimeType: "application/json" },
          ...programs.map((p) => ({ uri: `ordaxis://program/${p.id}`, name: p.id, title: p.title.en, mimeType: "application/json" })),
        ];
        return rpcResult(id, { resources: list });
      }
      case "resources/read": {
        const uri = typeof params.uri === "string" ? params.uri : "";
        let value: unknown;
        if (uri === "ordaxis://programs") value = api.call("graph.list");
        else if (uri === "ordaxis://registry") value = api.call("system.registry", { lang: "en" });
        else if (uri.startsWith("ordaxis://program/")) {
          const pid = uri.slice("ordaxis://program/".length);
          value = api.call("graph.read", { id: pid, lang: "en" });
        } else return rpcError(id, -32602, "unknown resource: " + uri);
        return rpcResult(id, { contents: [{ uri, mimeType: "application/json", text: JSON.stringify(value, null, 2) }] });
      }
      case "prompts/list":
        return rpcResult(id, { prompts: [] });
      default:
        if (method.startsWith("notifications/")) return null;
        return rpcError(id, -32601, "method not found: " + method);
    }
  } catch (e) {
    return rpcError(id, -32603, (e as Error).message);
  }
}

function rpcResult(id: unknown, result: unknown): Record<string, unknown> {
  return { jsonrpc: "2.0", id, result };
}
function rpcError(id: unknown, code: number, message: string): Record<string, unknown> {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

/** Newline-delimited JSON-RPC over stdio (the MCP stdio transport). */
export function serveMcpStdio(api: Api): void {
  const rl = createInterface({ input: process.stdin, terminal: false });
  rl.on("line", (line: string) => {
    const text = line.trim();
    if (!text) return;
    let msg: unknown;
    try {
      msg = JSON.parse(text);
    } catch {
      process.stdout.write(JSON.stringify(rpcError(null, -32700, "parse error")) + "\n");
      return;
    }
    const out = mcpHandle(api, msg);
    if (out !== null) process.stdout.write(JSON.stringify(out) + "\n");
  });
  rl.on("close", () => process.exit(0));
}
