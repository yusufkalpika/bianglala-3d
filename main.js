import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Water } from 'three/addons/objects/Water.js';
import * as BufferGeometryUtils from 'three/addons/utils/BufferGeometryUtils.js';
import { eco } from './economy.js';

/* ───────────── Konstanta & state ───────────── */
const TAU = Math.PI * 2;
let R = 125, H = 152, SIDE = 4.2, N_CABIN = 48, CAB_OFF = 7.2, CAB_Z = 0;
let lobbyGroup = null;
let wheel, supportGroup, cabinGlass, cabinGlow, cabinFrame, lamps, NL, lampMesh, CAB_SCALE, CAB_GLOW_SCALE;

const frac = (x) => x - Math.floor(x);
const $ = (id) => document.getElementById(id);

const state = {
  playing: true,
  dir: 1,
  rpm: 0.6,
  mode: 0,
  tempo: 1,
  bright: 2,
  auto: false,
  lightColor: new THREE.Color('#38bdf8'),
};
const RUAS = matchMedia("(pointer:coarse)").matches ? 32 : 48; // rusuk gondola dan lampu lebih sederhana di HP
const lightHex = { v: '#38bdf8' };

/* ───────────── Renderer, kamera, composer ───────────── */
const canvas = $('c');
const renderer = __rp(new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }), {desk:9,phone:9,gate:0});
const PR_MAX = Math.min(window.devicePixelRatio, 1.25);
let prNow = PR_MAX;
renderer.setPixelRatio(prNow);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false; // diperbarui manual 1x per frame

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x1a1640, 0.00055);

const camera = new THREE.PerspectiveCamera(48, 1, 1, 8000);
camera.position.set(170, 100, 440);

const controls = new OrbitControls(camera, canvas);
controls.target.set(0, H - 6, 0);
controls.enableDamping = true;
controls.minDistance = 60;
controls.maxDistance = 1500;
controls.maxPolarAngle = Math.PI / 2 - 0.015;
controls.autoRotateSpeed = 0.7;
controls.update();

const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.85, 0.55, 0.18);
composer.addPass(bloom);
bloom.enabled = false; // default mati; nyalakan lewat saklar "Cahaya berkilau"
composer.addPass(new OutputPass());

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

/* ───────────── Langit, bintang, lantai ───────────── */
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261210);

const sky = new THREE.Mesh(
  new THREE.SphereGeometry(4000, 32, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      top: { value: new THREE.Color('#03050f') },
      mid: { value: new THREE.Color('#141a47') },
      hor: { value: new THREE.Color('#5b3160') },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform vec3 top,mid,hor; varying vec3 vP;
      void main(){ float h = max(vP.y,0.);
        vec3 c = mix(hor, mid, smoothstep(0.,.16,h));
        c = mix(c, top, smoothstep(.1,.65,h));
        gl_FragColor = vec4(c,1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  })
);
sky.renderOrder = -10;
scene.add(sky);

let starsObj, windowsObj, bldMat;
{
  const n = 1400, pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const u = rand(), v = rand() * 0.95 + 0.05;
    const th = u * TAU, y = v, rr = Math.sqrt(1 - y * y);
    pos.set([Math.cos(th) * rr * 3500, y * 3500, Math.sin(th) * rr * 3500], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  starsObj = new THREE.Points(g, new THREE.PointsMaterial({ color: 0x9aa6d6, size: 1.6, sizeAttenuation: false, fog: false, depthWrite: false, transparent: true }));
  scene.add(starsObj);
}

const water = new THREE.Mesh(
  new THREE.CircleGeometry(4000, 64).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ color: 0x08121f, roughness: 0.22, metalness: 0.15 })
);
water.position.y = -0.3;
scene.add(water);

// Air realistis: normal map ombak prosedural (seamless) + pantulan
function makeWaterNormals(N = 512) {
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  const img = g.createImageData(N, N);
  const r = mulberry32(99);
  const waves = [];
  for (let i = 0; i < 16; i++) {
    let kx = Math.round((r() - 0.5) * 18), ky = Math.round((r() - 0.5) * 18);
    if (!kx && !ky) kx = 3;
    waves.push([kx, ky, r() * TAU, 0.10 * (0.5 + r()), Math.hypot(kx, ky)]);
  }
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N;
      let dx = 0, dy = 0;
      for (const [kx, ky, ph, a, k] of waves) {
        const cv = Math.cos(TAU * (kx * u + ky * v) + ph) * a;
        dx += cv * kx / k; dy += cv * ky / k;
      }
      let nx = -dx, ny = -dy, nz = 1;
      const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      const o = (y * N + x) * 4;
      img.data[o] = (nx * 0.5 + 0.5) * 255; img.data[o + 1] = (ny * 0.5 + 0.5) * 255; img.data[o + 2] = (nz * 0.5 + 0.5) * 255; img.data[o + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}
const waterReal = new Water(new THREE.PlaneGeometry(8000, 8000), {
  textureWidth: 512, textureHeight: 512,
  waterNormals: makeWaterNormals(),
  sunDirection: new THREE.Vector3(0, 1, 0), sunColor: 0xffffff, waterColor: 0x0a2236,
  distortionScale: 2.6, fog: true, alpha: 1,
});
waterReal.rotation.x = -Math.PI / 2;
waterReal.position.y = -0.2;
waterReal.material.uniforms.size.value = 3.5;
scene.add(waterReal);
water.visible = false;

// Paving prosedural: ubin, nat, bintik, noda
function makePaving(size = 1024, tiles = 8) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  const ts = size / tiles, r = mulberry32(7);
  g.fillStyle = '#5d636c'; g.fillRect(0, 0, size, size);
  for (let y = 0; y < tiles; y++) for (let x = 0; x < tiles; x++) {
    const v = 150 + r() * 36;
    g.fillStyle = `rgb(${v | 0},${(v + 3) | 0},${(v + 9) | 0})`;
    g.fillRect(x * ts + 3, y * ts + 3, ts - 6, ts - 6);
  }
  for (let i = 0; i < 16000; i++) {
    const v = (r() * 255) | 0;
    g.fillStyle = `rgba(${v},${v},${v},0.07)`;
    g.fillRect(r() * size, r() * size, 1 + r() * 2, 1 + r() * 2);
  }
  for (let i = 0; i < 12; i++) {
    const x = r() * size, y = r() * size, rad = 30 + r() * 90;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(35,40,50,0.2)'); gr.addColorStop(1, 'rgba(35,40,50,0)');
    g.fillStyle = gr; g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return t;
}
const paveTex = makePaving();
paveTex.repeat.set(24, 24);
const topMat = new THREE.MeshStandardMaterial({ map: paveTex, bumpMap: paveTex, bumpScale: 2.5, roughness: 0.72, metalness: 0.05 });
const sideMat = new THREE.MeshStandardMaterial({ color: 0x4a5160, roughness: 0.8, metalness: 0.1 });
const platform = new THREE.Mesh(new THREE.CylinderGeometry(190, 200, 3, 96), [sideMat, topMat, sideMat]);
platform.position.y = 1.2;
platform.receiveShadow = true;
scene.add(platform);

// plaza tengah: ubin lebih gelap, diputar 45°
const paveTex2 = paveTex.clone();
paveTex2.needsUpdate = true;
paveTex2.repeat.set(12, 12);
paveTex2.center.set(0.5, 0.5);
paveTex2.rotation = Math.PI / 4;
const plaza = new THREE.Mesh(
  new THREE.CircleGeometry(92, 96).rotateX(-Math.PI / 2),
  new THREE.MeshStandardMaterial({ map: paveTex2, bumpMap: paveTex2, bumpScale: 2, color: 0xdde2ea, roughness: 0.55, metalness: 0.1 })
);
plaza.position.y = 2.74;
plaza.receiveShadow = true;
scene.add(plaza);

const platformRingMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, toneMapped: true });
const platformRing = new THREE.Mesh(new THREE.TorusGeometry(188, 0.9, 6, 200).rotateX(Math.PI / 2), platformRingMat);
platformRing.position.y = 2.9;
scene.add(platformRing);
const innerRing = new THREE.Mesh(new THREE.TorusGeometry(93, 0.55, 6, 160).rotateX(Math.PI / 2), platformRingMat);
innerRing.position.y = 2.95;
scene.add(innerRing);

// pagar tepi
const railMat = new THREE.MeshStandardMaterial({ color: 0xaab2c0, metalness: 0.7, roughness: 0.3 });
{
  const rail = new THREE.Mesh(new THREE.TorusGeometry(196, 0.35, 8, 240).rotateX(Math.PI / 2), railMat);
  rail.position.y = 5.2;
  scene.add(rail);
  const NP2 = 120;
  const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.3, 0.3, 2.6, 6).translate(0, 1.3, 0), railMat, NP2);
  const mm = new THREE.Matrix4();
  for (let i = 0; i < NP2; i++) {
    const a = (i / NP2) * TAU;
    posts.setMatrixAt(i, mm.makeTranslation(Math.cos(a) * 196, 2.7, Math.sin(a) * 196));
  }
  scene.add(posts);
}

// lampu taman (menyala sesuai waktu)
const lampPostMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: true });
{
  const NLP = 24, mm = new THREE.Matrix4();
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.4, 10, 8).translate(0, 5, 0), railMat, NLP);
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(1.1, 10, 8), lampPostMat, NLP);
  for (let i = 0; i < NLP; i++) {
    const a = ((i + 0.5) / NLP) * TAU, x = Math.cos(a) * 176, z = Math.sin(a) * 176;
    poles.setMatrixAt(i, mm.makeTranslation(x, 2.7, z));
    bulbs.setMatrixAt(i, mm.makeTranslation(x, 13.1, z));
  }
  scene.add(poles, bulbs);
}

// pohon palem (instanced)
{
  const NPALM = 30, FR = 9;
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.55, 0.95, 1, 7).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: '#7a5c3e', roughness: 0.9 }), NPALM);
  const leaves = new THREE.InstancedMesh(new THREE.ConeGeometry(1.0, 9, 4).translate(0, 4.5, 0), new THREE.MeshStandardMaterial({ color: '#2f6f3c', roughness: 0.85, side: THREE.DoubleSide }), NPALM * FR);
  const m = new THREE.Matrix4(), pos = new THREE.Vector3(), sc = new THREE.Vector3(), crown = new THREE.Vector3();
  const qLean = new THREE.Quaternion(), qy = new THREE.Quaternion(), qt = new THREE.Quaternion(), eu = new THREE.Euler();
  const Zax = new THREE.Vector3(0, 0, 1), Yax = new THREE.Vector3(0, 1, 0);
  const feet = [[-70, -92], [70, -92], [0, -150]];
  let n = 0, li = 0, tries = 0;
  while (n < NPALM && tries++ < 800) {
    const a = rand() * TAU, rr = 140 + rand() * 42, x = Math.cos(a) * rr, z = Math.sin(a) * rr;
    if (feet.some(([fx, fz]) => Math.hypot(x - fx, z - fz) < 36)) continue;
    const h = 11 + rand() * 6;
    pos.set(x, 2.7, z);
    qLean.setFromEuler(eu.set((rand() - 0.5) * 0.14, 0, (rand() - 0.5) * 0.14));
    trunks.setMatrixAt(n, m.compose(pos, qLean, sc.set(1, h, 1)));
    crown.set(0, h, 0).applyQuaternion(qLean).add(pos);
    for (let k = 0; k < FR; k++) {
      qt.setFromAxisAngle(Zax, -(1.0 + rand() * 0.55));
      qy.setFromAxisAngle(Yax, (k / FR) * TAU + rand() * 0.4);
      qy.multiply(qt);
      leaves.setMatrixAt(li++, m.compose(crown, qy, sc.set(1, 0.8 + rand() * 0.4, 0.28)));
    }
    n++;
  }
  trunks.count = n; leaves.count = li;
  scene.add(trunks, leaves);
}

// gedung lobi / terminal di bawah roda
const lobbyGlass = new THREE.MeshStandardMaterial({ color: 0x35607f, metalness: 0.55, roughness: 0.18, emissive: 0xffc27a, emissiveIntensity: 0.3 });
const lobbyConc = new THREE.MeshStandardMaterial({ color: 0xe4e8ee, roughness: 0.6, metalness: 0.05 });
const signMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: true, side: THREE.DoubleSide });
{
  const lobby = new THREE.Group();
  lobby.position.set(0, 2.7, 12);
  lobbyGroup = lobby;
  scene.add(lobby);
  const add = (geo, mat, x, y, z, shadowRecv = false) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true; m.receiveShadow = shadowRecv;
    lobby.add(m);
    return m;
  };
  add(new THREE.BoxGeometry(62, 0.6, 24), lobbyConc, 0, 0.3, 0, true);             // alas
  add(new THREE.BoxGeometry(60, 10, 22), lobbyGlass, 0, 5.3, 0);                    // aula kaca
  add(new THREE.BoxGeometry(70, 1.4, 32), lobbyConc, 0, 11.0, 0, true);             // atap
  add(new THREE.BoxGeometry(58, 0.5, 20), new THREE.MeshStandardMaterial({ color: 0x2a303c, roughness: 0.8 }), 0, 11.85, 0, true); // panel atap
  // kolom teras depan
  for (let x = -30; x <= 30; x += 10) add(new THREE.CylinderGeometry(0.55, 0.55, 10.4, 12), railMat, x, 5.8, 14.6);
  // tiang kaca (mullion)
  const mull = new THREE.InstancedMesh(new THREE.BoxGeometry(0.35, 10, 0.35), railMat, 58);
  const mm = new THREE.Matrix4();
  let k = 0;
  for (let x = -30; x <= 30; x += 3) { mull.setMatrixAt(k++, mm.makeTranslation(x, 5.3, 11.1)); mull.setMatrixAt(k++, mm.makeTranslation(x, 5.3, -11.1)); }
  for (let z = -9; z <= 9; z += 3) { mull.setMatrixAt(k++, mm.makeTranslation(30.1, 5.3, z)); mull.setMatrixAt(k++, mm.makeTranslation(-30.1, 5.3, z)); }
  mull.count = k;
  lobby.add(mull);
  // pintu masuk
  add(new THREE.BoxGeometry(10, 6, 0.4), new THREE.MeshStandardMaterial({ color: 0x0e1520, roughness: 0.3, metalness: 0.6, emissive: 0xffd9a0, emissiveIntensity: 0.5 }), 0, 3.6, 11.15);
  // papan nama di atas atap
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 160;
  const g = c.getContext('2d');
  g.fillStyle = '#0b1220'; g.fillRect(0, 0, 1024, 160);
  g.strokeStyle = '#38bdf8'; g.lineWidth = 6; g.strokeRect(6, 6, 1012, 148);
  g.fillStyle = '#e8f6ff'; g.font = '700 96px system-ui, Arial, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('BIANGLALA 3D', 512, 84);
  const st = new THREE.CanvasTexture(c);
  st.colorSpace = THREE.SRGBColorSpace;
  st.anisotropy = 8;
  signMat.map = st;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(30, 4.7), signMat);
  sign.position.set(0, 15.2, 14.5);
  lobby.add(sign);
  for (const x of [-14, 14]) add(new THREE.BoxGeometry(0.5, 4.5, 0.5), railMat, x, 14.0, 14.4);
}

