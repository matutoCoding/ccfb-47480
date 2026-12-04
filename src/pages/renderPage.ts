import type { SimRequest } from '../core/types';
import { store } from '../state/store';
import { simClient } from '../state/simClientSingleton';
import { card, el, pageFrame, toast } from '../ui/dom';
import { FlightScene, type ViewMode } from '../three/FlightScene';
import type { ControlCommand } from '../core/types';

const DT = 1;
const MAX_DURATION = 3600;

export function renderRenderPage(root: HTMLElement): void {
  const { root: frame, body } = pageFrame(
    '火焰渲染与吊篮视角',
    '手写 GLSL：球皮受光 + 燃烧器 FBM 火焰；可沿预演航迹回放并切换第一人称吊篮视角',
  );
  root.append(frame);
  const s = store.get();
  const weather = s.weatherList.find((w) => w.id === s.selectedWeatherId) ?? s.weatherList[0];

  const viewportCard = card('三维视景');
  const host = el('div', { class: 'viewport' });
  viewportCard.append(host);
  body.append(viewportCard);

  let scene: FlightScene | null = null;
  const initScene = (): void => {
    scene?.dispose();
    scene = new FlightScene(host, s.site!);
    scene.onPlayEnd = () => {
      playBtn.textContent = '▶ 播放';
    };
  };
  initScene();

  // HUD
  const hud = el('div', { class: 'viewport-hud' },
    el('div', {}, `气象：${weather.label}`),
    el('div', { id: 'hud-time' }, '航迹时间：00:00 / 00:00'),
    el('div', { id: 'hud-state' }, '状态：未加载航迹'),
  );
  const viewBtns = el('div', { class: 'viewport-controls' });
  const orbitBtn = el('button', { class: 'btn btn-sm' }, '轨道视角') as HTMLButtonElement;
  const fpBtn = el('button', { class: 'btn btn-sm btn-secondary' }, '第一人称吊篮') as HTMLButtonElement;
  viewBtns.append(orbitBtn, fpBtn);
  host.append(hud, viewBtns);

  const setView = (mode: ViewMode): void => {
    scene?.setViewMode(mode);
    orbitBtn.className = `btn btn-sm ${mode === 'orbit' ? '' : 'btn-secondary'}`;
    fpBtn.className = `btn btn-sm ${mode === 'firstPerson' ? '' : 'btn-secondary'}`;
  };
  orbitBtn.addEventListener('click', () => setView('orbit'));
  fpBtn.addEventListener('click', () => setView('firstPerson'));

  // 推演 + 载入
  const ctlCard = card('航迹载入与回放控制');
  const burnInput = el('input', { class: 'input', type: 'number', value: '150', min: '10', max: '900', step: '10' }) as HTMLInputElement;
  const runBtn = el('button', { class: 'btn' }, '生成预演航迹并载入');
  ctlCard.append(
    el('div', { class: 'card-row' },
      el('label', { class: 'field' }, el('span', { class: 'field-label' }, '初始燃烧时长 (s)'), burnInput),
      runBtn,
    ),
  );

  const playBtn = el('button', { class: 'btn btn-secondary', disabled: 'true' }, '▶ 播放') as HTMLButtonElement;
  const speedSel = el('select', { class: 'input', style: 'width:120px' }) as HTMLSelectElement;
  for (const sp of [1, 2, 4, 8, 16]) {
    const o = el('option', { value: String(sp) }, `${sp}× 速度`);
    if (sp === 4) o.setAttribute('selected', 'true');
    speedSel.append(o);
  }
  const slider = el('input', { type: 'range', min: '0', max: '3600', step: '1', value: '0' }) as HTMLInputElement;
  const timeLine = el('div', { class: 'timeline-bar' }, playBtn, el('span', { id: 'tl-time' }, '00:00'), slider, speedSel);
  host.append(timeLine);

  let duration = 0;
  const fmtT = (sec: number): string => {
    const m = Math.floor(sec / 60);
    const ss = Math.round(sec % 60);
    return `${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  };
  let rafId = 0;
  let disposed = false;
  const tickHud = (): void => {
    if (disposed || !document.body.contains(host)) return;
    if (!scene) return;
    const t = scene.currentTime;
    slider.value = String(t);
    document.getElementById('tl-time')!.textContent = fmtT(t);
    document.getElementById('hud-time')!.textContent = `航迹时间：${fmtT(t)} / ${fmtT(duration)}`;
    rafId = requestAnimationFrame(tickHud);
  };
  tickHud();

  // 离开页面时释放 RAF 与 three.js 资源，避免访问已销毁 DOM
  const onLeave = (): void => {
    disposed = true;
    cancelAnimationFrame(rafId);
    scene?.dispose();
    scene = null;
  };
  const unsub = store.subscribe((st) => {
    if (st.page !== 'render') {
      onLeave();
      unsub();
    }
  });

  slider.addEventListener('input', () => {
    scene?.seek(Number(slider.value));
  });
  playBtn.addEventListener('click', () => {
    if (!scene || !duration) return;
    const playing = playBtn.textContent?.startsWith('⏸') ?? false;
    scene.setPlaying(!playing);
    playBtn.textContent = playing ? '▶ 播放' : '⏸ 暂停';
  });
  speedSel.addEventListener('change', () => scene?.setPlaySpeed(Number(speedSel.value)));

  runBtn.addEventListener('click', () => {
    const burn = Number(burnInput.value) || 150;
    const commands: ControlCommand[] = [
      { tStart: 0, tEnd: burn, burner: true, vent: false },
      { tStart: 1100, tEnd: 1135, burner: true, vent: false },
      { tStart: 2200, tEnd: 2230, burner: true, vent: false },
    ];
    const req: SimRequest = {
      balloon: s.balloon!,
      weather,
      terrain: s.site!.terrain,
      launch: s.site!.launch,
      noFlyZones: s.site!.noFlyZones,
      landingSites: s.site!.landingSites,
      dt: DT,
      maxDuration: MAX_DURATION,
      commands,
      stride: 5,
    };
    runBtn.disabled = true;
    simClient
      .simulate(req)
      .then((r) => {
        initScene();
        scene!.loadTrack(r);
        duration = scene!.duration;
        slider.max = String(duration);
        playBtn.disabled = false;
        document.getElementById('hud-state')!.textContent =
          `状态：已载入，${r.points.length} 个采样点，触地=${r.endReason === 'landed' || r.endReason === 'out-of-fuel'}`;
        toast('航迹已载入三维视景，可播放或切换第一人称', 'ok');
      })
      .catch((e) => toast(e instanceof Error ? e.message : String(e), 'error'))
      .finally(() => {
        runBtn.disabled = false;
      });
  });

  body.append(ctlCard);
  body.append(card(
    '渲染实现要点',
    el('div', { class: 'kv' },
      el('span', { class: 'k' }, '球皮材质'), el('span', {}, 'ShaderMaterial：太阳方向漫反射 + 拼块分色 + 菲涅耳边缘光 + 燃烧器对内表面的暖光渗透'),
      el('span', { class: 'k' }, '火焰材质'), el('span', {}, 'ShaderMaterial：4 阶 FBM 噪声扰动锥形 UV，温度色从根部白蓝过渡到尖端橙红，加法混合，uTime 驱动跳动'),
      el('span', { class: 'k' }, '第一人称'), el('span', {}, '相机置于吊篮世界坐标，按地速矢量注视前方，随航迹时间插值移动'),
      el('span', { class: 'k' }, '地形'), el('span', {}, '96×96 规则栅格 + 顶点色高程分级，禁落区红色半透明箱体，降落场圆盘分类着色'),
    ),
  ));
}
