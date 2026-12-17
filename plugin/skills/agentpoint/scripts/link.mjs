#!/usr/bin/env node
// Builds Agentpoint links: they open a file, a line range or a git diff in the user's editor.
//
//   link.mjs open <file> [--lines 10-20] [--ref <rev>]
//   link.mjs diff <file> --base <rev> [--head <rev>] [--lines 10-20]
//   link.mjs changes [<dir>] --base <rev> [--head <rev>] [--paths a,b]
//   link.mjs batch            one command per line on stdin
//
// Every command also takes --label <text> (the markdown link's text), --title <text> (the editor
// tab's title), --repo <dir> and --window current. Revisions are resolved to full SHAs, so a link
// keeps showing the same thing after the branch moves; WORKTREE and INDEX stay as they are.
// The editor is the URI scheme in ~/.config/agentpoint/config.json ({"scheme": "cursor"}) or
// $AGENTPOINT_SCHEME; it defaults to vscode. Links go through an https page that hands them to the
// editor, since most chat apps only make http(s) links clickable; {"link": "direct"} (or
// $AGENTPOINT_LINK=direct) prints the editor link itself.

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';

const EXTENSION_ID = 'epavanello.agentpoint';
const WEB_PAGE = 'https://epavanello.github.io/agentpoint/';
const SPECIAL_REVISIONS = new Set(['WORKTREE', 'INDEX']);
const CONFIG_FILE = path.join(
  process.env.XDG_CONFIG_HOME ?? path.join(homedir(), '.config'),
  'agentpoint',
  'config.json'
);

function readConfig() {
  const file = existsSync(CONFIG_FILE) ? JSON.parse(readFileSync(CONFIG_FILE, 'utf8')) : {};
  return {
    scheme: process.env.AGENTPOINT_SCHEME || file.scheme || 'vscode',
    isDirect: (process.env.AGENTPOINT_LINK || file.link) === 'direct'
  };
}

const config = readConfig();

function git(cwd, args) {
  return execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  }).trim();
}

function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = { positional: [] };
  for (let index = 0; index < rest.length; index++) {
    const arg = rest[index];
    if (!arg.startsWith('--')) {
      options.positional.push(arg);
      continue;
    }
    const value = rest[++index];
    if (value === undefined) throw new Error(`${arg} needs a value`);
    options[arg.slice(2)] = value;
  }
  return { command, options };
}

function resolveRevision(repo, revision) {
  if (!revision || SPECIAL_REVISIONS.has(revision)) return revision;
  try {
    return git(repo, ['rev-parse', '--verify', '--end-of-options', `${revision}^{commit}`]);
  } catch {
    throw new Error(`unknown revision in ${repo}: ${revision}`);
  }
}

/** The worktree root holding `target`: a linked worktree is its own root. */
function findRepo(target, explicitRepo) {
  if (explicitRepo) return realpathSync(path.resolve(explicitRepo));
  const isDirectory = existsSync(target) && statSync(target).isDirectory();
  const directory = isDirectory ? target : nearestExisting(path.dirname(target));
  return realpathSync(git(directory, ['rev-parse', '--show-toplevel']));
}

/**
 * Resolves symlinked folders (a worktree reached through a link) but not the file itself, so a
 * symlinked file keeps its own path. The file may be gone, as in a diff of a deleted file.
 */
function realTarget(file) {
  const absolute = path.resolve(file);
  const directory = nearestExisting(path.dirname(absolute));
  return path.join(realpathSync(directory), path.relative(directory, absolute));
}

function nearestExisting(directory) {
  return existsSync(directory) ? directory : nearestExisting(path.dirname(directory));
}

function relativeTo(repo, target) {
  const relative = path.relative(repo, target);
  if (!relative || relative.startsWith('..')) throw new Error(`${target} is not inside ${repo}`);
  return relative.split(path.sep).join('/');
}

