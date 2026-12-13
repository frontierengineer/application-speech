# Speech

A Frontier Application that speaks text aloud on your own workers, with
nothing sent anywhere else. It is one of Frontier's Initial Applications,
written against Frontier's Application Interface
(`interfaces/application.d.ts`) like any other Application.

Its id is `github.com/frontierengineer/application-speech`, the repository it
is published from.

It offers one Speech Synthesizer, **Kokoro**, which speaks English with the
model chosen on its configuration view, Kokoro v1.0 in full precision unless
another is: 28 voices, 20 American and 8 British, with Heart first. A person
places it on a worker, and sets it as the main one, in Workers, Speech.

## Models

Each is an export sherpa-onnx publishes, and each of its files is pinned by
its URL at a fixed revision, its size and its SHA-256 (`MODELS` in
`src/models.ts`).

| Model | Id | Download | English voices | |
| --- | --- | --- | --- | --- |
| Kokoro v1.0 (the default) | `kokoro-v1.0` | 366 MB | 28: 20 American, 8 British | Full precision (fp32). |
| Kokoro v1.0 int8 | `kokoro-v1.0-int8` | 155 MB | the same 28 | Quantized to 8 bits: less to download and less memory, at some cost to how it sounds. It is not always quicker; on an Intel Xeon X5670, which has no AVX, it took more than twice as long as full precision. |
| Kokoro v1.1-zh | `kokoro-v1.1-zh` | 392 MB | 3: Maple and Sol, American, and Vale, British | Full precision. A later training made for Chinese, with three English voices v1.0 lacks; its Chinese voices are not offered. |

Left out, as each was tried with the sherpa-onnx this Application pins:

- **fp16**: sherpa-onnx publishes none, and those others publish lack the
  metadata it reads (`sample_rate` first), at which it ends the whole process.
- **v0.19**: it was trained on espeak-ng's phonemes, and sherpa-onnx dropped
  espeak-ng in 2.0. Alone it has no lexicon and makes no audio; read through
  v1.0's lexicon, whose phonemes differ, a transcriber hears other words. Its
  ten named voices are all in v1.0.
- **v1.1-zh int8**: it loads, and has no voice the full precision one lacks.

## What it does

From the moment it is placed on a worker, it gets the chosen model ready
there, and its readiness in Workers, Speech says how far it has got:

1. **Installs sherpa-onnx**, the runtime that runs the model, at the version
   this Application pins (`SHERPA_ONNX_VERSION` in `src/runtime.ts`). Its
   Node package `sherpa-onnx-node` carries a prebuilt addon for each
   platform, so it is installed on the worker itself, with the npm beside the
   Node that runs the worker, into the Application's own directory. Linux,
   macOS and Windows on x64 and arm64 are supported.
2. **Downloads the model** into a directory of its own, named by the model's
   id, in the engine's directory on that worker. A file is kept under its
   name only once its size and SHA-256 check out, and a dropped download
   continues where it stopped. A file another model there already has under
   the same pin, such as a lexicon, is shared rather than downloaded again.
   The engine's directory is removed when the engine moves off the worker.
3. **Loads the model** into memory, then removes every other model's files
   from the engine's directory, among them those an earlier version kept
   there itself.

A step that fails says why, and is tried again after 1, 4, 16, then every
60 minutes.

Choosing another model starts over from step 2 for it: until it is ready,
readiness says what it is doing, how much it has downloaded among it, and a
new utterance answers Unavailable with that, while one already open goes on
with the model it opened with. Speech does not go on with the old model
meanwhile, since a probe that answers ready hides its reason from Workers,
Speech. The old model's files stay until the new one is ready.

## How it speaks

Text is spoken a sentence at a time, as soon as each sentence is whole, so
an agent's streamed reply starts speaking after its first sentence. A long
run of text without a full stop is cut at a comma. `flush()` and `end()`
speak whatever is left.

**The first phrase early.** What matters most is how soon the first audio
comes, so the first piece of each utterance is cut short
(`firstPhraseOf` in `src/sentences.ts`): at its first comma, colon or
semicolon after at least two words, or, once the first sentence has at least
nine words with no such mark among its first six, after six words. A short
first sentence is spoken whole. Every later piece is a whole sentence, so
the rest keeps its natural phrasing. While the first sentence is still
arriving and could become either, it waits for more text, which for a
streamed reply is a few tokens. It is on by default, and the configuration
view turns it off.

Kokoro, as sherpa-onnx runs it, says only the words in its lexicon and skips
the rest without a sound. So the text is first turned into words the lexicon
knows (`src/speakable.ts`):

- numbers, as amounts, money, percentages, ordinals, years, decades, times,
  versions and ranges: "$42.50 in 2026" is "forty two dollars and fifty
  cents in twenty twenty six";
- a possessive it does not know as the plural, which sounds the same
  ("Baker's" is "bakers"), else without its 's;
- a word it does not know as the known words it is made of
  ("Frontierengineer" is "frontier engineer", "GitHub" is "Git Hub"), a
  plural it lacks as its singular, else spelled out letter by letter, as an
  acronym is;
