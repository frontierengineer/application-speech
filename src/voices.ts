// Kokoro v1.0's English speakers, by the speaker id sherpa-onnx gives each:
// ids 0 to 19 speak American English and 20 to 27 British, the two accents
// whose lexicons this application downloads.
const SPEAKERS = [
  'af_alloy', 'af_aoede', 'af_bella', 'af_heart', 'af_jessica', 'af_kore', 'af_nicole', 'af_nova', 'af_river', 'af_sarah',
  'af_sky', 'am_adam', 'am_echo', 'am_eric', 'am_fenrir', 'am_liam', 'am_michael', 'am_onyx', 'am_puck', 'am_santa',
  'bf_alice', 'bf_emma', 'bf_isabella', 'bf_lily', 'bm_daniel', 'bm_fable', 'bm_george', 'bm_lewis',
] as const;

export type Accent = 'us' | 'gb';

export interface KokoroVoice {
  id: string;
  sid: number;
  title: string;
  accent: Accent;
  languages: string[];
}

const voiceOf = (id: string, sid: number): KokoroVoice => {
  const accent: Accent = id.startsWith('b') ? 'gb' : 'us';
  const name = id.slice(3);
  return { id, sid, title: `${name.charAt(0).toUpperCase()}${name.slice(1)}`, accent, languages: [accent === 'gb' ? 'en-GB' : 'en-US'] };
};

// Heart first, Kokoro's clearest, then each accent's voices as numbered.
export const VOICES: readonly KokoroVoice[] = SPEAKERS.map(voiceOf).sort((a, b) => (a.id === 'af_heart' ? -1 : b.id === 'af_heart' ? 1 : a.sid - b.sid));

export const english = (language: string): boolean => /^en(-|$)/i.test(language);

// The voice an utterance asks for, else the settings' voice, else the one its
// language suggests: Emma for British English, else Heart.
export function voiceFor(voice: string | null, language: string, preferred = ''): KokoroVoice | null {
  if (voice !== null) return VOICES.find((offered) => offered.id === voice) ?? null;
  const chosen = VOICES.find((offered) => offered.id === preferred);
  if (chosen !== undefined) return chosen;
  const fallback = /^en-gb$/i.test(language) ? 'bf_emma' : 'af_heart';
  return VOICES.find((offered) => offered.id === fallback) ?? null;
}

export const genderOf = (voice: KokoroVoice): 'female' | 'male' => (voice.id.charAt(1) === 'm' ? 'male' : 'female');
