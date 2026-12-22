import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const $ = id => document.getElementById(id);
const video = $('video'), msg = $('msg');

const renderer = new THREE.WebGLRenderer({ canvas: $('view'), alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene();
// GLBはBlenderの視点を原点にして書き出してあるので、カメラは原点のまま
const camera = new THREE.PerspectiveCamera(45, 1, 0.01, 100);
// スマホ(縦画面)の調整値
const PORTRAIT_ZOOM = 0.42; // 画角(小さいほど全体が大きい)
const MIN_SIZE = 0.45;      // 手裏剣の最小の大きさ(画面の横幅に対する割合)
const MAX_SIZE = 0.8;       // 手裏剣の最大の大きさ
const FOLLOW_X = 0.15;      // 左右の動きを残す割合(0で常に中央)
const FOLLOW_Y = 0.4;       // 上下の動きを残す割合

// 手裏剣の実際の形の中心を追いかけて、画面中央付近に映す
const holder = new THREE.Group();
scene.add(holder);
const box = new THREE.Box3();
const center = new THREE.Vector3();
const size = new THREE.Vector3();
let shuriken;
function frameShuriken() {
  if (!shuriken) return;
  holder.scale.setScalar(1);
  holder.position.set(0, 0, 0);
  if (camera.aspect >= 1) return; // PCはそのまま
  holder.updateMatrixWorld(true);
  box.setFromObject(shuriken);
  box.getCenter(center);
  box.getSize(size);
  const depth = -center.z;
  if (depth <= 0.05) return;
  const halfW = depth * PORTRAIT_ZOOM * camera.aspect;
  const ratio = Math.max(size.x, size.y, size.z) / 2 / halfW;
  if (!(ratio > 0)) return;
  const s = THREE.MathUtils.clamp(ratio, MIN_SIZE, MAX_SIZE) / ratio;
  holder.scale.setScalar(s);
  holder.position.set(
    center.x * (FOLLOW_X * halfW / (depth * 0.5) - s),
    center.y * (FOLLOW_Y - s),
    center.z * (1 - s)
  );
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // 縦長の画面でも左右が切れないように画角を調整(構図は変わらない)
  const tanV = camera.aspect < 1 ? PORTRAIT_ZOOM : Math.max(0.36, 0.52 / camera.aspect);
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

let mixer, action, model, playing = false;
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
  model.visible = false;
  holder.add(model);
  shuriken = model.getObjectByName('Shuriken_AR') || model.children[0];
  mixer = new THREE.AnimationMixer(model);
  action = mixer.clipAction(gltf.animations[0]);
}, undefined, () => { msg.textContent = 'shuriken.glb を読み込めません'; });

function play() {
  if (!action) return;
  playing = true;
  time = 0;
  petals.visible = true;
  model.visible = true;
  action.paused = false;
  action.reset().play();
  msg.textContent = 'ver.3';
  $('skip').hidden = true;
  $('pause').hidden = $('replay').hidden = false;
  $('pause').textContent = '一時停止';
}

// 画面中央の赤い部分の割合で、赤い折り紙を判定する
const probe = document.createElement('canvas');
probe.width = probe.height = 64;
const ctx = probe.getContext('2d', { willReadFrequently: true });
let hits = 0;
function detect() {
  if (playing) return;
  if (video.videoWidth && action) {
    const s = Math.min(video.videoWidth, video.videoHeight) * 0.5;
    ctx.drawImage(video, (video.videoWidth - s) / 2, (video.videoHeight - s) / 2, s, s, 0, 0, 64, 64);
    const d = ctx.getImageData(0, 0, 64, 64).data;
    let red = 0;
    for (let i = 0; i < d.length; i += 4)
      if (d[i] > 90 && d[i] > d[i + 1] * 1.8 && d[i] > d[i + 2] * 1.6) red++;
    hits = red / 4096 > 0.12 ? hits + 1 : 0;
    if (hits >= 5) return play();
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
  msg.textContent = '赤い折り紙を画面の中央に映してください';
  detect();
};
$('skip').onclick = play;
$('replay').onclick = play;
$('pause').onclick = () => {
  action.paused = !action.paused;
  $('pause').textContent = action.paused ? '再開' : '一時停止';
};

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = clock.getDelta();
  if (playing && !action.paused) {
    mixer.update(dt);
    frameShuriken();
    updateEffects(Math.min(dt, 0.05));
  }
  renderer.render(scene, camera);
});
