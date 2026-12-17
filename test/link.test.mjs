import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';

const SCRIPT = path.resolve(import.meta.dirname, '../plugin/skills/agentpoint/scripts/link.mjs');

function git(cwd, ...args) {
  return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8' }).trim();
}

function link(cwd, args, input, env = {}) {
  const result = spawnSync('node', [SCRIPT, ...args], {
    cwd,
    input,
    encoding: 'utf8',
    // XDG_CONFIG_HOME away from the user's own config file.
    env: {
      ...process.env,
      XDG_CONFIG_HOME: cwd,
      AGENTPOINT_LINK: '',
      AGENTPOINT_SCHEME: 'cursor',
      ...env
    }
  });
  return { stdout: result.stdout.trim(), stderr: result.stderr.trim(), status: result.status };
}

const WEB_PAGE = 'https://epavanello.github.io/agentpoint/#';

/** The editor URL of a printed markdown link, its query values read as the extension reads them. */
function parse(markdown) {
  const link = markdown.match(/\]\((.*)\)$/)[1];
  assert.ok(link.startsWith(WEB_PAGE), `${link} goes through the web page`);
  const url = link.slice(WEB_PAGE.length);
  const [, action, query] = url.match(/^cursor:\/\/epavanello\.agentpoint\/(\w+)\?(.*)$/);
  // The editor decodes the query once, then the extension splits it and decodes each value again.
  const params = Object.fromEntries(
    decodeURIComponent(query)
      .split('&')
      .map((pair) => {
        const [key, ...value] = pair.split('=');
        return [key, decodeURIComponent(value.join('='))];
      })
  );
  return { action, params };
}

describe('GIVEN a repository with a linked worktree', () => {
  let root;
  let repo;
  let worktree;
  let firstCommit;

  before(() => {
    root = realpathSync(mkdtempSync(path.join(tmpdir(), 'agentpoint-link-')));
    repo = path.join(root, 'repo');
    mkdirSync(path.join(repo, 'src/routes'), { recursive: true });
    git(root, 'init', '-q', '-b', 'main', repo);
    git(repo, 'config', 'user.email', 'test@example.com');
    git(repo, 'config', 'user.name', 'Test');
    writeFileSync(path.join(repo, 'src/routes/+page & co.svelte'), 'one\n');
    git(repo, 'add', '.');
    git(repo, 'commit', '-qm', 'first');
    firstCommit = git(repo, 'rev-parse', 'HEAD');
    worktree = path.join(root, 'feature');
    git(repo, 'worktree', 'add', '-q', '-b', 'feature', worktree);
  });

  after(() => rmSync(root, { recursive: true, force: true }));

  describe('WHEN a link opens a file whose name holds + and &', () => {
    it('THEN the extension reads the name back intact', () => {
      const { stdout } = link(repo, ['open', 'src/routes/+page & co.svelte', '--lines', '3-8']);
      const { action, params } = parse(stdout);
      assert.equal(action, 'open');
      assert.deepEqual(params, {
        repo,
        path: 'src/routes/+page & co.svelte',
        lines: '3-8'
      });
      assert.ok(stdout.startsWith('[src/routes/+page & co.svelte:3-8]('));
    });
  });

  describe('WHEN a diff names the file inside the worktree and a branch as base', () => {
    it('THEN points at the worktree and pins the branch to its SHA', () => {
      const file = path.join(worktree, 'src/routes/+page & co.svelte');
      const { params } = parse(link(root, ['diff', file, '--base', 'main']).stdout);
      assert.equal(params.repo, worktree);
      assert.equal(params.base, firstCommit);
      assert.equal(params.head, 'WORKTREE');
    });
  });

  describe('WHEN a batch holds a good line and a bad one', () => {
    it('THEN prints the good link, reports the bad line and fails', () => {
      const { stdout, status } = link(repo, ['batch'], 'changes --base main\nopen missing.ts\n');
      const [good, bad] = stdout.split('\n');
      assert.equal(parse(good).action, 'changes');
      assert.equal(bad, `ERROR (open missing.ts): no such file: ${path.join(repo, 'missing.ts')}`);
      assert.equal(status, 1);
    });
  });

  describe('WHEN the links are set to direct', () => {
    it('THEN prints the editor link itself', () => {
      const { stdout } = link(repo, ['changes', '--base', 'main'], undefined, {
        AGENTPOINT_LINK: 'direct'
      });
      assert.match(stdout, /\]\(cursor:\/\/epavanello\.agentpoint\/changes\?/);
    });
  });

  describe('WHEN the base is not a revision', () => {
    it('THEN refuses it', () => {
      const { stderr, status } = link(repo, ['changes', '--base', 'nope']);
      assert.equal(stderr, `agentpoint: unknown revision in ${repo}: nope`);
      assert.equal(status, 1);
    });
  });
});
