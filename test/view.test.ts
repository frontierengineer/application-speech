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
    assert.deepEqual(await empty.evaluate("(() => { const view = document.querySelector('frontier-empty'); return [view.querySelectorAll('svg').length, [...view.querySelectorAll('h2')].map((each) => each.textContent), [...view.querySelectorAll('p')].map((each) => each.textContent)]; })()"), [1, ['No speech yet'], []], 'with no speech yet it is an icon and a heading, and no line');
    assert.deepEqual(await empty.evaluate<string[]>(undescribed), []);
    const configuration = await open(mode, 'window.mountConfiguration()', { width: 560, height: 1240 });
    await configuration.locator('select[name="voice"]').waitFor();
    if (shots) await configuration.screenshot({ path: join(shots, `configuration-${mode}.png`) });
    assert.deepEqual(await configuration.evaluate<string[]>(undescribed), []);
    assert.deepEqual(await configuration.evaluate<string[]>(`[...document.querySelectorAll('[data-info]')].map((each) => each.getAttribute('data-info') ?? '').filter((info) => /[.!?]\\s+\\S/.test(info))`), [], 'each in one sentence');
    assert.equal(await configuration.evaluate<number>("document.querySelectorAll('.lead').length"), 0, 'and no paragraph explains the view');
    assert.equal(await configuration.evaluate<string>("[...document.querySelectorAll('label small')].map((each) => each.textContent).find((each) => each.startsWith('0 chooses'))"), '0 chooses for the worker, one fewer than its cores and at most 8; a change loads Kokoro again.');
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
  assert.deepEqual(rows[3], ['+0.000 s', 'k3x9a opened', 'Heart (af_heart), speed 1.26', '', '']);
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

const SAMPLE = "Good morning, Maria. Dr. Baker's team finished 9 of the 12 tests by 10:30, and the API bill came to $42.50. Shall I read you the rest?";
const textOf = (page: Page, selector: string) => page.evaluate<string>(`document.querySelector(${JSON.stringify(selector)}).textContent`);
const textIs = (page: Page, selector: string, text: string) => page.waitForFunction(`document.querySelector(${JSON.stringify(selector)}).textContent === ${JSON.stringify(text)}`);
const stored = (page: Page) => page.evaluate<unknown>(`window.fake.values.get('settings/speech')`);
const toasts = (page: Page) => page.evaluate<unknown[]>(`window.fake.toasts`);
const voices = (page: Page) => page.evaluate<unknown>(`[...document.querySelectorAll('select[name="voice"] optgroup')].map((group) => [group.label, group.children.length, group.children[0].textContent])`);

const boxOf = (page: Page, selector: string) => page.evaluate<{ left: number; right: number; top: number; bottom: number }>(`(({ left, right, top, bottom }) => ({ left, right, top, bottom }))(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`);

test('the settings stand on the left and the sample on the right over the whole width, the sample staying in sight as the settings scroll, and one under the other where it is narrow', { skip }, async () => {
  for (const width of [1100, 800]) {
    const page = await open('light', 'window.mountConfiguration()', { width, height: 480 });
    await page.locator('.readiness [data-worker="worker-1"]').waitFor();
    if (shots) await page.screenshot({ path: join(shots, `configuration-${width}.png`) });
    const [settings, sample] = [await boxOf(page, 'form.settings'), await boxOf(page, '.sample')];
    assert.ok(settings.right < sample.left, `at ${width} the sample starts right of the settings`);
    assert.ok(settings.left <= 24 && sample.right >= width - 24 - 15, `at ${width} both together fill the width`);
    assert.equal(await page.evaluate(`document.scrollingElement.scrollWidth - document.scrollingElement.clientWidth`), 0, `at ${width} nothing is wider than the view`);
    assert.ok(settings.bottom > 480, 'the settings are longer than the view');
    await page.evaluate(`document.scrollingElement.scrollTo(0, document.scrollingElement.scrollHeight)`);
    const scrolled = await boxOf(page, '.sample');
    assert.ok(scrolled.top >= 0 && scrolled.bottom <= 480, `at ${width} the whole sample shows with the last setting`);
  }
  const narrow = await open('light', 'window.mountConfiguration()', { width: 700, height: 480 });
  await narrow.locator('.readiness [data-worker="worker-1"]').waitFor();
  const [settings, sample] = [await boxOf(narrow, 'form.settings'), await boxOf(narrow, '.sample')];
  assert.ok(sample.top > settings.bottom && sample.left === settings.left, 'narrow, the sample is under the settings');
});

