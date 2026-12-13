export type Accent = 'us' | 'gb';

export interface KokoroVoice {
  id: string;
  // The speaker id sherpa-onnx gives it in its model.
  sid: number;
  title: string;
  accent: Accent;
  languages: string[];
}

// The voices a model speaks English with, in the order a person should see
// them, and the one of each accent that speaks where none is named.
export interface Voices {
  all: readonly KokoroVoice[];
  us: string;
  gb: string;
}

const voiceOf = (id: string, sid: number): KokoroVoice => {
  const accent: Accent = id.startsWith('b') ? 'gb' : 'us';
  const name = id.slice(3);
  return { id, sid, title: `${name.charAt(0).toUpperCase()}${name.slice(1)}`, accent, languages: [accent === 'gb' ? 'en-GB' : 'en-US'] };
};

// Kokoro v1.0's English speakers, by speaker id: 0 to 19 speak American
// English and 20 to 27 British, the two accents whose lexicons its models
// download. Heart, Kokoro's clearest, comes first.
export const V1_0: Voices = {
  all: [
    'af_alloy', 'af_aoede', 'af_bella', 'af_heart', 'af_jessica', 'af_kore', 'af_nicole', 'af_nova', 'af_river', 'af_sarah',
    'af_sky', 'am_adam', 'am_echo', 'am_eric', 'am_fenrir', 'am_liam', 'am_michael', 'am_onyx', 'am_puck', 'am_santa',
    'bf_alice', 'bf_emma', 'bf_isabella', 'bf_lily', 'bm_daniel', 'bm_fable', 'bm_george', 'bm_lewis',
  ].map(voiceOf).sort((a, b) => (a.id === 'af_heart' ? -1 : b.id === 'af_heart' ? 1 : a.sid - b.sid)),
  us: 'af_heart',
  gb: 'bf_emma',
};

// Kokoro v1.1-zh's English speakers: its first three, the rest of its 103
// speaking Chinese.
export const V1_1: Voices = { all: ['af_maple', 'af_sol', 'bf_vale'].map(voiceOf), us: 'af_maple', gb: 'bf_vale' };

export const english = (language: string): boolean => /^en(-|$)/i.test(language);

// The voice by that id, of any model.
export const voiceNamed = (id: string): KokoroVoice | null => [...V1_0.all, ...V1_1.all].find((voice) => voice.id === id) ?? null;

// The setting's voice as these voices have it: itself, or the one of its
// accent where they lack it. '' stays, as it chooses by language.
export function voiceAmong(voices: Voices, id: string): string {
  if (id === '' || voices.all.some((voice) => voice.id === id)) return id;
  return voiceNamed(id)?.accent === 'gb' ? voices.gb : voices.us;
}

// The voice an utterance asks for, null where these voices lack it; else the
// settings' voice, else the one its language suggests.
export function voiceFor(voices: Voices, voice: string | null, language: string, preferred = ''): KokoroVoice | null {
  const among = (id: string): KokoroVoice | null => voices.all.find((offered) => offered.id === id) ?? null;
  if (voice !== null) return among(voice);
  return among(preferred) ?? among(/^en-gb$/i.test(language) ? voices.gb : voices.us);
}

export const genderOf = (voice: KokoroVoice): 'female' | 'male' => (voice.id.charAt(1) === 'm' ? 'male' : 'female');