/* Cahaya adegan */
const hemi = new THREE.HemisphereLight(0x6f86c8, 0x0b0b1a, 0.7);
scene.add(hemi);
const moon = new THREE.DirectionalLight(0x9db5ff, 1.1);
moon.position.set(-250, 420, 320);
moon.castShadow = true;
moon.shadow.mapSize.set(1024, 1024);
Object.assign(moon.shadow.camera, { left: -300, right: 300, top: 300, bottom: -300, near: 50, far: 1400 });
moon.shadow.bias = -0.0004;
moon.shadow.normalBias = 0.8;
scene.add(moon);
const sunDisc = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: true, fog: false }));
scene.add(sunDisc);

const glowFront = new THREE.PointLight(0x38bdf8, 2200, 700, 2);
glowFront.position.set(0, H, 75);
const glowBack = new THREE.PointLight(0x38bdf8, 1400, 600, 2);
glowBack.position.set(0, H, -70);
const glowGround = new THREE.PointLight(0x38bdf8, 2600, 700, 2);
glowGround.position.set(0, 18, 130);
scene.add(glowFront, glowBack, glowGround);

/* ───────────── Cakrawala kota ───────────── */
// Fasad prosedural: jendela kaca + nat beton; peta emisif untuk jendela menyala malam hari
const CW = 3.2, CH = 3.8, CELLS = 16, TILE_W = CW * CELLS, TILE_H = CH * CELLS;
function makeFacade() {
  const S = 1024, CS = S / CELLS;
  const dc = document.createElement('canvas'), ec = document.createElement('canvas');
  dc.width = dc.height = ec.width = ec.height = S;
  const d = dc.getContext('2d'), e = ec.getContext('2d');
  const r = mulberry32(31);
  e.fillStyle = '#000'; e.fillRect(0, 0, S, S);
  const lit = ['#ffd9a0', '#ffcf8a', '#ffe8c2', '#bfe0ff', '#ffffff', '#ffb86b'];
  for (let cy = 0; cy < CELLS; cy++) for (let cx = 0; cx < CELLS; cx++) {
    const x = cx * CS, y = cy * CS;
    const w = 172 + ((r() * 20) | 0);
    d.fillStyle = `rgb(${w},${w + 4},${w + 12})`; d.fillRect(x, y, CS, CS);
    const wx = x + CS * 0.13, wy = y + CS * 0.17, ww = CS * 0.74, wh = CS * 0.6, v = r() * 28;
    const gr = d.createLinearGradient(0, wy, 0, wy + wh);
    gr.addColorStop(0, `rgb(${(120 + v) | 0},${(165 + v) | 0},${(205 + v) | 0})`);
    gr.addColorStop(1, `rgb(${(40 + v * 0.4) | 0},${(70 + v * 0.4) | 0},${(100 + v * 0.4) | 0})`);
    d.fillStyle = gr; d.fillRect(wx, wy, ww, wh);
    d.fillStyle = 'rgba(30,38,50,0.55)'; d.fillRect(wx + ww / 2 - 1, wy, 2, wh);
    d.fillStyle = 'rgba(20,26,36,0.6)'; d.fillRect(wx, wy + wh - 2, ww, 2);
    if (r() < 0.42) {
      e.globalAlpha = 0.55 + r() * 0.45;
      e.fillStyle = lit[(r() * lit.length) | 0];
      e.fillRect(wx + 1, wy + 1, ww - 2, wh - 3);
      e.globalAlpha = 1;
    }
  }
  const mk = (c) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  };
  return { map: mk(dc), emissive: mk(ec) };
}
const facade = makeFacade();
bldMat = new THREE.MeshStandardMaterial({
  map: facade.map, emissiveMap: facade.emissive, emissive: 0xffffff, emissiveIntensity: 1.3,
  vertexColors: true, roughness: 0.32, metalness: 0.25,
});

const tints = ['#ffffff', '#e8dcc8', '#cfd9ea', '#b9c4d6', '#f2e4cf', '#a8b6c8', '#dfe9f3'].map((c) => new THREE.Color(c));
const roundTo = (v, step, min = 1) => Math.max(min, Math.round(v / step)) * step;
function setRoofUV(g) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.003 + uv.getX(i) * 0.004, 0.003 + uv.getY(i) * 0.004);
}
function boxFacade(w, h, d, offU, offV) {
  const g = new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
  const uv = g.attributes.uv, nm = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    if (Math.abs(nm.getY(i)) > 0.5) uv.setXY(i, 0.003 + u * 0.004, 0.003 + v * 0.004);
    else if (Math.abs(nm.getX(i)) > 0.5) uv.setXY(i, (u * d) / TILE_W + offU, (v * h) / TILE_H + offV);
    else uv.setXY(i, (u * w) / TILE_W + offU, (v * h) / TILE_H + offV);
  }
  return g;
}
function cylFacade(rt, rb, h, seg, offU, offV) {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg).translate(0, h / 2, 0);
  const cells = Math.max(4, Math.round((TAU * (rt + rb) / 2) / CW));
  const uv = g.attributes.uv, nm = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    if (Math.abs(nm.getY(i)) > 0.5) uv.setXY(i, 0.003 + u * 0.004, 0.003 + v * 0.004);
    else uv.setXY(i, (u * cells) / CELLS + offU, (v * h) / TILE_H + offV);
  }
  return g;
}
function pyramid(w, d, h) {
  const g = new THREE.CylinderGeometry(0.01, 0.5, h, 4, 1).rotateY(Math.PI / 4).scale(w * 1.4142, 1, d * 1.4142).translate(0, h / 2, 0);
  setRoofUV(g);
  return g;
}
function antenna(h) {
  const g = new THREE.CylinderGeometry(0.15, 0.6, h, 6).translate(0, h / 2, 0);
  setRoofUV(g);
  return g;
}
// bangun satu gedung → daftar geometri (koordinat lokal, alas di y=0)
function buildingParts(type, w, d, h, oU, oV) {
  const parts = [];
  const put = (g, y) => { g.translate(0, y, 0); parts.push(g); };
  if (type === 0) {                      // menara kotak (kadang bermahkota piramida)
    put(boxFacade(w, h, d, oU, oV), 0);
    if (rand() < 0.35) put(pyramid(w, d, roundTo(h * 0.12, CH, 3)), h);
    else if (rand() < 0.5) put(antenna(10 + rand() * 20), h);
  } else if (type === 1) {               // podium + menara + puncak bertingkat
    const pw = roundTo(w * 1.4, CW, 4), pd = roundTo(d * 1.4, CW, 4), ph = roundTo(10 + rand() * 14, CH, 2);
    put(boxFacade(pw, ph, pd, oU, oV), 0);
    put(boxFacade(w, h, d, oU, oV), ph);
    const w2 = roundTo(w * 0.6, CW, 3), d2 = roundTo(d * 0.6, CW, 3), h2 = roundTo(h * 0.3, CH, 3);
    put(boxFacade(w2, h2, d2, oU, oV), ph + h);
    put(antenna(14 + rand() * 24), ph + h + h2);
  } else if (type === 2) {               // menara silinder
    const rr = Math.max(roundTo(Math.min(w, d) / 2, 1, 5), 6);
    put(cylFacade(rr * 0.9, rr, h, 28, oU, oV), 0);
    put(cylFacade(rr * 0.55, rr * 0.6, roundTo(h * 0.12, CH, 2), 20, oU, oV), h);
    if (rand() < 0.6) put(antenna(12 + rand() * 22), h + roundTo(h * 0.12, CH, 2));
  } else if (type === 3) {               // menara dengan mahkota piramida tinggi
    put(boxFacade(w, h, d, oU, oV), 0);
    put(pyramid(w, d, roundTo(w * 1.1, CH, 4)), h);
  } else {                               // tiga tingkat mengecil (ala wedding-cake)
    const h1 = roundTo(h * 0.55, CH, 3), h2 = roundTo(h * 0.3, CH, 3), h3 = roundTo(h * 0.15, CH, 2);
    put(boxFacade(w, h1, d, oU, oV), 0);
    put(boxFacade(roundTo(w * 0.75, CW, 3), h2, roundTo(d * 0.75, CW, 3), oU, oV), h1);
    put(boxFacade(roundTo(w * 0.5, CW, 3), h3, roundTo(d * 0.5, CW, 3), oU, oV), h1 + h2);
    put(antenna(10 + rand() * 18), h1 + h2 + h3);
  }
  return parts;
}
{
  const NB = 190, placed = [], geos = [], beacons = [];
  const q = new THREE.Quaternion(), p = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1), m4 = new THREE.Matrix4(), Yax = new THREE.Vector3(0, 1, 0);
  let tries = 0;
  while (placed.length < NB && tries++ < 4000) {
    const ang = rand() * TAU, dist = 540 + Math.pow(rand(), 1.25) * 900;
    const w = roundTo(18 + rand() * 30, CW, 5), d = roundTo(18 + rand() * 30, CW, 5);
    const h = roundTo(45 + Math.pow(rand(), 2.2) * 330, CH, 6);
    const rad = Math.hypot(w, d) / 2;
    const x = Math.cos(ang) * dist, z = Math.sin(ang) * dist;
    if (placed.some(([px, pz, pr]) => Math.hypot(x - px, z - pz) < rad + pr + 10)) continue;
    placed.push([x, z, rad]);
    const tr = rand(), type = tr < 0.36 ? 0 : tr < 0.55 ? 1 : tr < 0.7 ? 2 : tr < 0.85 ? 3 : 4;
    const parts = buildingParts(type, w, d, h, ((rand() * CELLS) | 0) / CELLS, ((rand() * CELLS) | 0) / CELLS);
    const tint = tints[(rand() * tints.length) | 0];
    const yaw = rand() < 0.75 ? ang + (rand() - 0.5) * 0.15 : rand() * Math.PI;
    q.setFromAxisAngle(Yax, yaw);
    m4.compose(p.set(x, 0.4, z), q, one);
    let topY = 0;
    for (const g of parts) {
      const n = g.attributes.position.count, col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { col[i * 3] = tint.r; col[i * 3 + 1] = tint.g; col[i * 3 + 2] = tint.b; }
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      g.computeBoundingBox();
      topY = Math.max(topY, g.boundingBox.max.y);
      g.applyMatrix4(m4);
      geos.push(g);
    }
    if (topY > 200) beacons.push([x, topY + 1.5, z]);
  }
  const city = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(geos, false), bldMat);
  scene.add(city);
  const bm = new THREE.InstancedMesh(new THREE.SphereGeometry(1.8, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.12, 0.08), toneMapped: true }), beacons.length);
  beacons.forEach(([x, y, z], i) => bm.setMatrixAt(i, m4.makeTranslation(x, y, z)));
  scene.add(bm);

  // menara jarum di kejauhan
  const spire = new THREE.Mesh(
    new THREE.CylinderGeometry(0.8, 16, 560, 10).translate(0, 280, 0),
    new THREE.MeshStandardMaterial({ color: 0x7d869e, roughness: 0.4, metalness: 0.5 })
  );
  spire.position.set(-430, 0.4, -720);
  scene.add(spire);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(3.2, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 0.15, 0.1), toneMapped: true }));
  beacon.position.set(-430, 562, -720);
  scene.add(beacon);
}

// daratan kota (blok & jalan) + tepi dermaga
{
  const S = 512, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d'), r = mulberry32(5);
  g.fillStyle = '#272b33'; g.fillRect(0, 0, S, S);
  g.fillStyle = '#434a56'; g.fillRect(42, 42, S - 84, S - 84);
  g.fillStyle = '#383e49'; g.fillRect(120, 120, S - 240, S - 240);
  for (let i = 0; i < 5000; i++) { const v = (r() * 255) | 0; g.fillStyle = `rgba(${v},${v},${v},0.05)`; g.fillRect(r() * S, r() * S, 2, 2); }
  g.fillStyle = '#d8d2b0';
  for (let i = 0; i < S; i += 40) { g.fillRect(i, 0, 18, 3); g.fillRect(0, i, 3, 18); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();
  t.repeat.set(60, 60);
  const land = new THREE.Mesh(new THREE.RingGeometry(470, 4000, 128).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, metalness: 0 }));
  land.position.y = 0.35;
  scene.add(land);
  const quay = new THREE.Mesh(new THREE.RingGeometry(461, 471, 128).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6a717e, roughness: 0.85 }));
  quay.position.y = 0.4;
  scene.add(quay);
}

