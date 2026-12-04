/**
 * 主线程侧 Worker 客户端：Promise 化、懒加载、单例。
 * 结构化克隆直接传输 Float32Array 地形，无需拷贝转换。
 */
import type { LandingPlan, SimRequest, SimResult } from '../core/types';
import type { WorkerRequest, WorkerResponse } from '../workers/simWorker';

export class SimClient {
  private worker: Worker | null = null;
  private nextId = 1;
  private pending = new Map<number, { resolve: (v: never) => void; reject: (e: Error) => void }>();

  private ensure(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(new URL('../workers/simWorker.ts', import.meta.url), {
      type: 'module',
    });
    w.onmessage = (ev: MessageEvent<WorkerResponse>) => {
      const msg = ev.data;
      const p = this.pending.get(msg.requestId);
      if (!p) return;
      this.pending.delete(msg.requestId);
      if (msg.kind === 'error') {
        p.reject(new Error(msg.message));
      } else {
        p.resolve(msg as never);
      }
    };
    w.onerror = (ev) => {
      const err = new Error(ev.message || 'Worker 运行失败');
      for (const [id, p] of this.pending) {
        p.reject(err);
        this.pending.delete(id);
      }
    };
    this.worker = w;
    return w;
  }

  simulate(req: SimRequest): Promise<SimResult> {
    return this.dispatch<{ kind: 'simulate'; result: SimResult }>({
      kind: 'simulate',
      requestId: this.nextId++,
      ...req,
    }).then((r) => r.result);
  }

  plan(
    base: Omit<SimRequest, 'commands' | 'maxDuration'>,
    maxDuration: number,
  ): Promise<LandingPlan[]> {
    return this.dispatch<{ kind: 'plan'; plans: LandingPlan[] }>({
      kind: 'plan',
      requestId: this.nextId++,
      base,
      maxDuration,
    }).then((r) => r.plans);
  }

  private dispatch<T>(msg: WorkerRequest): Promise<T> {
    const w = this.ensure();
    const requestId = msg.requestId;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(requestId, { resolve: resolve as (v: never) => void, reject });
      w.postMessage(msg);
    });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
  }
}
