import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Contributions } from '../../application';
import { bytesOf, DEFAULT_MODEL, modelOf } from '../src/models.ts';
import { megabytes } from '../src/text.ts';
import { registration as host } from '../host.ts';
import { registration as surface } from '../surface.ts';
import { registration as worker } from '../worker.ts';

const root = new URL('..', import.meta.url).pathname;
const contributions = JSON.parse(readFileSync(join(root, 'contributions.json'), 'utf8')) as Contributions;
const translations = JSON.parse(readFileSync(join(root, 'translations.json'), 'utf8')) as Record<string, Record<string, string>>;

test('the panel and the configuration view declared are registered, and so are the synthesizer and the methods, and nothing else', () => {
  assert.deepEqual(Object.keys(surface.panels), (contributions.surface?.panels ?? []).map((panel) => panel.id));
  assert.deepEqual(contributions.surface?.configuration, {});
  assert.equal(typeof surface.configuration.mount, 'function');
  assert.deepEqual(Object.keys(surface).sort(), ['configuration', 'panels']);
  assert.ok(contributions.worker?.speechSynthesizer !== undefined);
  assert.deepEqual(Object.keys(worker), ['speechSynthesizer']);
  assert.deepEqual(Object.keys(host.methods), (contributions.host?.methods ?? []).map((method) => method.id));
  const [panel] = contributions.surface?.panels ?? [];
  assert.equal(panel?.title, 'Speech activity');
  assert.ok((panel?.icon.length ?? 0) > 0);
});

test('the description says how many voices the default model has and how much it downloads, and the smaller one', () => {
  const size = (id: string): string => `${megabytes(bytesOf(modelOf(id).files))} MB`;
  assert.match(contributions.description ?? '', new RegExp(`in ${modelOf(DEFAULT_MODEL).voices.all.length} voices.*about ${size(DEFAULT_MODEL)}, or ${size('kokoro-v1.0-int8')} for the smaller one`));
});

test('every word the views ask for is translated, and every translation is asked for', () => {
  const source = ['src/view/activity.ts', 'src/view/configuration.ts'].map((file) => readFileSync(join(root, file), 'utf8')).join('\n');
  const asked = new Set([...source.matchAll(/'((?:info|panel|readiness|sample|settings)\.[a-z_]+)'/g)].map((match) => match[1]!));
  const known = Object.keys(translations.en ?? {});
  assert.deepEqual([...asked].filter((token) => !known.includes(token)), [], 'asked for and not translated');
  assert.deepEqual(known.filter((token) => !asked.has(token)), [], 'translated and never asked for');
});
