# Security

ORDAXIS is a local, single-user workspace with no login. The HTTP server binds
loopback by default, requires same-origin Host/Origin and JSON content type for
state-changing requests, enforces CSP/frame-ancestors and limits request bodies
and concurrent streams.

Please report vulnerabilities privately to the maintainers before public
disclosure. Do not include private session notes or host data in reports.

Data lives under `$ORDAXIS_DATA` (default `~/.local/share/ordaxis`) with 0700
directories and 0600 files. See `docs/PRIVACY.md` for retention, export and
deletion guidance. Programs cannot escape the operator registry; `net/get`
enforces a caller-supplied whitelist on every hop.
