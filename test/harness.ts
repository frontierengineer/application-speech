import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Result, StoreChange, Subscription } from '../../application';
import { Following } from '../src/following.ts';
import type { Remote } from '../src/files.ts';
import type { Machine } from '../src/machine.ts';
import type { Sherpa, Tts } from '../src/runtime.ts';

export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

export function remoteOf(name: string, text: string, at = 'https://models.test'): { remote: Remote; bytes: Uint8Array } {
  const bytes = new TextEncoder().encode(text);
  return { remote: { name, url: `${at}/${name}`, bytes: bytes.length, sha256: sha256(bytes) }, bytes };
}

export interface FakeSherpa extends Sherpa {
  // The sounds of each sentence it was given, as a string.
  spoken: string[];
  requests: { sounds: string; sid: number; speed: number }[];
  ttsConfigs: object[];
  // How long each sentence takes to speak; its audio lasts a millisecond for each sound.
  renderMs: number;
}

export function fakeSherpa(): FakeSherpa {
  const sherpa: FakeSherpa = {
    spoken: [],
    requests: [],
    ttsConfigs: [],
    renderMs: 5,
    OfflineTts: {
      async createAsync(config: object): Promise<Tts> {
        sherpa.ttsConfigs.push(config);
        return {
          sampleRate: 24000,
          async generateAsync({ generationConfig: { sid, speed, phonemeCodepoints } }) {
            const sounds = phonemeCodepoints.map((codes) => String.fromCodePoint(...codes)).join('|');
            sherpa.spoken.push(sounds);
            sherpa.requests.push({ sounds, sid, speed });
            await new Promise((resolve) => { setTimeout(resolve, sherpa.renderMs); });
            return { samples: new Float32Array(sounds.length * 24).fill(0.25), sampleRate: 24000 };
          },
        };
      },
    },
  };
  return sherpa;
}

// The application's store, in memory: what a test reads and writes, every
// write in order, and watches told of each change after the call answers.
export interface FakeStore {
  values: Map<string, unknown>;
  writes: { key: string; at: number; value: unknown }[];
  getJson(key: string): Promise<Result<unknown>>;
  putJson(options: { key: string; value: unknown }): Promise<Result>;
  delete(key: string): Promise<Result>;
  list(prefix: string): Promise<Result<string[]>>;
  watch(prefix: string, handler: (change: StoreChange) => void): Subscription;
}

export function fakeStore(): FakeStore {
  const watchers = new Set<{ prefix: string; handler: (change: StoreChange) => void }>();
  const tell = (change: StoreChange): void => {
    for (const watcher of [...watchers]) if (change.key.startsWith(watcher.prefix)) queueMicrotask(() => watcher.handler(change));
  };
  const store: FakeStore = {
    values: new Map(),
    writes: [],
    async getJson(key) {
      return { ok: true, value: store.values.has(key) ? JSON.parse(JSON.stringify(store.values.get(key))) : null };
    },
    async putJson({ key, value }) {
      const copy = JSON.parse(JSON.stringify(value));
      store.values.set(key, copy);
      store.writes.push({ key, at: Date.now(), value: copy });
      tell({ key, kind: 'written' });
      return { ok: true, value: undefined };
    },
    async delete(key) {
      if (store.values.delete(key)) tell({ key, kind: 'deleted' });
      return { ok: true, value: undefined };
    },
    async list(prefix) {
      return { ok: true, value: [...store.values.keys()].filter((key) => key.startsWith(prefix)).sort() };
    },
    watch(prefix, handler) {
      const watcher = { prefix, handler };
      watchers.add(watcher);
      return { unsubscribe: () => void watchers.delete(watcher) };
    },
  };
  return store;
}

export interface Harness {
  base: string;
  store: FakeStore;
  // Speech's own host, which the engine reports its levels to.
  following: Following;
  machine: Machine;
  sherpa: FakeSherpa;
  served: Map<string, Uint8Array>;
  fetched: { url: string; range: string | null }[];
  directories: { private: string; scratch: string; placed: string };
}

// A worker with sherpa-onnx already installed, whose network serves only
// what a test puts in `served`.
export function harness(options: { installed?: boolean } = {}): Harness {
  const base = mkdtempSync(join(tmpdir(), 'speech-'));
  const directories = { private: join(base, 'private'), scratch: join(base, 'scratch'), placed: join(base, 'placed') };
  if (options.installed !== false) {
    const installed = join(directories.private, 'sherpa-onnx-2.0.3', 'node_modules', 'sherpa-onnx-node');
    mkdirSync(installed, { recursive: true });
    writeFileSync(join(installed, 'package.json'), JSON.stringify({ name: 'sherpa-onnx-node', version: '2.0.3' }));
  }
  const sherpa = fakeSherpa();
  const served = new Map<string, Uint8Array>();
  const fetched: Harness['fetched'] = [];
  const machine: Machine = {
    env: { PATH: '' },
    platform: 'linux',
    arch: 'x64',
    execPath: join(base, 'no-node', 'node'),
    cores: 4,
    now: () => Date.now(),
    fetch: async (input, init) => {
      const url = String(input);
      const range = new Headers(init?.headers).get('range');
      fetched.push({ url, range });
      const body = served.get(url);
      if (body === undefined) return new Response('missing', { status: 404 });
      const from = range === null ? 0 : Number(/bytes=(\d+)-/.exec(range)?.[1] ?? 0);
      return new Response(body.slice(from), { status: from > 0 ? 206 : 200 });
    },
    later: (ms, fn) => {
      const timer = setTimeout(fn, ms);
      timer.unref();
      return () => clearTimeout(timer);
    },
    load: () => sherpa,
    collect: () => undefined,
  };
  return { base, store: fakeStore(), following: new Following(), machine, sherpa, served, fetched, directories };
}

export const APPLICATION = 'github.com/frontierengineer/application-speech';
export const WORKER = { id: 'worker-1', title: () => 'Test worker', isConnected: () => true };

export const contextOf = (h: Harness) => ({
  applicationId: APPLICATION, directories: h.directories, store: h.store, currentWorker: WORKER,
  methods: {
    call: async (applicationId: string, methodId: string, input: Record<string, unknown>) => {
      if (applicationId !== APPLICATION || methodId !== 'report-levels') throw new Error(`${applicationId} ${methodId} is not the engine's to call`);
      const answer = h.following.report(JSON.parse(JSON.stringify(input)));
      return 'ok' in answer ? answer : { ok: true, value: answer };
    },
  },
}) as never;

export async function eventually<T>(what: string, check: () => T | null | undefined | false, ms = 3000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const found = check();
    if (found) return found;
    if (Date.now() > deadline) throw new Error(`${what} did not happen within ${ms} ms`);
    await new Promise((resolve) => { setTimeout(resolve, 10); });
  }
}