/* ───────────── Roda (5 model, dibangun ulang saat ganti) ───────────── */
// R = jari-jari, H = tinggi poros. Skala 1 satuan = 1 m (tinggi total ≈ 2R + 27).
const MODELS = [
  // Ain Dubai: 4 kaki (2 rangka-A di tiap ujung as, as ±40 m), 192 kabel (96 pasang), 48 kabin di luar rim
  { id: 'ain', icon: '🏜️', name: 'Ain Dubai', info: '250 m · Dubai · 4 kaki, 192 kabel',
    R: 125, SIDE: 4.2, N: 48, depth: 6, tube: 1.5, nt: 96, ns: 96, spokes: 'cross', legs: 'aframe2', legZ: 20,
    legSpread: 0.45, cab: { s: [3.7, 3.2, 4.5], off: 7.2, z: 0 }, frame: '#c9d2e0', cabin: '#8fd3ff' },
  // High Roller: rim = 1 tabung, 28 bola di LUAR rim (jarak ±2 m), 4 kaki miring ke dalam + 1 kaki penahan
  { id: 'hr', icon: '🎰', name: 'High Roller', info: '167,6 m · Las Vegas · rim 1 tabung, 28 bola',
    R: 80, SIDE: 0.8, N: 28, depth: 0, tube: 1.0, nt: 64, ns: 56, spokes: 'radial', legs: 'hr4', single: true, hubHalf: 1.2,
    legZ: 11, legSpread: 0.2, cab: { s: [3.35, 3.35, 3.35], off: 6.4, z: 0 }, frame: '#dfe3ea', cabin: '#cfe6ff' },
  // Tianjin Eye: di atas jembatan, roda melewati celah dek, penyangga tripod (3 cabang) menempel ke jembatan, 48 kapsul merah
  { id: 'tj', icon: '🌉', name: 'Tianjin Eye', info: '120 m · Tianjin · di atas jembatan, 48 kapsul',
    R: 55, SIDE: 3.0, N: 48, depth: 4.2, tube: 1.0, nt: 72, ns: 48, spokes: 'radial', legs: 'tripod', bridge: true, clear: 21,
    legZ: 12, tri: [[0, 0], [-15, 9], [15, 9]], cab: { s: [2.5, 2.5, 2.7], off: 4.6, z: 0 }, frame: '#e9eef6', cabin: '#ff4b3e' },
  { id: 'nc', icon: '⭐', name: 'Star of Nanchang', info: '160 m · Nanchang · 60 kabin',
    R: 76, SIDE: 3.4, N: 60, depth: 5, tube: 1.1, nt: 80, ns: 40, spokes: 'cross', legs: 'aframe2',
    legSpread: 0.46, cab: { s: [2.6, 2.4, 3.0], off: 5.0, z: 0 }, frame: '#e8c76a', cabin: '#ffd9c2' },
  // Melbourne Star: roda kompresi, 7 jari-jari berbentuk berlian, 21 kabin tergantung di luar rim, as ditopang tripod di kedua sisi
  { id: 'ms', icon: '🏙️', name: 'Melbourne Star', info: '120 m · Melbourne · 7 jari-jari berlian, 21 kabin',
    R: 53, SIDE: 2.4, N: 21, depth: 2.6, tube: 1.3, nt: 42, ns: 7, spokes: 'star7', legs: 'tripod', clear: 14, noLobby: true,
    legZ: 10, tri: [[0, 0], [-27, 15], [27, 15]], cab: { shape: 'box', s: [2.85, 1.85, 1.7], off: 5.8, z: 0 }, frame: '#f2f4f8', cabin: '#ffd27a' },
  // London Eye: tumpuan SATU sisi (kantilever): rangka-A di belakang roda + kabel penahan belakang; 32 kapsul oval di luar rim
  { id: 'le', icon: '🎡', name: 'London Eye', info: '135 m · London · 32 kapsul oval, tumpuan satu sisi',
    R: 60, SIDE: 1.6, N: 32, depth: 2.2, tube: 0.8, nt: 64, ns: 32, spokes: 'cross', legs: 'lon', legZ: 7, legSpread: 0.33, legDepth: 0.8,
    clear: 14, noLobby: true, cab: { s: [3.4, 2.9, 2.6], off: 5.4, z: 0 }, frame: '#f4f6fa', cabin: '#cfe9ff' },
  // Singapore Flyer: rim "ladder truss" datar (2 cincin + anak tangga), 28 kapsul di luar rim, 2 kolom tegak 85 m di tiap ujung as
  { id: 'sf', icon: '🦁', name: 'Singapore Flyer', info: '165 m · Singapura · rim tangga datar, 2 kolom',
    R: 75, SIDE: 0.6, N: 28, depth: 3.0, tube: 0.9, nt: 56, ns: 56, spokes: 'cross', flat: true, legs: 'cols', legZ: 11, hubHalf: 1.0,
    clear: 14, noLobby: true, cab: { s: [3.4, 2.6, 2.6], off: 5.8, z: 0 }, frame: '#e6e9ef', cabin: '#bfe6ff' },
  // Wiener Riesenrad (1897): 15 gerbong digantung di rim, jari-jari kabel baja, dua rangka penyangga di ujung as 10,78 m
  { id: 'rr', icon: '🎻', name: 'Riesenrad Wina', info: '64,75 m · Wina · 15 gerbong merah, 1897',
    R: 30.5, SIDE: 3.2, N: 15, depth: 2.8, tube: 0.45, nt: 60, ns: 30, spokes: 'radial', legs: 'aframe2', legZ: 6.4, legSpread: 0.55,
    clear: 10, noLobby: true, cab: { shape: 'box', hang: 3.2, s: [1.7, 1.5, 1.4], off: 0, z: 0 }, frame: '#d9d4c7', cabin: '#d9433a' },
  // Cosmo Clock 21: 60 lengan, jam raksasa di tengah (jarum mengikuti waktu), 60 gondola
  { id: 'cc', icon: '🕒', name: 'Cosmo Clock 21', info: '112,5 m · Yokohama · jam raksasa, 60 gondola',
    R: 50, SIDE: 2.0, N: 60, depth: 2.5, tube: 0.5, nt: 120, ns: 60, spokes: 'radial', legs: 'aframe2', legZ: 13, legSpread: 0.4, hubHalf: 1.0, clock: true,
    clear: 12, noLobby: true, cab: { shape: 'box', s: [1.5, 1.3, 1.2], off: 3.2, z: 0 }, frame: '#e8edf5', cabin: '#ffd27a' },
  // Ferris Wheel 1893 (Chicago): 36 gerbong kayu besar digantung, dua menara penyangga as 14 m
  { id: 'fw', icon: '🎪', name: 'Ferris Wheel 1893', info: '80 m · Chicago 1893 · 36 gerbong, 2 menara',
    R: 38, SIDE: 4.5, N: 36, depth: 3.0, tube: 0.6, nt: 72, ns: 40, spokes: 'radial', legs: 'aframe2', legZ: 7.2, legSpread: 0.34,
    clear: 10, noLobby: true, cab: { shape: 'box', hang: 3.1, s: [3.6, 1.5, 2.0], off: 0, z: 0 }, frame: '#8e98a6', cabin: '#b98a5a' },
];
let MODEL = MODELS[0];
const noRot = new THREE.Quaternion();
const ONE3 = new THREE.Vector3(1, 1, 1);
let CAB_HANG = 0, clockHands = [];
const frameMat = new THREE.MeshStandardMaterial({ color: '#c9d2e0', metalness: 0.55, roughness: 0.38 });
const baseMat = new THREE.MeshStandardMaterial({ color: 0x3a4258, roughness: 0.7 });

const _Y = new THREE.Vector3(0, 1, 0), _d = new THREE.Vector3(), _q = new THREE.Quaternion();
const _m = new THREE.Matrix4(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
const cylGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, false);
function place(mesh, i, a, b, rad) {
  _d.subVectors(b, a);
  const len = _d.length();
  _d.normalize();
  _q.setFromUnitVectors(_Y, _d);
  _p.addVectors(a, b).multiplyScalar(0.5);
  _s.set(rad, len, rad);
  _m.compose(_p, _q, _s);
  mesh.setMatrixAt(i, _m);
}
const pt = (rad, ang, z) => new THREE.Vector3(Math.cos(ang) * rad, Math.sin(ang) * rad, z);

function disposeTree(o) {
  o.traverse((c) => {
    if (c.geometry && c.geometry !== cylGeo) c.geometry.dispose();
    if (c.material && c.material !== frameMat && c.material !== baseMat) c.material.dispose();
  });
}


// rangka kabin realistis (satuan meter, setengah-ukuran s = [x,y,z]); digabung jadi satu geometri
function makeCabinFrame(cab) {
  const [sx, sy, sz] = cab.s;
  const parts = [];
  const add = (g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    g.rotateX(rx); g.rotateY(ry); g.rotateZ(rz); g.translate(x, y, z); parts.push(g.index ? g.toNonIndexed() : g);
  };
  if (cab.shape === 'box') {
    const t = 0.1;
    for (const px of [-1, 1]) for (const pz of [-1, 1]) add(new THREE.BoxGeometry(t * 1.6, sy * 2, t * 1.6), px * sx, 0, pz * sz);       // tiang sudut
    add(new THREE.BoxGeometry(sx * 2 + 0.3, 0.45, sz * 2 + 0.3), 0, -sy - 0.05, 0);                                             // lantai
    add(new THREE.BoxGeometry(sx * 2 + 0.5, 0.35, sz * 2 + 0.5), 0, sy + 0.1, 0);                                               // atap
    add(new THREE.CylinderGeometry(sz * 0.9, sz * 1.0, 0.3, 14).rotateZ(Math.PI / 2), 0, sy + 0.4, 0);                          // lengkung atap
    if (!cab.hang) add(new THREE.BoxGeometry(sx * 0.6, 0.45, sz * 0.8), sx * 0.25, sy + 0.55, 0);                               // unit AC
    for (const py of [-0.25, 0.35]) for (const side of [-1, 1]) add(new THREE.BoxGeometry(sx * 2, 0.07, 0.07), 0, sy * py, side * sz); // palang kaca
    add(new THREE.BoxGeometry(0.07, sy * 1.9, 0.07), 0, 0, sz);                                                                  // sambungan pintu
    add(new THREE.BoxGeometry(0.07, sy * 1.9, 0.07), 0, 0, -sz);
    add(new THREE.BoxGeometry(sx * 1.1, 0.4, sz * 0.5), 0, -sy + 0.35, 0);                                                       // bangku tengah
    if (cab.hang) { const L = cab.hang - sy; add(new THREE.CylinderGeometry(0.12, 0.12, L, 6), 0, sy + L / 2, 0); add(new THREE.SphereGeometry(0.4, 10, 8), 0, cab.hang, 0); }
    else for (const px of [-1, 1]) add(new THREE.CylinderGeometry(0.06, 0.06, 1.1, 6), px * sx * 0.7, sy + 0.9, 0);                // pengait gantung
  } else {
    const U = (g) => g.scale(sx, sy, sz);
    const tube = 0.022;
    add(U(new THREE.TorusGeometry(1.003, tube * 1.8, 6, RUAS).rotateX(Math.PI / 2)));                       // sabuk khatulistiwa
    add(U(new THREE.TorusGeometry(1.003, tube, 6, RUAS)));                                                   // rusuk meridian XY
    add(U(new THREE.TorusGeometry(1.003, tube, 6, RUAS).rotateY(Math.PI / 2)));                              // rusuk meridian ZY
    add(U(new THREE.TorusGeometry(1.003, tube, 6, RUAS).rotateY(Math.PI / 4)));
    add(U(new THREE.TorusGeometry(1.003, tube, 6, RUAS).rotateY(-Math.PI / 4)));
    for (const ly of [-0.62, 0.62]) {                                                                      // cincin lintang
      const r = Math.sqrt(1 - ly * ly) * 1.003;
      add(U(new THREE.TorusGeometry(r, tube, 6, 40).rotateX(Math.PI / 2).translate(0, ly, 0)));
    }
    add(new THREE.CylinderGeometry(sx * 0.82, sx * 0.82, 0.14, 28), 0, -sy * 0.42, 0);                     // lantai
    add(new THREE.CylinderGeometry(sx * 0.3, sx * 0.4, sy * 0.42, 16), 0, -sy * 0.72, 0);                   // dudukan bawah
    add(new THREE.CylinderGeometry(sx * 0.55, sx * 0.5, 0.35, 20), 0, -sy - 0.1, 0);                        // bantalan putar
    add(new THREE.CylinderGeometry(sx * 0.22, sx * 0.3, 0.3, 14), 0, sy + 0.12, 0);                         // tutup atas
    add(new THREE.CylinderGeometry(sx * 0.5, sx * 0.5, sy * 0.28, 18, 1, true), 0, -sy * 0.2, 0);            // bangku melingkar
    add(new THREE.BoxGeometry(sx * 0.5, 0.12, 0.12), 0, -sy * 0.5, sz * 0.9);                               // gagang pintu
  }
  const merged = BufferGeometryUtils.mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return merged;
}

