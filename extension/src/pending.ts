import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';

/** A link that arrived in a window without its repository, waiting for the window that has it. */
export interface PendingLink {
  repo: string;
  path: string;
  query: string;
  createdAt: number;
}

const PENDING_TTL_MS = 2 * 60_000;
const PENDING_SUFFIX = '.json';

/**
 * Links handed between windows through files in the extension's global storage, which every
 * window of the editor shares. Renaming a file is the claim, so only one window runs a link.
 */
export class PendingLinks {
  constructor(private readonly directory: string) {}

  async add(link: Omit<PendingLink, 'createdAt'>): Promise<void> {
    await fs.mkdir(this.directory, { recursive: true });
    const name = `${Date.now()}-${randomUUID()}`;
    const temporary = path.join(this.directory, `${name}.tmp`);
    await fs.writeFile(temporary, JSON.stringify({ ...link, createdAt: Date.now() }));
    await fs.rename(temporary, path.join(this.directory, `${name}${PENDING_SUFFIX}`));
  }

  /** Takes the links whose repository `isMine` accepts, oldest first, and drops expired ones. */
  async claim(isMine: (repo: string) => boolean): Promise<PendingLink[]> {
    const names = await fs.readdir(this.directory).catch(() => []);
    const claimed: PendingLink[] = [];
    for (const name of names.filter((entry) => entry.endsWith(PENDING_SUFFIX)).sort()) {
      const file = path.join(this.directory, name);
      const link = await readLink(file);
      if (!link || Date.now() - link.createdAt > PENDING_TTL_MS) {
        await fs.rm(file, { force: true });
        continue;
      }
      if (!isMine(link.repo)) continue;
      const claim = `${file}.${process.pid}.claimed`;
      const isClaimed = await fs.rename(file, claim).then(
        () => true,
        () => false,
      );
      if (!isClaimed) continue;
      await fs.rm(claim, { force: true });
      claimed.push(link);
    }
    return claimed;
  }
}

async function readLink(file: string): Promise<PendingLink | undefined> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as PendingLink;
  } catch {
    return undefined;
  }
}
