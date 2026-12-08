import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type DesignSystemPage, frameDocument, loadDesignSystem } from './view/design-system.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const frontier = process.env.FRONTIER_REPO || join(root, '..', '..', 'frontier');
const playwrightEntry = join(frontier, 'node_modules', 'playwright', 'index.mjs');
const esbuildEntry = join(frontier, 'node_modules', 'esbuild', 'lib', 'main.js');
const undescribedEntry = join(frontier, 'scripts', 'tools', 'ui', 'undescribed.ts');
const available = existsSync(playwrightEntry) && existsSync(esbuildEntry) && existsSync(undescribedEntry);

type Locator = { waitFor(options?: Record<string, unknown>): Promise<void>; click(): Promise<void>; fill(value: string): Promise<void>; selectOption(value: string): Promise<unknown> };
type Page = {
  setContent(html: string): Promise<void>;
  addScriptTag(options: { content: string }): Promise<unknown>;
  evaluate<T>(code: string): Promise<T>;
  locator(selector: string, options?: Record<string, unknown>): Locator;
  screenshot(options: { path: string; fullPage?: boolean }): Promise<unknown>;
  waitForFunction(code: string): Promise<unknown>;
};

let browser: { newPage(options?: Record<string, unknown>): Promise<Page>; close(): Promise<void> } | null = null;
let bundle = '';
let designSystem: DesignSystemPage = { stylesheet: '', behaviorsScript: '' };
// Frontier's one check of a view: every control it shows that says nothing in data-info, by its name.
let undescribed = '';
// A directory to keep screenshots of the views in, in each colour scheme.
const shots = process.env.VIEW_SHOTS;

before(async () => {
  if (!available) return;
  const { buildSync } = (await import(esbuildEntry)) as { buildSync: (options: Record<string, unknown>) => { outputFiles: { text: string }[] } };
  designSystem = await loadDesignSystem(frontier, buildSync);
  bundle = buildSync({ entryPoints: [join(root, 'test', 'view', 'page.ts')], bundle: true, format: 'iife', platform: 'browser', write: false, absWorkingDir: root }).outputFiles[0]!.text;
  const { undescribedIn } = (await import(undescribedEntry)) as { undescribedIn: (root: unknown) => string[] };
  undescribed = `(${undescribedIn.toString()})(document)`;
  const { chromium } = (await import(playwrightEntry)) as { chromium: { launch(): Promise<typeof browser> } };
  browser = await chromium.launch();
});

after(async () => {
  await browser?.close();
});

async function open(mode: 'dark' | 'light', mount: string, size = { width: 560, height: 520 }): Promise<Page> {
  const page = await browser!.newPage({ viewport: size, timezoneId: 'UTC', locale: 'en-US' });
  await page.setContent(frameDocument(designSystem, mode));
  await page.addScriptTag({ content: designSystem.behaviorsScript });
  await page.addScriptTag({ content: bundle });
  await page.evaluate(mount);
  return page;
}

const skip = available ? false : 'Playwright, esbuild or the undescribed check is not in the Frontier checkout';

for (const mode of ['dark', 'light'] as const) {
  test(`every control of the panel and the configuration view says what it does in data-info (${mode})`, { skip }, async () => {
    const panel = await open(mode, 'window.mountPanel()', { width: 560, height: 420 });
    await panel.locator('[data-worker="worker-1"] tr[data-kind="ended"]').waitFor();
    if (shots) await panel.screenshot({ path: join(shots, `activity-${mode}.png`) });
    assert.deepEqual(await panel.evaluate<string[]>(undescribed), []);
    const empty = await open(mode, 'window.mountPanel(false)');
    await empty.locator('frontier-empty').waitFor();
    assert.deepEqual(await empty.evaluate<string[]>(undescribed), []);
    const configuration = await open(mode, 'window.mountConfiguration()', { width: 560, height: 760 });
    await configuration.locator('select[name="voice"]').waitFor();
    if (shots) await configuration.screenshot({ path: join(shots, `configuration-${mode}.png`) });
    assert.deepEqual(await configuration.evaluate<string[]>(undescribed), []);
  });
}

