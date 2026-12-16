// Speech's own CSS: only the arrangement of its two views, written with the Design System's tokens. The view frame
// already holds the tokens, the stylesheet and the frontier-* elements, which draw every control, table and badge.
export const css = `
html, body { block-size: 100%; margin: 0; }

/* The configuration view: the settings beside the sample, which stays in sight as they scroll; one column where it is narrow. */
.configuration { display: grid; grid-template-columns: minmax(0, 3fr) minmax(0, 2fr); gap: var(--frontier-space-6); align-items: start; padding: var(--frontier-space-5); }
.settings h1 { font-size: var(--frontier-font-size-heading-3); margin: 0; }
.settings h2 { font-size: var(--frontier-font-size-heading-4); margin: 0; }
.settings .lead { color: var(--frontier-color-text-muted); }
.settings .models { display: grid; gap: var(--frontier-space-2); }
.settings .models > * { margin: 0; }
.settings label.model { inline-size: auto; align-items: flex-start; padding: var(--frontier-space-2) var(--frontier-space-3); border-radius: var(--frontier-radius-medium); background: var(--frontier-color-surface-sunken); }
.settings label.model:has(input:checked) { background: var(--frontier-color-selected); }
.settings label.model input { margin-block-start: 0.2em; }
.settings .model-text { display: grid; gap: 2px; }
.settings .model-text strong { font-weight: 600; }
.settings .model-text small { color: var(--frontier-color-text-muted); }
.settings .readiness { list-style: none; margin: var(--frontier-space-3) 0 0; padding: 0; display: grid; gap: var(--frontier-space-1); font-size: var(--frontier-font-size-small); color: var(--frontier-color-text-muted); font-variant-numeric: tabular-nums; }
.settings .readiness li[data-ready="false"] { color: var(--frontier-color-text); }
.settings .speed { display: grid; gap: var(--frontier-space-1); }
.settings .speed-head { display: flex; justify-content: space-between; align-items: baseline; }
.settings label > small { display: block; font-weight: 400; color: var(--frontier-color-text-muted); font-size: var(--frontier-font-size-small); }
.settings input[type="number"] { max-inline-size: 8rem; }
.settings .buttons { display: flex; flex-wrap: wrap; gap: var(--frontier-space-2); }
.settings .status:empty, .settings .sample-status:empty { display: none; }
.sample { position: sticky; inset-block-start: var(--frontier-space-5); display: grid; gap: var(--frontier-space-3); padding: var(--frontier-space-4); border-radius: var(--frontier-radius-large); background: var(--frontier-color-surface); box-shadow: var(--frontier-shadow-raised); }
.sample > * { margin: 0; min-inline-size: 0; }
.sample .buttons { align-items: center; justify-content: space-between; }
.sample .voice { display: flex; align-items: center; gap: 3px; block-size: 2rem; }
.sample .voice i { inline-size: 4px; block-size: 100%; border-radius: 2px; background: var(--frontier-color-primary); transform: scaleY(calc(0.12 + 0.88 * var(--level, 0))); }
@media (prefers-reduced-motion: reduce) { .sample .voice { display: none; } }
.sample textarea { inline-size: 100%; box-sizing: border-box; resize: vertical; }
@media (max-width: 720px) {
  .configuration { grid-template-columns: minmax(0, 1fr); }
  .sample { position: static; }
}

/* The Speech activity panel: each worker's log, newest at the bottom. */
body:has(.activity) { overflow: hidden; background: var(--frontier-color-surface-sunken); }
.activity { block-size: 100vh; display: flex; flex-direction: column; }
.activity h1 { font-size: var(--frontier-font-size-heading-3); margin: 0; }
.activity .problem { margin: 0; padding: var(--frontier-space-2) var(--frontier-space-3); font-size: var(--frontier-font-size-small); }
.activity .problem:empty { display: none; }
.log { flex: 1; min-block-size: 0; overflow: auto; padding: 0 var(--frontier-space-3) var(--frontier-space-3); }
.workers { display: grid; gap: var(--frontier-space-5); }
.worker-head { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: var(--frontier-space-2); align-items: start; margin-block-end: var(--frontier-space-2); }
.worker-head h2 { margin: 0; font-size: var(--frontier-font-size-body); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.worker-head .summary { margin: 0; font-size: var(--frontier-font-size-small); color: var(--frontier-color-text-muted); }
.worker-head .summary[data-tone] { color: var(--frontier-tone); }
.worker table { table-layout: auto; }
.worker th { text-align: start; position: sticky; inset-block-start: 0; background: var(--frontier-color-surface-sunken); }
.worker td { vertical-align: top; padding-block: 2px; }
.worker td.when, .worker td.ms { white-space: nowrap; font-variant-numeric: tabular-nums; color: var(--frontier-color-text-muted); }
.worker td.ms { text-align: end; }
.worker td.kind { white-space: nowrap; font-family: var(--frontier-font-code); font-size: var(--frontier-font-size-caption); }
.worker td.detail { overflow-wrap: anywhere; }
.worker tr[data-kind="opened"] td { padding-block-start: var(--frontier-space-3); font-weight: 600; }
.worker tr[data-tone] td { color: var(--frontier-tone); font-weight: 600; }
.none { margin: 0; color: var(--frontier-color-text-muted); font-size: var(--frontier-font-size-small); }
`;
