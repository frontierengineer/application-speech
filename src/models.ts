import type { Remote } from './files.ts';
import { V1_0, V1_1, type Voices } from './voices.ts';

// A Kokoro model a person can choose, its files pinned: each is downloaded
// into a directory of the model's own, named by its id. Beside its weights a
// model has voices.bin, tokens.txt, and the American and British English
// lexicons it reads words through, lexicon-us-en.txt and lexicon-gb-en.txt.
export interface Model {
  id: string;
  title: string;
  // What sets it apart, in a line or two.
  about: string;
  license: string;
  // The name of the file sherpa-onnx loads as the model.
  weights: string;
  files: readonly Remote[];
  voices: Voices;
}

const HUGGING_FACE = 'https://huggingface.co/csukuangfj';
const FULL = `${HUGGING_FACE}/kokoro-multi-lang-v1_0/resolve/f7b96bb6bef5c5da4d3aa4f4e0498fbbf62dc78b`;
const INT8 = `${HUGGING_FACE}/kokoro-int8-multi-lang-v1_0/resolve/57adb37fc0e8d4bd430cfc1b8f8c2294945b9af2`;
const CHINESE = `${HUGGING_FACE}/kokoro-multi-lang-v1_1/resolve/423bfb9ccd6a66115a76602a9630ffea265ae176`;

// The lexicons are the same in every export.
const lexicons = (at: string): Remote[] => [
  { name: 'lexicon-us-en.txt', url: `${at}/lexicon-us-en.txt`, bytes: 5956885, sha256: '7daaab53a181be9885b853a8582bf1838186317e5dadacbcef9c426d6fa0da14' },
  { name: 'lexicon-gb-en.txt', url: `${at}/lexicon-gb-en.txt`, bytes: 6366635, sha256: 'c4cbb37316f62210dff52718a7afcaae24f50c032cc75ab47ae67b831d1049e7' },
];

// Kokoro v1.0's voices and tokens are the same in either precision.
const beside = (at: string): Remote[] => [
  { name: 'voices.bin', url: `${at}/voices.bin`, bytes: 28200960, sha256: '1c5a5b983d3d50d8586d437a51f3faa2da7919ce76a013c081e65671a3447c29' },
  { name: 'tokens.txt', url: `${at}/tokens.txt`, bytes: 687, sha256: '6ebb6bb288f20f3ae8d004d3c2ca27697da27c037d75e81a60e2a6a663f95425' },
  ...lexicons(at),
];

export const MODELS: readonly Model[] = [
  {
    id: 'kokoro-v1.0',
    title: 'Kokoro v1.0',
    about: 'Full precision (fp32), as Kokoro was trained: 28 voices, 20 American and 8 British.',
    license: 'Apache 2.0',
    weights: 'model.onnx',
    files: [{ name: 'model.onnx', url: `${FULL}/model.onnx`, bytes: 325560556, sha256: 'b40f62b166ac8164b0627ef48a0b358eda0985e272fb03ef5252e7206305da11' }, ...beside(FULL)],
    voices: V1_0,
  },
  {
    id: 'kokoro-v1.0-int8',
    title: 'Kokoro v1.0 int8',
    about: 'The same voices with the model quantized to 8 bits: less than half the download and less memory, at some cost to how it sounds. It is not always quicker: a processor without AVX speaks slower with it.',
    license: 'Apache 2.0',
    weights: 'model.int8.onnx',
    files: [{ name: 'model.int8.onnx', url: `${INT8}/model.int8.onnx`, bytes: 114202993, sha256: '75635ea3b85a32d00094dcdd61a258aba87c160f7c264c304a7b3ae9d734195e' }, ...beside(INT8)],
    voices: V1_0,
  },
  {
    id: 'kokoro-v1.1-zh',
    title: 'Kokoro v1.1-zh',
    about: 'Full precision (fp32), a later training made for Chinese, with three English voices v1.0 lacks: Maple and Sol, American, and Vale, British. It speaks English alone here.',
    license: 'Apache 2.0',
    weights: 'model.onnx',
    files: [
      { name: 'model.onnx', url: `${CHINESE}/model.onnx`, bytes: 325561476, sha256: '99db0bc8fd0c5033d249fe922db16768b71b4a6b26cfd93d206fbf66c76efb5f' },
      { name: 'voices.bin', url: `${CHINESE}/voices.bin`, bytes: 53790720, sha256: 'e64a5a581d8c2a350d848f51c3121657cd83aa07ed6109172177345874a7244c' },
      { name: 'tokens.txt', url: `${CHINESE}/tokens.txt`, bytes: 1111, sha256: '931ab2df2400cd65d580a22402024c2347ced8ae9ea300e545144b1aacc48e14' },
      ...lexicons(CHINESE),
    ],
    voices: V1_1,
  },
];

export const DEFAULT_MODEL = 'kokoro-v1.0';
// The one model an earlier version had, whose files it kept in the engine's
// directory itself.
export const EARLIER_MODEL = 'kokoro-v1.0-int8';

export const bytesOf = (files: readonly Remote[]): number => files.reduce((sum, file) => sum + file.bytes, 0);

// The model named by id, else the default, else the first.
export function modelOf(id: string, models: readonly Model[] = MODELS): Model {
  return models.find((model) => model.id === id) ?? models.find((model) => model.id === DEFAULT_MODEL) ?? (models[0] as Model);
}