test('the panel shows each worker, the most recently active at the bottom, each utterance\'s steps timed from its start, slow ones marked, and a summary of its latest', { skip }, async () => {
  const page = await open('dark', 'window.mountPanel()', { width: 560, height: 300 });
  await page.locator('[data-worker="worker-1"] tr[data-kind="ended"]').waitFor();
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('section.worker h2')].map((each) => each.textContent)`), ['Studio', 'Old Xeon']);
  assert.equal(await page.evaluate(`document.querySelector('[data-worker="worker-1"] .summary').textContent`), 'Latest utterance: Heart (af_heart), first audio after 950 ms, median render 1293 ms, real-time factor 0.63.');
  assert.equal(await page.evaluate(`document.querySelector('[data-worker="worker-1"] .summary').dataset.tone`), 'warning');
  assert.equal(await page.evaluate(`document.querySelector('[data-worker="worker-2"] .summary').textContent`), 'Latest utterance: Emma (bf_emma), first audio after 250 ms, median render 240 ms, real-time factor 0.12.');
  const rows = await page.evaluate<string[][]>(`[...document.querySelectorAll('[data-worker="worker-1"] tbody tr')].map((row) => [...row.children].map((cell) => cell.textContent).concat(row.dataset.tone ?? ''))`);
  assert.equal(rows.length, 17);
  assert.deepEqual(rows[2], ['14:03:04', 'ready', 'Kokoro loaded with the American lexicon, on 4 threads', '4190 ms', '']);
  assert.deepEqual(rows[3], ['+0.000 s', 'k3x9a opened', 'Heart (af_heart), speed 1.26, first phrase early', '', '']);
  assert.deepEqual(rows[7], ['+0.950 s', 'k3x9a rendered', 'piece 1: 1.20 s of audio, real-time factor 0.79', '947 ms', 'warning']);
  assert.deepEqual(rows[8], ['+0.951 s', 'k3x9a first-audio', 'first audio after 950 ms', '950 ms', 'warning']);
  assert.deepEqual(rows[13], ['+2.601 s', 'k3x9a underrun', 'piece 2 was ready 450 ms after the audio before it would have run out', '450 ms', 'warning']);
  assert.deepEqual(rows.filter((row) => row[4] !== '').length, 4);
  const failed = await page.evaluate<string[]>(`[...document.querySelectorAll('[data-worker="worker-2"] tbody tr[data-tone="danger"]')].map((row) => row.children[2].textContent)`);
  assert.deepEqual(failed, ['Kokoro did not load: out of memory']);
  assert.equal(await page.evaluate(`(() => { const log = document.querySelector('.log'); return log.scrollHeight > log.clientHeight && log.scrollTop + log.clientHeight >= log.scrollHeight - 2; })()`), true, 'it opens scrolled to the newest');
});

test('the panel follows new activity at the bottom unless the person scrolled up, and Clear forgets a worker\'s activity', { skip }, async () => {
  const page = await open('light', 'window.mountPanel()', { width: 560, height: 300 });
  await page.locator('[data-worker="worker-1"] tr[data-kind="ended"]').waitFor();
  const grow = (count: number) => `(() => {
    const record = structuredClone(window.ACTIVITY['activity/worker-1']);
    const last = record.events.at(-1).at;
    for (let index = 0; index < ${count}; index += 1) record.events.push({ at: last + index + 1, stream: 'z9z9z', kind: 'published', detail: 'more audio ' + index });
    record.updatedAt += 1;
    window.ACTIVITY['activity/worker-1'] = record;
    window.fake.change('activity/worker-1', record);
  })()`;
  await page.evaluate(grow(5));
  await page.waitForFunction(`document.querySelectorAll('[data-worker="worker-1"] tbody tr').length === 22`);
  assert.equal(await page.evaluate(`(() => { const log = document.querySelector('.log'); return log.scrollTop + log.clientHeight >= log.scrollHeight - 2; })()`), true, 'it followed what was new');
  await page.evaluate(`(() => { const log = document.querySelector('.log'); log.scrollTop = 0; log.dispatchEvent(new Event('scroll')); })()`);
  await page.evaluate(grow(5));
  await page.waitForFunction(`document.querySelectorAll('[data-worker="worker-1"] tbody tr').length === 27`);
  assert.equal(await page.evaluate(`document.querySelector('.log').scrollTop`), 0, 'scrolled up, it stays where the person is');
  await page.locator('[data-worker="worker-2"] button').click();
  await page.waitForFunction(`document.querySelector('[data-worker="worker-2"]') === null`);
  assert.equal(await page.evaluate(`window.fake.values.has('activity/worker-2')`), false);
  await page.locator('[data-worker="worker-1"] button').click();
  await page.locator('frontier-empty').waitFor();
});

test('the configuration view shows the saved settings, saves what is chosen, restores the defaults, and speaks a sample in the chosen voice', { skip }, async () => {
  const page = await open('dark', `window.mountConfiguration({ voice: 'bm_george', speed: 1.26, firstPhraseEarly: false, threads: 2 })`);
  await page.waitForFunction(`document.querySelector('select[name="voice"]').value === 'bm_george'`);
  assert.deepEqual(await page.evaluate(`[document.querySelector('input[name="speed"]').value, document.querySelector('output').textContent, document.querySelector('input[name="firstPhraseEarly"]').checked, document.querySelector('input[name="threads"]').value]`), ['1.26', '1.26×', false, '2']);
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('select[name="voice"] optgroup')].map((group) => [group.label, group.children.length, group.children[0].textContent])`), [['American English', 20, 'Heart, female'], ['British English', 8, 'Alice, female']]);

  await page.locator('select[name="voice"]').selectOption('am_adam');
  await page.evaluate(`(() => { const speed = document.querySelector('input[name="speed"]'); speed.value = '1.5'; speed.dispatchEvent(new Event('input')); })()`);
  assert.equal(await page.evaluate(`document.querySelector('output').textContent`), '1.50×');
  await page.locator('input[name="firstPhraseEarly"]').click();
  await page.locator('input[name="threads"]').fill('40');
  await page.locator('button[type="submit"]').click();
  await page.waitForFunction(`window.fake.values.get('settings/speech')?.voice === 'am_adam'`);
  assert.deepEqual(await page.evaluate(`window.fake.values.get('settings/speech')`), { voice: 'am_adam', speed: 1.5, firstPhraseEarly: true, threads: 16 });
  assert.equal(await page.evaluate(`document.querySelector('input[name="threads"]').value`), '16', 'what was saved is what shows');

  await page.locator('button[data-variant="ghost"]').click();
  await page.waitForFunction(`document.querySelector('.status').textContent.startsWith('The sample could not be spoken')`);
  assert.equal(await page.evaluate(`document.querySelector('.status').textContent`), 'The sample could not be spoken: No speech synthesizer is placed. Place one on a worker in Workers, Speech.');
  assert.equal(await page.evaluate(`document.querySelector('.status').dataset.tone`), 'danger');

  await page.evaluate(`window.fake.speaking = null`);
  await page.locator('select[name="voice"]').selectOption('');
  await page.locator('button[data-variant="ghost"]').click();
  await page.waitForFunction(`document.querySelector('.status').textContent === 'The sample was spoken.'`);
  assert.deepEqual(await page.evaluate(`window.fake.spoken`), [{ options: { voice: 'af_heart' }, text: ['Hello. This is how I sound, reading a reply aloud as it arrives, a sentence at a time.'] }]);

  await page.locator('button[data-variant="outline"]').click();
  await page.waitForFunction(`document.querySelector('.status').textContent === 'The defaults are restored.'`);
  assert.deepEqual(await page.evaluate(`window.fake.values.get('settings/speech')`), { voice: 'af_heart', speed: 1, firstPhraseEarly: true, threads: 0 });
  assert.equal(await page.evaluate(`document.querySelector('select[name="voice"]').value`), 'af_heart');

  await page.evaluate(`window.fake.change('settings/speech', { voice: 'bf_lily', speed: 0.9, firstPhraseEarly: true, threads: 0 })`);
  await page.waitForFunction(`document.querySelector('select[name="voice"]').value === 'bf_lily'`);
});
