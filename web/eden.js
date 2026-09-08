// Eden — the garden in 3D.
//
// M1 + M2 of docs/SPEC_SHEET_3D.md: the world, characters with bodies, and
// first/third person cameras. Brains still to come over the WebSocket.
//
// PERFORMANCE drove most of what follows. The budget is 60fps at 1080p, and the
// three decisions that buy it are: instanced meshes for vegetation (hundreds of
// objects, one draw call), a single shadow-casting light, and a vision camera
// that renders at 64x48 on the simulation tick rather than every frame.

import * as THREE from "three";

const W = () => window.innerWidth;
const H = () => window.innerHeight;

// ── scene ────────────────────────────────────────────────────────────────
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x8fb9c9);
scene.fog = new THREE.Fog(0x8fb9c9, 45, 130);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(W(), H());
// Capped at 2: on a 3x display the pixel count triples for no visible gain and
// the frame budget is gone.
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(60, W() / H(), 0.1, 400);

// ── light ────────────────────────────────────────────────────────────────
// One shadow-casting directional light, low and warm — late afternoon. Extra
// shadow-casting lights are the fastest way to lose the frame budget.
scene.add(new THREE.HemisphereLight(0xbcd9e6, 0x415a37, 1.1));
const sun = new THREE.DirectionalLight(0xffe9c4, 2.1);
sun.position.set(38, 46, 22);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
const d = 60;
Object.assign(sun.shadow.camera, { left: -d, right: d, top: d, bottom: -d, far: 160 });
scene.add(sun);

// ── ground ───────────────────────────────────────────────────────────────
const SIZE = 90;
const groundGeo = new THREE.PlaneGeometry(SIZE, SIZE, 90, 90);
groundGeo.rotateX(-Math.PI / 2);
// Gentle relief so the eye reads depth. A dead-flat plane looks like a sheet of
// paper no matter how good the lighting is.
const pos = groundGeo.attributes.position;
for (let i = 0; i < pos.count; i++) {
  const x = pos.getX(i), z = pos.getZ(i);
  pos.setY(i, Math.sin(x * 0.09) * 0.6 + Math.cos(z * 0.11) * 0.55
            + Math.sin((x + z) * 0.05) * 0.9);
}
groundGeo.computeVertexNormals();
const ground = new THREE.Mesh(groundGeo,
  new THREE.MeshStandardMaterial({ color: 0x4e7a42, roughness: 0.96 }));
ground.receiveShadow = true;
scene.add(ground);

function groundY(x, z) {
  return Math.sin(x * 0.09) * 0.6 + Math.cos(z * 0.11) * 0.55
       + Math.sin((x + z) * 0.05) * 0.9;
}

// ── vegetation, instanced ────────────────────────────────────────────────
// One draw call for 900 tufts. Meshing these individually is the classic way to
// turn a 60fps scene into a 12fps one.
function scatterGrass(n = 900) {
  const blade = new THREE.ConeGeometry(0.09, 0.7, 4);
  blade.translate(0, 0.35, 0);
  const mesh = new THREE.InstancedMesh(blade,
    new THREE.MeshStandardMaterial({ color: 0x6f9c50, roughness: 1 }), n);
  const m = new THREE.Object3D();   // scratch transform, reused per instance
  for (let i = 0; i < n; i++) {
    const x = (Math.random() - 0.5) * SIZE * 0.94;
    const z = (Math.random() - 0.5) * SIZE * 0.94;
    m.position.set(x, groundY(x, z), z);
    m.rotation.set(0, Math.random() * 6.28, (Math.random() - 0.5) * 0.35);
    m.scale.setScalar(0.7 + Math.random() * 0.8);
    m.updateMatrix();
    mesh.setMatrixAt(i, m.matrix);
  }
  mesh.castShadow = true;
  scene.add(mesh);
}
scatterGrass();

