# Controlled TypeScript

ORDAXIS is implemented in TypeScript, but not in the whole of it. A small,
mechanically enforced subset keeps the implementation auditable, deterministic,
and free of a build or dependency surface. This is characteristic 7 of the
product baseline, and it is a property of the **implementation** only: an ORDAXIS
program contains no TypeScript at all.

## Runtime model

* Node.js ≥ 26 runs the `.ts` sources directly (type stripping). There is no
  compile step for the server, CLI or MCP transports.
* The browser client is served by calling Node's `stripTypeScriptTypes` on
  `src/web/app.ts` at request time. The same file is the only client source; no
  generated `app.js` is committed.
* Only **erasable** syntax is allowed: no `enum`, no `namespace`, no parameter
  properties. This is what makes native execution possible.
* There are no runtime dependencies. `typescript` is not required to run the
  product; a `tsc` on `PATH` is used by the development gate.

## The subset

Enforced by `scripts/check-controlled.ts` (tsc + a source scan). The scan removes
comments, string/regex literals and template literal text while preserving code
inside `${…}` interpolations, so prose cannot trip a rule and interpolation code
is still audited. The gate scans itself as well as `src/`, `tests/` and
`scripts/`.

| rule | requirement |
| - | - |
| `strict` | `tsc --noEmit` with `strict`, `noUncheckedIndexedAccess`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, `noUnusedLocals` |
| `no-any` | no `any` in source (the word, `: any`, `<any>`, `as any`) |
| `no-double-cast` | no `unknown as T` escape hatch |
| `no-ts-suppression` | no `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck` |
| `no-eval` / `no-new-function` / `no-with` | no dynamic code |
| `no-commonjs` | no `require()`; ES modules only |
| `no-enum-or-namespace` | erasable syntax only |
| `no-var` | `const` / `let` only |
| `no-parameter-properties` | no `constructor(public/private/protected/readonly x)` parameter properties |
| `allowed-imports` | only declared Node host modules or relative paths |
| `no-exit-in-kernel` | `process.exit` only in the CLI, scripts and the MCP stdio close |
| `no-timers-in-kernel` | timers only in HTTP/EventSource and the web client |
| `deterministic-kernel` | no `Math.random`/`Date.now` in the kernel except revision metadata and elapsed time |

The host surface itself is declared in `src/types/host.d.ts`: `fs`, `path`, `os`,
`crypto`, `http`, `url`, `readline`, `module`, `child_process` (gate/verify), and
the few globals used. `@types/node` is not installed, so no other host API is
visible to the implementation. Adding a capability is a reviewable change to one
small file.

## What the implementation may not do

* It may not embed a second interpreter for some other language.
* It may not treat text as a program: the only program representation is the
  graph object. Operators are a closed registry; there is no `eval` operator.
* It may not read the drawing (`layout.ts`) in the machine or the checker.
* It may not make pure program results depend on wall-clock time, randomness,
  locale, depth or language. The active-execution safety bound is outside pure
  semantics and excludes idle time between user steps.
* It may not introduce a runtime dependency; Debian and Node are the whole
  platform.

## The program language is not TypeScript

The controlled base describes the **engine**. A user program is a graph of
DRAKON icons whose actions name operators from the registry. An action's
arguments are expressions over literals, names and pure operators; there is no
field anywhere in the workspace that accepts source code. The client's editor
constructs expressions from typed controls (variable picker, operator picker,
typed literal input). This is what makes the graph, rather than text, the
authoritative object (characteristics 1 and 8).

## Verification

```
npm run typecheck          # tsc -p tsconfig.json
npm run lint:controlled    # the scan above
node scripts/check-controlled.ts
```

Current output:

```
controlled TypeScript
  files      all src/, tests/, scripts/ TypeScript files (including the gate)
  settings   strict · noUncheckedIndexedAccess · noImplicitOverride · noEmit
  typecheck  clean
  subset     clean
```

The same gate runs first in `node scripts/verify.ts`, so a release cannot be
verified while violating the subset. The scan covers every TypeScript file in
the project's `tsconfig.json` source set: `src/`, `tests/` and `scripts/`.
Test/script tooling is scanned for the same safety rules (`no-any`, `no-eval`,
imports, etc.) with narrow, documented exemptions for CLI timers/exit and
deterministic-kernel rules.

Network access is an explicit effect (`net/get`), never a hidden capability of
the kernel or the client. Its whitelist and redirect checks live in
`src/kernel/net.ts`; the one-request child is `src/kernel/net-fetch.ts`.
