/**
 * 核心领域类型。
 * 所有结构均为结构化克隆友好（无函数、无类实例），可直接经 postMessage / IndexedDB 传输。
 */

/** 二维向量（局部 ENU 平面坐标，单位 m；x=东, y=北） */
export interface Vec2 {
  x: number;
  y: number;
}

/** 三维量（z 为离地高度 AGL，单位 m） */
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/** 球体（热气球）参数 —— 页面 1 */
export interface BalloonSpec {
  /** 球囊容积 m^3 */
  volume: number;
  /** 自重 kg（球皮 + 吊篮 + 燃烧器等全部空重） */
  emptyMass: number;
  /** 载客人数 */
  passengers: number;
  /** 人均质量 kg */
  massPerPerson: number;
  /** 燃烧器额定热功率 W（持续燃烧时注入球囊的功率） */
  burnerPower: number;
  /** 燃烧器燃料流量 kg/s（丙烷） */
  fuelFlow: number;
  /** 初始燃料 kg */
  initialFuel: number;
  /** 球囊自然散热时间常数 s（内热 -> 外温的指数松弛时间） */
  envelopeCoolingTau: number;
  /** 排气阀开启时的额外散热时间常数 s（主动拉顶排气） */
  ventCoolingTau: number;
  /** 阻力面积 Cd*A，m^2（用于垂直气动阻力） */
  dragArea: number;
  /** 水平风跟随松弛时间 s（越小越贴风） */
  windRelaxTau: number;
  /** 起飞时目标富余升力占总重力的比例（用于反解初始球内温度） */
  takeoffLiftMargin: number;
}

