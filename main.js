import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import jsAruco from 'js-aruco2/src/aruco.js';

const $ = id => document.getElementById(id);
const video = $('video'), msg = $('msg');

const renderer = new THREE.WebGLRenderer({ canvas: $('view'), alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
// GLBはBlenderの視点を原点にして書き出してあるので、カメラは原点のまま
const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
// 飛行の調整値
const FAR = 9.5;      // 出発点の奥行き(富士山の板は10)
const NEAR = 1.2;     // 最も手前の奥行き
const SWING_X = 0.75; // 左右に飛び回る幅
const SWING_Y = 0.6;  // 上下に飛び回る幅
const BIG = 1.3;      // 最も手前での大きさ
const TRAIL = 1.0;    // 軌道が残る秒数
const APPEAR_AT = 4.5; // 手裏剣が現れる曲の位置(秒)
const APPEAR = 0.8;    // 大きくなりながら現れる秒数
const HOLD = 2.0;      // 円の上で回転してから飛び立つまでの秒数
const EXIT = 1.2;      // 画面外へ飛び去る秒数
const SPEED = 0.62;    // 飛び回る速さ

// 出現する位置(画面中央が0,0、端が±1)。認識時に円の位置へ更新する
const origin = { x: 0.4, y: 0.4 };

const flyer = new THREE.Group(); // 本体
flyer.visible = false;
scene.add(flyer);

// 分身の位置(本体からのずれ)と、現れる時点(飛行全体を0〜1とする)
const CLONES = [
  { x: -0.6, y: 0.35, at: 0.4 },
  { x: 0.6, y: -0.3, at: 0.5 },
  { x: -0.45, y: -0.5, at: 0.6 },
  { x: 0.45, y: 0.5, at: 0.7 }
];

// ピンクと水色の軌道(帯)。手裏剣1個につき1組作る
const POINTS = 150;
function makeTrail() {
  const ribbons = ['#ff5fb0', '#4fd2ff'].map((hex, k) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(POINTS * 9), 3));
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(POINTS * 12), 4));
    const index = [];
    for (let i = 0; i < POINTS - 1; i++)
      for (let e = 0; e < 2; e++) {
        const a = i * 3 + e, b = a + 3;
        index.push(a, b, a + 1, a + 1, b, b + 1);
      }
    geo.setIndex(index);
    const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide
    }));
    mesh.frustumCulled = false;
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, color: new THREE.Color(hex), phase: k * Math.PI };
  });
  return { points: [], ribbons };
}
const trails = [makeTrail(), ...CLONES.map(makeTrail)];
const clones = [];

function drawTrail({ points, ribbons }, t) {
  while (points.length > POINTS || (points.length && t - points[0].t > TRAIL)) points.shift();
  for (const { mesh, color, phase } of ribbons) {
    const pos = mesh.geometry.attributes.position, col = mesh.geometry.attributes.color;
    const pts = points.map(p => ({
      x: p.x + Math.cos(p.t * 7 + phase) * p.r,
      y: p.y + Math.sin(p.t * 7 + phase) * p.r,
      z: p.z, r: p.r, life: Math.max(0, 1 - (t - p.t) / TRAIL)
    }));
    pts.forEach((p, i) => {
      const a = pts[Math.max(i - 1, 0)], b = pts[Math.min(i + 1, pts.length - 1)];
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const w = p.r * 0.65 * p.life; // 古いほど細く
      const nx = -(b.y - a.y) / len * w, ny = (b.x - a.x) / len * w;
      [-1, 0, 1].forEach((side, e) => {
        pos.setXYZ(i * 3 + e, p.x + nx * side, p.y + ny * side, p.z);
        const white = side === 0 ? 0.25 : 0;
        col.setXYZW(i * 3 + e,
          color.r + (1 - color.r) * white, color.g + (1 - color.g) * white, color.b + (1 - color.b) * white,
          side === 0 ? Math.sqrt(p.life) : 0);
      });
    });
    pos.needsUpdate = col.needsUpdate = true;
    mesh.geometry.setDrawRange(0, Math.max(0, pts.length - 1) * 12);
    mesh.visible = true;
  }
}

