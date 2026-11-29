import * as THREE from 'three';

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

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ---------------------------------------------------------------------------
// Featureless sky dome (no texture, just a vertical gradient) + matching fog
// so there is nothing in the distance to judge altitude or progress by.
// ---------------------------------------------------------------------------

function makeSky() {
  const geo = new THREE.SphereGeometry(2000, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color(0xaed4e0) },
      horizon: { value: HORIZON_COLOR },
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
      void main() {
        float h = clamp(normalize(vPos).y * 1.6 + 0.15, 0.0, 1.0);
        gl_FragColor = vec4(mix(horizon, top, h), 1.0);
      }
    `,
  });
  return new THREE.Mesh(geo, mat);
}
scene.add(makeSky());

// Soft, flat light -- an overcast, featureless day. No hard shadows.
scene.add(new THREE.HemisphereLight(0xaed4e0, 0xcfd8d2, 0.9));
const sun = new THREE.DirectionalLight(0xffffff, 0.35);
sun.position.set(200, 400, -100);
scene.add(sun);

// A simple environment map (rendered from the sky dome) so the glass has
// something believable to reflect.
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(scene, 0.02).texture;

// ---------------------------------------------------------------------------
// The building face: a finite-width strip of mirrored glass windows
// (PANE_COUNT_X panes across) that is endless only going up/down. The
// plane re-centers under the camera along Z every frame, with the
// texture's vertical offset compensating so the pattern never visibly
// jumps -- infinite height without huge geometry or float precision loss.
// Width is real and bounded (you just can't walk past its edge), but
// there's no visible wall there -- past the edge is only the sky.
// ---------------------------------------------------------------------------

function makePaneTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const mullion = 5;

  ctx.fillStyle = '#d7e6ea';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = 'rgb(201, 211, 216)';
  ctx.fillRect(mullion, mullion, size - mullion * 2, size - mullion * 2);

  const grad = ctx.createLinearGradient(0, 0, size, size);
  grad.addColorStop(0, 'rgba(255,255,255,0.0)');
  grad.addColorStop(0.5, 'rgba(255,255,255,0.12)');
  grad.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(mullion, mullion, size - mullion * 2, size - mullion * 2);

  ctx.strokeStyle = 'rgba(70, 90, 95, 0.6)';
  ctx.lineWidth = mullion;
  ctx.strokeRect(mullion / 2, mullion / 2, size - mullion, size - mullion);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

const PANE_COUNT_X = 16;     // finite width, in window panes
const PANE_SIZE = 4;         // world meters per pane
const FACE_WIDTH = PANE_COUNT_X * PANE_SIZE;
const HALF_WIDTH = FACE_WIDTH / 2;
const FACE_LENGTH = 2000;    // long enough to always fill the fog distance

const windowTexture = makePaneTexture();
windowTexture.repeat.set(PANE_COUNT_X, FACE_LENGTH / PANE_SIZE);

const glassMaterial = new THREE.MeshStandardMaterial({
  map: windowTexture,
  metalness: 0.92,
  roughness: 0.18,
  envMapIntensity: 1.3,
});

const facePlane = new THREE.Mesh(new THREE.PlaneGeometry(FACE_WIDTH, FACE_LENGTH), glassMaterial);
facePlane.rotation.x = -Math.PI / 2;
scene.add(facePlane);

function mod1(x) {
  return x - Math.floor(x);
}

function updateInfiniteFace() {
  facePlane.position.z = camera.position.z;
  windowTexture.offset.y = mod1(-camera.position.z / PANE_SIZE);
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

document.body.addEventListener('click', () => {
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
  renderer.render(scene, camera);
}
updateInfiniteFace();
animate();