function makeTree(x, z, scale = 1, gold = false) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.22 * scale, 0.34 * scale, 3.2 * scale, 7),
    new THREE.MeshStandardMaterial({ color: 0x6b4a30, roughness: 0.9 }));
  trunk.position.y = 1.6 * scale;
  trunk.castShadow = true;
  g.add(trunk);
  const leafMat = new THREE.MeshStandardMaterial({
    color: gold ? 0x5f9448 : 0x477a3c, roughness: 0.88 });
  for (const [dx, dy, dz, r] of [[0, 3.6, 0, 1.7], [0.9, 3.0, 0.4, 1.2],
                                 [-0.8, 3.1, -0.5, 1.25], [0.2, 4.4, -0.3, 1.1]]) {
    const l = new THREE.Mesh(new THREE.IcosahedronGeometry(r * scale, 1), leafMat);
    l.position.set(dx * scale, dy * scale, dz * scale);
    l.castShadow = true;
    g.add(l);
  }
  if (gold) {
    const fruitMat = new THREE.MeshStandardMaterial({
      color: 0xf0c040, emissive: 0x664e0c, roughness: 0.35, metalness: 0.3 });
    for (let i = 0; i < 9; i++) {
      const f = new THREE.Mesh(new THREE.SphereGeometry(0.2 * scale, 10, 8), fruitMat);
      const a = (i / 9) * 6.28;
      f.position.set(Math.cos(a) * 1.5 * scale, (3.2 + Math.sin(i * 2) * 0.7) * scale,
                     Math.sin(a) * 1.5 * scale);
      g.add(f);
    }
    const glow = new THREE.PointLight(0xffd070, 12, 16, 2);
    glow.position.y = 3.6 * scale;
    g.add(glow);   // no shadow — see the light note above
  }
  g.position.set(x, groundY(x, z), z);
  scene.add(g);
  return g;
}

for (let i = 0; i < 22; i++) {
  const a = Math.random() * 6.28, r = 14 + Math.random() * 28;
  makeTree(Math.cos(a) * r, Math.sin(a) * r, 0.8 + Math.random() * 0.7);
}
const TREE = makeTree(0, 0, 1.9, true);      // the Tree

// ── water + fruit ────────────────────────────────────────────────────────
const waterMat = new THREE.MeshStandardMaterial({
  color: 0x3d86ad, roughness: 0.15, metalness: 0.35,
  transparent: true, opacity: 0.9 });
const pools = [];
for (const [x, z, r] of [[-20, 12, 4], [18, -16, 3.4], [-8, -24, 3]]) {
  const p = new THREE.Mesh(new THREE.CircleGeometry(r, 28), waterMat);
  p.rotation.x = -Math.PI / 2;
  p.position.set(x, groundY(x, z) + 0.08, z);
  p.receiveShadow = true;
  scene.add(p);
  pools.push(p);
}

const fruitMat = new THREE.MeshStandardMaterial({ color: 0xd6483c, roughness: 0.4 });
const fruits = [];
for (let i = 0; i < 26; i++) {
  const x = (Math.random() - 0.5) * SIZE * 0.8;
  const z = (Math.random() - 0.5) * SIZE * 0.8;
  const f = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 10), fruitMat);
  f.position.set(x, groundY(x, z) + 0.32, z);
  f.castShadow = true;
  scene.add(f);
  fruits.push(f);
}

