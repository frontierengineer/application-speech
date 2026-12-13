import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, link, mkdir, open, readdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { type Machine, messageOf } from './machine.ts';

// A file a model needs, pinned: fetched from url, it must be bytes long with
// this SHA-256, or it is not kept.
export interface Remote {
  name: string;
  url: string;
  bytes: number;
  sha256: string;
}

export type Fetched = { ok: true } | { ok: false; reason: string };

async function sizeOf(path: string): Promise<number | null> {
  try {
    return (await stat(path)).size;
  } catch {
    return null;
  }
}

async function hashOf(path: string, hash: ReturnType<typeof createHash>): Promise<void> {
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
}

// The files that are not in directory, whole. A file is only ever renamed to
// its name once it was checked, so its size is enough.
export async function missing(directory: string, remotes: readonly Remote[]): Promise<Remote[]> {
  const absent: Remote[] = [];
  for (const remote of remotes) if ((await sizeOf(join(directory, remote.name))) !== remote.bytes) absent.push(remote);
  return absent;
}

// Fetches remote into directory, telling progress how many of its bytes are
// here. What an earlier attempt left in `<name>.part` is kept and continued
// from, so a large model survives a dropped connection. Nothing is kept
// under the file's own name unless its size and SHA-256 are the pinned ones.
export async function fetchFile(machine: Machine, remote: Remote, directory: string, progress: (bytes: number) => void, signal?: AbortSignal): Promise<Fetched> {
  const final = join(directory, remote.name);
  if ((await sizeOf(final)) === remote.bytes) {
    progress(remote.bytes);
    return { ok: true };
  }
  const part = `${final}.part`;
  try {
    await mkdir(directory, { recursive: true });
    let have = (await sizeOf(part)) ?? 0;
    if (have >= remote.bytes) {
      await rm(part, { force: true });
      have = 0;
    }
    let hash = createHash('sha256');
    if (have > 0) await hashOf(part, hash);
    const response = await machine.fetch(remote.url, { headers: have > 0 ? { Range: `bytes=${have}-` } : {}, redirect: 'follow', ...(signal === undefined ? {} : { signal }) });
    if (have > 0 && response.status === 200) {
      have = 0;
      hash = createHash('sha256');
      await rm(part, { force: true });
    }
    if ((response.status !== 200 && response.status !== 206) || response.body === null) {
      await response.body?.cancel();
      return { ok: false, reason: `${new URL(remote.url).host} answered ${response.status} for ${remote.name}` };
    }
    progress(have);
    const file = await open(part, have > 0 ? 'a' : 'w');
    try {
      for await (const chunk of response.body as unknown as AsyncIterable<Uint8Array>) {
        hash.update(chunk);
        await file.write(chunk);
        have += chunk.byteLength;
        progress(have);
        if (have > remote.bytes) break;
      }
    } finally {
      await file.close();
    }
    if (have !== remote.bytes || hash.digest('hex') !== remote.sha256) {
      await rm(part, { force: true });
      return { ok: false, reason: have === remote.bytes ? `${remote.name} arrived damaged` : `${remote.name} arrived as ${have} bytes, not ${remote.bytes}` };
    }
    await rename(part, final);
    return { ok: true };
  } catch (thrown) {
    return { ok: false, reason: `${remote.name} could not be fetched: ${messageOf(thrown)}` };
  }
}

// Fetches every file in turn, telling progress how many bytes of all of
// them are here.
export async function fetchAll(machine: Machine, remotes: readonly Remote[], directory: string, progress: (bytes: number, total: number) => void, signal?: AbortSignal): Promise<Fetched> {
  const total = remotes.reduce((sum, remote) => sum + remote.bytes, 0);
  let before = 0;
  for (const remote of remotes) {
    if (signal?.aborted === true) return { ok: false, reason: 'it was no longer wanted' };
    const fetched = await fetchFile(machine, remote, directory, (bytes) => progress(before + bytes, total), signal);
    if (!fetched.ok) return fetched;
    before += remote.bytes;
  }
  return { ok: true };
}

// A directory that may hold files already downloaded, and their pins.
export interface Kept {
  directory: string;
  files: readonly Remote[];
}

// Puts in directory each of remotes that another directory holds whole under
// the same pin, so it is not downloaded again: by a second name for the same
// file, or a copy where the file system gives it none. What cannot be put
// there is left to be fetched.
export async function share(remotes: readonly Remote[], directory: string, others: readonly Kept[]): Promise<void> {
  for (const remote of await missing(directory, remotes)) {
    const here = join(directory, remote.name);
    for (const other of others) {
      const same = other.files.find((file) => file.sha256 === remote.sha256 && file.bytes === remote.bytes);
      const there = same === undefined ? null : join(other.directory, same.name);
      if (there === null || (await sizeOf(there)) !== remote.bytes) continue;
      try {
        await mkdir(directory, { recursive: true });
        await rm(here, { force: true });
        await link(there, here).catch(async () => {
          await copyFile(there, `${here}.copy`);
          await rename(`${here}.copy`, here);
        });
        break;
      } catch {
        await rm(`${here}.copy`, { force: true }).catch(() => undefined);
      }
    }
  }
}

// Removes everything in directory but the entry named kept, until signal
// aborts, answering what it removed and what it could not.
export async function removeAllBut(directory: string, kept: string, signal: AbortSignal): Promise<{ removed: string[]; failed: string[] }> {
  const removed: string[] = [];
  const failed: string[] = [];
  for (const name of await readdir(directory).catch(() => [] as string[])) {
    if (signal.aborted) break;
    if (name === kept) continue;
    try {
      await rm(join(directory, name), { recursive: true, force: true });
      removed.push(name);
    } catch (thrown) {
      failed.push(`${name}: ${messageOf(thrown)}`);
    }
  }
  return { removed, failed };
}
