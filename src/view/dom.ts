type Child = Node | string | null | undefined | false;
type Attributes = Record<string, string | boolean | ((event: Event) => void) | undefined>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attributes: Attributes = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  return build(document.createElement(tag), attributes, children);
}

// A Design System element: frontier-stack, frontier-row, frontier-empty and the rest.
export function ds(tag: `frontier-${string}`, attributes: Attributes = {}, ...children: (Child | Child[])[]): HTMLElement {
  return build(document.createElement(tag), attributes, children);
}

function build<E extends HTMLElement>(element: E, attributes: Attributes, children: (Child | Child[])[]): E {
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === false) continue;
    if (typeof value === 'function') element.addEventListener(name.replace(/^on/, '').toLowerCase(), value);
    else if (value === true) element.setAttribute(name, '');
    else element.setAttribute(name, value);
  }
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    element.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return element;
}

// What a control says in the Surface's info bar: its name, then what it does, in one sentence.
export function info(title: string, description: string): Record<string, string> {
  return { 'data-info-title': title, 'data-info': description };
}

export function style(css: string): HTMLStyleElement {
  return h('style', {}, css);
}

// Icons drawn on a 24-unit grid; the Design System sizes and strokes an svg with no width or height of its own.
export const paths = {
  play: 'M7 5v14l11-7z',
  stop: 'M7 7h10v10H7z',
  clear: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  wave: 'M3 12h2M7 8v8M11 5v14M15 9v6M19 11v2',
} as const;

export function icon(name: keyof typeof paths): SVGSVGElement {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS(namespace, 'path');
  shape.setAttribute('d', paths[name]);
  svg.append(shape);
  return svg;
}
