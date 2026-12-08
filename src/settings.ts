import { VOICES } from './voices.ts';

// What a person sets on the configuration view, kept in the store at
// SETTINGS_KEY as JSON. The engine reads it when it mounts and again each
// time it changes, and each utterance speaks with the settings of the moment
// it opened.
//   voice             the voice an utterance speaks with when its caller names
//                     none; '' chooses by language: Emma for British English,
//                     else Heart
//   speed             1 is Kokoro's own pace, from 0.5 to 2
//   firstPhraseEarly  the first piece of an utterance is cut at its first
//                     comma, or after a few words of a long sentence, so its
//                     audio starts sooner
//   threads           the threads Kokoro renders with; 0 chooses them from the
//                     worker's cores
export interface Settings {
  voice: string;
  speed: number;
  firstPhraseEarly: boolean;
  threads: number;
}

export const SETTINGS_KEY = 'settings/speech';
export const DEFAULT_SETTINGS: Settings = { voice: 'af_heart', speed: 1, firstPhraseEarly: true, threads: 0 };
export const SPEEDS = { lowest: 0.5, highest: 2 } as const;
export const MOST_THREADS = 16;

const clamp = (value: number, lowest: number, highest: number): number => Math.min(highest, Math.max(lowest, value));

// Settings from whatever the store holds: a value missing, of the wrong type
// or out of range is its default or its nearest allowed value, and a voice
// Kokoro does not offer is the default voice.
export function settingsOf(value: unknown): Settings {
  const given = value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
  const voice = typeof given.voice === 'string' && (given.voice === '' || VOICES.some((offered) => offered.id === given.voice)) ? given.voice : DEFAULT_SETTINGS.voice;
  const speed = typeof given.speed === 'number' && Number.isFinite(given.speed) ? Math.round(clamp(given.speed, SPEEDS.lowest, SPEEDS.highest) * 100) / 100 : DEFAULT_SETTINGS.speed;
  const firstPhraseEarly = typeof given.firstPhraseEarly === 'boolean' ? given.firstPhraseEarly : DEFAULT_SETTINGS.firstPhraseEarly;
  const threads = typeof given.threads === 'number' && Number.isFinite(given.threads) ? Math.round(clamp(given.threads, 0, MOST_THREADS)) : DEFAULT_SETTINGS.threads;
  return { voice, speed, firstPhraseEarly, threads };
}

// The threads Kokoro renders with on a worker with this many cores: the
// setting's, else one fewer than the cores, at most 4.
export const threadsFor = (settings: Settings, cores: number): number => (settings.threads > 0 ? settings.threads : Math.max(1, Math.min(4, cores - 1)));