- a link as "a link", and Markdown's marks dropped.

Its audio carries no word timings. So when a person speaks over an utterance,
the application is told how much of it played, but not which words were
heard.

It speaks English alone. With no voice asked for, the settings' voice speaks,
Heart unless it is changed; set to choose by language, British English is
spoken by Emma, and any other English by Heart, or with v1.1-zh by Vale and
Maple. A voice the caller asks for always wins, and one the model lacks is
refused. The voices it offers are the chosen model's, and a saved voice the
model lacks gives way to the model's own of the same accent.

## Settings

The configuration view, on Speech's detail view, keeps the settings in the
store at `settings/speech` as JSON. Every worker's Kokoro reads them when it
mounts and follows each change, and each utterance speaks with the settings
of the moment it opened (`src/settings.ts`).

| Setting | Default | |
| --- | --- | --- |
| `model` | `kokoro-v1.0` | The model every worker speaks with, an id in `MODELS`. Another one is got ready as above. |
| `voice` | `af_heart` | The voice when the caller names none, one of the model's; `''` chooses by language. They are listed American, then British, each female or male. A British voice set here loads the British lexicon at once, so its first utterance does not wait for it. |
| `speed` | `1` | Kokoro's own pace is 1; from 0.5 to 2, a value outside held to the nearest. |
| `firstPhraseEarly` | `true` | The first phrase early, above. |
| `threads` | `0` | The threads Kokoro renders with; 0 is one fewer than the worker's cores, at most 4. A change loads Kokoro again with them. |

A value missing, of the wrong type or out of range is its default or its
nearest allowed value.

Under the models, the view shows how far each worker has got with the one it
has, as its engine writes it in its activity: "Downloading Kokoro v1.0 to this
worker: 120 of 326 MB", then that it is ready.

**Play a sample** speaks exactly what the field above it holds, through the
surface's speech synthesis, which reaches the main synthesizer; while it plays,
the button stops it. It speaks in the voice chosen in the form, saved or not.
The model, the speed and the rest take effect once saved, so a voice of a model
not saved yet waits for that. The field starts with a name, a number, a
question and an abbreviation; what a person writes there is kept on that
surface alone, never among the settings.

## Speech activity

The engine records what it does, with timings (`src/activity.ts`): getting
ready (preparing, downloading, loading, ready, failed), switching to another
model and the files removed after it (switching, freed), each change of the
settings, and for each utterance, under its own five-character id, its
opening (voice, model, speed), the text written (many small writes within 100 ms
of each other are one event), each piece queued, its render (how long, the
seconds of audio, the real-time factor), the audio published, how long after
the utterance's first text its first audio came, any underrun (a piece that
was waiting but was not rendered before the audio before it would have run
out, playing from the first audio on), flush, end, cancel, ended, and
errors. The last 300 events of each worker are kept in memory and written
to the store at `activity/<workerId>` as `{ workerId, workerName, model,
readiness, voice, updatedAt, events }`, where `model` is the id of the model it
has and `readiness` is `{ ready, reason }`, what its probe says, or null once it
is off that worker; each event `{ at, stream, kind, detail, ms?, audioMs?
}`, at most every 250 ms and only when something changed.

The **Speech activity** panel shows each worker's events, the most recently
active worker at the bottom and its newest event last, following what is new
unless the person scrolled up. Each step of an utterance is timed from its
opening, and an engine's own by the clock. Slow steps stand out: a first
audio after more than 800 ms, a render slower than half real time, and an
underrun; failures stand out as failures. Each worker's line sums up its
latest utterance: its voice, its first audio, its median render and its
real-time factor. **Clear** deletes that worker's key, and its engine
forgets what it held.

## Checking it

```
node scripts/check.mjs                      Frontier checkout at ../../frontier
FRONTIER_REPO=/path/to/frontier node scripts/check.mjs
```

This type-checks the Application against the Application Interface, runs its
tests against a stand-in for sherpa-onnx, the network and the store, draws
its two views in Chromium with Frontier's Design System through the
checkout's Playwright, and bundles it the way the Host does. With
`VIEW_SHOTS=<directory>`, the view tests keep screenshots there.

```
node scripts/try.ts <directory> [--model <id>] ... [--voice <id>] [--speed <n>] [--early | --no-early] [--threads <n>] [--activity] [sentence ...]
```

This tries Kokoro for real on this machine, exactly as a worker runs it. It
installs sherpa-onnx and downloads the model into the directory, kept for the
next run, then speaks each sentence into a WAV file there, named by the model,
with the settings the options give, and prints how soon each sentence's first
audio came, and each model's size, load time and real-time factor. `--model`
given more than once switches from each to the next, as changing the setting
does. `--activity` prints what the engine recorded
for the activity panel. The Transcription Application's own try script
hears the files.

## Licenses

This Application is MIT licensed. What it installs and downloads is not part
of it:

- sherpa-onnx: Apache 2.0
- Kokoro v1.0 and v1.1-zh: Apache 2.0