function buildWheel(M) {
  if (wheel) { scene.remove(wheel, supportGroup, cabinGlass, cabinGlow, cabinFrame); [wheel, supportGroup, cabinGlass, cabinGlow, cabinFrame].forEach(disposeTree); }
  MODEL = M;
  CAB_HANG = M.cab.hang || 0; clockHands = [];
  R = M.R; SIDE = M.SIDE; N_CABIN = M.N; H = R + (M.clear ?? 27); CAB_OFF = M.cab.off; CAB_Z = M.cab.z;
  const f = R / 125;
  const ri = R - M.depth;           // jari-jari rim dalam
  const hubR = Math.max(5, 9 * f);  // jari-jari hub
  const hz = hubR * (M.hubHalf ?? 0.5);  // setengah panjang hub

  wheel = new THREE.Group();
  wheel.position.set(0, H, 0);
  scene.add(wheel);

  // cincin rim
  const addRing = (radius, tube, z) => {
    const m = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 10, 300), frameMat);
    m.position.z = z;
    wheel.add(m);
  };
  if (M.single || M.flat) { addRing(R, M.tube, 0); if (M.flat) addRing(ri, M.tube * 0.7, 0); }
  else for (const z of [SIDE, -SIDE]) { addRing(R, M.tube, z); addRing(ri, M.tube * 0.6, z); }

  // rangka truss
  const NT = M.nt;
  const struts = new THREE.InstancedMesh(cylGeo, frameMat, NT * 5);
  {
    let k = 0;
    for (let i = 0; i < NT; i++) {
      const a = (i / NT) * TAU, a2 = ((i + 0.5) / NT) * TAU, a3 = ((i + 1) / NT) * TAU;
      place(struts, k++, pt(R, a, SIDE), pt(R, a, -SIDE), M.tube * 0.37);
      for (const z of [SIDE, -SIDE]) {
        place(struts, k++, pt(R, a, z), pt(ri, a2, z), M.tube * 0.3);
        place(struts, k++, pt(ri, a2, z), pt(R, a3, z), M.tube * 0.3);
      }
    }
    if (!M.noStruts && !M.single && !M.flat) wheel.add(struts);
    if (M.flat) {
      const lad = new THREE.InstancedMesh(cylGeo, frameMat, NT * 2);
      let q = 0;
      for (let i = 0; i < NT; i++) {
        const a = (i / NT) * TAU, a2 = ((i + 1) / NT) * TAU;
        place(lad, q++, pt(R, a, 0), pt(ri, a, 0), M.tube * 0.3);
        place(lad, q++, pt(ri, a, 0), pt(R, a2, 0), M.tube * 0.25);
      }
      wheel.add(lad);
    }
  }

  // jari-jari kabel
  const NS = M.ns;
  const spokeEnds = [];
  if (M.spokes === 'star7') {
    // roda kompresi: 7 jari-jari kaku berbentuk berlian (belah ketupat) + ikatan antar sisi
    const spokes = new THREE.InstancedMesh(cylGeo, frameMat, NS * 10);
    let k = 0;
    const rm = (hubR + ri) * 0.5, wT = 0.085 * R, wZ = SIDE * 0.85;
    for (let i = 0; i < NS; i++) {
      const a = (i / NS) * TAU;
      const tx = -Math.sin(a), ty = Math.cos(a);
      const mid = (sg, z) => new THREE.Vector3(Math.cos(a) * rm + sg * tx * wT, Math.sin(a) * rm + sg * ty * wT, z);
      for (const z of [SIDE, -SIDE]) {
        const hub = pt(hubR, a, Math.sign(z) * hz * 0.8), rim = pt(ri, a, z);
        for (const sg of [1, -1]) {
          const m = mid(sg, z * 0.85);
          place(spokes, k++, hub, m, 0.38);
          place(spokes, k++, m, rim, 0.38);
        }
        spokeEnds.push([hub, rim, 0]);
      }
      for (const sg of [1, -1]) place(spokes, k++, mid(sg, SIDE * 0.85), mid(sg, -SIDE * 0.85), 0.3);
    }
    wheel.add(spokes);
  } else {
    const spokes = new THREE.InstancedMesh(cylGeo, frameMat, NS * 2);
    let k = 0;
    const off = M.spokes === 'cross' ? 0.38 * (48 / NS) : 0.1;
    for (let i = 0; i < NS; i++) {
      const a = (i / NS) * TAU;
      for (const sgn of [1, -1]) {
        const hub = pt(hubR, a + sgn * off, sgn * hz * 0.8);
        const rim = pt(ri, a, sgn * SIDE);
        place(spokes, k++, hub, rim, 0.22 * Math.max(0.7, f));
        spokeEnds.push([hub, rim, i]);
      }
    }
    wheel.add(spokes);
  }

  // hub
  {
    const hubBody = new THREE.Mesh(new THREE.CylinderGeometry(hubR, hubR, hz * 2, 40).rotateX(Math.PI / 2), frameMat);
    wheel.add(hubBody);
    for (const z of [hz * 1.06, -hz * 1.06]) {
      const fl = new THREE.Mesh(new THREE.CylinderGeometry(hubR * 1.39, hubR * 1.39, 1.6, 40).rotateX(Math.PI / 2), frameMat);
      fl.position.z = z;
      wheel.add(fl);
    }
    const cap = new THREE.Mesh(new THREE.SphereGeometry(hubR * 0.78, 28, 16), frameMat);
    cap.scale.z = 0.6;
    cap.position.z = hz * 1.34;
    wheel.add(cap);
  }

  // batang penyangga kabin (ikut berputar)
  const stems = new THREE.InstancedMesh(cylGeo, frameMat, N_CABIN);
  for (let i = 0; i < N_CABIN; i++) {
    const a = (i / N_CABIN) * TAU;
    place(stems, i, pt(R, a, 0), pt(R + CAB_OFF - 1, a, CAB_Z), 0.6 * Math.max(0.7, f));
  }
  if (!M.cab.hang) wheel.add(stems);

  // kaki penyangga (statis)
  supportGroup = new THREE.Group();
  scene.add(supportGroup);
  const addBeam = (a, b, rTop, rBot) => {
    const dir = new THREE.Vector3().subVectors(b, a);
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, dir.length(), 14), frameMat);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(_Y, dir.normalize());
    supportGroup.add(mesh);
  };
  const by = M.bridge ? 10.5 : 3;
  const foot = (x, z, w) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, 6, w), baseMat); b.position.set(x, by, z); supportGroup.add(b); };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  if (M.legs === 'hr4') {
    // High Roller: 4 kaki tabung, rangka-A lebar dari depan, miring ke dalam pada sumbu as
    const zt = M.legZ, zb = zt * 0.6, tx = 0.05 * R, fx = 0.3 * R;
    addBeam(V(0, H, -zt - 1.5), V(0, H, zt + 1.5), 3.2 * f, 3.2 * f);
    for (const sz of [1, -1]) for (const sx of [1, -1]) {
      addBeam(V(sx * fx, by, sz * zb), V(sx * tx, H, sz * zt), 1.7, 1.9);
      foot(sx * fx, sz * zb, 6);
    }
  } else if (M.legs === 'lon') {
    // London Eye: rangka-A di BELAKANG roda (kantilever) + kabel penahan ke fondasi belakang
    const zs = M.legZ, run = M.legDepth * R, fx = M.legSpread * R;
    addBeam(V(0, H, hz), V(0, H, -zs - 2), 3.4 * f + 0.8, 3.4 * f + 0.8);
    for (const sx of [-1, 1]) {
      addBeam(V(sx * fx, by, -zs - run), V(sx * 2.4, H - 2, -zs - 2), 2.4, 3.2);
      foot(sx * fx, -zs - run, 9);
      for (const k of [0, 1, 2]) addBeam(V(sx * (1.5 + k * 1.6), H - 1, -zs - 2), V(sx * (4 + k * 3), by, -zs - run * 2.3), 0.45, 0.45);
    }
    addBeam(V(-fx * 0.62, H * 0.42, -zs - run * 0.62), V(fx * 0.62, H * 0.42, -zs - run * 0.62), 1.2, 1.2);
    foot(-8, -zs - run * 2.3, 9); foot(8, -zs - run * 2.3, 9);
  } else if (M.legs === 'cols') {
    // Singapore Flyer: dua kolom tegak (diameter 2,8 m) di tiap ujung as
    const zs = M.legZ;
    addBeam(V(0, H, -zs), V(0, H, zs), 2.6, 2.6);
    for (const sz of [1, -1]) {
      addBeam(V(0, by, sz * zs), V(0, H, sz * zs), 1.4, 1.75);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(2.4, 18, 12), frameMat); cap.position.set(0, H, sz * zs); supportGroup.add(cap);
      foot(0, sz * zs, 11);
    }
  } else if (M.legs === 'tripod') {
    // tripod di kedua ujung as: satu kolom tegak + dua kolom penahan
    const zs = M.legZ;
    addBeam(V(0, H, -zs - 2), V(0, H, zs + 2), 3.2 * f + 0.6, 3.2 * f + 0.6);
    for (const sz of [1, -1]) {
      for (const [dx, dz] of M.tri) {
        addBeam(V(dx, by, sz * (zs + dz)), V(0, H, sz * zs), 1.9 * f + 0.7, 3.0 * f + 1.0);
        foot(dx, sz * (zs + dz), 7);
      }
      const cap = new THREE.Mesh(new THREE.SphereGeometry(3.8 * f + 1, 16, 12), frameMat); cap.position.set(0, H, sz * zs); supportGroup.add(cap);
    }
  } else {
    // dua rangka-A di kiri & kanan roda + as menembus
    const zs = M.legZ ?? (SIDE + 4.2 * Math.max(0.8, f)), sp = M.legSpread * R;
    addBeam(V(0, H, -zs - 1.5), V(0, H, zs + 1.5), 3.6 * f, 3.6 * f);
    for (const z of [zs, -zs]) {
      addBeam(V(-sp, by, z), V(0, H, z), 3.2 * f, 4.8 * f);
      addBeam(V(sp, by, z), V(0, H, z), 3.2 * f, 4.8 * f);
      addBeam(V(-sp * 0.55, H * 0.45, z), V(sp * 0.55, H * 0.45, z), 1.2 * f, 1.2 * f);
      foot(-sp, z, 14 * f); foot(sp, z, 14 * f);
    }
    for (const sx of [-sp, sp]) addBeam(V(sx, by, zs), V(sx, by, -zs), 1.4 * f, 1.4 * f);
  }
  if (M.clock) {
    const cr = hubR * 1.9, zc = hz * 1.34 + hubR * 0.47 + 0.6;
    const faceMat = new THREE.MeshStandardMaterial({ color: '#f6f6f0', roughness: 0.5 }), inkMat = new THREE.MeshStandardMaterial({ color: '#1d2433', roughness: 0.6 });
    for (const sg of [1, -1]) {
      const g = new THREE.Group(); g.position.set(0, H, sg * zc); if (sg < 0) g.rotation.y = Math.PI; supportGroup.add(g);
      g.add(new THREE.Mesh(new THREE.CylinderGeometry(cr, cr, 0.8, 48).rotateX(Math.PI / 2), faceMat));
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU, t = new THREE.Mesh(new THREE.BoxGeometry(0.5, i % 3 ? cr * 0.1 : cr * 0.18, 0.3), inkMat);
        t.position.set(Math.sin(a) * cr * 0.84, Math.cos(a) * cr * 0.84, 0.5); t.rotation.z = -a; g.add(t);
      }
      const mk = (len, w, zz) => { const p = new THREE.Group(); const m = new THREE.Mesh(new THREE.BoxGeometry(w, len, 0.3), inkMat); m.position.y = len * 0.45; p.add(m); p.position.z = zz; g.add(p); return p; };
      clockHands.push({ h: mk(cr * 0.5, cr * 0.07, 0.65), m: mk(cr * 0.78, cr * 0.05, 0.85) });
    }
  }
  if (M.bridge) {
    // jembatan membentang tegak lurus bidang roda; ada celah di tengah tempat roda lewat + peron pejalan kaki di bawah
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x8e98aa, metalness: 0.35, roughness: 0.55 });
    const LEN = 440, gap = 8, half = LEN / 2 - gap, DW = 44;
    for (const sg of [1, -1]) {
      const zc = sg * (gap + half / 2);
      const deck = new THREE.Mesh(new THREE.BoxGeometry(DW, 5, half), deckMat); deck.position.set(0, 8, zc); supportGroup.add(deck);
      for (const sx of [-1, 1]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(0.6, 1.6, half), frameMat); rail.position.set(sx * (DW / 2 - 0.5), 11.3, zc); supportGroup.add(rail); }
    }
    const plat = new THREE.Mesh(new THREE.BoxGeometry(DW - 6, 1.2, gap * 2 + 6), deckMat); plat.position.set(0, 8.4, 0); supportGroup.add(plat);
    for (const pz of [-190, -120, -60, 60, 120, 190]) { const pier = new THREE.Mesh(new THREE.BoxGeometry(30, 8, 8), baseMat); pier.position.set(0, 4, pz); supportGroup.add(pier); }
  }

  // kabin
  CAB_SCALE = new THREE.Vector3(...M.cab.s);
  CAB_GLOW_SCALE = CAB_SCALE.clone().multiplyScalar(0.88);
  cabinGlass = new THREE.InstancedMesh(
    M.cab.shape === 'box' ? new THREE.BoxGeometry(2, 2, 2) : new THREE.SphereGeometry(1, 26, 18),
    new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.1, roughness: 0.12, transparent: true, opacity: 0.38, depthWrite: false, clearcoat: 1, clearcoatRoughness: 0.1 }),
    N_CABIN
  );
  cabinGlow = new THREE.InstancedMesh(M.cab.shape === 'box' ? new THREE.BoxGeometry(2, 2, 2) : new THREE.SphereGeometry(1, 18, 12), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: true }), N_CABIN);
  cabinGlass.renderOrder = 2;
  {
    const tint = new THREE.Color(M.cabin);
    for (let i = 0; i < N_CABIN; i++) { cabinGlass.setColorAt(i, tint); cabinGlow.setColorAt(i, tint); }
  }
  cabinFrame = new THREE.InstancedMesh(
    makeCabinFrame(M.cab),
    new THREE.MeshStandardMaterial({ color: 0x3a4252, metalness: 0.65, roughness: 0.35 }),
    N_CABIN
  );
  cabinFrame.frustumCulled = false;
  cabinFrame.castShadow = true;
  scene.add(cabinGlass, cabinGlow, cabinFrame);

  // lampu
  lamps = [];
  const addLamp = (x, y, z, k, sc) => {
    const r = Math.hypot(x, y);
    lamps.push({ x, y, z, th: frac(Math.atan2(y, x) / TAU), r: r / (R + 2), rnd: rand(), k, sc });
  };
  const nRim = Math.round((TAU * R) / 3.3), nIn = Math.round(nRim / 2), ls = Math.max(0.7, f);
  for (const side of [1, -1]) {
    for (let i = 0; i < nRim; i++) { const a = (i / nRim) * TAU; addLamp(Math.cos(a) * (R + 2.2 * ls), Math.sin(a) * (R + 2.2 * ls), side * SIDE, i, ls); }
    for (let i = 0; i < nIn; i++) { const a = (i / nIn) * TAU; addLamp(Math.cos(a) * (ri - 1.6), Math.sin(a) * (ri - 1.6), side * SIDE, i, 0.8 * ls); }
    for (let i = 0; i < 24; i++) { const a = (i / 24) * TAU; addLamp(Math.cos(a) * (hubR * 1.16), Math.sin(a) * (hubR * 1.16), side * hz * 1.3, i, 0.8 * ls); }
  }
  {
    let k = 0;
    for (const [hub, rim, i] of spokeEnds) {
      if (i % 2) continue;
      for (let j = 0; j < 12; j++) {
        const fr = 0.16 + (j / 11) * 0.78;
        const v = new THREE.Vector3().lerpVectors(hub, rim, fr);
        addLamp(v.x, v.y, v.z + Math.sign(v.z) * 0.5, k++, 0.65 * ls);
      }
    }
  }
  NL = lamps.length;
  lampMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(RUAS > 40 ? 1 : 1.4, RUAS > 40 ? 8 : 6, RUAS > 40 ? 6 : 4), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: true }), NL);
  lampMesh.instanceMatrix.setUsage(THREE.StaticDrawUsage);
  for (let i = 0; i < NL; i++) {
    const L = lamps[i];
    _m.compose(_p.set(L.x, L.y, L.z), noRot, _s.setScalar(L.sc));
    lampMesh.setMatrixAt(i, _m);
    lampMesh.setColorAt(i, new THREE.Color(0xffffff));
  }
  lampMesh.frustumCulled = false;
  wheel.add(lampMesh);

  // bayangan & cahaya sorot
  wheel.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  lampMesh.castShadow = false;
  supportGroup.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  cabinGlow.castShadow = true;
  glowFront.position.y = H; glowBack.position.y = H;
  if (lobbyGroup) lobbyGroup.visible = !M.bridge && !M.noLobby;
}
buildWheel(MODELS[0]);

