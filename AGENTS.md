# Agent instructions

## Agent skills

### Issue tracker

Issues and PRDs live in GitHub Issues for HawkeW/poke_life.
See `docs/agents/issue-tracker.md`.

### Triage labels

Use the five default triage labels.
See `docs/agents/triage-labels.md`.

### Domain docs

Use a single-context layout: root `CONTEXT.md` and `docs/adr/`.
See `docs/agents/domain.md`.

## Desktop engineering

- Use strict TypeScript for new frontend code. Avoid explicit `any`. Validate untrusted snapshots and event payloads in `packages/contracts`.
- Keep `packages/game-core` independent of Vue, Three.js, Tauri and storage. Add Vitest coverage when changing game rules.
- Keep Three.js animation and frame state in `packages/game-renderer`. Reuse existing assets and scene builders when extending scenes.
- Use `apps/desktop/src/services/native.ts` for typed Tauri commands and event subscriptions. Rust owns SQLite transactions, the tray, reminders and native window management.
- Keep the standalone `demo/` build independent. Do not import its code or dependencies into the desktop workspace.
- Preserve existing saves. When changing their format, include a migration plan and a compatibility test.
- Run `pnpm check` and the relevant Rust checks documented in `apps/desktop/README.md`. Record long-lived architecture decisions in `docs/adr/`.
