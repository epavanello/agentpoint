# Agentpoint

Let coding agents point you at code. An agent writes links in its reply; you click one and your
editor opens exactly what it means: a file with the lines selected, a file's diff between two
revisions, or every change between two revisions in one multi-file diff, in the right repository
or worktree.

```
[src/auth/session.ts:12-40](cursor://epavanello.agentpoint/open?repo=/work/app&path=src/auth/session.ts&lines=12-40)
```

Works with VS Code, Cursor and the other VS Code forks. Ships as two pieces:

- `extension/`: the editor extension, which handles the links.
- `plugin/`: a Claude Code plugin with the `agentpoint` skill, which teaches the agent when to
  write links and builds them with `scripts/link.mjs`. The script is plain Node with no
  dependencies, so any other agent can call it too.

## Install

1. The extension: `epavanello.agentpoint` from the VS Code Marketplace or Open VSX, or build it
   (below) and run `cursor --install-extension agentpoint-0.1.0.vsix` (`code` for VS Code).
2. The skill, in Claude Code:

   ```bash
   claude plugin marketplace add epavanello/agentpoint
   claude plugin install agentpoint@agentpoint
   ```

3. Your editor, in `~/.config/agentpoint/config.json` (default `vscode`):

   ```json
   { "scheme": "cursor" }
   ```

## Links

`<scheme>://epavanello.agentpoint/<action>?<parameters>`, where the scheme picks the editor
(`vscode`, `cursor`, `vscode-insiders`, `windsurf`, …).

| Action    | Parameters                                                   | Opens                                  |
| --------- | ------------------------------------------------------------ | -------------------------------------- |
| `open`    | `repo`, `path`, `lines?`, `ref?`                             | the file (at `ref`), lines selected    |
| `diff`    | `repo`, `path`, `base`, `head?`, `lines?`                    | the file's diff, lines selected        |
| `changes` | `repo`, `base`, `head?`, `paths?`                            | every changed file in one diff editor  |

- `repo`: absolute path of the repository or worktree root.
- `path`: the file, relative to `repo` (an absolute path inside it works too).
- `lines`: `12` or `12-30`.
- `ref`, `base`, `head`: a git revision, `WORKTREE` (files on disk) or `INDEX` (staged).
  `head` defaults to `WORKTREE`. Use SHAs in links that should outlive the branch.
- `paths`: comma-separated files or folders that `changes` is limited to.
- `title`: the editor tab's title. `window=current`: stay in the window that got the link.

The link goes to the editor's last focused window. If that window does not have `repo` open, the
extension focuses the window that has it, or opens `repo` in a new one, and the link runs there.

Values are percent-encoded; `&` and `%` inside a value are encoded twice, because the editor
decodes the query once before the extension reads it. `scripts/link.mjs` does all of this:

```bash
node plugin/skills/agentpoint/scripts/link.mjs diff src/a.ts --base main --lines 10-20
# [src/a.ts:10-20 (1a2b3c4..WORKTREE)](cursor://epavanello.agentpoint/diff?...)
```

## Develop

```bash
cd extension
pnpm install
pnpm test
pnpm package   # agentpoint-<version>.vsix
```

## License

MIT
