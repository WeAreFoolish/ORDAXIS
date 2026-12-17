# Contributing

ORDAXIS is a Debian-only, dependency-free TypeScript project run directly by
Node.js 26 (`nvm use` reads `.nvmrc`). The user-facing product installs only via
the curl script or the precompiled binary; this file is for contributors who
build and verify from source.

## VCS and development setup

The repository is version-controlled with **Jujutsu (jj)** and pushed to GitHub
through jj's Git backend (bookmark `main`, tag `v5.4.2`). Clone with
`jj git clone https://github.com/WeAreFoolish/ORDAXIS`; use `jj status`,
`jj diff`, `jj commit -m "..."`, and `jj git push -b main`. For a workspace
already checked out with Git, run `jj git init --colocate` once to attach jj.

```bash
nvm use            # Node 26.15.0 from .nvmrc
npm ci             # pinned TypeScript dev toolchain (no runtime dependencies)
npm test
npm run lint:controlled
npm run lint:docs
npm run ui:smoke   # real Chromium checks (Chromium 156 installed)
npm run verify     # full hermetic acceptance (builds the release binary twice in temp)
npm run release    # builds dist/ordaxis-linux-x64 + SHA256SUMS locally
```

`npm test` and `verify` must pass on a clean jj working copy (or git checkout in
CI); `lint:docs` checks documentation claims, paths, install-method policy,
privacy mappings, theme hooks and client/server payload contracts including
field types and nested shapes. `lint:controlled` type-checks and scans all
TypeScript for the controlled subset. The release binary also requires
`binutils` (`strip`) on Debian; the Node runtime is stripped before SEA
injection so the fixed `/tmp/ordaxis-sea-build` path and output are
byte-reproducible. After changing embedded files, run `npm run release`, update
`release.json` `sha256` and `build` to the printed values, then `npm run verify`
(which checks two clean builds match the pin). The binary verifies the SHA-256
of every extracted cache file and re-extracts on tampering; `--uninstall`
removes the cache. Third-party notices for embedded Node/V8/ICU/OpenSSL live in
`THIRD_PARTY_NOTICES.md`.

## Principles

1. Keep the authoritative representation in `src/kernel` graph objects; no
   shadow program interpreter, text syntax or duplicate state.
2. Keep the user-facing surface small: Minimal (default), Dark geek, Follow
   system, and High contrast themes; two installation methods only (curl script
   and precompiled binary). Do not add alternate install paths.
3. Preserve interruption safety and calm defaults for the social-good mission:
   L1 default, one clear next action, no timers/streaks, persistent note/resume,
   reversible edits and plain-language diagnostics first.
4. Every new behavior needs an executable regression test; claims in docs must
   name an automated check or be labeled a limitation/vision.
5. Update `docs/VISION.md` for scope/limits changes; keep historical remediation
   notes in `CHANGELOG.md`, not `docs/ACCEPTANCE.md`.

## Controlled TypeScript subset (summary)

Node 26 runs `.ts` sources directly with native type stripping; the browser
client is served by `stripTypeScriptTypes` from `src/web/app.ts`. Only erasable
syntax is allowed (no `enum`, `namespace` or constructor parameter properties).
There are no runtime dependencies; `typescript` is a pinned dev tool.

`scripts/check-controlled.ts` enforces `strict` + `noUncheckedIndexedAccess`,
rejects `any`, `unknown as T`, `@ts-ignore`, `eval`, `new Function`, `with`,
`require()`, `var`, enums/namespaces, parameter properties, undeclared imports,
`process.exit` in the kernel (CLI/MCP/scripts only), timers in the kernel
(HTTP/web/scripts only), and wall-clock/randomness outside store/machine
metadata and elapsed time. The host surface is declared in
`src/types/host.d.ts`; `@types/node` is not installed. New host capability means
reviewing that one file.

The program language is not TypeScript: user programs are graphs of DRAKON icons
whose actions name operators from the closed registry. Network access is an
explicit effect (`net/get`) with whitelist/redirect checks in `src/kernel/net.ts`;
its one-request child is `src/kernel/net-fetch.ts`.

## Code of conduct & security

Be respectful and patient: ORDAXIS serves people who may be learning to program
with limited energy or concentration. Harassment, dismissive language and
pressure tactics are not acceptable. Report concerns privately to the
maintainers first.

ORDAXIS is a local single-user workspace with no login. The HTTP server binds
loopback, requires same-origin Host/Origin and JSON content-type for mutations,
sets CSP/frame headers and bounds bodies/streams. Report vulnerabilities
privately before public disclosure; do not include private session notes or host
data in reports. Data lives under `$ORDAXIS_DATA` (default
`~/.local/share/ordaxis`) with 0700 directories and 0600 files; see
`docs/PRIVACY.md` for retention, export and deletion guidance.
