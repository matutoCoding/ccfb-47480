/**
 * 热气球三维模型 —— 球皮与火焰均为手写 GLSL（ShaderMaterial / RawShaderMaterial 风格）。
 *
 * 球皮：经纬渐变配色 + 太阳方向漫反射 + 燃烧器对内表面的暖光（uBurn 控制强度），
 * 火焰：FBM 噪声扰动锥形 UV + 颜色温度渐变，uTime 驱动跳动，uBurn=0 时熄灭。
 */
import * as THREE from 'three';

const ENVELOPE_VERT = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ENVELOPE_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uSunDir;
  uniform vec3 uColorA;
  uniform vec3 uColorB;
  uniform float uBurn;
  uniform float uHeat;     // 0..1 球内相对热度
  varying vec3 vNormalW;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vec3 n = normalize(vNormalW);
    vec3 sun = normalize(uSunDir);
    float diff = max(dot(n, sun), 0.0);
    float ambient = 0.32;
    // 竖向分色带（经典热气球拼块观感）
    float band = 0.5 + 0.5 * sin(vUv.x * 3.14159 * 12.0);
    vec3 base = mix(uColorA, uColorB, band * 0.55 + vUv.y * 0.35);
    // 燃烧暖光从球口（uv.y≈0）向上渗透
    float mouth = 1.0 - smoothstep(0.0, 0.55, vUv.y);
    vec3 warm = vec3(1.0, 0.42, 0.12) * mouth * (0.25 + 0.85 * uBurn + 0.4 * uHeat);
    vec3 col = base * (ambient + diff * 0.85) + warm;
    // 边缘轻微菲涅耳，增强球皮体积感
    float fres = pow(1.0 - max(dot(n, normalize(cameraPosition - vWorldPos)), 0.0), 2.5);
    col += fres * 0.12 * vec3(0.75, 0.85, 1.0);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const FLAME_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FLAME_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uBurn;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.03;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    if (uBurn < 0.02) discard;
    // 火焰沿高度收窄 + 噪声摆动
    float n = fbm(vec2(vUv.x * 4.0, vUv.y * 5.0 - uTime * 3.2));
    float center = 0.5 + (n - 0.5) * (0.7 - vUv.y) * 0.9;
    float halfW = mix(0.42, 0.08, smoothstep(0.0, 1.0, vUv.y));
    float body = 1.0 - smoothstep(halfW * 0.6, halfW, abs(vUv.x - center));
    float tip = smoothstep(1.05, 0.25, vUv.y);
    float alpha = body * tip * uBurn;
    if (alpha < 0.03) discard;
    // 温度色：根部白蓝 -> 中段亮黄 -> 尖端橙红
    vec3 hot = mix(vec3(1.0, 0.92, 0.55), vec3(1.0, 0.55, 0.12), vUv.y);
    hot = mix(vec3(0.75, 0.85, 1.0), hot, smoothstep(0.0, 0.25, vUv.y));
    gl_FragColor = vec4(hot * (1.1 + 0.4 * n), alpha * 0.92);
  }
`;

export interface BalloonModel {
  group: THREE.Group;
  envelope: THREE.Mesh;
  flame: THREE.Mesh;
  flameLight: THREE.PointLight;
  /** 更新燃烧/热度/时间，驱动着色器 */
  update(burn: boolean, heat01: number, timeSec: number): void;
  /** 吊篮位置（世界坐标），供第一人称相机取用 */
  basketWorldPosition(target: THREE.Vector3): THREE.Vector3;
}

export function createBalloonModel(envelopeRadius = 12): BalloonModel {
  const group = new THREE.Group();

  // --- 球皮：LatheGeometry 旋转出经典水滴形 ---
  const profile: THREE.Vector2[] = [];
  const seg = 26;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg; // 0=球口, 1=球顶
    const y = t * envelopeRadius * 2.2;
    // 球口收窄，中段最鼓，顶部收圆
    const r = envelopeRadius * Math.sin(Math.PI * Math.min(0.985, t * 0.92 + 0.07)) * (1 - 0.12 * t);
    profile.push(new THREE.Vector2(Math.max(0.4, r), y));
  }
  const envGeo = new THREE.LatheGeometry(profile, 40);
  const envMat = new THREE.ShaderMaterial({
    vertexShader: ENVELOPE_VERT,
    fragmentShader: ENVELOPE_FRAG,
    uniforms: {
      uSunDir: { value: new THREE.Vector3(-0.55, 0.75, 0.35).normalize() },
      uColorA: { value: new THREE.Color(0xc62828) },
      uColorB: { value: new THREE.Color(0xfdd835) },
      uBurn: { value: 0 },
      uHeat: { value: 0.3 },
    },
    side: THREE.DoubleSide,
  });
  const envelope = new THREE.Mesh(envGeo, envMat);
  group.add(envelope);

  // --- 悬吊钢索 + 吊篮 ---
  const mouthY = 0;
  const basketY = -envelopeRadius * 1.5;
  const ropeMat = new THREE.LineBasicMaterial({ color: 0x4e342e });
  const attachPts: Array<[number, number]> = [
    [3, 3],
    [-3, 3],
    [3, -3],
    [-3, -3],
  ];
  for (const [ax, az] of attachPts) {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(ax * 0.8, mouthY, az * 0.8),
      new THREE.Vector3(ax, basketY + 3, az),
    ]);
    group.add(new THREE.Line(geo, ropeMat));
  }
  const basket = new THREE.Mesh(
    new THREE.BoxGeometry(7, 5, 7),
    new THREE.MeshStandardMaterial({ color: 0x795548, roughness: 0.9 }),
  );
  basket.position.y = basketY;
  basket.name = 'basket';
  group.add(basket);

  // --- 火焰（球口正下方，双层透明锥） ---
  const flameGeo = new THREE.ConeGeometry(2.6, 9, 18, 1, true);
  flameGeo.translate(0, 4.5, 0);
  const flameMat = new THREE.ShaderMaterial({
    vertexShader: FLAME_VERT,
    fragmentShader: FLAME_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uBurn: { value: 0 },
    },
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const flame = new THREE.Mesh(flameGeo, flameMat);
  flame.position.y = mouthY - 1.5;
  group.add(flame);

  const flameLight = new THREE.PointLight(0xff8a3d, 0, 140, 2);
  flameLight.position.set(0, mouthY + 6, 0);
  group.add(flameLight);

  return {
    group,
    envelope,
    flame,
    flameLight,
    update(burn, heat01, timeSec) {
      flameMat.uniforms.uTime.value = timeSec;
      flameMat.uniforms.uBurn.value = burn ? 1 : 0;
      envMat.uniforms.uBurn.value = burn ? 1 : 0;
      envMat.uniforms.uHeat.value = heat01;
      flameLight.intensity = burn ? 900 + Math.sin(timeSec * 11) * 180 : 0;
    },
    basketWorldPosition(target) {
      basket.getWorldPosition(target);
      return target;
    },
  };
}
