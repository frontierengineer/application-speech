import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Activity } from './activity.ts';
import { type Machine, messageOf } from './machine.ts';
import type { Model } from './models.ts';
import { Serial } from './preparing.ts';
import type { Sherpa, Tts } from './runtime.ts';
import type { Accent } from './voices.ts';

// A model loaded with one accent's lexicon, and the words that lexicon knows.
export interface Speaker {
  tts: Tts;
  known: (word: string) => boolean;
  // Kokoro speaks one sentence at a time, for every utterance on this worker.
  speaking: Serial;
}

export type Loaded = { ok: true; speaker: Speaker } | { ok: false; reason: string };

const ACCENTS: Record<Accent, string> = { us: 'American', gb: 'British' };

async function wordsOf(lexicon: string): Promise<Set<string>> {
  const words = new Set<string>();
  for (const line of (await readFile(lexicon, 'utf8')).split('\n')) {
    const space = line.indexOf(' ');
    if (space > 0) words.add(line.slice(0, space).toLowerCase());
  }
  return words;
}

export interface SpeakersOptions {
  machine: Machine;
  activity: Activity;
  sherpa: Sherpa;
  model: Model;
  // Where the model's files are.
  directory: string;
  threads: () => number;
  // Holds each load while it runs, so no file is removed under it.
  loads: Set<Promise<unknown>>;
}

// A model's speakers on this worker, one for each accent, each loaded the
// first time it is asked for. One that did not load is tried again the next
// time.
export class Speakers {
  private readonly held = new Map<Accent, Promise<Loaded>>();
  private readonly options: SpeakersOptions;

  constructor(options: SpeakersOptions) {
    this.options = options;
  }

  of(accent: Accent): Promise<Loaded> {
    const held = this.held.get(accent);
    if (held !== undefined) return held;
    const loading = this.load(accent);
    this.held.set(accent, loading);
    this.options.loads.add(loading);
    void loading.then((loaded) => {
      this.options.loads.delete(loading);
      if (!loaded.ok && this.held.get(accent) === loading) this.held.delete(accent);
    });
    return loading;
  }

  // Loads again each accent it has, as once the threads changed.
  again(): void {
    const accents = [...this.held.keys()];
    this.held.clear();
    for (const accent of accents) void this.of(accent);
  }

  private async load(accent: Accent): Promise<Loaded> {
    const { machine, activity, sherpa, model, directory } = this.options;
    const threads = this.options.threads();
    const lexicon = join(directory, `lexicon-${accent}-en.txt`);
    const began = machine.now();
    const what = `with the ${ACCENTS[accent]} lexicon, on ${threads} threads`;
    activity.record('', 'loading', `${model.title} ${what}`);
    try {
      const [tts, words] = await Promise.all([
        sherpa.OfflineTts.createAsync({
          model: { kokoro: { model: join(directory, model.weights), voices: join(directory, 'voices.bin'), tokens: join(directory, 'tokens.txt'), lexicon }, numThreads: threads, provider: 'cpu', debug: false },
          maxNumSentences: 1,
        }),
        wordsOf(lexicon),
      ]);
      activity.record('', 'ready', `${model.title} loaded ${what}`, { ms: machine.now() - began });
      return { ok: true, speaker: { tts, known: (word) => words.has(word), speaking: new Serial() } };
    } catch (thrown) {
      const reason = `${model.title} did not load: ${messageOf(thrown)}`;
      activity.record('', 'failed', reason, { ms: machine.now() - began });
      return { ok: false, reason };
    }
  }
}
