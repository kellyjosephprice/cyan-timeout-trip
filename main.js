import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

// ---------------------------------------------------------------------------
// Scene / renderer
// ---------------------------------------------------------------------------

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();

const SKY_COLOR = new THREE.Color(0xdbe7ea);
const HORIZON_COLOR = new THREE.Color(0xeef4f5);
scene.background = SKY_COLOR;
scene.fog = new THREE.Fog(HORIZON_COLOR.getHex(), 60, 1400);

const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 3000);
camera.rotation.order = 'YXZ';
const EYE_HEIGHT = 1.7;
camera.position.set(0, EYE_HEIGHT, 0);

// Bloom gives the sun disc and the sharpest specular glints on the glass
// an actual glow, instead of just being a flat bright patch -- one of
// the biggest cheap wins for making a render read as "photo" rather
// than "flat 3D".
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.3,  // strength
  0.25, // radius
  0.97  // threshold -- high on purpose: this scene is pale almost
        // everywhere (sky, fog, clouds, glass), so a lower threshold
        // caught all of that too and bloomed the whole picture into a
        // wash instead of just the sun and sharpest glints.
);
composer.addPass(bloomPass);

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  bloomPass.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------------------
// Sky dome: a gradient plus a procedural cloud band and a sun disc, all
// static (baked once, nothing here animates). Clouds are concentrated
// near the horizon and thin out toward the zenith, so looking straight
// up "toward the sky" -- the climb direction -- still stays relatively
// clear and hard to judge altitude from, while looking around gives you
// something real to get your bearings by.
// ---------------------------------------------------------------------------

const SUN_DIR = new THREE.Vector3(0.35, 0.55, -0.3).normalize();

// Cheap value-noise FBM, shared by the sky's clouds and the cloud bank
// mesh further down.
const NOISE_GLSL = `
  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    float a = hash(i);
    float b = hash(i + vec2(1.0, 0.0));
    float c = hash(i + vec2(0.0, 1.0));
    float d = hash(i + vec2(1.0, 1.0));
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(a, b, u.x) + (c - a) * u.y * (1.0 - u.x) + (d - b) * u.x * u.y;
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float amp = 0.5;
    for (int i = 0; i < 5; i++) {
      v += amp * noise(p);
      p *= 2.02;
      amp *= 0.5;
    }
    return v;
  }
`;

