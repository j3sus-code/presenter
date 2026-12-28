# Agents

Agents run as real, separate Claude Code subagents in one checkout. The brief suggests branches or worktrees; this project uses **exclusive file ownership** instead, because the base path is already 164 characters (Windows' limit is 260) and each worktree would need its own ~500 MB install. The architect makes the commits.

| # | Role | Owns |
|---|---|---|
| 01 | Chief architect | `src/shared`, `src/renderer/render`, configs, `docs`, commits, release decision |
| 02 | GUI builder | `src/renderer/operator*`, `src/renderer/styles` |
| 03 | UI judge | `docs/UI_AUDIT_REPORT.md` only; never edits the app |
| 04 | Operator simulator | `tests/e2e`, `docs/E2E_TEST_REPORT.md`; reports defects, does not fix them |
| 05 | Engine builder | `src/main`, `src/preload`, `src/renderer/output*`, `tests/unit`, `tests/integration` |

A needed change outside your files is reported to the architect, not made.
