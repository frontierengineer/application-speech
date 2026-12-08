# Speech

A Frontier Application that speaks text aloud on your own workers, with
nothing sent anywhere else. It is one of Frontier's Initial Applications,
written against Frontier's Application Interface
(`interfaces/application.d.ts`) like any other Application.

Its id is `github.com/frontierengineer/application-speech`, the repository it
is published from.

It offers one Speech Synthesizer, **Kokoro**: Kokoro v1.0 speaks English in
28 voices, 20 American and 8 British, with Heart first. A person places it on
a worker, and sets it as the main one, in Workers, Speech.

## What it does

From the moment it is placed on a worker, it gets itself ready there, and its
readiness in Workers, Speech says how far it has got:

1. **Installs sherpa-onnx**, the runtime that runs the model, at the version
   this Application pins (`SHERPA_ONNX_VERSION` in `src/runtime.ts`). Its
   Node package `sherpa-onnx-node` carries a prebuilt addon for each
   platform, so it is installed on the worker itself, with the npm beside the
   Node that runs the worker, into the Application's own directory. Linux,
   macOS and Windows on x64 and arm64 are supported.
2. **Downloads its model** into its own directory on that worker, each file
   pinned by its URL, size and SHA-256 (`KOKORO_FILES` in
   `src/synthesizer.ts`): about 155 MB. A file is kept under its name only
   once it checks out, and a dropped download continues where it stopped.
   The directory is removed when the engine moves off the worker.
3. **Loads the model** into memory.

A step that fails says why, and is tried again after 1, 4, 16, then every
60 minutes.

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
spoken by Emma, and any other English by Heart. A voice the caller asks for
always wins.

## Settings

The configuration view, on Speech's detail view, keeps the settings in the
store at `settings/speech` as JSON. Every worker's Kokoro reads them when it
mounts and follows each change, and each utterance speaks with the settings
of the moment it opened (`src/settings.ts`).

| Setting | Default | |
| --- | --- | --- |
| `voice` | `af_heart` | The voice when the caller names none; `''` chooses by language. The 28 voices are listed American, then British, each female or male. A British voice set here loads the British lexicon at once, so its first utterance does not wait for it. |
| `speed` | `1` | Kokoro's own pace is 1; from 0.5 to 2, a value outside held to the nearest. |
| `firstPhraseEarly` | `true` | The first phrase early, above. |
| `threads` | `0` | The threads Kokoro renders with; 0 is one fewer than the worker's cores, at most 4. A change loads Kokoro again with them. |

A value missing, of the wrong type or out of range is its default or its
nearest allowed value, and a voice Kokoro does not offer is Heart. **Play a
sample** speaks a short sentence in the chosen voice through the surface's
speech synthesis, which reaches the main synthesizer; it plays at the saved
speed, and when no synthesizer is placed it says so.

## Speech activity

The engine records what it does, with timings (`src/activity.ts`): getting
ready (preparing, downloading, loading, ready, failed), each change of the
settings, and for each utterance, under its own five-character id, its
opening (voice, speed), the text written (many small writes within 100 ms
of each other are one event), each piece queued, its render (how long, the
seconds of audio, the real-time factor), the audio published, how long after
the utterance's first text its first audio came, any underrun (a piece that
was waiting but was not rendered before the audio before it would have run
out, playing from the first audio on), flush, end, cancel, ended, and
errors. The last 300 events of each worker are kept in memory and written
to the store at `activity/<workerId>` as `{ workerId, workerName, voice,
updatedAt, events }`, each event `{ at, stream, kind, detail, ms?, audioMs?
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
node scripts/try.ts <directory> [--voice <id>] [--speed <n>] [--early | --no-early] [--threads <n>] [--activity] [sentence ...]
```

This tries Kokoro for real on this machine, exactly as a worker runs it. It
installs sherpa-onnx and downloads the model into the directory (about
200 MB, kept for the next run), then speaks each sentence into a WAV file
there, with the settings the options give, and prints how soon each
sentence's first audio came. `--activity` prints what the engine recorded
for the activity panel. The Transcription Application's own try script
hears the files.

## Licenses

This Application is MIT licensed. What it installs and downloads is not part
of it:

- sherpa-onnx: Apache 2.0
- Kokoro v1.0: Apache 2.0
