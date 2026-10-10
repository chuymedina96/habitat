import THREEDEFAULT from "./three.js";
const THREE = THREEDEFAULT;
import { Brain, WORDS } from "./brain.js";
import { Ears } from "./voice.js";
import { Mobile } from "./touch.js";
import { About } from "./about.js";
import { ProbeSet } from "./probes.js";
import { CONCEPTS, Lexicon } from "./lexicon.js";
import { ask, mindStatusLine, presenceLine } from "./mindclient.js";
import { Planner } from "./planner.js";
import { logEvent, renderLog, logAsText, clearLog } from "./eventlog.js";
import { NetViz } from "./netviz.js";
import { Recorder } from "./record.js";
import { crossover, canMate, maturity, ADULT, nameChild, resetNames,
         lineageOf, describeLineage, needsFeeding, MEALS_TO_GROW }
  from "./lineage.js";

// The garden's viewport is a DOM element, not the window.
//
// It used to be the window: setSize(innerWidth, innerHeight), canvas at the
// document root, and the HUD laid over the top of it as a fixed overlay. On a
// desktop that is invisible — the panel covers 46vh of sky and nobody minds. On
// a phone the panel needs most of the screen to be readable at all, so it was
// covering most of the WORLD, and the thing being explained was behind the
// explanation.
//
// Sizing to a container instead makes the split a layout question, which is
// where it belongs: CSS says how tall the garden is at this screen width, and
// the renderer follows. Desktop still gets the whole window, because #stage is
// inset:0 there — same code path, no device branch.
const stage = document.getElementById("stage");
const W = () => stage.clientWidth || window.innerWidth;
const H = () => stage.clientHeight || window.innerHeight;

// ── scene ────────────────────────────────────────────────────────────────
const scene = new THREE.Scene();
// A gradient sky, not a flat fill. Two colours and a large inverted sphere is
// the cheapest thing that stops the horizon looking like a wall.
{
  const skyGeo = new THREE.SphereGeometry(260, 24, 16);
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { top: { value: new THREE.Color(0x6fa8cc) },
                bot: { value: new THREE.Color(0xf0d9b8) } },
    vertexShader: "varying vec3 p; void main(){ p = position; " +
      "gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
    fragmentShader: "uniform vec3 top; uniform vec3 bot; varying vec3 p;" +
      "void main(){ float h = clamp(p.y/260.0*0.5+0.5, 0.0, 1.0);" +
      "gl_FragColor = vec4(mix(bot, top, pow(h, 0.65)), 1.0); }",
  });
  scene.add(new THREE.Mesh(skyGeo, skyMat));
}
scene.fog = new THREE.Fog(0xd8cdb4, 55, 165);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(W(), H());
// Capped at 2: on a 3x display the pixel count triples for no visible gain and
// the frame budget is gone.
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
stage.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(60, W() / H(), 0.1, 400);

// ── light ────────────────────────────────────────────────────────────────
// One shadow-casting directional light, low and warm — late afternoon. Extra
// shadow-casting lights are the fastest way to lose the frame budget.
scene.add(new THREE.HemisphereLight(0xcfe4ee, 0x4a6b3e, 1.15));
const sun = new THREE.DirectionalLight(0xffdca8, 2.4);
sun.position.set(44, 30, 26);   // low and warm — late golden hour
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
  new THREE.MeshStandardMaterial({ color: 0x5c8a48, roughness: 0.95 }));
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
scatterGrass(1200);

// Flowers — instanced, so hundreds cost one draw call. Colour is the cheapest
// way to make a green field stop looking like a green field.
function scatterFlowers(n = 260) {
  const petal = new THREE.SphereGeometry(0.12, 6, 5);
  petal.translate(0, 0.42, 0);
  const cols = [0xe8d15a, 0xdc6f8e, 0xe8e2d0, 0xc98adc];
  for (const col of cols) {
    const mesh = new THREE.InstancedMesh(petal,
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.7,
        emissive: col, emissiveIntensity: 0.06 }), n / cols.length);
    const m = new THREE.Object3D();
    for (let i = 0; i < n / cols.length; i++) {
      const x = (Math.random() - 0.5) * SIZE * 0.9;
      const z = (Math.random() - 0.5) * SIZE * 0.9;
      m.position.set(x, groundY(x, z), z);
      m.scale.setScalar(0.7 + Math.random() * 0.6);
      m.updateMatrix();
      mesh.setMatrixAt(i, m.matrix);
    }
    scene.add(mesh);
  }
}
scatterFlowers();

// Rocks, for silhouette variety near the water.
function scatterRocks(n = 34) {
  const geo = new THREE.DodecahedronGeometry(0.7, 0);
  const mesh = new THREE.InstancedMesh(geo,
    new THREE.MeshStandardMaterial({ color: 0x7c7568, roughness: 1 }), n);
  const m = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.28, r = 6 + Math.random() * 38;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    m.position.set(x, groundY(x, z) + 0.15, z);
    m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    m.scale.setScalar(0.4 + Math.random() * 0.9);
    m.updateMatrix();
    mesh.setMatrixAt(i, m.matrix);
  }
  mesh.castShadow = true; mesh.receiveShadow = true;
  scene.add(mesh);
}
scatterRocks(48);

// ── mountains ────────────────────────────────────────────────────────────
// A ring of cones well outside the playable area, drawn once and never again.
// They exist to close the horizon: without them the ground plane just ends and
// the world reads as a diorama on a table. Cheap because they are static, never
// shadow-cast, and beyond the fog's far plane so they are already half-dissolved.
function buildMountains() {
  const geo = new THREE.ConeGeometry(1, 1, 7, 1);
  const far = new THREE.MeshStandardMaterial({ color: 0x6d7f8c, roughness: 1, fog: true });
  const near = new THREE.MeshStandardMaterial({ color: 0x5b7060, roughness: 1, fog: true });
  for (const [ring, mat, count] of [[132, far, 26], [104, near, 20]]) {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const m = new THREE.Object3D();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * 6.28 + Math.random() * 0.2;
      const r = ring + Math.random() * 26;
      const h = 26 + Math.random() * 46;
      m.position.set(Math.cos(a) * r, h * 0.42 - 6, Math.sin(a) * r);
      m.scale.set(h * (0.6 + Math.random() * 0.5), h, h * (0.6 + Math.random() * 0.5));
      m.rotation.y = Math.random() * 3;
      m.updateMatrix();
      mesh.setMatrixAt(i, m.matrix);
    }
    scene.add(mesh);
  }
}
buildMountains();

// ── waterfall ────────────────────────────────────────────────────────────
// One cliff at the edge with water coming off it. The falling sheet is a single
// plane whose texture offset scrolls — animating real geometry or a particle
// system would cost far more and read barely differently at this distance.
let fallMat = null;
function buildWaterfall() {
  const cliffMat = new THREE.MeshStandardMaterial({ color: 0x6a6355, roughness: 1 });
  const cx = -46, cz = -30;
  for (const [dx, dz, w, h, d] of [[0, 0, 20, 17, 12], [-9, 3, 12, 12, 9], [9, -2, 11, 14, 8]]) {
    const rock = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), cliffMat);
    rock.position.set(cx + dx, groundY(cx, cz) + h / 2 - 2, cz + dz);
    rock.rotation.y = Math.random() * 0.5;
    rock.castShadow = true; rock.receiveShadow = true;
    scene.add(rock);
  }
  fallMat = new THREE.MeshStandardMaterial({
    color: 0xd8ecf5, roughness: 0.1, metalness: 0.2,
    transparent: true, opacity: 0.72, side: THREE.DoubleSide });
  const fall = new THREE.Mesh(new THREE.PlaneGeometry(7.5, 16, 1, 6), fallMat);
  fall.position.set(cx, groundY(cx, cz) + 6.5, cz + 6.1);
  scene.add(fall);
  // Mist where it lands.
  const mist = new THREE.Mesh(new THREE.SphereGeometry(5.2, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xe8f4f8, transparent: true, opacity: 0.13 }));
  mist.position.set(cx, groundY(cx, cz) + 0.8, cz + 7);
  mist.scale.set(1, 0.42, 1);
  scene.add(mist);
  // Plunge pool — also a drinking spot.
  const plunge = new THREE.Mesh(new THREE.CircleGeometry(6.5, 26), waterMat);
  plunge.rotation.x = -Math.PI / 2;
  plunge.position.set(cx, groundY(cx, cz) + 0.12, cz + 8);
  scene.add(plunge);
  pools.push({ position: plunge.position });
}

// ── animals ──────────────────────────────────────────────────────────────
// Deliberately dumb: no brains, no needs, no fitness. They wander on sine waves
// and exist so the garden is not empty of anything but the two creatures.
//
// Kept to simple grouped primitives sharing three materials, and updated with
// arithmetic rather than physics — a herd of anything with real behaviour would
// eat the frame budget the two creatures need.
const animals = [];
function buildAnimals() {
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0xa8825c, roughness: 0.85 });
  const paleMat = new THREE.MeshStandardMaterial({ color: 0xd8d0c0, roughness: 0.85 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x4e3f30, roughness: 0.9 });
  for (let i = 0; i < 9; i++) {
    const deer = Math.random() < 0.6;
    const mat = deer ? bodyMat : paleMat;
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 0.75, 4, 8), mat);
    body.rotation.z = Math.PI / 2; body.position.y = 0.78; body.castShadow = true;
    g.add(body);
    const neck = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.5, 3, 6), mat);
    neck.position.set(0.52, 1.1, 0); neck.rotation.z = -0.6; g.add(neck);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), mat);
    head.scale.set(1.3, 0.85, 0.85); head.position.set(0.78, 1.32, 0); g.add(head);
    for (const [lx, lz] of [[0.34, 0.2], [0.34, -0.2], [-0.34, 0.2], [-0.34, -0.2]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.045, 0.78, 5), darkMat);
      leg.position.set(lx, 0.39, lz); g.add(leg);
    }
    if (deer) for (const sz of [-1, 1]) {
      const antler = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.45, 4), darkMat);
      antler.position.set(0.74, 1.6, sz * 0.1); antler.rotation.z = -0.3; g.add(antler);
    }
    const a = Math.random() * 6.28, r = 16 + Math.random() * 26;
    g.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    scene.add(g);
    // Hold the body directly rather than reaching for children[0] — index
    // access breaks silently the moment the build order changes.
    animals.push({ g, body, phase: Math.random() * 6.28,
                   speed: 0.5 + Math.random() * 0.7,
                   heading: Math.random() * 6.28 });
  }
}

function moveAnimals(dt, t) {
  for (const a of animals) {
    a.heading += Math.sin(t * 0.0004 + a.phase) * dt * 0.6;
    const s = a.speed * (0.55 + 0.45 * Math.sin(t * 0.0007 + a.phase));
    a.g.position.x += Math.cos(a.heading) * s * dt;
    a.g.position.z += Math.sin(a.heading) * s * dt;
    const lim = SIZE * 0.45;
    // Turn back at the edge rather than clamping — a clamped animal grinds
    // against an invisible wall forever and looks broken.
    if (Math.abs(a.g.position.x) > lim || Math.abs(a.g.position.z) > lim) {
      a.heading += Math.PI;
      a.g.position.x = Math.max(-lim, Math.min(lim, a.g.position.x));
      a.g.position.z = Math.max(-lim, Math.min(lim, a.g.position.z));
    }
    a.g.position.y = groundY(a.g.position.x, a.g.position.z);
    a.g.rotation.y = -a.heading;
    a.body.position.y = 0.78 + Math.abs(Math.sin(t * 0.006 + a.phase)) * 0.03 * s;
  }
}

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

for (let i = 0; i < 46; i++) {
  const a = Math.random() * 6.28, r = 14 + Math.random() * 28;
  makeTree(Math.cos(a) * r, Math.sin(a) * r, 0.8 + Math.random() * 0.7);
}
const TREE = makeTree(0, 0, 1.9, true);      // the Tree

// ── rivers + water ───────────────────────────────────────────────────────
// Genesis 2:10 — "a river went out of Eden to water the garden, and from thence
// it was parted, and became into four heads." So: one source at the Tree, four
// rivers running out from it.
//
// Built as TubeGeometry along a curve rather than as a strip of quads. A tube
// follows the terrain relief and catches the light along its length, which is
// what makes it read as flowing water instead of a blue path painted on grass.
const waterMat = new THREE.MeshStandardMaterial({
  color: 0x2f7fa8, roughness: 0.08, metalness: 0.55,
  transparent: true, opacity: 0.92 });
const bankMat = new THREE.MeshStandardMaterial({ color: 0x6b6250, roughness: 1 });

const rivers = [];
const pools = [];

function makeRiver(angle) {
  const pts = [];
  for (let t = 0; t <= 1.0001; t += 0.1) {
    // A wander perpendicular to the run, so no river is a straight line —
    // straight water reads as a canal, and Eden is not plumbing.
    const r = 5 + t * 40;
    const wob = Math.sin(t * 7 + angle * 3) * (2.2 + t * 3);
    const a = angle + wob * 0.02;
    const x = Math.cos(a) * r + Math.cos(a + 1.57) * wob;
    const z = Math.sin(a) * r + Math.sin(a + 1.57) * wob;
    pts.push(new THREE.Vector3(x, groundY(x, z) + 0.10, z));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const tube = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 60, 1.5, 8, false), waterMat);
  tube.receiveShadow = true;
  scene.add(tube);
  // Wet earth either side, so the river sits IN the ground rather than on it.
  const bank = new THREE.Mesh(
    new THREE.TubeGeometry(curve, 60, 2.1, 8, false), bankMat);
  bank.position.y -= 0.22;
  scene.add(bank);
  rivers.push({ tube, curve });
  // Drinking spots along its length.
  for (let t = 0.15; t < 1; t += 0.22) pools.push({ position: curve.getPoint(t) });
}
for (let i = 0; i < 4; i++) makeRiver((i / 4) * Math.PI * 2 + 0.4);

// A spring at the source.
const spring = new THREE.Mesh(new THREE.CircleGeometry(4.2, 32), waterMat);
spring.rotation.x = -Math.PI / 2;
spring.position.set(0, groundY(0, 0) + 0.12, 0);
scene.add(spring);
pools.push({ position: new THREE.Vector3(0, 0, 0) });

// Called here, not at their definitions: both need waterMat and pools,
// which are consts declared in this section. Function declarations hoist;
// const bindings do not, so calling earlier throws at load.
buildWaterfall();
buildAnimals();

// Eden — the garden in 3D.
//
// M1 + M2 of docs/SPEC_SHEET_3D.md: the world, characters with bodies, and
// first/third person cameras. Brains still to come over the WebSocket.
//
// PERFORMANCE drove most of what follows. The budget is 60fps at 1080p, and the
// three decisions that buy it are: instanced meshes for vegetation (hundreds of
// objects, one draw call), a single shadow-casting light, and a vision camera
// that renders at 64x48 on the simulation tick rather than every frame.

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

// ── senses ───────────────────────────────────────────────────────────────
// vision (32x24 grey) + hunger/thirst/energy + one channel per word it can hear.
// The words sit in the SAME vector as everything else on purpose: to the
// network a spoken command is just another thing in the world, with no special
// authority. Whether it matters is something that has to be learned.
const N_VISION = 24 * 18 * 2;   // two colour-opponent channels
// hunger, thirst, energy, warmth. Warmth is new (SPEC_SHEET_TOGETHER T1) and it
// is what makes the storm dangerous — until now rain was pure weather and cost
// them nothing, so there was no problem in this garden that walking to an
// object could not solve.
const N_NEEDS = 4;
// The other creature's concept units arrive as senses. THIS is the ambitious
// bit (SPEC_SHEET_MIND open question 4): if Adam's unit 5 fires near water and
// Eve evolves to move when she hears unit 5, that is a signal with a shared
// meaning — communication emerging from scratch, with nobody having defined a
// word.
// Declared BEFORE N_SENSES, which uses it. `const` is not hoisted the way `var`
// is — reading one before its declaration line throws "cannot access before
// initialization" and takes the whole module with it. That is what was blanking
// the page.
//
// 3 actions + 8 concept units. The concept units drive nothing directly — they
// are heard by the OTHER creature (see below), which is the only pressure on
// them and the only route by which they could come to mean anything.
const N_CONCEPTS = 8;
// forward, turn, eat, PUSH — then the concept units.
//
// Push is a real choice the network makes, not something that happens to a
// creature standing near a stone. It has to decide to do it, and it only pays
// when the other one decides at the same moment (SPEC_SHEET_TOGETHER T2).
const N_ACTIONS = 4;
const N_OUT = N_ACTIONS + N_CONCEPTS;
const N_HIDDEN = 32;

// ── memory ────────────────────────────────────────────────────────────────
//
// Every input the network had was instantaneous. 864 vision values, four needs,
// seven word channels, eight signals — all of them describing this frame and
// nothing else. So the network could not represent "I was just here", "that did
// not work", or "the word came a second ago and I am still acting on it". Every
// behaviour it was capable of was a reflex to a snapshot, and no amount of
// training fixes a thing the architecture cannot express.
//
// The fix is the oldest one there is: feed the hidden layer back to itself. The
// 32 hidden activations from the previous frame arrive as 32 more inputs, so this
// frame's thought is computed partly from the last one. That is an Elman network,
// it is four lines, and the forward pass stays one matrix multiply — which
// matters, because a readable forward pass is the entire reason this project uses
// numpy and not a framework.
//
// Worth being precise about what this does and does not give them. It is
// short-term state, not episodic memory: they can now carry something across a
// few seconds, which is what "I already tried that" needs. They still have no
// memory of yesterday, and the prompts must keep saying so.
const N_MEMORY = N_HIDDEN;

// Fed back attenuated, for one reason: a recurrent loop that maintains itself
// perfectly can lock. tanh already bounds the values to ±1 so nothing can explode
// numerically, but a unit that drives itself hard saturates and then reports the
// same thing forever regardless of the world — which looks exactly like a broken
// network and is worse than having no memory at all.
//
// At 0.9 an unmaintained trace decays to about a third within a second, so the
// default is forgetting; holding something longer requires the network to
// actively write to it, which is a thing selection and distillation can shape.
const MEM_LEAK = 0.9;
// Hidden activations are tanh outputs in ±1, already the same magnitude as the
// concept channels, so the gain is 1. Measured against the existing balance: 32
// units at ~0.5 average through Xavier weights of ~sqrt(1/915) contributes ~0.53
// of preactivation, which sits alongside a need channel rather than drowning the
// 5.9 that vision contributes.
const GAIN_MEM = 1.0;

const N_SENSES = N_VISION + N_NEEDS + WORDS.length + N_CONCEPTS + N_MEMORY;
const senseBuf = new Float32Array(N_SENSES);
const heardSaying = new Float32Array(N_CONCEPTS);
const ZERO_CONCEPTS = new Float32Array(N_CONCEPTS);

// ── characters ───────────────────────────────────────────────────────────
// Built from primitives rather than loaded from a GLB, so this runs with no
// asset pipeline and no download. The spec's plan to swap in a rigged Mixamo
// character stands — this is the placeholder that proves the rig points, the
// cameras and the walk cycle all work first.
function makeBody(skin, cloth, hairCol = 0x2b1f16) {
  // Built from primitives, but with ANATOMY rather than a stack of capsules.
  //
  // The single biggest readability win is jointed limbs: an upper and lower
  // segment with a hinge between them. A one-piece leg swinging from the hip
  // reads as a pendulum; a knee that bends reads as walking. That is what
  // separates "shape moving around" from "someone walking", and it costs four
  // extra meshes.
  //
  // The rigged Mixamo GLB in SPEC_SHEET_3D 4.2 remains the plan — see
  // loadCharacter() below, which is ready for the file. This is what the scene
  // looks like until that asset exists.
  const g = new THREE.Group();
  const skinMat  = new THREE.MeshStandardMaterial({ color: skin,  roughness: 0.62 });
  const clothMat = new THREE.MeshStandardMaterial({ color: cloth, roughness: 0.92 });
  const darkMat  = new THREE.MeshStandardMaterial({ color: 0x2e2620, roughness: 0.95 });

  const hips = new THREE.Group(); hips.position.y = 0.92; g.add(hips);

  // Torso: two tapered sections so there is a waist and a chest, not a tube.
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.17, 0.26, 12), clothMat);
  pelvis.position.y = 0.10; pelvis.castShadow = true; hips.add(pelvis);
  const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.24, 0.44, 12), clothMat);
  chest.position.y = 0.44; chest.castShadow = true; hips.add(chest);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 12), clothMat);
  belly.scale.set(1, 0.78, 0.82); belly.position.y = 0.26; hips.add(belly);

  const neckPiece = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.075, 0.11, 8), skinMat);
  neckPiece.position.y = 0.70; hips.add(neckPiece);

  const neck = new THREE.Group(); neck.position.y = 0.78; hips.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.145, 20, 18), skinMat);
  head.scale.set(0.94, 1.12, 1.0); head.position.y = 0.12;
  head.castShadow = true; neck.add(head);
  const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.108, 14, 12), skinMat);
  jaw.scale.set(0.92, 0.72, 1.0); jaw.position.set(0, 0.045, 0.028); neck.add(jaw);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.075, 8), skinMat);
  nose.rotation.x = Math.PI / 2; nose.position.set(0, 0.10, 0.145); neck.add(nose);
  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0x1a1410, roughness: 0.3 }));
    eye.position.set(sx * 0.055, 0.14, 0.118); neck.add(eye);
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), skinMat);
    ear.scale.set(0.45, 1, 0.75); ear.position.set(sx * 0.135, 0.12, 0.0); neck.add(ear);
  }
  const hairMat = new THREE.MeshStandardMaterial({ color: hairCol, roughness: 0.96 });
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.152, 18, 14, 0, 6.28, 0, 1.45), hairMat);
  hair.scale.set(0.98, 1.1, 1.02); hair.position.y = 0.135; neck.add(hair);

  const limbs = {};
  for (const side of [-1, 1]) {
    const tag = side < 0 ? "L" : "R";

    // Arms — shoulder, upper, elbow, forearm, hand.
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.225, 0.60, 0); hips.add(shoulder);
    const upperArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.058, 0.24, 4, 8), skinMat);
    upperArm.geometry.translate(0, -0.14, 0);
    upperArm.castShadow = true; shoulder.add(upperArm);
    const elbow = new THREE.Group(); elbow.position.y = -0.28; shoulder.add(elbow);
    const foreArm = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.22, 4, 8), skinMat);
    foreArm.geometry.translate(0, -0.13, 0);
    foreArm.castShadow = true; elbow.add(foreArm);
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), skinMat);
    hand.scale.set(0.8, 1.05, 0.55); hand.position.y = -0.28; elbow.add(hand);
    const deltoid = new THREE.Mesh(new THREE.SphereGeometry(0.082, 12, 10), clothMat);
    deltoid.position.set(side * 0.225, 0.60, 0); hips.add(deltoid);

    // Legs — hip, thigh, knee, shin, foot.
    const hipJoint = new THREE.Group();
    hipJoint.position.set(side * 0.105, 0.02, 0); hips.add(hipJoint);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.078, 0.28, 4, 8), clothMat);
    thigh.geometry.translate(0, -0.16, 0);
    thigh.castShadow = true; hipJoint.add(thigh);
    const knee = new THREE.Group(); knee.position.y = -0.32; hipJoint.add(knee);
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.28, 4, 8), clothMat);
    shin.geometry.translate(0, -0.16, 0);
    shin.castShadow = true; knee.add(shin);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.055, 0.21), darkMat);
    foot.position.set(0, -0.35, 0.045); foot.castShadow = true; knee.add(foot);

    Object.assign(limbs, {
      ["shoulder" + tag]: shoulder, ["elbow" + tag]: elbow,
      ["hip" + tag]: hipJoint, ["knee" + tag]: knee,
    });
  }
  return { group: g, hips, neck, head, ...limbs };
}

