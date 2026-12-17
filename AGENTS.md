# AGENTS.md — Agentpoint

Links a coding agent writes in its reply that open a file at a line range, a git diff or a change
set in VS Code, Cursor and forks. Two pieces: the editor extension (`packages/extension`) and the
agent skill (`plugin/skills/agentpoint`, also a Claude Code plugin through `.claude-plugin/`).

## Ground rules

- **Language**: code, comments, docs, commit messages and UI text in English.
- **Least code wins**: VS Code built-ins first (`vscode.diff`, `vscode.changes`, the `vscode.git` API
  for `git:` URIs and change lists). `src/vendor/git.d.ts` is copied from microsoft/vscode: don't edit it.
- **The link format is a public contract.** Links already in people's conversations must keep working:
  add parameters, never rename or drop one. A change to it updates `request.ts`, `link.mjs`,
  `SKILL.md` and the README's Links table together.
- `link.mjs` stays plain Node with no dependencies: any agent runs it.
- **Every user-facing change of the extension ships as a release**: in the same push, bump `version`
  in `packages/extension/package.json` (fix → patch, feature → minor while on 0.x) and add a
  `## <version>` section at the top of `packages/extension/CHANGELOG.md`. The Release workflow tags
  it and publishes it to the VS Code Marketplace and Open VSX. Never push tags by hand.
  Skill-only changes need no bump.

## Layout

- `src/request.ts`: parses and validates a link (pure, unit-tested).
- `src/pending.ts`: hands a link to the window that has its repository, through files in the
  extension's global storage; renaming a file is the claim.
- `src/extension.ts`: the URI handler and the three actions.
- `plugin/skills/agentpoint/scripts/link.mjs`: builds links (worktree root, SHAs, encoding);
  tested by `test/link.test.mjs` against real temporary repositories.
