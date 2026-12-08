import type { PanelContext, PanelMountAnswer } from '../../../application';
import { ACTIVITY_PREFIX, type ActivityEvent, type ActivityRecord, SLOW, startsOf, summaryOf, toneOf } from '../activity.ts';
import { text } from '../text.ts';
import { VOICES } from '../voices.ts';
import { ds, h, icon, info, style } from './dom.ts';
import { css } from './styles.ts';

// How near the bottom the log must be scrolled to keep following what is new.
const FOLLOW_WITHIN_PX = 24;

const recordOf = (value: unknown): ActivityRecord | null => {
  if (value === null || typeof value !== 'object') return null;
  const record = value as Partial<ActivityRecord>;
  if (typeof record.workerId !== 'string' || !Array.isArray(record.events)) return null;
  return { workerId: record.workerId, workerName: typeof record.workerName === 'string' ? record.workerName : record.workerId, voice: typeof record.voice === 'string' ? record.voice : '', updatedAt: typeof record.updatedAt === 'number' ? record.updatedAt : 0, events: record.events };
};

// The Speech activity panel: what Kokoro did on each worker it is placed on,
// as it records it, newest at the bottom, each step timed from the start of
// its utterance, slow ones standing out, with a summary of each worker's
// latest utterance and a Clear that forgets that worker's activity.
export function mountActivity(context: PanelContext): PanelMountAnswer {
  const t = (token: string, values: Record<string, string | number> = {}): string => text(context, token, values);
  const language = context.currentSurface.language();
  const records = new Map<string, ActivityRecord>();
  const reads = new Map<string, number>();
  const problem = h('p', { class: 'problem', role: 'alert' });
  const workers = h('div', { class: 'workers' });
  const log = h('div', { class: 'log', tabindex: '0', 'aria-label': t('panel.label'), ...info(t('panel.heading'), t('info.log')) }, workers);
  const root = h('main', { class: 'activity' },
    ds('frontier-row', { padding: '3' }, icon('wave'), h('h1', {}, t('panel.heading'))),
    problem,
    log,
  );
  document.documentElement.lang = language;
  document.head.append(style(css));
  document.body.append(root);

  let following = true;
  log.addEventListener('scroll', () => {
    following = log.scrollTop + log.clientHeight >= log.scrollHeight - FOLLOW_WITHIN_PX;
  });

  const clock = (at: number): string => new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(at);
  const duration = (ms: number): string => (ms >= 10_000 ? t('panel.seconds', { seconds: (ms / 1000).toFixed(1) }) : t('panel.ms', { ms }));
  const voiceName = (id: string): string => {
    if (id === '') return t('panel.voice_by_language');
    const voice = VOICES.find((offered) => offered.id === id);
    return voice === undefined ? id : `${voice.title} (${id})`;
  };

  const rowOf = (event: ActivityEvent, starts: Map<string, number>): HTMLTableRowElement => {
    const start = starts.get(event.stream);
    const when = event.stream === '' || start === undefined ? clock(event.at) : `+${((event.at - start) / 1000).toFixed(3)} s`;
    const tone = toneOf(event);
    return h('tr', { 'data-kind': event.kind, 'data-stream': event.stream === '' ? 'engine' : 'utterance', 'data-tone': tone === 'slow' ? 'warning' : tone === 'failed' ? 'danger' : undefined },
      h('td', { class: 'when', title: new Date(event.at).toISOString() }, when),
      h('td', { class: 'kind' }, event.stream === '' ? event.kind : `${event.stream} ${event.kind}`),
      h('td', { class: 'detail' }, event.detail),
      h('td', { class: 'ms' }, event.ms === undefined ? '' : duration(event.ms)),
    );
  };

  const summaryLine = (record: ActivityRecord): string => {
    const summary = summaryOf(record.events);
    if (summary === null) return t('panel.no_utterance');
    const none = t('panel.none');
    return t('panel.summary', {
      voice: voiceName(record.voice),
      first: summary.firstAudioMs === null ? none : duration(summary.firstAudioMs),
      render: summary.medianRenderMs === null ? none : duration(summary.medianRenderMs),
      factor: summary.realTimeFactor === null ? none : summary.realTimeFactor.toFixed(2),
    });
  };

  const clear = async (key: string, record: ActivityRecord): Promise<void> => {
    const deleted = await context.store.delete(key);
    problem.textContent = deleted.ok ? '' : t('panel.clear_failed', { worker: record.workerName, reason: deleted.message });
  };

  const sectionOf = (key: string, record: ActivityRecord): HTMLElement => {
    const starts = startsOf(record.events);
    const summary = summaryOf(record.events);
    const slowFirst = (summary?.firstAudioMs ?? 0) > SLOW.firstAudioMs;
    return h('section', { class: 'worker', 'data-worker': record.workerId, 'aria-label': record.workerName },
      h('div', { class: 'worker-head' },
        h('div', { class: 'titles' },
          h('h2', { title: record.workerName }, record.workerName),
          h('p', { class: 'summary', 'data-tone': slowFirst ? 'warning' : undefined }, summaryLine(record)),
        ),
        h('button', { type: 'button', 'data-variant': 'ghost', 'data-size': 'small', title: t('panel.clear_on', { worker: record.workerName }), ...info(t('panel.clear'), t('info.clear', { worker: record.workerName })), onclick: () => void clear(key, record) }, icon('clear'), t('panel.clear')),
      ),
      record.events.length === 0
        ? h('p', { class: 'none' }, t('panel.no_events'))
        : h('table', {},
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, t('panel.when')), h('th', { scope: 'col' }, t('panel.kind')), h('th', { scope: 'col' }, t('panel.detail')), h('th', { scope: 'col' }, t('panel.took')))),
          h('tbody', {}, record.events.map((event) => rowOf(event, starts))),
        ),
    );
  };

  const draw = (): void => {
    const ordered = [...records.entries()].sort(([, a], [, b]) => a.updatedAt - b.updatedAt);
    if (ordered.length === 0) {
      workers.replaceChildren(ds('frontier-empty', {}, icon('wave'), h('h2', {}, t('panel.empty_heading')), h('p', {}, t('panel.empty'))));
    } else {
      workers.replaceChildren(...ordered.map(([key, record]) => sectionOf(key, record)));
    }
    if (following) log.scrollTop = log.scrollHeight;
  };

  const read = async (key: string): Promise<void> => {
    const asked = (reads.get(key) ?? 0) + 1;
    reads.set(key, asked);
    const got = await context.store.getJson(key);
    if (reads.get(key) !== asked) return;
    if (!got.ok) {
      problem.textContent = t('panel.read_failed', { reason: got.message });
      return;
    }
    const record = recordOf(got.value);
    if (record === null) records.delete(key);
    else records.set(key, record);
    draw();
  };

  const watched = context.store.watch(ACTIVITY_PREFIX, (change) => {
    if (change.kind === 'written') {
      void read(change.key);
      return;
    }
    reads.set(change.key, (reads.get(change.key) ?? 0) + 1);
    records.delete(change.key);
    draw();
  });
  context.lifecycle.onUnmount(() => {
    watched.unsubscribe();
    root.remove();
  });

  return (async () => {
    const keys = await context.store.list(ACTIVITY_PREFIX);
    if (!keys.ok) {
      problem.textContent = t('panel.read_failed', { reason: keys.message });
      draw();
      return;
    }
    await Promise.all(keys.value.map(read));
    draw();
  })();
}