function makeSky() {
  const geo = new THREE.SphereGeometry(2000, 48, 32);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(0xaed4e0) },
      horizon: { value: HORIZON_COLOR },
      sunDir: { value: SUN_DIR },
    },
    vertexShader: `
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 vPos;
      uniform vec3 top;
      uniform vec3 horizon;
      uniform vec3 sunDir;

      ${NOISE_GLSL}

      void main() {
        vec3 dir = normalize(vPos);
        float h = clamp(dir.y * 1.6 + 0.15, 0.0, 1.0);
        vec3 col = mix(horizon, top, h);

        // Cloud band: hugs the horizon, clears out toward the zenith.
        // Shaded (not just a flat pale cutout) so it reads as cloud
        // form, not a blown-out white patch.
        float band = smoothstep(-0.05, 0.15, dir.y) * (1.0 - smoothstep(0.35, 0.9, dir.y));
        float denom = 0.75 + 0.5 * dir.y;
        vec2 cloudUV = dir.xz / denom * 1.6;
        float n = fbm(cloudUV);
        float shape = smoothstep(0.45, 0.78, n);
        vec3 cloudColor = mix(vec3(0.60, 0.65, 0.68), vec3(0.87, 0.89, 0.90), n);
        col = mix(col, cloudColor, shape * band * 0.85);

        // Sun: a small sharp disc plus a soft corona.
        float sunDot = dot(dir, normalize(sunDir));
        float corona = pow(max(sunDot, 0.0), 300.0) * 0.6 + pow(max(sunDot, 0.0), 12.0) * 0.1;
        float disc = smoothstep(0.9996, 0.9999, sunDot);
        vec3 sunColor = vec3(1.0, 0.95, 0.82);
        col += sunColor * corona;
        col = mix(col, sunColor, disc);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}
scene.add(makeSky());

// Soft fill light plus a warm directional sun, aimed to match the sun
// disc drawn in the sky shader above so the glass's specular highlight
// lines up with where the sun actually looks like it is.
scene.add(new THREE.HemisphereLight(0xaed4e0, 0xcfd8d2, 0.7));
const sun = new THREE.DirectionalLight(0xfff3e0, 0.6);
sun.position.copy(SUN_DIR).multiplyScalar(600);
scene.add(sun);

// A real-time (but one-time-baked, since the sky never changes) cube
// reflection, instead of a pre-filtered PMREM map -- sharper and higher
// definition, since the glass is nearly a perfect mirror.
const cubeRenderTarget = new THREE.WebGLCubeRenderTarget(2048, {
  generateMipmaps: true,
  minFilter: THREE.LinearMipmapLinearFilter,
});
const cubeCamera = new THREE.CubeCamera(1, 3000, cubeRenderTarget);
cubeCamera.update(renderer, scene);
scene.environment = cubeRenderTarget.texture;

// ---------------------------------------------------------------------------
// The building face: a finite-width strip of mirrored glass windows
// (PANE_COUNT_X panes across) that is endless only going up/down. The
// plane re-centers under the camera along Z every frame, with the
// texture's vertical offset compensating so the pattern never visibly
// jumps -- infinite height without huge geometry or float precision loss.
// Width is real and bounded (you just can't walk past its edge), but
// there's no visible wall there -- past the edge is only the sky.
// ---------------------------------------------------------------------------

const PANE_TEX_SIZE = 256;
const PANE_MULLION_PX = 10;

function makePaneTexture(size, mullion) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#cfe0e3';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = 'rgb(196, 207, 211)';
  ctx.fillRect(mullion, mullion, size - mullion * 2, size - mullion * 2);

  ctx.strokeStyle = 'rgba(35, 48, 52, 0.85)';
  ctx.lineWidth = mullion;
  ctx.strokeRect(mullion / 2, mullion / 2, size - mullion, size - mullion);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

// A normal map for the mullion frame, so the window edges catch real
// specular light as a beveled metal strip instead of just being a flat
// dark line -- this is what makes the edges read as crisp.
function makePaneNormalMap(size, mullion) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dMinX = Math.min(x, size - 1 - x);
      const dMinY = Math.min(y, size - 1 - y);
      let nx = 0, ny = 0;
      if (dMinX < mullion) {
        nx += (x < size - 1 - x ? -1 : 1) * (1 - dMinX / mullion);
      }
      if (dMinY < mullion) {
        ny += (y < size - 1 - y ? -1 : 1) * (1 - dMinY / mullion);
      }
      nx *= 0.6; ny *= 0.6;
      const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));

      const i = (y * size + x) * 4;
      img.data[i + 0] = Math.round((nx * 0.5 + 0.5) * 255);
      img.data[i + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      img.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

const PANE_COUNT_X = 16;     // finite width, in window panes
const PANE_SIZE = 4;         // world meters per pane
const FACE_WIDTH = PANE_COUNT_X * PANE_SIZE;
const HALF_WIDTH = FACE_WIDTH / 2;
const FACE_LENGTH = 2000;    // long enough to always fill the fog distance

const windowTexture = makePaneTexture(PANE_TEX_SIZE, PANE_MULLION_PX);
windowTexture.repeat.set(PANE_COUNT_X, FACE_LENGTH / PANE_SIZE);

const windowNormalMap = makePaneNormalMap(PANE_TEX_SIZE, PANE_MULLION_PX);
windowNormalMap.repeat.copy(windowTexture.repeat);

const glassMaterial = new THREE.MeshStandardMaterial({
  map: windowTexture,
  normalMap: windowNormalMap,
  // Both of these were pushed too far: near-zero roughness plus a
  // strong normal map meant the sun's reflection didn't stay a small
  // glint -- it smeared into bright streaks the whole length of every
  // mullion line that happened to catch the angle, which bloom then
  // blew out into a screen-wide white cross.
  normalScale: new THREE.Vector2(0.18, 0.18),
  metalness: 0.95,
  roughness: 0.22,
  envMapIntensity: 1.0,
});

const facePlane = new THREE.Mesh(new THREE.PlaneGeometry(FACE_WIDTH, FACE_LENGTH), glassMaterial);
facePlane.rotation.x = -Math.PI / 2;
scene.add(facePlane);

// A soft cloud bank standing in the "behind/down" direction (+Z, away
// from the autopilot's climb), at a fixed distance that always stays
// just out of reach. Rather than the endless glass just fading to a
// flat fog tint, looking back now runs into an actual textured cloud
// mass -- where the ground theoretically is, swallowed from view.
const CLOUD_WALL_DISTANCE = 450;
const cloudWallMaterial = new THREE.ShaderMaterial({
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: `
    varying vec2 vUv;
    ${NOISE_GLSL}
    void main() {
      vec2 p = vUv * vec2(5.0, 4.0);
      float n = fbm(p);
      float shape = smoothstep(0.3, 0.75, n);
      // Shaded, not a flat tint -- darker in the troughs, lighter on
      // top, so it reads as cloud form rather than a pale blown-out
      // sheet.
      vec3 col = mix(vec3(0.46, 0.51, 0.53), vec3(0.78, 0.81, 0.82), n);
      float edgeFade = smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.75, vUv.y);
      float alpha = shape * edgeFade;
      gl_FragColor = vec4(col, alpha * 0.85);
    }
  `,
});
const cloudWall = new THREE.Mesh(new THREE.PlaneGeometry(900, 500), cloudWallMaterial);
scene.add(cloudWall);

function mod1(x) {
  return x - Math.floor(x);
}

function updateInfiniteFace() {
  facePlane.position.z = camera.position.z;
  cloudWall.position.set(0, 20, camera.position.z + CLOUD_WALL_DISTANCE);
  const offsetY = mod1(-camera.position.z / PANE_SIZE);
  windowTexture.offset.y = offsetY;
  windowNormalMap.offset.y = offsetY;
}

// Periodically re-center the world origin under the camera along Z so
// that position values never grow large enough to lose float precision,
// even across many real-world hours of walking.
const RECENTER_THRESHOLD = 50000;
function maybeRecenterWorld() {
  if (Math.abs(camera.position.z) > RECENTER_THRESHOLD) {
    camera.position.z = mod1(camera.position.z / PANE_SIZE) * PANE_SIZE;
  }
}

// ---------------------------------------------------------------------------
// Movement: autopilot drifts along a fixed world axis ("toward the sky").
// Any WASD press switches to manual, relative-to-look movement, which
// stops the autopilot drift entirely -- you stand still if you let go
// of all keys, you don't coast. Space always returns to autopilot.
// Mouse look works in both modes.
// ---------------------------------------------------------------------------

const AUTOPILOT_AXIS = new THREE.Vector3(0, 0, -1);
const AUTOPILOT_SPEED = 0.55; // m/s, always real-time -- never sped up or slowed down
const MANUAL_SPEED = 3.0;     // m/s, always real-time

let mode = 'auto'; // 'auto' | 'manual'
let yaw = 0, pitch = 0;
const MOUSE_SENS = 0.0022;

const keys = { w: false, a: false, s: false, d: false };

document.addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (k in keys) {
    keys[k] = true;
    if (mode !== 'manual') setMode('manual');
  } else if (k === ' ') {
    e.preventDefault();
    setMode('auto');
  } else if (k === 't') {
    toggleTimerPopup();
  } else if (k === 'escape') {
    hideTimerPopup();
  }
});
document.addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (k in keys) keys[k] = false;
});

function setMode(next) {
  mode = next;
  document.getElementById('modeVal').textContent = mode;
}

// Bound to the canvas itself, not document.body -- the settings panel,
// gear, and timer popup are separate overlay elements, not descendants
// of the canvas, so clicking them never reaches this listener. Clicking
// the actual 3D view is the only thing that (re-)locks the pointer.
renderer.domElement.addEventListener('click', () => {
  if (document.pointerLockElement !== document.body) {
    document.body.requestPointerLock();
  }
});
document.addEventListener('pointerlockchange', () => {
  document.getElementById('hint').classList.toggle('hidden', document.pointerLockElement === document.body);
});
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== document.body) return;
  yaw -= e.movementX * MOUSE_SENS;
  pitch -= e.movementY * MOUSE_SENS;
  const limit = Math.PI / 2 - 0.02;
  pitch = Math.max(-limit, Math.min(limit, pitch));
});

const EDGE_MARGIN = 0.6;

function applyMovement(deltaSeconds) {
  camera.rotation.y = yaw;
  camera.rotation.x = pitch;

  if (deltaSeconds <= 0) return;

  if (mode === 'manual') {
    const yawQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(yawQuat);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(yawQuat);

    const move = new THREE.Vector3();
    if (keys.w) move.add(forward);
    if (keys.s) move.sub(forward);
    if (keys.d) move.add(right);
    if (keys.a) move.sub(right);
    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(MANUAL_SPEED * deltaSeconds);
      camera.position.add(move);
    }
    // no keys held: you simply stand still, autopilot stays off
  } else {
    camera.position.addScaledVector(AUTOPILOT_AXIS, AUTOPILOT_SPEED * deltaSeconds);
  }

  camera.position.x = Math.max(-HALF_WIDTH + EDGE_MARGIN, Math.min(HALF_WIDTH - EDGE_MARGIN, camera.position.x));

  updateInfiniteFace();
  maybeRecenterWorld();
}

// ---------------------------------------------------------------------------
// Sim clock. Local time -- what you experience, how you walk -- always
// moves at a plain, steady, never-crawling pace: it just mirrors the
// actual time you've spent here. The slider doesn't touch that.
//
// What it buys is how little the outside world races ahead of you: each
// step's label is the fraction of the outside world's time you actually
// get to keep pace with. Staying at true real time (no dilation at all)
// is the premium option -- it costs the most, because it means nobody
// out there has to wait on you. Letting the outside world rocket ahead
// is cheap, down to free at the bottom. That free tier doesn't show a
// rate at all -- it's labeled "priority", and its actual dilation is an
// unannounced, unpredictable number somewhere between 1/5000 and
// 1/1000000 every tick. You're never told which you're getting.
//
// This runs on a 1Hz interval rather than requestAnimationFrame, so it
// keeps advancing even while the tab is backgrounded -- which is rather
// the point of the thing.
// ---------------------------------------------------------------------------

const RATE_STEPS = [
  { label: 'real time', mult: 1, cost: 1 },
  { label: '1/2', mult: 2, cost: 1 / 2 },
  { label: '1/3', mult: 3, cost: 1 / 3 },
  { label: '1/10', mult: 10, cost: 1 / 10 },
  { label: '1/100', mult: 100, cost: 1 / 100 },
  { label: '1/1000', mult: 1000, cost: 1 / 1000 },
  { label: 'priority', cost: 0, variable: true, minMult: 5000, maxMult: 1000000 },
];

const FREE_RATE_INDEX = RATE_STEPS.findIndex((s) => s.cost === 0);

// Log-uniform so the whole 5000..1,000,000 range gets sampled evenly
// across its orders of magnitude, instead of almost always landing
// near the top.
function sampleVariableMult(step) {
  const t = Math.random();
  return step.minMult * Math.pow(step.maxMult / step.minMult, t);
}

function currentMultiplier(step) {
  return step.variable ? sampleVariableMult(step) : step.mult;
}

const state = {
  credits: 1000,
  outOfCredits: false,
  rateIndex: FREE_RATE_INDEX,
  localStartMs: Date.now(),
  localElapsedMs: 0,
  outsideStartMs: Date.now(),
  outsideElapsedMs: 0,
  timerActive: false,
  timerRemainingMs: 0,
};

function currentStep() {
  return RATE_STEPS[state.rateIndex];
}

function fmtDuration(ms) {
  let s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  const m = Math.floor(s / 60); s -= m * 60;
  const pad = (n) => String(n).padStart(2, '0');
  return d > 0 ? `${d}d ${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(h)}:${pad(m)}:${pad(s)}`;
}

function tickSimClock() {
  const deltaMs = 1000;
  state.localElapsedMs += deltaMs;

  if (state.timerActive) {
    state.timerRemainingMs -= deltaMs;
    if (state.timerRemainingMs <= 0) {
      state.timerRemainingMs = 0;
      state.timerActive = false;
      fireTimerAlarm();
    }
  }

  const step = currentStep();
  state.outsideElapsedMs += deltaMs * currentMultiplier(step);

  if (step.cost > 0 && !state.outOfCredits) {
    state.credits -= step.cost;
    if (state.credits <= 0) {
      state.credits = 0;
      state.outOfCredits = true;
      state.rateIndex = FREE_RATE_INDEX;
      rateSlider.value = FREE_RATE_INDEX;
    }
  }

  refreshPanel();
}
setInterval(tickSimClock, 1000);

function fireTimerAlarm() {
  const flash = document.getElementById('flash');
  flash.classList.remove('hidden');
  setTimeout(() => flash.classList.add('hidden'), 6000);

  if ('Notification' in window && Notification.permission === 'granted') {
    new Notification('cyan timeout trip', { body: 'your timer went off.' });
  }

  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain); gain.connect(ctx.destination);
    osc.frequency.value = 660;
    gain.gain.value = 0.0001;
    gain.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.9);
    osc.start();
    osc.stop(ctx.currentTime + 1);
  } catch (_) { /* audio isn't essential */ }
}

// ---------------------------------------------------------------------------
// UI wiring
// ---------------------------------------------------------------------------

const gear = document.getElementById('gear');
const panel = document.getElementById('panel');
gear.addEventListener('click', () => panel.classList.toggle('hidden'));

const rateSlider = document.getElementById('rateSlider');
const rateVal = document.getElementById('rateVal');
rateSlider.value = state.rateIndex;
rateSlider.addEventListener('input', () => {
  state.rateIndex = Number(rateSlider.value);
  refreshPanel();
});

const LOW_CREDITS_THRESHOLD = 50;

function refreshPanel() {
  const creditsEl = document.getElementById('creditsVal');
  creditsEl.textContent = Math.round(state.credits);
  creditsEl.classList.toggle('low', state.credits > 0 && state.credits < LOW_CREDITS_THRESHOLD);
  rateVal.textContent = currentStep().label;
  rateSlider.disabled = state.outOfCredits;
  document.getElementById('freeNotice').classList.toggle('hidden', !state.outOfCredits);

  document.getElementById('localClock').textContent =
    new Date(state.localStartMs + state.localElapsedMs).toLocaleString();
  document.getElementById('realClock').textContent =
    new Date(state.outsideStartMs + state.outsideElapsedMs).toLocaleString();

  document.getElementById('timerVal').textContent = state.timerActive
    ? fmtDuration(state.timerRemainingMs)
    : 'not set';
}
refreshPanel();

// Timer popup (T key)
const timerPopup = document.getElementById('timerPopup');
function toggleTimerPopup() { timerPopup.classList.toggle('hidden'); }
function hideTimerPopup() { timerPopup.classList.add('hidden'); }

document.getElementById('timerSet').addEventListener('click', () => {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }
  const [h, m] = document.getElementById('tTime').value.split(':').map(Number);
  const totalMs = ((h || 0) * 3600 + (m || 0) * 60) * 1000;
  state.timerActive = totalMs > 0;
  state.timerRemainingMs = totalMs;
  refreshPanel();
  hideTimerPopup();
});

// ---------------------------------------------------------------------------
// Render loop: visuals only. The sim clock above keeps running even when
// this loop is throttled or paused by a backgrounded tab.
// ---------------------------------------------------------------------------

const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  applyMovement(clock.getDelta());
  composer.render();
}
updateInfiniteFace();
animate();
