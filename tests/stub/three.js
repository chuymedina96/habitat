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
const obj = () => {
  const o = {
    position: vec(), rotation: vec(), scale: vec(), quaternion: vec(),
    children: [], visible: true, castShadow:false, receiveShadow:false,
    geometry: null,   // replaced below
    translate(){return o}, rotateX(){return o}, rotateY(){return o},
    computeVertexNormals(){}, dispose(){},
    attributes:{ position:{ count:4, getX:()=>0, getZ:()=>0, setY(){} } },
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
      return obj();          // unknown property -> another permissive stub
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