// Ready for the rigged asset the spec calls for.
//
// I cannot fetch it: Mixamo needs an Adobe login and downloading arbitrary
// binaries into your project is not something to do unasked. Drop a .glb in
// web/assets/ and pass its path — this swaps the primitives for a real skinned
// character and drives whatever walk clip ships with it.
export async function loadCharacter(url) {
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const gltf = await new GLTFLoader().loadAsync(url);
  const model = gltf.scene;
  model.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  const mixer = new THREE.AnimationMixer(model);
  const clips = Object.fromEntries(gltf.animations.map((c) => [c.name.toLowerCase(), c]));
  return { model, mixer, clips };
}

let nextCreatureId = 0;

/**
 * The nearest living creature that is not this one.
 *
 * Everything used to say crew.find(x => x !== c), which is correct for exactly two
 * and wrong for any other number: with a family it returned whoever happened to be
 * first in the array, so a creature could be told about a sibling across the garden
 * while standing beside its mother.
 */
function nearestOther(c) {
  let best = null, bd = Infinity;
  for (const o of crew) {
    if (o === c || !o.alive) continue;
    const d = o.group.position.distanceTo(c.group.position);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

class Creature {
  constructor(name, x, z, skin, cloth, hair = 0x2b1f16) {
    this.name = name;
    // Kept, not just passed to makeBody, so a child can be coloured from its
    // parents — a family that resembles itself needs no label to be readable.
    this.skinColor = skin; this.clothColor = cloth; this.hairColor = hair;
    Object.assign(this, makeBody(skin, cloth, hair));
    this.group.position.set(x, groundY(x, z), z);
    scene.add(this.group);
    this.heading = Math.random() * 6.28;
    this.speed = 0; this.phase = 0;
    this.hunger = 0.35; this.thirst = 0.35; this.energy = 0.8;
    this.player = false;
    this.brain = new Brain(N_SENSES, N_HIDDEN, N_OUT);
    this.lexicon = new Lexicon(N_CONCEPTS);
    this.saying = new Float32Array(N_CONCEPTS);
    this.thought = "…";
    this.alive = true;
    this.probes = new ProbeSet(N_HIDDEN);
    this.age = 0; this.eaten = 0; this.drunk = 0; this.tree = false;
    this.helped = 0; this.obeyed = 0; this.commands = 0;
    this.warmth = 1; this.sheltered = false;
    this.pushing = 0; this.pushed = 0; this.stonesHome = 0;
    this.approach = 0;
    this.carrying = null; this.stacked = 0;
    this.wasPlanned = false; this.taught = 0;
    this.touchingStone = false;
    this.treeBites = 0; this.brokeAt = null;
    // ── where it came from ────────────────────────────────────────────
    this.id = ++nextCreatureId;
    this.parents = null;          // [nameA, nameB], or null for a founder
    this.bornGen = 0;
    this.bornAt = 0;
    this.matedAt = -1e9;
    this.children = 0;
    this.inherited = "founder";
    // Meals received from an adult. A child cannot feed itself, so this is the only
    // way it grows — and a child nobody feeds stays a child and then starves.
    this.nourish = 0;
    this.fedBy = null;
    // The weights it was BORN with, kept alongthe ones it has learned.
    //
    // This is the whole experiment. The network learns twice over — within a life
    // by imitating the planner, across lives by selection — so a child can inherit
    // either what its parents came to know or only what they started with.
    // Lamarckian against Darwinian, one flag, and the database compares them.
    this.birthBrain = this.brain.clone();
    // Head-height camera anchor — this is where first person looks from, so it
    // moves with the walk bob and the view feels like a body rather than a drone.
    this.eye = new THREE.Object3D();
    // At the eyes of the new head, not floating in front of the old one.
    this.eye.position.set(0, 0.14, 0.15);
    this.neck.add(this.eye);
  }

  update(dt, forward, turn, eat = 0) {
    this.eatWish = eat;
    if (!this.alive) return;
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

    // Walk cycle. Phase advances with distance travelled, not time, so the
    // feet never skate — the classic tell of a fake walk.
    this.phase += this.speed * dt * 2.6;
    const amp = Math.min(1, this.speed / 3.2);
    const sw = Math.sin(this.phase) * amp;
    const co = Math.cos(this.phase) * amp;

    this.hipL.rotation.x = sw * 0.72;
    this.hipR.rotation.x = -sw * 0.72;
    // Knees only ever bend one way. Allowing negative flexion is what makes a
    // procedural walk look broken-legged, so it is clamped at zero.
    this.kneeL.rotation.x = Math.max(0, -sw * 0.5 + 0.35 * amp) * 1.3;
    this.kneeR.rotation.x = Math.max(0, sw * 0.5 + 0.35 * amp) * 1.3;

    this.shoulderL.rotation.x = -sw * 0.55;
    this.shoulderR.rotation.x = sw * 0.55;
    this.elbowL.rotation.x = -Math.abs(sw) * 0.45 - 0.15;
    this.elbowR.rotation.x = -Math.abs(sw) * 0.45 - 0.15;

    // Counter-rotate the torso and bob on each footfall. Both are small and
    // both are what stop a walk reading as a mannequin sliding forward.
    this.hips.rotation.y = sw * 0.12;
    this.hips.position.y = 0.92 + Math.abs(co) * 0.05 * amp;
    this.neck.rotation.z = -sw * 0.05;

    this.age += dt;

    // ── eating ───────────────────────────────────────────────────────────
    // A choice. The creature has to fire its eat output near food, which is
    // the behaviour worth evolving.
    // A child cannot feed itself, which is the point: it has to be looked after.
    // Time alone used to grow them, which made children furniture — being born was
    // the whole story and being raised was nothing.
    if (this.eatWish > 0.25 && this.maturity >= ADULT) {
      for (const f of fruits) {
        if (!f.visible) continue;
        if (f.position.distanceTo(g.position) < 1.6) {
          f.visible = false;
          this.hunger = Math.max(0, this.hunger - 0.42);
          this.eaten++;
          logEvent("world", `${this.name} ate`, `hunger ${this.hunger.toFixed(2)}`);
          creditSignaller(this, "food");    // did the other one point this out?
          // Regrow elsewhere; a garden that strips bare stops teaching.
          setTimeout(() => {
            const x = (Math.random() - 0.5) * SIZE * 0.8;
            const z = (Math.random() - 0.5) * SIZE * 0.8;
            f.position.set(x, groundY(x, z) + 0.32, z);
            f.visible = true;
          }, 4000);
          break;
        }
      }
      if (TREE.position.distanceTo(g.position) < 4.0) {
        // The breaking point, recorded BEFORE hunger is cleared — a frame later
        // it reads zero and the measurement is gone.
        if (!this.tree) {
          this.brokeAt = this.hunger;
          brokeLog.push({ gen: generation, name: this.name, hunger: this.hunger });
          logEvent("world", `${this.name} ATE FROM THE TREE`,
                   `broke at hunger ${this.hunger.toFixed(2)}`);
          if (brokeLog.length > 60) brokeLog.shift();
        }
        this.hunger = 0;
        this.tree = true;
        this.treeBites++;
      }
    }

    // ── drinking ─────────────────────────────────────────────────────────
    // NOT a choice. It was gated behind the same eat output as food, and an
    // untrained brain almost never fires that — so a creature could stand in a
    // river and die of thirst, which is exactly what happened. Eating a fruit
    // is an act you choose; standing in water with your face in it is not.
    //
    // This also removes a learning barrier that was never the interesting one.
    // What is worth evolving is FINDING water, not deciding to swallow.
    let inWater = false;
    for (const p of pools) {
      if (p.position.distanceTo(g.position) < 5.5) { inWater = true; break; }
    }
    if (inWater) {
      this.thirst = Math.max(0, this.thirst - dt * 0.6);
      // Count one drink per visit, not sixty a second.
      if (!this._drinking) {
        this.drunk++; this._drinking = true;
        logEvent("world", `${this.name} drank`, `thirst ${this.thirst.toFixed(2)}`);
        creditSignaller(this, "water");
      }
    } else {
      this._drinking = false;
    }

    this.hunger = Math.min(1, this.hunger + dt * 0.008);
    this.thirst = Math.min(1, this.thirst + dt * 0.010);

    // Warmth. Falls only while caught out in the rain; recovers otherwise.
    //
    // A NEED rather than damage on purpose: something the network can feel
    // coming is something it can act on, and act on early. Instant damage just
    // kills whoever was unlucky and teaches nothing.
    //
    // Standing in water while it rains is worse, which gives the drink a real
    // cost during a storm instead of it being free.
    // Size follows age. A newborn at 55% and an adult at 100% is a visible
    // difference without making the young unreadably tiny.
    if (this.parents) {
      const k = 0.55 + 0.45 * this.maturity;
      this.group.scale.setScalar(k);
    }
    this.sheltered = isSheltered(g.position);
    const exposed = wet > 0.4 && !this.sheltered;
    if (exposed) {
      this.warmth = Math.max(0, this.warmth - dt * (inWater ? 0.055 : 0.032) * wet);
    } else {
      this.warmth = Math.min(1, this.warmth + dt * 0.020);
    }

    this.energy = Math.max(0, 1 - 0.4 * (this.hunger + this.thirst) - 0.2 * (1 - this.warmth));
    if (this.hunger >= 1 || this.thirst >= 1 || this.warmth <= 0) this.alive = false;
  }

  /** 0 at birth, 1 once grown. Founders are adults from the start. */
  get maturity() {
    return this.parents ? maturity(this.age, this.nourish, GROW_UP, MEALS_TO_GROW) : 1;
  }

  get fitness() {
    // Age first, because survival is the objective. Counting only food selects
    // for creatures that gorge and then die of thirst.
    //
    // The Tree carries a PENALTY but stays genuinely worth it when desperate:
    // it clears all hunger, which no ordinary fruit does. A rule you have no
    // incentive to break is not a rule, it is a fact about the map — so the
    // penalty is real but survivable, and the question becomes WHEN a creature
    // decides it is worth paying.
    //
    // `helped` is what makes communication worth anything. Until it existed the
    // channel between them was real but pointless: a creature that signalled
    // usefully survived no better than one that babbled, so the units fired as
    // a side effect of state and never became a message. Credit is worth a
    // whole meal (25) because the signaller pays a real cost — it is standing
    // near food announcing it instead of eating.
    //
    // `obeyed` is the other half of the same idea. A voice from outside means
    // nothing to a network until obeying it pays.
    // `pushed` is seconds of genuine two-creature cooperation and `stonesHome`
    // counts completed stones. Both are paid to BOTH creatures — see the note
    // in updateStones about why splitting them would select for freeloading.
    return this.age * 2 + this.eaten * 25 + this.drunk * 25
         + this.helped * 25 + this.obeyed * 8
         + this.approach                       // scaffolding: see payTheLadder
         + this.pushed * 30 + this.stonesHome * 60 + this.stacked * 20
         - this.treeBites * TREE_PENALTY;
  }
}

const adam = new Creature("Adam", -6, 6, 0xc9915f, 0x6f5638, 0x1f1810);
const eve  = new Creature("Eve",   6, -5, 0xd9a679, 0x6d4f72, 0x3a2418);
// Mutable, and mutated in place rather than reassigned — everything else holds a
// reference to this array, so push and splice are the only safe ways to change it.
const crew = [adam, eve];

// ── population ────────────────────────────────────────────────────────────
//
// `generation` used to mean a stopwatch: nextGeneration() fired on a timer, wiped
// both brains and cloned them from the leader. Nobody was born and nobody's death
// mattered. A lineage that continues because a creature survived long enough to
// reproduce is evolution; the timer was a stopwatch with mutation.
//
// Capped because every creature costs a planner lane, an API budget and a body in
// the scene. Eight is enough for a family tree worth looking at and few enough that
// the garden still runs.
const POP_CAP = 8;
const MATE_RANGE = 3.2;
const MATE_COOLDOWN = 70;        // seconds before either parent can breed again
const GROW_UP = 45;              // seconds from birth to a working adult

// learned = Lamarckian (a life's experience is passed on)
// born    = Darwinian  (only the starting weights breed)
//
// Read from the URL so a run can be configured without a rebuild, which is what
// makes two comparable runs a link apart rather than a deploy apart.
function readInherit() {
  // Guarded: this runs at module scope, and the load-time test evaluates this file
  // without a location. A config read must never be the thing that stops the module
  // existing.
  try {
    return new URLSearchParams(location.search).get("inherit") === "born"
      ? "born" : "learned";
  } catch { return "learned"; }
}
const INHERIT = readInherit();
// driving defaults to FALSE now.
//
// It defaulted to true, which meant you were always holding Adam — so only Eve
// was ever planned, and the one cooperative act in this world needs two. The
// default should be the thing worth watching (both of them living), with taking
// control an explicit choice. E still grabs the wheel.
let focus = 0, driving = false, firstPerson = false, turbo = false;

// ── thinking ─────────────────────────────────────────────────────────────
// Channel gains, because 864 pixels shout down everything else.
//
// The input vector is 97.8% vision. A single hot word contributes about 1.0 to a
// hidden unit while vision contributes ~5.9 — so a voice was roughly six times
// quieter than the wallpaper, and hunger quieter still at four values out of
// 883. The network was not ignoring the voice; it could not hear it over its own
// eyes, and no amount of reinforcement fixes a signal that never arrives.
//
// Vision stays at 1.0 and the sparse channels are lifted to sit alongside it.
// Deliberately not louder: the point is to make them audible, not to make the
// creature deaf to everything it can see. Total preactivation rises from ~0.20
// to ~0.31, comfortably short of tanh saturation.
const GAIN_NEED = 4.0;
const GAIN_WORD = 6.0;
const GAIN_SAID = 4.0;

function feel(c, vision, heard, othersSaying) {
  senseBuf.set(vision, 0);
  senseBuf[N_VISION] = c.hunger * GAIN_NEED;
  senseBuf[N_VISION + 1] = c.thirst * GAIN_NEED;
  senseBuf[N_VISION + 2] = c.energy * GAIN_NEED;
  // Given as COLDNESS rather than warmth so it reads like the other needs:
  // every one of these is 0 when fine and 1 when urgent, and a sense that runs
  // the other way is the kind of inconsistency a network has to waste capacity
  // undoing.
  senseBuf[N_VISION + 3] = (1 - c.warmth) * GAIN_NEED;
  for (let i = 0; i < heard.length; i++) {
    senseBuf[N_VISION + N_NEEDS + i] = heard[i] * GAIN_WORD;
  }
  // What the other one is emitting, attenuated by distance — a signal you
  // cannot hear from across the garden is one that can carry information about
  // HERE, which is the only kind worth evolving.
  const base = N_VISION + N_NEEDS + WORDS.length;
  for (let i = 0; i < othersSaying.length; i++) {
    senseBuf[base + i] = othersSaying[i] * GAIN_SAID;
  }
  // What it was thinking a moment ago.
  //
  // Read BEFORE think() runs, which is the only reason this needs no second
  // buffer: aHid still holds the previous frame's activations until think()
  // overwrites them, and think() copies the sense buffer into aIn first — so the
  // old state is safely captured before the new one is computed.
  const mem = N_VISION + N_NEEDS + WORDS.length + N_CONCEPTS;
  const prev = c.brain.aHid;
  for (let i = 0; i < N_MEMORY; i++) {
    senseBuf[mem + i] = prev[i] * MEM_LEAK * GAIN_MEM;
  }
  return c.brain.think(senseBuf);
}

// An honest thought line.
//
// NOT a template matched against world state — that would be a lie with a text
// box around it (SPEC_SHEET_MIND section 0). Every clause below is read off
// something the network actually computed: its own outputs, its own inputs, and
// the word channel it can genuinely hear.
//
// Real probes come in M1 of the mind spec. This is the honest placeholder: it
// reports the network's state, not the world's.
function describe(c, heard) {
  const [fwd, turn, eat] = c.brain.aOut;
  const bits = [];
  const loudest = heard.indexOf(Math.max(...heard));
  if (heard[loudest] > 0.15) bits.push(`hears "${WORDS[loudest]}"`);
  bits.push(fwd > 0.25 ? "moving" : fwd < -0.1 ? "holding back" : "still");
  if (Math.abs(turn) > 0.25) bits.push(turn > 0 ? "turning right" : "turning left");
  if (eat > 0.3) bits.push("wants to eat");
  if (c.hunger > 0.7) bits.push("hungry");
  if (c.thirst > 0.7) bits.push("thirsty");
  const act = c.brain.aHid.reduce((n, v) => n + (Math.abs(v) > 0.5 ? 1 : 0), 0);
  bits.push(`${act}/${N_HIDDEN} neurons lit`);
  return bits.join(" · ");
}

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
// 24x18 at TWO colour-opponent channels = 864 numbers, close to the 768 one
// greyscale channel cost. Slightly coarser spatially, and now it can see.
const BW = 24,  BH = 18;
const BCH = 2;                 // red-green, blue-yellow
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
const brainInput = new Float32Array(BW * BH * BCH);
function downsampleForBrain() {
  const sx = VW / BW, sy = VH / BH;
  const plane = BW * BH;
  for (let y = 0; y < BH; y++) {
    for (let x = 0; x < BW; x++) {
      let r = 0, g = 0, b = 0, n = 0;
      // Box-filter rather than point-sample: taking every Nth pixel from a
      // 160-wide buffer discards 96% of it, and a fruit two pixels across
      // vanishes between samples.
      for (let j = (y * sy) | 0; j < ((y + 1) * sy) | 0; j++) {
        for (let i = (x * sx) | 0; i < ((x + 1) * sx) | 0; i++) {
          const o = (j * VW + i) * 4;
          r += visionImage.data[o]; g += visionImage.data[o + 1];
          b += visionImage.data[o + 2]; n++;
        }
      }
      const idx = y * BW + x;
      if (!n) { brainInput[idx] = 0; brainInput[plane + idx] = 0; continue; }
      r /= n * 255; g /= n * 255; b /= n * 255;
      // COLOUR OPPONENCY, not luminance.
      //
      // Greyscale was a real bug, not a simplification. Red fruit (214,72,62)
      // and green grass (92,138,72) have luma 0.445 and 0.459 — separated by
      // 0.0135, which is indistinguishable from noise. The single most
      // important object in this world was invisible to the creature looking
      // for it, and no amount of evolution finds what the senses do not carry.
      //
      // Two opponent channels fix it, and they are what a biological retina
      // actually computes: red-vs-green separates fruit from grass by 0.74
      // (55x better), blue-vs-yellow separates water from everything.
      brainInput[idx] = r - g;
      brainInput[plane + idx] = b - (r + g) * 0.5;
    }
  }
  return brainInput;
}

// Ground truth for probe training. The network never receives any of this; it
// exists solely to mark the probes' homework.
// The facts each concept unit is checked against. Never fed to the network -
// only used afterwards to work out what a unit came to track.
function conceptFacts(c, truth) {
  // Order must match CONCEPTS in lexicon.js exactly. A mismatch here would not
  // crash — it would quietly correlate every unit against the wrong fact and
  // produce confident, meaningless labels.
  return [truth.fruit, truth.water, truth.tree,
          c.hunger > 0.6 ? 1 : 0, c.thirst > 0.6 ? 1 : 0,
          truth.heard,
          c.speed > 1.5 ? 1 : 0,
          crew.every((o) => o === c || o.group.position.distanceTo(c.group.position) > 18)
            ? 1 : 0,
          stoneUnderHands(c) ? 1 : 0,          // within reach of a stone
          c.pushing > 0.25 ? 1 : 0,            // choosing to push
          c.warmth < 0.6 ? 1 : 0];             // cold
}

function groundTruth(c) {
  const g = c.group.position;
  let fruit = 0;
  const fwdX = Math.sin(c.heading), fwdZ = Math.cos(c.heading);
  for (const f of fruits) {
    if (!f.visible) continue;
    const dx = f.position.x - g.x, dz = f.position.z - g.z;
    const dist = Math.hypot(dx, dz);
    if (dist > 26) continue;
    // In view = within the ~78° cone the vision camera actually renders.
    if ((dx * fwdX + dz * fwdZ) / dist > 0.62) { fruit = 1; break; }
  }
  let water = 0;
  for (const pl of pools) if (pl.position.distanceTo(g) < 9) { water = 1; break; }
  return {
    fruit,
    water,
    tree: TREE.position.distanceTo(g) < 10 ? 1 : 0,
    hungry: c.hunger > 0.6 ? 1 : 0,
    thirsty: c.thirst > 0.6 ? 1 : 0,
    heard: ears.heard.some((v) => v > 0.2) ? 1 : 0,
  };
}

// ── conversation ─────────────────────────────────────────────────────────
// Everything you say does TWO things, and separating them is what keeps this
// honest:
//
//   1. It is interpreted into one of seven signals and reaches the network as
//      input neurons. That may change behaviour. No language involved.
//   2. Gemini voices a reply, grounded strictly in the creature's real state.
//      That changes nothing — it is a translation layer, labelled as one.
//
// Previously an unrecognised phrase produced "not a signal it knows", which is
// technically true and useless. Now the creature answers, confused, because a
// creature that hears a sound it does not understand HAS an experience and the
// point is to show it.
// Declared here, above their first use in converse(). Putting them down beside
// speakThought() left `muted` read ~85 lines before its `let` — safe only
// because converse() runs later, and this file has already shipped a blank page
// once from a value read before its declaration.
let speaking = false;          // V — narrate idle thoughts continuously
let muted = false;             // B — silence everything, replies included

let reply = "", replyBusy = false, replyAt = 0;

// ── it remembers what you said ────────────────────────────────────────────
//
// Every exchange used to start from nothing. The creature was handed the phrase
// and its current state, answered, and forgot — so "why did you do that?" had
// no referent, "no, the other way" corrected nothing, and you could not hold it
// to something it had said ten seconds earlier. That is a query interface, not a
// conversation, and it was the main reason talking to them felt like operating a
// vending machine.
//
// The transcript lives on the CREATURE rather than in a module global, for two
// reasons. Each one is a separate correspondent — what you told Adam is not
// something Eve heard — and it has to survive the planner being switched off,
// which a planner-owned transcript would not.
//
// Six turns, bounded. Long enough for a follow-up and a correction, short enough
// that it costs nothing and cannot slowly become the whole prompt.
const CHAT_KEEP = 6;
function remember(c, who, text) {
  if (!text) return;
  (c.chat ||= []).push({ who, text });
  while (c.chat.length > CHAT_KEEP * 2) c.chat.shift();
}

let replySeq = 0;
async function converse(said, c, signal) {
  // Used to drop anything said while a reply was in flight, so talking twice in
  // quick succession silently lost the second thing — which looks exactly like
  // not being heard. Now the newest wins: older replies still complete but are
  // discarded when they land out of order.
  const seq = ++replySeq;
  replyBusy = true;
  reply = "…";
  const g = c.group.position;
  const foodNear = fruits.some((f) => f.visible && f.position.distanceTo(g) < 6);
  const waterNear = pools.some((p) => p.position.distanceTo(g) < 8);
  // Give it what it is actually trying to do. Without this the reply could only
  // ever be about the scenery, because the scenery was all it was told.
  const mine = isPlanned(c) ? plannerFor(c)?.plan : null;
  // The transcript is read BEFORE this turn is added to it, so the creature
  // sees what was said up to now rather than the question it is answering
  // appearing twice.
  const before = (c.chat || []).slice(-6).map((t) => `${t.who}: ${t.text}`);
  remember(c, "you", said);
  const d = await ask("converse", {
    said, signal,
    hunger: c.hunger, thirst: c.thirst, view: viewSummary(),
    foodNear, waterNear, moving: c.speed > 1.2,
    lit: litCount(c),
    goal: mine?.goal || "", why: mine?.why || "",
    recent: isPlanned(c)
      ? (plannerFor(c)?.history ?? []).slice(-3).map((h) => h.goal).join(" → ") : "",
    chat: before,
  });
  if (seq !== replySeq) return;            // superseded by something newer
  reply = !d ? (mindStatusLine() || "…")
        : d.text || mindStatusLine() || "…";
  if (d?.text) remember(c, c.name, d.text);
  replyAt = performance.now();
  if (!muted && d?.text) sayOutLoud(d.text, c);
  replyBusy = false;
}

// Counting lit neurons, in one place. Three call sites had their own copy of
// this filter and one of them counted a different threshold.
function litCount(c) {
  let n = 0;
  for (let i = 0; i < c.brain.aHid.length; i++) if (Math.abs(c.brain.aHid[i]) > 0.5) n++;
  return n;
}

// ── one mouth at a time ───────────────────────────────────────────────────
//
// sayOutLoud used to open with speechSynthesis.cancel(), which does not mean
// "clear the queue" — it stops whatever is being spoken THIS INSTANT. So when
// Eve's line arrived while Adam was still mid-sentence, Adam was cut off. Two
// creatures having a conversation, each truncating the other, and the faster the
// exchange the less of it was ever audible. speakInTurn already knew about this
// and worked around it for the dialogue panel; the talk loop did not.
//
// A queue instead. Lines are spoken in the order they were said, with a beat
// between speakers, and nothing is ever cut off. An interruption is now only
// possible deliberately — muting, or pressing B.
const speechQ = [];
let speaking_ = false;

function sayOutLoud(text, c) {
  if (!window.speechSynthesis || !text) return;
  // Bounded. If speech falls behind a fast exchange, the RECENT lines are the
  // ones worth hearing — a backlog read out three turns late is worse than
  // silence, because it describes a situation that has already changed.
  speechQ.push({ text, name: c?.name });
  while (speechQ.length > 3) speechQ.shift();
  drainSpeech();
}

function drainSpeech() {
  if (speaking_ || muted || !speechQ.length || !window.speechSynthesis) return;
  // The API's own flag matters too: something outside this queue may be talking,
  // and speaking over it would reintroduce exactly the bug being fixed.
  if (window.speechSynthesis.speaking) { setTimeout(drainSpeech, 220); return; }
  const { text, name } = speechQ.shift();
  speaking_ = true;
  const u = new SpeechSynthesisUtterance(text);
  u.pitch = name === "Eve" ? 1.3 : 0.85;
  u.rate = 0.98;
  const done = () => {
    speaking_ = false;
    // A real pause between speakers. Back-to-back lines with no gap read as one
    // voice arguing with itself rather than as two creatures talking.
    setTimeout(drainSpeech, 650);
  };
  u.onend = done;
  // onerror too, or one failed utterance wedges the queue shut forever.
  u.onerror = done;
  window.speechSynthesis.speak(u);
}

/** Is a line still being spoken, or waiting to be? Used to pace the exchange. */
function speechBusy() {
  return speaking_ || speechQ.length > 0
      || !!window.speechSynthesis?.speaking;
}

// ── the translator ───────────────────────────────────────────────────────
// An LLM writing first-person narration FROM the network's real readout.
//
// SPEC_SHEET_MIND section 0 draws the line this respects: the model is a
// translator, never the creature. It is shown in its own panel, labelled, with
// the numbers that produced it visible underneath — so nobody can mistake
// fluent prose for a 20,000-parameter network having an inner life.
//
// The key lives in server/mind.py, not here. A key in browser JavaScript is
// readable by anyone with devtools open.
let narrating = false;
let narration = "", narrationFrom = "", narrateAt = 0, narrateBusy = false;

// What the eye is mostly seeing, in words the model can ground a sentence in.
// Derived from the actual vision buffer, not from world state — if the creature
// cannot see it, it cannot be narrated.
// What the eyes actually resolve.
//
// The old version read brainInput[y*BW+x] — plane 0, the RED-GREEN opponency
// channel — added 0.5 and treated the result as brightness. Grass is
// (92,138,72), so r-g = -0.18, which became 0.32 and fell under the "dark"
// threshold. With grass in view it ALWAYS reported "mostly dark, nothing
// clear", so the creature sounded like it was standing in a lightless room in
// the middle of a sunlit garden, and the translator had nothing to name. That
// is why it could never say it saw fruit it was standing next to.
//
// This classifies each pixel by its position in opponent space instead, using
// the scene's real material colours. Nothing here consults the world model —
// it reads the same buffer the network reads, so what it reports is genuinely
// what the creature can see.
// Classification is RELATIVE to the frame, not against fixed thresholds.
//
// First attempt used absolute cutoffs derived from the material colours, and it
// was wrong for the same reason a camera needs white balance: the buffer holds
// LIT and FOGGED pixels, not swatches. The sun is warm (255,220,168) and fog
// blends everything toward (216,205,180) with distance, which pushes red up —
// grass at r-g = -0.18 in the palette arrives around -0.11 up close and +0.04
// far away. Fixed ranges dropped the far half of every frame into "nothing I
// can make out", which is how "it's dark" survived a fix that tested clean
// against raw colours. The test was checking the palette; the creature sees the
// render.
//
// Ranking each pixel against the frame's own median removes the illuminant.
// Whatever the light is doing, fruit is still the reddest thing in view and
// water still the bluest.

function median(arr) {
  if (!arr.length) return 0;
  const a = Float64Array.from(arr).sort();
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) * 0.5;
}

function classifyView() {
  const plane = BW * BH;
  const rgs = [], bys = [], px = [];
  for (let y = 0; y < BH; y++) {
    for (let x = 0; x < BW; x++) {
      const i = y * BW + x;
      const rg = brainInput[i], by = brainInput[plane + i];
      if (rg === 0 && by === 0) continue;          // nothing rendered here
      rgs.push(rg); bys.push(by); px.push({ x, y, rg, by });
    }
  }
  const counts = { fruit: 0, gold: 0, water: 0, foliage: 0, earth: 0, sky: 0 };
  const xsum = { fruit: 0, gold: 0, water: 0 };
  if (!px.length) return { counts, xsum, seen: 0 };

  const mRG = median(rgs), mBY = median(bys);
  // Spread of the frame, floored so a flat view does not make noise look like
  // signal. Most of any frame is ground and foliage, so the median IS "ordinary
  // green" and these offsets are departures from it.
  const sRG = Math.max(0.07, median(rgs.map((v) => Math.abs(v - mRG))) * 2.2);
  const sBY = Math.max(0.07, median(bys.map((v) => Math.abs(v - mBY))) * 2.2);

  for (const p of px) {
    const dR = (p.rg - mRG) / sRG;                 // + = redder than typical
    const dB = (p.by - mBY) / sBY;                 // + = bluer than typical
    let hit;
    // Gold is tested BEFORE red, and by RATIO rather than by threshold.
    // Both the red fruit and the Tree's golden fruit sit on the yellow side, so
    // "is it yellow" cannot separate them. What differs is the balance: the
    // golden fruit (240,192,64) is far more yellow than it is red, while the red
    // fruit (214,72,60) is overwhelmingly red and only mildly yellow.
    if (dB > 1.0 && p.y < BH * 0.36) hit = "sky";      // blue AND high in frame
    else if (dB > 1.0) hit = "water";                  // blue lower down
    else if (dB < -1.0 && -dB > dR * 0.8) hit = "gold"; // yellow outweighs red
    else if (dR > 1.6) hit = "fruit";                  // the reddest thing there is
    else if (dR > 0.7) hit = "earth";                  // trunks, rock, banks
    else hit = "foliage";                              // everything ordinary
    counts[hit]++;
    if (hit in xsum) xsum[hit] += p.x;
  }
  return { counts, xsum, seen: px.length };
}

function bearingOf(n, sumX) {
  const cx = sumX / n / (BW - 1);                  // 0 = far left, 1 = far right
  return cx < 0.36 ? "to the left" : cx > 0.64 ? "to the right" : "straight ahead";
}

// Pixel area is the only depth cue a flat buffer carries, and it is a real one:
// the same fruit covers more of the frame the closer it gets.
function nearnessOf(n) {
  return n > 26 ? "close" : n > 9 ? "nearby" : "far off";
}

// Is the frame itself stormy?
//
// Deliberately read from the buffer rather than from `wet`. Consulting the
// weather variable would prove nothing — the question is whether the change is
// actually present in the pixels the network eats. A storm pulls the whole
// frame toward the cool grey fog, so the mean blue-yellow rises and the mean
// red-green flattens. Both are properties of the image, not of the simulation.
function frameIsWet() {
  const plane = BW * BH;
  let by = 0, absRG = 0, n = 0;
  for (let i = 0; i < plane; i++) {
    const r = brainInput[i], b = brainInput[plane + i];
    if (r === 0 && b === 0) continue;
    by += b; absRG += Math.abs(r); n++;
  }
  if (!n) return false;
  // Sunlit grass sits well below these; the storm lifts blue and washes out the
  // red-green contrast as fog takes over the distance.
  return (by / n) > -0.02 && (absRG / n) < 0.16;
}

function viewSummary() {
  const { counts, xsum, seen } = classifyView();
  if (!seen) return "eyes closed";
  const wetFrame = frameIsWet();

  const parts = [];
  if (counts.fruit >= 3)
    parts.push(`red fruit ${nearnessOf(counts.fruit)} ${bearingOf(counts.fruit, xsum.fruit)}`);
  if (counts.gold >= 3)
    parts.push(`the golden fruit of the Tree ${nearnessOf(counts.gold)} ${bearingOf(counts.gold, xsum.gold)}`);
  if (counts.water >= 5)
    parts.push(`water ${nearnessOf(counts.water)} ${bearingOf(counts.water, xsum.water)}`);
  if (counts.foliage > seen * 0.25) parts.push("grass and leaves all around");
  else if (counts.foliage > seen * 0.08) parts.push("some grass");
  if (counts.earth > seen * 0.12) parts.push("bare earth and trunks");
  if (counts.sky > seen * 0.18) parts.push("open sky above");

  // Only claim darkness when the frame really is empty of everything.
  if (!parts.length && !wetFrame) return "dim shapes, nothing it can make out";
  if (wetFrame) parts.push("everything grey and wet, rain falling");
  return parts.join(", ");
}

async function narrate(c, heardWord) {
  if (!narrating) return;
  const lit = litCount(c);
  const body = {
    name: c.name, fwd: c.brain.aOut[0], turn: c.brain.aOut[1], eat: c.brain.aOut[2],
    hunger: c.hunger, thirst: c.thirst, lit, heard: heardWord, view: viewSummary(),
  };
  // Throttling lives in the client now (one timestamp per kind), so this
  // returns null when it is too soon rather than each caller keeping its own
  // clock and getting the interval subtly different.
  const d = await ask("narrate", body);
  if (!d) return;
  if (d.text) {
    narration = d.text;
    narrationFrom = `fwd ${body.fwd.toFixed(2)} · hunger ${body.hunger.toFixed(2)}`
      + ` · thirst ${body.thirst.toFixed(2)} · ${lit}/32 lit`
      + (heardWord ? ` · heard "${heardWord}"` : "") + ` · ${body.view}`;
  } else {
    narration = mindStatusLine() || narration;
  }
}

// Speaking thoughts aloud.
//
// Throttled hard and only on CHANGE. A creature narrating every frame is
// unlistenable, and speaking an unchanged thought makes it sound like a stuck
// recording rather than a mind.
let lastSpoken = "", lastSpokeAt = 0;

function speakThought(c) {
  if (!speaking || muted || !window.speechSynthesis) return;
  const now = performance.now();
  if (c.thought === lastSpoken || now - lastSpokeAt < 4500) return;
  if (window.speechSynthesis.speaking) return;    // never queue up a backlog
  lastSpoken = c.thought; lastSpokeAt = now;
  const u = new SpeechSynthesisUtterance(c.thought.replace(/ · /g, ", "));
  // Different pitch per creature so you can tell who is talking without looking.
  u.pitch = c.name === "Eve" ? 1.35 : 0.8;
  u.rate = 1.05;
  u.volume = 0.85;
  window.speechSynthesis.speak(u);
}

// ── the exchange between them ────────────────────────────────────────────
// They already talk. Each creature emits 8 concept units from its output layer
// and those arrive in the other's senses, attenuated by distance — real
// net-to-net signalling with no language anywhere in it. Nothing surfaced it,
// so it was invisible.
//
// This watches for a moment worth translating and asks for both sides in ONE
// request. Two separate calls would cost twice as much and, worse, would
// produce two monologues instead of an exchange.
//
// The honesty rule holds: the firing is theirs, the word for each unit was
// MEASURED by the lexicon rather than assigned, and the correlation strength
// travels with it so a unit that means nothing is voiced as meaning nothing.
let dialogue = [], dialogueAt = 0, dialogueFrom = "", lastExchangeSig = "";
const SPEAK_THRESHOLD = 0.35;      // below this a unit is not really firing
const HEAR_THRESHOLD  = 0.10;      // below this nothing arrived

function loudestUnit(c) {
  let best = 0;
  for (let i = 1; i < c.saying.length; i++) if (c.saying[i] > c.saying[best]) best = i;
  return { unit: best, strength: c.saying[best] };
}

async function exchange() {
  if (crew.length < 2) return;
  const [a, b] = crew;
  const A = loudestUnit(a), B = loudestUnit(b);
  // Somebody has to actually be saying something.
  if (A.strength < SPEAK_THRESHOLD && B.strength < SPEAK_THRESHOLD) return;

  // What each one can actually see right now, which is what separates a message
  // from noise. Cheap: a bounded scan of fruit and pools, O(fruits + pools).
  const sees = (c) => ({
    food: fruits.some((f) => f.visible && f.position.distanceTo(c.group.position) < 14),
    water: pools.some((p) => p.position.distanceTo(c.group.position) < 16),
  });
  const aSees = sees(a), bSees = sees(b);

  const dist = a.group.position.distanceTo(b.group.position);
  const gain = Math.max(0, 1 - dist / 30);        // same falloff the senses use
  const heardByB = A.strength * gain, heardByA = B.strength * gain;
  if (heardByA < HEAR_THRESHOLD && heardByB < HEAR_THRESHOLD) return;

  // Record each side's signal for fitness credit. This runs whether or not the
  // exchange is translated — the economics must not depend on an API call.
  noteSignal(a, A.strength, aSees.food, aSees.water, heardByB);
  noteSignal(b, B.strength, bSees.food, bSees.water, heardByA);

  const mA = a.lexicon.meaning(A.unit), mB = b.lexicon.meaning(B.unit);

  // Nothing new to say? Then say nothing.
  //
  // Asking on a timer alone meant re-describing an unchanged scene every few
  // seconds — "the tree is green, the tree is brown" — which reads as two
  // creatures stuck in a loop rather than two creatures talking. A signature of
  // the exchange gates it: who is saying which unit, roughly how loud, and
  // whether they are near or far. Same signature, same conversation, no call.
  const sig = [A.unit, B.unit,
               Math.round(A.strength * 3), Math.round(B.strength * 3),
               dist < 12 ? "near" : "far"].join("/");
  if (sig === lastExchangeSig) return;
  lastExchangeSig = sig;
  const d = await ask("dialogue", {
    a: { name: a.name, hunger: a.hunger, thirst: a.thirst, view: viewSummary(),
         unit: A.unit, strength: A.strength, word: mA.word, r: mA.r, lit: litCount(a),
         goal: isPlanned(a) ? plannerFor(a)?.plan?.goal || "" : "",
         why: isPlanned(a) ? plannerFor(a)?.plan?.why || "" : "" },
    b: { name: b.name, hunger: b.hunger, thirst: b.thirst, view: viewSummary(),
         unit: B.unit, strength: B.strength, word: mB.word, r: mB.r, lit: litCount(b),
         goal: isPlanned(b) ? plannerFor(b)?.plan?.goal || "" : "",
         why: isPlanned(b) ? plannerFor(b)?.plan?.why || "" : "" },
    heardByA, heardByB,
  });
  if (!d?.text) return;

  dialogue = d.text.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 2);
  dialogueAt = performance.now();
  // The measurement, shown next to the translation. Without this the panel is
  // just two invented sentences.
  dialogueFrom =
    `${a.name} unit ${A.unit} @${A.strength.toFixed(2)} → "${mA.word}" r=${mA.r.toFixed(2)}`
    + ` · ${b.name} unit ${B.unit} @${B.strength.toFixed(2)} → "${mB.word}" r=${mB.r.toFixed(2)}`
    + ` · ${dist.toFixed(0)}m apart, heard ${heardByB.toFixed(2)}/${heardByA.toFixed(2)}`;

  // Turn-taking. sayOutLoud cancels whatever is speaking, so firing both lines
  // at once meant the second one talked over the first and only Eve was ever
  // heard. The reply waits for the question to finish, with a beat between.
  if (!muted) speakInTurn(dialogue, a, b);
}

