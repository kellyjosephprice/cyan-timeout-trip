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
// The building face: an endless grid of mirrored glass windows.
// Rendered as a large plane that re-centers under the camera every frame,
// with the texture offset compensating so the pattern never visibly jumps.
// This keeps the illusion of infinity without ever needing huge geometry
// or losing floating point precision.
// ---------------------------------------------------------------------------

function makeWindowTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#d7e6ea';
  ctx.fillRect(0, 0, size, size);

  const cols = 8, rows = 6;
  const cw = size / cols, rh = size / rows;
  const mullion = 3;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * cw, y = r * rh;
      const shade = 0.9 + Math.sin(r * 12.9 + c * 7.3) * 0.015 + (Math.random() - 0.5) * 0.015;
      const v = Math.floor(205 * shade);
      ctx.fillStyle = `rgb(${v - 4}, ${v + 6}, ${v + 10})`;
      ctx.fillRect(x + mullion, y + mullion, cw - mullion * 2, rh - mullion * 2);

      // faint diagonal reflection streak on some panes
      if ((r + c) % 5 === 0) {
        const grad = ctx.createLinearGradient(x, y, x + cw, y + rh);
        grad.addColorStop(0, 'rgba(255,255,255,0.0)');
        grad.addColorStop(0.5, 'rgba(255,255,255,0.10)');
        grad.addColorStop(1, 'rgba(255,255,255,0.0)');
        ctx.fillStyle = grad;
        ctx.fillRect(x + mullion, y + mullion, cw - mullion * 2, rh - mullion * 2);
      }
    }
  }

  // mullions (frame lines)
  ctx.strokeStyle = 'rgba(70, 90, 95, 0.55)';
  ctx.lineWidth = mullion;
  for (let c = 0; c <= cols; c++) {
    ctx.beginPath(); ctx.moveTo(c * cw, 0); ctx.lineTo(c * cw, size); ctx.stroke();
  }
  for (let r = 0; r <= rows; r++) {
    ctx.beginPath(); ctx.moveTo(0, r * rh); ctx.lineTo(size, r * rh); ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

const TILE_SIZE = 6; // world meters per texture tile
const PLANE_SIZE = 1000;
const REPEAT = PLANE_SIZE / TILE_SIZE;

const windowTexture = makeWindowTexture();
windowTexture.repeat.set(REPEAT, REPEAT);

const glassMaterial = new THREE.MeshStandardMaterial({
  map: windowTexture,
  metalness: 0.92,
  roughness: 0.18,
  envMapIntensity: 1.3,
});

const facePlane = new THREE.Mesh(new THREE.PlaneGeometry(PLANE_SIZE, PLANE_SIZE), glassMaterial);
facePlane.rotation.x = -Math.PI / 2;
scene.add(facePlane);

function mod1(x) {
  return x - Math.floor(x);
}

function updateInfiniteFace() {
  facePlane.position.x = camera.position.x;
  facePlane.position.z = camera.position.z;
  windowTexture.offset.x = mod1(camera.position.x / TILE_SIZE);
  windowTexture.offset.y = mod1(-camera.position.z / TILE_SIZE);
}

// Periodically re-center the world origin under the camera so that
// position values never grow large enough to lose float precision,
// even across many real-world hours at high local-time multipliers.
const RECENTER_THRESHOLD = 50000;
function maybeRecenterWorld() {
  if (Math.abs(camera.position.x) > RECENTER_THRESHOLD || Math.abs(camera.position.z) > RECENTER_THRESHOLD) {
    camera.position.x = mod1(camera.position.x / TILE_SIZE) * TILE_SIZE;
    camera.position.z = mod1(camera.position.z / TILE_SIZE) * TILE_SIZE;
  }
}

// ---------------------------------------------------------------------------
// Movement: autopilot drifts along a fixed world axis ("toward the sky").
// Any WASD press switches to manual, relative-to-look movement.
// Space always returns to autopilot. Mouse look works in both modes.
// ---------------------------------------------------------------------------

const AUTOPILOT_AXIS = new THREE.Vector3(0, 0, -1);
const AUTOPILOT_SPEED = 0.55; // m/s of *local* time
const MANUAL_SPEED = 3.0;     // m/s of *local* time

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

function applyMovement(localDeltaSeconds) {
  camera.rotation.y = yaw;
  camera.rotation.x = pitch;

  if (localDeltaSeconds <= 0) return;

  if (mode === 'manual' && (keys.w || keys.a || keys.s || keys.d)) {
    const yawQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(yawQuat);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(yawQuat);

    const move = new THREE.Vector3();
    if (keys.w) move.add(forward);
    if (keys.s) move.sub(forward);
    if (keys.d) move.add(right);
    if (keys.a) move.sub(right);
    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(MANUAL_SPEED * localDeltaSeconds);
      camera.position.add(move);
    }
  } else {
    camera.position.addScaledVector(AUTOPILOT_AXIS, AUTOPILOT_SPEED * localDeltaSeconds);
  }

  updateInfiniteFace();
  maybeRecenterWorld();
}