function resetFlight() {
  trails.forEach(tr => {
    tr.points.length = 0;
    tr.ribbons.forEach(r => { r.mesh.visible = false; });
  });
  clones.forEach(c => { c.visible = false; });
}

// 手裏剣を1個置いて、軌道の点を追加する
function place(obj, trail, t, x, y, d, scale) {
  obj.visible = scale > 0;
  obj.position.set(x, y, -d);
  obj.scale.setScalar(scale);
  if (scale > 0) trail.points.push({ t, x, y, z: -d - 0.05, r: scale * 0.4 });
}

function fly(t) {
  if (!clones.length) CLONES.forEach(() => { const c = flyer.clone(); scene.add(c); clones.push(c); });
  const s = t - (APPEAR_AT - BGM_START); // 手裏剣が現れてからの秒数
  const end = ANIM_END - (APPEAR_AT - BGM_START);

  if (s < 0 || s >= end) {
    // 出現前と退場後は手裏剣を隠し、残った軌道だけを薄れさせる
    flyer.visible = false;
    clones.forEach(c => { c.visible = false; });
    trails.forEach(tr => drawTrail(tr, t));
    return;
  }

  const move = Math.max(0, s - HOLD);
  const u = THREE.MathUtils.clamp(move / (end - EXIT - HOLD), 0, 1);
  const out = THREE.MathUtils.clamp((s - (end - EXIT)) / EXIT, 0, 1) ** 2; // 退場の進み具合
  const d = FAR * Math.pow(NEAR / FAR, u);
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const halfH = d * tanV, halfW = halfH * camera.aspect;
  const calm = 1 - THREE.MathUtils.smoothstep(u, 0.85, 1);
  const leave = THREE.MathUtils.smoothstep(move, 0, 1.9); // 円から飛び立つ割合
  const a = move * SPEED;
  const px = (Math.sin(a * 2.3) * 0.8 + Math.sin(a * 5) * 0.2) * SWING_X * calm;
  const py = (Math.sin(a * 1.6 + 1) * 0.75 + Math.sin(a * 4) * 0.25) * SWING_Y * calm;
  const nx = THREE.MathUtils.lerp(origin.x, px, leave);
  const ny = THREE.MathUtils.lerp(origin.y, py, leave);

  // 回転は飛び立つまで半分の速さ
  const spin = s * 4.5 + move * 4.5;
  flyer.rotation.set(Math.sin(t * 2.3) * 0.9 * leave, Math.sin(t * 1.7) * 0.9 * leave, spin);

  const many = THREE.MathUtils.smoothstep(u, 0.4, 0.8); // 増えるほど全体を小さく
  const size = BIG * 2 * NEAR * tanV * Math.min(camera.aspect, 1) * THREE.MathUtils.lerp(1, 0.45, many);
  const appear = THREE.MathUtils.smoothstep(s, 0, APPEAR);
  const boost = THREE.MathUtils.lerp(1.8, 1, leave);

  // 本体は右上へ飛び去る
  place(flyer, trails[0], t,
    THREE.MathUtils.lerp(nx, 2.8, out) * halfW,
    THREE.MathUtils.lerp(ny, 1.6, out) * halfH,
    d, size * appear * boost);

  // 分身は本体から分かれ、最後はそれぞれ外側へ飛び去る
  CLONES.forEach((c, i) => {
    const split = THREE.MathUtils.smoothstep(u, c.at, c.at + 0.08);
    const cx = nx + c.x * split + Math.sin(a * 3 + i * 2) * 0.1 * split;
    const cy = ny + c.y * split + Math.cos(a * 2.5 + i * 2) * 0.1 * split;
    clones[i].rotation.set(flyer.rotation.x, -flyer.rotation.y, spin + i);
    place(clones[i], trails[i + 1], t,
      THREE.MathUtils.lerp(cx, Math.sign(c.x) * 2.8, out) * halfW,
      THREE.MathUtils.lerp(cy, Math.sign(c.y) * 2.2, out) * halfH,
      d + 0.02 * (i + 1), u >= c.at ? size * 0.75 : 0);
  });

  trails.forEach(tr => drawTrail(tr, t));
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // 縦長の画面でも左右が切れないように画角を調整(構図は変わらない)
  const tanV = camera.aspect < 1 ? 0.5 : Math.max(0.36, 0.52 / camera.aspect);
  camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(tanV));
  camera.updateProjectionMatrix();
  placeFuji();
}

