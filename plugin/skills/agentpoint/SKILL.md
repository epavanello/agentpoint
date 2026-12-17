---
name: agentpoint
description: Point the user at code in their editor (VS Code, Cursor and forks) with clickable links that open a file at a line range, a file's git diff between two revisions, or every change between two revisions, in the right repository or worktree. Use whenever a reply asks the user to look at specific code - reviews, explanations, findings, "where is X", "what changed between A and B", walking through a diff - instead of plain paths.
---

# Agentpoint links

The user has the Agentpoint extension in their editor. A link built here, clicked in the chat,
opens exactly what you point at: a file with the lines selected, a diff, or a multi-file change
list. Links stay in the conversation, so the user can come back to them.

## When

Every time you tell the user to look at code: each finding of a review, each place a behaviour
lives, each file a change touched. One link per thing to look at, inline where you mention it.
Not for files you only list without asking the user to look.

## How

Build the links with the script, never by hand: it finds the repository or worktree, turns branch
names into SHAs (a link keeps showing the same code after the branch moves) and encodes the URL.

```bash
node <skill-dir>/scripts/link.mjs open path/to/file.ts --lines 40-72
node <skill-dir>/scripts/link.mjs diff path/to/file.ts --base master --lines 40-72
node <skill-dir>/scripts/link.mjs changes --base master --head HEAD --paths src/auth
```

Several links in one call (one command per line, the usual case for a review):

```bash
node <skill-dir>/scripts/link.mjs batch <<'EOF'
open src/auth/session.ts --lines 12-40 --label "session expiry"
diff src/auth/login.ts --base master --lines 88-120
changes --base master --paths src/auth
EOF
```

Each line prints a markdown link, `[label](url)`. Paste them into your reply as they are.

- **Files**: relative to the current directory or absolute. A file in a worktree resolves to that
  worktree, so pass the worktree's path when you work in one.
- **Revisions** (`--ref`, `--base`, `--head`): anything `git rev-parse` reads (`master`, `HEAD~3`,
  a SHA, `origin/main`), plus `WORKTREE` (files on disk) and `INDEX` (staged). `--head` defaults
  to `WORKTREE`. `open --ref <rev>` shows the file as it was at that revision.
- **Lines**: `12` or `12-30`, on the head side of a diff.
- `--label` sets the link text (default: path, lines and revisions); `--title` the editor tab.
- `changes` opens one multi-file diff of everything between two revisions; `--paths` limits it to
  files or folders. From the current directory's repository unless you pass a folder or `--repo`.

The link opens in the editor window that has the repository open, or opens it in a new window.

## Setup

The editor is chosen by the URI scheme in `~/.config/agentpoint/config.json`:

```json
{ "scheme": "cursor" }
```

`vscode`, `cursor`, `vscode-insiders`, `windsurf` or any VS Code fork's scheme. Without the file
the script uses `vscode`.

The links are `https://epavanello.github.io/agentpoint/#<editor link>`: a page that hands the link
to the editor, because chat apps only make http(s) links clickable. Paste them as printed. With
`"link": "direct"` in the config the script prints the editor link itself. If it is missing and you cannot tell which editor the user runs, ask
once and write the file.

If the user says a link does nothing, the extension is probably not installed: it is
`epavanello.agentpoint` on the VS Code Marketplace and Open VSX.
