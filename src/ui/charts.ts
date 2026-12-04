/** 纯 SVG 图表：高度/下沉率/球温剖面 + 平面航迹地图，无第三方依赖 */
import type { FlightLog, SimPoint, SimResult, SiteData } from '../core/types';
import type { SimEndReason } from '../core/types';
import { el } from './dom';
import { terrainHalfSize } from '../core/terrain';

const END_TEXT: Record<SimEndReason, string> = {
  landed: '正常触地',
  'max-duration': '达到推演上限仍在空中',
  'out-of-fuel': '燃料耗尽后落地',
  'terrain-bounds': '飞出地形边界',
};

export function endReasonText(r: SimEndReason): string {
  return END_TEXT[r];
}

interface Series {
  label: string;
  color: string;
  value: (p: SimPoint) => number;
  unit: string;
}

const SERIES: Series[] = [
  { label: '离地高度', color: '#4f9cf9', value: (p) => p.z, unit: 'm' },
  { label: '垂直速度', color: '#ffb020', value: (p) => p.vz, unit: 'm/s' },
  { label: '球内气温', color: '#f0643d', value: (p) => p.internalTemp - 273.15, unit: '°C' },
];

export function profileChart(r: SimResult, actual?: SimResult): HTMLElement {
  const wrap = el('div', { class: 'grid-3' });
  const W = 380;
  const H = 230;
  const PAD = 42;
  for (const s of SERIES) {
    const card0 = el('div', { style: 'background:var(--panel-2);border:1px solid var(--border);border-radius:10px;padding:10px' });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', 'mini-chart');
    const vals = r.points.map(s.value);
    const vMin = Math.min(...vals, 0);
    const vMax = Math.max(...vals);
    const tMax = r.points[r.points.length - 1].t || 1;
    const x = (t: number): number => PAD + (t / tMax) * (W - PAD - 8);
    const y = (v: number): number => H - PAD - ((v - vMin) / Math.max(1e-6, vMax - vMin)) * (H - PAD - 26);
    const pts = r.points.map((p) => `${x(p.t)},${y(s.value(p))}`).join(' ');
    svg.innerHTML = `
      <text x="${PAD}" y="16" fill="#cfe0f5" font-size="12">${s.label} (${s.unit})</text>
      <text x="${W - 86}" y="16" fill="#93a4b8" font-size="11">max ${vMax.toFixed(1)} / min ${vMin.toFixed(1)}</text>
      <line x1="${PAD}" y1="${H - PAD}" x2="${W - 8}" y2="${H - PAD}" stroke="#2b3b52"/>
      <line x1="${PAD}" y1="22" x2="${PAD}" y2="${H - PAD}" stroke="#2b3b52"/>
      <polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="2.2"/>
    `;
    if (actual) {
      const apts = actual.points.map((p) => `${x(Math.min(p.t, tMax))},${y(s.value(p))}`).join(' ');
      const pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
      pl.setAttribute('points', apts);
      pl.setAttribute('fill', 'none');
      pl.setAttribute('stroke', '#d81b60');
      pl.setAttribute('stroke-width', '1.8');
      pl.setAttribute('stroke-dasharray', '5 4');
      svg.append(pl);
    }
    card0.append(svg);
    wrap.append(card0);
  }
  return wrap;
}

/** 平面航迹图：地形范围 + 禁落区 + 降落场 + 航迹 */
export function trackMapSvg(r: SimResult, site: SiteData, actual?: SimResult): SVGSVGElement {
  const half = terrainHalfSize(site.terrain);
  const W = 760;
  const H = 620;
  const scale = Math.min((W - 60) / (half * 2), (H - 60) / (half * 2));
  const ox = W / 2;
  const oy = H / 2;
  const X = (x: number): number => ox + x * scale;
  const Y = (y: number): number => oy - y * scale;

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('class', 'mini-chart');
  svg.innerHTML = `<rect x="0" y="0" width="${W}" height="${H}" fill="#101a27" rx="10"/>`;

  for (const z of site.noFlyZones) {
    const rct = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rct.setAttribute('x', String(X(z.minX)));
    rct.setAttribute('y', String(Y(z.maxY)));
    rct.setAttribute('width', String((z.maxX - z.minX) * scale));
    rct.setAttribute('height', String((z.maxY - z.minY) * scale));
    rct.setAttribute('fill', 'rgba(229,72,77,0.22)');
    rct.setAttribute('stroke', '#e5484d');
    svg.append(rct);
    const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    txt.setAttribute('x', String(X((z.minX + z.maxX) / 2)));
    txt.setAttribute('y', String(Y(z.maxY) + 14));
    txt.setAttribute('fill', '#ff9498');
    txt.setAttribute('font-size', '11');
    txt.setAttribute('text-anchor', 'middle');
    txt.textContent = z.name;
    svg.append(txt);
  }

  for (const l of site.landingSites) {
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('cx', String(X(l.position.x)));
    c.setAttribute('cy', String(Y(l.position.y)));
    c.setAttribute('r', String(l.radius * scale));
    c.setAttribute('fill', l.kind === 'grass' ? 'rgba(76,175,80,0.3)' : l.kind === 'farmland' ? 'rgba(201,162,39,0.3)' : 'rgba(158,158,158,0.3)');
    c.setAttribute('stroke', '#cfe0f5');
    svg.append(c);
    const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    txt.setAttribute('x', String(X(l.position.x)));
    txt.setAttribute('y', String(Y(l.position.y) - l.radius * scale - 4));
    txt.setAttribute('fill', '#cfe0f5');
    txt.setAttribute('font-size', '10');
    txt.setAttribute('text-anchor', 'middle');
    txt.textContent = l.name;
    svg.append(txt);
  }

  const addTrack = (res: SimResult, color: string, dash = ''): void => {
    const pl = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
    pl.setAttribute('points', res.points.map((p) => `${X(p.x)},${Y(p.y)}`).join(' '));
    pl.setAttribute('fill', 'none');
    pl.setAttribute('stroke', color);
    pl.setAttribute('stroke-width', '2.4');
    if (dash) pl.setAttribute('stroke-dasharray', dash);
    svg.append(pl);
  };
  addTrack(r, '#4f9cf9');
  if (actual) addTrack(actual, '#d81b60', '6 4');

  const start = r.points[0];
  const end = r.endPosition;
  const dot = (px: number, py: number, color: number | string, label: string): void => {
    const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    c.setAttribute('cx', String(px));
    c.setAttribute('cy', String(py));
    c.setAttribute('r', '6');
    c.setAttribute('fill', String(color));
    svg.append(c);
    const t = document.createElementNS('http://www.w3.org/2000/svg', 'text');
    t.setAttribute('x', String(px + 9));
    t.setAttribute('y', String(py - 7));
    t.setAttribute('fill', '#e6edf5');
    t.setAttribute('font-size', '11');
    t.textContent = label;
    svg.append(t);
  };
  dot(X(start.x), Y(start.y), '#3fb950', '起飞');
  dot(X(end.x), Y(end.y), r.inNoFlyZone ? '#e5484d' : '#ffb020', '落点');
  return svg;
}

export function logComparisonSvg(log: FlightLog, site: SiteData): SVGSVGElement {
  return trackMapSvg(log.planned, site, log.actual);
}
