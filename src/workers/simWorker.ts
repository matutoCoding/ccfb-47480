/**
 * 航迹推算 Web Worker（模块 Worker，Vite ES 格式）。
 * 主线程不接触积分循环；所有请求带 requestId，结果原样回传，顺序无关也能配对。
 */
import type { LandingPlan, SimRequest, SimResult } from '../core/types';
import { runSimulation } from '../core/physics';
import { planLandings } from '../core/planner';

export type WorkerRequest =
  | ({ kind: 'simulate'; requestId: number } & SimRequest)
  | {
      kind: 'plan';
      requestId: number;
      base: Omit<SimRequest, 'commands' | 'maxDuration'>;
      maxDuration: number;
    };

export type WorkerResponse =
  | { kind: 'simulate'; requestId: number; result: SimResult; error?: undefined }
  | { kind: 'plan'; requestId: number; plans: LandingPlan[]; error?: undefined }
  | { kind: 'error'; requestId: number; message: string };

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  try {
    if (msg.kind === 'simulate') {
      const { kind: _kind, requestId, ...req } = msg;
      const result = runSimulation(req);
      const res: WorkerResponse = { kind: 'simulate', requestId, result };
      self.postMessage(res);
    } else {
      const plans = planLandings({ base: msg.base, maxDuration: msg.maxDuration });
      const res: WorkerResponse = { kind: 'plan', requestId: msg.requestId, plans };
      self.postMessage(res);
    }
  } catch (err) {
    const res: WorkerResponse = {
      kind: 'error',
      requestId: msg.requestId,
      message: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(res);
  }
};