scene.add(new THREE.HemisphereLight(0xffffff, 0x444455, 1.8));
const sun = new THREE.DirectionalLight(0xffffff, 1.8);
sun.position.set(-1, 2, 1);
scene.add(sun);

// 背景の富士山(透過した板)
const fujiMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
const fuji = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1), fujiMat);
fuji.renderOrder = -1;
scene.add(fuji);
new THREE.TextureLoader().load('fuji.png', tex => {
  tex.colorSpace = THREE.SRGBColorSpace;
  fujiMat.map = tex;
  fujiMat.needsUpdate = true;
});
function placeFuji() {
  const d = 10;
  const h = 2 * d * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const w = Math.min(h * camera.aspect * 1.05, h * 1.3);
  fuji.scale.setScalar(w / 1.5);
  fuji.position.set(0, 0.16 * h, -d);
}

// 桜の花びら
const COUNT = 140;
const shape = new THREE.Shape();
shape.moveTo(0, -1);
shape.bezierCurveTo(0.9, -0.4, 0.9, 0.7, 0.3, 1);
shape.lineTo(0, 0.75);
shape.lineTo(-0.3, 1);
shape.bezierCurveTo(-0.9, 0.7, -0.9, -0.4, 0, -1);
const petalMat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, opacity: 0 });
const petals = new THREE.InstancedMesh(new THREE.ShapeGeometry(shape, 8), petalMat, COUNT);
petals.frustumCulled = false;
const rand = THREE.MathUtils.randFloat;
const data = Array.from({ length: COUNT }, (_, i) => {
  petals.setColorAt(i, new THREE.Color(['#ffc4d6', '#ffd9e4', '#f7a8c2'][i % 3]));
  return {
    x: rand(-1.1, 1.1), y: rand(-1.15, 1.15), d: rand(1.5, 7),
    size: rand(0.009, 0.02), fall: rand(0.08, 0.18), phase: rand(0, 6.28), spin: rand(0.6, 2.2)
  };
});
scene.add(petals);
const dummy = new THREE.Object3D();
let time = 0;
function updateEffects(dt) {
  time += dt;
  const fade = Math.min(time / 1.5, 1);
  fujiMat.opacity = 0.8 * fade;
  petalMat.opacity = 0.9 * fade;
  const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  data.forEach((p, i) => {
    p.y -= p.fall * dt;
    if (p.y < -1.15) { p.y = 1.15; p.x = rand(-1.1, 1.1); }
    const halfH = p.d * tan;
    const sway = Math.sin(time * 1.3 + p.phase) * 0.08;
    dummy.position.set((p.x + sway) * halfH * camera.aspect, p.y * halfH, -p.d);
    dummy.rotation.set(time * p.spin + p.phase, time * p.spin * 0.7, Math.sin(time + p.phase));
    dummy.scale.setScalar(p.size * halfH);
    dummy.updateMatrix();
    petals.setMatrixAt(i, dummy.matrix);
  });
  petals.instanceMatrix.needsUpdate = true;
}
petals.visible = false;

let model, ready = false, paused = false, playing = false;
addEventListener('resize', resize);
resize();
new GLTFLoader().load('shuriken.glb', gltf => {
  model = gltf.scene;
  // Blenderの手続き型の色はGLBに入らないため、ここで指定する
  model.traverse(o => {
    if (!o.isMesh) return;
    const red = o.material.name.includes('Red');
    o.material = new THREE.MeshStandardMaterial({ color: red ? 0xc4161c : 0x151515, roughness: 0.85, side: THREE.DoubleSide });
    o.frustumCulled = false;
  });
  const node = model.getObjectByName('Shuriken_AR') || model.children[0];
  node.position.set(0, 0, 0);
  node.quaternion.identity();
  node.scale.setScalar(1);
  node.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(node);
  const size = box.getSize(new THREE.Vector3());
  node.position.copy(box.getCenter(new THREE.Vector3())).negate();
  const face = new THREE.Group(); // 一番薄い軸をカメラに向ける
  face.add(node);
  if (size.y <= size.x && size.y <= size.z) face.rotation.x = Math.PI / 2;
  else if (size.x <= size.z) face.rotation.y = Math.PI / 2;
  face.scale.setScalar(1 / Math.max(size.x, size.y, size.z));
  flyer.add(face);
  ready = true;
}, undefined, () => { msg.textContent = 'shuriken.glb を読み込めません'; });

