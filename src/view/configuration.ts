import type { ConfigurationContext, ConfigurationMountAnswer, Utterance } from '../../../application';
import { DEFAULT_SETTINGS, MOST_THREADS, type Settings, SETTINGS_KEY, SPEEDS, settingsOf } from '../settings.ts';
import { text } from '../text.ts';
import { genderOf, VOICES, voiceFor } from '../voices.ts';
import { h, icon, info, style } from './dom.ts';
import { css } from './styles.ts';

const same = (a: Settings, b: Settings): boolean => JSON.stringify(a) === JSON.stringify(b);

// Speech's configuration view: the voice an utterance speaks with when its
// caller names none, the speed, whether the first phrase is cut early, and
// the threads Kokoro renders with, saved to the store for every worker's
// engine to follow; and a sample spoken in the chosen voice.
export function mountConfiguration(context: ConfigurationContext): ConfigurationMountAnswer {
  const t = (token: string, values: Record<string, string | number> = {}): string => text(context, token, values);
  const language = context.currentSurface.language();
  let saved: Settings = DEFAULT_SETTINGS;
  let playing: Utterance | null = null;

  const optionsOf = (accent: 'us' | 'gb'): HTMLOptionElement[] =>
    VOICES.filter((voice) => voice.accent === accent).map((voice) => h('option', { value: voice.id }, t(genderOf(voice) === 'male' ? 'settings.voice_male' : 'settings.voice_female', { name: voice.title })));
  const voice = h('select', { name: 'voice', ...info(t('settings.voice'), t('info.voice')) },
    h('option', { value: '' }, t('settings.voice_by_language')),
    h('optgroup', { label: t('settings.american') }, optionsOf('us')),
    h('optgroup', { label: t('settings.british') }, optionsOf('gb')),
  );
  const speed = h('input', { type: 'range', name: 'speed', min: String(SPEEDS.lowest), max: String(SPEEDS.highest), step: '0.01', ...info(t('settings.speed'), t('info.speed')) });
  const speedShown = h('output');
  const early = h('input', { type: 'checkbox', name: 'firstPhraseEarly', ...info(t('settings.early'), t('info.early')) });
  const threads = h('input', { type: 'number', name: 'threads', min: '0', max: String(MOST_THREADS), step: '1', inputmode: 'numeric', ...info(t('settings.threads'), t('info.threads')) });
  const status = h('p', { class: 'status', role: 'status' });

  const chosen = (): Settings => settingsOf({ voice: voice.value, speed: Number(speed.value), firstPhraseEarly: early.checked, threads: threads.value === '' ? 0 : Number(threads.value) });
  const showSpeed = (): void => {
    speedShown.textContent = t('settings.speed_value', { speed: Number(speed.value).toFixed(2) });
  };
  const show = (settings: Settings): void => {
    voice.value = settings.voice;
    speed.value = String(settings.speed);
    early.checked = settings.firstPhraseEarly;
    threads.value = String(settings.threads);
    showSpeed();
  };
  const tell = (message: string, tone: 'danger' | null = null): void => {
    status.textContent = message;
    if (tone === null) status.removeAttribute('data-tone');
    else status.setAttribute('data-tone', tone);
  };

  const save = async (settings: Settings, said: string): Promise<void> => {
    const written = await context.store.putJson({ key: SETTINGS_KEY, value: settings });
    if (!written.ok) {
      tell(t('settings.save_failed', { reason: written.message }), 'danger');
      return;
    }
    saved = settings;
    show(settings);
    tell(said);
  };

  const load = async (): Promise<void> => {
    const read = await context.store.getJson(SETTINGS_KEY);
    if (!read.ok) {
      tell(t('settings.read_failed', { reason: read.message }), 'danger');
      return;
    }
    saved = settingsOf(read.value);
    show(saved);
  };

  const sample = async (): Promise<void> => {
    playing?.cancel();
    playing = null;
    const picked = voice.value === '' ? (voiceFor(null, language, '')?.id ?? DEFAULT_SETTINGS.voice) : voice.value;
    const unsaved = chosen().speed !== saved.speed || chosen().firstPhraseEarly !== saved.firstPhraseEarly;
    tell(t('sample.opening'));
    const reply = await context.speechSynthesis.speak({ voice: picked }, (event) => {
      if (event.kind === 'started') tell(unsaved ? t('sample.playing_saved_speed', { speed: saved.speed }) : t('sample.playing'));
      else if (event.kind === 'ended' && event.reason === 'failed') tell(t('sample.failed', { reason: event.failure.message }), 'danger');
      else if (event.kind === 'ended' && event.reason === 'interrupted') tell(t('sample.interrupted'));
      else if (event.kind === 'ended') tell(t('sample.finished'));
    });
    if (!reply.ok) {
      tell(t('sample.failed', { reason: reply.message }), 'danger');
      return;
    }
    playing = reply.value;
    const written = await reply.value.write(t('sample.text'));
    const ended = written.ok ? await reply.value.end() : written;
    if (!ended.ok) tell(t('sample.failed', { reason: ended.message }), 'danger');
  };

  const form = h('form', { class: 'settings', novalidate: true, 'aria-label': t('settings.heading') },
    h('h1', {}, t('settings.heading')),
    h('p', { class: 'lead' }, t('settings.lead')),
    h('label', {}, t('settings.voice'), voice, h('small', {}, t('settings.voice_hint'))),
    h('label', { class: 'speed' }, h('span', { class: 'speed-head' }, t('settings.speed'), speedShown), speed, h('small', {}, t('settings.speed_hint'))),
    h('div', { class: 'check' }, h('label', {}, early, t('settings.early')), h('small', {}, t('settings.early_hint'))),
    h('label', {}, t('settings.threads'), threads, h('small', {}, t('settings.threads_hint'))),
    h('div', { class: 'buttons' },
      h('button', { type: 'submit', 'data-variant': 'primary', ...info(t('settings.save'), t('info.save')) }, t('settings.save')),
      h('button', { type: 'button', 'data-variant': 'outline', ...info(t('settings.restore'), t('info.restore')), onclick: () => void save(DEFAULT_SETTINGS, t('settings.restored')) }, t('settings.restore')),
      h('button', { type: 'button', 'data-variant': 'ghost', ...info(t('sample.play'), t('info.sample')), onclick: () => void sample() }, icon('play'), t('sample.play')),
    ),
    status,
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    void save(chosen(), t('settings.saved'));
  });
  speed.addEventListener('input', showSpeed);

  document.documentElement.lang = language;
  document.head.append(style(css));
  document.body.append(h('main', { class: 'configuration' }, form));
  show(saved);

  const watched = context.store.watch('settings/', (change) => {
    if (change.key === SETTINGS_KEY && same(chosen(), saved)) void load();
  });
  context.lifecycle.onUnmount(() => {
    watched.unsubscribe();
    playing?.cancel();
  });
  return load();
}
