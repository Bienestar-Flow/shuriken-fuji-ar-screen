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
const LOOP = 10;    // 1回の飛行の秒数
const FAR = 9.5;    // 出発点の奥行き(富士山の板は10)
const NEAR = 1.2;   // 最も手前の奥行き
const SWING_X = 0.75; // 左右に飛び回る幅(画面の半分に対する割合)
const SWING_Y = 0.6;  // 上下に飛び回る幅
const BIG = 1.3;    // 最も手前での大きさ(画面の横幅に対する割合)

const flyer = new THREE.Group();
flyer.visible = false;
scene.add(flyer);

function fly(t) {
  const u = (t % LOOP) / LOOP;
  const d = FAR * Math.pow(NEAR / FAR, u);
  const tanV = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const halfH = d * tanV, halfW = halfH * camera.aspect;
  const calm = 1 - THREE.MathUtils.smoothstep(u, 0.8, 1); // 最後は正面から迫る
  const a = u * Math.PI * 2;
  flyer.position.set(
    (Math.sin(a * 2.3) * 0.8 + Math.sin(a * 5) * 0.2) * SWING_X * halfW * calm,
    (Math.sin(a * 1.6 + 1) * 0.75 + Math.sin(a * 4) * 0.25) * SWING_Y * halfH * calm,
    -d
  );
  flyer.rotation.set(Math.sin(t * 2.3) * 0.9, Math.sin(t * 1.7) * 0.9, t * 9);
  // 画面の短い辺を基準にした実寸(遠近で自然に大きくなる)
  flyer.scale.setScalar(BIG * 2 * NEAR * tanV * Math.min(camera.aspect, 1));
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
  fuji.position.set(0, -0.12 * h, -d);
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

function play() {
  if (!ready) return;
  playing = true;
  paused = false;
  time = 0;
  flyer.visible = petals.visible = true;
  msg.textContent = 'ver.4';
  $('skip').hidden = true;
  $('pause').hidden = $('replay').hidden = false;
  $('pause').textContent = '一時停止';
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
  return total > 500 && red / total > RED_RATIO;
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
    hits = redInCircle(detector.detect(image), image) ? hits + 1 : 0;
    if (hits >= 3) return play();
  }
  setTimeout(detect, 150);
}

$('start').onclick = async () => {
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
  $('pause').textContent = paused ? '再開' : '一時停止';
};

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta();
  if (playing && !paused) {
    updateEffects(Math.min(dt, 0.05));
    fly(time);
  }
  renderer.render(scene, camera);
});