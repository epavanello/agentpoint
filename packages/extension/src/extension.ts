import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { PendingLinks } from './pending';
import {
  type ChangesRequest,
  type DiffRequest,
  type LineRange,
  type OpenRequest,
  type Request,
  RequestError,
  type Revision,
  isInside,
  parseRequest
} from './request';
import type { API as GitApi, Change, GitExtension, Repository } from './vendor/git';

// The built-in Git extension reads `~` as the staged version of a file.
const GIT_INDEX_REF = '~';
const SHORT_SHA_LENGTH = 7;

let pendingLinks: PendingLinks;

export function activate(context: vscode.ExtensionContext): void {
  pendingLinks = new PendingLinks(path.join(context.globalStorageUri.fsPath, 'pending'));
  const runPendingLinks = (): void => void handlePendingLinks();

  context.subscriptions.push(
    vscode.window.registerUriHandler({ handleUri: (uri) => void handleLink(uri) }),
    vscode.window.onDidChangeWindowState((state) => {
      if (state.focused) runPendingLinks();
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(runPendingLinks)
  );
  runPendingLinks();
}

export function deactivate(): void {}

async function handleLink(uri: vscode.Uri): Promise<void> {
  await reportErrors(async () => {
    const request = parseRequest(uri.path, uri.query);
    const repo = await resolveRepo(request.repo);
    if (request.isCurrentWindow || (await isOpenHere(repo))) {
      await run({ ...request, repo });
      return;
    }
    await pendingLinks.add({ repo, path: uri.path, query: uri.query });
    // Focuses the window that already has the folder, or opens a new one; either picks the link up.
    await vscode.commands.executeCommand('vscode.openFolder', vscode.Uri.file(repo), {
      forceNewWindow: true
    });
  });
}

async function handlePendingLinks(): Promise<void> {
  const folders = await workspaceFolderPaths();
  if (folders.length === 0) return;
  const links = await pendingLinks.claim((repo) =>
    folders.some((folder) => isInside(repo, folder))
  );
  for (const link of links) {
    await reportErrors(() => run({ ...parseRequest(link.path, link.query), repo: link.repo }));
  }
}

async function reportErrors(action: () => Promise<void>): Promise<void> {
  try {
    await action();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    void vscode.window.showErrorMessage(`Agentpoint: ${message}`);
    if (!(error instanceof RequestError)) console.error('[agentpoint]', error);
  }
}

async function resolveRepo(repo: string): Promise<string> {
  try {
    return await fs.realpath(repo);
  } catch {
    throw new RequestError(`Repository not found: ${repo}`);
  }
}

async function workspaceFolderPaths(): Promise<string[]> {
  const folders = vscode.workspace.workspaceFolders ?? [];
  return Promise.all(
    folders.map((folder) => fs.realpath(folder.uri.fsPath).catch(() => folder.uri.fsPath))
  );
}

async function isOpenHere(repo: string): Promise<boolean> {
  return (await workspaceFolderPaths()).some((folder) => isInside(repo, folder));
}

function run(request: Request): Promise<void> {
  switch (request.kind) {
    case 'open':
      return openFile(request);
    case 'diff':
      return openDiff(request);
    case 'changes':
      return openChanges(request);
  }
}

async function openFile(request: OpenRequest): Promise<void> {
  const fileUri = vscode.Uri.file(path.join(request.repo, request.file));
  const git =
    request.revision.kind === 'worktree'
      ? undefined
      : await prepareGit(request.repo, [request.revision]);
  if (!git) await assertExists(fileUri);
  const document = await vscode.workspace.openTextDocument(
    git ? atRevision(git, fileUri, request.revision) : fileUri
  );
  const selection = request.lines && toRange(document, request.lines);
  const editor = await vscode.window.showTextDocument(document, { preview: false, selection });
  if (selection) editor.revealRange(selection, vscode.TextEditorRevealType.InCenter);
}

async function openDiff(request: DiffRequest): Promise<void> {
  const git = await prepareGit(request.repo, [request.base, request.head]);
  const fileUri = vscode.Uri.file(path.join(request.repo, request.file));
  const left = atRevision(git, fileUri, request.base);
  const right = atRevision(git, fileUri, request.head);
  const selection =
    request.lines && toRange(await vscode.workspace.openTextDocument(right), request.lines);
  const title =
    request.title ??
    `${path.basename(request.file)} (${revisionLabel(request.base)} ↔ ${revisionLabel(request.head)})`;
  await vscode.commands.executeCommand('vscode.diff', left, right, title, {
    preview: false,
    selection
  });
}

async function openChanges(request: ChangesRequest): Promise<void> {
  const git = await prepareGit(request.repo, [request.base, request.head]);
  const changes = (await listChanges(git.repository, request)).filter(
    (change) => isSelected(request, headPath(change)) || isSelected(request, change.originalUri)
  );
  const comparison = `${revisionLabel(request.base)} ↔ ${revisionLabel(request.head)}`;
  if (changes.length === 0) {
    void vscode.window.showInformationMessage(`Agentpoint: no changes between ${comparison}.`);
    return;
  }
  const resources = changes.map((change) => [
    headPath(change),
    atRevision(git, change.originalUri, request.base),
    atRevision(git, headPath(change), request.head)
  ]);
  const title = request.title ?? `${path.basename(request.repo)}: ${comparison}`;
  await vscode.commands.executeCommand('vscode.changes', title, resources);
}

function listChanges(repository: Repository, { base, head }: ChangesRequest): Promise<Change[]> {
  if (base.kind === 'commit') {
    if (head.kind === 'worktree') return repository.diffWith(base.ref);
    if (head.kind === 'index') return repository.diffIndexWith(base.ref);
    return repository.diffBetween(base.ref, head.ref);
  }
  if (base.kind === 'index' && head.kind === 'worktree') {
    return Promise.resolve([...repository.state.workingTreeChanges]);
  }
  throw new RequestError('From INDEX, "changes" can only compare with WORKTREE.');
}

function headPath(change: Change): vscode.Uri {
  return change.renameUri ?? change.uri;
}

function isSelected(request: ChangesRequest, uri: vscode.Uri): boolean {
  if (request.paths.length === 0) return true;
  return request.paths.some((selected) => isInside(uri.fsPath, path.join(request.repo, selected)));
}

interface PreparedGit {
  api: GitApi;
  repository: Repository;
}

async function prepareGit(repo: string, revisions: Revision[]): Promise<PreparedGit> {
  const api = await getGitApi();
  const repository = await getRepository(api, repo);
  for (const revision of revisions) {
    if (revision.kind !== 'commit') continue;
    await repository.getCommit(revision.ref).catch(() => {
      throw new RequestError(`Unknown revision in ${repo}: ${revision.ref}`);
    });
  }
  return { api, repository };
}

async function getGitApi(): Promise<GitApi> {
  const extension = vscode.extensions.getExtension<GitExtension>('vscode.git');
  if (!extension) throw new RequestError('The built-in Git extension is missing.');
  const exports = extension.isActive ? extension.exports : await extension.activate();
  if (!exports.enabled)
    throw new RequestError('The built-in Git extension is disabled (git.enabled).');
  return exports.getAPI(1);
}

async function getRepository(api: GitApi, repo: string): Promise<Repository> {
  const uri = vscode.Uri.file(repo);
  const known = api.getRepository(uri);
  if (known && path.relative(known.rootUri.fsPath, repo) === '') return known;
  const opened = await api.openRepository(uri);
  if (!opened) throw new RequestError(`Not a git repository: ${repo}`);
  return opened;
}

function atRevision(git: PreparedGit, fileUri: vscode.Uri, revision: Revision): vscode.Uri {
  switch (revision.kind) {
    case 'worktree':
      return fileUri;
    case 'index':
      return git.api.toGitUri(fileUri, GIT_INDEX_REF);
    case 'commit':
      return git.api.toGitUri(fileUri, revision.ref);
  }
}

function revisionLabel(revision: Revision): string {
  switch (revision.kind) {
    case 'worktree':
      return 'Working Tree';
    case 'index':
      return 'Index';
    case 'commit':
      return /^[0-9a-f]{40}$/.test(revision.ref)
        ? revision.ref.slice(0, SHORT_SHA_LENGTH)
        : revision.ref;
  }
}

function toRange(document: vscode.TextDocument, lines: LineRange): vscode.Range {
  const lastLine = Math.max(document.lineCount - 1, 0);
  const start = Math.min(lines.start - 1, lastLine);
  const end = Math.min(lines.end - 1, lastLine);
  return new vscode.Range(start, 0, end, document.lineAt(end).text.length);
}

async function assertExists(uri: vscode.Uri): Promise<void> {
  try {
    await vscode.workspace.fs.stat(uri);
  } catch {
    throw new RequestError(`File not found: ${uri.fsPath}`);
  }
}
