import './styles.css';
import { store, type PageId } from './state/store';
import { storage } from './db/storage';
import { renderBalloonPage } from './pages/balloonPage';
import { renderSitePage } from './pages/sitePage';
import { renderWeatherPage } from './pages/weatherPage';
import { renderSimulatePage } from './pages/simulatePage';
import { renderRenderPage } from './pages/renderPage';
import { renderLandingPage } from './pages/landingPage';
import { renderLogsPage } from './pages/logsPage';

const NAV: Array<{ id: PageId; label: string; icon: string }> = [
  { id: 'balloon', label: '球体', icon: '🎈' },
  { id: 'site', label: '场地', icon: '🏔️' },
  { id: 'weather', label: '气象', icon: '🌬️' },
  { id: 'simulate', label: '航迹预演', icon: '🧭' },
  { id: 'render', label: '火焰与视角', icon: '🔥' },
  { id: 'landing', label: '降落场', icon: '🪂' },
  { id: 'logs', label: '飞行日志', icon: '📒' },
];

const RENDERERS: Record<PageId, (root: HTMLElement) => void> = {
  balloon: renderBalloonPage,
  site: renderSitePage,
  weather: renderWeatherPage,
  simulate: renderSimulatePage,
  render: renderRenderPage,
  landing: renderLandingPage,
  logs: renderLogsPage,
};

let currentPage: PageId | null = null;
let pageRoot: HTMLElement | null = null;

function renderShell(): void {
  const app = document.getElementById('app')!;
  const s = store.get();
  app.innerHTML = `
    <aside class="sidebar">
      <div class="brand">
        <div class="brand-title">热气球飞行规划</div>
        <div class="brand-sub">航迹预演 · 降落场推荐</div>
      </div>
      <nav class="nav">
        ${NAV.map(
          (n) => `
          <button class="nav-item ${s.page === n.id ? 'active' : ''}" data-page="${n.id}">
            <span class="nav-icon">${n.icon}</span><span>${n.label}</span>
          </button>`,
        ).join('')}
      </nav>
      <div class="sidebar-foot">
        <div class="perf-badge" id="perf-badge">${
          s.lastSimMs == null ? '尚未推演' : `上次推演 ${s.lastSimMs.toFixed(0)} ms`
        }</div>
        <button class="btn btn-ghost" id="btn-reset">恢复内置演示数据</button>
      </div>
    </aside>
    <main class="main" id="page-root"></main>
  `;

  app.querySelectorAll<HTMLButtonElement>('[data-page]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.set({ page: btn.dataset.page as PageId });
    });
  });
  document.getElementById('btn-reset')!.addEventListener('click', () => {
    if (confirm('确定清空 IndexedDB 并恢复内置场地/气象/球体参数？')) {
      store.resetAll();
    }
  });

  pageRoot = document.getElementById('page-root')!;
  mountPage(s.page);
}

function mountPage(page: PageId): void {
  currentPage = page;
  if (!pageRoot) return;
  pageRoot.innerHTML = '';
  RENDERERS[page](pageRoot);
}

function main(): void {
  storage
    .load()
    .then((loaded) => {
      store.init(loaded ?? {});
      renderShell();
      store.subscribe((s) => {
        const badge = document.getElementById('perf-badge');
        if (badge) badge.textContent = s.lastSimMs == null ? '尚未推演' : `上次推演 ${s.lastSimMs.toFixed(0)} ms`;
        if (s.page !== currentPage) {
          renderShell();
        }
      });
    })
    .catch((err) => {
      document.getElementById('app')!.innerHTML =
        `<div class="boot-splash error">初始化失败：${String(err)}</div>`;
    });
}

main();
