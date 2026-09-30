// Browser globals the module touches at load time.
const el = () => ({
  getContext: () => ({
    createImageData: () => ({ data: new Uint8ClampedArray(4) }),
    putImageData(){}, clearRect(){}, beginPath(){}, arc(){}, fill(){}, stroke(){},
    moveTo(){}, bezierCurveTo(){}, fillRect(){}, fillText(){}, scale(){},
    createLinearGradient: () => ({ addColorStop(){} }),
    // Added when the net canvas became responsive: sizing the backing store and
    // then applying a devicePixelRatio transform is the only correct order, and
    // the stub had no setTransform to apply.
    setTransform(){}, resetTransform(){}, save(){}, restore(){}, translate(){},
    closePath(){}, lineTo(){}, quadraticCurveTo(){}, measureText: () => ({ width: 0 }),
    set fillStyle(v){}, set strokeStyle(v){}, set lineWidth(v){},
    set font(v){}, set textAlign(v){},
  }),
  appendChild(){}, append(){}, prepend(){}, remove(){},
  addEventListener(){}, removeEventListener(){},
  // A full classList: the explainer opens itself on a first visit, and
  // localStorage is empty here, so add/contains run on every test pass.
  classList:{ toggle(){}, add(){}, remove(){}, contains: () => false },
  setAttribute(){}, getAttribute: () => null, scrollTop:0, dataset:{},
  focus(){}, offsetHeight:100, tabIndex:-1,
  hidden:false, offsetWidth:560, clientWidth:560, clientHeight:176,
  style:{}, textContent:"", innerHTML:"", children:[],
  querySelector: () => el(), querySelectorAll: () => [], width:0, height:0,
});
// No matchMedia, so isTouch() is false and the mobile controls stay inert here —
// which is the desktop path and the one this test is about.
globalThis.screen = { orientation: { angle: 0 } };
globalThis.location = { search: "", href: "http://localhost/", protocol: "http:",
                        hostname: "localhost" };
globalThis.sessionStorage = { getItem: () => null, setItem(){}, removeItem(){} };
globalThis.window = { innerWidth:1440, innerHeight:900, devicePixelRatio:2,
  speechSynthesis:{ speak(){}, cancel(){}, speaking:false },
  addEventListener(){}, location:{} };
globalThis.document = { body: el(), head: el(), createElement: () => el(),
  getElementById: () => el(), querySelector: () => el(),
  addEventListener(){}, hidden:false };
Object.defineProperty(globalThis, "navigator", {
  value: { language: "en-US" }, configurable: true });
Object.defineProperty(globalThis, "performance", {
  value: { now: () => 0 }, configurable: true });
globalThis.requestAnimationFrame = () => 0;
globalThis.addEventListener = () => {};
globalThis.devicePixelRatio = 2;
globalThis.localStorage = { getItem: () => null, setItem(){}, removeItem(){} };
globalThis.fetch = async () => ({ json: async () => ({}) });
globalThis.SpeechSynthesisUtterance = function(){};

try {
  await import("./eden.js");
  console.log("  ✓ MODULE EVALUATED — no load-time error");
} catch (e) {
  console.log("  ✗ RUNTIME ERROR AT LOAD:\n");
  console.log("    " + e.message);
  const line = (e.stack || "").split("\n").find(l => l.includes("eden.js"));
  if (line) console.log("    " + line.trim());
  process.exitCode = 1;
}
