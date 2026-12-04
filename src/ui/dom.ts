/** 轻量 DOM 构造工具，避免引入框架 */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: Array<Node | string>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) {
    node.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return node;
}

export function pageFrame(title: string, subtitle: string): { root: HTMLElement; body: HTMLElement } {
  const root = el('div', { class: 'page' });
  root.append(
    el('header', { class: 'page-head' }, el('h1', {}, title), el('p', { class: 'muted' }, subtitle)),
  );
  const body = el('div', { class: 'page-body' });
  root.append(body);
  return { root, body };
}

export function card(title: string, ...children: Array<Node | string>): HTMLElement {
  return el('section', { class: 'card' }, el('h2', {}, title), ...children);
}

export interface FieldDef<T> {
  key: keyof T;
  label: string;
  unit?: string;
  step?: number;
  min?: number;
  max?: number;
  hint?: string;
}

/** 根据字段定义生成数字表单，onChange 回传整对象补丁 */
export function numberForm<T extends object>(
  fields: Array<FieldDef<T>>,
  values: T,
  onChange: (patch: Partial<T>) => void,
): HTMLElement {
  const form = el('div', { class: 'form-grid' });
  for (const f of fields) {
    const wrap = el('label', { class: 'field' });
    wrap.append(
      el('span', { class: 'field-label' }, f.label + (f.unit ? ` (${f.unit})` : '')),
    );
    const input = el('input', {
      type: 'number',
      class: 'input',
      step: String(f.step ?? 1),
      ...(f.min != null ? { min: String(f.min) } : {}),
      ...(f.max != null ? { max: String(f.max) } : {}),
      value: String(values[f.key] as unknown as number),
    }) as HTMLInputElement;
    input.addEventListener('change', () => {
      const v = Number(input.value);
      if (Number.isFinite(v)) onChange({ [f.key]: v } as Partial<T>);
    });
    wrap.append(input);
    if (f.hint) wrap.append(el('span', { class: 'field-hint' }, f.hint));
    form.append(wrap);
  }
  return form;
}

export function toast(message: string, kind: 'info' | 'error' | 'ok' = 'info'): void {
  const t = el('div', { class: `toast toast-${kind}` }, message);
  document.body.append(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => {
    t.classList.remove('show');
    setTimeout(() => t.remove(), 300);
  }, 3200);
}

export function fmt(n: number, digits = 1): string {
  if (!Number.isFinite(n)) return '—';
  return n.toFixed(digits);
}

export function downloadJson(filename: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, replacer, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** JSON 序列化支持 TypedArray */
function replacer(_key: string, value: unknown): unknown {
  if (value instanceof Float32Array) return { __float32: Array.from(value) };
  return value;
}

export function readUploadedJson(file: File): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        resolve(JSON.parse(String(reader.result)));
      } catch (e) {
        reject(e);
      }
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsText(file);
  });
}
