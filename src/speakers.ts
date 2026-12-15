import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Activity } from './activity.ts';
import { type Machine, messageOf } from './machine.ts';
import type { Model } from './models.ts';
import { Pronunciation } from './pronounce.ts';
import type { Sherpa, Tts } from './runtime.ts';
import { Turns } from './turns.ts';
import type { Accent } from './voices.ts';

// A model loaded, and how an accent says each word.
export interface Speaker {
  tts: Tts;
  pronunciation: Pronunciation;
  // Whose sentence Kokoro speaks next, of every utterance on this worker.
  turns: Turns;
}

export type Loaded = { ok: true; speaker: Speaker } | { ok: false; reason: string };

const ACCENTS: Record<Accent, string> = { us: 'American', gb: 'British' };

// A lexicon has a word on each line and its sounds after it, a space between
// each.
async function lexiconOf(path: string): Promise<Map<string, string>> {
  const lexicon = new Map<string, string>();
  for (const line of (await readFile(path, 'utf8')).split('\n')) {
    const space = line.indexOf(' ');
    if (space > 0) lexicon.set(line.slice(0, space).toLowerCase(), line.slice(space + 1).replace(/\s/g, ''));
  }
  return lexicon;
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

// A model's speakers on this worker, one for each accent: the model is loaded
// once for them all, and each accent's lexicon the first time it is asked for.
// What did not load is tried again the next time.
export class Speakers {
  private model: Promise<Tts> | null = null;
  private readonly accents = new Map<Accent, Promise<Pronunciation>>();
  private readonly turns: Turns;
  private readonly options: SpeakersOptions;

  constructor(options: SpeakersOptions) {
    this.options = options;
    this.turns = new Turns(options.machine.now);
  }

  async of(accent: Accent): Promise<Loaded> {
    try {
      const [tts, pronunciation] = await Promise.all([this.loaded(), this.lexicon(accent)]);
      return { ok: true, speaker: { tts, pronunciation, turns: this.turns } };
    } catch (thrown) {
      return { ok: false, reason: messageOf(thrown) };
    }
  }

  // Loads the model again, as once the threads changed.
  again(): void {
    this.model = null;
    this.loaded().catch(() => undefined);
  }

  private loaded(): Promise<Tts> {
    if (this.model !== null) return this.model;
    const { sherpa, model, directory } = this.options;
    const threads = this.options.threads();
    const loading = this.load(model.title, `, on ${threads} threads`, () => sherpa.OfflineTts.createAsync({
      model: { kokoro: { model: join(directory, model.weights), voices: join(directory, 'voices.bin'), tokens: join(directory, 'tokens.txt') }, numThreads: threads, provider: 'cpu', debug: false },
      maxNumSentences: 1,
    }));
    this.model = loading;
    loading.catch(() => {
      if (this.model === loading) this.model = null;
    });
    return loading;
  }

  private lexicon(accent: Accent): Promise<Pronunciation> {
    const held = this.accents.get(accent);
    if (held !== undefined) return held;
    const loading = this.load(`The ${ACCENTS[accent]} lexicon`, '', async () => new Pronunciation(accent, await lexiconOf(join(this.options.directory, `lexicon-${accent}-en.txt`))));
    this.accents.set(accent, loading);
    loading.catch(() => this.accents.delete(accent));
    return loading;
  }

  private load<T>(what: string, how: string, run: () => Promise<T>): Promise<T> {
    const { machine, activity, loads } = this.options;
    const began = machine.now();
    activity.record('', 'loading', `${what}${how}`);
    const loading = Promise.resolve().then(run).then((value) => {
      activity.record('', 'ready', `${what} loaded${how}`, { ms: machine.now() - began });
      return value;
    }, (thrown: unknown) => {
      const reason = `${what} did not load: ${messageOf(thrown)}`;
      activity.record('', 'failed', reason, { ms: machine.now() - began });
      throw new Error(reason);
    });
    const settled = loading.then(() => undefined, () => undefined);
    loads.add(settled);
    void settled.then(() => loads.delete(settled));
    return loading;
  }
}
