/**
 * 飞行场景控制器：统一管理 renderer / camera / controls / 热气球模型 / 航迹线 / 回放时钟。
 * 两个视角：
 *  - orbit：轨道环绕，全局观察
 *  - firstPerson：吊篮第一人称，沿航迹插值移动并按速度方向注视
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { FlightLog, SimPoint, SimResult, SiteData } from '../core/types';
import { terrainHeightAt } from '../core/terrain';
import {
  buildLandingSite,
  buildLaunchMarker,
  buildLights,
  buildNoFlyZone,
  buildTerrainMesh,
} from './sceneBuilder';
import { createBalloonModel, type BalloonModel } from './balloonModel';

export type ViewMode = 'orbit' | 'firstPerson';

export class FlightScene {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private orbitCam: THREE.PerspectiveCamera;
  private fpCam: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private balloon: BalloonModel;
  private raf = 0;
  private clock = new THREE.Clock();
  private container: HTMLElement;

  private track: SimPoint[] = [];
  private trackLine: THREE.Line | null = null;
  private actualLine: THREE.Line | null = null;
  private endMarker: THREE.Mesh | null = null;
  private playTime = 0;
  private playing = false;
  private playSpeed = 4;
  private viewMode: ViewMode = 'orbit';
  private burnAt = (_t: number): boolean => false;
  private resizeObs: ResizeObserver;

  constructor(container: HTMLElement, site: SiteData) {
    this.container = container;
    const w = container.clientWidth || 800;
    const h = container.clientHeight || 600;

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0xbfd8ef);
    this.scene.fog = new THREE.Fog(0xbfd8ef, 6000, 14000);

    this.orbitCam = new THREE.PerspectiveCamera(55, w / h, 1, 30000);
    this.orbitCam.position.set(-3200, 2400, 3400);
    this.fpCam = new THREE.PerspectiveCamera(72, w / h, 0.5, 20000);

    this.controls = new OrbitControls(this.orbitCam, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.maxPolarAngle = Math.PI * 0.495;

    this.scene.add(buildLights());
    const terrain = buildTerrainMesh(site.terrain);
    this.scene.add(terrain);
    for (const z of site.noFlyZones) this.scene.add(buildNoFlyZone(z, site.terrain));
    for (const s of site.landingSites) {
      const gy = terrainHeightAt(site.terrain, s.position.x, s.position.y);
      this.scene.add(buildLandingSite(s, gy));
    }
    this.scene.add(
      buildLaunchMarker(
        site.launch.position,
        terrainHeightAt(site.terrain, site.launch.position.x, site.launch.position.y),
      ),
    );

    this.balloon = createBalloonModel();
    const lg = terrainHeightAt(site.terrain, site.launch.position.x, site.launch.position.y);
    this.balloon.group.position.set(site.launch.position.x, lg + 2, site.launch.position.y);
    this.scene.add(this.balloon.group);

    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
    this.loop();
  }

  /** 载入预演航迹（可选叠加实际航迹对比） */
  loadTrack(result: SimResult, actual?: SimResult): void {
    this.clearTracks();
    this.track = result.points;
    this.trackLine = this.buildLine(result.points, 0x1565c0);
    this.scene.add(this.trackLine);
    if (actual) {
      this.actualLine = this.buildLine(actual.points, 0xd81b60);
      this.scene.add(this.actualLine);
    }
    const end = result.endPosition;
    this.endMarker = new THREE.Mesh(
      new THREE.SphereGeometry(26, 16, 12),
      new THREE.MeshBasicMaterial({ color: result.inNoFlyZone ? 0xe53935 : 0x2e7d32 }),
    );
    this.endMarker.position.set(end.x, end.z + 8, end.y);
    this.scene.add(this.endMarker);

    this.burnAt = (t: number) => {
      const p = this.sample(this.track, t);
      return p?.burner ?? false;
    };
    this.playTime = 0;
    this.applyPose(0);
  }

  loadLog(log: FlightLog): void {
    this.loadTrack(log.planned, log.actual);
  }

  private buildLine(points: SimPoint[], color: number): THREE.Line {
    const geo = new THREE.BufferGeometry();
    const arr = new Float32Array(points.length * 3);
    points.forEach((p, i) => {
      arr[i * 3] = p.x;
      arr[i * 3 + 1] = p.altMsl + 2;
      arr[i * 3 + 2] = p.y;
    });
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    return new THREE.Line(
      geo,
      new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }),
    );
  }

  private clearTracks(): void {
    for (const l of [this.trackLine, this.actualLine]) {
      if (!l) continue;
      this.scene.remove(l);
      l.geometry.dispose();
      (l.material as THREE.Material).dispose();
    }
    if (this.endMarker) {
      this.scene.remove(this.endMarker);
      this.endMarker.geometry.dispose();
    }
    this.trackLine = null;
    this.actualLine = null;
    this.endMarker = null;
  }

  private sample(points: SimPoint[], t: number): SimPoint | null {
    if (!points.length) return null;
    if (t <= points[0].t) return points[0];
    for (let i = 0; i < points.length - 1; i++) {
      const a = points[i];
      const b = points[i + 1];
      if (t >= a.t && t <= b.t) {
        const k = b.t > a.t ? (t - a.t) / (b.t - a.t) : 0;
        return {
          ...a,
          x: a.x + (b.x - a.x) * k,
          y: a.y + (b.y - a.y) * k,
          altMsl: a.altMsl + (b.altMsl - a.altMsl) * k,
          z: a.z + (b.z - a.z) * k,
          vx: a.vx + (b.vx - a.vx) * k,
          vy: a.vy + (b.vy - a.vy) * k,
        };
      }
    }
    return points[points.length - 1];
  }

  private applyPose(t: number): void {
    const p = this.sample(this.track, t);
    if (!p) return;
    this.balloon.group.position.set(p.x, p.altMsl, p.y);
    // 机头朝向地速方向
    if (Math.hypot(p.vx, p.vy) > 0.4) {
      this.balloon.group.rotation.y = Math.atan2(p.vx, p.vy);
    }
    const burn = this.burnAt(t);
    const heat = Math.min(1, Math.max(0, (p.internalTemp - p.ambientTemp) / 110));
    this.balloon.update(burn, heat, this.clock.elapsedTime);

    if (this.viewMode === 'firstPerson') {
      const pos = new THREE.Vector3();
      this.balloon.basketWorldPosition(pos);
      this.fpCam.position.copy(pos);
      const look = new THREE.Vector3(p.x + p.vx, p.altMsl + p.vz * 0.4, p.y + p.vy);
      if (look.distanceTo(pos) < 1) look.set(pos.x, pos.y + 2, pos.z + 10);
      this.fpCam.lookAt(look);
    }
  }

  setViewMode(mode: ViewMode): void {
    this.viewMode = mode;
    if (mode === 'firstPerson') {
      this.controls.enabled = false;
    } else {
      this.controls.enabled = true;
      const pos = this.balloon.group.position;
      this.orbitCam.position.set(pos.x - 1400, pos.y + 1100, pos.z + 1400);
      this.controls.target.copy(pos);
    }
  }

  setPlaying(playing: boolean): void {
    this.playing = playing;
  }

  setPlaySpeed(speed: number): void {
    this.playSpeed = speed;
  }

  seek(t: number): void {
    this.playTime = t;
    this.applyPose(t);
  }

  get duration(): number {
    return this.track.length ? this.track[this.track.length - 1].t : 0;
  }

  get currentTime(): number {
    return this.playTime;
  }

  private loop = (): void => {
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.1);
    if (this.playing && this.track.length) {
      this.playTime += dt * this.playSpeed;
      if (this.playTime >= this.duration) {
        this.playTime = this.duration;
        this.playing = false;
        this.onPlayEnd?.();
      }
      this.applyPose(this.playTime);
    }
    if (this.viewMode === 'orbit') {
      this.controls.update();
      this.renderer.render(this.scene, this.orbitCam);
    } else {
      this.renderer.render(this.scene, this.fpCam);
    }
  };

  onPlayEnd: (() => void) | null = null;

  private resize(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.orbitCam.aspect = w / h;
    this.orbitCam.updateProjectionMatrix();
    this.fpCam.aspect = w / h;
    this.fpCam.updateProjectionMatrix();
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.resizeObs.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
