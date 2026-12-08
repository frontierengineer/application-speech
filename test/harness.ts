import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Remote } from '../src/files.ts';
import type { Machine } from '../src/machine.ts';
import type { Sherpa, Tts } from '../src/runtime.ts';

export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

export function remoteOf(name: string, text: string): { remote: Remote; bytes: Uint8Array } {
  const bytes = new TextEncoder().encode(text);
  return { remote: { name, url: `https://models.test/${name}`, bytes: bytes.length, sha256: sha256(bytes) }, bytes };
}

export interface FakeSherpa extends Sherpa {
  spoken: string[];
  ttsConfigs: object[];
}

export function fakeSherpa(): FakeSherpa {
  const sherpa: FakeSherpa = {
    spoken: [],
    ttsConfigs: [],
    OfflineTts: {
      async createAsync(config: object): Promise<Tts> {
        sherpa.ttsConfigs.push(config);
        return {
          sampleRate: 24000,
          async generateAsync({ text, onProgress }) {
            sherpa.spoken.push(text);
            await new Promise((resolve) => { setTimeout(resolve, 5); });
            const samples = new Float32Array(text.length * 24).fill(0.25);
            const half = samples.subarray(0, Math.floor(samples.length / 2));
            if (onProgress !== undefined && onProgress({ samples: half, progress: 0.5 }) === 0) return { samples: half, sampleRate: 24000 };
            return { samples, sampleRate: 24000 };
          },
        };
      },
    },
  };
  return sherpa;
}

export interface Harness {
  base: string;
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
  };
  return { base, machine, sherpa, served, fetched, directories };
}

export const contextOf = (h: Harness) => ({ directories: h.directories }) as never;

export async function eventually<T>(what: string, check: () => T | null | undefined | false, ms = 3000): Promise<T> {
  const deadline = Date.now() + ms;
  for (;;) {
    const found = check();
    if (found) return found;
    if (Date.now() > deadline) throw new Error(`${what} did not happen within ${ms} ms`);
    await new Promise((resolve) => { setTimeout(resolve, 10); });
  }
}
