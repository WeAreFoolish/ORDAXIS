# Privacy and Data Handling

ORDAXIS is local-first: it has no telemetry, accounts, analytics or cloud sync.
Data lives under `$ORDAXIS_DATA` (default `~/.local/share/ordaxis`):
programs/revisions (`programs/`), `session.json` (including your personal
“Where I stopped” notes), `host/*.json` persisted program state, project
metadata and quarantine/staging scratch.

## Protection

* On init, ORDAXIS creates the data directory and program directories with mode
  `0700` and writes session/revision/host files with mode `0600` (best effort on
  filesystems that support POSIX modes).
* Files are **plaintext**. Do not store sensitive health details, passwords or
  secrets in notes/host state on a shared machine without disk encryption.
* HTTP binds `127.0.0.1` by default, requires same-origin JSON requests for
  mutations, sets CSP/frame-ancestors, and has no remote authentication.
* Programs cannot read arbitrary host files; `net/get` enforces a caller-supplied
  domain whitelist on every hop.

## Retention, export and deletion

* Revisions are retained until you delete the data directory (or a program).
  There is no automatic retention timer or hidden backup.
* `project.export` includes programs, full revision history, and `host/*.json`
  assets. Export packages are plaintext JSON—store them securely.
* To delete one program through the supported product surface, use the
  workspace **Delete program** action (explicit confirmation), the CLI
  `ordaxis delete <id> --yes` or MCP `graph_delete` with `confirm: true`.
  `graph.delete` refuses reserved ids, removes all revisions of that program,
  clears its session references/note and can optionally move a recoverable copy
  to the explicit `trash/` directory (`--trash` / `trash: true`). Host state
  files under `host/*.json` are workspace-level persisted state and are removed
  only when you delete the data directory or remove those files yourself.
* To delete everything, stop ORDAXIS and remove your data directory
  (`rm -rf ~/.local/share/ordaxis` or `$ORDAXIS_DATA`). To uninstall the runtime
  and its runtime cache while keeping your projects and notes, run the curl
  installer with `--uninstall`:
  `curl -fsSL https://github.com/WeAreFoolish/ORDAXIS/raw/main/install.sh | bash -s -- --uninstall`.
  The precompiled binary caches its runtime files under
  `~/.cache/ordaxis/<version>-<build>/` (0700 directories / 0600 files,
  SHA-256-verified against the embedded manifest; tampered files are
  re-extracted). Older version/build caches are removed on upgrade. Uninstall
  removes the runtime cache; `$ORDAXIS_DATA` is kept unless you delete it.
* For any user study, obtain informed consent, minimize data collection, keep
  notes/recordings separate from project data when possible, and let
  participants withdraw and request deletion.
