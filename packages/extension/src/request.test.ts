import { describe, expect, it } from 'vitest';
import { RequestError, isInside, parseQuery, parseRequest } from './request';

const REPO = '/work/app';

describe('GIVEN a query VS Code already decoded once', () => {
  describe('WHEN a value holds a + and a pre-escaped &', () => {
    it('THEN keeps the + and restores the &', () => {
      const params = parseQuery('path=src/routes/+page.svelte&title=a %26 b');
      expect(params.get('path')).toBe('src/routes/+page.svelte');
      expect(params.get('title')).toBe('a & b');
    });
  });

  describe('WHEN a value holds a lone %', () => {
    it('THEN keeps it as written', () => {
      expect(parseQuery('path=100%.txt').get('path')).toBe('100%.txt');
    });
  });
});

describe('GIVEN an open link', () => {
  describe('WHEN it names a file, a range and no ref', () => {
    it('THEN opens the file on disk at that range', () => {
      expect(parseRequest('/open', `repo=${REPO}&path=src/a.ts&lines=10-20`)).toEqual({
        kind: 'open',
        repo: REPO,
        file: 'src/a.ts',
        revision: { kind: 'worktree' },
        lines: { start: 10, end: 20 },
        isCurrentWindow: false,
        title: undefined
      });
    });
  });

  describe('WHEN the path is absolute inside the repository', () => {
    it('THEN makes it relative', () => {
      const request = parseRequest('/open', `repo=${REPO}/&path=${REPO}/src/a.ts&lines=7`);
      expect(request).toMatchObject({ repo: REPO, file: 'src/a.ts', lines: { start: 7, end: 7 } });
    });
  });

  describe('WHEN the path leaves the repository', () => {
    it('THEN refuses it', () => {
      expect(() => parseRequest('/open', `repo=${REPO}&path=../secret`)).toThrow(
        new RequestError('"../secret" is not inside /work/app.')
      );
    });
  });

  describe('WHEN the range is reversed', () => {
    it('THEN refuses it', () => {
      expect(() => parseRequest('/open', `repo=${REPO}&path=a.ts&lines=20-10`)).toThrow(
        new RequestError('"lines" is not a valid range: 20-10')
      );
    });
  });
});

describe('GIVEN a diff link', () => {
  describe('WHEN it has a base and no head', () => {
    it('THEN compares the base with the working tree', () => {
      const request = parseRequest('/diff', `repo=${REPO}&path=a.ts&base=abc123`);
      expect(request).toMatchObject({
        kind: 'diff',
        base: { kind: 'commit', ref: 'abc123' },
        head: { kind: 'worktree' }
      });
    });
  });

  describe('WHEN head is INDEX', () => {
    it('THEN compares with the staged files', () => {
      const request = parseRequest('/diff', `repo=${REPO}&path=a.ts&base=HEAD&head=INDEX`);
      expect(request).toMatchObject({ head: { kind: 'index' } });
    });
  });

  describe('WHEN the base is missing', () => {
    it('THEN refuses it', () => {
      expect(() => parseRequest('/diff', `repo=${REPO}&path=a.ts`)).toThrow(
        new RequestError('Missing "base": the commit to compare from.')
      );
    });
  });

  describe('WHEN a revision looks like an option', () => {
    it('THEN refuses it', () => {
      expect(() => parseRequest('/diff', `repo=${REPO}&path=a.ts&base=--output=x`)).toThrow(
        new RequestError('"base" is not a git revision: --output=x')
      );
    });
  });
});

describe('GIVEN a changes link', () => {
  describe('WHEN it lists paths and asks for the current window', () => {
    it('THEN keeps the paths relative and the window flag', () => {
      const request = parseRequest(
        '/changes',
        `repo=${REPO}&base=main&head=feature&paths=src, docs/a.md&window=current`
      );
      expect(request).toMatchObject({
        kind: 'changes',
        paths: ['src', 'docs/a.md'],
        isCurrentWindow: true
      });
    });
  });
});

describe('GIVEN an unknown action', () => {
  describe('WHEN the link is parsed', () => {
    it('THEN names the actions it knows', () => {
      expect(() => parseRequest('/blame', `repo=${REPO}`)).toThrow(
        new RequestError('Unknown action "blame": use open, diff or changes.')
      );
    });
  });
});

describe('GIVEN two paths', () => {
  describe('WHEN one is a folder of the other', () => {
    it('THEN only the inner one is inside', () => {
      expect(isInside('/work/app/src', '/work/app')).toBe(true);
      expect(isInside('/work/app', '/work/app')).toBe(true);
      expect(isInside('/work/app-2', '/work/app')).toBe(false);
      expect(isInside('/work', '/work/app')).toBe(false);
    });
  });
});
