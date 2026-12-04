import type { ControlCommand } from '../core/types';
import { el } from '../ui/dom';

/**
 * 燃烧器/排气指令时间轴编辑器。
 * 指令以区间条展示，点击“燃烧器/排气”按钮在当前时刻打标记（成对生成区间），
 * 输出规范化（按 tStart 排序、合并重叠同类型区间）后的指令数组。
 */
export class CommandEditor {
  readonly element: HTMLElement;
  private commands: ControlCommand[];
  private duration: number;
  private cursor: number;
  private onChange: (cmds: ControlCommand[]) => void;
  private cursorLabel: HTMLSpanElement;

  constructor(
    initial: ControlCommand[],
    duration: number,
    onChange: (cmds: ControlCommand[]) => void,
  ) {
    this.commands = initial.map((c) => ({ ...c }));
    this.duration = duration;
    this.cursor = 0;
    this.onChange = onChange;
    this.element = el('div', { class: 'cmd-editor' });
    this.cursorLabel = el('span', { class: 'tag tag-info' }, '光标 00:00');
    this.render();
  }

  get value(): ControlCommand[] {
    return this.commands.map((c) => ({ ...c }));
  }

  private emit(): void {
    this.onChange(this.value);
  }

  private toggle(kind: 'burner' | 'vent'): void {
    const t = this.cursor;
    const existing = this.commands.find((c) => t >= c.tStart && t < c.tEnd);
    if (existing && existing[kind]) {
      // 在 t 处切分并关闭该类型
      const next = this.commands.flatMap((c): ControlCommand[] => {
        if (c !== existing) return [c];
        const out: ControlCommand[] = [];
        if (c.tStart < t) out.push({ ...c, tEnd: t, [kind]: false });
        if (t < c.tEnd) out.push({ ...c, tStart: t, [kind]: false });
        return out;
      });
      this.commands = normalize(next).filter((c) => c.burner || c.vent);
    } else {
      // 开启一个 60s 区间（与相邻区间合并由 normalize 处理）
      const cmd: ControlCommand = {
        tStart: t,
        tEnd: Math.min(this.duration, t + 60),
        burner: kind === 'burner',
        vent: kind === 'vent',
      };
      this.commands = normalize([...this.commands, cmd]);
    }
    this.render();
    this.emit();
  }

  private render(): void {
    const host = this.element;
    host.innerHTML = '';
    const head = el('div', { class: 'btn-row' },
      this.cursorLabel,
      button('🔥 燃烧器 开/关', () => this.toggle('burner')),
      button('💨 排气阀 开/关', () => this.toggle('vent')),
      button('清空指令', () => {
        this.commands = [];
        this.render();
        this.emit();
      }, 'btn-secondary'),
    );
    host.append(head);

    const track = el('div', { class: 'cmd-track' });
    const pct = (t: number): string => `${(t / this.duration) * 100}%`;
    for (const c of this.commands) {
      const bar = el('div', {
        class: `cmd-bar ${c.burner ? 'cmd-burn' : 'cmd-vent'}`,
        style: `left:${pct(c.tStart)};width:${pct(c.tEnd - c.tStart)}`,
      });
      bar.title = `${c.burner ? '燃烧器' : '排气阀'} ${fmtTime(c.tStart)}–${fmtTime(c.tEnd)}`;
      const del = el('button', { class: 'cmd-del' }, '×');
      del.addEventListener('click', () => {
        this.commands = this.commands.filter((x) => x !== c);
        this.render();
        this.emit();
      });
      bar.append(del);
      track.append(bar);
    }
    const cursorLine = el('div', { class: 'cmd-cursor', style: `left:${pct(this.cursor)}` });
    track.append(cursorLine);
    host.append(track);

    const range = el('input', { type: 'range', min: '0', max: String(this.duration), step: '5', value: String(this.cursor) }) as HTMLInputElement;
    range.addEventListener('input', () => {
      this.cursor = Number(range.value);
      this.cursorLabel.textContent = `光标 ${fmtTime(this.cursor)}`;
      cursorLine.style.left = pct(this.cursor);
    });
    host.append(range);

    const summary = el('div', { class: 'field-hint', style: 'margin-top:6px' },
      `共 ${this.commands.length} 段指令 · 燃烧 ${sumKind(this.commands, 'burner')}s · 排气 ${sumKind(this.commands, 'vent')}s`,
    );
    host.append(summary);
  }
}

function button(text: string, fn: () => void, cls = 'btn btn-sm'): HTMLButtonElement {
  const b = el('button', { class: cls }, text);
  b.addEventListener('click', fn);
  return b;
}

function sumKind(cmds: ControlCommand[], kind: 'burner' | 'vent'): number {
  return cmds.filter((c) => c[kind]).reduce((a, c) => a + (c.tEnd - c.tStart), 0);
}

function fmtTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/** 排序、钳制并合并重叠/相邻的同状态区间 */
export function normalize(cmds: ControlCommand[]): ControlCommand[] {
  const sorted = cmds
    .map((c) => ({ ...c, tStart: Math.max(0, c.tStart), tEnd: c.tEnd }))
    .sort((a, b) => a.tStart - b.tStart);
  const out: ControlCommand[] = [];
  for (const c of sorted) {
    const last = out[out.length - 1];
    if (last && c.tStart <= last.tEnd && c.burner === last.burner && c.vent === last.vent) {
      last.tEnd = Math.max(last.tEnd, c.tEnd);
    } else {
      out.push({ ...c });
    }
  }
  return out.filter((c) => c.tEnd > c.tStart);
}
