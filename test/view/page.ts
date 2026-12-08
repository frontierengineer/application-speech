import type { PanelContext, ConfigurationContext, Result, SpeakOptions, StoreChange, UtteranceEvent } from '../../../application';
import { registration } from '../../surface.ts';
import translations from '../../translations.json' with { type: 'json' };

// Speech's views drawn in a browser on a fake installation: a store in memory, kept on the window with what the
// sample spoke, for a test to read and change. speak answers what `window.speaking` holds, Unavailable by default.
interface Fake {
  values: Map<string, unknown>;
  spoken: { options: SpeakOptions; text: string[] }[];
  speaking: Result | null;
  change(key: string, value: unknown): void;
}

const fake = (): { fake: Fake; context: unknown } => {
  const handlers = new Set<{ prefix: string; handler: (change: StoreChange) => void }>();
  const tell = (change: StoreChange): void => {
    for (const each of handlers) if (change.key.startsWith(each.prefix)) setTimeout(() => each.handler(change), 0);
  };
  const state: Fake = {
    values: new Map(),
    spoken: [],
    speaking: { ok: false, unavailable: true, message: 'No speech synthesizer is placed. Place one on a worker in Workers, Speech.' },
    change(key, value) {
      if (value === undefined) state.values.delete(key);
      else state.values.set(key, JSON.parse(JSON.stringify(value)));
      tell({ key, kind: value === undefined ? 'deleted' : 'written' });
    },
  };
  const table = (translations as Record<string, Record<string, string>>).en ?? {};
  const context = {
    translate: (token: string) => table[token] ?? token,
    currentSurface: { language: () => 'en-US' },
    lifecycle: { onFocus: () => ({ unsubscribe() {} }), onBlur: () => ({ unsubscribe() {} }), isFocused: () => true, onUnmount: () => ({ unsubscribe() {} }) },
    store: {
      getJson: async (key: string) => ({ ok: true, value: state.values.has(key) ? JSON.parse(JSON.stringify(state.values.get(key))) : null }),
      putJson: async ({ key, value }: { key: string; value: unknown }) => {
        state.change(key, value);
        return { ok: true, value: undefined };
      },
      delete: async (key: string) => {
        if (state.values.has(key)) state.change(key, undefined);
        return { ok: true, value: undefined };
      },
      list: async (prefix: string) => ({ ok: true, value: [...state.values.keys()].filter((key) => key.startsWith(prefix)).sort() }),
      watch: (prefix: string, handler: (change: StoreChange) => void) => {
        const each = { prefix, handler };
        handlers.add(each);
        return { unsubscribe: () => void handlers.delete(each) };
      },
    },
    speechSynthesis: {
      speak: async (options: SpeakOptions, handler: (event: UtteranceEvent) => void) => {
        if (state.speaking !== null && !state.speaking.ok) return state.speaking;
        const spoken = { options, text: [] as string[] };
        state.spoken.push(spoken);
        return {
          ok: true,
          value: {
            write: async (text: string) => {
              spoken.text.push(text);
              return { ok: true, value: undefined };
            },
            flush: async () => ({ ok: true, value: undefined }),
            end: async () => {
              handler({ kind: 'started' });
              setTimeout(() => handler({ kind: 'ended', reason: 'finished' }), 50);
              return { ok: true, value: undefined };
            },
            cancel: () => undefined,
          },
        };
      },
      voices: async () => ({ ok: true, value: [] }),
    },
  };
  return { fake: state, context };
};

const event = (at: number, stream: string, kind: string, detail: string, extra: Record<string, number> = {}) => ({ at, stream, kind, detail, ...extra });
const BEGAN = Date.UTC(2026, 11, 8, 14, 3, 0);

// Two workers: a slow one, whose latest utterance came late and ran out of audio, and one that spoke in time.
const ACTIVITY = {
  'activity/worker-1': {
    workerId: 'worker-1', workerName: 'Old Xeon', voice: 'af_heart', updatedAt: BEGAN + 9000,
    events: [
      event(BEGAN, '', 'preparing', 'Getting Kokoro ready on this worker.'),
      event(BEGAN + 10, '', 'loading', 'Kokoro with the American lexicon, on 4 threads'),
      event(BEGAN + 4200, '', 'ready', 'Kokoro loaded with the American lexicon, on 4 threads', { ms: 4190 }),
      event(BEGAN + 5000, 'k3x9a', 'opened', 'Heart (af_heart), speed 1.26, first phrase early'),
      event(BEGAN + 5001, 'k3x9a', 'text', '148 chars in 31 writes', { ms: 90 }),
      event(BEGAN + 5002, 'k3x9a', 'queued', 'piece 1: "Good morning, everyone"'),
      event(BEGAN + 5003, 'k3x9a', 'rendering', 'piece 1'),
      event(BEGAN + 5950, 'k3x9a', 'rendered', 'piece 1: 1.20 s of audio, real-time factor 0.79', { ms: 947, audioMs: 1200 }),
      event(BEGAN + 5951, 'k3x9a', 'first-audio', 'first audio after 950 ms', { ms: 950 }),
      event(BEGAN + 5951, 'k3x9a', 'published', 'piece 1: 1200 ms of audio, 57600 bytes', { audioMs: 1200 }),
      event(BEGAN + 5960, 'k3x9a', 'queued', 'piece 2: "The build finished, and every test passed on the first try."'),
      event(BEGAN + 5961, 'k3x9a', 'rendering', 'piece 2'),
      event(BEGAN + 7600, 'k3x9a', 'rendered', 'piece 2: 2.90 s of audio, real-time factor 0.57', { ms: 1639, audioMs: 2900 }),
      event(BEGAN + 7601, 'k3x9a', 'underrun', 'piece 2 was ready 450 ms after the audio before it would have run out', { ms: 450 }),
      event(BEGAN + 7601, 'k3x9a', 'published', 'piece 2: 2900 ms of audio, 139200 bytes', { audioMs: 2900 }),
      event(BEGAN + 7602, 'k3x9a', 'end', 'nothing held'),
      event(BEGAN + 7700, 'k3x9a', 'ended', '2 pieces, 4.10 s of audio', { ms: 2700, audioMs: 4100 }),
    ],
  },
  'activity/worker-2': {
    workerId: 'worker-2', workerName: 'Studio', voice: 'bf_emma', updatedAt: BEGAN + 2000,
    events: [
      event(BEGAN + 1000, 'p0q1r', 'opened', 'Emma (bf_emma), speed 1, first phrase early'),
      event(BEGAN + 1001, 'p0q1r', 'text', '40 chars'),
      event(BEGAN + 1250, 'p0q1r', 'rendered', 'piece 1: 2.00 s of audio, real-time factor 0.12', { ms: 240, audioMs: 2000 }),
      event(BEGAN + 1251, 'p0q1r', 'first-audio', 'first audio after 250 ms', { ms: 250 }),
      event(BEGAN + 1300, '', 'failed', 'Kokoro did not load: out of memory', { ms: 12 }),
    ],
  },
};

Object.assign(window, {
  mountPanel: (withActivity = true) => {
    const { fake: state, context } = fake();
    if (withActivity) for (const [key, value] of Object.entries(ACTIVITY)) state.values.set(key, value);
    Object.assign(window, { fake: state, ACTIVITY });
    return registration.panels.activity.mount(context as PanelContext);
  },
  mountConfiguration: (settings?: unknown) => {
    const { fake: state, context } = fake();
    if (settings !== undefined) state.values.set('settings/speech', settings);
    Object.assign(window, { fake: state });
    return registration.configuration.mount(context as ConfigurationContext);
  },
});
