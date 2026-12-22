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
chooses it, and the worker it runs on, in the Speech tab of Settings.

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

From the moment it runs on a worker, it gets the chosen model ready
there, and its readiness in the Speech tab of Settings says how far it has got:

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
3. **Loads the model** and the American lexicon into memory, the British one
   once a British voice is to speak, then removes every other model's files
   from the engine's directory, among them those an earlier version kept
   there itself.

A step that fails says why, and is tried again after 1, 4, 16, then every
60 minutes.

Choosing another model starts over from step 2 for it: until it is ready,
readiness says what it is doing, how much it has downloaded among it, and a
new utterance answers Unavailable with that, while one already open goes on
with the model it opened with. Speech does not go on with the old model
meanwhile, since a probe that answers ready hides its reason from Settings.
The old model's files stay until the new one is ready.

## How it speaks

Text is spoken a whole sentence at a time (`src/sentences.ts`), each rendered
in one go so that it is said as one. A sentence ends at a full stop, a question
or an exclamation mark, or at the end of its line. It is never cut at a comma, a
dash, a semicolon or a colon: those stay in it, as the pauses Kokoro makes of
them. "Dr.", "e.g.", an initial, a decimal point and the number of an item in a
list end none.

- A sentence with more text after it is spoken at once. One that has ended with
  nothing after it yet, as the last before an agent pauses, is spoken once no
  more text has come for 400 ms: longer than an agent leaves between two words,
  since "3." may yet be "3.5", and too short to be heard as a wait.
- `flush()` speaks all that is held at once, whole or not, and answers without
  waiting for its audio. `end()` does too, and answers once it is all published.
- `cancel()` drops every sentence still waiting. The one being rendered is
  rendered to its end and then dropped, and the next utterance waits for it:
  sherpa-onnx has no way to stop within a sentence.
- One engine speaks for every surface that uses the worker, a sentence at a
  time, and faster than it is heard. So while a long reply plays on one surface,
  a reply on another is begun as soon as the long one has a couple of sentences
  to spare, rather than once it is over (`src/turns.ts`). Where the worker is too
  slow for all of them, the one that began first is spoken without a break and
  the others wait, since a reply that keeps breaking off is worse to hear than
  one that starts late.
- Text that runs on with no sentence's end is spoken once it has more than 400
  sounds, about 70 words, and a sentence longer than that is said in even parts.
  Either is cut between two words. That is the most sherpa-onnx gives the model
  at once, before it cuts by itself within a word; the model has a style for
  each length up to 510.

A sentence's own pauses are kept as Kokoro makes them. Of the silence it leaves
before and after one, a tenth and a quarter of a second are.

### How words are said

Kokoro is given sounds, not letters. sherpa-onnx can look words up in the
model's lexicon itself, but then says a sentence in pieces cut at each comma,
skips a word the lexicon lacks without a sound, and has no other way to say one,
since it dropped espeak-ng in 2.0. The lexicon lacks much: most plurals and
tenses of the words it has ("deployed", "created", "repos"), names ("Ian",
"GitHub") and jargon ("kubectl", "JSON"). So this Application works out the
sounds itself, and gives sherpa-onnx those.

First the text is put in words (`src/speakable.ts`): amounts, money,
percentages, ordinals, years, decades, dates, times, versions, ranges and units,
so "$42.50 in 2026" is "forty two dollars and fifty cents in twenty twenty six"
and "300 ms" is "three hundred milliseconds"; abbreviations as what they are
short for; a file's name with its dot, so "speakable.ts" is "speakable dot T S";
a link as "a link"; and Markdown's marks dropped. Then each word is said
(`src/pronounce.ts`) by the first of these that knows it:

1. **Its own way**, for the names and jargon an agent writes most, listed with
   their sounds in `src/said.ts`: "kubectl" is "cube control", "src" is
   "source". To have a word said another way, add it there.
2. **Letter by letter**, for an initialism listed there too, as "API" and "UI"
   are, and its plural.
3. **As the lexicon has it.**
4. **As the plural, tense or possessive** of a word one of those has.
5. **Letter by letter**, for up to five capitals that are none of those.
6. **As the words it is made of**: "OpenCode", "worktree". One that begins or
   ends as compounds do not, as "interprocess" and "Bradford", is not cut so.
7. **Letter by letter**, for what has no vowel, as "tsx".
8. **As the lexicon says words spelled like it** (`src/letters.ts`). Each run of
   letters it shares with words in the lexicon says what those letters sound
   like there, in the accent of that lexicon. Asked for 1000 of the American
   lexicon's own words, each kept from it with those that begin alike, it says
   67% with every sound right, its stress aside, and 90% with at most one wrong.

"The", "a" and "to" are said as they are before the word they come before.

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