/** 矩形禁落区（轴对齐，局部平面坐标，m） */
export interface NoFlyZone {
  id: string;
  name: string;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

/** 候选降落场 —— 页面 5 */
export interface LandingSite {
  id: string;
  name: string;
  /** 中心位置（局部坐标 m） */
  position: Vec2;
  /** 半径 m（圆形场） */
  radius: number;
  /** 场地类型：草地最理想，农田落地需赔偿，硬地较差 */
  kind: 'grass' | 'farmland' | 'hard';
  /** 备注（作物、电线等） */
  note: string;
}

/** 起飞点 */
export interface LaunchSite {
  id: string;
  name: string;
  position: Vec2;
}

/** 规则栅格地形（局部 ENU，高程单位 m） */
export interface Terrain {
  /** 边长方向格点数（正方形） */
  n: number;
  /** 格距 m */
  spacing: number;
  /** 长度 n*n 的高程数组，索引 = iy*n + ix */
  heights: Float32Array;
}

/** 场地数据包 —— 页面 2 */
export interface SiteData {
  name: string;
  terrain: Terrain;
  launch: LaunchSite;
  noFlyZones: NoFlyZone[];
  landingSites: LandingSite[];
  createdAt: number;
}

/** 单层风观测 */
export interface WindLevel {
  /** 离地高度 m */
  alt: number;
  /** 风速 m/s */
  speed: number;
  /** 风向（来风方向，度；0=北风/自北向南吹，90=东风，顺时针） */
  directionDeg: number;
}

/** 分层温度观测 */
export interface TempLevel {
  /** 离地高度 m */
  alt: number;
  /** 环境温度 K */
  tempK: number;
}

/** 一次清晨飞行的气象廓线 —— 页面 3 */
export interface WeatherProfile {
  id: string;
  /** 飞行日期 ISO（YYYY-MM-DD），代表该日清晨 */
  date: string;
  label: string;
  /** 地面气压 Pa */
  surfacePressure: number;
  wind: WindLevel[];
  temperature: TempLevel[];
}

/** 一条燃烧器/排气控制指令（区间端点生效，阶跃保持） */
export interface ControlCommand {
  /** 起始秒（含） */
  tStart: number;
  /** 结束秒（不含） */
  tEnd: number;
  /** 燃烧器开关 */
  burner: boolean;
  /** 排气阀开关 */
  vent: boolean;
}

/** Worker 推演请求 */
export interface SimRequest {
  balloon: BalloonSpec;
  weather: WeatherProfile;
  terrain: Terrain;
  launch: LaunchSite;
  noFlyZones?: NoFlyZone[];
  landingSites?: LandingSite[];
  /** 固定积分步长 s */
  dt: number;
  /** 最大推演时长 s */
  maxDuration: number;
  commands: ControlCommand[];
  /** 结果抽稀步长（每 N 步保留一个点），默认 10 */
  stride?: number;
}

/** 单个推演采样点 */
export interface SimPoint {
  t: number;
  x: number;
  y: number;
  /** 离地高度 AGL m */
  z: number;
  /** 海拔 m（= z + 地形高） */
  altMsl: number;
  /** 垂直速度 m/s（正向上） */
  vz: number;
  /** 地速东向/北向分量 m/s */
  vx: number;
  vy: number;
  /** 球内气温 K */
  internalTemp: number;
  /** 环境气温 K */
  ambientTemp: number;
  /** 升力 N */
  lift: number;
  /** 重力 N */
  weight: number;
  /** 剩余燃料 kg */
  fuel: number;
  burner: boolean;
  vent: boolean;
}

/** 推演结束原因 */
export type SimEndReason =
  | 'landed' // 触地结束
  | 'max-duration' // 达到最大推演时长仍在空中
  | 'out-of-fuel'
  | 'terrain-bounds';

export interface SimResult {
  points: SimPoint[];
  endReason: SimEndReason;
  /** 触地/结束位置 */
  endPosition: Vec3;
  /** 实际推演步数 */
  steps: number;
  /** 墙上耗时 ms（Worker 内 performance.now） */
  elapsedMs: number;
  /** 结束时是否落在任一禁落区内 */
  inNoFlyZone: boolean;
  /** 结束时命中的降落场 id（若有） */
  landingSiteId: string | null;
  /** 结束时剩余燃料 kg */
  fuelLeft: number;
}

/** 降落场推荐方案（每个候选场一条最优操作计划） */
export interface LandingPlan {
  site: LandingSite;
  /** 可达性 */
  reachable: boolean;
  /** 评分（越低越好；不可达为 Infinity） */
  score: number;
  /** 推荐操作序列 */
  commands: ControlCommand[];
  /** 该计划的完整推演结果（抽稀后） */
  result: SimResult;
  /** 落点距场心 m */
  missDistance: number;
  /** 各项打分明细 */
  breakdown: {
    kindPenalty: number;
    missPenalty: number;
    sinkPenalty: number;
    fuelPenalty: number;
    timePenalty: number;
  };
}

/** 飞行日志（页面 6） */
export interface FlightLog {
  id: string;
  createdAt: number;
  title: string;
  date: string;
  weatherId: string;
  balloon: BalloonSpec;
  /** 预演操作与结果 */
  plannedCommands: ControlCommand[];
  planned: SimResult;
  /** “实际”航迹（在预演上叠加确定性扰动后重新积分得到） */
  actual: SimResult;
  /** 逐点偏差统计 */
  comparison: TrackComparison;
}

export interface TrackComparison {
  /** 水平偏差均值/最大值 m（按时间对齐） */
  meanHorizontalError: number;
  maxHorizontalError: number;
  /** 高度偏差均值/最大值 m */
  meanAltitudeError: number;
  maxAltitudeError: number;
  /** 落点间距 m */
  endpointError: number;
  /** 对齐采样点数 */
  samples: number;
}

/** IndexedDB 存储的全部状态 */
export interface PersistedState {
  balloon: BalloonSpec | null;
  site: SiteData | null;
  weatherList: WeatherProfile[];
  selectedWeatherId: string | null;
  logs: FlightLog[];
}