// ── characters ───────────────────────────────────────────────────────────
// Built from primitives rather than loaded from a GLB, so this runs with no
// asset pipeline and no download. The spec's plan to swap in a rigged Mixamo
// character stands — this is the placeholder that proves the rig points, the
// cameras and the walk cycle all work first.
function makeBody(skin, cloth) {
  const g = new THREE.Group();
  const skinMat = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.75 });
  const clothMat = new THREE.MeshStandardMaterial({ color: cloth, roughness: 0.9 });

  const hips = new THREE.Group(); hips.position.y = 0.95; g.add(hips);

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.5, 4, 12), clothMat);
  torso.position.y = 0.36; torso.castShadow = true; hips.add(torso);

  const neck = new THREE.Group(); neck.position.y = 0.76; hips.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 18, 16), skinMat);
  head.scale.set(0.92, 1.06, 0.94); head.castShadow = true; neck.add(head);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.14, 8), skinMat);
  nose.rotation.x = Math.PI / 2; nose.position.set(0, -0.01, 0.23); neck.add(nose);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.235, 16, 12,
    0, 6.28, 0, 1.5), new THREE.MeshStandardMaterial({ color: 0x2b1f16 }));
  hair.position.y = 0.02; neck.add(hair);

  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.44, 3, 8), clothMat);
  shoulders.rotation.z = Math.PI / 2; shoulders.position.y = 0.6; hips.add(shoulders);

  const limbs = {};
  for (const side of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.52, 3, 8), skinMat);
    arm.geometry.translate(0, -0.28, 0);
    arm.position.set(side * 0.28, 0.58, 0); arm.castShadow = true; hips.add(arm);
    const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.105, 0.62, 3, 8), clothMat);
    leg.geometry.translate(0, -0.33, 0);
    leg.position.set(side * 0.13, 0.04, 0); leg.castShadow = true; hips.add(leg);
    limbs[side < 0 ? "armL" : "armR"] = arm;
    limbs[side < 0 ? "legL" : "legR"] = leg;
  }
  return { group: g, hips, neck, head, ...limbs };
}

class Creature {
  constructor(name, x, z, skin, cloth) {
    this.name = name;
    Object.assign(this, makeBody(skin, cloth));
    this.group.position.set(x, groundY(x, z), z);
    scene.add(this.group);
    this.heading = Math.random() * 6.28;
    this.speed = 0; this.phase = 0;
    this.hunger = 0.35; this.thirst = 0.35; this.energy = 0.8;
    this.player = false;
    // Head-height camera anchor — this is where first person looks from, so it
    // moves with the walk bob and the view feels like a body rather than a drone.
    this.eye = new THREE.Object3D();
    this.eye.position.set(0, 0.1, 0.22);
    this.neck.add(this.eye);
  }

  update(dt, forward, turn) {
    this.heading -= turn * dt * 2.4;
    const target = Math.max(0, forward) * 4.2;
    this.speed += (target - this.speed) * Math.min(1, dt * 7);

    const g = this.group;
    g.position.x += Math.sin(this.heading) * this.speed * dt;
    g.position.z += Math.cos(this.heading) * this.speed * dt;
    const lim = SIZE * 0.46;
    g.position.x = Math.max(-lim, Math.min(lim, g.position.x));
    g.position.z = Math.max(-lim, Math.min(lim, g.position.z));
    g.position.y = groundY(g.position.x, g.position.z);
    g.rotation.y = this.heading;

    // Walk cycle. Phase advances with distance travelled, not with time, so the
    // feet never skate — the classic tell of a fake walk.
    this.phase += this.speed * dt * 2.6;
    const sw = Math.sin(this.phase) * Math.min(1, this.speed / 3.2);
    this.legL.rotation.x = sw * 0.85;
    this.legR.rotation.x = -sw * 0.85;
    this.armL.rotation.x = -sw * 0.65;
    this.armR.rotation.x = sw * 0.65;
    this.hips.position.y = 0.95 + Math.abs(Math.cos(this.phase)) * 0.055
                                * Math.min(1, this.speed / 3.2);

    this.hunger = Math.min(1, this.hunger + dt * 0.008);
    this.thirst = Math.min(1, this.thirst + dt * 0.010);
    this.energy = Math.max(0, 1 - 0.5 * (this.hunger + this.thirst));
  }
}

const adam = new Creature("Adam", -6, 6, 0xd8a373, 0x8a6b46);
const eve  = new Creature("Eve",   6, -5, 0xe0b089, 0x7a5a80);
const crew = [adam, eve];
let focus = 0, driving = true, firstPerson = false;

