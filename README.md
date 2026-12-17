# ORDAXIS V5.4.2

ORDAXIS is a **Shenfeng Lab** project: a graph-native visual programming system.
Algorithms are drawn as
DRAKON silhouettes, executed directly by one explicit machine, checked by an
exact unification checker, and described by a live self-model graph. It is a
social-good project with a calm, interruption-friendly path for people with
bipolar disorder and for anyone who wants to learn programming without fighting
a fragmented toolchain.

New to programming? Start with the zero-coding step-by-step guide:
[**docs/ONBOARDING.md**](docs/ONBOARDING.md). It walks through installation,
your first click, your first program, switching themes, and pausing safely.

## Installation (two supported methods only)

ORDAXIS ships as a single precompiled Debian GNU/Linux x86_64 binary; no Node.js
installation or build step is needed for the binary or the curl installer.

### 1. Curl installer

```bash
curl -fsSL https://github.com/WeAreFoolish/ORDAXIS/raw/main/install.sh | bash
```

The script checks Debian x86_64, downloads the precompiled binary and
`SHA256SUMS` from the GitHub releases page, verifies the checksum, installs
`~/.local/bin/ordaxis`, and adds an **ORDAXIS** applications-menu entry.
Uninstall with:

```bash
curl -fsSL https://github.com/WeAreFoolish/ORDAXIS/raw/main/install.sh | bash -s -- --uninstall
```

### 2. Precompiled binary

Download and run the binary directly:

```bash
curl -fsSLO https://github.com/WeAreFoolish/ORDAXIS/releases/latest/download/ordaxis-linux-x64
chmod +x ordaxis-linux-x64
./ordaxis-linux-x64 launch
```

`launch` starts the local workspace and opens it in your browser. If port 7787
is busy, `launch` automatically tries the next free port in 7788–7817 and opens
the address it chose. The binary is a self-extracting Node.js 26 Single
Executable Application: on first run it unpacks its runtime files into a
hash-verified cache under `~/.cache/ordaxis/<version>-<build>/` (mode `0700`
directories / `0600` files) and keeps your projects in `~/.local/share/ordaxis`
(override with `ORDAXIS_DATA`). A tampered or incomplete cache is detected and
re-extracted; `--uninstall` removes the runtime and cache while keeping your
projects and notes.

The release artifact is reproducible and stripped (`115 MB`), its SHA-256 and
build id are pinned in `release.json`, and `scripts/build-release.sh` writes
`SHA256SUMS` for the GitHub release. Precompiled binaries embed Node.js/V8/ICU
and other components; their licenses are in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Only these two installation methods are supported; no other user install paths
are offered. Contributors build locally from source with Node.js 26 — see
[CONTRIBUTING.md](CONTRIBUTING.md).

## Themes and workspace

The default theme is **Minimal** (quiet warm paper). Switch themes in the
header or press `T` to cycle; the choice is saved with your session:

* **Minimal** — default, low-contrast warm paper for calm focus.
* **Dark geek** — sleek deep-slate workspace with cyan accents and monospace
  details; native controls and scrollbars follow the dark `color-scheme`.
* **Follow system** — matches your desktop light/dark preference automatically.
* **High contrast** — black/white/blue with thicker graph strokes.

Themes use CSS `color-scheme` and `light-dark()` so form controls, scrollbars,
SVG drawing colors, and canvas adapt together; switching never changes a
program or its revision hash. See [MANUAL.md](MANUAL.md) for the workspace tour,
Calm mode, Focus, notes/resume, refactoring, themes, keyboard shortcuts, CLI,
and troubleshooting. Chinese reference: [MANUAL.zh.md](MANUAL.zh.md).

## What is in the box

* Graph-native authoring, exact checker, Turing-complete machine, visual
  self-description and live self-modification.
* L0 overview + L1 silhouette + L2 detail + L3 live execution, Calm mode,
  Focus, larger text, resume card with your note, interruption-safe active-time
  budget, atomic revisions/Undo, search/refactor/diff, project export/import.
* One dispatcher shared by the workspace HTTP API, CLI and MCP agents.

Verify the canonical scope/limits in [docs/VISION.md](docs/VISION.md), current
acceptance evidence in [docs/ACCEPTANCE.md](docs/ACCEPTANCE.md), architecture in
[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), agent interface in
[docs/MCP.md](docs/MCP.md), semantics in [docs/SEMANTICS.md](docs/SEMANTICS.md),
privacy/data handling in [docs/PRIVACY.md](docs/PRIVACY.md), and release history
in [CHANGELOG.md](CHANGELOG.md).

## Limitations (honest summary)

Target-user outcome data is insufficient; the study protocol is in
[docs/VISION.md](docs/VISION.md). The store is a local synchronous JSON store
whose scale budget is verified at 1,000-unit overviews and 10,000-icon drawings;
very large repositories still need worker isolation/virtualized indexing. The
precompiled binary currently targets Debian GNU/Linux x86_64 only (glibc
2.28+; built and verified on Debian sid/forky, Debian 12 is expected but not
CI-tested here). Third-party notices are in `THIRD_PARTY_NOTICES.md`.