// ---------------------------------------------------------------------------
// Sim clock: credits, local-time rate, and the timer all run on a 1Hz
// interval rather than requestAnimationFrame, so they keep advancing even
// while the tab is backgrounded -- which is rather the point of the thing.
// ---------------------------------------------------------------------------

const RATE_STEPS = [
  { label: 'real time', mult: 1, cost: 1 },
  { label: '2x', mult: 2, cost: 2 },
  { label: '3x', mult: 3, cost: 3 },
  { label: '10x', mult: 10, cost: 10 },
  { label: '100x', mult: 100, cost: 100 },
  { label: '1000x', mult: 1000, cost: 1000 },
  { label: 'priority', mult: 1000, cost: 5000 },
];

const state = {
  credits: 1000,
  freeTier: false,
  rateIndex: 0,
  localStartMs: Date.now(),
  localElapsedMs: 0,
  loadFactor: 1,
  timerActive: false,
  timerRemainingMs: 0,
};

// Slow, lazy drift representing network/compute demand. Only non-priority
// tiers feel it, and it never fully stalls things.
setInterval(() => {
  state.loadFactor = 0.55 + Math.random() * 0.45;
}, 4000);

function currentStep() {
  return RATE_STEPS[state.rateIndex];
}

function effectiveLocalRate() {
  if (state.freeTier) {
    // Congested free tier: crawling and a little unpredictable.
    return 0.04 + Math.sin(Date.now() / 5000) * 0.02 + Math.random() * 0.03;
  }
  const step = currentStep();
  const load = step.label === 'priority' ? 1 : state.loadFactor;
  return step.mult * load;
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
  const rate = effectiveLocalRate();
  const localDeltaMs = rate * 1000;

  state.localElapsedMs += localDeltaMs;

  if (!state.freeTier) {
    const step = currentStep();
    state.credits -= step.cost;
    if (state.credits <= 0) {
      state.credits = 0;
      state.freeTier = true;
    }
  }

  if (state.timerActive) {
    state.timerRemainingMs -= localDeltaMs;
    if (state.timerRemainingMs <= 0) {
      state.timerRemainingMs = 0;
      state.timerActive = false;
      fireTimerAlarm();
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
rateSlider.addEventListener('input', () => {
  state.rateIndex = Number(rateSlider.value);
  refreshPanel();
});

function refreshPanel() {
  document.getElementById('creditsVal').textContent = Math.round(state.credits);
  rateVal.textContent = currentStep().label;
  rateSlider.disabled = state.freeTier;
  document.getElementById('freeNotice').classList.toggle('hidden', !state.freeTier);

  document.getElementById('localClock').textContent =
    new Date(state.localStartMs + state.localElapsedMs).toLocaleString();
  document.getElementById('realClock').textContent = new Date().toLocaleString();

  document.getElementById('timerVal').textContent = state.timerActive
    ? fmtDuration(state.timerRemainingMs)
    : 'off';
}
refreshPanel();
setInterval(() => { document.getElementById('realClock').textContent = new Date().toLocaleString(); }, 1000);

// Timer popup (T key)
const timerPopup = document.getElementById('timerPopup');
function toggleTimerPopup() { timerPopup.classList.toggle('hidden'); }
function hideTimerPopup() { timerPopup.classList.add('hidden'); }

document.getElementById('timerSet').addEventListener('click', () => {
  if ('Notification' in window && Notification.permission === 'default') {
    Notification.requestPermission();
  }
  const h = Number(document.getElementById('tH').value) || 0;
  const m = Number(document.getElementById('tM').value) || 0;
  const s = Number(document.getElementById('tS').value) || 0;
  const totalMs = ((h * 3600) + (m * 60) + s) * 1000;
  if (totalMs > 0) {
    state.timerActive = true;
    state.timerRemainingMs = totalMs;
  } else {
    state.timerActive = false;
  }
  refreshPanel();
  hideTimerPopup();
});
document.getElementById('timerClear').addEventListener('click', () => {
  state.timerActive = false;
  state.timerRemainingMs = 0;
  refreshPanel();
});
document.getElementById('timerClose').addEventListener('click', hideTimerPopup);

// ---------------------------------------------------------------------------
// Render loop: visuals only. The sim clock above keeps running even when
// this loop is throttled or paused by a backgrounded tab.
// ---------------------------------------------------------------------------

const clock = new THREE.Clock();
function animate() {
  requestAnimationFrame(animate);
  const realDelta = clock.getDelta();
  const localDeltaSeconds = realDelta * effectiveLocalRate();
  applyMovement(localDeltaSeconds);
  renderer.render(scene, camera);
}
updateInfiniteFace();
animate();
