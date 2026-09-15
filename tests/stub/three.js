// Minimal stand-in for three.js. Every constructor returns a permissive object
// so module-level code can run; the point is to surface TDZ errors, undefined
// references and ordering bugs, not to render anything.
const vec = () => ({
  x:0, y:0, z:0,
  set(){return this}, setScalar(){return this}, copy(){return this},
  add(){return this}, addScaledVector(){return this}, setY(){return this},
  lerp(){return this}, distanceTo(){return 5}, getWorldPosition(){return this},
  getWorldQuaternion(){return this}, normalize(){return this}, clone(){return this},
});
// Callable AND traversable: usable as fn(), fn.x, fn.x().y — whatever the code
// under test happens to reach for.
const anyStub = () => new Proxy(function () {}, {
  apply: () => obj(),
  construct: () => obj(),
  get: (t, p) => {
    // Arithmetic on a stub must not explode. Plenty of render code does
    // `mat.map.offset.y -= dt`, and a stub that cannot coerce to a number
    // fails with "Cannot convert object to primitive value" — which looks
    // exactly like a real bug and is not one.
    if (p === Symbol.toPrimitive) return () => 0;
    if (p === "valueOf") return () => 0;
    if (p === "toString") return () => "";
    if (typeof p === "symbol") return undefined;
    if (p === "array") return new Float32Array(16);
    return anyStub();
  },
  set: () => true,
});

const obj = () => {
  const o = {
    position: vec(), rotation: vec(), scale: vec(), quaternion: vec(),
    children: [], visible: true, castShadow:false, receiveShadow:false,
    geometry: null,   // replaced below
    translate(){return o}, rotateX(){return o}, rotateY(){return o},
    computeVertexNormals(){}, dispose(){},
    // `array` is real so code that walks vertex positions (the rain fall loop)
    // runs for real against it instead of tripping over undefined.
    attributes:{ position:{ count:4, array:new Float32Array(48),
                            getX:()=>0, getZ:()=>0, setY(){}, needsUpdate:false } },
    material: {},
    add(){return o}, traverse(f){f(o)}, lookAt(){}, rotateY(){},
    updateMatrix(){}, setMatrixAt(){}, updateProjectionMatrix(){},
    getPoint(){return vec()}, setSize(){}, setPixelRatio(){}, render(){},
    setRenderTarget(){}, readRenderTargetPixels(){}, getDelta(){return 0.016},
    getFps(){return 60}, domElement: { addEventListener(){}, requestPointerLock(){} },
    shadow:{ mapSize:{set(){}}, camera:{} }, matrix:{},
  };
  o.geometry = o;
  return new Proxy(o, {
    get(t, p) {
      if (p in t) return t[p];
      if (typeof p === "symbol") return undefined;
      // Unknown property -> something that works whether it is read, called, or
      // read THROUGH. Returning a plain object meant geometry.setAttribute()
      // existed but was not callable, so adding rain broke the smoke test with
      // "setAttribute is not a function" — a stub gap, not a real bug. A
      // callable stub covers both shapes and stops this recurring for the next
      // three.js API nobody anticipated.
      return anyStub();
    },
    set() { return true; },
  });
};
const K = new Proxy(function(){}, {
  construct: () => obj(),      // every constructor yields a permissive stub
  apply: () => obj(),
  get: (t, p) => {
    if (p === "Color") return function(){ return { set(){} }; };
    if (p === "Vector3") return function(){ return vec(); };
    if (p === "Quaternion") return function(){ return vec(); };
    if (p === "Object3D") return function(){ return obj(); };
    if (p === "Fog") return function(){ return {}; };
    if (typeof p === "string" && /^[A-Z]/.test(p)) {
      // Constants like BackSide, PCFSoftShadowMap, ACESFilmicToneMapping.
      if (/^(BackSide|FrontSide|DoubleSide|PCF|ACES|SRGB|Linear|Nearest|RGBA)/.test(p)) return 1;
      return K;
    }
    return K;
  },
});
export default K;
export const Scene = K, PerspectiveCamera = K, WebGLRenderer = K;
