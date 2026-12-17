# Security

ORDAXIS is a local, single-user workspace with no login. The HTTP server binds
loopback by default, requires same-origin Host/Origin and JSON content type for
state-changing requests, enforces CSP/frame-ancestors and limits request bodies
and concurrent streams.

Please report vulnerabilities privately to the maintainers before public
disclosure. Do not include private session notes or host data in reports.

Official release binaries are published at
`https://github.com/WeAreFoolish/ORDAXIS/releases` with `SHA256SUMS`; the curl
installer verifies the checksum (case-insensitively) before installing and fails
closed on mismatch. The pinned SHA-256 and build id in `release.json` let an
independent builder compare a reproducible, stripped binary against the source
tree; `npm run verify` checks two clean builds match the pin. Precompiled
binaries embed Node.js/V8/ICU/OpenSSL; see `THIRD_PARTY_NOTICES.md`.

The binary extracts its runtime files into `~/.cache/ordaxis/<version>-<build>/`
with `0700` directories and `0600` files, verifies every file's SHA-256 against
the embedded manifest on startup, and re-extracts a tampered or incomplete
cache. Old version/build caches are removed on upgrade, and `install.sh
--uninstall` removes the runtime and cache while keeping project data. Data
lives under `$ORDAXIS_DATA` (default `~/.local/share/ordaxis`) with 0700
directories and 0600 files. See `docs/PRIVACY.md` for retention, export and
deletion guidance. Programs cannot escape the operator registry; `net/get`
enforces a caller-supplied whitelist on every hop.