// BGM
const bgm = new Audio('bgm.mp3');
bgm.preload = 'auto';
const BGM_START = 2.8; // 曲を始める位置(秒)
const ANIM_END = 20 - BGM_START; // 手裏剣が終わる時刻(曲の20秒)
const TEXT_END = 25 - BGM_START; // 文字が終わる時刻(曲の25秒)

// 最後に出る文字
const title = document.createElement('div');
title.textContent = 'Your Japanese Scenery!';
title.style.cssText = 'position:fixed;left:5%;right:5%;top:50%;text-align:center;pointer-events:none;opacity:0;' +
  'font:italic bold min(12vw,64px)/1.25 Georgia,serif;color:#fff;' +
  'text-shadow:0 0 6px #ff5fb0,0 0 16px #ff5fb0,0 0 30px #4fd2ff,0 2px 4px #0008';
document.body.appendChild(title);

function showTitle(t) {
  const p = t - ANIM_END;
  const inn = THREE.MathUtils.smoothstep(p, 0, 0.8);
  const out = 1 - THREE.MathUtils.smoothstep(p, 4.3, 5);
  title.style.opacity = inn * out;
  title.style.transform = `translateY(${(1 - inn) * 30 - 50}%) scale(${0.7 + 0.3 * inn + 0.02 * Math.sin(p * 4)})`;
}
let armed = true;      // 次の認識を受け付けるか
let misses = 0;

function playBgm() {
  bgm.play().catch(() => {});
}

function play() {
  if (!ready) return;
  playing = true;
  paused = false;
  time = 0;
  resetFlight();
  flyer.visible = petals.visible = true;
  bgm.currentTime = BGM_START;
  playBgm();
  showTitle(0);
  msg.textContent = 'ver.9';
  $('skip').hidden = true;
  $('pause').hidden = $('replay').hidden = false;
  $('pause').textContent = '一時停止';
}

// 1回分が終わったら最初の状態に戻す
function finish() {
  playing = false;
  bgm.pause();
  flyer.visible = petals.visible = false;
  resetFlight();
  fujiMat.opacity = petalMat.opacity = 0;
  showTitle(0);
  armed = false;
  misses = hits = 0;
  $('pause').hidden = $('replay').hidden = true;
  $('skip').hidden = false;
  msg.textContent = '一度折り紙を円から外して、もう一度置いてください';
  detect();
}

// 用紙のマーカーで円の位置を求め、円の中の赤い折り紙を判定する
const detector = new jsAruco.AR.Detector({ dictionaryName: 'ARUCO_MIP_36h12' });
const probe = document.createElement('canvas');
const ctx = probe.getContext('2d', { willReadFrequently: true });

// 用紙の寸法(mm)。左上が原点
const MARKERS = [[10, 10], [227, 10], [227, 334], [10, 334]]; // ID 0〜3の左上
const CIRCLE = { x: 182, y: 60, r: 40 }; // 円の中心(右から7.5cm)と判定する半径
const RED_RATIO = 0.08; // 円のうち赤が占める割合のしきい値

// 用紙の座標を画面の座標に変換する係数を、マーカーの角から計算する
function solveHomography(pairs) {
  const A = Array.from({ length: 8 }, () => new Array(9).fill(0));
  for (const [x, y, u, v] of pairs)
    for (const [row, t] of [[[x, y, 1, 0, 0, 0, -u * x, -u * y], u], [[0, 0, 0, x, y, 1, -v * x, -v * y], v]])
      for (let i = 0; i < 8; i++) {
        for (let j = 0; j < 8; j++) A[i][j] += row[i] * row[j];
        A[i][8] += row[i] * t;
      }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) {
      if (r === c) continue;
      const f = A[r][c] / A[c][c];
      for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
    }
  }
  return A.map((row, i) => row[8] / row[i]);
}

