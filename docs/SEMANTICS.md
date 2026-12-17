# Semantics

This document defines the object ORDAXIS executes and the rules its checker
enforces. The implementation is a direct transcription: `src/kernel/types.ts`
(unification), `validate.ts` (rules W1–W11), `cfg.ts` (flattening), `machine.ts`
(transition relation), `patch.ts` (graph edits). Tests in `tests/core.test.ts`
exercise the definitions, not a parallel model.

Notation: `ℤ` integers, `𝔹` booleans, `𝕊` UTF-8 text, `V` the value universe,
`Γ` a typing environment (name → type), `ρ` a runtime environment, `σ` a machine
state.

## 1. Values

```
v ::= ·                     unit (one value)
    | n                     n ∈ ℤ, arbitrary precision
    | true | false
    | s                     s ∈ 𝕊
    | [v₁ … vₙ]             homogeneous lists (mathematically unbounded length)
    | {k₁: v₁ … kₙ: vₙ}    records: finite maps from text keys
```

There are exactly six shapes. The mathematical value model is unbounded
(arbitrary-precision integers and arbitrarily long lists/text); concrete runs
apply the explicit resource budgets listed in §7 as a host-safety policy, not as
a different type system. There is no null, float, or reference. A record is
the only object-like shape: a finite map from text keys to values, used for JSON,
page metadata, task boards and persisted state. Lists and records are **values**:
`list/set`, `list/push`, `core/set-key` and `core/merge` return a new value; no
aliasing can make two parts of a program observe each other. Equality is
structural and total (`core/eq`).

Integers are arbitrary precision (`BigInt`), so arithmetic is a genuine
arbitrary-precision counter, not a 64-bit approximation; the machine rejects a
single value or expression estimated to exceed the documented bit/byte/item
budgets rather than silently wrapping. `int/div` truncates toward zero;
`int/mod` takes the sign of the dividend.

## 2. Types

```
T ::= Unit | Int | Bool | Text | List T | Record | Any | α
```

`Any` is the top of the lattice: it unifies with every type, and is used where
an operator is deliberately polymorphic in its plumbing (`core/print`,
`sys/patch`, the empty list). `α` is a type variable, instantiated freshly for
each occurrence of an operator, so two uses of `core/eq` never share an
instantiation.

A substitution `σ` is a finite map from variable ids to types. Unification
extends it:

```
σ ⊢ Any ~ T            ⇒ σ
σ ⊢ T ~ Any            ⇒ σ
σ ⊢ α ~ T              (α ∉ FV(T), occurs check) ⇒ σ[α ↦ T]
σ ⊢ List T₁ ~ List T₂  ⇒ unify(T₁, T₂, σ)
σ ⊢ Int ~ Int, Bool ~ Bool, Text ~ Text, Unit ~ Unit ⇒ σ
otherwise              ⇒ failure(T₁, T₂)
```

`resolve(T, σ)` applies the substitution; a result still containing a variable
is reported as `Any` for display. Function signatures are written in the
registry as `(name: T …) → T`; `instantiate` freshens all lowercase variables
of a whole signature at once (so `core/eq : (a, a) → Bool` forces both operands
to one type).

## 3. Programs

A program `P` is a finite map of units plus a distinguished entry:

```
P  ::= (units, entry)                 entry ∈ dom units
unit ::= (id, params, result, body)
params ::= [(x₁, T₁) … (xₙ, Tₙ)]
body ::= [b₁ … bₙ]                    n ≥ 1

b ::= act(id, op, {name: e}, into?)   effect
    | call(id, u, {name: e}, into?)   unit invocation
    | if(id, e, body₊, body₋)         question: yes arm, no arm
    | case(id, e, [(vᵢ, bodyᵢ)], body₀) multi-way branch on literals
    | loop(id, e, body)               test at the head
    | ret(id, e)                      end icon (terminal)

e ::= lit v | var x | op(e₁ … eₙ)     pure expression
```

Every icon has an id unique in the program; ids are the addressing scheme used
by the inspector, patches, agents and the running cursor. Structure is *inside*
the icons: there is no free edge table, no `goto`, and therefore no way to
express a crossing jump. This is a concrete syntax for a DRAKON silhouette.

The on-disk form is JSON (`format: "ordaxis/graph@1"`), read and written only by
`src/kernel/ir.ts`. Patches never edit JSON text; they edit the parsed graph.

## 4. The control-flow graph

`flatten(P, u)` produces an explicit typed graph `G = (N, E, π)`:

```
node kinds and out-ports
  begin      next
  act        next
  call       next
  question   yes, no
  case       case:v₁ … case:vₙ, else
  loopHead   body, exit          (extra in-port: back)
  loopEnd    back
  ret        —                   (terminal; a DRAKON end icon has no exit)
  end        —                   (only for a fall-through unit; W5 forbids it)
```

