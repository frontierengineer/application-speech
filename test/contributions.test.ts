import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Contributions } from '../../application';
import { registration as surface } from '../surface.ts';
import { registration as worker } from '../worker.ts';

const root = new URL('..', import.meta.url).pathname;
const contributions = JSON.parse(readFileSync(join(root, 'contributions.json'), 'utf8')) as Contributions;
const translations = JSON.parse(readFileSync(join(root, 'translations.json'), 'utf8')) as Record<string, Record<string, string>>;

test('the panel and the configuration view declared are registered, and so is the synthesizer, and nothing else', () => {
  assert.deepEqual(Object.keys(surface.panels), (contributions.surface?.panels ?? []).map((panel) => panel.id));
  assert.deepEqual(contributions.surface?.configuration, {});
  assert.equal(typeof surface.configuration.mount, 'function');
  assert.deepEqual(Object.keys(surface).sort(), ['configuration', 'panels']);
  assert.ok(contributions.worker?.speechSynthesizer !== undefined);
  assert.deepEqual(Object.keys(worker), ['speechSynthesizer']);
  const [panel] = contributions.surface?.panels ?? [];
  assert.equal(panel?.title, 'Speech activity');
  assert.ok((panel?.icon.length ?? 0) > 0);
});

test('every word the views ask for is translated, and every translation is asked for', () => {
  const source = ['src/view/activity.ts', 'src/view/configuration.ts'].map((file) => readFileSync(join(root, file), 'utf8')).join('\n');
  const asked = new Set([...source.matchAll(/'((?:info|panel|sample|settings)\.[a-z_]+)'/g)].map((match) => match[1]!));
  const known = Object.keys(translations.en ?? {});
  assert.deepEqual([...asked].filter((token) => !known.includes(token)), [], 'asked for and not translated');
  assert.deepEqual(known.filter((token) => !asked.has(token)), [], 'translated and never asked for');
});