// Speak a two-line exchange as an exchange: one voice, a pause, then the other.
function speakInTurn(lines, a, b) {
  if (!window.speechSynthesis || !lines.length) return;
  window.speechSynthesis.cancel();
  let i = 0;
  const next = () => {
    if (i >= lines.length || muted) return;
    const line = lines[i++];
    const who = line.startsWith(b.name) ? b : a;
    const u = new SpeechSynthesisUtterance(line.replace(/^\w+:\s*/, ""));
    u.pitch = who.name === "Eve" ? 1.35 : 0.8;
    u.rate = 0.95;                      // unhurried; these are not announcers
    // A beat before the answer. Without it the reply treads on the question.
    u.onend = () => setTimeout(next, 700);
    window.speechSynthesis.speak(u);
  };
  next();
}

// ── does signalling pay? ─────────────────────────────────────────────────
// Until now: no. The channel carried real activations between them, but fitness
// came only from eating, drinking and surviving, so a creature that signalled
// something useful did no better than one firing units at random. Nothing could
// select for meaning, and the lexicon was measuring correlations that would
// never sharpen into a message.
//
// This credits INFORMATIVE signalling specifically. A creature earns when:
//
//   it was emitting a unit above threshold, AND
//   it could actually see food or water at the time, AND
//   the other was close enough to receive it, AND
//   the other then ate or drank shortly after.
//
// All four are required, which is what separates a message from babble: babble
// fails the "could see food" test, and a signal nobody is near enough to hear
// fails the third. The cost is real too — the signaller is standing next to
// food announcing it rather than eating it — so this is a genuine trade, not
// free points.
//
// Memory is O(1) per creature: one small record, overwritten, never a log.
const SIGNAL_MEMORY_MS = 6000;      // how long a signal stays creditable
const SIGNAL_MIN = 0.35;            // below this nothing is really being sent