`E` is a set of edges `(from, port) → to`. Each `(node, port)` has exactly one
outgoing edge (`analyze` checks this). A node may have several incoming edges;
that is a **merge**, and it is how branches rejoin. `loopEnd.back` is the only
kind of back edge; it points to its `loopHead`.

Flattening is total and deterministic. The drawing (`layout.ts`) is a function of
this graph: it emits exactly the same edge ids and never invents an edge.

## 5. Well-formedness

`WF(P)` holds when all of the following do; each failure is a diagnostic with
the rule id and the offending icon.

```
W1   unit ids distinct, valid; entry exists; titles and params well formed
W2   icon ids unique across the program, valid
W3   every unit body is non-empty
W4   an end icon is the last icon of the sequence that contains it
W5   every path through a unit reaches an end icon or provably diverges
W6   every named operator exists; pure operators only in expressions,
     effect operators only as action icons; argument names match the signature
W7   every call target exists, supplies exactly the callee's parameters,
     and its result type unifies with the binding
W8   every expression is well typed by unification
W9   a name is bound before use on every path (definite assignment)
W10  case arms have distinct literals of the scrutinee's type
W11  no unfilled blanks remain (a draft is well formed but not runnable)
```

W5 uses the following total predicate on sequences:

```
flow([b₁ … bₙ]) = terminal  iff some bᵢ is terminal before the end
terminal(ret) = true
terminal(loop while true) = true            (provable divergence)
terminal(if c then A else B) = flow(A) ∧ flow(B)
terminal(case …) = flow(every arm) ∧ flow(else)
otherwise false
```

An endless loop is accepted; a body that can fall off its end is not.

## 6. Typing

Judgements are `Γ ⊢ e : T` and `Γ ⊢ b : Γ′` (the environment after an icon).

```
(T-LIT)   Γ ⊢ lit v : typeof(v)
(T-VAR)   x ∈ dom Γ
          ─────────────────
          Γ ⊢ var x : Γ(x)
(T-OP)    Γ ⊢ eᵢ : Tᵢ′    σ ⊢ Tᵢ ~ Tᵢ′  (i = 1…n)
          ───────────────────────────────────────
          Γ ⊢ op(e₁…eₙ) : σ(Tₒ)
```

where `Tᵢ → Tₒ` is a fresh instance of the operator's signature. For an action
icon, arguments are checked against the signature and `into` (if present) binds
the instantiated result; `core/set` requires a binding. For a call, the same
discipline applies with the callee's parameter and result types.

Environment threading:

```
act / call        Γ′ = Γ, x : T        (x = into; a re-binding must unify)
if                Γ′ = Γ ⊓ Γ₊ ⊓ Γ₋     (names defined on both paths, same type)
case              Γ′ = Γ ⊓ (⊓ᵢ Γᵢ) ⊓ Γ₀
loop              Γ′ = Γ               (the body may run zero times)
ret               value unifies with the unit result
```

`Γ₁ ⊓ Γ₂` keeps a name only if it is bound on **every** path with compatible
types. This is a deliberate, simple soundness rule: an assignment in only one
arm is not definite after the join, and W9 reports a later use.

## 7. The machine

A configuration is

```
σ = (frames, output, notes, counts, patches, steps)
frame = (unit, cursor, ρ)
```

with `cursor` a node id or a port edge. The transition relation is a total
function on well-formed, well-typed programs, except for the fault cases below.

```
begin      cursor ← the unique next edge
act        evaluate arguments in ρ; apply the effect; advance
call       evaluate arguments; advance the caller; push (u,begin,params)
question   evaluate the condition; advance along yes or no
case       evaluate the scrutinee; take the first matching literal arm, else else
loopHead   evaluate the test; advance along body or exit
loopEnd    advance along back
ret        evaluate the value, bind it to the caller's `into`, pop the frame
end        pop the frame (only reachable in an ill-formed unit; W5 rejects it)
```

An effect is one of `core/set` (bind), `core/print` / `core/write` (append to
output), `core/assert` (fault unless true), `sys/note` (trace), `sys/patch` (§9),
`host/save` / `host/load` (persist a named value under the workspace data
directory), or `net/get` (fetch one page under a whitelist; §7.1). All other
operators are pure and evaluated by the registry: records (`core/get`,
`core/set-key`, `core/keys`, `core/has`, `core/merge`), JSON (`json/parse`,
`json/stringify` — exact integer tokens, round-tripping the `$int` transport form), text utilities, HTML reading (`html/title`, `html/text`,
`html/links`), URL whitelist matching (`net/allowed`) and host normalisation /
seed derivation (`net/normalize-host`, `net/seed-url`).