// 円の中心が画面のどこに映っているかを記録する
function setOrigin(h, s) {
  const x = CIRCLE.x / 100, y = CIRCLE.y / 100;
  const w = h[6] * x + h[7] * y + 1;
  const vx = (h[0] * x + h[1] * y + h[2]) / w / s;
  const vy = (h[3] * x + h[4] * y + h[5]) / w / s;
  // 映像は画面いっぱいに切り抜いて表示している(object-fit: cover)
  const zoom = Math.max(innerWidth / video.videoWidth, innerHeight / video.videoHeight);
  origin.x = (vx - video.videoWidth / 2) * zoom / (innerWidth / 2);
  origin.y = -(vy - video.videoHeight / 2) * zoom / (innerHeight / 2);
}
function redInCircle(markers, image) {
  const pairs = [], found = new Set();
  for (const m of markers) {
    if (!MARKERS[m.id] || found.has(m.id)) continue;
    found.add(m.id);
    const [mx, my] = MARKERS[m.id];
    [[0, 0], [20, 0], [20, 20], [0, 20]].forEach(([dx, dy], i) =>
      pairs.push([(mx + dx) / 100, (my + dy) / 100, m.corners[i].x, m.corners[i].y]));
  }
  if (found.size < 3) return false;
  const h = solveHomography(pairs);
  const { data, width, height } = image;
  let red = 0, total = 0;
  for (let dy = -CIRCLE.r; dy <= CIRCLE.r; dy += 2)
    for (let dx = -CIRCLE.r; dx <= CIRCLE.r; dx += 2) {
      if (dx * dx + dy * dy > CIRCLE.r * CIRCLE.r) continue;
      const x = (CIRCLE.x + dx) / 100, y = (CIRCLE.y + dy) / 100;
      const w = h[6] * x + h[7] * y + 1;
      const u = Math.round((h[0] * x + h[1] * y + h[2]) / w);
      const v = Math.round((h[3] * x + h[4] * y + h[5]) / w);
      if (u < 0 || v < 0 || u >= width || v >= height) continue;
      const i = (v * width + u) * 4;
      total++;
      if (data[i] > 90 && data[i] > data[i + 1] * 1.8 && data[i] > data[i + 2] * 1.6) red++;
    }
    const ok = total > 500 && red / total > RED_RATIO;
  if (ok) setOrigin(h, width / video.videoWidth);
  return ok;
}

let hits = 0;
function detect() {
  if (playing) return;
  if (video.videoWidth && ready) {
    const s = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight));
    probe.width = Math.round(video.videoWidth * s);
    probe.height = Math.round(video.videoHeight * s);
    ctx.drawImage(video, 0, 0, probe.width, probe.height);
    const image = ctx.getImageData(0, 0, probe.width, probe.height);
    const found = redInCircle(detector.detect(image), image);
    if (!armed) {
      // 認識できない状態が続いたら(折り紙を外したら)受付を再開
      misses = found ? 0 : misses + 1;
      if (misses >= 5) {
        armed = true;
        msg.textContent = '赤い折り紙を円に置いて、用紙全体を映してください';
      }
    } else {
      hits = found ? hits + 1 : 0;
      if (hits >= 3) return play();
    }
  }
  setTimeout(detect, 150);
}

$('start').onclick = async () => {
  // スマホはボタン操作の中で一度再生しておかないと音が出ない
  bgm.muted = true;
  bgm.play().then(() => {
    if (!playing) bgm.pause();
    bgm.muted = false;
  }).catch(() => { bgm.muted = false; });
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    await video.play();
  } catch {
    msg.textContent = 'カメラを使えません。権限とHTTPS接続を確認してください';
    return;
  }
  $('start').hidden = true;
  $('skip').hidden = false;
  msg.textContent = '赤い折り紙を円に置いて、用紙全体を映してください';
  detect();
};
$('skip').onclick = play;
$('replay').onclick = play;
$('pause').onclick = () => {
  paused = !paused;
  if (paused) bgm.pause();
  else playBgm();
  $('pause').textContent = paused ? '再開' : '一時停止';
};

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta();
  if (playing && !paused) {
    updateEffects(Math.min(dt, 0.05));
        // 曲の進みに合わせる
    if (!bgm.paused) time = Math.max(time, bgm.currentTime - BGM_START);
    fly(time);
    showTitle(time);
    if (time >= TEXT_END) finish();
  }
  renderer.render(scene, camera);
});