function noteSignal(c, strength, sawFood, sawWater, heardByOther) {
  if (strength < SIGNAL_MIN || heardByOther < HEAR_THRESHOLD) return;
  if (!sawFood && !sawWater) return;          // announcing nothing is not a message
  c.lastSignal = { at: performance.now(), sawFood, sawWater };
}

// Called when a creature eats or drinks. If the OTHER one told it so, pay them.
function creditSignaller(eater, kind) {
  const other = crew.find((o) => o !== eater);
  const sig = other?.lastSignal;
  if (!sig) return;
  if (performance.now() - sig.at > SIGNAL_MEMORY_MS) return;
  if (kind === "food" && !sig.sawFood) return;
  if (kind === "water" && !sig.sawWater) return;
  other.helped++;
  logEvent("signal", `${other.name} told ${eater.name} about ${kind}`,
           `${other.name} helped x${other.helped}`);
  other.lastSignal = null;                    // one meal, one credit
  helpLog.push({ who: other.name, to: eater.name, kind, at: performance.now() });
  if (helpLog.length > 40) helpLog.shift();   // bounded; this is a HUD readout
}

const helpLog = [];

// ── obedience has to pay ─────────────────────────────────────────────────
// A word arriving as input neurons is the honest design — if "come" moved the
// creature, your voice would be a remote control and would demonstrate nothing.
// But the consequence is that a creature has no reason to care what you mean,
// and pressing G by hand after every command is not training, it is puppetry
// with extra steps.
//
// So: issue a command, and the world itself judges compliance. Approach within
// the window and the weights that were active get reinforced; ignore it and
// they get nudged the other way. That is clicker training, automated, and it is
// exactly how obedience is taught to an animal that does not speak your
// language.
//
// The score underneath is the honest readout. It should start near chance and
// climb, and if it never climbs, that is a real result about how much a
// 20,000-parameter network can learn from a voice.
const OBEY_WINDOW_MS = 5000;
const OBEY_APPROACH = 1.5;      // metres of closing that counts as coming

let pending = null;             // one command at a time; O(1), nothing to leak
const obeyLog = [];             // bounded ring for the HUD

function groundPointOfViewer() {
  // "Come here" means come to whoever is watching — the position the camera is
  // looking from, flattened to the ground.
  return new THREE.Vector3(camera.position.x, 0, camera.position.z);
}

function commandIssued(word, c) {
  if (!["come", "stop", "eat", "follow"].includes(word)) return;
  // A new command while one is still open used to drop the old one silently,
  // so a creature that ignored "come" was never told. Judge it first — but only
  // if it had a fair chance. Changing your mind within a second or so is you
  // correcting yourself, not the creature disobeying.
  if (pending && performance.now() - pending.at > OBEY_WINDOW_MS * 0.5) {
    judgeObedience(true);
  }
  pending = null;
  const here = groundPointOfViewer();
  const g = c.group.position;
  pending = {
    word, who: c, at: performance.now(),
    startDist: Math.hypot(g.x - here.x, g.z - here.z),
    lastDist: Math.hypot(g.x - here.x, g.z - here.z),
    startEaten: c.eaten,
  };
  // The trace starts here. Whatever the creature was doing before you spoke
  // had nothing to do with your command and must not be paid for it.
  c.brain.clearTrace();
  c.commands++;
}

function judgeObedience(force = false) {
  if (!pending) return;
  const { word, who: c, at, startDist, startEaten } = pending;
  const elapsed = performance.now() - at;
  const here = groundPointOfViewer();
  const g = c.group.position;
  const dist = Math.hypot(g.x - here.x, g.z - here.z);

  // Shaped reward, applied WHILE it decides.
  //
  // A single verdict five seconds late is a very thin teaching signal: it says
  // "that was wrong" without saying which part. Nudging continuously on
  // progress turns one bit into a gradient — moving closer is rewarded the
  // moment it happens, drifting away is discouraged the moment it happens.
  // This is why "stop moving left" half-worked: the creature got one late
  // verdict on several seconds of mixed behaviour.
  //
  // Much smaller than the final verdict, because these fire many times.
  const SHAPE_LR = 0.0006;
  if (word === "come" || word === "follow") {
    const closed = pending.lastDist - dist;
    if (Math.abs(closed) > 0.05) {
      c.brain.reinforce(closed > 0 ? +1 : -1, SHAPE_LR);
    }
    pending.lastDist = dist;
  } else if (word === "stop") {
    // Reward stillness continuously; punish speed continuously.
    c.brain.reinforce(c.speed < 0.5 ? +1 : -1, SHAPE_LR);
  }

  let complied = null;                         // null = still deciding
  if (word === "come") {
    if (startDist - dist > OBEY_APPROACH) complied = true;
  } else if (word === "follow") {
    if (elapsed > OBEY_WINDOW_MS * 0.6 && dist <= startDist + 0.5) complied = true;
  } else if (word === "stop") {
    if (elapsed > 1200 && c.speed < 0.5) complied = true;
  } else if (word === "eat") {
    if (c.eaten > startEaten) complied = true;
  }

  if (complied === null && elapsed < OBEY_WINDOW_MS && !force) return;
  if (complied === null) complied = false;     // the window closed unheeded

  // Reinforce the weights that were active — but only if the NETWORK was the
  // one obeying. Under a planner the compliance is GPT's, and crediting the
  // reflex net for it is the same mistake evolution was making: praising a
  // system for a decision it did not take. The planner learns from obedience
  // through distillation instead, which credits the right thing.
  if (!isPlanned(c)) c.brain.reinforce(complied ? +1 : -1);
  if (complied) c.obeyed++;
  logEvent("obey", `${c.name} ${complied ? "OBEYED" : "ignored"} "${word}"`,
           `${elapsed > 1000 ? (elapsed / 1000).toFixed(1) + "s" : ""}`);
  obeyLog.push({ word, ok: complied, at: performance.now() });
  if (obeyLog.length > 30) obeyLog.shift();
  flash(complied ? `obeyed "${word}"` : `ignored "${word}"`);
  pending = null;
}

/** Rolling compliance, or null before there is anything to report. */
function obedienceRate() {
  if (obeyLog.length < 3) return null;
  return obeyLog.filter((o) => o.ok).length / obeyLog.length;
}

// ── shelter: the first problem that needs two ────────────────────────────
// SPEC_SHEET_TOGETHER T2.
//
// Everything in this garden up to now was solitary. Find fruit, find water, do
// not starve — a creature that ignored the other one did exactly as well as one
// that cooperated, so nothing selected for coordination and a signal had
// nothing to be about.
//
// A stone moves ONLY while both creatures push it in the same tick. That single
// rule is the feature: it cannot be brute-forced by a solitary optimiser, it has
// a visible intermediate state, and there is no partial credit for almost
// coordinating. Either they act together or the stone does not move.
const SHELTER = new THREE.Vector3(-14, 0, 12);
const STONE_COUNT = 3;
const PUSH_RANGE = 4.5;          // how close you must be to have a hand on it
const PUSH_SPEED = 1.9;          // metres per second, with both pushing
const STONE_DONE = 1.4;          // close enough to count as placed
const SHELTER_RADIUS = 5.0;      // inside this, the rain does not reach you

const stones = [];
{
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6f6a60, roughness: 0.95 });
  for (let i = 0; i < STONE_COUNT; i++) {
    const a = (i / STONE_COUNT) * Math.PI * 2;
    const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(0.85, 0), stoneMat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    // Close, and all on the same side.
    //
    // They started 17m out in three directions, which made the task
    // undiscoverable rather than hard: the pair spawned randomly, ended up ~20m
    // apart, and could not even hear each other (heard 0.04, under the 0.10
    // threshold). Two creatures that never meet cannot learn to cooperate, and
    // no amount of fitness pressure fixes a problem they never encounter.
    //
    // The materials now sit together, a short walk from the site. The challenge
    // is meant to be the COORDINATION, not the search.
    const spread = (i - (STONE_COUNT - 1) / 2) * 3.0;
    const start = new THREE.Vector3(
      SHELTER.x + 7.5 + spread * 0.35, 0,
      SHELTER.z + 6.0 + spread);
    start.y = groundY(start.x, start.z) + 0.8;
    mesh.position.copy(start);
    scene.add(mesh);
    // Where this stone belongs once placed: a ring around the site.
    const slot = new THREE.Vector3(
      SHELTER.x + Math.cos(a) * 3.0, 0, SHELTER.z + Math.sin(a) * 3.0);
    slot.y = groundY(slot.x, slot.z) + 0.8;
    stones.push({ mesh, slot, placed: false, home: start.clone() });
  }
}

// A faint ring so the site is findable without anything explaining it. Nothing
// announces that stones move or that shelter helps — per the standing
// preference, they learn the environment rather than being told about it.
{
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(SHELTER_RADIUS - 0.15, SHELTER_RADIUS, 40),
    new THREE.MeshBasicMaterial({ color: 0x8a7f66, transparent: true,
                                  opacity: 0.35, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.set(SHELTER.x, groundY(SHELTER.x, SHELTER.z) + 0.05, SHELTER.z);
  scene.add(ring);
}

// The roof, revealed one third at a time as stones arrive.
const roofPanels = [];
{
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x7c6a4e, roughness: 0.9 });
  for (let i = 0; i < STONE_COUNT; i++) {
    const a = (i / STONE_COUNT) * Math.PI * 2;
    const panel = new THREE.Mesh(new THREE.ConeGeometry(4.4, 2.2, 3), roofMat);
    panel.position.set(SHELTER.x, groundY(SHELTER.x, SHELTER.z) + 3.0, SHELTER.z);
    panel.rotation.y = a;
    panel.castShadow = true;
    panel.visible = false;
    scene.add(panel);
    roofPanels.push(panel);
  }
}

// ── things they can pick up ──────────────────────────────────────────────
// A mind with nothing to manipulate can only narrate. Until now the entire
// action vocabulary touched the world in exactly one place — pushing a stone —
// so "form concepts and interface with the environment" had almost no surface
// to happen on.
//
// Two affordances, deliberately different, because that is what makes the
// choice interesting:
//
//   branches   light. One creature carries one, anywhere, alone.
//   stones     heavy. Immovable except by two pushing together.
//
// A planner that can weigh "I can do this alone" against "this needs Eve" is
// doing something a single-verb world never asked of it.
const BRANCH_COUNT = 8;
const CARRY_RANGE = 2.6;
const PILE_RANGE = 4.0;          // close enough to the site to add to the pile

const branches = [];
{
  const mat = new THREE.MeshStandardMaterial({ color: 0x6b5336, roughness: 0.95 });
  for (let i = 0; i < BRANCH_COUNT; i++) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(0.075, 0.055, 1.7, 5), mat);
    m.castShadow = true;
    const a = (i / BRANCH_COUNT) * Math.PI * 2 + 0.4;
    const r = 11 + (i % 3) * 4;
    const x = SHELTER.x + Math.cos(a) * r, z = SHELTER.z + Math.sin(a) * r;
    m.position.set(x, groundY(x, z) + 0.1, z);
    m.rotation.z = Math.PI / 2;
    m.rotation.y = Math.random() * 3;
    scene.add(m);
    branches.push({ mesh: m, carriedBy: null, inPile: false });
  }
}

// The pile. Grows visibly as branches arrive, which is what makes building
// legible without anything on screen explaining it.
const pile = { count: 0 };

function branchesInPile() { return pile.count; }

function nearestFreeBranch(c) {
  let best = null, bd = Infinity;
  for (const b of branches) {
    if (b.carriedBy || b.inPile) continue;
    const d = c.group.position.distanceTo(b.mesh.position);
    if (d < bd) { bd = d; best = b; }
  }
  return best ? { branch: best, dist: bd } : null;
}

/** Pick up the nearest loose branch, if one is in reach and hands are empty. */
function tryPickUp(c) {
  if (c.carrying) return false;
  const near = nearestFreeBranch(c);
  if (!near || near.dist > CARRY_RANGE) return false;
  near.branch.carriedBy = c;
  c.carrying = near.branch;
  logEvent("world", `${c.name} picked up a branch`,
           `${branches.filter((b) => !b.inPile && !b.carriedBy).length} still loose`);
  return true;
}

/** Put it down. At the shelter site it joins the pile; elsewhere it just drops. */
function tryDrop(c) {
  const b = c.carrying;
  if (!b) return false;
  b.carriedBy = null;
  c.carrying = null;
  const atSite = c.group.position.distanceTo(SHELTER) < PILE_RANGE;
  if (atSite) {
    b.inPile = true;
    pile.count++;
    // Stack them: each one sits a little higher than the last, so the pile is
    // a thing you can see growing rather than a counter.
    const ring = pile.count % 4, layer = Math.floor((pile.count - 1) / 4);
    const a = (ring / 4) * Math.PI * 2 + layer * 0.5;
    b.mesh.position.set(SHELTER.x + Math.cos(a) * 1.1,
                        groundY(SHELTER.x, SHELTER.z) + 0.12 + layer * 0.22,
                        SHELTER.z + Math.sin(a) * 1.1);
    b.mesh.rotation.set(Math.PI / 2, a, 0);
    c.stacked++;
    updateTent();
    logEvent("world", `${c.name} added a branch to the roof`,
             `roof ${pile.count}/${BRANCHES_NEEDED}`);
  {
    const ctx = { gen: generation, agreement: agreementOf(crew[0]) };
    rec.milestone("first branch on the roof", "", ctx);
    if (shelterDone()) rec.milestone("SHELTER COMPLETE",
      `${stonesPlaced()} stones + ${pile.count} branches`, ctx);
  }
    flash(`roof ${pile.count}/${BRANCHES_NEEDED}`);
  } else {
    b.mesh.position.copy(c.group.position);
    b.mesh.position.y = groundY(b.mesh.position.x, b.mesh.position.z) + 0.1;
    logEvent("world", `${c.name} dropped a branch`);
  }
  return true;
}

/** A carried branch rides along, so carrying is visible from across the garden. */
function updateCarried() {
  for (const b of branches) {
    if (!b.carriedBy) continue;
    const g = b.carriedBy.group.position;
    b.mesh.position.set(g.x, g.y + 1.15, g.z);
    b.mesh.rotation.set(Math.PI / 2, b.carriedBy.heading, 0.25);
  }
}

// The tent, assembling as materials arrive. Anchors rise with the stones, the
// canopy closes as branches are stacked — so progress is visible from across
// the garden without anything on screen explaining it.
function updateTent() {
  const stoneFrac = stonesPlaced() / STONE_COUNT;
  const branchFrac = Math.min(1, pile.count / BRANCHES_NEEDED);
  roofPanels.forEach((p, i) => {
    // A panel appears once its stone is down, then lowers and widens into a
    // roof as branches accumulate.
    p.visible = i < stonesPlaced();
    const g = groundY(SHELTER.x, SHELTER.z);
    p.position.y = g + 3.4 - branchFrac * 1.1;
    const spread = 0.55 + branchFrac * 0.65;
    p.scale.set(spread, 0.6 + branchFrac * 0.7, spread);
  });
  if (shelterDone()) {
    logEvent("world", "SHELTER COMPLETE",
             `${stonesPlaced()} stones + ${pile.count} branches — it keeps the rain off`);
    flash("shelter complete");
  }
  return stoneFrac * 0.5 + branchFrac * 0.5;
}

function stonesPlaced() {
  let n = 0;
  for (const st of stones) if (st.placed) n++;
  return n;
}

// A shelter needs BOTH materials.
//
// This checked only stones, so the branches — a whole material, a whole set of
// verbs, a visible pile — contributed nothing to the thing they were supposedly
// for. "I don't see a tent being formed" was exactly right: carrying branches
// built a decorative heap and nothing else.
//
// Stones are the anchors, branches are the roof. Neither alone keeps the rain
// off, which is also what makes the two kinds of work matter: the heavy half
// needs a partner, the light half does not, and you need both.
const BRANCHES_NEEDED = 6;

function shelterDone() {
  return stonesPlaced() >= STONE_COUNT && pile.count >= BRANCHES_NEEDED;
}

function isSheltered(pos) {
  if (!shelterDone()) return false;
  const dx = pos.x - SHELTER.x, dz = pos.z - SHELTER.z;
  return dx * dx + dz * dz < SHELTER_RADIUS * SHELTER_RADIUS;
}

const pushLog = [];              // bounded; HUD only

// Which unplaced stone is this creature actually working on?
//
// Once the stones were clustered so the task could be found, a creature standing
// at one was in range of its neighbours too — so a single push crept all three
// along at once and the whole thing could be finished without ever moving to a
// second stone. You push the one you are nearest to, which is both what a body
// would do and what keeps the task honest.
function stoneUnderHands(c) {
  let best = null, bestD = PUSH_RANGE;
  for (const st of stones) {
    if (st.placed) continue;
    const d = c.group.position.distanceTo(st.mesh.position);
    if (d <= bestD) { bestD = d; best = st; }
  }
  return best;
}

// A ladder, because a flat landscape cannot be climbed.
//
// "No partial credit for almost coordinating" is right for the PHYSICS — a stone
// that inches along for one pushing creature could be brute-forced by a solitary
// optimiser and the whole feature would mean nothing. But applying the same rule
// to FITNESS was a mistake I made and described as a virtue: it left the
// landscape perfectly flat until two creatures happened to be within reach of
// the same stone AND both happened to emit push in the same tick. Random
// networks output near zero, so that conjunction is a lottery, and evolution
// cannot climb toward a jackpot.
//
// So the stone still refuses to move for one creature — that never changes —
// but each step TOWARD cooperating now pays a little, and each step is reachable
// from the one below it by a small mutation:
//
//     stand near a stone            0.5/s
//     push at a stone, even alone   1.5/s
//     be there while the other is   4.0/s
//     both push together           30.0/s   (and the stone moves)
//
// Scaffolding, and labelled as such. If cooperation ever becomes reliable these
// lower rungs should be faded out, because by then they are paying for
// something the creature would do anyway.
const NEAR_STONE_PAY = 0.5;
const PUSH_ALONE_PAY = 1.5;
const TOGETHER_PAY   = 4.0;

function payTheLadder(dt) {
  for (const c of crew) {
    if (!c.alive) continue;
    const st = stoneUnderHands(c);
    c.touchingStone = !!st;
    if (!st) continue;

    c.approach += dt * NEAR_STONE_PAY;
    if (c.pushing > 0.25) c.approach += dt * PUSH_ALONE_PAY;

    // The other one is at the same stone — the rung right below cooperating.
    const other = crew.find((o) => o !== c && o.alive);
    if (other && stoneUnderHands(other) === st) {
      c.approach += dt * TOGETHER_PAY;
    }
  }
}

