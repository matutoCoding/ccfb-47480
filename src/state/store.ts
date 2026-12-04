/**
 * 应用状态中心：单例 store + 发布订阅 + 防抖落盘 IndexedDB。
 * 页面组件订阅切片，操作走显式 action，便于追踪与回放。
 */
import type {
  BalloonSpec,
  FlightLog,
  PersistedState,
  SiteData,
  WeatherProfile,
} from '../core/types';
import { DEFAULT_BALLOON, generateSite, generateWeatherMonth } from '../core/defaultData';
import { storage } from '../db/storage';

export type PageId =
  | 'balloon'
  | 'site'
  | 'weather'
  | 'simulate'
  | 'render'
  | 'landing'
  | 'logs';

export interface AppState extends PersistedState {
  page: PageId;
  selectedLogId: string | null;
  /** 最近一次推演耗时 ms（用于 5 秒性能指标展示） */
  lastSimMs: number | null;
}

type Listener = (s: AppState) => void;

const listeners = new Set<Listener>();
let state: AppState;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function defaultState(): AppState {
  const weatherList = generateWeatherMonth();
  return {
    page: 'balloon',
    balloon: { ...DEFAULT_BALLOON },
    site: generateSite(),
    weatherList,
    selectedWeatherId: weatherList[0].id,
    logs: [],
    selectedLogId: null,
    lastSimMs: null,
  };
}

export const store = {
  get(): AppState {
    return state;
  },

  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },

  init(loaded: Partial<PersistedState> | undefined): void {
    const d = defaultState();
    state = {
      ...d,
      ...loaded,
      // 嵌套对象在缺失时回退内置数据
      balloon: loaded?.balloon ?? d.balloon,
      site: loaded?.site ?? d.site,
      weatherList: loaded?.weatherList?.length ? loaded.weatherList : d.weatherList,
      selectedWeatherId: loaded?.selectedWeatherId ?? d.selectedWeatherId,
      logs: loaded?.logs ?? [],
      page: 'balloon',
      selectedLogId: null,
      lastSimMs: null,
    };
    emit();
  },

  set(patch: Partial<AppState>): void {
    state = { ...state, ...patch };
    emit();
    scheduleSave();
  },

  updateBalloon(patch: Partial<BalloonSpec>): void {
    if (!state.balloon) return;
    this.set({ balloon: { ...state.balloon, ...patch } });
  },

  setSite(site: SiteData): void {
    this.set({ site });
  },

  setWeatherList(list: WeatherProfile[], selectedId?: string): void {
    this.set({
      weatherList: list,
      selectedWeatherId: selectedId ?? list[0]?.id ?? null,
    });
  },

  selectWeather(id: string): void {
    this.set({ selectedWeatherId: id });
  },

  addLog(log: FlightLog): void {
    const others = state.logs.filter((l) => l.id !== log.id);
    this.set({ logs: [log, ...others].slice(0, 100), selectedLogId: log.id });
  },

  deleteLog(id: string): void {
    this.set({
      logs: state.logs.filter((l) => l.id !== id),
      selectedLogId: state.selectedLogId === id ? null : state.selectedLogId,
    });
  },

  resetAll(): void {
    void storage.clear();
    state = defaultState();
    emit();
  },
};

function emit(): void {
  for (const fn of listeners) fn(state);
}

function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const { page: _p, selectedLogId: _l, lastSimMs: _m, ...persist } = state;
    void storage.save(persist);
  }, 400);
}