test('the configuration view shows the saved settings, saves what is chosen and restores the defaults', { skip }, async () => {
  const page = await open('dark', `window.mountConfiguration({ voice: 'bm_george', speed: 1.26, firstPhraseEarly: false, threads: 2 })`);
  await page.waitForFunction(`document.querySelector('select[name="voice"]').value === 'bm_george'`);
  assert.deepEqual(await page.evaluate(`[document.querySelector('input[name="model"]:checked').value, document.querySelector('input[name="speed"]').value, document.querySelector('output').textContent, document.querySelector('input[name="threads"]').value]`), ['kokoro-v1.0', '1.26', '1.26×', '2']);
  assert.deepEqual(await page.evaluate(`[...document.querySelectorAll('label.model')].map((label) => [label.querySelector('strong').textContent, label.querySelector('small').textContent])`), [['Kokoro v1.0 (default)', '366 MB to download · Apache 2.0'], ['Kokoro v1.0 int8', '155 MB to download · Apache 2.0'], ['Kokoro v1.1-zh', '392 MB to download · Apache 2.0']]);
  assert.deepEqual(await voices(page), [['American English', 20, 'Heart, female'], ['British English', 8, 'Alice, female']]);
  assert.equal(await textOf(page, 'select[name="voice"] option'), 'By language: Emma for British English, Heart otherwise');

  await page.locator('select[name="voice"]').selectOption('am_adam');
  await page.evaluate(`(() => { const speed = document.querySelector('input[name="speed"]'); speed.value = '1.5'; speed.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  assert.equal(await textOf(page, 'output'), '1.50×');
  await page.locator('input[name="threads"]').fill('40');
  await page.locator('button[type="submit"]').click();
  await page.waitForFunction(`window.fake.values.get('settings/speech')?.voice === 'am_adam'`);
  assert.deepEqual(await stored(page), { model: 'kokoro-v1.0', voice: 'am_adam', speed: 1.5, threads: 16 });
  const told = [{ text: "Speech's settings are saved. The next utterance speaks with them.", tone: 'success', priority: 'low' }];
  await page.waitForFunction(`window.fake.toasts.length === 1`);
  assert.deepEqual(await toasts(page), told);
  assert.equal(await textOf(page, '.status'), '', 'what came of Save is said by the toast alone');
  assert.equal(await page.evaluate(`document.querySelector('input[name="threads"]').value`), '16', 'what was saved is what shows');

  await page.locator('button.restore').click();
  await page.waitForFunction(`window.fake.toasts.length === 2`);
  assert.deepEqual((await toasts(page))[1], { text: 'Speech has its default settings again. The next utterance speaks with them.', tone: 'success', priority: 'low' });
  assert.equal(await textOf(page, '.status'), '');
  assert.deepEqual(await stored(page), { model: 'kokoro-v1.0', voice: 'af_heart', speed: 1, threads: 0 });
  assert.equal(await page.evaluate(`document.querySelector('select[name="voice"]').value`), 'af_heart');

  await page.evaluate(`window.fake.change('settings/speech', { voice: 'bf_lily', speed: 0.9, threads: 0 })`);
  await page.waitForFunction(`document.querySelector('select[name="voice"]').value === 'bf_lily'`);
});

test('settings that were not saved are told of in a toast, the form keeping them, and ones that could not be read inline until they are', { skip }, async () => {
  const page = await open('dark', `window.mountConfiguration({ voice: 'bm_george' })`);
  await page.waitForFunction(`document.querySelector('select[name="voice"]').value === 'bm_george'`);
  await page.evaluate(`window.fake.refused.write = 'The store is full.'`);
  await page.locator('select[name="voice"]').selectOption('am_adam');
  await page.locator('button[type="submit"]').click();
  await page.waitForFunction(`window.fake.toasts.length === 1`);
  assert.deepEqual(await toasts(page), [{ text: "Speech's settings were not saved, and those from before still apply: The store is full.", tone: 'danger' }]);
  assert.equal(await textOf(page, '.status'), '');
  assert.deepEqual(await stored(page), { voice: 'bm_george' });
  assert.equal(await page.evaluate(`document.querySelector('select[name="voice"]').value`), 'am_adam');

  await page.evaluate(`window.fake.refused = { read: 'The Host is away.' }, window.fake.change('settings/speech', { voice: 'bf_lily' })`);
  await textIs(page, '.status', 'The settings could not be read: The Host is away.');
  assert.equal(await page.evaluate(`document.querySelector('.status').dataset.tone`), 'danger');
  await page.evaluate(`window.fake.refused = {}, window.fake.change('settings/speech', { voice: 'bf_lily' })`);
  await textIs(page, '.status', '');
  assert.equal((await toasts(page)).length, 1, 'what could not be read is no toast');
});

test('a Frontier without toasts saves all the same', { skip }, async () => {
  const page = await open('dark', `window.threw = [], window.addEventListener('unhandledrejection', (event) => window.threw.push(String(event.reason))), window.mountConfiguration(undefined, {}, false)`);
  await page.locator('select[name="voice"]').selectOption('am_adam');
  await page.locator('button[type="submit"]').click();
  await page.waitForFunction(`window.fake.values.get('settings/speech')?.voice === 'am_adam'`);
  await page.evaluate(`new Promise((resolve) => setTimeout(resolve, 50))`);
  assert.deepEqual(await page.evaluate(`window.threw`), []);
});

test('another model brings its own voices, each model keeps the one last picked for it, and once saved each worker\'s line says how far it has got with it', { skip }, async () => {
  const page = await open('dark', `window.mountConfiguration({ voice: 'bm_george' })`, { width: 560, height: 1240 });
  const line = (worker: string) => `.readiness [data-worker="${worker}"]`;
  await page.locator(line('worker-1')).waitFor();
  assert.equal(await textOf(page, line('worker-1')), 'Old Xeon: Kokoro v1.0 is ready.');
  assert.equal(await textOf(page, line('worker-2')), 'Studio: Downloading Kokoro v1.0 to this worker: 120 of 366 MB.');

  await page.locator('input[value="kokoro-v1.1-zh"]').click();
  assert.deepEqual(await voices(page), [['American English', 2, 'Maple, female'], ['British English', 1, 'Vale, female']]);
  assert.equal(await page.evaluate(`document.querySelector('select[name="voice"]').value`), 'bf_vale', 'George gives way to the British voice it has');
  assert.equal(await textOf(page, 'select[name="voice"] option'), 'By language: Vale for British English, Maple otherwise');
  assert.equal(await textOf(page, '.sample-hint'), 'Vale speaks with Kokoro v1.1-zh, which is not saved yet.');
  assert.equal(await page.evaluate(`document.querySelector('button.play').disabled`), true, 'the saved model has no Vale to play');
  await page.locator('input[value="kokoro-v1.0"]').click();
  assert.equal(await page.evaluate(`document.querySelector('select[name="voice"]').value`), 'bm_george');
  await page.locator('input[value="kokoro-v1.1-zh"]').click();
  await page.locator('select[name="voice"]').selectOption('af_sol');
  await page.locator('button[type="submit"]').click();
  await page.waitForFunction(`window.fake.toasts.length === 1`);
  assert.deepEqual(await toasts(page), [{ text: "Speech's settings are saved. Each worker gets Kokoro v1.1-zh ready now, and speaks again once it has it.", tone: 'success', priority: 'low' }]);
  assert.deepEqual(await stored(page), { model: 'kokoro-v1.1-zh', voice: 'af_sol', speed: 1, threads: 0 });
  assert.equal(await page.evaluate(`document.querySelector('button.play').disabled`), false);
  assert.equal(await textOf(page, line('worker-1')), 'Old Xeon: Kokoro v1.0 is ready, and gives way to Kokoro v1.1-zh.');

  const tell = (readiness: unknown) => page.evaluate(`window.fake.change('activity/worker-1', { ...window.ACTIVITY['activity/worker-1'], model: 'kokoro-v1.1-zh', readiness: ${JSON.stringify(readiness)} })`);
  await tell({ ready: false, reason: 'Downloading Kokoro v1.1-zh to this worker: 12 of 379 MB.' });
  await textIs(page, line('worker-1'), 'Old Xeon: Downloading Kokoro v1.1-zh to this worker: 12 of 379 MB.');
  if (shots) await page.screenshot({ path: join(shots, 'configuration-downloading.png') });
  await tell({ ready: true, reason: '' });
  await textIs(page, line('worker-1'), 'Old Xeon: Kokoro v1.1-zh is ready.');
  await tell(null);
  await page.waitForFunction(`document.querySelector('.readiness [data-worker="worker-1"]') === null`);
  await page.evaluate(`window.fake.change('activity/worker-2', undefined)`);
  await textIs(page, '.readiness', 'No worker runs Speech, which the Speech tab of Settings chooses.');
});

test('the sample speaks exactly what its field holds, in the form\'s voice, its button stopping it while it plays, and keeps the text on this surface alone', { skip }, async () => {
  const page = await open('light', `window.mountConfiguration()`, { width: 560, height: 1240 });
  const field = page.locator('textarea[name="sample"]');
  const play = page.locator('button.play');
  await page.locator('.readiness [data-worker="worker-1"]').waitFor();
  assert.equal(await page.evaluate(`document.querySelector('textarea[name="sample"]').value`), SAMPLE);
  assert.equal(await textOf(page, '.sample-hint'), '', 'nothing explains the sample under its field');
  assert.equal(await page.evaluate(`document.querySelector('textarea[name="sample"]').compareDocumentPosition(document.querySelector('button.play')) & Node.DOCUMENT_POSITION_FOLLOWING`), 4, 'the field is above its button');

  await play.click();
  await textIs(page, '.sample-status', 'The sample could not be spoken: No speech synthesizer is placed. Place one on a worker in the Speech tab of Settings.');
  assert.equal(await page.evaluate(`document.querySelector('.sample-status').dataset.tone`), 'danger');
  assert.equal(await textOf(page, 'button.play'), 'Play a sample');

  await page.evaluate(`window.fake.speaking = null`);
  await page.locator('select[name="voice"]').selectOption('bm_fable');
  await play.click();
  await textIs(page, '.sample-status', 'The sample was spoken.');
  await page.locator('select[name="voice"]').selectOption('');
  await field.fill('  How is Dr. Who?\nFine. ');
  await play.click();
  await page.waitForFunction(`window.fake.spoken.length === 2 && document.querySelector('.sample-status').textContent === 'The sample was spoken.'`);
  assert.deepEqual(await page.evaluate(`window.fake.spoken`), [
    { options: { voice: 'bm_fable', language: 'en-GB' }, text: [SAMPLE], cancelled: false },
    { options: { voice: 'af_heart', language: 'en-US' }, text: ['  How is Dr. Who?\nFine. '], cancelled: false },
  ]);
  assert.deepEqual(await page.evaluate(`[...window.fake.preferences]`), [['sample', '  How is Dr. Who?\nFine. ']]);
  assert.equal(await stored(page), undefined, 'playing a sample saves no setting');

  await page.evaluate(`window.fake.held = true`);
  await page.locator('input[value="kokoro-v1.0-int8"]').click();
  await play.click();
  await textIs(page, '.sample-status', 'Playing the sample with what is saved, Kokoro v1.0 at speed 1, and not with what is changed here.');
  assert.equal(await textOf(page, 'button.play'), 'Stop');
  assert.deepEqual(await page.evaluate<string[]>(undescribed), []);
  await field.fill('');
  assert.equal(await page.evaluate(`document.querySelector('button.play').disabled`), false, 'what plays can be stopped');
  await play.click();
  await textIs(page, '.sample-status', 'The sample was stopped.');
  assert.equal(await page.evaluate(`window.fake.spoken.at(-1).cancelled`), true);
  assert.equal(await textOf(page, 'button.play'), 'Play a sample');
  assert.equal(await page.evaluate(`document.querySelector('button.play').disabled`), true, 'an empty field has nothing to play');
  assert.deepEqual(await page.evaluate(`[...window.fake.preferences]`), [], 'emptied, the field opens with the default again');

  const kept = await open('light', `window.mountConfiguration(undefined, { sample: 'Mine.' })`);
  assert.equal(await kept.evaluate(`document.querySelector('textarea[name="sample"]').value`), 'Mine.');
});

test('while the sample plays its bars are as tall as its bands are loud, standing still where its sound pauses, and fall once it is stopped', { skip }, async () => {
  const page = await open('light', `window.mountConfiguration()`, { width: 560, height: 1240 });
  const bars = (): Promise<number[]> => page.evaluate(`[...document.querySelectorAll('.voice i')].map((bar) => Number(bar.style.getPropertyValue('--level')))`);
  await page.evaluate(`Object.assign(window.fake, { speaking: null, held: true })`);
  await page.locator('button.play').click();
  await textIs(page, '.sample-status', 'Playing the sample.');
  assert.deepEqual(await page.evaluate(`window.fake.followed`), [{ applicationId: 'github.com/acme/any-voice', methodId: 'follow-levels', input: { id: 'said-1' }, left: false }]);
  await page.evaluate(`window.fake.hear({ frameMs: 40, fromMs: 0, loudness: Array(50).fill(0.5), bands: Array.from({ length: 50 }, () => Array(8).fill(0.5)), last: false })`);
  await page.waitForFunction(`document.querySelector('.voice i').style.getPropertyValue('--level') === '0.500'`);
  await page.evaluate(`window.fake.lose({ ok: false, message: 'The connection dropped.', retriable: true })`);
  await page.waitForFunction(`window.fake.followed.length === 2`);
  await page.evaluate(`window.fake.hear({ frameMs: 40, fromMs: 0, loudness: Array(50).fill(0.25), bands: Array.from({ length: 50 }, () => Array(8).fill(0.25)), last: false })`);
  await page.evaluate(`window.fake.tell({ kind: 'paused', playedMs: 1000 })`);
  assert.deepEqual(await bars(), Array(8).fill(0.25), 'levels followed again after a loss take the place of those before, from where they say');
  await page.evaluate(`window.fake.lose({ ok: false, message: 'The utterance is over.', retriable: false })`);
  await page.evaluate(`window.fake.tell({ kind: 'paused', playedMs: 60000 })`);
  assert.deepEqual(await bars(), Array(8).fill(0), 'past the last level there is nothing to draw');
  await page.evaluate(`window.fake.hear({ frameMs: 40, fromMs: 2000, loudness: [1, 1], bands: [[1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3], Array(8).fill(0)], last: true })`);
  await page.evaluate(`window.fake.tell({ kind: 'paused', playedMs: 2000 })`);
  assert.deepEqual(await bars(), [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3]);
  const drawn = await page.evaluate<{ height: number; colour: string }[]>(`[...document.querySelectorAll('.voice i')].map((bar) => ({ height: Math.round(bar.getBoundingClientRect().height), colour: getComputedStyle(bar).backgroundColor }))`);
  assert.ok(drawn.every(({ height }, at) => at === 0 || height < (drawn[at - 1]?.height ?? 0)), drawn.map(({ height }) => height).join(' '));
  assert.ok(drawn.every(({ colour }) => colour !== 'rgba(0, 0, 0, 0)'), 'a bar has a colour of its own');
  if (shots) await page.screenshot({ path: join(shots, 'sample-bars.png') });
  await page.locator('button.play').click();
  assert.deepEqual(await bars(), Array(8).fill(0));
  assert.equal(await page.evaluate(`window.fake.followed.at(-1).left`), true);

  await page.evaluate(`window.fake.id = undefined`);
  await page.locator('button.play').click();
  await textIs(page, '.sample-status', 'Playing the sample.');
  assert.equal(await page.evaluate(`window.fake.followed.length`), 2, 'a Frontier that gives an utterance no id still plays the sample, and levels whose loss cannot be tried again were not followed again');
});
