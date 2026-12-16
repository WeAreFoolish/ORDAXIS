# ORDAXIS V5.4.2

ORDAXIS is a graph-native visual programming language and runtime. It is a
general-purpose programming system: algorithms are DRAKON silhouettes,
the machine executes the graph directly, and the system describes, checks and
optimizes itself with the same graphs. It is built as a social-good initiative
and as a tailor-made environment for people with bipolar disorder who want to
learn to program without fighting verbose documentation, deeply nested text
code, or a fragmented toolchain.

## Requirements

Debian GNU/Linux and **Node.js 26+** (`.nvmrc` pins 26.15.0). Debian's default
archive may still ship an older Node.js; install Node 26 first via nvm/NodeSource/backport
and put it on `PATH` (the installer and `ordaxis doctor` check this). No runtime
npm dependencies; TypeScript is a pinned development toolchain only.

## Start in three minutes (Debian GNU/Linux)

From a checkout:

```bash
./bin/ordaxis-launcher        # starts the workspace and opens the browser
# or: ./bin/ordaxis serve
```

Install system-wide (honors `PREFIX` and `DESTDIR`):

```bash
./install.sh                  # PREFIX=/usr/local by default; checks Node 26 + Debian
make install
./scripts/build-deb.sh        # builds dist/ordaxis_<version>_all.deb
sudo ./uninstall.sh           # removes the runtime, keeps your data
```

The `.deb` declares a plain `nodejs` dependency because stock Debian may ship
Node < 26. Install Node 26 first (nvm, NodeSource or backport, then put it on
`PATH`) before using the package; `ordaxis doctor`, the package postinst warning
and `install.sh` check the version explicitly. On Debian sid/forky, CI runs the
full verify inside a Debian container with Node 26 installed. If an older
ORDAXIS runtime (for example V5.3 under `/usr/local`) is still present,
`ordaxis doctor` warns about it; run `sudo ./install.sh` to replace it or
`sudo ./uninstall.sh` to remove it (your data is preserved).

Then open `http://127.0.0.1:7787`. The launcher needs no Terminal window; the
workspace opens at L1 (silhouette) and remembers where you stopped.

## Calm, bipolar-friendly workspace

* **One thing at a time:** L1 is the default; **Next step** advances one icon.
  **Calm mode** (`Calm` in the header) hides hashes, technical tags, advanced
  rule panels, optimizer proof details and non-essential metadata.
* **Stop and return:** notes, selected icon, unit, language, depth, last run and
  step are saved as you work; reopening shows a resume card with your note and a
  single **Continue** action.
* **No punishment:** revisions are permanent and reversible (**Undo** / history),
  exercises can be retried unlimited times, and there are no streaks or timers.
* **Plain language first:** every diagnostic has a friendly explanation, while
  the formal rule, type and signature stay under **Details** (or hidden in Calm
  mode). The visual Inspector exposes **Simplify constants** as one action with
  the proof/law trail available under Details and ordinary Undo.
* **Refactoring without a terminal:** rename programs, units and variables,
  duplicate/move icons, search the whole project, compare revisions and resync
  embedded components from the workspace; the same operations are in the
  dispatcher, MCP and CLI.
* **Focus and readability:** Focus mode removes side panels; **Aa** enlarges
  text; Chinese/English switch at any time.
* **One toolchain:** native Node 26 TypeScript, no build step, no runtime
  dependencies, one command and a desktop launcher.

Details and a full gentle walkthrough are in [MANUAL.md](MANUAL.md) and
[MANUAL.zh.md](MANUAL.zh.md). The design rationale and scenario study are in
[docs/USABILITY_STUDY.md](docs/USABILITY_STUDY.md).

## For developers and agents

* `ordaxis serve` — workspace, JSON API at `/api/call`, MCP HTTP at `/mcp`
* `ordaxis mcp` — MCP over stdio (same dispatcher as the workspace)
* `ordaxis validate <id>|--all`, `view`, `layout`, `patch`, `optimize`
* `ordaxis search`, `refactor`, `diff`, `rename`, `delete` — project-wide refactoring and program deletion (`delete <id> --yes [--trash]`)
* `ordaxis self` — live conformance checks
* `ordaxis doctor` — Debian/environment check, including legacy-install warnings
* `ordaxis export/import` — portable `.ordpkg` projects with full history
* `ordaxis update --check|--apply` — verified Debian package updates

Numbers and identities are derived from `package.json`; the formal semantics and
fault table live in [docs/SEMANTICS.md](docs/SEMANTICS.md), the architecture in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), the agent interface in
[docs/MCP.md](docs/MCP.md), and the traceability matrix in
[docs/ACCEPTANCE.md](docs/ACCEPTANCE.md).

## Verify

```bash
npm test
npm run lint:controlled
npm run lint:docs
npm run lint:contracts
node --no-warnings src/main.ts self
node scripts/verify.ts
npm run ui:smoke          # when Chromium is installed
```

## Vision, scope and current limits (V5.4.2)

ORDAXIS aims at immediate “idea = algorithm” visual programming and rapid
large-scale graph refactoring, with a social-good mission for people with
bipolar disorder. The canonical, non-duplicated statement of verified scope,
limits and unverified claims is [docs/VISION.md](docs/VISION.md). Historical
remediation notes live in [CHANGELOG.md](CHANGELOG.md), not acceptance docs.
Privacy/data handling is documented in [docs/PRIVACY.md](docs/PRIVACY.md).

With Node.js 26 on PATH, opening a checkout takes one command; `install.sh`
normalizes modes and builds a deterministic Debian package, while
`scripts/verify.ts` remains hermetic and checks release-artifact integrity.

No runtime dependencies; Debian GNU/Linux is the only supported platform.