// ── vision camera ────────────────────────────────────────────────────────
// A second camera at the eye, rendering to a 64x48 target. This IS the neural
// network's input once the brain is wired — the whole reason for the 3D rewrite
// (spec §2). Rendered on the sim tick, not every frame; a full-res second pass
// per frame is exactly how you lose the budget.
// Two resolutions, because they answer different questions.
//
// VW/VH is what the eye RENDERS and what you see in the panel — make this
// bigger and the demo looks better, at the cost of one larger render pass.
//
// BW/BH is what the BRAIN receives, downsampled from that buffer. This one is
// bounded by evolution, not by the GPU: 128x96x3 would be 36,864 inputs and a
// million weights into the hidden layer, which is untrainable by mutation and
// unreadable on a panel. 32x24 greyscale is 768 numbers — enough to tell fruit
// from water from tree, few enough that selection can actually find structure.
const VW = 160, VH = 120;      // what you see
const BW = 32,  BH = 24;       // what it thinks with
const visionCam = new THREE.PerspectiveCamera(78, VW / VH, 0.1, 120);
const visionTarget = new THREE.WebGLRenderTarget(VW, VH);
const visionCanvas = document.getElementById("vision");
visionCanvas.width = VW; visionCanvas.height = VH;
const visionCtx = visionCanvas.getContext("2d");
const visionPixels = new Uint8Array(VW * VH * 4);
const visionImage = visionCtx.createImageData(VW, VH);

function renderVision(c) {
  c.eye.getWorldPosition(visionCam.position);
  visionCam.quaternion.copy(c.neck.getWorldQuaternion(new THREE.Quaternion()));
  visionCam.rotateY(Math.PI);
  renderer.setRenderTarget(visionTarget);
  renderer.render(scene, visionCam);
  renderer.readRenderTargetPixels(visionTarget, 0, 0, VW, VH, visionPixels);
  renderer.setRenderTarget(null);
  // WebGL reads bottom-up; the canvas draws top-down. Skipping this flip gives
  // you an upside-down world and a very confusing debugging session.
  for (let y = 0; y < VH; y++) {
    const src = (VH - 1 - y) * VW * 4, dst = y * VW * 4;
    visionImage.data.set(visionPixels.subarray(src, src + VW * 4), dst);
  }
  visionCtx.putImageData(visionImage, 0, 0);
  return downsampleForBrain();
}

// Box-filter down to the brain's resolution. Averaging rather than sampling
// every Nth pixel matters: point-sampling a 160-wide buffer down to 32 throws
// away 96% of it, and a fruit two pixels wide simply vanishes between samples.
const brainInput = new Float32Array(BW * BH);
function downsampleForBrain() {
  const sx = VW / BW, sy = VH / BH;
  for (let y = 0; y < BH; y++) {
    for (let x = 0; x < BW; x++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let j = (y * sy) | 0; j < ((y + 1) * sy) | 0; j++) {
        for (let i = (x * sx) | 0; i < ((x + 1) * sx) | 0; i++) {
          const o = (j * VW + i) * 4;
          r += visionImage.data[o]; g += visionImage.data[o + 1];
          b += visionImage.data[o + 2]; n++;
        }
      }
      // Luma, not a flat mean: red fruit against green grass is the single most
      // important distinction in this world, and averaging RGB equally makes
      // them nearly the same number.
      brainInput[y * BW + x] = n ? (0.30 * r + 0.59 * g + 0.11 * b) / (n * 255) : 0;
    }
  }
  return brainInput;
}

// ── input ────────────────────────────────────────────────────────────────
const keys = {};
addEventListener("keydown", (e) => {
  keys[e.code] = true;
  if (e.code === "KeyC") firstPerson = !firstPerson;
  if (e.code === "KeyE") driving = !driving;
  if (e.code === "KeyH") document.getElementById("hud").classList.toggle("hidden");
  if (e.code === "Tab") { e.preventDefault(); focus = (focus + 1) % crew.length; }
});
addEventListener("keyup", (e) => (keys[e.code] = false));
addEventListener("resize", () => {
  camera.aspect = W() / H(); camera.updateProjectionMatrix();
  renderer.setSize(W(), H());
});
renderer.domElement.addEventListener("click", () => renderer.domElement.requestPointerLock());
addEventListener("mousemove", (e) => {
  if (document.pointerLockElement && driving) crew[focus].heading -= e.movementX * 0.0026;
});

