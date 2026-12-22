import type { ConfigurationContext, ConfigurationMountAnswer, Utterance, Worker } from '../../../application';
import type { ActivityRecord } from '../activity.ts';
import { bytesOf, modelOf, MODELS } from '../models.ts';
import { DEFAULT_SETTINGS, MOST_THREADS, type Settings, SETTINGS_KEY, SPEEDS, settingsOf } from '../settings.ts';
import { megabytes, text } from '../text.ts';
import { type Accent, genderOf, type KokoroVoice, voiceAmong, voiceFor, voiceNamed } from '../voices.ts';
import { watchStore } from '../watching.ts';
import { h, icon, info, style } from './dom.ts';
import { followRecords } from './records.ts';
import { css } from './styles.ts';
import { voiceOf } from './voice.ts';

// Where this surface keeps the sample's text, once a person changed it.
export const SAMPLE_PREFERENCE = 'sample';

const same = (a: Settings, b: Settings): boolean => JSON.stringify(a) === JSON.stringify(b);

// Speech's configuration view: the Kokoro model every worker speaks with and
// how far each has got with it, the voice an utterance speaks with when its
// caller names none, the speed, and the threads Kokoro renders with, saved to
// the store for every worker's engine to follow; and a sample, whose text a
// person edits, spoken in the chosen voice.
export function mountConfiguration(context: ConfigurationContext): ConfigurationMountAnswer {
  const t = (token: string, values: Record<string, string | number> = {}): string => text(context, token, values);
  const language = context.currentSurface.language();
  let saved: Settings = DEFAULT_SETTINGS;

  const radios = new Map<string, HTMLInputElement>();
  const models = MODELS.map((model) => {
    const radio = h('input', { type: 'radio', name: 'model', value: model.id });
    radios.set(model.id, radio);
    return h('label', { class: 'model', ...info(model.title, t('info.model', { model: model.title })) },
      radio,
      h('span', { class: 'model-text' },
        h('strong', {}, model.id === DEFAULT_SETTINGS.model ? `${model.title} ${t('settings.default_mark')}` : model.title),
        h('small', {}, t('settings.model_size', { megabytes: megabytes(bytesOf(model.files)), license: model.license })),
        h('small', {}, model.about),
      ),
    );
  });
  const readiness = h('ul', { class: 'readiness', 'aria-label': t('readiness.label') });
  const voice = h('select', { name: 'voice', ...info(t('settings.voice'), t('info.voice')) });
  const speed = h('input', { type: 'range', name: 'speed', min: String(SPEEDS.lowest), max: String(SPEEDS.highest), step: '0.01', ...info(t('settings.speed'), t('info.speed')) });
  const speedShown = h('output');
  const threads = h('input', { type: 'number', name: 'threads', min: '0', max: String(MOST_THREADS), step: '1', inputmode: 'numeric', ...info(t('settings.threads'), t('info.threads')) });
  const status = h('p', { class: 'status', role: 'status' });

  // The model whose voices the form lists, and the voice last chosen of each.
  let listed = '';
  const picks = new Map<string, string>();
  const chosenModel = (): string => [...radios.values()].find((radio) => radio.checked)?.value ?? saved.model;
  const optionsOf = (accent: Accent): HTMLOptionElement[] =>
    modelOf(listed).voices.all.filter((each) => each.accent === accent).map((each) => h('option', { value: each.id }, t(genderOf(each) === 'male' ? 'settings.voice_male' : 'settings.voice_female', { name: each.title })));
  const nameOf = (id: string): string => voiceNamed(id)?.title ?? id;
  const listVoices = (model: string, picked: string): void => {
    if (listed !== model) {
      listed = model;
      const { voices } = modelOf(model);
      voice.replaceChildren(
        h('option', { value: '' }, t('settings.voice_by_language', { british: nameOf(voices.gb), american: nameOf(voices.us) })),
        h('optgroup', { label: t('settings.american') }, optionsOf('us')),
        h('optgroup', { label: t('settings.british') }, optionsOf('gb')),
      );
    }
    voice.value = voiceAmong(modelOf(model).voices, picked);
  };
  const chosen = (): Settings => settingsOf({ model: chosenModel(), voice: voice.value, speed: Number(speed.value), threads: threads.value === '' ? 0 : Number(threads.value) });
  const showSpeed = (): void => {
    speedShown.textContent = t('settings.speed_value', { speed: Number(speed.value).toFixed(2) });
  };
  const show = (settings: Settings): void => {
    for (const [id, radio] of radios) radio.checked = id === settings.model;
    listVoices(settings.model, settings.voice);
    speed.value = String(settings.speed);
    threads.value = String(settings.threads);
    showSpeed();
  };
  const tell = (where: HTMLElement, message: string, tone: 'danger' | null = null): void => {
    where.textContent = message;
    if (tone === null) where.removeAttribute('data-tone');
    else where.setAttribute('data-tone', tone);
  };

  // What could not be read: the settings, until they are, and how far the
  // workers have got.
  const unread = { settings: '', readiness: '' };
  const drawUnread = (about: keyof typeof unread, message: string): void => {
    unread[about] = message;
    const told = [unread.settings, unread.readiness].filter((each) => each !== '').join(' ');
    tell(status, told, told === '' ? null : 'danger');
  };

  // How far each worker's engine has got with the model, as it writes it.
  let workers: ReadonlyMap<string, Worker> | null = null;
  const readinessLine = (record: ActivityRecord): HTMLLIElement => {
    const worker = workers?.get(record.workerId);
    const name = worker?.title() ?? record.workerName;
    const model = modelOf(record.model).title;
    const ready = record.readiness?.ready === true;
    const line = worker?.isConnected() === false ? t('readiness.away', { worker: name })
      : !ready ? t('readiness.not_ready', { worker: name, reason: record.readiness?.reason ?? '' })
      : record.model === saved.model ? t('readiness.ready', { worker: name, model })
      : t('readiness.ready_before', { worker: name, model, saved: modelOf(saved.model).title });
    return h('li', { 'data-worker': record.workerId, 'data-ready': ready ? 'true' : 'false' }, line);
  };
  const drawReadiness = (): void => {
    const placed = [...records.held.values()].filter((record) => record.readiness !== null && (workers === null || workers.has(record.workerId)));
    placed.sort((a, b) => a.workerName.localeCompare(b.workerName));
    readiness.replaceChildren(...(placed.length === 0 ? [h('li', {}, t('readiness.none'))] : placed.map(readinessLine)));
  };
  const records = followRecords(context.store, drawReadiness, (reason) => drawUnread('readiness', t('readiness.read_failed', { reason })));
  const readWorkers = async (): Promise<void> => {
    const listing = await context.workers.list();
    if (!listing.ok) return;
    workers = new Map(listing.value.map((worker) => [worker.id, worker]));
    drawReadiness();
  };

  // The sample: what it says is this surface's own, never the engine's
  // settings. It speaks in the form's voice, saved or not; the rest of the
  // settings speak once saved, as the engine speaks with what is saved.
  const kept = context.surfacePreferences.get<unknown>(SAMPLE_PREFERENCE);
  const sampleText = h('textarea', { name: 'sample', rows: '4', ...info(t('sample.text'), t('info.sample_text')) });
  sampleText.value = typeof kept === 'string' && kept.trim() !== '' ? kept : t('sample.default');
  const sampleHint = h('small', { class: 'sample-hint' });
  const sampleStatus = h('p', { class: 'sample-status', role: 'status' });
  const playButton = h('button', { type: 'button', class: 'play', 'data-variant': 'outline', onclick: () => {
    if (playing === null) void play();
    else {
      stop();
      tell(sampleStatus, t('sample.stopped'));
    }
  } });
  const sound = voiceOf(context);
  let playing: { utterance: Utterance | null } | null = null;
  const sampleVoice = (): KokoroVoice | null => {
    const { model, voice: picked } = chosen();
    return voiceFor(modelOf(model).voices, null, language, picked);
  };
  const drawSample = (): void => {
    const picked = sampleVoice();
    const lacking = picked !== null && voiceFor(modelOf(saved.model).voices, picked.id, language) === null;
    sampleHint.textContent = lacking ? t('sample.voice_unsaved', { voice: picked.title, model: modelOf(chosen().model).title }) : '';
    const [label, described, drawn] = playing === null ? [t('sample.play'), t('info.sample'), 'play' as const] : [t('sample.stop'), t('info.sample_stop'), 'stop' as const];
    playButton.replaceChildren(icon(drawn), label);
    for (const [name, value] of Object.entries(info(label, described))) playButton.setAttribute(name, value);
    playButton.disabled = playing === null && (lacking || sampleText.value.trim() === '');
  };
  const stop = (): void => {
    const stopped = playing;
    playing = null;
    sound.stop();
    stopped?.utterance?.cancel();
    drawSample();
  };
  const play = async (): Promise<void> => {
    const picked = sampleVoice();
    if (picked === null) return;
    const said = sampleText.value;
    const own: { utterance: Utterance | null } = { utterance: null };
    const form = chosen();
    const unsaved = form.model !== saved.model || form.speed !== saved.speed;
    const using = { model: modelOf(saved.model).title, speed: saved.speed };
    let heard = false;
    const over = (message: string, tone: 'danger' | null = null): void => {
      if (playing !== own) return;
      playing = null;
      sound.stop();
      drawSample();
      tell(sampleStatus, message, tone);
    };
    playing = own;
    drawSample();
    tell(sampleStatus, t('sample.opening'));
    const reply = await context.speechSynthesis.speak({ voice: picked.id, language: picked.languages[0] ?? 'en-US' }, (event) => {
      if (playing !== own) return;
      if (event.kind === 'started') {
        heard = true;
        sound.heard(0, true);
        tell(sampleStatus, unsaved ? t('sample.playing_saved', using) : t('sample.playing'));
      } else if (event.kind === 'paused' || event.kind === 'resumed') sound.heard(event.playedMs, event.kind === 'resumed');
      else if (event.kind === 'ended' && event.reason === 'failed') over(t('sample.failed', { reason: event.failure.message }), 'danger');
      else if (event.kind === 'ended' && event.reason === 'interrupted') over(t('sample.interrupted'));
      else if (event.kind === 'ended') over(t(heard ? 'sample.finished' : 'sample.silent'));
    });
    if (!reply.ok) {
      over(t('sample.failed', { reason: reply.message }), 'danger');
      return;
    }
    if (playing !== own) {
      reply.value.cancel();
      return;
    }
    own.utterance = reply.value;
    void sound.follow(reply.value);
    const written = await reply.value.write(said);
    const ended = written.ok ? await reply.value.end() : written;
    if (ended.ok || playing !== own) return;
    reply.value.cancel();
    over(t('sample.failed', { reason: ended.message }), 'danger');
  };

  // What came of it is a toast, which a Frontier from before they were there
  // does not show.
  const save = async (settings: Settings, said: string): Promise<void> => {
    const switched = settings.model !== saved.model;
    const written = await context.store.putJson({ key: SETTINGS_KEY, value: settings });
    if (!written.ok) {
      void context.toasts?.show({ text: t('settings.save_failed', { reason: written.message }), tone: 'danger' });
      return;
    }
    saved = settings;
    drawUnread('settings', '');
    show(settings);
    void context.toasts?.show({ text: `${said} ${switched ? t('settings.saved_model', { model: modelOf(settings.model).title }) : t('settings.saved_next')}`, tone: 'success', priority: 'low' });
    drawReadiness();
    drawSample();
  };

  const load = async (): Promise<void> => {
    const read = await context.store.getJson(SETTINGS_KEY);
    if (!read.ok) {
      drawUnread('settings', t('settings.read_failed', { reason: read.message }));
      return;
    }
    drawUnread('settings', '');
    const edited = !same(chosen(), saved);
    saved = settingsOf(read.value);
    if (!edited) show(saved);
    drawReadiness();
    drawSample();
  };

  const form = h('form', { class: 'settings', novalidate: true, 'aria-label': t('settings.heading') },
    h('h1', {}, t('settings.heading')),
    h('fieldset', {}, h('legend', {}, t('settings.model')), h('div', { class: 'models' }, models), readiness),
    h('label', {}, t('settings.voice'), voice, h('small', {}, t('settings.voice_hint'))),
    h('label', { class: 'speed' }, h('span', { class: 'speed-head' }, t('settings.speed'), speedShown), speed, h('small', {}, t('settings.speed_hint'))),
    h('label', {}, t('settings.threads'), threads, h('small', {}, t('settings.threads_hint'))),
    h('div', { class: 'buttons' },
      h('button', { type: 'submit', 'data-variant': 'primary', ...info(t('settings.save'), t('info.save')) }, t('settings.save')),
      h('button', { type: 'button', class: 'restore', 'data-variant': 'outline', ...info(t('settings.restore'), t('info.restore')), onclick: () => void save(DEFAULT_SETTINGS, t('settings.restored')) }, t('settings.restore')),
    ),
    status,
  );
  const sample = h('section', { class: 'settings sample', 'aria-label': t('sample.heading') },
    h('h2', {}, t('sample.heading')),
    h('label', {}, t('sample.text'), sampleText, sampleHint),
    h('div', { class: 'buttons' }, playButton, sound.element),
    sampleStatus,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void save(chosen(), t('settings.saved'));
  });
  form.addEventListener('input', () => {
    const model = chosenModel();
    if (model === listed) picks.set(model, voice.value);
    else {
      const before = voice.value;
      picks.set(listed, before);
      listVoices(model, picks.get(model) ?? before);
    }
    showSpeed();
    drawSample();
  });
  sampleText.addEventListener('input', () => {
    const written = sampleText.value;
    if (written.trim() === '' || written === t('sample.default')) context.surfacePreferences.delete(SAMPLE_PREFERENCE);
    else context.surfacePreferences.set(SAMPLE_PREFERENCE, written);
    drawSample();
  });

  document.documentElement.lang = language;
  document.head.append(style(css));
  document.body.append(h('main', { class: 'configuration' }, form, sample));
  show(saved);
  drawReadiness();
  drawSample();

  const watched = watchStore(context.store, 'settings/', (change) => {
    if (change.key === SETTINGS_KEY) void load();
  }, () => void load());
  const changed = context.workers.onChanged(() => void readWorkers());
  context.lifecycle.onUnmount(() => {
    watched.unsubscribe();
    changed.unsubscribe();
    records.stop();
    stop();
  });
  void readWorkers();
  return Promise.all([load(), records.read()]).then(() => undefined);
}
