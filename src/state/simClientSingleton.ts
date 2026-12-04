import { SimClient } from '../workers/simClient';

/** 全局单例 Worker 客户端，页面间复用同一个模块 Worker */
export const simClient = new SimClient();
