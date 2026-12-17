import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PendingLinks } from './pending';

describe('GIVEN links waiting for two repositories', () => {
  let directory: string;
  let pending: PendingLinks;

  beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'agentpoint-'));
    pending = new PendingLinks(directory);
    await pending.add({ repo: '/work/a', path: '/open', query: 'first' });
    await pending.add({ repo: '/work/b', path: '/open', query: 'other' });
    await pending.add({ repo: '/work/a', path: '/diff', query: 'second' });
  });

  afterEach(async () => {
    vi.useRealTimers();
    await fs.rm(directory, { recursive: true, force: true });
  });

  describe('WHEN the window of one repository claims them', () => {
    it('THEN takes its own, oldest first, once', async () => {
      const claimed = await pending.claim((repo) => repo === '/work/a');
      expect(claimed.map((link) => link.query)).toEqual(['first', 'second']);
      expect(await pending.claim((repo) => repo === '/work/a')).toEqual([]);
      expect((await pending.claim(() => true)).map((link) => link.query)).toEqual(['other']);
    });
  });

  describe('WHEN they are claimed after they expired', () => {
    it('THEN drops them', async () => {
      vi.useFakeTimers({ now: Date.now() + 3 * 60_000, toFake: ['Date'] });
      expect(await pending.claim(() => true)).toEqual([]);
      expect(await fs.readdir(directory)).toEqual([]);
    });
  });
});
