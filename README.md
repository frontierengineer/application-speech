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

It speaks English alone. With no voice asked for, British English is spoken
by Emma, and any other English by Heart.

## Checking it

```
node scripts/check.mjs                      Frontier checkout at ../../frontier
FRONTIER_REPO=/path/to/frontier node scripts/check.mjs
```

This type-checks the Application against the Application Interface, runs its
tests against a stand-in for sherpa-onnx and the network, and bundles it the
way the Host does.

```
node scripts/try.ts <directory> [sentence ...]
```

This tries Kokoro for real on this machine, exactly as a worker runs it. It
installs sherpa-onnx and downloads the model into the directory (about
200 MB, kept for the next run), then speaks each sentence into a WAV file
there. The Transcription Application's own try script hears them.

## Licenses

This Application is MIT licensed. What it installs and downloads is not part
of it:

- sherpa-onnx: Apache 2.0
- Kokoro v1.0: Apache 2.0