The configuration view, opened from Speech's row in Applications, keeps the
settings in the store at `settings/speech` as JSON. Every worker's Kokoro reads them when it
mounts and follows each change, and each utterance speaks with the settings
of the moment it opened (`src/settings.ts`).

| Setting | Default | |
| --- | --- | --- |
| `model` | `kokoro-v1.0` | The model every worker speaks with, an id in `MODELS`. Another one is got ready as above. |
| `voice` | `af_heart` | The voice when the caller names none, one of the model's; `''` chooses by language. They are listed American, then British, each female or male. A British voice set here loads the British lexicon at once, so its first utterance does not wait for it. |
| `speed` | `1` | Kokoro's own pace is 1; from 0.5 to 2, a value outside held to the nearest. |
| `threads` | `0` | The threads Kokoro renders with; 0 is one fewer than the worker's cores, at most 8. A change loads Kokoro again with them. |

A value missing, of the wrong type or out of range is its default or its
nearest allowed value, and one that is no setting is passed over.

Under the models, the view shows how far each worker has got with the one it
has, as its engine writes it in its activity: "Downloading Kokoro v1.0 to this
worker: 120 of 326 MB", then that it is ready.

What came of saving the settings is said in a toast. Settings that could not be
read are said in the view, until they are.

The sample stands beside the settings and stays in sight as they scroll, or
under them where the view is narrower than 720 pixels. **Play a sample** speaks
exactly what the field above it holds, through the
surface's speech synthesis, which reaches the synthesizer chosen in Settings; while it plays,
the button stops it. It speaks in the voice chosen in the form, saved or not.
The model, the speed and the rest take effect once saved, so a voice of a model
not saved yet waits for that. The field starts with a name, a number, a
question and an abbreviation; what a person writes there is kept on that
surface alone, never among the settings.

## How loud an utterance is

A view that moves with the voice, such as a presence on a wall, can follow how
loud an utterance is while it is heard. `speak()` answers with the utterance's
`id` and the `applicationId` of whoever speaks it, and Speech has a method for
them:

```ts
const said = await context.speechSynthesis.speak({}, (event) => {
  if (event.kind === 'started') heardFrom(0, true);
  if (event.kind === 'paused') heardFrom(event.playedMs, false);
  if (event.kind === 'resumed') heardFrom(event.playedMs, true);
});
const follow = async () => {
  if (!said.ok) return;
  const levels = await context.methods.subscribe(said.value.applicationId, 'follow-levels', { id: said.value.id }, ({ frameMs, fromMs, loudness, bands, last }) => {
    // from fromMs of its audio on, a frame for every frameMs (40) of it
  });
  if (levels.ok) levels.value.onLost?.((failure) => { if (failure.retriable) void follow(); });
};
await follow();
```

- Each value is a number from 0, silent, to 1, as loud as Kokoro's voices get,
  and even steps of it are even steps to the ear. `bands` has 8 for each
  frame, lowest first, with edges at 80, 200, 400, 700, 1100, 1700, 2600, 4200
  and 8000 Hz: the first holds the voice's pitch, the last its s and t.
- The levels come as each sentence is rendered, which is ahead of what is
  heard. The frame to draw is the one at what has been played, which the
  utterance's `started`, `paused` and `resumed` events say.
- The first message is everything so far, so one who comes late misses
  nothing, and that holds for a while after the utterance is over. The
  subscription ends after the message whose `last` is true, and its `onLost`
  is then told a Failure that is not retriable. One that is retriable says the
  connection dropped: following again starts from `fromMs` 0 once more, so
  each message's frames go where its `fromMs` says.
- Another synthesizer need not offer this: its answer is then Unavailable, and
  a view does without.
- A Frontier from before utterances had an id gives none, and there is then
  nothing to follow.

Working the levels out takes 7 ms of one core for each second of speech on an
Intel Xeon X5670, and they are kept in the memory of Speech's host for the last
64 utterances, never in the store. The audio itself is never handed on. The
sample on the configuration view draws its bars this way (`src/view/voice.ts`).

## Speech activity

The engine records what it does, with timings (`src/activity.ts`): getting
ready (preparing, downloading, loading, ready, failed), switching to another
model and the files removed after it (switching, freed), each change of the
settings, and for each utterance, under its own five-character id, its
opening (voice, model, speed), the text written (many small writes within 100 ms
of each other are one event), each piece queued, with the sounds it is said as,
its render (how long, the seconds of audio, the real-time factor), the audio
published, how long after the utterance's first text its first audio came, any
underrun (a piece that was waiting but was not rendered before the audio before
it would have run out, playing from the first audio on), flush, end, cancel (how
many pieces were not spoken, and the text held), ended, once (how many pieces
were spoken, of how many), and errors. The last 300 events of each worker are kept in memory and written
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
node scripts/try.ts <directory> [--model <id>] ... [--voice <id>] [--speed <n>] [--threads <n>] [--activity] [sentence ...]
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