/* ───────────── Pengunjung berlalu-lalang ───────────── */
const PEOPLE = 170, PSCALE = 1.1, PLAZA_Y = 2.7;
const pGroup = new THREE.Group();
scene.add(pGroup);
const pMat = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 });
const pTorso = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.27, 0.55, 3, 8), pMat, PEOPLE);
const pHead = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 10, 8), pMat, PEOPLE);
const pLegs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.15, 0.85, 0.17).translate(0, -0.425, 0), pMat, PEOPLE * 2);
const pArms = new THREE.InstancedMesh(new THREE.BoxGeometry(0.1, 0.6, 0.12).translate(0, -0.3, 0), pMat, PEOPLE * 2);
[pTorso, pHead, pLegs, pArms].forEach((m) => { m.frustumCulled = false; pGroup.add(m); });
const pick = (a) => a[(Math.random() * a.length) | 0];
const SHIRTS = ['#e5484d', '#3b82f6', '#f5c542', '#34d399', '#f8fafc', '#a78bfa', '#fb923c', '#14b8a6', '#ef4444', '#1f2937'].map((c) => new THREE.Color(c));
const PANTS = ['#1e293b', '#334155', '#475569', '#78350f', '#0f172a', '#3f3f46'].map((c) => new THREE.Color(c));
const SKINS = ['#f1c9a5', '#d9a07a', '#a9724b', '#7a4b2f', '#f6d7bd'].map((c) => new THREE.Color(c));
const LOBBY_RECT = { x0: -31.6, x1: 31.6, z0: 0, z1: 24.0 };   // badan gedung lobi (dunia)
const inLobby = (x, z) => x > LOBBY_RECT.x0 && x < LOBBY_RECT.x1 && z > LOBBY_RECT.z0 && z < LOBBY_RECT.z1;
function lineBlocked(x0, z0, x1, z1) {
  for (let i = 1; i < 14; i++) {
    const t = i / 14;
    if (inLobby(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)) return true;
  }
  return false;
}
const people = [];
function pickTarget(p) {
  if (p.z > 26 && Math.random() < 0.28) {            // antre masuk lobi
    p.mode = 'enter'; p.tx = (Math.random() - 0.5) * 8; p.tz = 24.8;
    if (!lineBlocked(p.x, p.z, p.tx, p.tz)) return;
  }
  p.mode = 'walk';
  for (let k = 0; k < 40; k++) {
    let x, z;
    if (Math.random() < 0.4) { x = (Math.random() - 0.5) * 150; z = 26 + Math.random() * 60; }   // plaza depan lobi
    else { const a = Math.random() * TAU, rr = 14 + Math.sqrt(Math.random()) * 165; x = Math.cos(a) * rr; z = Math.sin(a) * rr; }
    if (Math.hypot(x, z) > 182 || inLobby(x, z) || lineBlocked(p.x, p.z, x, z)) continue;
    p.tx = x; p.tz = z;
    return;
  }
  p.tx = p.x; p.tz = p.z + 1;
}
for (let i = 0; i < PEOPLE; i++) {
  const p = { x: 0, z: 0, h: Math.random() * TAU, phase: Math.random() * TAU, speed: (1.1 + Math.random() * 0.8) * 1.4, state: 'walk', timer: 0, mode: 'walk', tx: 0, tz: 0 };
  do {
    if (Math.random() < 0.45) { p.x = (Math.random() - 0.5) * 150; p.z = 26 + Math.random() * 60; }
    else { const a = Math.random() * TAU, rr = 14 + Math.sqrt(Math.random()) * 165; p.x = Math.cos(a) * rr; p.z = Math.sin(a) * rr; }
  } while (Math.hypot(p.x, p.z) > 182 || inLobby(p.x, p.z));
  pickTarget(p);
  people.push(p);
  const shirt = pick(SHIRTS), pants = pick(PANTS);
  pTorso.setColorAt(i, shirt);
  pHead.setColorAt(i, pick(SKINS));
  pLegs.setColorAt(i * 2, pants); pLegs.setColorAt(i * 2 + 1, pants);
  pArms.setColorAt(i * 2, shirt); pArms.setColorAt(i * 2 + 1, shirt);
}
const _PM = new THREE.Matrix4(), _LM = new THREE.Matrix4(), _MM = new THREE.Matrix4();
const _pq = new THREE.Quaternion(), _pp = new THREE.Vector3(), _ps = new THREE.Vector3(), _Yp = new THREE.Vector3(0, 1, 0);
function setPart(mesh, idx, ox, oy, swing) {
  _LM.makeRotationX(swing);
  _LM.setPosition(ox, oy, 0);
  _MM.multiplyMatrices(_PM, _LM);
  mesh.setMatrixAt(idx, _MM);
}
function updatePeople(dt) {
  if (!pGroup.visible) return;
  for (let i = 0; i < PEOPLE; i++) {
    const p = people[i];
    let moving = false;
    if (p.state === 'inside') {
      p.timer -= dt;
      if (p.timer <= 0) { p.state = 'walk'; p.x = (Math.random() - 0.5) * 6; p.z = 24.8; p.h = 0; p.mode = 'walk'; pickTarget(p); }
    } else if (p.state === 'idle') {
      p.timer -= dt;
      if (p.timer <= 0) { p.state = 'walk'; pickTarget(p); }
    } else {
      const dx = p.tx - p.x, dz = p.tz - p.z, d = Math.hypot(dx, dz);
      if (d < 0.9) {
        if (p.mode === 'enter') { p.state = 'inside'; p.timer = 4 + Math.random() * 10; }
        else { p.state = 'idle'; p.timer = Math.random() * 4; }
      } else {
        let diff = Math.atan2(dx, dz) - p.h;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        p.h += diff * Math.min(1, dt * 6);
        p.x += Math.sin(p.h) * p.speed * dt;
        p.z += Math.cos(p.h) * p.speed * dt;
        moving = true;
        p.phase += p.speed * dt * 2.6;
      }
    }
    if (p.state === 'inside') {
      _PM.makeScale(0.0001, 0.0001, 0.0001);
    } else {
      _pq.setFromAxisAngle(_Yp, p.h);
      _pp.set(p.x, PLAZA_Y + (moving ? Math.abs(Math.sin(p.phase)) * 0.04 : 0), p.z);
      _ps.setScalar(PSCALE);
      _PM.compose(_pp, _pq, _ps);
    }
    const sw = moving ? Math.sin(p.phase) * 0.62 : 0;
    setPart(pTorso, i, 0, 1.15, 0);
    setPart(pHead, i, 0, 1.82, 0);
    setPart(pLegs, i * 2, -0.12, 0.85, sw);
    setPart(pLegs, i * 2 + 1, 0.12, 0.85, -sw);
    setPart(pArms, i * 2, -0.36, 1.55, -sw * 0.8);
    setPart(pArms, i * 2 + 1, 0.36, 1.55, sw * 0.8);
  }
  pTorso.instanceMatrix.needsUpdate = true; pHead.instanceMatrix.needsUpdate = true;
  pLegs.instanceMatrix.needsUpdate = true; pArms.instanceMatrix.needsUpdate = true;
}
updatePeople(0.016);


/* ───────────── Bantuan untuk mode baru ───────────── */
const _c3 = new THREE.Color();
const H1 = (n) => frac(Math.sin(n * 127.1 + 311.7) * 43758.5453);
// lampu pelek untuk mode karakter: warna tema + kejaran pelan
const themed = (r0, g0, b0, sp) => (th, r, rnd, k, t, c, c2, hue, out) => {
  const q = 0.5 + 0.5 * Math.sin(TAU * (th * 6 - t * sp));
  out.setRGB(r0, g0, b0).multiplyScalar(0.2 + 0.8 * q * q);
};
const tri = (u, v, ax, ay, bx, by, cx, cy) => {
  const d1 = (u - bx) * (ay - by) - (ax - bx) * (v - by);
  const d2 = (u - cx) * (by - cy) - (bx - cx) * (v - cy);
  const d3 = (u - ax) * (cy - ay) - (cx - ax) * (v - ay);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
};
const ell = (u, v, cx, cy, rx, ry) => ((u - cx) / rx) ** 2 + ((v - cy) / ry) ** 2 < 1;

function spriteSmile(u, v, t, o) {
  o.setRGB(0.02, 0.03, 0.07);
  const d = Math.hypot(u, v);
  if (d >= 0.92) return;
  o.setRGB(1.5, 1.15, 0.1);
  if (d > 0.82) o.setRGB(1.3, 0.7, 0.05);
  const blink = frac(t / 3.2) < 0.06;
  for (const sx of [-0.33, 0.33]) {
    if (blink ? (Math.abs(u - sx) < 0.14 && Math.abs(v - 0.28) < 0.025) : ell(u, v, sx, 0.28, 0.1, 0.17)) o.setRGB(0.05, 0.03, 0.02);
    if (Math.hypot(u - sx * 1.65, v + 0.1) < 0.1) o.setRGB(1.7, 0.5, 0.4);
  }
  const md = Math.hypot(u, v - 0.05);
  if (v < -0.12 && md > 0.42 && md < 0.58) o.setRGB(0.3, 0.05, 0.02);
}
function spriteHeart(u, v, t, o) {
  o.setRGB(0.04, 0.02, 0.06);
  const a = Math.sin(t * TAU * 1.1), b = Math.sin(t * TAU * 1.1 - 0.9);
  const s = 1 + 0.14 * Math.pow(Math.max(0, a), 6) + 0.08 * Math.pow(Math.max(0, b), 6);
  const x = u * 1.25 / s, y = (v * 1.2 + 0.2) / s;
  if ((x * x + y * y - 1) ** 3 - x * x * y * y * y < 0) {
    o.setRGB(1.7, 0.08, 0.2);
    if (Math.hypot(u + 0.38, v - 0.3) < 0.15) o.setRGB(1.9, 1.0, 1.0);
  }
}
function spriteCat(u, v, t, o) {
  o.setRGB(0.02, 0.03, 0.07);
  for (const sx of [-1, 1]) {
    const ux = u * sx;
    if (tri(ux, v, 0.2, 0.3, 0.8, 0.3, 0.62, 0.92)) o.setRGB(1.5, 0.65, 0.08);
    if (tri(ux, v, 0.34, 0.36, 0.64, 0.36, 0.58, 0.72)) o.setRGB(1.7, 0.5, 0.6);
  }
  if (ell(u, v, 0, -0.08, 0.78, 0.62)) {
    o.setRGB(1.5, 0.65, 0.08);
    if (v > 0.36 && v < 0.55 && (Math.abs(u) < 0.04 || Math.abs(Math.abs(u) - 0.17) < 0.035)) o.setRGB(0.9, 0.3, 0.03);
    const blink = frac(t / 2.6) < 0.07;
    for (const sx of [-0.33, 0.33]) {
      if (ell(u, v, sx, 0.12, 0.12, blink ? 0.02 : 0.16)) { o.setRGB(0.2, 1.5, 0.3); if (!blink && Math.abs(u - sx) < 0.025) o.setRGB(0.02, 0.03, 0.02); }
    }
    if (tri(u, v, -0.08, -0.04, 0.08, -0.04, 0, -0.14)) o.setRGB(1.8, 0.5, 0.6);
    for (const sx of [-1, 1]) { const md = Math.hypot(u - sx * 0.1, v + 0.2); if (v < -0.2 && md > 0.07 && md < 0.11) o.setRGB(0.3, 0.06, 0.02); }
  }
  for (const sx of [-1, 1]) {
    const ux = u * sx;
    if (ux > 0.4 && ux < 0.96) for (const sl of [-0.12, 0, 0.12]) if (Math.abs(v - (-0.12 + sl * (ux - 0.4))) < 0.022) o.setRGB(1.3, 1.3, 1.3);
  }
}
function spriteRobot(u, v, t, o) {
  o.setRGB(0.02, 0.03, 0.07);
  if (Math.abs(u) < 0.55 && Math.abs(v - 0.0) < 0.5) {
    o.setRGB(0.55, 0.7, 1.0);
    if (Math.abs(u) < 0.47 && Math.abs(v) < 0.42) o.setRGB(0.25, 0.32, 0.5);
    const blink = frac(t / 2.8) < 0.07;
    for (const sx of [-0.25, 0.25]) if (Math.abs(u - sx) < 0.11 && Math.abs(v - 0.15) < (blink ? 0.02 : 0.11)) o.setRGB(0.2, 1.7, 1.9);
    if (Math.abs(u) < 0.3 && Math.abs(v + 0.25) < 0.07) o.setRGB((Math.floor((u + 0.3) * 8 + t * 4) & 1) ? 0.2 : 1.3, 1.4, 0.3);
  }
  if (Math.abs(Math.abs(u) - 0.62) < 0.07 && Math.abs(v) < 0.15) o.setRGB(0.55, 0.7, 1.0);
  if (Math.abs(u) < 0.03 && v > 0.5 && v < 0.75) o.setRGB(0.7, 0.7, 0.8);
  if (Math.hypot(u, v - 0.82) < 0.1) o.setRGB(Math.sin(t * 6) > 0 ? 1.9 : 0.3, 0.1, 0.1);
  if (Math.abs(u) < 0.2 && v < -0.5 && v > -0.62) o.setRGB(0.55, 0.7, 1.0);
}
function fishAt(u, v, cx, cy, sc, dir, body, fin) {
  const lu = (u - cx) * dir / sc, lv = (v - cy) / sc;
  if (lu > 0.1 && lu < 0.18 && ell(lu, lv, 0, 0, 0.42, 0.22) && false) return null;
  if (Math.hypot(lu - 0.24, lv - 0.06) < 0.045) return [1.8, 1.8, 1.8];
  if (ell(lu, lv, 0, 0, 0.42, 0.22)) return Math.abs(lu + 0.05) < 0.04 ? [1.6, 1.6, 1.6] : body;
  if (lu < -0.35 && lu > -0.75 && Math.abs(lv) < (-lu - 0.3) * 0.55) return fin;
  if (tri(lu, lv, -0.1, 0.18, 0.15, 0.18, 0.0, 0.4)) return fin;
  return null;
}
function spriteFish(u, v, t, o) {
  o.setRGB(0.0, 0.05 + 0.04 * (v + 1), 0.25);
  for (let i = 0; i < 5; i++) {
    const bx = -0.7 + i * 0.35 + 0.05 * Math.sin(t * 2 + i), by = ((t * 0.3 + i * 0.37) % 1) * 2 - 1;
    if (Math.hypot(u - bx, v - by) < 0.07) o.setRGB(0.6, 1.0, 1.4);
  }
  const f2 = fishAt(u, v, -(1.4 - ((t * 0.2 + 0.5) % 1) * 2.8), -0.5 + 0.1 * Math.sin(t * 2), 0.65, -1, [0.2, 1.3, 0.7], [0.1, 0.8, 0.5]);
  if (f2) o.setRGB(f2[0], f2[1], f2[2]);
  const f1 = fishAt(u, v, -1.4 + ((t * 0.28) % 1) * 2.8, 0.1 + 0.15 * Math.sin(t * 1.5), 1, 1, [1.7, 0.6, 0.05], [1.5, 0.4, 0.05]);
  if (f1) o.setRGB(f1[0], f1[1], f1[2]);
}
function spriteRocket(u, v, t, o) {
  o.setRGB(0.02, 0.03, 0.09);
  for (let i = 0; i < 12; i++) {
    const sx = H1(i) * 2 - 1, sy = (((H1(i + 50) * 2 - t * (0.4 + H1(i + 9) * 0.5)) % 2) + 2) % 2 - 1;
    if (Math.abs(u - sx) < 0.03 && Math.abs(v - sy) < 0.07) o.setRGB(0.9, 0.9, 1.2);
  }
  const cx = 0.04 * Math.sin(t * 3), vv = v + 0.02 * Math.sin(t * 17);
  const fl = 0.8 + 0.3 * Math.sin(t * 30), fy = -0.62 - vv;
  if (fy > 0 && fy < 0.55 * fl && Math.abs(u - cx) < 0.14 * (1 - fy / (0.55 * fl))) o.setRGB(1.8, 0.4 + 1.2 * (1 - fy / (0.55 * fl)), 0.1);
  for (const sx of [-1, 1]) if (tri((u - cx) * sx, vv, 0.16, -0.1, 0.46, -0.62, 0.16, -0.46)) o.setRGB(1.7, 0.1, 0.1);
  if (ell(u, vv, cx, 0, 0.22, 0.62)) {
    o.setRGB(1.5, 1.5, 1.6);
    if (vv > 0.36) o.setRGB(1.8, 0.1, 0.1);
    const wd = Math.hypot(u - cx, vv - 0.1);
    if (wd < 0.12) o.setRGB(0.6, 0.6, 0.7);
    if (wd < 0.09) o.setRGB(0.2, 1.0, 1.6);
  }
}

