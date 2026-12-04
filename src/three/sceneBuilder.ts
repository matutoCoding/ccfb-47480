/**
 * three.js 场景构建：地形网格、禁落区、降落场、起飞点、光照与天空。
 * 全部几何体按确定性数据生成，无随机。
 */
import * as THREE from 'three';
import type { SiteData, Terrain } from '../core/types';

export const TERRAIN_COLOR = {
  low: new THREE.Color(0x6f8f5e),
  mid: new THREE.Color(0x8a7a55),
  high: new THREE.Color(0x9c9488),
  water: new THREE.Color(0x3f6f9e),
};

function terrainElevationColor(h: number, min: number, max: number): THREE.Color {
  const t = (h - min) / Math.max(1e-6, max - min);
  const c = new THREE.Color();
  if (t < 0.25) c.lerpColors(TERRAIN_COLOR.low, TERRAIN_COLOR.mid, t / 0.25);
  else c.lerpColors(TERRAIN_COLOR.mid, TERRAIN_COLOR.high, (t - 0.25) / 0.75);
  if (h < 385) c.lerp(TERRAIN_COLOR.water, 0.55); // 湖区
  return c;
}

export function buildTerrainMesh(terrain: Terrain): THREE.Mesh {
  const { n, spacing, heights } = terrain;
  const half = ((n - 1) / 2) * spacing;
  const positions = new Float32Array(n * n * 3);
  const colors = new Float32Array(n * n * 3);
  let min = Infinity;
  let max = -Infinity;
  for (const h of heights) {
    if (h < min) min = h;
    if (h > max) max = h;
  }
  for (let iy = 0; iy < n; iy++) {
    for (let ix = 0; ix < n; ix++) {
      const i = iy * n + ix;
      const x = ix * spacing - half;
      const y = iy * spacing - half;
      const z = heights[i];
      positions[i * 3] = x;
      positions[i * 3 + 1] = z;
      positions[i * 3 + 2] = y;
      const c = terrainElevationColor(z, min, max);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
  }
  const indices: number[] = [];
  for (let iy = 0; iy < n - 1; iy++) {
    for (let ix = 0; ix < n - 1; ix++) {
      const a = iy * n + ix;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.95,
    metalness: 0,
    flatShading: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'terrain';
  return mesh;
}

const KIND_MAT: Record<string, number> = {
  grass: 0x4caf50,
  farmland: 0xc9a227,
  hard: 0x9e9e9e,
};

/** 降落场圆盘 + 竖杆标签 */
export function buildLandingSite(
  site: SiteData['landingSites'][number],
  groundY: number,
): THREE.Group {
  const g = new THREE.Group();
  const geo = new THREE.CircleGeometry(site.radius, 40);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshStandardMaterial({
    color: KIND_MAT[site.kind],
    transparent: true,
    opacity: 0.65,
    roughness: 0.8,
  });
  const disk = new THREE.Mesh(geo, mat);
  disk.position.set(site.position.x, groundY + 1.2, site.position.y);
  g.add(disk);

  const ring = new THREE.Mesh(
    new THREE.RingGeometry(site.radius * 0.98, site.radius * 1.05, 40),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 }),
  );
  ring.geometry.rotateX(-Math.PI / 2);
  ring.position.copy(disk.position);
  g.add(ring);

  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(1.5, 1.5, 40, 8),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
  );
  pole.position.set(site.position.x, groundY + 22, site.position.y);
  g.add(pole);
  g.userData.siteId = site.id;
  g.userData.label = site.name;
  return g;
}

export function buildNoFlyZone(
  zone: SiteData['noFlyZones'][number],
  terrain: Terrain,
): THREE.Group {
  const g = new THREE.Group();
  const w = zone.maxX - zone.minX;
  const d = zone.maxY - zone.minY;
  const cx = (zone.minX + zone.maxX) / 2;
  const cy = (zone.minY + zone.maxY) / 2;
  // 取区域内最高地形 + 余量作为半透明箱体高度
  let top = 0;
  const step = Math.max(1, Math.floor(40 / terrain.spacing));
  for (let iy = 0; iy < terrain.n; iy += step) {
    for (let ix = 0; ix < terrain.n; ix += step) {
      const x = ix * terrain.spacing - ((terrain.n - 1) / 2) * terrain.spacing;
      const y = iy * terrain.spacing - ((terrain.n - 1) / 2) * terrain.spacing;
      if (x >= zone.minX && x <= zone.maxX && y >= zone.minY && y <= zone.maxY) {
        top = Math.max(top, terrain.heights[iy * terrain.n + ix]);
      }
    }
  }
  const height = 900;
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(w, height, d),
    new THREE.MeshBasicMaterial({
      color: 0xe53935,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    }),
  );
  box.position.set(cx, top + height / 2, cy);
  g.add(box);

  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(box.geometry),
    new THREE.LineBasicMaterial({ color: 0xff5252 }),
  );
  edges.position.copy(box.position);
  g.add(edges);
  g.userData.label = zone.name;
  return g;
}

export function buildLaunchMarker(p: { x: number; y: number }, groundY: number): THREE.Group {
  const g = new THREE.Group();
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(36, 90, 4),
    new THREE.MeshStandardMaterial({ color: 0x1e88e5, emissive: 0x0d3c66 }),
  );
  cone.position.set(p.x, groundY + 45, p.y);
  g.add(cone);
  return g;
}

export function buildLights(): THREE.Group {
  const g = new THREE.Group();
  const hemi = new THREE.HemisphereLight(0xbddcff, 0x6b5d45, 0.85);
  g.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d0, 1.5);
  sun.position.set(-2600, 3600, 1800);
  g.add(sun);
  g.add(new THREE.AmbientLight(0xffffff, 0.25));
  return g;
}