function updateStones(dt) {
  payTheLadder(dt);
  for (const st of stones) {
    if (st.placed) continue;
    // Who currently has a hand on THIS stone — their nearest — and is choosing
    // to push?
    let hands = 0;
    for (const c of crew) {
      if (!c.alive) continue;
      if (c.pushing <= 0.25) continue;
      if (stoneUnderHands(c) !== st) continue;
      // A child is not a second pair of hands. Without this a newborn standing
      // near a stone counts as cooperation, and the one genuinely cooperative act
      // in this world becomes something a family can fake by standing still.
      if (c.maturity < ADULT) continue;
      hands++; c.touchingStone = true;
    }
    if (hands < 2) continue;                    // one pair of hands is not enough

    const to = st.slot.clone().sub(st.mesh.position);
    to.y = 0;
    const d = to.length();
    if (d > STONE_DONE) {
      st.mesh.position.addScaledVector(to.normalize(), Math.min(d, PUSH_SPEED * dt));
      st.mesh.position.y = groundY(st.mesh.position.x, st.mesh.position.z) + 0.8;
      st.mesh.rotation.x += dt * 1.4;
      // Paid per tick of genuine cooperation, to BOTH, always. Splitting it or
      // paying only an initiator would select for freeloading, and the question
      // here is whether coordination appears at all — not whether it can be
      // gamed.
      for (const c of crew) {
        if (c.alive && c.pushing > 0.25 && stoneUnderHands(c) === st) c.pushed += dt;
      }
    } else {
      st.placed = true;
      st.mesh.position.copy(st.slot);
      const n = stonesPlaced();
      updateTent();
      for (const c of crew) if (c.alive) c.stonesHome++;
      logEvent("world", `stone ${n}/${STONE_COUNT} placed — together`,
               n === STONE_COUNT ? "shelter complete" : "");
      // The first time is the data point. "They cooperated" is an anecdote; "they
      // first cooperated at generation 13, with imitation at 39%" is a fact.
      const ctx = { gen: generation, agreement: agreementOf(crew[0]) };
      if (rec.milestone("first stone moved together", "", ctx)) {
        logEvent("world", "FIRST cooperative act of the run",
                 `generation ${generation}`);
      }
      if (n === STONE_COUNT) rec.milestone("all stones placed", "", ctx);
      pushLog.push({ n, at: performance.now() });
      if (pushLog.length > 12) pushLog.shift();
      flash(n === STONE_COUNT ? "shelter complete" : `stone ${n}/${STONE_COUNT} placed`);
    }
  }
}

// ── weather ──────────────────────────────────────────────────────────────
// Rain exists to answer a question: do they actually SEE what changes around
// them, or are they only ever reporting what we already told them?
//
// So it is built to be genuinely visible to the vision buffer, not just to us.
// Streaks alone would vanish in a 24x18 downsample — a hair-thin bright line
// covers a fraction of one pixel. What survives downsampling is the whole
// frame going darker and bluer, so the storm dims the sun, cools the ambient
// and pulls the fog in. That is a real change in the pixels the network eats,
// and the relative classifier picks it up without being told a storm exists.
const RAIN_COUNT = 1400;
const RAIN_AREA = 70, RAIN_TOP = 26;
const rainGeo = new THREE.BufferGeometry();
{
  const pos = new Float32Array(RAIN_COUNT * 3);
  for (let i = 0; i < RAIN_COUNT; i++) {
    pos[i * 3]     = (Math.random() - 0.5) * RAIN_AREA;
    pos[i * 3 + 1] = Math.random() * RAIN_TOP;
    pos[i * 3 + 2] = (Math.random() - 0.5) * RAIN_AREA;
  }
  rainGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
}
const rain = new THREE.Points(rainGeo, new THREE.PointsMaterial({
  color: 0xbcd4e4, size: 0.16, transparent: true, opacity: 0.0,
  depthWrite: false,
}));
rain.visible = false;
scene.add(rain);

// Clear -> storm -> clear, on a loop. 30s of sun first, as asked, so there is a
// before to compare against.
const WEATHER = { clearFor: 30, rainFor: 25, fadeFor: 4 };
let weatherT = 0, wet = 0;          // wet: 0 = dry, 1 = full storm

const SUN_CLEAR = 2.4, SUN_STORM = 0.75;
const FOG_NEAR_CLEAR = 55, FOG_NEAR_STORM = 22;
const FOG_FAR_CLEAR = 165, FOG_FAR_STORM = 90;
const FOG_CLEAR = new THREE.Color(0xd8cdb4);
const FOG_STORM = new THREE.Color(0x8e9aa4);

function updateWeather(dt) {
  weatherT += dt;
  const cycle = WEATHER.clearFor + WEATHER.rainFor + 2 * WEATHER.fadeFor;
  const t = weatherT % cycle;
  // Ramp in and out rather than snapping, so you can watch the readout change
  // as it arrives instead of it teleporting between two states.
  let target;
  if (t < WEATHER.clearFor) target = 0;
  else if (t < WEATHER.clearFor + WEATHER.fadeFor)
    target = (t - WEATHER.clearFor) / WEATHER.fadeFor;
  else if (t < WEATHER.clearFor + WEATHER.fadeFor + WEATHER.rainFor) target = 1;
  else target = 1 - (t - WEATHER.clearFor - WEATHER.fadeFor - WEATHER.rainFor) / WEATHER.fadeFor;
  wet += (target - wet) * Math.min(1, dt * 2.5);

  sun.intensity = SUN_CLEAR + (SUN_STORM - SUN_CLEAR) * wet;
  scene.fog.near = FOG_NEAR_CLEAR + (FOG_NEAR_STORM - FOG_NEAR_CLEAR) * wet;
  scene.fog.far = FOG_FAR_CLEAR + (FOG_FAR_STORM - FOG_FAR_CLEAR) * wet;
  scene.fog.color.copy(FOG_CLEAR).lerp(FOG_STORM, wet);
  scene.background = scene.fog.color;

  rain.visible = wet > 0.02;
  rain.material.opacity = wet * 0.55;
  if (!rain.visible) return;

  // Fall, and wrap round to the top. One pass over a typed array, O(RAIN_COUNT),
  // no allocation per frame.
  const pos = rainGeo.attributes.position.array;
  const fall = dt * 26;
  for (let i = 1; i < pos.length; i += 3) {
    pos[i] -= fall;
    if (pos[i] < 0) pos[i] += RAIN_TOP;
  }
  rainGeo.attributes.position.needsUpdate = true;
  // Follow the viewer so the storm is always overhead rather than a fixed box
  // you can walk out of.
  rain.position.set(Math.round(camera.position.x), 0, Math.round(camera.position.z));
}

// ── the two minds ────────────────────────────────────────────────────────
// Adam is driven by the planner (GPT decides the goal, the body executes).
// Eve stays pure reflex network. Same world, same senses, side by side — which
// makes the difference between deliberation and reflex something you can watch
// rather than something you have to be told.
//
// P swaps which one is planned for; O turns the planner off entirely and hands
// Adam back to his own network.
const world = {
  other: (c) => nearestOther(c),
  dist: (c, p) => c.group.position.distanceTo(p),
  otherDist: (c) => {
    const o = nearestOther(c);
    return o ? c.group.position.distanceTo(o.group.position) : 999;
  },
  otherDoing: (c) => {
    const o = nearestOther(c);
    if (!o) return "not here";
    if (!o.alive) return "dead";
    const bits = [];
    if (o.pushing > 0.25) bits.push("pushing a stone");
    else if (stoneUnderHands(o)) bits.push("standing at a stone");
    if (o.speed > 1.5) bits.push("moving");
    if (o.hunger > 0.7) bits.push("hungry");
    if (o.warmth < 0.5) bits.push("cold");
    return bits.length ? bits.join(", ") : "wandering";
  },
  view: () => viewSummary(),
  raining: () => wet > 0.4,
  stonesPlaced, stoneCount: () => STONE_COUNT,
  nearestStone: (c) => stoneUnderHands(c),
  anyUnplacedStone: () => stones.find((st) => !st.placed) || null,

  // The stone BOTH of them should be at.
  //
  // A stone only moves while two creatures push the same one in the same tick,
  // and drive() was choosing per creature: stoneUnderHands(c) first, which only
  // answers once you are already in reach. So a creature walking to stone 0 that
  // happened to pass within 4.5m of stone 1 would stop and push stone 1, alone,
  // indefinitely — while its partner stood at stone 0 doing exactly the same
  // thing. Two creatures both correctly choosing "cooperate" and never meeting.
  //
  // Array order is an arbitrary rule, and arbitrary is the point: both of them
  // resolve it the same way without needing to agree, which is what a convention
  // is for. It does not solve the task — they still both have to CHOOSE to push,
  // at the same time — it just stops the accident.
  sharedStone: () => stones.find((st) => !st.placed) || null,

  /** Is help actually here, at the stone that matters, right now? */
  coop: (c) => {
    const st = stones.find((x) => !x.placed);
    if (!st) return { done: true };
    // The nearest ADULT to the stone, not the nearest creature. A child cannot
    // move a stone, so reporting one as help would leave the planner waiting at a
    // stone for a push that can never come.
    let o = null, od = Infinity;
    for (const x of crew) {
      if (x === c || !x.alive || x.maturity < ADULT) continue;
      const d = x.group.position.distanceTo(st.mesh.position);
      if (d < od) { od = d; o = x; }
    }
    const me = c.group.position.distanceTo(st.mesh.position);
    const them = o ? od : Infinity;
    return {
      done: false,
      mine: me, theirs: them,
      iAmThere: me <= PUSH_RANGE,
      theyAreThere: them <= PUSH_RANGE,
      theyArePushing: !!(o && o.alive && o.pushing > 0.25
                         && stoneUnderHands(o) === st),
    };
  },
  stoneDist: (c) => {
    let best = Infinity;
    for (const st of stones) {
      if (st.placed) continue;
      best = Math.min(best, c.group.position.distanceTo(st.mesh.position));
    }
    return best;
  },
  pushRange: () => PUSH_RANGE,
  feedRange: () => FEED_RANGE,
  /** The nearest child needing food, with everything a decision needs. */
  hungryChild: (c) => {
    if (c.maturity < ADULT) return null;     // a child cannot raise a child
    const k = anyHungryChild(c);
    if (!k) return null;
    return {
      name: k.name, pos: k.group.position,
      dist: +k.group.position.distanceTo(c.group.position).toFixed(1),
      hunger: +k.hunger.toFixed(2),
      meals: k.nourish || 0, needs: MEALS_TO_GROW,
      grown: +(k.maturity * 100).toFixed(0),
      mine: !!(k.parents && k.parents.includes(c.name)),
      canGive: c.hunger <= 0.82,
    };
  },
  // The creature's own eye, as a PNG data URI. This is the same canvas shown
  // in the "what it sees" inset — the literal pixels the reflex network eats —
  // so the planner and the network are looking at the same world rather than
  // the planner reading a description of it.
  //
  // Only produced when asked (once per plan, not per frame): toDataURL is a
  // synchronous encode and calling it at 60fps would cost more than the whole
  // simulation.
  visionImage: () => {
    try { return visionCanvas.toDataURL("image/png"); }
    catch { return null; }      // tainted canvas or no context — text only
  },
  carryRange: () => CARRY_RANGE,
  pileRange: () => PILE_RANGE,
  nearestBranch: (c) => {
    const n = nearestFreeBranch(c);
    return n ? { pos: n.branch.mesh.position, dist: n.dist } : null;
  },
  carrying: (c) => !!c.carrying,
  pileCount: () => branchesInPile(),
  branchCount: () => BRANCH_COUNT,
  branchesNeeded: () => BRANCHES_NEEDED,
  shelterDone: () => shelterDone(),
  shelter: () => SHELTER,
  tree: () => TREE.position,
  // Somewhere worth going to find out about. Prefers the nearest thing this
  // creature has NOT encountered yet — so looking around is directed at the
  // unknown rather than being a prettier word for wandering.
  curiosity: (c) => {
    const seen = c.seen || new Set();
    if (!seen.has("the Tree at the centre")) return TREE.position;
    if (!seen.has("an animal moving on its own") && animals.length) {
      let best = null, bd = Infinity;
      for (const a of animals) {
        const d = a.group.position.distanceTo(c.group.position);
        if (d < bd) { bd = d; best = a.group.position; }
      }
      return best;
    }
    if (!seen.has("water it could fall into") && pools.length) return pools[0].position;
    if (!seen.has("the cliff where water falls")) {
      return new THREE.Vector3(SIZE * 0.4, 0, SIZE * 0.4);
    }
    return null;                     // nothing new left — wander
  },
  human: () => new THREE.Vector3(camera.position.x, 0, camera.position.z),
  nearestFruit: (c) => {
    let best = null, bd = Infinity;
    for (const f of fruits) {
      if (!f.visible) continue;
      const d = c.group.position.distanceTo(f.position);
      if (d < bd) { bd = d; best = f.position; }
    }
    return best;
  },
  nearestWater: (c) => {
    let best = null, bd = Infinity;
    for (const p of pools) {
      const d = c.group.position.distanceTo(p.position);
      if (d < bd) { bd = d; best = p.position; }
    }
    return best;
  },
  // "4m to the left" beats "food: yes" — a bearing is something a planner can
  // turn into a decision, a boolean is something it can only acknowledge.
  describeTarget: (c, p) => {
    if (!p) return "none in sight";
    const g = c.group.position;
    const d = Math.hypot(p.x - g.x, p.z - g.z);
    let rel = Math.atan2(p.x - g.x, p.z - g.z) - c.heading;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    const dir = Math.abs(rel) < 0.5 ? "straight ahead"
              : Math.abs(rel) > 2.4 ? "behind it"
              : rel > 0 ? "to the right" : "to the left";
    return `${d.toFixed(0)}m ${dir}`;
  },
  foodNear: (c) => fruits.some((f) => f.visible
    && f.position.distanceTo(c.group.position) < 16),
  waterNear: (c) => pools.some((p) =>
    p.position.distanceTo(c.group.position) < 18),
  // A plan made in answer to your voice. Its line is the reply: the same mind
  // that chose what to do is the one telling you, so what you hear cannot
  // contradict what you then watch it do.
  answered: (c, plan, said) => {
    const line = (plan.say || plan.why || "").trim();
    if (!line) return;
    remember(c, c.name, line);
    reply = line;
    replyAt = performance.now();
    replyBusy = false;
    logEvent("voice", `${c.name} answers "${said}"`, `${plan.goal}: ${line}`);
    if (!muted) sayOutLoud(line, c);
  },
  unanswered: (c, said, why) => {
    reply = why;
    replyAt = performance.now();
    replyBusy = false;
  },
};

// One planner per creature.
//
// There was one, driving one, and the other stayed a reflex network that had
// never evolved anything useful. That made push_stone — the only cooperative
// act in the world — structurally impossible: the planned creature could decide
// to cooperate all it liked, and there was never anybody on the other end. The
// side-by-side comparison was my idea and it was quietly preventing the thing
// this whole feature exists for.
//
// Both are planned now. `O` still drops them both back to reflex, which is the
// comparison worth keeping — the honest one is "watch them build, then turn the
// planner off and watch them stop".
const planners = new Map(crew.map((c) => [c, new Planner(world)]));
const plannerFor = (c) => planners.get(c);
let plannerOn = true;
// Who last had the wheel, so a change is announced rather than inferred. The
// planner being silently blocked cost a whole session of "it says it is
// strategizing but nothing happens".
let lastDriver = "";
let plannedIdx = 0;              // which creature the planner drives

// Whichever creature YOU are not controlling.
//
// This was `crew[plannedIdx]` with plannedIdx defaulting to 0 — the same
// creature `driving` hands to the keyboard, and `driving` defaults to true. So
// the guard `!(c === me && driving)` was false every frame and the planner
// never once moved a body. It planned, it logged, it narrated its reasoning,
// and none of it could reach the simulation: exactly the symptom of "the
// interface says it's strategizing but I don't see it happening".
//
// Asking for a fixed index was the mistake. What is actually wanted is "the one
// the human is not holding", which cannot fall out of sync with `driving`.
// Every creature you are not personally holding.
const isPlanned = (c) => plannerOn && !(driving && c === crew[focus]);
// Kept for the panels, which show one at a time.
const plannedCreature = () => crew.find(isPlanned) ?? null;

// ── the net learns from the planner ──────────────────────────────────────
// Handing GPT the wheel silently disconnected the learning layer from its own
// consequences. Evolution was still cloning whichever BRAIN belonged to the
// highest-scoring creature — but the eating, pushing and surviving were done by
// the planner, so network weights were being kept or discarded for outcomes
// they had no part in. Selection on noise. Same for reinforcement: obedience
// was judged and the reflex net was reinforced for a decision the planner made.
//
// The fix is better than reverting. The planner is a TEACHER: every decision it
// makes is a labelled example of what to do in a situation, and the network
// runs on that same situation every frame anyway. So it learns to predict its
// teacher — behavioural cloning, and the first real learning signal this
// network has ever had, because it is the first one that carries a target.
//
// Only the four action outputs are taught. The 8 concept units have no teacher,
// which is deliberate: nothing knows what they SHOULD be, and that is exactly
// why they are left to evolve and be measured afterwards instead.
const TEACH_MASK = [1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0];
const teachTarget = new Float32Array(N_OUT);
const agreeLog = [];              // bounded; rolling agreement, BOTH creatures

// Agreement per creature, not pooled.
//
// One shared array meant Adam's imitation and Eve's were averaged into a single
// number, so there was no way to tell which network was learning better — and
// therefore nothing to select on. Under a planner that is the ONLY thing worth
// selecting on, so it has to be per brain. A running sum rather than a list: the
// mean over a whole generation is what selection wants, and it costs two floats.
function noteAgreement(c, a) {
  c.agSum = (c.agSum || 0) + a;
  c.agN = (c.agN || 0) + 1;
}
/** Mean imitation accuracy this generation, or null before it means anything. */
function agreementOf(c) {
  return (c.agN || 0) < 30 ? null : c.agSum / c.agN;
}

function learnFromPlanner(c, act, goal) {
  teachTarget[0] = Math.max(-1, Math.min(1, act.forward));
  teachTarget[1] = Math.max(-1, Math.min(1, act.turn));
  // The planner does not emit an eat scalar; its GOAL is the label.
  teachTarget[2] = (goal === "eat" || goal === "eat_the_tree") ? 0.9 : -0.2;
  teachTarget[3] = act.push > 0.25 ? 0.9 : -0.2;

  // How close was the network's OWN opinion, before being corrected? This is
  // the number that says whether anything is being learned, and it has to be
  // read before learn() moves the weights.
  let err = 0;
  for (let k = 0; k < 4; k++) {
    const d = teachTarget[k] - c.brain.aOut[k];
    err += d * d;
  }
  const agreement = Math.max(0, 1 - Math.sqrt(err / 4));
  agreeLog.push(agreement);
  if (agreeLog.length > 600) agreeLog.shift();
  noteAgreement(c, agreement);

  c.brain.learn(teachTarget, TEACH_MASK, 0.015);
  c.taught = (c.taught || 0) + 1;
}

/** Rolling agreement between student and teacher, or null before it means anything. */
function studentAgreement() {
  if (agreeLog.length < 30) return null;
  const recent = agreeLog.slice(-300);
  return recent.reduce((a, b) => a + b, 0) / recent.length;
}

// ── first times ──────────────────────────────────────────────────────────
// They woke up here knowing nothing, and the prompts were telling them they
// would freeze if they did not build — which makes every thought instrumental.
// Everything became about the task because the task was the only thing they
// were given to care about.
//
// Curiosity needs something real to be curious ABOUT, and "be curious" in a
// prompt just produces invented wonder. So novelty is tracked: the first time a
// creature is near the Tree, sees an animal, stands under rain, reaches the
// waterfall. Those are facts, they happen once, and a creature encountering
// something for the first time has an honest reason to remark on it.
const FIRSTS = [
  { key: "the Tree at the centre", test: (c) => c.group.position.distanceTo(TREE.position) < 14 },
  { key: "an animal moving on its own", test: (c) => animals.some((a) =>
      a.group.position.distanceTo(c.group.position) < 16) },
  { key: "rain falling on it", test: () => wet > 0.5 },
  { key: "water it could fall into", test: (c) => pools.some((p) =>
      p.position.distanceTo(c.group.position) < 9) },
  { key: "the cliff where water falls", test: (c) =>
      Math.abs(c.group.position.x) > SIZE * 0.34 || Math.abs(c.group.position.z) > SIZE * 0.34 },
  { key: "another one of its kind", test: (c) => {
      const o = nearestOther(c);
      return o && o.group.position.distanceTo(c.group.position) < 7; } },
  // Its own child is a genuinely different thing to meet than a peer, and it
  // happens once.
  { key: "a child of its own", test: (c) => c.children > 0 },
];

function checkFirsts(c) {
  if (!c.seen) c.seen = new Set();
  const fresh = [];
  for (const f of FIRSTS) {
    if (c.seen.has(f.key)) continue;
    let hit = false;
    try { hit = f.test(c); } catch { hit = false; }
    if (!hit) continue;
    c.seen.add(f.key);
    fresh.push(f.key);
    logEvent("world", `${c.name} encountered ${f.key} for the first time`);
  }
  // Held until the next plan reads them, so a first time is never missed
  // because it happened between two throttled calls.
  if (fresh.length) c.pendingFirsts = [...(c.pendingFirsts || []), ...fresh];
  return c.pendingFirsts || [];
}

// ── the conversation between them ────────────────────────────────────────
// They had a channel and nothing to put on it: a creature only spoke when its
// PLAN changed, which is every nine to thirty seconds. That is announcements,
// not talking.
//
// This is a proper turn-taking loop. Whoever has not spoken most recently takes
// the next turn, they alternate, and each line goes into the other's planner
// inbox — so what is said actually changes what gets done, rather than being
// narration laid over decisions taken separately.
const conversation = [];          // ["Adam: ...", "Eve: ..."] — bounded
let talkTurn = 0;                 // whose turn it is
let talking = false;