/* ───────────── 22 mode lampu ───────────── */
const WHITE = new THREE.Color(1, 1, 1);
// fn(th, r, rnd, k, t, c, c2, hue, out)
const MODES = [
  ['Terang',      (th, r, rnd, k, t, c, c2, hue, out) => { out.copy(c); }],
  ['Kedip',     (th, r, rnd, k, t, c, c2, hue, out) => { out.copy(c).multiplyScalar(Math.sin(t * TAU * 1.1) > 0 ? 1 : 0.04); }],
  ['Komet',   (th, r, rnd, k, t, c, c2, hue, out) => { const d = frac(t * 0.3 - th * 2); out.copy(c).multiplyScalar(0.05 + Math.exp(-d * 5) * 1.5); }],
  ['Pelangi',   (th, r, rnd, k, t, c, c2, hue, out) => { out.setHSL(frac(th + t * 0.12), 1, 0.5, THREE.SRGBColorSpace); }],
  ['Denyut',       (th, r, rnd, k, t, c, c2, hue, out) => { out.copy(c).multiplyScalar(0.12 + 0.88 * (0.5 + 0.5 * Math.sin(t * TAU * 0.45))); }],
  ['Bintang',   (th, r, rnd, k, t, c, c2, hue, out) => {
    const s = Math.sin(t * (2.5 + rnd * 5) + rnd * 60);
    out.copy(c).multiplyScalar(s > 0.6 ? 1.7 : 0.08);
    if (s > 0.9) out.lerp(WHITE, 0.55);
  }],
  ['Ombak',    (th, r, rnd, k, t, c, c2, hue, out) => { const w = 0.5 + 0.5 * Math.sin(TAU * (r * 2.5 - t * 0.5)); out.copy(c).multiplyScalar(0.08 + 0.92 * w * w); }],
  ['Dua Warna', (th, r, rnd, k, t, c, c2, hue, out) => { out.copy(((k + Math.floor(t * 2.2)) & 1) ? c : c2).multiplyScalar(0.9); }],
  ['Kincir',      (th, r, rnd, k, t, c, c2, hue, out) => { const s = Math.floor(frac(th + t * 0.08) * 8); out.copy(s & 1 ? c2 : c); }],
  ['Sirene',       (th, r, rnd, k, t, c, c2, hue, out) => {
    const flip = (Math.floor(t * 3) & 1) === 0, left = th < 0.5;
    out.copy(flip === left ? c : c2).multiplyScalar(frac(t * 3) < 0.7 ? 1 : 0.12);
  }],
  ['Spiral',       (th, r, rnd, k, t, c, c2, hue, out) => {
    const v = frac(th * 3 + r * 2 - t * 0.25);
    out.setHSL(frac(hue + v * 0.35), 1, 0.5, THREE.SRGBColorSpace).multiplyScalar(v < 0.5 ? 1 : 0.12);
  }],
  ['Warna-warni',      (th, r, rnd, k, t, c, c2, hue, out) => { out.setHSL(frac(hue + t * 0.07 + th * 0.35), 1, 0.55, THREE.SRGBColorSpace); }],
  ['Kembang Api', (th, r, rnd, k, t, c, c2, hue, out) => {
    out.setRGB(0.03, 0.03, 0.05);
    for (let b = 0; b < 3; b++) {
      const tt = t * 1.1 + b / 3, s = Math.floor(tt), p = tt - s, id = s * 3 + b;
      const w = 0.05 + 0.14 * Math.sqrt(p);
      let d = Math.abs(th - H1(id)); d = Math.min(d, 1 - d);
      const I = Math.exp(-(d * d) / (w * w)) * Math.pow(1 - p, 1.5) * 2.2 * (0.65 + 0.35 * Math.sin(t * 20 + rnd * 50));
      if (I > 0.01) { _c3.setHSL(H1(id + 7), 1, 0.55, THREE.SRGBColorSpace); out.r += _c3.r * I; out.g += _c3.g * I; out.b += _c3.b * I; }
    }
  }],
  ['Radar', (th, r, rnd, k, t, c, c2, hue, out) => {
    const d = frac(frac(t * 0.35) - th), I = Math.exp(-d * 5) * 1.6;
    out.setRGB(0.02 + 0.25 * I, 0.04 + 1.5 * I, 0.02 + 0.35 * I);
    if (rnd > 0.93) { const q = Math.exp(-d * 2.2) * 0.9; out.r += 0.8 * q; out.g += 0.8 * q; out.b += 0.8 * q; }
  }],
  ['Api', (th, r, rnd, k, t, c, c2, hue, out) => {
    const h = (Math.sin(th * TAU) * r + 1) / 2;
    const n = 0.5 + 0.5 * Math.sin(t * 7 + rnd * 40) * Math.sin(t * 3.1 + rnd * 17);
    const I = Math.min(1.4, Math.max(0.03, 1.15 - h * 1.1 + (n - 0.5) * 0.55));
    out.setRGB(1.7 * I, 1.1 * I * I, 0.1 * I * I * I);
  }],
  ['Laut', (th, r, rnd, k, t, c, c2, hue, out) => {
    const x = Math.cos(th * TAU) * r, y = Math.sin(th * TAU) * r;
    const w = 0.5 + 0.5 * Math.sin(TAU * (y * 0.9 - t * 0.35) + x * 2);
    out.setRGB(0.9 * Math.pow(w, 6), 0.25 + 0.9 * w * w, 0.8 + 0.6 * w);
  }],
  ['Senyum', themed(1.5, 1.1, 0.1, 0.6), spriteSmile],
  ['Hati', themed(1.6, 0.1, 0.3, 0.9), spriteHeart],
  ['Kucing', themed(1.5, 0.65, 0.08, 0.5), spriteCat],
  ['Robot', themed(0.2, 1.1, 1.6, 1.2), spriteRobot],
  ['Ikan', themed(0.1, 0.7, 1.6, 0.4), spriteFish],
  ['Roket', themed(1.6, 0.35, 0.15, 1.6), spriteRocket],
];

/* ───────────── Layar karakter (lampu piksel di tengah roda, tidak ikut berputar) ───────────── */
const SCR_N = 26;
let scrCells = [], screenMesh = null;
function buildScreen() {
  if (screenMesh) { scene.remove(screenMesh); screenMesh.geometry.dispose(); screenMesh.material.dispose(); }
  const sp = (2 * (R - 8)) / SCR_N, half = SCR_N * sp / 2;
  scrCells = [];
  for (let j = 0; j < SCR_N; j++) for (let i = 0; i < SCR_N; i++) {
    const x = (i - (SCR_N - 1) / 2) * sp, y = ((SCR_N - 1) / 2 - j) * sp;
    if (Math.hypot(x, y) <= R - 9) scrCells.push({ x, y, u: x / half, v: y / half });
  }
  screenMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(RUAS > 40 ? 1 : 1.4, RUAS > 40 ? 8 : 6, RUAS > 40 ? 6 : 4), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: true }), scrCells.length);
  screenMesh.frustumCulled = false;
  scrCells.forEach((c, i) => {
    _m.compose(_p.set(c.x, H + c.y, 0), noRot, _s.setScalar(sp * 0.32));
    screenMesh.setMatrixAt(i, _m);
    screenMesh.setColorAt(i, new THREE.Color(0, 0, 0));
  });
  screenMesh.visible = false;
  scene.add(screenMesh);
}
buildScreen();

/* ───────────── UI ───────────── */
const modesEl = $('modes');
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '='];
const MODE_ICONS = ['💡', '✨', '☄️', '🌈', '💓', '⭐', '🌊', '🎀', '🌀', '🚨', '🍭', '🎨', '🎆', '📡', '🔥', '🐚', '😀', '❤️', '🐱', '🤖', '🐟', '🚀'];
MODES.forEach(([name], i) => {
  const b = document.createElement('button');
  b.className = 'tile';
  b.innerHTML = `<span class="e">${MODE_ICONS[i]}</span><span>${name}</span><i class="lk">🔒</i>`;
  b.title = KEYS[i] ? `Tombol ${KEYS[i]}` : MODES[i][0];
  b.addEventListener('click', () => { setMode(i); if (eco.ownsMode(i)) eco.equipMode(i); });
  modesEl.appendChild(b);
});
function setMode(i, dir = 0) {
  let n = (i + MODES.length) % MODES.length;
  if (!eco.ownsMode(n)) {
    if (!dir) { openTT(); return; }                 // dipilih langsung (klik/tombol): buka Garasi
    for (let k = 0; k < MODES.length && !eco.ownsMode(n); k++) n = (n + dir + MODES.length) % MODES.length; // otomatis: lewati yang terkunci
  }
  state.mode = n;
  [...modesEl.children].forEach((b, j) => b.classList.toggle('active', j === state.mode));
  screenMesh.visible = !!MODES[state.mode][2];
  $('modeName').textContent = `${MODE_ICONS[state.mode]} ${MODES[state.mode][0]}`;
}
function pickFromGarage(it) {
  if (it.meta.modelId) { const i = MODELS.findIndex((m) => m.id === it.meta.modelId); if (i >= 0) setModel(i); }
  else if (it.meta.modeIndex != null) setMode(it.meta.modeIndex);
}
function openTT() { if (!eco.openGarage({ onPick: pickFromGarage })) setHint('Garasi belum siap'); }
function paintCoins() {
  const n = $('coinN'); if (n) n.textContent = eco.coins(); const b = $('btnKoin'); if (b) b.style.display = eco.TT ? '' : 'none';
  [...modesEl.children].forEach((c, i) => c.classList.toggle('locked', !eco.ownsMode(i)));
  [...($('models') ? $('models').children : [])].forEach((c, i) => c.classList.toggle('locked', !eco.ownsModel(MODELS[i].id)));
}
setMode(0);

/* ───────────── Ganti model bianglala ───────────── */
const modelsEl = $('models');
MODELS.forEach((M, i) => {
  const b = document.createElement('button');
  b.className = 'tile';
  b.innerHTML = `<span class="e">${M.icon}</span><span>${M.name}</span><i class="lk">🔒</i>`;
  b.title = `${M.name} — ${M.info}`;
  b.addEventListener('click', () => { if (!eco.ownsModel(M.id)) { openTT(); return; } setModel(i); eco.equipModel(M.id); });
  modelsEl.appendChild(b);
});
let modelIdx = 0;
function setModel(i, keepView) {
  modelIdx = (i + MODELS.length) % MODELS.length;
  const M = MODELS[modelIdx];
  if (typeof person !== 'undefined' && person.riding >= 0) stopRide();
  buildWheel(M);
  buildScreen();
  setFrameColor(M.frame);
  setCabinColor(M.cabin);
  setMode(state.mode);
  [...modelsEl.children].forEach((b, j) => b.classList.toggle('active', j === modelIdx));
  $('modelInfo').textContent = `${M.name} — ${M.info}`;
  if (!keepView) {
    const dir = camera.position.clone().sub(controls.target).setY(0).normalize();
    controls.target.set(0, H - 6, 0);
    camera.position.set(dir.x * R * 3.2, H * 0.62, dir.z * R * 3.2);
    controls.update();
  }
  renderer.shadowMap.needsUpdate = true;
}

function setSpeed(v) {
  state.rpm = v;
  $('speed').value = v;
  $('outSpeed').textContent = v <= 0 ? '— diam' : v < 0.4 ? '— pelan 🐢' : v < 1.2 ? '— sedang 🚶' : v < 3 ? '— cepat 🐇' : '— ngebut 🚀';
}
$('speed').addEventListener('input', (e) => setSpeed(+e.target.value));
document.querySelectorAll('#speedChips button').forEach((b) => b.addEventListener('click', () => setSpeed(+b.dataset.speed)));
setSpeed(state.rpm);

function setPlaying(p) {
  state.playing = p;
  $('btnPlay').innerHTML = p ? '<span class="ic">⏸️</span><span>Berhenti</span>' : '<span class="ic">▶️</span><span>Jalan</span>';
  $('btnPlay').classList.toggle('stop', p);
  $('btnPlay').classList.toggle('go', !p);
}
$('btnPlay').addEventListener('click', () => setPlaying(!state.playing));
$('btnReverse').addEventListener('click', () => { state.dir *= -1; });

$('tempo').addEventListener('input', (e) => { state.tempo = +e.target.value; $('outTempo').textContent = `${state.tempo.toFixed(2)}×`; });
$('bright').addEventListener('input', (e) => { state.bright = +e.target.value; $('outBright').textContent = `${state.bright.toFixed(2)}×`; });
$('outTempo').textContent = '1.00×';
$('outBright').textContent = '2.00×';
$('autoMode').addEventListener('change', (e) => { state.auto = e.target.checked; autoTimer = 0; });

