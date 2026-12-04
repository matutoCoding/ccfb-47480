import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { NoFlyZone, SiteData } from '../core/types';
import { store } from '../state/store';
import { card, el, fmt, pageFrame, readUploadedJson, toast } from '../ui/dom';
import { terrainHalfSize, terrainHeightAt } from '../core/terrain';
import {
  buildLandingSite,
  buildLaunchMarker,
  buildLights,
  buildNoFlyZone,
  buildTerrainMesh,
} from '../three/sceneBuilder';

function mountPreview(container: HTMLElement, site: SiteData): () => void {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  const width = container.clientWidth || 700;
  const height = 380;
  renderer.setSize(width, height);
  container.append(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xbfd8ef);
  scene.add(buildLights());
  scene.add(buildTerrainMesh(site.terrain));
  for (const z of site.noFlyZones) scene.add(buildNoFlyZone(z, site.terrain));
  for (const l of site.landingSites) {
    scene.add(buildLandingSite(l, terrainHeightAt(site.terrain, l.position.x, l.position.y)));
  }
  scene.add(buildLaunchMarker(site.launch.position, terrainHeightAt(site.terrain, site.launch.position.x, site.launch.position.y)));

  const cam = new THREE.PerspectiveCamera(55, width / height, 1, 30000);
  cam.position.set(-3400, 2600, 3600);
  const controls = new OrbitControls(cam, renderer.domElement);
  controls.enableDamping = true;
  let raf = 0;
  const loop = (): void => {
    raf = requestAnimationFrame(loop);
    controls.update();
    renderer.render(scene, cam);
  };
  loop();
  return () => {
    cancelAnimationFrame(raf);
    controls.dispose();
    renderer.dispose();
    renderer.domElement.remove();
  };
}

