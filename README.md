<div align="center">

<img src="packages/extension/resources/icon.png" width="72" alt="" />

# Agentpoint

**Your coding agent points, you click: the file with the lines highlighted, the diff, open in your editor.**
For Claude Code, Codex, Cursor's agent and any agent that reads skills, in VS Code, Cursor and the other VS Code forks.

[![VS Code Marketplace](https://img.shields.io/visual-studio-marketplace/v/epavanello.agentpoint?label=VS%20Code%20Marketplace&color=0a7bbb)](https://marketplace.visualstudio.com/items?itemName=epavanello.agentpoint)
[![Open VSX](https://img.shields.io/open-vsx/v/epavanello/agentpoint?label=Open%20VSX&color=a60ee5)](https://open-vsx.org/extension/epavanello/agentpoint)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

</div>

When an agent reviews a feature or explains a change, it writes `src/auth/session.ts:40-72` and you
go looking for it. With Agentpoint it writes a link instead, and the link stays in the
conversation: click it, now or an hour later, and your editor opens exactly that.

```markdown
The expiry check runs twice: [session.ts:40-72](cursor://epavanello.agentpoint/open?…) and
[login.ts:88-120 (main..WORKTREE)](cursor://epavanello.agentpoint/diff?…).
```

## 🎯 Lines, not files

**`open`** shows a file with the lines selected and centred, as it is on disk or as it was at any
commit.

## 🔍 Diffs between any two points

**`diff`** opens a file's native diff between two commits, the staged files or the working tree,
with the lines in question selected. **`changes`** opens every file changed between two points in
one multi-file diff, optionally limited to some folders: a branch since main, the last three
commits, your uncommitted work.

## 🗂️ The right window, worktrees included

Every link names its repository or worktree. If the window that gets the link has another folder
open, Agentpoint focuses the window that has it, or opens it in a new one, and the link runs there.

## 🧭 Links that don't rot

The agent's script turns branch names into SHAs, so a link from yesterday's review still shows
yesterday's code after the branch has moved on.

## Install

**1. The extension.** Search **Agentpoint** in the Extensions view of VS Code, Cursor, VSCodium or
Windsurf. It's on the
[VS Code Marketplace](https://marketplace.visualstudio.com/items?itemName=epavanello.agentpoint) and
on [Open VSX](https://open-vsx.org/extension/epavanello/agentpoint), and every release also attaches
the `.vsix` to [GitHub Releases](https://github.com/epavanello/agentpoint/releases/latest).

**2. The skill**, which tells your agent when to write links and builds them. In **Claude Code**:

```
/plugin marketplace add epavanello/agentpoint
/plugin install agentpoint@agentpoint
```

In **Codex, Cursor, Gemini CLI, GitHub Copilot, OpenCode** and the other agents that read
[Agent Skills](https://agentskills.io), with the [`skills`](https://skills.sh) CLI (it asks which
agents to install it for):

```bash
npx skills add epavanello/agentpoint
```

Or copy [`plugin/skills/agentpoint`](plugin/skills/agentpoint) into your agent's skills folder.
The skill's script is plain Node with no dependencies, so an agent without skills can run it too:
point it at [`link.mjs`](plugin/skills/agentpoint/scripts/link.mjs) from your `AGENTS.md`.

**3. Your editor**, in `~/.config/agentpoint/config.json` (`vscode` when the file is missing):

```json
{ "scheme": "cursor" }
```

Any VS Code fork's URI scheme works: `vscode`, `cursor`, `vscode-insiders`, `windsurf`, `vscodium`…

Most chat apps (the Claude app, GitHub, Slack) only make `http(s)` links clickable, so the script
wraps each editor link in [a small page](docs/index.html) on GitHub Pages that hands it to the
editor: `https://epavanello.github.io/agentpoint/#cursor://epavanello.agentpoint/…`. The editor
link sits after `#`, which the browser never sends to a server, so your paths stay on your
machine; the page follows Agentpoint links only. Where editor links are clickable already (a
terminal), print them directly with `"link": "direct"`:

```json
{ "scheme": "cursor", "link": "direct" }
```

## Links

`<scheme>://epavanello.agentpoint/<action>?<parameters>`

| Action    | Parameters                                | Opens                                 |
| --------- | ----------------------------------------- | ------------------------------------- |
| `open`    | `repo`, `path`, `lines?`, `ref?`          | the file (at `ref`), lines selected   |
| `diff`    | `repo`, `path`, `base`, `head?`, `lines?` | the file's diff, lines selected       |
| `changes` | `repo`, `base`, `head?`, `paths?`         | every changed file in one diff editor |

- `repo`: absolute path of the repository or worktree root.
- `path`: the file, relative to `repo` (an absolute path inside it works too).
- `lines`: `12` or `12-30`.
- `ref`, `base`, `head`: a git revision, `WORKTREE` (files on disk) or `INDEX` (staged). `head`
  defaults to `WORKTREE`.
- `paths`: comma-separated files or folders that `changes` is limited to.
- `title`: the editor tab's title. `window=current`: stay in the window that got the link.

The script prints them behind the web page unless `link` is `direct`. Values are percent-encoded, and `&` and `%` inside a value twice, because the editor decodes the
query once before the extension reads it. The skill's script does all of this:

```bash
node plugin/skills/agentpoint/scripts/link.mjs diff src/a.ts --base main --lines 10-20
# [src/a.ts:10-20 (1a2b3c4..WORKTREE)](cursor://epavanello.agentpoint/diff?…)
```

## Develop

```bash
pnpm install
pnpm test       # link parsing, window hand-off, and the link script against real temporary repos
pnpm package    # packages/extension/agentpoint.vsix
```

Releases: bump `version` in `packages/extension/package.json` and add its section to
`packages/extension/CHANGELOG.md`; the Release workflow tags it and publishes it to both stores.

## License

[MIT](LICENSE) © Emanuele Pavanello