function setLightColor(hex) {
  lightHex.v = hex;
  state.lightColor.set(hex);
  $('colLight').value = hex;
}
$('colLight').addEventListener('input', (e) => setLightColor(e.target.value));
const cabinTint = new THREE.Color('#8fd3ff');
function setCabinColor(hex) {
  const c = new THREE.Color(hex);
  for (let i = 0; i < N_CABIN; i++) cabinGlass.setColorAt(i, c);
  cabinGlass.instanceColor.needsUpdate = true;
  cabinTint.copy(c);
  $('colCabin').value = hex;
}
function setFrameColor(hex) { frameMat.color.set(hex); $('colFrame').value = hex; }
$('colFrame').addEventListener('input', (e) => setFrameColor(e.target.value));
$('colCabin').addEventListener('input', (e) => setCabinColor(e.target.value));
function makeSwatches(id, colors, fn) {
  const box = $(id);
  colors.forEach((hex) => {
    const b = document.createElement('button');
    b.style.background = hex;
    b.title = hex;
    b.setAttribute('aria-label', `Warna ${hex}`);
    b.addEventListener('click', () => { fn(hex); [...box.children].forEach((x) => x.classList.toggle('sel', x === b)); });
    box.appendChild(b);
  });
}
makeSwatches('swLight', ['#38bdf8', '#ff3b6b', '#ffb020', '#4ade80', '#a78bfa', '#ffffff', '#ff7a1a'], setLightColor);
makeSwatches('swFrame', ['#c9d2e0', '#ffffff', '#ffd166', '#ff6b6b', '#4ecdc4', '#a78bfa', '#3b4252'], setFrameColor);
makeSwatches('swCabin', ['#8fd3ff', '#ffb3c7', '#ffe08a', '#b8f2c9', '#d4b8ff', '#ffffff', '#ff9f68'], setCabinColor);

$('chkPeople').addEventListener('change', (e) => { pGroup.visible = e.target.checked; });
function setWaterReflection(on) { waterReal.visible = on; water.visible = !on; }
$('chkWater').addEventListener('change', (e) => setWaterReflection(e.target.checked));
$('chkWater').checked = false; setWaterReflection(false); // default mati (berat)
$('chkBloom').addEventListener('change', (e) => { bloom.enabled = e.target.checked; });
$('chkOrbit').addEventListener('change', (e) => { controls.autoRotate = e.target.checked; });

const panel = $('panel'), tgl = $('togglePanel');
function setPanel(open) {
  panel.classList.toggle('closed', !open);
  tgl.classList.toggle('show', !open);
  tgl.setAttribute('aria-expanded', String(open));
}
tgl.addEventListener('click', () => setPanel(true));
$('closePanel').addEventListener('click', () => setPanel(false));
if (window.innerWidth <= 720) setPanel(false);


/* ───────────── Waktu: pagi / siang / sore / malam ───────────── */
const TIMES = [
  { label: '🌅 Pagi', name: 'Pagi',
    top: '#3f7cc0', mid: '#86b6e0', hor: '#ffcf9f', fog: '#d9d3cf', fogD: 0.0005,
    hemiSky: '#bcd6f5', hemiGnd: '#5a6070', hemiI: 1.3, sun: '#ffe2b8', sunI: 2.4,
    ldir: [0.6, 0.4, 0.55], dir: [0.5, 0.2, -0.85], disc: [5, 3.6, 2], discS: 75,
    star: 0, win: 0.08, bld: '#66748f', water: '#2b6a90', glow: 0.25, bloomS: 0.45, bloomT: 0.85, expo: 1.0 },
  { label: '☀️ Siang', name: 'Siang',
    top: '#1f6fd0', mid: '#5aa5ee', hor: '#cfe6fb', fog: '#c3dbf0', fogD: 0.0004,
    hemiSky: '#cfe6ff', hemiGnd: '#6d7684', hemiI: 1.6, sun: '#fff6e8', sunI: 3.2,
    ldir: [0.2, 0.9, 0.4], dir: [0.25, 0.92, -0.3], disc: [6, 5.6, 4.6], discS: 80,
    star: 0, win: 0, bld: '#7a88a5', water: '#1d6396', glow: 0.12, bloomS: 0.35, bloomT: 0.9, expo: 0.95 },
  { label: '🌇 Sore', name: 'Sore',
    top: '#2a2f6e', mid: '#a34a6a', hor: '#ff9040', fog: '#b8758a', fogD: 0.0006,
    hemiSky: '#ffb07a', hemiGnd: '#3a2f4a', hemiI: 1.0, sun: '#ff9a55', sunI: 2.6,
    ldir: [-0.6, 0.3, 0.6], dir: [-0.7, 0.16, -0.7], disc: [6, 2.3, 0.7], discS: 95,
    star: 0.25, win: 0.6, bld: '#3d3452', water: '#3a3d6a', glow: 0.6, bloomS: 0.65, bloomT: 0.45, expo: 1.0 },
  { label: '🌙 Malam', name: 'Malam',
    top: '#03050f', mid: '#141a47', hor: '#5b3160', fog: '#1a1640', fogD: 0.00055,
    hemiSky: '#6f86c8', hemiGnd: '#0b0b1a', hemiI: 0.7, sun: '#9db5ff', sunI: 1.1,
    ldir: [-0.45, 0.75, 0.55], dir: [-0.5, 0.4, -0.75], disc: [1.6, 1.7, 2.0], discS: 45,
    star: 1, win: 1, bld: '#141a34', water: '#08121f', glow: 1, bloomS: 0.85, bloomT: 0.18, expo: 1.0 },
];
const COLOR_KEYS = ['top', 'mid', 'hor', 'fog', 'hemiSky', 'hemiGnd', 'sun', 'bld', 'water'];
const NUM_KEYS = ['fogD', 'hemiI', 'sunI', 'discS', 'star', 'win', 'glow', 'bloomS', 'bloomT', 'expo'];
function mkLook(o) {
  const t = {};
  COLOR_KEYS.forEach((k) => { t[k] = new THREE.Color(o[k]); });
  t.disc = new THREE.Color(o.disc[0], o.disc[1], o.disc[2]);
  t.dir = new THREE.Vector3(...o.dir).normalize();
  t.ldir = new THREE.Vector3(...o.ldir).normalize();
  NUM_KEYS.forEach((k) => { t[k] = o[k]; });
  return t;
}
const looks = TIMES.map(mkLook);
let timeIdx = 3;
const look = mkLook(TIMES[timeIdx]);
function stepLook(k) {
  const tg = looks[timeIdx];
  COLOR_KEYS.forEach((c) => look[c].lerp(tg[c], k));
  look.disc.lerp(tg.disc, k);
  look.dir.lerp(tg.dir, k).normalize();
  look.ldir.lerp(tg.ldir, k).normalize();
  NUM_KEYS.forEach((n) => { look[n] += (tg[n] - look[n]) * k; });
}
function applyLook() {
  const u = sky.material.uniforms;
  u.top.value.copy(look.top); u.mid.value.copy(look.mid); u.hor.value.copy(look.hor);
  scene.fog.color.copy(look.fog); scene.fog.density = look.fogD;
  hemi.color.copy(look.hemiSky); hemi.groundColor.copy(look.hemiGnd); hemi.intensity = look.hemiI;
  moon.color.copy(look.sun); moon.intensity = look.sunI; moon.position.copy(look.ldir).multiplyScalar(500);
  sunDisc.material.color.copy(look.disc); sunDisc.scale.setScalar(look.discS);
  starsObj.material.opacity = look.star; starsObj.visible = look.star > 0.01;
  bldMat.emissiveIntensity = look.win * 0.55;
  lobbyGlass.emissiveIntensity = look.win * 0.95;
  signMat.color.setScalar(0.35 + look.win * 1.7);
  water.material.color.copy(look.water);
  const wu = waterReal.material.uniforms;
  wu.waterColor.value.copy(look.water).multiplyScalar(0.55);
  wu.sunColor.value.copy(look.sun);
  wu.sunDirection.value.copy(look.dir);
  bloom.strength = look.bloomS; bloom.threshold = look.bloomT;
  renderer.toneMappingExposure = look.expo;
}
const timesEl = $('times');
TIMES.forEach((t, i) => {
  const b = document.createElement('button');
  const [em, ...rest] = t.label.split(' ');
  b.className = 'tile';
  b.innerHTML = `<span class="e">${em}</span><span>${rest.join(' ')}</span>`;
  b.title = t.name;
  b.addEventListener('click', () => setTime(i));
  timesEl.appendChild(b);
});
function setTime(i) {
  timeIdx = (i + TIMES.length) % TIMES.length;
  [...timesEl.children].forEach((b, j) => b.classList.toggle('active', j === timeIdx));
  $('timeName').textContent = TIMES[timeIdx].name;
}
setTime(timeIdx);
let timeAuto = false, timeTimer = 0;
$('autoTime').addEventListener('change', (e) => { timeAuto = e.target.checked; timeTimer = 0; });
applyLook();

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox' && e.target.type !== 'range') return;
  const idx = KEYS.indexOf(e.key);
  if (idx >= 0) setMode(idx);
  else if (e.key === '[') setMode(state.mode - 1, -1);
  else if (e.key === ']') setMode(state.mode + 1, 1);
  else if (e.key === 't' || e.key === 'T') setTime(timeIdx + 1);
  else if (e.key === ' ') { e.preventDefault(); setPlaying(!state.playing); }
});

// Suara sambutan opsional (dibuat dengan ElevenLabs): taruh file di assets/welcome.mp3
// Kontrol "Suara sambutan" hanya muncul bila file-nya ada.
{
  const au = new Audio('assets/welcome.mp3');
  au.volume = 0.9;
  au.addEventListener('canplaythrough', () => { $('audioRow').hidden = false; }, { once: true });
  $('chkAudio').addEventListener('change', (e) => {
    if (e.target.checked) { au.currentTime = 0; au.play().catch(() => {}); }
    else au.pause();
  });
  au.addEventListener('ended', () => { $('chkAudio').checked = false; });
}


/* ───────────── Musik (jingle TumbuhTahu) ───────────── */
const MUSIC_ID = 'N3jCIKXM1Fs';
{
  let yt = null, ready = false, gestured = false, needUnmute = false, justUnmuted = false;
  let toast = $('musicToast');
  if (!toast) { toast = document.createElement('div'); toast.id = 'musicToast'; toast.hidden = true; toast.textContent = '🔊 Ketuk layar untuk bunyikan musik'; document.body.appendChild(toast); }
  if (!document.getElementById('musicToastCss')) { const st = document.createElement('style'); st.id = 'musicToastCss'; st.textContent = '#musicToast{position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:30;padding:10px 18px;border-radius:999px;background:rgba(20,26,52,.92);color:#fff;font:600 15px system-ui,sans-serif;border:1px solid rgba(255,255,255,.25);pointer-events:none}#musicToast[hidden]{display:none}'; document.head.appendChild(st); }
  const btn = $('btnMusic'), note = $('musicNote'), st = $('musicState');
  const ytLink = ``;
  const setNote = (html) => { note.innerHTML = html; };
  btn.disabled = true;
  if (location.protocol === 'file:') {
    setNote('Musik tidak bisa diputar dari file lokal (<code>file://</code>). Buka lewat GitHub Pages atau server lokal (<code>python3 -m http.server</code>). ' + ytLink);
    $('musicBox').hidden = true;
  } else {
    window.onYouTubeIframeAPIReady = () => {
      yt = new YT.Player('ytplayer', {
        videoId: MUSIC_ID, width: '100%', height: '100%',
        playerVars: { playsinline: 1, rel: 0, modestbranding: 1, loop: 1, playlist: MUSIC_ID, autoplay: 1, mute: 1, origin: location.origin },
        events: {
          onReady: () => {
            ready = true; btn.disabled = false;
            yt.mute(); yt.setVolume(+$('vol').value); yt.playVideo(); needUnmute = true;
            toast.hidden = false;
          },
          onStateChange: (e) => {
            const playing = e.data === 1;
            btn.innerHTML = playing ? '<span class="ic">⏸️</span><span>Jeda musik</span>' : '<span class="ic">🎵</span><span>Putar musik</span>';
            st.textContent = playing ? '🎶 memutar' : e.data === 2 ? 'jeda' : '';
          },
          onError: () => setNote('Musik belum bisa dimuat. Cek koneksi internet. ' + ytLink),
        },
      });
    };
    const sc = document.createElement('script');
    sc.src = '/core/musik.js?v=5';
    sc.onerror = () => { setNote('Gagal memuat pemutar musik. ' + ytLink); $('musicBox').hidden = true; };
    document.head.appendChild(sc);
  }
  const doUnmute = () => { yt.unMute(); yt.setVolume(+$('vol').value); yt.playVideo(); needUnmute = false; toast.hidden = true; justUnmuted = true; setTimeout(() => { justUnmuted = false; }, 400); };
  const onFirstGesture = () => {
    if (!ready) { const iv = setInterval(() => { if (ready) { clearInterval(iv); doUnmute(); } }, 200); gestured = true; return; }
    if (needUnmute) doUnmute();
  };
  ['pointerdown', 'keydown', 'touchstart', 'click'].forEach((t) => window.addEventListener(t, onFirstGesture, true));
  btn.addEventListener('click', () => {
    if (!ready || justUnmuted) return;
    yt.getPlayerState() === 1 ? yt.pauseVideo() : yt.playVideo();
  });
  const vol = $('vol');
  const showVol = () => { $('outVol').textContent = `${vol.value}%`; };
  vol.addEventListener('input', () => { showVol(); if (ready) yt.setVolume(+vol.value); });
  showVol();
}

/* ───────────── Loop animasi ───────────── */
let lastT = performance.now();
let lampT = 0, autoTimer = 0, wheelAngle = 0;
const tmp = new THREE.Color(), c2 = new THREE.Color(), mean = new THREE.Color();
const hsl = { h: 0, s: 1, l: 0.5 };
const cabPos = new THREE.Vector3();
let firstFrame = true, frameNo = 0, fpsAcc = 0, fpsN = 0;