### Host effects: network and persistence

`net/get(url, allowed)` fetches `url` only if its host is on `allowed`, a list of
`host` or `host:port` entries (`*.` matches subdomains; userinfo and non-http(s)
URLs are refused). It follows up to five redirects **manually**, and checks every
hop against the same list; a redirect to a non-whitelisted host returns a blocked
result rather than a page. Responses are capped at 2 MB and 7 seconds per hop.
The machine is synchronous, so a short-lived Node child performs one request; the
kernel owns the redirect loop and the whitelist decision. The result is a record
`{ok, status, url, body, type, blocked, error}`.

`host/save(name, value)` writes `dataDir/host/name.json` atomically;
`host/load(name, default)` reads it, returning the default on absence or damage.
`net/get` performs one synchronous child fetch per hop (redirects ≤ 5, abort
timeout ≈ 7 s) and therefore blocks the embedding host event loop for that
duration; embedded apps should isolate it in a worker or child process. These
effects are how the
program state such as persisted configuration, indexes or boards survives
between runs. The workspace passes its store directory.

Faults are part of the semantics, not host crashes. The kernel can emit:
`E-DIV0`, `E-INDEX`, `E-INT-TEXT`, `E-POW`, `E-ASSERT`, `E-UNBOUND`, `E-TYPE`
(runtime shape mismatch), `E-JSON`, `E-JSON-FLOAT`, `E-WHITELIST`, `E-HOST`,
`E-HOST-NAME`, `E-BUDGET` (resource budget), `E-OUTPUT` (output byte limit),
`E-STACK` (call depth), `E-FLOW` (missing port), `E-ARG`, `E-PATCH` (self-edit
rejected or removed the running icon), and `E-INTERNAL` (unexpected host
exception, wrapped as a controlled run fault). Dispatcher validation adds
`E-PARAM`, `E-ARGS`, `E-NOT-FOUND`, `E-NOT-RUNNABLE`, `E-RESUME`, `E-DERIVED`,
`E-METHOD`, `E-LANG`, `E-RUN`, `E-PATCH`, `E-REVERT`, `E-CREATE`, `E-IMPORT`,
and the HTTP transport adds `E-CONTENT-TYPE`, `E-HOST`, `E-ORIGIN`, `E-BODY`,
`E-BUSY`, `E-JSON`. A run stops in `error` with the fault attached to the icon.

The machine imposes a step budget (`maxSteps`, default 200,000), a call-depth
bound (2000 frames), a 60-second **active execution** time budget, an output
bound of 200,000 UTF-8 bytes, a bounded note log (last 200), and per-value
budgets (1,000,000 integer bits, 4,000,000 total integer bits, 1,000,000 text
bytes per string, 4,000,000 total text bytes, 200,000 list items, 100,000
record keys, 500,000 value nodes, 4,000,000 total text bytes; power/multiply/
text/list/replace guards check before allocation). Active time is accumulated
only inside `step()`/`finish()` calls; time spent idle between user actions is
explicitly excluded, so interrupting and resuming a run never triggers the time
budget. A step-budget stop is `paused`, not an error; the caller may continue.
At most 24 runs are retained in memory, including paused or ready ones.

### Determinism

Pure expressions contain no clock, random source, or external I/O. For a fixed
program revision and fixed arguments, a run that uses only pure operators and
local effects has a unique transition sequence, output, result and fault. Effects
deliberately outside that claim are `sys/patch` (deterministic given its encoded
edits and the store), `net/get` (the remote world can change), and
`host/load` (it observes previously persisted external state; `host/save` writes
it). A program that persists fetched pages in its own store is deterministic over
the recorded state even though a fresh fetch is not. Session metadata (revision
timestamps, elapsed time) is outside program semantics. The active-execution
time guard is a host safety bound: it excludes idle user time and is not a
mathematical input to pure program results; only a run that spends more than
60 seconds of actual execution inside calls faults with `E-BUDGET`.

### Identity

`canonical(P)` is the JSON object with sorted keys; `hash(P) = SHA-256(canonical(P))`.
It is the program's identity: revisions, runs, drawings, MCP reads and session
records all reference it. Observation depth, language, selection and viewport
are **not** inputs to `hash`, so:

```
hash(P) = hash(layout(P, u, d, ℓ))   for every depth d and language ℓ
```

## 8. Observation

`layout(P, u, d, ℓ)` is a pure function of the graph, the unit, a depth
`d ∈ {0,1,2,3}` and a language `ℓ ∈ {en, zh}`. It places icons on a DRAKON
silhouette (one vertical spine, branches in side columns, loop bodies in a side
column with an outside return corridor) and labels them:

```
L0  the call graph of the units
L1  the silhouette: icon titles only
L2  + argument text, types, port dots, rule ids, edge labels
L3  + the running cursor, step counts and live values (client overlay)
```

The drawing never carries semantics: a change of depth or language changes only
which labels are emitted. The machine never reads the layout.

## 9. Self-modification

A run may apply a list of graph edits through `sys/patch`. The edit language is
small and declarative (`src/kernel/patch.ts`); it cannot name host code.

```
Δ ::= set-op(id, op) | set-op-at(id, arg, path, op) | set-lit(id, arg, v)
    | set-lit-at(id, arg, path, v) | set-arg(id, arg, e) | set-var(id, arg, x)
    | set-args(id, {name: e}) | set-call(id, u, into?) | set-into(id, x?)
    | set-cond(id, e) | set-ret(id, e) | set-note(id, note?)
    | insert(unit, after, b) | insert-before(unit, before, b)
    | delete(id) | wrap(id, if|loop, e)
    | add-arm(id, v) | remove-arm(id, v) | rename-var(unit, x, y)
    | set-title(unit?, title)
```

Semantics of a patch:

1. `P′ = apply(P, Δ)` on a deep clone.
2. If `¬WF(P′)` or a type rule fails, the patch is **rejected** and nothing
   changes (atomicity).
3. Otherwise a new revision is committed: `P′` and `hash(P′)` replace the head;
   the log records author, note, diff and time.
4. A running machine adopts `P′` immediately. The cursor must still name an icon
   in the current unit; otherwise the run stops with `E-PATCH` (a controlled
   outcome, not a stuck machine).

The shipped `selfmod` program uses this to change its own operator and operand
(`set-op-at`, `set-lit-at`) and to add an icon to its own unit (`insert-after`),
then calls the rewritten unit and asserts the new result (3 before, 6 after). A
conformance check runs the same program in a scratch store and verifies that the
committed revision is authored by the graph and that the hash changed.

## 10. Turing completeness

Take the URM (unlimited register machine) with instructions

```
inc r            r ← r + 1 ;  pc ← pc + 1
decj r, j        if r > 0 then r ← r − 1 ; pc ← j else pc ← pc + 1
halt
```

Two registers suffice for universality (Minsky). The program `urm` contains a
**fixed** unit `run(prog, regs)` that interprets an encoded program: the program
counter, opcode, register index and jump target are ordinary values; the
registers are a mathematically unbounded list of arbitrary-precision integers
(bounded only by the practical resource budgets in §7); control is a loop plus
nested questions. No host code is involved; the interpreter is executed by the
same graph machine that executes every other program. Feeding it four different
encodings (addition, monus, doubling, multiplication with nested loops) proves
that the graph representation is a general computer, not a workflow language.

The arbitrary-precision integer and list domains matter for this claim, and are
part of the value semantics (§1), not an implementation detail. The URM
demonstration uses encodings well inside the resource budgets; the budgets bound
practical execution cost without changing the mathematical value model.

## 11. Optimization

Constant folding is a relation `P ⇒ P′` over well-formed graphs defined only for
pure expressions whose arguments are literals. For each such expression naming
operator `op`, the checker has already unified the argument and result types
(`T-OP`); the optimizer evaluates `op` using the registry's formal `eval`/`law`.
If evaluation succeeds, the expression is replaced by the literal of that value
and a trace step records the actual block id, expression `path`, `field`, `op`,
its `law`, `signature`, and before/after text. If evaluation faults (for example
division by zero), the expression is left intact, preserving fault timing and
semantics. The optimized graph is re-checked before being returned or committed.
The rule is published in the live rule table as `T-OPT` and checked by the
self-model's conformance unit. The visual Inspector offers the same operation as
one **Simplify constants** action with the law trace under Details (hidden in
Calm mode).

## 12. Self-description

`src/kernel/model.ts` generates an ordinary program `system` from the live
kernel tables (values, node kinds, rules, operators, machine cycle, dispatcher
methods, the ten characteristics). It is *derived*: generated from the same
constants the checker and machine use, never stored, and listed as read-only.

Its `conform` unit takes the described tables as arguments and compares each with
the live introspection operators (`sys/ops`, `sys/rules`, `sys/machine`,
`sys/methods`, `sys/units`, `sys/values`, `sys/kinds`, `sys/spec`) using a loop
that compares each complete description line with the live line via `core/eq`. It also
asserts that the described unit list contains `conform` itself. Running the
self-model therefore executes a graph that verifies the graph's description of
the running system; a drift stops at the first failed assertion.