// VS Code decodes the query once before the extension sees it: `&` and `%` are escaped one more
// time so that a value holding them survives, everything else is encoded once. Parentheses are
// encoded too, or a markdown link would end at the first `)`.
function encodeValue(value) {
  return encodeURIComponent(value.replaceAll('%', '%25').replaceAll('&', '%26'))
    .replaceAll('(', '%28')
    .replaceAll(')', '%29');
}

function buildUrl(action, params) {
  const query = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => `${key}=${encodeValue(String(value))}`)
    .join('&');
  const url = `${config.scheme}://${EXTENSION_ID}/${action}?${query}`;
  // The fragment never reaches the page's server, so the repository paths stay on this machine.
  return config.isDirect ? url : `${WEB_PAGE}#${url}`;
}

function shortRevision(revision) {
  return /^[0-9a-f]{40}$/.test(revision) ? revision.slice(0, 7) : revision;
}

function build({ command, options }) {
  const common = { title: options.title, window: options.window };
  if (command === 'open' || command === 'diff') {
    const [file] = options.positional;
    if (!file) throw new Error(`${command} needs a file`);
    const target = realTarget(file);
    const repo = findRepo(target, options.repo);
    const relative = relativeTo(repo, target);
    const lines = options.lines;
    const location = lines ? `${relative}:${lines}` : relative;
    if (command === 'open') {
      const ref = resolveRevision(repo, options.ref);
      if ((!ref || ref === 'WORKTREE') && !existsSync(target))
        throw new Error(`no such file: ${target}`);
      const label =
        options.label ??
        (ref && ref !== 'WORKTREE' ? `${location} @ ${shortRevision(ref)}` : location);
      return { label, url: buildUrl('open', { repo, path: relative, lines, ref, ...common }) };
    }
    if (!options.base) throw new Error('diff needs --base');
    const base = resolveRevision(repo, options.base);
    const head = resolveRevision(repo, options.head ?? 'WORKTREE');
    const label = options.label ?? `${location} (${shortRevision(base)}..${shortRevision(head)})`;
    return { label, url: buildUrl('diff', { repo, path: relative, lines, base, head, ...common }) };
  }
  if (command === 'changes') {
    if (!options.base) throw new Error('changes needs --base');
    const repo = findRepo(realpathSync(path.resolve(options.positional[0] ?? '.')), options.repo);
    const base = resolveRevision(repo, options.base);
    const head = resolveRevision(repo, options.head ?? 'WORKTREE');
    const paths = options.paths
      ?.split(',')
      .map((entry) => relativeTo(repo, realTarget(path.resolve(repo, entry.trim()))))
      .join(',');
    const label =
      options.label ??
      `${shortRevision(base)}..${shortRevision(head)}${paths ? ` (${paths})` : ''}`;
    return { label, url: buildUrl('changes', { repo, base, head, paths, ...common }) };
  }
  throw new Error(`unknown command "${command}": use open, diff, changes or batch`);
}

/** Splits a line like a shell would for plain words and "double quoted" or 'single quoted' ones. */
function splitLine(line) {
  return [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(
    (match) => match[1] ?? match[2] ?? match[3]
  );
}

function printLink({ label, url }) {
  process.stdout.write(`[${label.replaceAll(']', '\\]')}](${url})\n`);
}

function main() {
  const argv = process.argv.slice(2);
  if (argv[0] !== 'batch') {
    printLink(build(parseArgs(argv)));
    return;
  }
  const lines = readFileSync(0, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  let hasFailed = false;
  for (const line of lines) {
    try {
      printLink(build(parseArgs(splitLine(line))));
    } catch (error) {
      hasFailed = true;
      process.stdout.write(`ERROR (${line}): ${error.message}\n`);
    }
  }
  if (hasFailed) process.exitCode = 1;
}

try {
  main();
} catch (error) {
  process.stderr.write(`agentpoint: ${error.message}\n`);
  process.exitCode = 1;
}