function frame() {
  if (eco.paused) { lastT = performance.now(); return; }
  const now = performance.now();
  const dt = Math.min((now - lastT) / 1000, 0.05);
  lastT = now;

  if (state.playing) { const da = state.rpm * (TAU / 60) * dt; wheelAngle += state.dir * da; eco.spin(da); }
  wheel.rotation.z = wheelAngle;

  lampT += dt * state.tempo;
  if (state.auto) {
    autoTimer += dt;
    if (autoTimer > 8) { autoTimer = 0; setMode(state.mode + 1, 1); }
  }

  // warna dasar & pelengkap
  const base = state.lightColor;
  base.getHSL(hsl, THREE.SRGBColorSpace);
  c2.setHSL(frac(hsl.h + 0.5), Math.max(hsl.s, 0.8), 0.5, THREE.SRGBColorSpace);
  const fn = MODES[state.mode][1];
  const b = state.bright;

  // lampu
  const arr = lampMesh.instanceColor.array;
  let sr = 0, sg = 0, sb = 0;
  for (let i = 0; i < NL; i++) {
    const L = lamps[i];
    fn(L.th, L.r, L.rnd, L.k, lampT, base, c2, hsl.h, tmp);
    tmp.multiplyScalar(b);
    const o = i * 3;
    arr[o] = tmp.r; arr[o + 1] = tmp.g; arr[o + 2] = tmp.b;
    sr += tmp.r; sg += tmp.g; sb += tmp.b;
  }
  lampMesh.instanceColor.needsUpdate = true;
  const sprFn = MODES[state.mode][2];
  if (sprFn) {
    const sarr = screenMesh.instanceColor.array, sb2 = Math.min(1.5, b * 0.6);
    for (let i = 0; i < scrCells.length; i++) {
      const cc = scrCells[i];
      sprFn(cc.u, cc.v, lampT, tmp);
      const o = i * 3;
      sarr[o] = tmp.r * sb2; sarr[o + 1] = tmp.g * sb2; sarr[o + 2] = tmp.b * sb2;
    }
    screenMesh.instanceColor.needsUpdate = true;
  }
  mean.setRGB(sr / NL, sg / NL, sb / NL);

  if (clockHands.length) {
    const dn = new Date(), mm = dn.getMinutes() + dn.getSeconds() / 60, hh = (dn.getHours() % 12) + mm / 60;
    for (const c of clockHands) { c.m.rotation.z = -(mm / 60) * TAU; c.h.rotation.z = -(hh / 12) * TAU; }
  }
  // kabin: posisi berputar, orientasi tetap tegak; jendela ikut warna lampu
  const garr = cabinGlow.instanceColor.array;
  for (let i = 0; i < N_CABIN; i++) {
    const a = wheelAngle + (i / N_CABIN) * TAU;
    if (CAB_HANG) cabPos.set(Math.cos(a) * R, H + Math.sin(a) * R - CAB_HANG, CAB_Z);
    else cabPos.set(Math.cos(a) * (R + CAB_OFF), H + Math.sin(a) * (R + CAB_OFF), CAB_Z);
    _m.compose(cabPos, noRot, CAB_SCALE);
    cabinGlass.setMatrixAt(i, _m);
    _m.compose(cabPos, noRot, CAB_GLOW_SCALE);
    cabinGlow.setMatrixAt(i, _m);
    _m.compose(cabPos, noRot, ONE3);
    cabinFrame.setMatrixAt(i, _m);
    fn(i / N_CABIN, 1, (i * 0.618) % 1, i, lampT, base, c2, hsl.h, tmp);
    tmp.multiplyScalar(b * 0.55).lerp(cabinTint, 0.15);
    const o = i * 3;
    garr[o] = tmp.r; garr[o + 1] = tmp.g; garr[o + 2] = tmp.b;
  }
  cabinGlass.instanceMatrix.needsUpdate = true;
  cabinGlow.instanceMatrix.needsUpdate = true;
  cabinFrame.instanceMatrix.needsUpdate = true;
  cabinGlow.instanceColor.needsUpdate = true;

  // cahaya sekitar mengikuti warna rata-rata lampu
  const lit = Math.min(1.6, 0.6 + mean.r + mean.g + mean.b);
  for (const pl of [glowFront, glowBack, glowGround]) pl.color.copy(mean).multiplyScalar(1 / Math.max(0.2, Math.max(mean.r, mean.g, mean.b)));
  glowFront.intensity = 2200 * lit * 0.55 * look.glow;
  glowBack.intensity = 1400 * lit * 0.55 * look.glow;
  glowGround.intensity = 2600 * lit * 0.55 * look.glow;
  platformRingMat.color.copy(base).multiplyScalar(1.6);

  if (timeAuto) { timeTimer += dt; if (timeTimer > 10) { timeTimer = 0; setTime(timeIdx + 1); } }
  stepLook(1 - Math.exp(-dt * 2.5));
  applyLook();
  if (person.on) updatePerson(dt);
  sky.position.copy(camera.position);
  sunDisc.position.copy(camera.position).addScaledVector(look.dir, 3000);
  if (waterReal.visible) waterReal.material.uniforms.time.value += dt * 0.6;
  lampPostMat.color.setRGB(1.0, 0.72, 0.4).multiplyScalar(0.25 + 2.8 * look.win);
  updatePeople(dt);
  if ((frameNo++ % 3) === 0) renderer.shadowMap.needsUpdate = true;
  if (!person.on) controls.update();
  if (bloom.enabled) composer.render(); else renderer.render(scene, camera); // tanpa kilau tidak perlu kanvas antara: jauh lebih ringan di HP
  // app.js: kabut dihitung sebelum tonemapping (urutan potongan shader ditukar) supaya warnanya sama dengan jalur composer

  // resolusi adaptif: turunkan kalau FPS rendah, naikkan pelan kalau lega
  fpsAcc += dt; fpsN++;
  if (fpsN >= 40) {
    const fps = fpsN / fpsAcc; fpsN = 0; fpsAcc = 0;
    if (fps < 42 && prNow > 0.6) { prNow = Math.max(0.6, prNow - 0.15); renderer.setPixelRatio(prNow); resize(); }
    else if (fps < 30 && prNow <= 0.6 && pGroup.visible) { pGroup.visible = false; $('chkPeople').checked = false; }
    else if (fps > 57 && prNow < PR_MAX && (self.__pu = (self.__pu || 0) + 1) > 4) { self.__pu = 0; prNow = Math.min(PR_MAX, prNow + 0.1); renderer.setPixelRatio(prNow); resize(); }
  }

  if (firstFrame) { firstFrame = false; $('loading').classList.add('hide'); }
}

/* ───────────── Mode orang: jalan-jalan & naik bianglala ───────────── */
const person = { on: false, yaw: 0, pitch: 0, x: 0, z: 0, riding: -1, fly: 1, from: new THREE.Vector3(), saved: null, keys: {}, joy: { x: 0, y: 0 }, bob: 0 };
const BOARD = { x: 0, z: 34 };
const EYE = 1.65;
const boardMarker = new THREE.Mesh(new THREE.RingGeometry(3.2, 4.4, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x5ee0ff, toneMapped: true, transparent: true, opacity: 0.9, fog: false }));
boardMarker.position.set(BOARD.x, PLAZA_Y + 0.08, BOARD.z);
boardMarker.visible = false;
scene.add(boardMarker);

const hud = document.createElement('div');
hud.id = 'personHud'; hud.hidden = true;
hud.innerHTML = `<div id="phHint"></div>
  <button id="phExit" class="phb">⬅️ Keluar</button>
  <button id="phQueue" class="phb">📍 Ke antrean</button>
  <button id="phBoard" class="phb go" hidden>🎡 Naik (E)</button>
  <div id="phJoy"><div id="phKnob"></div></div>`;
document.body.appendChild(hud);

function cabinWorldPos(i, out) {
  const a = wheelAngle + (i / N_CABIN) * TAU;
  if (CAB_HANG) return out.set(Math.cos(a) * R, H + Math.sin(a) * R - CAB_HANG, CAB_Z);
  return out.set(Math.cos(a) * (R + CAB_OFF), H + Math.sin(a) * (R + CAB_OFF), CAB_Z);
}
const _cw = new THREE.Vector3();
function nearestBottomCabin() {
  let best = 0, by = 1e9;
  for (let i = 0; i < N_CABIN; i++) { cabinWorldPos(i, _cw); if (_cw.y < by) { by = _cw.y; best = i; } }
  return best;
}
function setHint(t) { $('phHint').textContent = t; }
function enterPerson() {
  if (person.on) return;
  person.on = true;
  person.saved = { pos: camera.position.clone(), target: controls.target.clone() };
  controls.enabled = false; controls.autoRotate = false;
  camera.near = 0.2; camera.updateProjectionMatrix();
  person.x = BOARD.x; person.z = BOARD.z + 16; person.yaw = 0; person.pitch = 0.05; person.riding = -1;
  hud.hidden = false; boardMarker.visible = true;
  setPanel(false);
  $('btnPerson').classList.add('active');
  setHint('Jalan dengan joystick, geser layar untuk melihat. Dekati lingkaran biru untuk naik.');
}
function exitPerson() {
  if (!person.on) return;
  person.on = false; person.riding = -1;
  controls.enabled = true;
  camera.near = 1; camera.updateProjectionMatrix();
  camera.position.copy(person.saved.pos); controls.target.copy(person.saved.target); controls.update();
  hud.hidden = true; boardMarker.visible = false;
  setPanel(true);
  $('btnPerson').classList.remove('active');
}
function startRide() {
  if (!person.on || person.riding >= 0) return;
  person.riding = nearestBottomCabin(); eco.rode();
  person.fly = 0; person.from.copy(camera.position);
  $('phBoard').textContent = '⬇️ Turun (E)'; $('phBoard').hidden = false;
  setHint('Kamu di dalam kabin · seret untuk melihat sekeliling · ubah kecepatan di panel 🎛️');
}
function stopRide() {
  if (person.riding < 0) return;
  person.riding = -1;
  person.x = BOARD.x; person.z = BOARD.z + 4; person.yaw = 0; person.pitch = 0.05;
  $('phBoard').textContent = '🎡 Naik (E)';
  setHint('Sudah turun. Jalan-jalan lagi, atau naik lagi di lingkaran biru.');
}
function toggleBoard() { if (person.riding >= 0) stopRide(); else if (Math.hypot(person.x - BOARD.x, person.z - BOARD.z) < 8) startRide(); }

$('btnPerson').addEventListener('click', () => (person.on ? exitPerson() : enterPerson()));
$('phExit').addEventListener('click', exitPerson);
$('phQueue').addEventListener('click', () => { if (person.riding < 0) { person.x = BOARD.x; person.z = BOARD.z + 6; person.yaw = 0; } });
$('phBoard').addEventListener('click', toggleBoard);
window.addEventListener('keydown', (e) => {
  if (!person.on || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  person.keys[e.code] = true;
  if (e.code === 'KeyE') toggleBoard();
  if (e.code === 'Escape') { person.riding >= 0 ? stopRide() : exitPerson(); }
  if (e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
});
window.addEventListener('keyup', (e) => { person.keys[e.code] = false; });
window.addEventListener('blur', () => { person.keys = {}; });

// geser untuk melihat sekeliling
{
  let lookId = null, lx = 0, ly = 0;
  canvas.addEventListener('pointerdown', (e) => { if (!person.on) return; lookId = e.pointerId; lx = e.clientX; ly = e.clientY; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', (e) => {
    if (!person.on || e.pointerId !== lookId) return;
    person.yaw -= (e.clientX - lx) * 0.0055; person.pitch = Math.max(-1.35, Math.min(1.35, person.pitch - (e.clientY - ly) * 0.0055));
    lx = e.clientX; ly = e.clientY;
  });
  const up = (e) => { if (e.pointerId === lookId) lookId = null; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
}
// joystick layar sentuh
{
  const joy = $('phJoy'), knob = $('phKnob');
  let jid = null, cx = 0, cy = 0;
  const setJ = (e) => {
    let dx = e.clientX - cx, dy = e.clientY - cy; const d = Math.hypot(dx, dy), m = 46;
    if (d > m) { dx *= m / d; dy *= m / d; }
    person.joy.x = dx / m; person.joy.y = dy / m; knob.style.transform = `translate(${dx}px,${dy}px)`;
  };
  joy.addEventListener('pointerdown', (e) => { jid = e.pointerId; const r = joy.getBoundingClientRect(); cx = r.left + r.width / 2; cy = r.top + r.height / 2; joy.setPointerCapture(e.pointerId); setJ(e); e.stopPropagation(); });
  joy.addEventListener('pointermove', (e) => { if (e.pointerId === jid) setJ(e); });
  const end = (e) => { if (e.pointerId !== jid) return; jid = null; person.joy.x = person.joy.y = 0; knob.style.transform = ''; };
  joy.addEventListener('pointerup', end); joy.addEventListener('pointercancel', end);
}

const _fwd = new THREE.Vector3();
function updatePerson(dt) {
  const k = person.keys;
  if (person.riding < 0) {
    const f = (k.KeyW || k.ArrowUp ? 1 : 0) - (k.KeyS || k.ArrowDown ? 1 : 0) - person.joy.y;
    const sd = (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0) + person.joy.x;
    if (k.ArrowLeft) person.yaw += 1.8 * dt;
    if (k.ArrowRight) person.yaw -= 1.8 * dt;
    const sp = (k.ShiftLeft || k.ShiftRight ? 10 : 4.6) * dt;
    const fx = -Math.sin(person.yaw), fz = -Math.cos(person.yaw), rx = Math.cos(person.yaw), rz = -Math.sin(person.yaw);
    const mx = (fx * f + rx * sd) * sp, mz = (fz * f + rz * sd) * sp;
    const blocked = (x, z) => Math.hypot(x, z) > 178 || (lobbyGroup && lobbyGroup.visible && inLobby(x, z));
    if (!blocked(person.x + mx, person.z)) person.x += mx;
    if (!blocked(person.x, person.z + mz)) person.z += mz;
    const moving = Math.abs(f) + Math.abs(sd) > 0.05;
    if (moving) person.bob += dt * 9;
    camera.position.set(person.x, PLAZA_Y + EYE + (moving ? Math.sin(person.bob) * 0.05 : 0), person.z);
    const near = Math.hypot(person.x - BOARD.x, person.z - BOARD.z) < 8;
    $('phBoard').hidden = !near;
    boardMarker.material.opacity = 0.55 + 0.4 * Math.sin(performance.now() * 0.005);
    if (near) setHint('Tekan E atau tombol Naik untuk naik bianglala');
  } else {
    cabinWorldPos(person.riding, _cw);
    const sy = MODEL.cab.s[1];
    _cw.y += Math.max(-0.2 * sy, Math.min(0.45 * sy, 1.5 - 0.42 * sy));
    person.fly = Math.min(1, person.fly + dt / 1.4);
    const t = person.fly * person.fly * (3 - 2 * person.fly);
    camera.position.lerpVectors(person.from, _cw, t);
  }
  camera.rotation.set(person.pitch, person.yaw, 0, 'YXZ');
}

{ const s0 = eco.start(); const mi = MODELS.findIndex((m) => m.id === s0.model); setModel(mi >= 0 ? mi : 0, true); if (s0.mode) setMode(s0.mode); }
eco.on(paintCoins); paintCoins(); eco.afterStart();
$('btnKoin').addEventListener('click', (e) => { e.preventDefault(); openTT(); });
renderer.setAnimationLoop(frame);

// hook untuk pengujian headless
window.__ferris = { eco, MODELS, MODES, person, state, setMode, setTime, updatePeople, look, looks, stepLook, renderer, scene, camera, frame, controls, stop: () => renderer.setAnimationLoop(null) };
