import type { PanelContext, ConfigurationContext, Result, SpeakOptions, StoreChange, ToastInput, UtteranceEvent } from '../../../application';
import { registration } from '../../surface.ts';
import translations from '../../translations.json' with { type: 'json' };

// Speech's views drawn in a browser on a fake installation: a store in memory, kept on the window with what the
// sample spoke, the toasts shown and this surface's preferences, for a test to read and change. speak answers what
// `speaking` holds, Unavailable by default; held, an utterance plays until it is cancelled. A read or a write of the
// store fails with what `refused` says of it.
interface Fake {
  values: Map<string, unknown>;
  preferences: Map<string, unknown>;
  connected: Record<string, boolean>;
  spoken: { options: SpeakOptions; text: string[]; cancelled: boolean }[];
  speaking: Result | null;
  held: boolean;
  // The id an utterance has, undefined on a Frontier that gives none; and what tells its events and its levels.
  id: string | undefined;
  followed: { applicationId: string; methodId: string; input: unknown; left: boolean }[];
  tell(event: UtteranceEvent): void;
  hear(levels: unknown): void;
  lose(failure: unknown): void;
  toasts: ToastInput[];
  refused: { read?: string; write?: string };
  change(key: string, value: unknown): void;
}

const fake = (): { fake: Fake; context: unknown } => {
  const handlers = new Set<{ prefix: string; handler: (change: StoreChange) => void }>();
  const tell = (change: StoreChange): void => {
    for (const each of handlers) if (change.key.startsWith(each.prefix)) setTimeout(() => each.handler(change), 0);
  };
  const state: Fake = {
    values: new Map(),
    preferences: new Map(),
    connected: { 'worker-1': true, 'worker-2': true },
    spoken: [],
    held: false,
    id: 'said-1',
    followed: [],
    tell: () => undefined,
    hear: () => undefined,
    lose: () => undefined,
    toasts: [],
    refused: {},
    speaking: { ok: false, unavailable: true, message: 'No speech synthesizer is placed. Place one on a worker in the Speech tab of Settings.' },
    change(key, value) {
      if (value === undefined) state.values.delete(key);
      else state.values.set(key, JSON.parse(JSON.stringify(value)));
      tell({ key, kind: value === undefined ? 'deleted' : 'written' });
    },
  };
  const table = (translations as Record<string, Record<string, string>>).en ?? {};
  const context = {
    translate: (token: string, values: Record<string, string | number> = {}) => (table[token] ?? token).replace(/\{([a-z]\w*)\}/g, (whole: string, name: string) => (name in values ? String(values[name]) : whole)),
    currentSurface: { language: () => 'en-US' },
    lifecycle: { onFocus: () => ({ unsubscribe() {} }), onBlur: () => ({ unsubscribe() {} }), isFocused: () => true, onUnmount: () => ({ unsubscribe() {} }) },
    surfacePreferences: {
      get: (key: string, fallback: unknown = null) => (state.preferences.has(key) ? state.preferences.get(key) : fallback),
      set: (key: string, value: unknown) => void state.preferences.set(key, value),
      delete: (key: string) => void state.preferences.delete(key),
    },
    workers: {
      list: async () => ({ ok: true, value: Object.entries(state.connected).map(([id, connected]) => ({ id, title: () => (id === 'worker-1' ? 'Old Xeon' : 'Studio'), isConnected: () => connected })) }),
      onChanged: () => ({ unsubscribe() {} }),
    },
    store: {
      getJson: async (key: string) => state.refused.read !== undefined ? { ok: false, message: state.refused.read, retriable: true } : ({ ok: true, value: state.values.has(key) ? JSON.parse(JSON.stringify(state.values.get(key))) : null }),
      putJson: async ({ key, value }: { key: string; value: unknown }) => {
        if (state.refused.write !== undefined) return { ok: false, message: state.refused.write, retriable: true };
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
    toasts: {
      show: async (toast: ToastInput) => {
        state.toasts.push(toast);
        return { ok: true, value: undefined };
      },
    },
    logger: { warn: async () => ({ ok: true, value: undefined }) },
    methods: {
      subscribe: async (applicationId: string, methodId: string, input: unknown, handler: (message: unknown) => void) => {
        const one = { applicationId, methodId, input, left: false };
        state.followed.push(one);
        state.hear = handler;
        return { ok: true, value: { unsubscribe: () => { one.left = true; }, onLost: (lost: (failure: unknown) => void) => { state.lose = lost; } } };
      },
    },
    speechSynthesis: {
      speak: async (options: SpeakOptions, handler: (event: UtteranceEvent) => void) => {
        if (state.speaking !== null && !state.speaking.ok) return state.speaking;
        const spoken = { options, text: [] as string[], cancelled: false };
        state.spoken.push(spoken);
        state.tell = handler;
        return {
          ok: true,
          value: {
            id: state.id,
            applicationId: 'github.com/acme/any-voice',
            write: async (text: string) => {
              spoken.text.push(text);
              return { ok: true, value: undefined };
            },
            flush: async () => ({ ok: true, value: undefined }),
            end: async () => {
              handler({ kind: 'started' });
              if (!state.held) setTimeout(() => handler({ kind: 'ended', reason: 'finished' }), 50);
              return { ok: true, value: undefined };
            },
            cancel: () => { spoken.cancelled = true; },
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
    workerId: 'worker-1', workerName: 'Old Xeon', model: 'kokoro-v1.0', readiness: { ready: true, reason: '' }, voice: 'af_heart', updatedAt: BEGAN + 9000,
    events: [
      event(BEGAN, '', 'preparing', 'Getting Kokoro ready on this worker.'),
      event(BEGAN + 10, '', 'loading', 'Kokoro with the American lexicon, on 4 threads'),
      event(BEGAN + 4200, '', 'ready', 'Kokoro loaded with the American lexicon, on 4 threads', { ms: 4190 }),
      event(BEGAN + 5000, 'k3x9a', 'opened', 'Heart (af_heart), speed 1.26'),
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
      event(BEGAN + 7700, 'k3x9a', 'ended', '2 of 2 pieces spoken, 4.10 s of audio', { ms: 2700, audioMs: 4100 }),
    ],
  },
  'activity/worker-2': {
    workerId: 'worker-2', workerName: 'Studio', model: 'kokoro-v1.0', readiness: { ready: false, reason: 'Downloading Kokoro v1.0 to this worker: 120 of 366 MB.' }, voice: 'bf_emma', updatedAt: BEGAN + 2000,
    events: [
      event(BEGAN + 1000, 'p0q1r', 'opened', 'Emma (bf_emma), speed 1'),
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
  mountConfiguration: (settings?: unknown, preferences: Record<string, unknown> = {}, toasts = true) => {
    const { fake: state, context } = fake();
    if (settings !== undefined) state.values.set('settings/speech', settings);
    for (const [key, value] of Object.entries(ACTIVITY)) state.values.set(key, value);
    for (const [key, value] of Object.entries(preferences)) state.preferences.set(key, value);
    Object.assign(window, { fake: state, ACTIVITY });
    return registration.configuration.mount((toasts ? context : { ...(context as object), toasts: undefined }) as ConfigurationContext);
  },
});
