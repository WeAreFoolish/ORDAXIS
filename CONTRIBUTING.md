# Contributing

ORDAXIS is a Debian-only, dependency-free TypeScript project run directly by
Node.js 26 (`nvm use` reads `.nvmrc`).

1. Keep the authoritative representation in `src/kernel` graph objects; no
   shadow program interpreter or text syntax.
2. Run before proposing a change:
   `npm test`, `npm run lint:controlled`, `npm run lint:docs`,
   `node --no-warnings src/main.ts self`, `node scripts/verify.ts`.
3. UI changes require `npm run ui:smoke` when Chromium is available.
4. Update `docs/VISION.md` only for product scope changes; keep historical
   remediation notes in `CHANGELOG.md`, not `docs/ACCEPTANCE.md`.
5. New behavior needs an executable regression test; claims in docs must name
   an automated check or be labeled a limitation/vision.