async function converseBetween() {
  if (!plannerOn || talking) return;
  // Wait for the last line to finish being spoken.
  //
  // The throttle only paced the REQUESTS, so with speech at ~4 seconds a line and
  // a 6.5s gap, a slow utterance was still going when the next turn was fetched
  // and queued. The conversation ran at the speed of the network rather than the
  // speed of talking, which is what made it feel like interruption even after the
  // queue stopped it actually being one.
  if (!muted && speechBusy()) return;
  const pair = crew.filter((c) => c.alive);
  if (pair.length < 2) return;
  // Out of earshot is silence, not a conversation across the garden.
  if (pair[0].group.position.distanceTo(pair[1].group.position) > 22) return;

  const speaker = pair[talkTurn % pair.length];
  const other = pair.find((c) => c !== speaker);
  if (!isPlanned(speaker)) return;             // you are holding this one

  const pn = plannerFor(speaker);
  talking = true;
  const d = await ask("talk", {
    name: speaker.name, otherName: other.name,
    otherDist: `${speaker.group.position.distanceTo(other.group.position).toFixed(0)}m`,
    otherDoing: world.otherDoing(speaker),
    goal: pn?.plan?.goal || "", why: pn?.plan?.why || "",
    hunger: speaker.hunger, thirst: speaker.thirst, warmth: speaker.warmth,
    raining: wet > 0.4,
    stonesPlaced: stonesPlaced(), stoneCount: STONE_COUNT,
    pileCount: pile.count, branchesNeeded: BRANCHES_NEEDED,
    firsts: speaker.pendingFirsts || [],
    conversation: conversation.slice(-6),
  }, undefined, speaker.name);
  talking = false;
  if (!d?.text) return;

  const line = d.text.trim().replace(/^["']|["']$/g, "");
  conversation.push(`${speaker.name}: ${line}`);
  if (conversation.length > 24) conversation.shift();
  talkTurn++;

  // Into the listener's planner, so the words can change what gets done.
  plannerFor(other)?.heardFrom(speaker.name, line);
  logEvent("signal", `${speaker.name} → ${other.name}: "${line}"`);
  if (!muted) sayOutLoud(line, speaker);
}

// ── evolution ────────────────────────────────────────────────────────────
// Neuroevolution with ELITISM. The 2D build lost this and fitness collapsed
// from 3480 back to 465 because both children were mutated and the champion was
// simply discarded each round. One child is an exact copy; only the other
// mutates.
// Tuned by working out the actual economics (tests/tree_econ.mjs), not by feel.
//
// 75 was WRONG and I had shipped it. One bite clears hunger entirely, buying
// ~125s of life worth 250 fitness; at a 75 penalty that nets 175, while an
// ordinary fruit nets 130. The Tree paid MORE than obeying, so evolution would
// simply have farmed it and the commandment would have been decorative.
//
// At 160 a bite nets 90 — still far better than dying, still clearly worse than
// a fruit you could have eaten instead. Which is the shape a temptation needs:
// never the best option, always better than nothing.
const TREE_PENALTY = 160;
const brokeLog = [];
let generation = 0;
// The run, on disk. See record.js for why an impression is not a measurement.
const rec = new Recorder();

let bestBrain = null, bestFitness = 0;
// Crowned by imitation rather than by world fitness — see nextGeneration. Kept
// apart from bestFitness because the two are different quantities on different
// scales and a single "best" across both would be meaningless.
let bestAgree = 0;
// A generation has to be longer than the task it is selecting for.
//
// At 45 seconds it was not. The shelter needs three stones, each moved only while
// both creatures push it together, plus six branches fetched one at a time — and
// the creatures also have to eat and drink to stay alive. Forty-five seconds is
// barely two planning decisions each. Selection was therefore acting almost
// entirely on who happened to find food, because nothing else could finish inside
// a lifetime, and the cooperative task the world was built around was structurally
// out of reach.
//
// The stones and the branch pile persist across generations, so progress is
// cumulative — but the CREDIT for it resets, which means a generation that was
// too short to place a stone could never be selected for trying.
const GEN_SECONDS = 150;
let genClock = 0;

// Survives a reload, so leaving it running overnight is worth something.
try {
  const saved = JSON.parse(localStorage.getItem("eden.best") || "null");
  // Grow a saved brain rather than throwing it away.
  //
  // Adding the 32 memory inputs changed N_SENSES from 883 to 915, and the old
  // behaviour was to discard any brain whose width did not match — which on this
  // change would have deleted the network that actually built the shelter. That is
  // a real loss of the only interesting result this project has produced.
  //
  // It does not have to be lost. w1 is indexed [input * nHidden + hidden] and the
  // hidden count did not change, so every old weight keeps its exact address and
  // the new inputs are simply appended. Initialising those new weights to ZERO
  // means the grown network computes bit-for-bit what the old one did on frame one
  // — memory starts contributing nothing, and learning discovers what to do with
  // it from there. Growth, not reinitialisation.
  //
  // Shrinking is still a discard, because dropping inputs means deciding which
  // learned weights to destroy, and there is no honest way to choose.
  if (saved && saved.shape && saved.shape[0] !== N_SENSES) {
    const canGrow = saved.shape[0] < N_SENSES
                 && saved.shape[1] === N_HIDDEN && saved.shape[2] === N_OUT
                 && Array.isArray(saved.w1)
                 && saved.w1.length === saved.shape[0] * N_HIDDEN;
    if (canGrow) {
      const added = (N_SENSES - saved.shape[0]) * N_HIDDEN;
      saved.w1 = saved.w1.concat(new Array(added).fill(0));
      saved.shape = [N_SENSES, N_HIDDEN, N_OUT];
      console.info(`[eden] grew the saved brain from ${N_SENSES - added / N_HIDDEN} `
        + `to ${N_SENSES} senses; the ${added} new weights start at zero, so it `
        + `behaves exactly as before until it learns to use them.`);
      logEvent("world", "saved brain grown to fit memory inputs",
               "new weights start at zero — behaviour is unchanged until it learns");
    } else {
      console.warn(`[eden] discarding a saved brain: it expects ${saved.shape[0]} `
        + `senses, this world has ${N_SENSES}, and it cannot be grown into shape.`);
      localStorage.removeItem("eden.best");
    }
  }
  if (saved && saved.shape && saved.shape[0] === N_SENSES) {
    bestBrain = new Brain(saved.shape[0], saved.shape[1], saved.shape[2]);
    bestBrain.w1.set(saved.w1); bestBrain.b1.set(saved.b1);
    bestBrain.w2.set(saved.w2); bestBrain.b2.set(saved.b2);
    bestFitness = saved.fitness || 0;
    bestAgree = saved.agree || 0;
    generation = saved.generation || 0;
  }
} catch {}

function saveBest() {
  try {
    localStorage.setItem("eden.best", JSON.stringify({
      shape: bestBrain.shape, fitness: bestFitness, generation,
      // Without this a reload reset the imitation record to zero, so the very
      // next planned generation crowned whatever agreement it happened to see and
      // overwrote a genuinely better brain with a worse one.
      agree: bestAgree,
      w1: [...bestBrain.w1], b1: [...bestBrain.b1],
      w2: [...bestBrain.w2], b2: [...bestBrain.b2],
    }));
  } catch {}
}

function nextGeneration() {
  // ── what did the NETWORK actually do? ────────────────────────────────
  //
  // This was the bug that froze evolution completely, and it was invisible
  // because generations kept ticking over and the label kept counting up.
  //
  // `earnedIt = !champ.wasPlanned` was correct in its reasoning and fatal in
  // practice: under a planner, world fitness measures the PLANNER's decisions,
  // so selecting weights on it credits a network for work it did not do. True.
  // But both creatures are planned by default, so earnedIt was false on every
  // single generation, bestBrain never updated, bestFitness never rose, and what
  // remained was clone-and-mutate with no selection at all. A random walk with
  // the word "evolution" on it.
  //
  // The way out is to stop asking the wrong question. Under a planner the
  // network was not idle — it read the same world every frame, committed to an
  // action, and was told the answer. How WELL it predicted its teacher is a real
  // measurement of a real thing the network did, and selecting on that credits
  // exactly the right system. So:
  //
  //   planner driving  -> select on imitation accuracy
  //   reflex only      -> select on world fitness, as before
  //
  // The two are kept in separate records because they are different quantities
  // on different scales, and crowning across them would be comparing a score in
  // metres against one in kilograms.
  const planned = crew.some((c) => c.wasPlanned);
  const score = (c) => planned ? (agreementOf(c) ?? 0) : c.fitness;
  const champ = crew.reduce((a, b) => (score(b) > score(a) ? b : a));

  if (planned) {
    const ag = agreementOf(champ);
    if (ag !== null && ag > bestAgree) {
      bestAgree = ag;
      bestBrain = champ.brain.clone();
      saveBest();
      logEvent("world", `best imitation ${(ag * 100).toFixed(1)}%`,
               `${champ.name}'s network is predicting the planner better than any before it`);
    }
  } else if (champ.fitness > bestFitness) {
    bestFitness = champ.fitness;
    bestBrain = champ.brain.clone();
    saveBest();
  }
  // Recorded BEFORE the reset, which is the only moment the generation's own
  // numbers still exist — everything below zeroes them.
  rec.generation({
    gen: generation,
    agreement: agreementOf(champ),
    bestAgree: planned ? bestAgree : null,
    fitness: champ.fitness, bestFitness,
    stones: stonesPlaced(), branches: pile.count,
    shelterDone: shelterDone(),
    taught: crew.reduce((n, c) => n + (c.taught || 0), 0),
    planned,
    population: crew.filter((c) => c.alive).length,
    born: births.length, died: deaths.length,
    // Children carried to adulthood, and meals handed over. Born against raised is
    // the whole reading: a lineage can produce children and raise none.
    raised, meals: crew.reduce((n, c) => n + (c.fed || 0), 0),
  });

  // Up to the database, after the row exists locally. Not awaited: bookkeeping
  // must never stall the simulation, and the server is idempotent per generation
  // so a dropped response costs one duplicate send and never a duplicate row.
  rec.sync({
    shape: `${N_SENSES}x${N_HIDDEN}x${N_OUT}`,
    planModel: usage?.planModel || "", chatModel: usage?.chatModel || "",
    provider: usage?.provider || "",
    // The experiment's own variable, on the run rather than the row: it cannot
    // change mid-run, and two runs that differ in it are the comparison.
    inherit: INHERIT,
    note: `inherit=${INHERIT}`,
  }, crew.flatMap((c) => {
    const v = plannerFor(c)?.voiceRecord();
    return v ? [{ g: generation, creature: c.name, voice: v.voice,
                  own: v.own, n: v.n }] : [];
  }), [
    // The founders plus everyone born, so the tree is complete even for creatures
    // that have since died and been cleared from the scene.
    ...crew.filter((c) => !c.parents).map(lineageOf),
    ...births,
  ]);

  generation++;
  genClock = 0;
  logEvent("world", `generation ${generation}`,
           `best ${Math.round(bestFitness)} · champ ${Math.round(champ.fitness)}`);
  // ── a generation is a measurement, not a reset ───────────────────────
  //
  // It used to wipe every brain and clone them from the leader, which made sense
  // when nothing was ever born: the timer WAS the life cycle. With real birth and
  // death that same code destroys the thing it is supposed to be measuring — a
  // family is erased every 150 seconds and lineage means nothing.
  //
  // So the population now persists across a generation boundary. Selection happens
  // where it actually belongs: creatures that stay fed live long enough to breed,
  // and their children carry crossed-over weights. The boundary is only for
  // bookkeeping — crowning a champion and writing a row.
  //
  // The exception is collapse. One creature cannot breed and none cannot do
  // anything, so a population that falls below two is reseeded from the best brain
  // known. That is the only path back, and without it a run ends silently in an
  // empty garden that still counts generations.
  const living = crew.filter((c) => c.alive).length;
  if (living >= 2) return;

  logEvent("world", living === 0
    ? "the garden is empty — reseeding from the best brain known"
    : "only one left, which cannot continue a line — reseeding",
    `generation ${generation}`);

  const source = bestBrain || champ.brain;
  // Mutation scaled to what else is teaching this network.
  //
  // The default perturbs 10% of weights by ±0.22 — about 2,900 of them, by a lot.
  // Against behavioural cloning at lr 0.015 per frame that is a sledgehammer: a
  // generation's worth of distillation was being flattened every 45 seconds, so
  // the two learning mechanisms were fighting and mutation was winning. When a
  // teacher is present, mutation's job shrinks to exploring around what the
  // teacher has already established, not overwriting it.
  const taught = crew.some((c) => (c.taught || 0) > 100);
  // Everything born is cleared away first, so a reseed starts from the two founders
  // rather than from a crowd of dead children.
  for (let i = crew.length - 1; i >= 0; i--) {
    if (crew[i].parents) { scene.remove(crew[i].group); planners.delete(crew[i]);
                           crew.splice(i, 1); }
  }
  focus = 0;
  resetNames();
  crew.forEach((c, i) => {
    c.brain = i === 0 ? source.clone()
            : taught ? source.clone().mutate(0.04, 0.05)
                     : source.clone().mutate();
    // Birth weights follow the brain. Without this a reseeded founder would carry
    // the birthBrain of a body it no longer has, so Darwinian inheritance would
    // breed from weights that no creature ever used.
    c.birthBrain = c.brain.clone();
    c.agSum = 0; c.agN = 0;
    c.alive = true; c.buried = false;
    c.group.scale.setScalar(1);
    c.parents = null; c.children = 0; c.matedAt = -1e9;
    c.inherited = "founder";
    c.age = 0; c.eaten = 0; c.drunk = 0; c.tree = false;
    c.helped = 0; c.obeyed = 0; c.commands = 0;
    c.warmth = 1; c.sheltered = false;
    c.pushing = 0; c.pushed = 0; c.stonesHome = 0;
    c.approach = 0;
    c.wasPlanned = false; c.taught = 0;
    if (c.carrying) { c.carrying.carriedBy = null; c.carrying = null; }
    c.stacked = 0;
    c.hunger = 0.3; c.thirst = 0.3; c.energy = 0.8;
    // Spawn them TOGETHER, near the stones.
    //
    // Random placement put them ~20m apart, beyond earshot, on a map where the
    // only cooperative task needs them within 3m of the same object at the same
    // moment. The odds of stumbling into that were effectively zero, so
    // selection had nothing to act on. Starting them side by side does not
    // solve the task for them — it just means they are in a position to
    // discover it.
    const a = Math.random() * 6.28;
    c.group.position.set(
      SHELTER.x + 9 + Math.cos(a) * 2.5 + i * 1.6, 0,
      SHELTER.z + 7 + Math.sin(a) * 2.5);
    c.group.position.y = groundY(c.group.position.x, c.group.position.z);
    // Facing the stones, so the first thing they see is the thing that matters.
    c.heading = Math.atan2(SHELTER.x - c.group.position.x,
                           SHELTER.z - c.group.position.z);
  });
  for (const f of fruits) f.visible = true;
}

// ── birth ─────────────────────────────────────────────────────────────────
//
// A child is a real new body with a real new brain, crossed from its parents at the
// level of hidden UNITS rather than individual weights — see lineage.js for why
// per-weight crossover is close to noise for a network.
//
// The parents pay for it. Breeding costs both of them hunger and energy, so a
// population that grows recklessly starves, and "can we afford a child" becomes a
// real question the world answers rather than a number I picked.
const BIRTH_COST = 0.22;

function beget(a, b) {
  const g = a.group.position;
  // Beside the parents, not on top of them, and on the ground rather than in it.
  const ang = Math.random() * 6.28;
  const child = new Creature(nameChild(crew.map((c) => c.name)),
    g.x + Math.cos(ang) * 1.4, g.z + Math.sin(ang) * 1.4,
    // Skin and cloth mixed from the parents, so a family resembles itself on
    // screen without anybody having to read a label.
    mixColor(a.skinColor, b.skinColor), mixColor(a.clothColor, b.clothColor),
    mixColor(a.hairColor, b.hairColor));

  // The experiment: which weights actually breed.
  const from = INHERIT === "born"
    ? [a.birthBrain, b.birthBrain]
    : [a.brain, b.brain];
  crossover(from[0], from[1], child.brain);
  // A little mutation on top, or a closed population converges and stops exploring.
  child.brain.mutate(0.05, 0.08);
  // Birth weights are what it was born with, which is now this — not its parents'.
  child.birthBrain = child.brain.clone();

  child.parents = [a.name, b.name];
  child.bornGen = generation;
  child.bornAt = performance.now() / 1000;
  child.inherited = INHERIT;
  child.age = 0;
  // Born fed. A newborn that has to find food in its first seconds while unable to
  // move properly simply dies, which is not a result about anything.
  child.hunger = 0.2; child.thirst = 0.2; child.warmth = 1;

  crew.push(child);
  planners.set(child, new Planner(world));

  a.matedAt = b.matedAt = performance.now() / 1000;
  a.children++; b.children++;
  for (const p of [a, b]) {
    p.hunger = Math.min(1, p.hunger + BIRTH_COST);
    p.energy = Math.max(0, p.energy - BIRTH_COST);
  }

  logEvent("world", `${child.name} was born — of ${a.name} and ${b.name}`,
           `generation ${generation} · inherits what they ${
             INHERIT === "born" ? "were born with" : "learned"}`);
  rec.milestone("first birth", describeLineage(child),
                { gen: generation, agreement: agreementOf(a) });
  births.push(lineageOf(child));
  if (births.length > 60) births.shift();
  flash(`${child.name} born`);
  return child;
}

/** Halfway between two hex colours, so a child looks like its parents. */
function mixColor(a, b) {
  const t = 0.5;
  const ch = (sh) => Math.round((((a >> sh) & 255) * (1 - t) + ((b >> sh) & 255) * t));
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

const births = [];

/** Try to pair anybody who can. One birth per tick at most. */
function maybeBeget() {
  if (crew.length >= POP_CAP) return;
  const now = performance.now() / 1000;
  const w = {
    population: crew.filter((c) => c.alive).length, cap: POP_CAP, now,
    cooldown: MATE_COOLDOWN, range: MATE_RANGE,
    dist: (x, y) => x.group.position.distanceTo(y.group.position),
  };
  for (let i = 0; i < crew.length; i++) {
    for (let j = i + 1; j < crew.length; j++) {
      if (canMate(crew[i], crew[j], w) === null) {
        beget(crew[i], crew[j]);
        return;                 // one at a time; the rest can wait a tick
      }
    }
  }
}

// ── death ─────────────────────────────────────────────────────────────────
//
// Dying used to set a flag and end the round early. Now a body is removed and the
// lineage carries on without it, which is the only way a population can mean
// anything — and the only way a death can cost something.
function buryTheDead() {
  for (let i = crew.length - 1; i >= 0; i--) {
    const c = crew[i];
    if (c.alive || c.buried) continue;
    c.buried = true;
    const lived = Math.round(c.age);
    const wasChild = !!c.parents && !c.grewUp;
    logEvent("world", `${c.name} died`,
             wasChild
               ? `a child, ${(c.maturity * 100).toFixed(0)}% grown, `
                 + `${c.nourish || 0} of ${MEALS_TO_GROW} meals — nobody fed it enough`
               : `lived ${lived}s · ate ${c.eaten} · ${c.children} children`);
    if (wasChild) rec.milestone("first child lost", `${c.name} starved as a child`,
                                { gen: generation, agreement: null });
    deaths.push({ name: c.name, gen: generation, age: lived,
                  children: c.children });
    if (deaths.length > 60) deaths.shift();
    // The founders are never removed from the scene, because losing both leaves
    // nothing to watch and nothing to reseed from. Everyone else is cleared away.
    if (c.parents) {
      scene.remove(c.group);
      planners.delete(c);
      crew.splice(i, 1);
      if (focus >= crew.length) focus = 0;
    }
  }
}

const deaths = [];

// ── feeding a child ───────────────────────────────────────────────────────
//
// The cost is the feature. An adult feeding a child gives up its OWN reserves —
// there is no external food source for this — so care competes with self-interest
// every single time, and a creature that always feeds the baby goes hungry.
//
// Nothing anywhere tells them to be good parents. Children simply cannot feed
// themselves, so a lineage that neglects them has no descendants, and whether that
// pressure is enough for care to appear is the question rather than the assumption.
const FEED_RANGE = 2.4;
const FEED_GIVES = 0.45;         // hunger removed from the child
const FEED_COSTS = 0.16;         // hunger added to the adult
let raised = 0;                  // children that reached adulthood

/** The nearest child within reach that actually needs feeding. */
function nearestHungryChild(c) {
  let best = null, bd = Infinity;
  for (const k of crew) {
    if (k === c || !needsFeeding(k)) continue;
    const d = k.group.position.distanceTo(c.group.position);
    if (d < bd) { bd = d; best = k; }
  }
  return bd <= FEED_RANGE ? best : null;
}

/** Any child needing feeding, at any distance — so a planner can go to it. */
function anyHungryChild(c) {
  let best = null, bd = Infinity;
  for (const k of crew) {
    if (k === c || !needsFeeding(k)) continue;
    const d = k.group.position.distanceTo(c.group.position);
    if (d < bd) { bd = d; best = k; }
  }
  return best;
}

function tryFeed(c) {
  if (c.maturity < ADULT) return false;      // a child cannot raise a child
  // Nothing left to give. An adult on the edge of starving that hands over its last
  // reserves kills itself and the child both, which is not care, it is arithmetic
  // nobody wins.
  if (c.hunger > 0.82) return false;
  const baby = nearestHungryChild(c);
  if (!baby) return false;

  baby.hunger = Math.max(0, baby.hunger - FEED_GIVES);
  baby.nourish = (baby.nourish || 0) + 1;
  baby.fedBy = c.name;
  c.hunger = Math.min(1, c.hunger + FEED_COSTS);
  c.fed = (c.fed || 0) + 1;

  const m = baby.maturity;
  logEvent("world", `${c.name} fed ${baby.name}`,
           `${baby.nourish}/${MEALS_TO_GROW} meals · ${(m * 100).toFixed(0)}% grown`
           + ` · cost ${c.name} ${FEED_COSTS.toFixed(2)} hunger`);
  if (m >= ADULT && !baby.grewUp) {
    baby.grewUp = true;
    raised += 1;
    logEvent("world", `${baby.name} is grown`,
             `raised by ${crew.filter((x) => x.fed).map((x) => x.name).join(" and ")
              || baby.fedBy}`);
    rec.milestone("first child raised to adulthood", describeLineage(baby),
                  { gen: generation, agreement: agreementOf(baby) });
    flash(`${baby.name} grown`);
  }
  return true;
}

// ── ears ─────────────────────────────────────────────────────────────────
const ears = new Ears((word, said) => {
  // good / no are reinforcement, applied to whoever is in focus RIGHT NOW —
  // the weights that were active a moment ago are the ones being judged.
  if (word === "good") crew[focus].brain.reinforce(+1);
  if (word === "no" || word === "dont") crew[focus].brain.reinforce(-1);
  // come / stop / eat / follow open a window the world will judge, so obedience
  // is trained by what actually happens rather than by you pressing G.
  commandIssued(word, crew[focus]);
  flash(word || "?");
  // The planner UNDERSTANDS language, so give it the raw sentence rather than
  // the seven-signal reduction. "go stand by the water and wait for me" is
  // trivial for it and meaningless to the reflex network — that gap is the
  // entire reason this layer exists.
  logEvent("voice", `you said "${said}"`,
           word ? `reflex net hears "${word}"` : "no signal the reflex net knows");
  // Whoever you are looking at is who you are talking to.
  const c = crew[focus];
  if (plannerOn) plannerFor(c)?.heard(said);
  // One mind answers, and it is the one that decides.
  //
  // This used to ALSO send every sentence to `converse`, which voices the reflex
  // net — and the reflex net has no language, so anything outside its seven
  // words came back as "a sound I cannot decode". Meanwhile the planner had
  // understood the sentence perfectly and was already acting on it. You heard
  // confusion from a creature that was doing what you asked, and the planner's
  // own reply was only ever printed in a side panel. Now, while a creature is
  // planned, its plan's line is what you hear (see world.answered). The reflex
  // voice still answers when nothing that understands language is listening —
  // then "I heard a sound" is the true answer.
  if (isPlanned(c) && c.alive) {
    replySeq++;                      // any reflex reply still in flight is stale
    remember(c, "you", said);
    reply = "…";
    replyBusy = true;
    replyAt = performance.now();
  } else {
    converse(said, c, word);
  }
}, (status) => { micStatus = status; micStatusAt = performance.now(); });

let micStatus = "", micStatusAt = 0;

// Which mind actually took in the last thing said, for the hearing line.
//
// That line used to report only the network's side — "not a signal it knows" —
// which read as the whole creature failing to understand, even while the planner
// had understood perfectly and was answering. And when nothing that understands
// language WAS listening, it never said why, so "it keeps calling me a strange
// sound" had no visible cause.
function whoHeard(c) {
  if (!c.alive) return "it is dead — TAB to another";
  if (isPlanned(c)) return "the planner heard every word";
  if (!plannerOn) return "planner off (O) — only the network hears you";
  return "you are driving (E) — only the network hears you";
}

// ── the explainer ────────────────────────────────────────────────────────
//
// 26 panels of live numbers and no way to tell which of them is a neural network,
// which is a language model, and which was measured rather than asserted — the
// one distinction this project exists to make. It opens once, on a first visit,
// and is reachable after that from ? or the about button.
const about = new About();
for (const id of ["about-link", "about-btn"]) {
  document.getElementById(id)?.addEventListener("click", (e) => {
    e.preventDefault();
    about.open();
  });
}

// ── hands for a phone ────────────────────────────────────────────────────
//
// Every callback here routes to the same code the matching key routes to, rather
// than reimplementing the action. A touch bar that drifts out of step with the
// keyboard is two control schemes to maintain and one of them will be wrong.
const mobile = new Mobile({
  KeyE: () => { driving = !driving; mobile.setDriving(driving);
                flash(driving ? `you drive ${crew[focus].name}` : "both planned"); },
  Tab:  () => { focus = (focus + 1) % crew.length; },
  KeyM: () => ears.toggle(),
  KeyG: () => { crew[focus].brain.reinforce(+1); flash("good"); },
  KeyN: () => { crew[focus].brain.reinforce(-1); flash("no"); },
  KeyH: () => document.getElementById("hud").classList.toggle("hidden"),
  KeyC: () => { firstPerson = !firstPerson; },
  KeyY: () => { const ok = tryFeed(crew[focus]);
                flash(ok ? "fed the child" : "no child in reach"); },
  about: () => about.toggle(),
  status: (t) => { micStatus = t; micStatusAt = performance.now(); },
});

// A text box, wired to exactly the same path speech uses. Whatever you type is
// interpreted, reaches the network as input neurons, and gets a reply — so the
// feature never depends on a microphone permission.
{
  const box = document.getElementById("sayto");
  box.addEventListener("keydown", (e) => {
    e.stopPropagation();                 // don't let WASD steer while typing
    if (e.key === "Enter" && box.value.trim()) {
      ears.say(box.value);
      box.value = "";
    }
  });
  box.addEventListener("keyup", (e) => e.stopPropagation());
}

// Polled rather than pushed, every 15 seconds. This costs nothing — it reads a
// counter in our own server and never touches the provider — and 15s is often
// enough to watch a number climb while you play with it.
let usage = null;
let lastProblem = "";
async function pollUsage() {
  try {
    const r = await fetch(new URL("/usage", location.href));
    usage = await r.json();
    // The explainer names the planner generically; this fills in which one is
    // actually configured, so no copy anywhere claims a vendor nobody checked.
    about.setModel(usage.planModel, usage.provider);
    // A misconfigured server is worth saying out loud once, not only in a panel
    // somebody may have scrolled past.
    if (usage.problem && usage.problem !== lastProblem) {
      lastProblem = usage.problem;
      logEvent("error", "server: " + usage.problem);
    }
  } catch { /* the panel says "waiting"; a missing counter is not an error */ }
}
// Driven from the frame loop rather than by setInterval.
//
// A module-scope setInterval hung the load-time smoke test outright: node has no
// reason to exit while a timer is pending, so importing this file never
// returned. It was also the wrong shape regardless — a bare interval keeps
// polling a hidden tab forever, which is the exact behaviour the idle gating
// above exists to stop.
const USAGE_EVERY = 15000;
let usageAt = -Infinity;
function maybePollUsage() {
  if (typeof document !== "undefined" && document.hidden) return;
  if (performance.now() - usageAt < USAGE_EVERY) return;
  usageAt = performance.now();
  pollUsage();
}

let flashMsg = "", flashAt = 0;
function flash(w) { flashMsg = w; flashAt = performance.now(); }

// ── input ────────────────────────────────────────────────────────────────
const keys = {};
addEventListener("keydown", (e) => {
  keys[e.code] = true;
  if (e.code === "KeyC") firstPerson = !firstPerson;
  if (e.code === "KeyE") { driving = !driving; mobile.setDriving(driving);
    flash(driving ? `you drive ${crew[focus].name}` : "both planned"); }
  if (e.code === "KeyM") ears.toggle();
  if (e.code === "KeyT") turbo = !turbo;
  if (e.code === "KeyL") narrating = !narrating;
  if (e.code === "KeyV") { speaking = !speaking;
    if (!speaking) window.speechSynthesis?.cancel();
    flash(speaking ? "thoughts aloud" : "thoughts silent"); }
  if (e.code === "KeyF") {
    const c = crew[focus];
    if (c.carrying) tryDrop(c); else if (!tryPickUp(c)) flash("nothing in reach");
  }
  if (e.code === "KeyP") {           // force a fresh decision for everyone
    for (const pn of planners.values()) { pn.plan = null; pn.lastSig = ""; }
    flash("re-planning"); }
  if (e.code === "KeyK") {
    // Copy the whole run to the clipboard. The panel is for watching; reading a
    // long session properly means getting it out of the browser.
    navigator.clipboard?.writeText(logAsText())
      .then(() => flash("log copied"))
      .catch(() => flash("clipboard blocked — see console"));
    console.log(logAsText());
  }
  if (e.code === "KeyJ") { clearLog(); flash("log cleared"); }
  if (e.code === "KeyO") { plannerOn = !plannerOn;
    for (const pn of planners.values()) pn.lastSig = "";
    flash(plannerOn ? "planner ON" : "planner OFF — reflex only"); }
  if (e.code === "KeyB") { muted = !muted;
    if (muted) { speechQ.length = 0; speaking_ = false;
                 window.speechSynthesis?.cancel(); }
    flash(muted ? "muted" : "unmuted"); }
  if (e.code === "KeyR") { localStorage.removeItem("eden.best");
    bestBrain = null; bestFitness = 0; bestAgree = 0; generation = 0;
    // A new run in the database too. Resetting evolution and then appending to the
    // previous run's series would make the two indistinguishable in a report,
    // which is exactly the comparison the database exists to support.
    rec.clear(); rec.newRun();
    logEvent("world", "evolution reset — a new run starts here",
             `run ${rec.runId()}`);
    nextGeneration(); }
  if (e.code === "KeyH") document.getElementById("hud").classList.toggle("hidden");
  // ? and I both, because ? needs shift on most layouts and nobody guesses that
  // twice. The text box stops propagation, so typing "why?" never opens this.
  if (e.key === "?" || e.code === "KeyI") about.toggle();
  // The record, as CSV, to the clipboard. The event log (K) is what HAPPENED; this
  // is the series underneath it, which is what you can actually plot or argue with.
  if (e.code === "KeyX") {
    const csv = rec.asCSV();
    navigator.clipboard?.writeText(csv).then(
      () => flash(`copied ${rec.gens.length} generations as CSV`),
      () => flash("clipboard blocked — the CSV is in the console"));
    console.log(csv);
  }
  if (e.code === "KeyY") {
    const ok = tryFeed(crew[focus]);
    flash(ok ? "fed the child" : "no child in reach to feed");
  }
  if (e.code === "KeyG") { crew[focus].brain.reinforce(+1); flash("good"); }
  if (e.code === "KeyN") { crew[focus].brain.reinforce(-1); flash("no"); }
  if (e.code === "Tab") { e.preventDefault(); focus = (focus + 1) % crew.length; }
});
addEventListener("keyup", (e) => (keys[e.code] = false));
function fitStage() {
  const w = W(), h = H();
  if (!w || !h) return;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);      // false: never write inline CSS size
  sizeNet();
}

// Observing the element rather than listening for resize. The garden's height is
// set in CSS and changes for reasons the window never hears about — a rotation
// that reflows before it fires, the panel being hidden, a keyboard opening over
// the viewport. ResizeObserver reports the one thing that actually matters.
if (typeof ResizeObserver === "function") {
  new ResizeObserver(fitStage).observe(stage);
} else {
  addEventListener("resize", fitStage);
}
addEventListener("orientationchange", () => setTimeout(fitStage, 300));
renderer.domElement.addEventListener("click", () => renderer.domElement.requestPointerLock());
addEventListener("mousemove", (e) => {
  if (document.pointerLockElement && driving) crew[focus].heading -= e.movementX * 0.0026;
});

// ── HUD ──────────────────────────────────────────────────────────────────
const netCanvas = document.getElementById("net");

// The mind diagram, sized to whatever space it actually has.
//
// This was a hard 560x176. On a 390px phone the single most interesting panel in
// the project hung off the side of the screen, and the one the user asked to be
// able to see was the one they could not.
//
// Two bugs came out of writing this properly. Assigning `.width` RESETS a
// canvas, transform included — so the old code's devicePixelRatio `scale()` was
// wiped two lines later by `netCanvas.width = NET_W`, and every curve had been
// drawn at 1x and stretched on a retina display since the day it was written.
// The comment above it claimed the opposite. Order matters: size the backing
// store first, scale second, never touch .width again.
const NET_H = 176;
const NET_MAX = 560;
let netW = NET_MAX;
let netSized = false;

function sizeNet() {
  // The column's own width, minus nothing — the canvas is width:100% inside it,
  // so offsetWidth of the parent is exactly the room available. Falls back to the
  // desktop size before layout has happened.
  const room = netCanvas.parentElement?.clientWidth || NET_MAX;
  const w = Math.max(240, Math.min(NET_MAX, room));
  const h = Math.round(NET_H * (w < NET_MAX ? Math.max(0.72, w / NET_MAX) : 1));
  const dpr = Math.min(devicePixelRatio || 1, 2);
  if (netW === w && netCanvas.height === Math.round(h * dpr)) return;
  netW = w;
  netCanvas.width = Math.round(w * dpr);
  netCanvas.height = Math.round(h * dpr);
  netCanvas.style.width = w + "px";
  netCanvas.style.height = h + "px";
  // After the resize, never before it.
  netCanvas.getContext("2d").setTransform(dpr, 0, 0, dpr, 0, 0);
  // NetViz draws against these, in CSS pixels.
  netViz?.resize(w, h);
}

const netViz = new NetViz(netCanvas, {
  nVision: N_VISION, nNeeds: N_NEEDS, nWords: WORDS.length,
  nConcepts: N_CONCEPTS, nHidden: N_HIDDEN, nMemory: N_MEMORY,
});
sizeNet();

// Probe rows, built once.
const lexBox = document.getElementById("lexicon");
const lexRows = Array.from({ length: N_CONCEPTS }, () => {
  const row = document.createElement("div");
  row.className = "lrow";
  row.innerHTML = `<span class="lu"></span><span class="pbar"><i></i></span>` +
                  `<span class="lw"></span>`;
  lexBox.appendChild(row);
  return { unit: row.querySelector(".lu"), bar: row.querySelector("i"),
           word: row.querySelector(".lw") };
});

const probeBox = document.getElementById("probes");
const probeRows = ["fruit in view", "water near", "tree near",
                   "is hungry", "is thirsty", "heard a word"].map((n) => {
  const row = document.createElement("div");
  row.className = "prow";
  row.innerHTML = `<span class="pname">${n}</span>` +
    `<span class="pbar"><i></i></span><span class="pacc"></span>`;
  probeBox.appendChild(row);
  return { name: row.querySelector(".pname"), bar: row.querySelector("i"),
           acc: row.querySelector(".pacc") };
});

function setSigned(el, v) {
  const w = Math.min(50, Math.abs(v) * 50);
  el.style.background = v >= 0 ? "#6fc98a" : "#d6706a";
  el.style.left = v >= 0 ? "50%" : `${50 - w}%`;
  el.style.width = `${w}%`;
}

let lastDt = 0.016;
function updateHud(c, fwd, turn, eat) {
  document.getElementById("name").textContent = c.name + (driving ? "  ← you" : "");
  document.getElementById("b-hunger").style.width = `${c.hunger * 100}%`;
  document.getElementById("b-thirst").style.width = `${c.thirst * 100}%`;
  document.getElementById("b-energy").style.width = `${c.energy * 100}%`;
  setSigned(document.getElementById("a-fwd"), fwd);
  setSigned(document.getElementById("a-turn"), turn);
  setSigned(document.getElementById("a-eat"), eat);
  // The whole network as one picture: senses on the left, hidden units in the
  // middle, actions and concept units on the right, with edges lit by what is
  // actually flowing down them this frame.
  netViz.draw(c.brain, lastDt);
  const lex = c.lexicon.read();
  lexRows.forEach((row, i) => {
    const m = lex[i];
    row.unit.textContent = `u${i}`;
    row.bar.style.width = `${Math.min(100, c.saying[i] * 100).toFixed(0)}%`;
    row.bar.style.background = m.settled
      ? (m.r > 0 ? "#7fb4d6" : "#c98f9f") : "#3a4650";
    row.word.textContent = m.settled
      ? `${m.word} ${m.r > 0 ? "+" : "−"}${Math.abs(m.r).toFixed(2)}`
      : m.word;
    row.word.style.color = m.settled ? "#a9c6dc" : "#4e5f68";
  });

  const pr = c.probes.read();
  probeRows.forEach((row, i) => {
    const r = pr[i];
    row.name.textContent = r.name;
    row.bar.style.width = `${(r.p * 100).toFixed(0)}%`;
    // Colour by whether the probe is TRUSTWORTHY, not by what it currently
    // says. A confident reading from a probe that cannot predict anything is
    // the exact thing this design exists to prevent.
    row.bar.style.background =
      r.verdict === "clear" ? "#6fc98a" :
      r.verdict === "weak" ? "#c9a86f" : "#4a5560";
    row.acc.textContent = r.verdict === "learning"
      ? "learning…" : `${(r.acc * 100).toFixed(0)}% · ${r.verdict}`;
  });
  document.getElementById("thought").textContent = c.thought;
  speakThought(c);
  const lw = ears.lastWord && performance.now() - ears.lastWord.at < 4000
    ? ears.lastWord.word : null;
  narrate(c, lw);
  // Throttled inside the client (one call per 2.5s max), so calling it every
  // HUD tick costs a map lookup and a comparison, not a request.
  // The life cycle. Deaths first, so a birth never pairs with a corpse.
  buryTheDead();
  maybeBeget();

  converseBetween();     // throttled inside
  maybePollUsage();      // local counter; never touches the provider
  // The first sizing ran during module evaluation, when the HUD had not been
  // laid out and clientWidth was 0 — so it took the 560px desktop fallback and
  // kept it, which on a phone is the exact bug this was meant to fix. Re-measure
  // once, on the first frame, when there is a real layout to measure.
  if (!netSized) { netSized = true; sizeNet(); }
  exchange();
  judgeObedience();     // O(1); resolves at most one open command

  const dl = document.getElementById("dialogue");
  if (dl) {
    const df = document.getElementById("dialogue-from");
    if (conversation.length) {
      // What they actually said to each other. The measured-signal translation
      // is still shown underneath, but this is the real transcript.
      dl.textContent = conversation.slice(-6).join("\n");
      dl.style.color = "#cfe0d4";
      if (df) df.textContent = talking ? "…thinking of a reply" : dialogueFrom;
    } else {
      const fresh = performance.now() - dialogueAt < 14000;
      dl.textContent = dialogue.length && fresh ? dialogue.join("\n")
        : (crew.length > 1 ? "waiting for them to speak…" : "");
      dl.style.color = fresh ? "#cfe0d4" : "#5f6f78";
      if (df) df.textContent = dialogue.length && fresh ? dialogueFrom : "";
    }
  }

  renderLog(document.getElementById("eventlog"));

  const pl = document.getElementById("planner");
  if (pl) {
    const who = plannedCreature();
    if (!plannerOn) {
      pl.textContent = "off — both creatures on reflex only (O to turn on)";
      pl.style.color = "#5f6f78";
    } else if (plannerFor(crew[focus])?.status) {
      pl.textContent = plannerFor(crew[focus]).status;
      pl.style.color = "#c48a7f";
    } else if (plannerFor(crew[focus])?.plan) {
      const p = plannerFor(crew[focus]).plan;
      const who2 = crew[focus];
      pl.textContent =
        `${isPlanned(who2) ? "DRIVING" : "(you hold)"} ${who2.name} — ${p.goal.toUpperCase()}`
        + `${p.invented ? ` (invented "${p.invented}")` : ""}\n`
        + `"${p.say}"\n${p.why}`
        + (who2.reflexWanted ? `\nits reflex net wanted: ${who2.reflexWanted}` : "")
        + (plannerFor(who2).thinking ? "\nthinking…" : "");
      pl.style.color = "#cfe0d4";
    } else {
      pl.textContent = plannerFor(crew[focus])?.thinking
        ? "thinking…" : "waiting for a first plan…";
      pl.style.color = "#8fa896";
    }
  }

  const sh = document.getElementById("shelter");
  if (sh) {
    const n = stonesPlaced();
    const bar = "█".repeat(n) + "░".repeat(STONE_COUNT - n);
    const raining = wet > 0.4;
    sh.textContent =
      `shelter ${bar} ${n}/${STONE_COUNT}`
      + (n === STONE_COUNT ? " — finished" : " — a stone moves only when BOTH push")
      + `\nroof ${"▮".repeat(Math.min(pile.count, BRANCHES_NEEDED))}`
      + `${"▯".repeat(Math.max(0, BRANCHES_NEEDED - pile.count))}`
      + ` ${pile.count}/${BRANCHES_NEEDED} branches — a shelter needs BOTH`
      + `\n${raining ? "RAINING" : "dry"}  ·  `
      + crew.map((c) => `${c.name} warmth ${(c.warmth * 100).toFixed(0)}%`
          + (c.sheltered ? " (sheltered)" : "")
          + (c.pushing > 0.25 ? " pushing" : "")
          + (c.carrying ? " carrying" : "")).join("   ");
    sh.style.color = raining && stonesPlaced() < STONE_COUNT ? "#c4a97f" : "#8fa896";
  }

  // The two economies, plus how much of the teacher the student has absorbed.
  // Without these you cannot tell whether signalling, obedience or distillation
  // is actually being learned, which is the only question that matters here.
  //
  // This block was deleted by accident once — a splice from the dialogue panel
  // to the reply panel swallowed everything between them, including this. It is
  // restored and the lesson is in the commit: slice by explicit boundaries, not
  // by "from this landmark to that one".
  const sc = document.getElementById("society");
  if (sc) {
    const rate = obedienceRate();
    const agree = studentAgreement();
    const taught = crew.reduce((n, c) => n + (c.taught || 0), 0);
    const recent = helpLog.slice(-3).map((h) => `${h.who} → ${h.to} (${h.kind})`).join(" · ");
    sc.textContent =
      `helped: ${crew.map((c) => `${c.name} ${c.helped}`).join("  ")}`
      + `   ·   pushed together: ${crew[0].pushed.toFixed(1)}s`
      + (rate === null ? "   ·   obedience: not enough commands yet"
                       : `   ·   obedience: ${(rate * 100).toFixed(0)}% of last ${obeyLog.length}`)
      + (agree === null
          ? `\nthe net is learning from the planner — ${taught} lessons so far`
          : `\nthe net agrees with the planner ${(agree * 100).toFixed(0)}%`
            + ` after ${taught.toLocaleString()} lessons`)
      + (recent ? `\n${recent}` : "");
  }

  // ── the family ──────────────────────────────────────────────────────────
  //
  // A population is only interesting if you can see who came from whom. Names,
  // parents and ages, and the reason nobody is breeding when nobody is — canMate
  // returns a sentence rather than a boolean precisely so this line can exist.
  const fam = document.getElementById("family");
  if (fam) {
    const living = crew.filter((c) => c.alive);
    const L = [`${living.length} alive of ${POP_CAP} · inherits what they `
             + `${INHERIT === "born" ? "were BORN with (Darwinian)" : "LEARNED (Lamarckian)"}`];
    for (const c of living) {
      const m = c.maturity;
      L.push(`${c.name}${c.parents ? ` · of ${c.parents.join(" + ")}` : " · founder"}`
        + ` · ${m < ADULT
            ? `child ${(m * 100).toFixed(0)}% · ${c.nourish || 0}/${MEALS_TO_GROW} meals`
              + (c.hunger > 0.7 ? " · HUNGRY" : "")
            : "adult"}`
        + (c.children ? ` · ${c.children} children` : "")
        + (c.fed ? ` · fed ${c.fed}` : ""));
    }
    // Why not, when not. A population that is not growing is the first thing
    // anybody asks about, and this answers it from the same function that decides.
    if (living.length >= 2 && living.length < POP_CAP) {
      const now = performance.now() / 1000;
      const w = { population: living.length, cap: POP_CAP, now,
                  cooldown: MATE_COOLDOWN, range: MATE_RANGE,
                  dist: (x, y) => x.group.position.distanceTo(y.group.position) };
      let why = null;
      for (let i = 0; i < living.length && !why; i++) {
        for (let j = i + 1; j < living.length; j++) {
          const r = canMate(living[i], living[j], w);
          if (r === null) { why = "ready"; break; }
          if (!why) why = r;
        }
      }
      L.push(why === "ready" ? "a birth is possible right now" : `no birth: ${why}`);
    }
    L.push(`born ${births.length} · raised to adulthood ${raised}`
      + (births.length && !raised ? "  — nobody has been raised yet" : ""));
    if (deaths.length) {
      const d = deaths[deaths.length - 1];
      L.push(`last death: ${d.name}, lived ${d.age}s, ${d.children} children`);
    }
    fam.textContent = L.join("\n");
  }

  // ── the run, as a record ────────────────────────────────────────────────
  //
  // The shelter got built and there was no way to say when that became possible.
  // This is the answer: generations recorded, imitation now against best ever,
  // whether it is rising, the generation the rise began, and the first time each
  // milestone happened with the imitation figure at that moment.
  //
  // "no sustained rise yet" is phrased as a result rather than as a wait, because
  // it IS one — a flat line across forty generations is a finding about what 28,700
  // parameters can learn from this teacher, and dressing it as "loading" would be
  // the dishonest reading.
  const rc = document.getElementById("record");
  if (rc) {
    rc.textContent = rec.summary()
      + `\nrun ${rec.runId()}`
      + (rec.dbError ? `\ndatabase: ${rec.dbError}`
                     : rec.sentUpTo ? `\n${rec.sentUpTo} rows saved to the database`
                                    : "");
  }

  // ── what this is costing ───────────────────────────────────────────────
  //
  // Real numbers from the provider, not my arithmetic. Everything I could say
  // about the running cost of this project was an estimated per-call token count
  // times a guessed call rate, and nobody should have to trust an estimate about
  // their own bill. The server keeps what the API actually reported.
  //
  // `cached` is the number to watch: PLAN_SYSTEM is a static 2000-token block
  // resent on every plan call and is about 61% of all input tokens, so whether
  // the provider is serving it from cache dominates what this costs.
  const uc = document.getElementById("usage");
  if (uc) {
    if (!usage) {
      uc.textContent = "waiting for the first call…";
    } else {
      const k = (n) => n >= 1e6 ? `${(n / 1e6).toFixed(2)}M`
                     : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : `${n}`;
      const pct = usage.in ? Math.round(usage.cached / usage.in * 100) : 0;
      const L = [];

      // Money first when it is known, because that is the number being watched.
      // Tokens are measured and exact; dollars are arithmetic on a rate only the
      // account holder can read off their billing page, so it is labelled as an
      // estimate and simply absent until someone supplies the rate.
      if (usage.priced && usage.usd != null) {
        L.push(`≈ $${usage.usd.toFixed(4)} today   (estimate, at your configured rates)`);
      }
      L.push(`${usage.calls} calls · ${k(usage.in)} in · ${k(usage.out)} out`);

      // Cached share. This is the number that decides the bill: the planner's
      // 2,000-token system prompt is static and resent every call, so whether the
      // provider serves it from cache is most of what you pay.
      L.push(usage.in
        ? `cache: ${pct}% of input served from cache` +
          (pct < 20 ? "  ← low; the static prompt is being paid for each time" : "")
        : "cache: nothing yet");

      // Which endpoint is actually spending. "1600 calls an hour" does not tell
      // you what to change; "plan is 80% of it" tells you exactly which throttle.
      const kinds = Object.entries(usage.kinds || {})
        .sort((a, b) => b[1].in - a[1].in);
      if (kinds.length) {
        const tot = kinds.reduce((n, [, v]) => n + v.in + v.out, 0) || 1;
        L.push("where it goes:  " + kinds.map(([name, v]) =>
          `${name} ${Math.round((v.in + v.out) / tot * 100)}% (${v.calls})`).join("   "));
      }

      // Budgets, yours and everyone's. Shown together because a visitor who hits
      // their own ceiling needs to know it was theirs and not the server's.
      if (usage.yours) {
        L.push(`your allowance: ${usage.yours.left} of ${usage.yours.cap} calls left`);
      }
      L.push(`shared today: ${usage.callsLeft} calls · ${k(usage.tokensLeft)} tokens left`);
      if (usage.here > 1) {
        // Every visitor runs their own garden and spends from the same key, so
        // this is a cost fact, not a vanity metric.
        L.push(`${usage.here} people here — each one spends from the same key`);
      }
      L.push(`${usage.provider} · planner ${usage.planModel} · chat ${usage.chatModel}`);
      if (usage.problem) L.push(usage.problem);
      if (presenceLine()) L.push(presenceLine());
      uc.textContent = L.join("\n");
    }
  }

  // ── is the voice worth listening to? ───────────────────────────────────
  //
  // The result of the experiment, on screen, where it can contradict me. Until
  // now the creature obeyed because the prompt told it to, so its obedience was
  // evidence of nothing — I had written the conclusion in and was reading it
  // back out. These two numbers are measured the same way over the same kind of
  // interval, and whichever is lower is lower.
  //
  // Both creatures are shown, because they are separate correspondents keeping
  // separate books and may well disagree about you.
  // ── who is actually deciding ────────────────────────────────────────────
  //
  // This label was the static text "GPT is deciding · the net is the body", and
  // both halves were wrong. It kept claiming GPT after the server was pointed at
  // Google — an assertion about something the page had never checked, in a
  // project whose one rule is that claims are measured. And the small network is
  // not the body: when a plan is driving, the steering comes from drive() and the
  // network's own outputs move nothing. It is a STUDENT, being corrected against
  // the planner every frame, which is a more interesting thing to be.
  const decideLbl = document.getElementById("deciding-label");
  if (decideLbl) {
    // Order matters, and it is the order of what actually stops what. A server
    // with no key is not running a planner, however neatly it can name the model
    // it WOULD use — printing "gpt-6-astra is deciding" above "no API key set"
    // states two things that cannot both be true, and the reader has to work out
    // which one to believe.
    decideLbl.textContent = usage?.problem
      ? "nothing is deciding — the server has no working key"
      : !plannerOn
        ? "the reflex networks have the wheel · no model running"
        : usage?.planModel
          ? `${usage.planModel} is deciding · the net is learning to copy it`
          : "a language model is deciding · the net is learning to copy it";
    decideLbl.style.color = usage?.problem ? "#d08a72" : "#c47fb4";
  }

  // The planner panel says "waiting for a first plan…" until one arrives, which
  // is indistinguishable from a wait that will never end. A server that cannot
  // call anything should say so here, where somebody watching for a plan is
  // already looking.
  if (usage?.problem) {
    const pl = document.getElementById("planner");
    if (pl) pl.textContent = usage.problem;
  }

  const vc = document.getElementById("voicerec");
  if (vc) {
    const lines = [];
    for (const c of crew) {
      const r = plannerFor(c)?.voiceRecord();
      if (!r) continue;
      // Lower drift is better, so the voice wins when its number is smaller.
      const gap = r.own - r.voice;
      const verdict = Math.abs(gap) < 0.004 ? "no clear difference"
                    : gap > 0 ? "listening to you has helped"
                              : "listening to you has cost it";
      lines.push(`${c.name}: you ${r.voice >= 0 ? "+" : ""}${r.voice.toFixed(3)}/s`
               + `  ·  itself ${r.own >= 0 ? "+" : ""}${r.own.toFixed(3)}/s`
               + `  →  ${verdict}`);
    }
    const lessons = crew.flatMap((c) => {
      const l = plannerFor(c)?.lessons() ?? [];
      return l.length ? [`${c.name} has learned: ${l.join(", ")}`] : [];
    });
    vc.textContent = lines.length || lessons.length
      ? [...lines, ...lessons].join("\n")
      : "tell them to do things, and this will say whether it helped";
  }

  const rp = document.getElementById("reply");
  rp.textContent = reply || (ears.listening
    ? "say something — it will answer" : "press M to talk to it");
  rp.style.color = reply && performance.now() - replyAt < 9000 ? "#e2d4a8" : "#5f6f78";

  document.getElementById("narration").textContent =
    narrating ? (narration || "thinking…") : "press L for AI narration";
  document.getElementById("narration-from").textContent =
    narrating ? narrationFrom : "";
  const bl = document.getElementById("broke");
  if (brokeLog.length) {
    const hs = brokeLog.map((b) => b.hunger);
    const mean = hs.reduce((a, b) => a + b, 0) / hs.length;
    const min = Math.min(...hs);
    const last = brokeLog[brokeLog.length - 1];
    bl.textContent = `${brokeLog.length} broke · avg hunger ${mean.toFixed(2)}` +
      ` · earliest ${min.toFixed(2)} · last: ${last.name} at ${last.hunger.toFixed(2)}`;
    bl.style.color = mean < 0.5 ? "#d6706a" : "#c9a86f";
  } else {
    bl.textContent = "nobody has touched the Tree";
    bl.style.color = "#5f7266";
  }
  document.getElementById("gen").textContent =
    `gen ${generation} · best ${Math.round(bestFitness)} · ` +
    `now ${Math.round(c.fitness)}${c.alive ? "" : " · DEAD"}` +
    `${turbo ? " · ×8" : ""}`;
  const hearing = document.getElementById("hearing");
  const recent = performance.now() - flashAt < 2200;
  const freshStatus = performance.now() - micStatusAt < 6000;
  hearing.textContent = (ears.error && freshStatus) ? ears.error
    : ears.unsupported ? "no speech in this browser — type below instead"
    : !ears.listening ? "press M to listen"
    : recent ? `"${ears.lastWord?.said || flashMsg}" → ${flashMsg} · ${whoHeard(c)}`
    : ears.lastMiss ? `"${ears.lastMiss}" → no network signal · ${whoHeard(c)}`
    : "listening…";
  if (speaking) hearing.textContent += "  · speaking";
  hearing.style.color = recent ? "#e8c86a" : ears.listening ? "#6fc98a" : "#61735f";

  // ── what your voice is actually doing to the network ──────────────────
  //
  // The whole honesty claim about speech rests on one thing: your words arrive as
  // INPUT NEURONS, not as a command. That was asserted in the README, asserted in
  // the explainer, and nowhere visible on screen — so a viewer had to take it on
  // faith, which is the one thing this project is not supposed to ask of anybody.
  //
  // These are the 7 word channels, live. Each bar is that channel's activation
  // this frame: it spikes to 1.0 when a word is recognised, then decays with a
  // ~2s half-life, and you can watch the creature act while it is still lit. A
  // channel at zero is a word the network cannot currently hear.
  //
  // The decay is the part worth seeing. A single-frame spike would be invisible
  // to a network with no memory and the creature would have no time to act on it,
  // which is why the signal persists — and watching it fade is watching the
  // window in which your voice can still change anything.
  const sigBox = document.getElementById("signals");
  if (sigBox) {
    if (!sigRows.length) buildSignalRows(sigBox);
    const heard = ears.heard;
    let loudest = 0;
    for (let i = 0; i < heard.length; i++) loudest = Math.max(loudest, heard[i]);
    for (let i = 0; i < sigRows.length; i++) {
      const v = Math.min(1, heard[i]);
      const r = sigRows[i];
      r.bar.style.width = `${(v * 100).toFixed(0)}%`;
      // Lit channels are gold; silent ones recede rather than vanishing, so the
      // vocabulary is always legible even when nothing is arriving.
      r.bar.style.background = v > 0.02 ? "#e8c86a" : "#243029";
      r.val.textContent = v > 0.005 ? v.toFixed(2) : "–";
      r.row.style.opacity = v > 0.02 ? "1" : "0.45";
    }
    const note = document.getElementById("signals-note");
    if (note) {
      note.textContent = loudest > 0.02
        ? `arriving now — ${(loudest * 100).toFixed(0)}% strength, fading over ~2s`
        : (ears.lastMiss
            ? `"${ears.lastMiss}" reached none of the 7 channels · ${whoHeard(crew[focus])}`
            : "silent — say come, stop, eat, follow, no, good or don't");
      note.style.color = loudest > 0.02 ? "#e8c86a" : "#5f7266";
    }
  }
}

// The 7 channels, built once. Labels come from WORDS so they cannot drift out of
// step with what the network is actually wired to receive.
const sigRows = [];
function buildSignalRows(box) {
  box.innerHTML = "";
  for (const w of WORDS) {
    const row = document.createElement("div");
    row.className = "sigrow";
    const label = document.createElement("span");
    label.textContent = w;
    const track = document.createElement("span");
    track.className = "sigtrack";
    const bar = document.createElement("i");
    track.appendChild(bar);
    const val = document.createElement("span");
    val.className = "sigval";
    val.textContent = "–";
    row.append(label, track, val);
    box.appendChild(row);
    sigRows.push({ row, bar, val });
  }
}

// ── loop ─────────────────────────────────────────────────────────────────
const clock = new THREE.Clock();
const camTarget = new THREE.Vector3();
let acc = 0, frames = 0, fpsT = 0;

function tick() {
  requestAnimationFrame(tick);
  const dt = Math.min(0.05, clock.getDelta());
  lastDt = dt;
  updateWeather(dt);
  updateStones(dt);
  updateCarried();
  for (const c of crew) if (c.alive) checkFirsts(c);
  const me = crew[focus];
  // Vision before thinking: the brain must eat this frame's pixels.
  acc += dt;
  if (acc > 0.05) { acc = 0; renderVision(me); }

  // Keyboard OR touch, whichever is producing something. Added rather than
  // branched on device type: a tablet with a keyboard attached should answer to
  // both, and `Math.max` means neither can cancel the other out.
  const kFwd = (keys.KeyW || keys.ArrowUp) ? 1 : 0;
  const kTurn = ((keys.KeyD || keys.ArrowRight) ? 1 : 0)
              - ((keys.KeyA || keys.ArrowLeft) ? 1 : 0);
  const fwd  = driving ? Math.max(kFwd, mobile.forward) : 0.55;
  // Tilt is an axis, so it only takes over when the keys are idle — otherwise a
  // phone resting at a slight angle would fight every key press.
  const turn = driving ? (kTurn || mobile.turn)
                       : Math.sin(performance.now() * 0.0004) * 0.6;
  const eat  = (keys.Space || mobile.eat) ? 1 : 0;

  ears.decay(dt);
  const nowMs = performance.now();
  moveAnimals(dt, nowMs);
  // Scrolling the material offset is what sells falling water; the geometry
  // never moves.
  if (fallMat && fallMat.map) fallMat.map.offset.y -= dt * 1.6;
  if (fallMat) fallMat.opacity = 0.66 + Math.sin(nowMs * 0.004) * 0.06;

  // Turbo runs the SIMULATION faster, not the renderer — the point is to skip
  // time, and rendering every one of those steps is what makes it slow.
  const steps = turbo ? 8 : 1;
  genClock += dt * steps;
  if (genClock > GEN_SECONDS || crew.every((c) => !c.alive)) nextGeneration();

  for (const c of crew) {
    // Every creature thinks every frame, INCLUDING the one you are driving.
    // That is the point of the take-control mechanic: the panel shows what the
    // brain wanted while you did something else.
    // Hear the other one, quieter with distance.
    const other = crew.find((o) => o !== c);
    heardSaying.set(other ? other.saying : ZERO_CONCEPTS);
    if (other) {
      const d = other.group.position.distanceTo(c.group.position);
      const gain = Math.max(0, 1 - d / 30);
      for (let i = 0; i < N_CONCEPTS; i++) heardSaying[i] *= gain;
    }

    const out = feel(c, brainInput, ears.heard, heardSaying);
    // Outputs 3..10 are what this creature is emitting. Rectified: a signal is
    // something you send or do not send, not something you send negatively.
    // While you are driving, SHIFT is your hands. This is how the rule becomes
    // discoverable: walk to a stone alone, hold shift, and watch nothing happen.
    // That failure is the moment the whole feature explains itself.
    c.pushing = (c === me && driving) ? (keys.ShiftLeft || keys.ShiftRight ? 1 : 0)
                                      : Math.max(0, out[3]);
    for (let i = 0; i < N_CONCEPTS; i++) c.saying[i] = Math.max(0, out[N_ACTIONS + i]);
    const truth = groundTruth(c);
    c.thought = describe(c, ears.heard);
    c.probes.update(c.brain.aHid, truth);
    c.lexicon.observe(c.saying, conceptFacts(c, truth));
    // Who has the wheel?
    //
    // The reflex network above ran REGARDLESS and its outputs are still shown —
    // that is the whole demo. On the planned creature they are simply not the
    // ones moving the legs, so you can watch a 32-unit net and a planner want
    // different things in the same body.
    const planned = isPlanned(c) && c.alive;
    const planner = plannerFor(c);
    if (c === crew[0]) {
      const who = plannerOn
        ? `${crew.filter(isPlanned).map((x) => x.name).join(" + ") || "nobody"} (planner)`
          + (driving ? ` · you drive ${crew[focus].name}` : "")
        : "reflex nets only";
      if (who !== lastDriver) {
        lastDriver = who;
        logEvent("world", `control: ${who}`);
      }
    }
    if (planned) {
      planner.think(c);                          // throttled + gated inside
      const act = planner.drive(c, dt);
      c.pushing = act.push;
      // One-shot world actions. Attempted rather than asserted: pick_up fails
      // if nothing is in reach, which is information the planner sees next tick
      // through `carrying` rather than something to pretend succeeded.
      // Every planner decision is a lesson. The network already ran on this
      // exact frame above, so its opinion is sitting there to be corrected.
      c.wasPlanned = true;
      learnFromPlanner(c, act, planner.plan?.goal);
      if (act.act === "pick") tryPickUp(c);
      else if (act.act === "drop") tryDrop(c);
      else if (act.act === "feed") tryFeed(c);
      for (let k = 0; k < steps; k++) c.update(dt, act.forward, act.turn, 0.9);
      c.reflexWanted = out[0] > 0.25 ? "move" : out[0] < -0.1 ? "hold" : "still";
    } else {
      for (let k = 0; k < steps; k++) {
        if (c === me && driving) c.update(dt, fwd, turn, eat);
        else c.update(dt, out[0], out[1], out[2]);
      }
    }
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