export function renderSitePage(root: HTMLElement): void {
  const { root: frame, body } = pageFrame('场地管理', '演示场地按确定性噪声生成；支持导入导出场地包，编辑禁落区与起飞点');
  root.append(frame);
  const site = store.get().site!;
  const half = terrainHalfSize(site.terrain);

  // 三维预览
  const previewHost = el('div', { style: 'height:380px;border-radius:12px;overflow:hidden;border:1px solid var(--border)' });
  const previewCard = card('场地三维预览（可旋转缩放）', previewHost);
  body.append(previewCard);
  let disposePreview = mountPreview(previewHost, site);

  // 场地概况
  const heights = Array.from(site.terrain.heights);
  const hMin = Math.min(...heights);
  const hMax = Math.max(...heights);
  const overview = card(
    '地形概况',
    el('div', { class: 'kv' },
      el('span', { class: 'k' }, '场地名称'), el('span', {}, site.name),
      el('span', { class: 'k' }, '格网规模'), el('span', {}, `${site.terrain.n}×${site.terrain.n} 点，格距 ${site.terrain.spacing} m`),
      el('span', { class: 'k' }, '覆盖范围'), el('span', {}, `${fmt(half * 2 / 1000, 1)} km × ${fmt(half * 2 / 1000, 1)} km`),
      el('span', { class: 'k' }, '高程区间'), el('span', {}, `${fmt(hMin, 1)} m ~ ${fmt(hMax, 1)} m`),
      el('span', { class: 'k' }, '起飞点'), el('span', {}, `${site.launch.name} @ (${site.launch.position.x}, ${site.launch.position.y})`),
    ),
  );
  body.append(overview);

  // 禁落区表
  const zoneRows = (zones: NoFlyZone[]): HTMLElement => {
    const wrap = el('div', { class: 'table-wrap' });
    const table = el('table', { class: 'data' });
    table.innerHTML = `<thead><tr><th>名称</th><th>X 范围 (m)</th><th>Y 范围 (m)</th><th>操作</th></tr></thead>`;
    const tb = el('tbody');
    for (const z of zones) {
      const tr = el('tr');
      tr.append(
        el('td', {}, el('span', { class: 'tag tag-danger' }, z.name)),
        el('td', {}, `${z.minX} ~ ${z.maxX}`),
        el('td', {}, `${z.minY} ~ ${z.maxY}`),
      );
      const td = el('td');
      const del = el('button', { class: 'btn btn-sm btn-danger' }, '删除');
      del.addEventListener('click', () => {
        const cur = store.get().site!;
        store.setSite({ ...cur, noFlyZones: cur.noFlyZones.filter((x) => x.id !== z.id) });
        toast(`已删除禁落区 ${z.name}`, 'info');
        rerender();
      });
      td.append(del);
      tr.append(td);
      tb.append(tr);
    }
    table.append(tb);
    wrap.append(table);
    return wrap;
  };

  const addZoneForm = (): HTMLElement => {
    const ids = ['nz-name', 'nz-x0', 'nz-x1', 'nz-y0', 'nz-y1'];
    const box = el('div', { class: 'card-row' });
    const nameI = el('input', { class: 'input', placeholder: '禁落区名称', id: ids[0] }) as HTMLInputElement;
    const x0 = el('input', { class: 'input', type: 'number', placeholder: 'minX', id: ids[1] }) as HTMLInputElement;
    const x1 = el('input', { class: 'input', type: 'number', placeholder: 'maxX', id: ids[2] }) as HTMLInputElement;
    const y0 = el('input', { class: 'input', type: 'number', placeholder: 'minY', id: ids[3] }) as HTMLInputElement;
    const y1 = el('input', { class: 'input', type: 'number', placeholder: 'maxY', id: ids[4] }) as HTMLInputElement;
    const add = el('button', { class: 'btn' }, '添加禁落区');
    add.addEventListener('click', () => {
      const cur = store.get().site!;
      const nz: NoFlyZone = {
        id: `nfz-${cur.noFlyZones.length + 1}-${Math.round(Number(x0.value) || 0)}`,
        name: nameI.value || '自定义禁落区',
        minX: Math.min(Number(x0.value), Number(x1.value)),
        maxX: Math.max(Number(x0.value), Number(x1.value)),
        minY: Math.min(Number(y0.value), Number(y1.value)),
        maxY: Math.max(Number(y0.value), Number(y1.value)),
      };
      if (![nz.minX, nz.maxX, nz.minY, nz.maxY].every(Number.isFinite)) {
        toast('请填写完整坐标', 'error');
        return;
      }
      store.setSite({ ...cur, noFlyZones: [...cur.noFlyZones, nz] });
      toast('禁落区已添加', 'ok');
      rerender();
    });
    box.append(nameI, x0, x1, y0, y1, add);
    return box;
  };

  const zoneCard = card('禁落区（红色箱体）', zoneRows(site.noFlyZones), el('div', { style: 'height:12px' }), addZoneForm());
  body.append(zoneCard);

  // 降落场表
  const siteCard = card(
    '候选降落场',
    (() => {
      const wrap = el('div', { class: 'table-wrap' });
      const table = el('table', { class: 'data' });
      table.innerHTML = `<thead><tr><th>名称</th><th>类型</th><th>坐标 (m)</th><th>半径</th><th>备注</th><th>当地高程</th></tr></thead>`;
      const tb = el('tbody');
      for (const l of site.landingSites) {
        const tr = el('tr');
        tr.append(
          el('td', {}, l.name),
          el('td', {}, el('span', { class: `tag tag-${l.kind}` }, l.kind === 'grass' ? '草地' : l.kind === 'farmland' ? '农田(赔)' : '硬地')),
          el('td', {}, `(${l.position.x}, ${l.position.y})`),
          el('td', {}, `${l.radius} m`),
          el('td', {}, l.note),
          el('td', {}, `${fmt(terrainHeightAt(site.terrain, l.position.x, l.position.y), 1)} m`),
        );
        tb.append(tr);
      }
      table.append(tb);
      wrap.append(table);
      return wrap;
    })(),
  );
  body.append(siteCard);

  // 导入导出
  const ioRow = el('div', { class: 'btn-row' });
  const exportBtn = el('button', { class: 'btn btn-secondary' }, '导出场地包 JSON');
  exportBtn.addEventListener('click', () => {
    const data = {
      ...store.get().site!,
      terrain: { ...store.get().site!.terrain, heights: Array.from(store.get().site!.terrain.heights) },
    };
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = el('a', { href: URL.createObjectURL(blob), download: 'site-data.json' });
    a.click();
    URL.revokeObjectURL(a.getAttribute('href')!);
  });
  const importLabel = el('label', { class: 'btn btn-secondary', style: 'cursor:pointer' }, '导入场地包');
  const file = el('input', { type: 'file', accept: 'application/json', style: 'display:none' }) as HTMLInputElement;
  file.addEventListener('change', () => {
    const f = file.files?.[0];
    if (!f) return;
    readUploadedJson(f)
      .then((raw) => {
        const parsed = raw as SiteData & { terrain: { heights: number[] | Float32Array } };
        parsed.terrain.heights = new Float32Array(parsed.terrain.heights);
        store.setSite(parsed);
        toast('场地包已导入', 'ok');
        rerender();
      })
      .catch(() => toast('场地包解析失败', 'error'));
  });
  importLabel.append(file);
  ioRow.append(exportBtn, importLabel);
  body.append(card('场地数据交换', ioRow));

  function rerender(): void {
    disposePreview();
    root.innerHTML = '';
    renderSitePage(root);
  }
}