// ── HUD ──────────────────────────────────────────────────────────────────
const hidden = document.getElementById("hidden");
for (let i = 0; i < 24; i++) hidden.appendChild(document.createElement("div"));
const cells = [...hidden.children];

function setSigned(el, v) {
  const w = Math.min(50, Math.abs(v) * 50);
  el.style.background = v >= 0 ? "#6fc98a" : "#d6706a";
  el.style.left = v >= 0 ? "50%" : `${50 - w}%`;
  el.style.width = `${w}%`;
}

function updateHud(c, fwd, turn, eat) {
  document.getElementById("name").textContent = c.name + (driving ? "  ← you" : "");
  document.getElementById("b-hunger").style.width = `${c.hunger * 100}%`;
  document.getElementById("b-thirst").style.width = `${c.thirst * 100}%`;
  document.getElementById("b-energy").style.width = `${c.energy * 100}%`;
  setSigned(document.getElementById("a-fwd"), fwd);
  setSigned(document.getElementById("a-turn"), turn);
  setSigned(document.getElementById("a-eat"), eat);
  // Placeholder activations until the Python brain is connected (M3).
  for (let i = 0; i < cells.length; i++) {
    const v = Math.sin(performance.now() * 0.001 + i * 0.7) * 0.5 + 0.5;
    cells[i].style.background =
      `rgb(${26 + 40 * v | 0},${34 + 150 * v | 0},${30 + 70 * v | 0})`;
  }
}

// ── loop ─────────────────────────────────────────────────────────────────
const clock = new THREE.Clock();
const camTarget = new THREE.Vector3();
let acc = 0, frames = 0, fpsT = 0;

function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, clock.getDelta());
  const me = crew[focus];

  const fwd  = driving ? ((keys.KeyW || keys.ArrowUp) ? 1 : 0) : 0.55;
  const turn = driving ? (((keys.KeyD || keys.ArrowRight) ? 1 : 0)
                        - ((keys.KeyA || keys.ArrowLeft) ? 1 : 0)) : Math.sin(performance.now() * 0.0004) * 0.6;
  const eat  = keys.Space ? 1 : 0;

  for (const c of crew) {
    if (c === me) c.update(dt, fwd, turn);
    else c.update(dt, 0.5, Math.sin(performance.now() * 0.0003 + 2) * 0.5);
  }

  if (firstPerson) {
    me.eye.getWorldPosition(camera.position);
    camera.quaternion.copy(me.neck.getWorldQuaternion(new THREE.Quaternion()));
    camera.rotateY(Math.PI);
  } else {
    const back = new THREE.Vector3(-Math.sin(me.heading), 0, -Math.cos(me.heading));
    camTarget.copy(me.group.position).addScaledVector(back, 6.5).setY(
      me.group.position.y + 3.4);
    camera.position.lerp(camTarget, Math.min(1, dt * 6));
    camera.lookAt(me.group.position.x, me.group.position.y + 1.5, me.group.position.z);
  }

  // Vision at ~20Hz. It is a second full render; doing it every frame is the
  // single easiest way to halve the frame rate for no visible benefit.
  acc += dt;
  if (acc > 0.05) { acc = 0; renderVision(me); }

  updateHud(me, fwd, turn, eat);
  renderer.render(scene, camera);

  if ((fpsT += dt) > 0.5) {
    document.getElementById("fps").textContent =
      `${Math.round(frames / fpsT)} fps`;
    frames = 0; fpsT = 0;
  }
  frames++;
}
tick();
