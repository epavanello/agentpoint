import * as path from 'node:path';

/** A side of a comparison: the files on disk, the staged files, or a commit. */
export type Revision = { kind: 'worktree' } | { kind: 'index' } | { kind: 'commit'; ref: string };

/** 1-based, inclusive. */
export interface LineRange {
  start: number;
  end: number;
}

interface RequestBase {
  /** Absolute path of the repository or worktree root. */
  repo: string;
  /** Run in the window that received the link, even when it has another folder open. */
  isCurrentWindow: boolean;
  title?: string;
}

export interface OpenRequest extends RequestBase {
  kind: 'open';
  /** Relative to `repo`, with `/` separators. */
  file: string;
  revision: Revision;
  lines?: LineRange;
}

export interface DiffRequest extends RequestBase {
  kind: 'diff';
  file: string;
  base: Revision;
  head: Revision;
  lines?: LineRange;
}

export interface ChangesRequest extends RequestBase {
  kind: 'changes';
  base: Revision;
  head: Revision;
  /** Relative paths (files or folders) the change list is limited to. */
  paths: string[];
}

export type Request = OpenRequest | DiffRequest | ChangesRequest;

export class RequestError extends Error {}

const MAX_TITLE_LENGTH = 200;
// A git revision as `git rev-parse` reads it, never starting with `-` so it cannot pass as an option.
const REVISION_PATTERN = /^[A-Za-z0-9._/@{}^~:-]+$/;

/**
 * Splits the query of a link. VS Code hands extensions the query already percent-decoded once, so
 * `URLSearchParams` would turn the `+` of a file name into a space: values are split by hand and
 * decoded once more, which the link builder needs only for `&` and `%`.
 */
export function parseQuery(query: string): Map<string, string> {
  const params = new Map<string, string>();
  for (const pair of query.split('&')) {
    if (!pair) continue;
    const separator = pair.indexOf('=');
    const key = separator === -1 ? pair : pair.slice(0, separator);
    const value = separator === -1 ? '' : pair.slice(separator + 1);
    params.set(key, decodeOnce(value));
  }
  return params;
}

function decodeOnce(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function parseRequest(uriPath: string, query: string): Request {
  const params = parseQuery(query);
  const kind = uriPath.replace(/^\/+|\/+$/g, '');
  const repo = parseRepo(params.get('repo'));
  const common: RequestBase = {
    repo,
    isCurrentWindow: params.get('window') === 'current',
    title: parseTitle(params.get('title'))
  };

  switch (kind) {
    case 'open':
      return {
        ...common,
        kind,
        file: parseFile(repo, params.get('path')),
        revision: parseRevision(params.get('ref'), 'ref') ?? { kind: 'worktree' },
        lines: parseLines(params.get('lines'))
      };
    case 'diff':
      return {
        ...common,
        kind,
        file: parseFile(repo, params.get('path')),
        ...parseComparison(params),
        lines: parseLines(params.get('lines'))
      };
    case 'changes':
      return {
        ...common,
        kind,
        ...parseComparison(params),
        paths: parsePaths(repo, params.get('paths'))
      };
    default:
      throw new RequestError(`Unknown action "${kind}": use open, diff or changes.`);
  }
}

function parseRepo(value: string | undefined): string {
  if (!value)
    throw new RequestError('Missing "repo": the absolute path of the repository or worktree.');
  if (!path.isAbsolute(value)) throw new RequestError(`"repo" must be an absolute path: ${value}`);
  return trimTrailingSeparator(path.normalize(value));
}

function trimTrailingSeparator(value: string): string {
  return value.length > 1 && value.endsWith(path.sep) ? value.slice(0, -1) : value;
}

/** Accepts a path relative to the repository or an absolute one inside it. */
function parseFile(repo: string, value: string | undefined): string {
  if (!value) throw new RequestError('Missing "path": the file, relative to "repo".');
  return toRelative(repo, value);
}

function toRelative(repo: string, value: string): string {
  const absolute = path.resolve(repo, value);
  const relative = path.relative(repo, absolute);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new RequestError(`"${value}" is not inside ${repo}.`);
  }
  return relative.split(path.sep).join('/');
}

function parsePaths(repo: string, value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => toRelative(repo, entry));
}

function parseRevision(value: string | undefined, name: string): Revision | undefined {
  if (!value) return undefined;
  if (value === 'WORKTREE') return { kind: 'worktree' };
  if (value === 'INDEX') return { kind: 'index' };
  if (!REVISION_PATTERN.test(value) || value.startsWith('-')) {
    throw new RequestError(`"${name}" is not a git revision: ${value}`);
  }
  return { kind: 'commit', ref: value };
}

function parseComparison(params: Map<string, string>): { base: Revision; head: Revision } {
  const base = parseRevision(params.get('base'), 'base');
  if (!base) throw new RequestError('Missing "base": the commit to compare from.');
  if (base.kind === 'worktree')
    throw new RequestError('"base" cannot be WORKTREE: put it in "head".');
  const head = parseRevision(params.get('head'), 'head') ?? { kind: 'worktree' };
  return { base, head };
}

/** `12` or `12-30`. */
export function parseLines(value: string | undefined): LineRange | undefined {
  if (!value) return undefined;
  const match = /^(\d+)(?:-(\d+))?$/.exec(value);
  if (!match) throw new RequestError(`"lines" must look like 12 or 12-30: ${value}`);
  const start = Number(match[1]);
  const end = match[2] === undefined ? start : Number(match[2]);
  if (start < 1 || end < start) throw new RequestError(`"lines" is not a valid range: ${value}`);
  return { start, end };
}

function parseTitle(value: string | undefined): string | undefined {
  const title = value?.trim();
  if (!title) return undefined;
  return title.length > MAX_TITLE_LENGTH ? `${title.slice(0, MAX_TITLE_LENGTH - 1)}…` : title;
}

/** Whether `child` is `parent` or inside it. */
export function isInside(child: string, parent: string): boolean {
  const relative = path.relative(parent, child);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}
