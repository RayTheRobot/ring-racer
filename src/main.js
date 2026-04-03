import * as THREE from 'three'

// ── Constants ─────────────────────────────────────────────────────────────────
const RING_SPACING   = 55      // z distance between rings
const RING_COUNT     = 14      // rings in pool
const RING_RADIUS    = 4.2     // inner radius player must pass through
const RING_TUBE      = 0.55    // thickness of torus
const BASE_SPEED     = 28      // units/sec forward speed
const MAX_SPEED_MULT = 3.5
const PLAYER_RANGE   = 5.5     // max x/y displacement from center
const TILT_SENS      = 6.5     // accelerometer sensitivity
const MOUSE_SENS     = 0.012
const MAX_LIVES      = 3
const COMBO_COLORS   = ['#f1c40f','#e67e22','#e74c3c','#9b59b6','#3498db']

// ── DOM ───────────────────────────────────────────────────────────────────────
const canvas    = document.getElementById('c')
const overlay   = document.getElementById('overlay')
const startBtn  = document.getElementById('start-btn')
const scoreEl   = document.getElementById('score-el')
const speedEl   = document.getElementById('speed-el')
const livesEl   = document.getElementById('lives-el')
const finalEl   = document.getElementById('final-score-el')
const bestEl    = document.getElementById('best-el')
const comboPop  = document.getElementById('combo-pop')
const tiltBtn   = document.getElementById('tilt-btn')

// ── State ─────────────────────────────────────────────────────────────────────
let running = false
let score = 0
let lives = MAX_LIVES
let combo = 0
let speedMult = 1
let totalDist = 0
let best = parseInt(localStorage.getItem('rr-best') || '0')
let comboTimer = null

// Player target position (smoothed)
let px = 0, py = 0       // current
let tx = 0, ty = 0       // target (from input)

// Tilt
let tiltEnabled = false
let tiltBeta = 0, tiltGamma = 0

// Mouse
let mouseX = 0, mouseY = 0
let lastMouseX = window.innerWidth / 2
let lastMouseY = window.innerHeight / 2

// ── Three.js Setup ────────────────────────────────────────────────────────────
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
renderer.setSize(window.innerWidth, window.innerHeight)
renderer.setClearColor(0x000008)
renderer.shadowMap.enabled = false

const scene = new THREE.Scene()
scene.fog = new THREE.FogExp2(0x000008, 0.018)

const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 400)
camera.position.set(0, 0, 0)

// ── Lighting ──────────────────────────────────────────────────────────────────
const ambient = new THREE.AmbientLight(0x112233, 1.2)
scene.add(ambient)
const pointLight = new THREE.PointLight(0x4488ff, 2, 80)
scene.add(pointLight)

// ── Stars ─────────────────────────────────────────────────────────────────────
function makeStars() {
  const geo = new THREE.BufferGeometry()
  const count = 1800
  const pos = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    pos[i*3]   = (Math.random() - 0.5) * 300
    pos[i*3+1] = (Math.random() - 0.5) * 300
    pos[i*3+2] = Math.random() * -380
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  const mat = new THREE.PointsMaterial({ color: 0xffffff, size: 0.22, sizeAttenuation: true })
  return new THREE.Points(geo, mat)
}
const stars = makeStars()
scene.add(stars)

// ── Speed lines ───────────────────────────────────────────────────────────────
function makeSpeedLines() {
  const geo = new THREE.BufferGeometry()
  const count = 60
  const pos = new Float32Array(count * 6) // 2 points per line
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2
    const r = 2 + Math.random() * 7
    const x = Math.cos(angle) * r
    const y = Math.sin(angle) * r
    const z = -(Math.random() * 30 + 5)
    pos[i*6]   = x; pos[i*6+1] = y; pos[i*6+2] = z
    pos[i*6+3] = x; pos[i*6+4] = y; pos[i*6+5] = z + 3.5
  }
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  const mat = new THREE.LineBasicMaterial({ color: 0x4499ff, transparent: true, opacity: 0 })
  return new THREE.LineSegments(geo, mat)
}
const speedLines = makeSpeedLines()
scene.add(speedLines)

// ── Ship ──────────────────────────────────────────────────────────────────────
const shipGroup = new THREE.Group()
scene.add(shipGroup)

// Body
const bodyGeo = new THREE.ConeGeometry(0.22, 1.1, 6)
bodyGeo.rotateX(Math.PI / 2)
const bodyMat = new THREE.MeshStandardMaterial({ color: 0xaaccff, emissive: 0x224488, metalness: 0.8, roughness: 0.2 })
const body = new THREE.Mesh(bodyGeo, bodyMat)
shipGroup.add(body)

// Wings
const wingGeo = new THREE.BoxGeometry(1.4, 0.06, 0.45)
const wingMat = new THREE.MeshStandardMaterial({ color: 0x6699cc, emissive: 0x112244, metalness: 0.9, roughness: 0.3 })
const wings = new THREE.Mesh(wingGeo, wingMat)
wings.position.z = 0.2
shipGroup.add(wings)

// Engine glow
const engineGeo = new THREE.SphereGeometry(0.18, 8, 8)
const engineMat = new THREE.MeshBasicMaterial({ color: 0x44aaff })
const engine = new THREE.Mesh(engineGeo, engineMat)
engine.position.z = 0.55
shipGroup.add(engine)

// Engine light
const engineLight = new THREE.PointLight(0x44aaff, 1.5, 5)
engineLight.position.z = 0.6
shipGroup.add(engineLight)

shipGroup.position.set(0, 0, -3.5)

// ── Rings ─────────────────────────────────────────────────────────────────────
const RING_COLORS = [
  { ring: 0xf1c40f, glow: 0xf39c12 }, // gold
  { ring: 0x00e5ff, glow: 0x0099bb }, // cyan
  { ring: 0xff4081, glow: 0xcc0055 }, // pink
  { ring: 0x69ff47, glow: 0x33cc00 }, // green
  { ring: 0xaa44ff, glow: 0x7700cc }, // purple
]

const ringPool = []
let nextRingZ = -RING_SPACING

function makeRing(z) {
  const ci = Math.floor(Math.random() * RING_COLORS.length)
  const cols = RING_COLORS[ci]

  const geo = new THREE.TorusGeometry(RING_RADIUS, RING_TUBE, 16, 64)
  const mat = new THREE.MeshStandardMaterial({
    color: cols.ring,
    emissive: cols.ring,
    emissiveIntensity: 0.7,
    metalness: 0.3,
    roughness: 0.4,
  })
  const mesh = new THREE.Mesh(geo, mat)

  // Slight random tilt for visual variety
  mesh.rotation.x = (Math.random() - 0.5) * 0.3
  mesh.rotation.y = (Math.random() - 0.5) * 0.3

  // Ring center position (slightly off-center, within player range)
  const rx = (Math.random() - 0.5) * PLAYER_RANGE * 1.1
  const ry = (Math.random() - 0.5) * PLAYER_RANGE * 0.7
  mesh.position.set(rx, ry, z)

  // Glow ring (slightly larger, transparent)
  const glowGeo = new THREE.TorusGeometry(RING_RADIUS + 0.35, RING_TUBE * 1.8, 8, 64)
  const glowMat = new THREE.MeshBasicMaterial({ color: cols.glow, transparent: true, opacity: 0.18, side: THREE.BackSide })
  const glow = new THREE.Mesh(glowGeo, glowMat)
  mesh.add(glow)

  // Point light at ring center
  const light = new THREE.PointLight(cols.ring, 1.2, 12)
  mesh.add(light)

  scene.add(mesh)
  return { mesh, passed: false, missed: false, rx, ry }
}

function initRings() {
  ringPool.length = 0
  nextRingZ = -RING_SPACING
  for (let i = 0; i < RING_COUNT; i++) {
    ringPool.push(makeRing(nextRingZ))
    nextRingZ -= RING_SPACING
  }
}

function resetRing(ring) {
  ring.passed = false
  ring.missed = false
  const ci = Math.floor(Math.random() * RING_COLORS.length)
  const cols = RING_COLORS[ci]
  ring.mesh.material.color.setHex(cols.ring)
  ring.mesh.material.emissive.setHex(cols.ring)
  ring.mesh.children[0].material.color.setHex(cols.glow)
  ring.mesh.children[1].color = new THREE.Color(cols.ring)
  ring.rx = (Math.random() - 0.5) * PLAYER_RANGE * 1.1
  ring.ry = (Math.random() - 0.5) * PLAYER_RANGE * 0.7
  ring.mesh.position.set(ring.rx, ring.ry, nextRingZ)
  ring.mesh.rotation.x = (Math.random() - 0.5) * 0.3
  ring.mesh.rotation.y = (Math.random() - 0.5) * 0.3
  ring.mesh.material.emissiveIntensity = 0.7
  ring.mesh.scale.setScalar(1)
  nextRingZ -= RING_SPACING
}

// ── Particles ─────────────────────────────────────────────────────────────────
const particlePool = []
for (let i = 0; i < 60; i++) {
  const geo = new THREE.SphereGeometry(0.08, 4, 4)
  const mat = new THREE.MeshBasicMaterial({ color: 0xf1c40f, transparent: true, opacity: 0 })
  const mesh = new THREE.Mesh(geo, mat)
  mesh.visible = false
  scene.add(mesh)
  particlePool.push({ mesh, vx: 0, vy: 0, vz: 0, life: 0 })
}

function burst(x, y, z, color) {
  let spawned = 0
  for (const p of particlePool) {
    if (p.life > 0) continue
    if (spawned >= 14) break
    p.mesh.visible = true
    p.mesh.position.set(x, y, z)
    p.mesh.material.color.setHex(color)
    p.mesh.material.opacity = 1
    const angle = Math.random() * Math.PI * 2
    const speed = 3 + Math.random() * 5
    p.vx = Math.cos(angle) * speed * (Math.random() - 0.5) * 0.8
    p.vy = Math.sin(angle) * speed
    p.vz = (Math.random() - 0.5) * speed * 0.5
    p.life = 0.7 + Math.random() * 0.4
    spawned++
  }
}

function updateParticles(dt) {
  for (const p of particlePool) {
    if (p.life <= 0) continue
    p.life -= dt
    if (p.life <= 0) { p.mesh.visible = false; continue }
    p.mesh.position.x += p.vx * dt
    p.mesh.position.y += p.vy * dt
    p.mesh.position.z += p.vz * dt
    p.mesh.material.opacity = Math.max(0, p.life / 1.1)
    p.vy -= 4 * dt // gravity
  }
}

// ── HUD helpers ───────────────────────────────────────────────────────────────
function updateLives() {
  livesEl.innerHTML = ''
  for (let i = 0; i < MAX_LIVES; i++) {
    const s = document.createElement('span')
    s.style.cssText = `font-size:18px;opacity:${i < lives ? 1 : 0.2};transition:opacity 0.3s`
    s.textContent = '✈'
    livesEl.appendChild(s)
  }
}

function showCombo(n, color) {
  clearTimeout(comboTimer)
  comboPop.textContent = n >= 5 ? `×${n} COMBO! 🔥` : `×${n} COMBO`
  comboPop.style.color = color
  comboPop.style.opacity = '1'
  comboPop.style.transform = 'translate(-50%,-50%) scale(1.15)'
  comboTimer = setTimeout(() => {
    comboPop.style.opacity = '0'
    comboPop.style.transform = 'translate(-50%,-50%) scale(1)'
  }, 900)
}

// ── Screen shake ──────────────────────────────────────────────────────────────
let shakeAmt = 0
function shake(amount) { shakeAmt = Math.max(shakeAmt, amount) }

// ── Controls ──────────────────────────────────────────────────────────────────
// Mouse
window.addEventListener('mousemove', e => {
  if (!running) return
  const dx = e.clientX - lastMouseX
  const dy = e.clientY - lastMouseY
  lastMouseX = e.clientX
  lastMouseY = e.clientY
  tx = Math.max(-PLAYER_RANGE, Math.min(PLAYER_RANGE, tx + dx * MOUSE_SENS * PLAYER_RANGE))
  ty = Math.max(-PLAYER_RANGE, Math.min(PLAYER_RANGE, ty - dy * MOUSE_SENS * PLAYER_RANGE))
})

// Keyboard
const keys = {}
window.addEventListener('keydown', e => { keys[e.code] = true })
window.addEventListener('keyup',   e => { keys[e.code] = false })

// Touch joystick
let touchStartX = null, touchStartY = null
window.addEventListener('touchstart', e => {
  if (!running) return
  touchStartX = e.touches[0].clientX
  touchStartY = e.touches[0].clientY
}, { passive: true })
window.addEventListener('touchmove', e => {
  if (!running || touchStartX === null) return
  const dx = e.touches[0].clientX - touchStartX
  const dy = e.touches[0].clientY - touchStartY
  tx = Math.max(-PLAYER_RANGE, Math.min(PLAYER_RANGE, (dx / window.innerWidth) * PLAYER_RANGE * 3.5))
  ty = Math.max(-PLAYER_RANGE, Math.min(PLAYER_RANGE, -(dy / window.innerHeight) * PLAYER_RANGE * 3.5))
}, { passive: true })

// Tilt (DeviceOrientation)
function requestTilt() {
  if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
    DeviceOrientationEvent.requestPermission()
      .then(r => { if (r === 'granted') enableTilt() })
      .catch(() => {})
  } else {
    enableTilt()
  }
}

function enableTilt() {
  window.addEventListener('deviceorientation', e => {
    tiltBeta  = e.beta  || 0   // front-back tilt (-180 to 180)
    tiltGamma = e.gamma || 0   // left-right tilt (-90 to 90)
  })
  tiltEnabled = true
  tiltBtn.style.display = 'none'
}

tiltBtn.addEventListener('click', requestTilt)

// Show tilt button on mobile if not iOS (iOS needs permission tap)
if (/Mobi|Android/i.test(navigator.userAgent)) {
  if (typeof DeviceOrientationEvent !== 'undefined' &&
      typeof DeviceOrientationEvent.requestPermission !== 'function') {
    enableTilt() // Android — no permission needed
  } else {
    tiltBtn.style.display = 'block' // iOS — needs tap
  }
}

// ── Game lifecycle ─────────────────────────────────────────────────────────────
function startGame() {
  score = 0; lives = MAX_LIVES; combo = 0; speedMult = 1; totalDist = 0
  px = 0; py = 0; tx = 0; ty = 0
  scoreEl.textContent = '0'
  speedEl.textContent = '1x'
  updateLives()

  // Clear old rings
  for (const r of ringPool) scene.remove(r.mesh)
  nextRingZ = -RING_SPACING
  initRings()

  overlay.style.display = 'none'
  running = true
  lastMouseX = window.innerWidth / 2
  lastMouseY = window.innerHeight / 2
}

function endGame() {
  running = false
  if (score > best) {
    best = score
    localStorage.setItem('rr-best', String(best))
  }
  finalEl.textContent = `SCORE: ${score}`
  finalEl.style.display = 'block'
  bestEl.textContent = `BEST: ${best}`
  bestEl.style.display = 'block'
  startBtn.textContent = 'FLY AGAIN'
  overlay.style.display = 'flex'
}

startBtn.addEventListener('click', () => {
  // iOS tilt permission on start
  if (/iPhone|iPad/i.test(navigator.userAgent) && !tiltEnabled) requestTilt()
  startGame()
})

// ── Game loop ─────────────────────────────────────────────────────────────────
let last = 0

function tick(now) {
  requestAnimationFrame(tick)
  const dt = Math.min((now - last) / 1000, 0.05)
  last = now

  if (!running) {
    renderer.render(scene, camera)
    return
  }

  // Speed ramp
  speedMult = Math.min(MAX_SPEED_MULT, 1 + totalDist / 900)
  const speed = BASE_SPEED * speedMult
  totalDist += speed * dt
  speedEl.textContent = speedMult.toFixed(1) + 'x'

  // ── Input → target position ──────────────────────────────────────────────
  if (tiltEnabled) {
    // Tilt: gamma = left/right, beta offset from ~45deg neutral
    tx = Math.max(-PLAYER_RANGE, Math.min(PLAYER_RANGE, (tiltGamma / 40) * PLAYER_RANGE * TILT_SENS * 0.18))
    ty = Math.max(-PLAYER_RANGE, Math.min(PLAYER_RANGE, -((tiltBeta - 45) / 40) * PLAYER_RANGE * TILT_SENS * 0.18))
  }

  const kSpeed = 7 * dt
  if (keys['ArrowLeft']  || keys['KeyA']) tx = Math.max(-PLAYER_RANGE, tx - kSpeed * PLAYER_RANGE)
  if (keys['ArrowRight'] || keys['KeyD']) tx = Math.min( PLAYER_RANGE, tx + kSpeed * PLAYER_RANGE)
  if (keys['ArrowUp']    || keys['KeyW']) ty = Math.min( PLAYER_RANGE, ty + kSpeed * PLAYER_RANGE)
  if (keys['ArrowDown']  || keys['KeyS']) ty = Math.max(-PLAYER_RANGE, ty - kSpeed * PLAYER_RANGE)

  // Smooth player position
  const smooth = 1 - Math.pow(0.04, dt)
  px += (tx - px) * smooth
  py += (ty - py) * smooth

  // ── Ship position & tilt ─────────────────────────────────────────────────
  shipGroup.position.x += (px - shipGroup.position.x) * (1 - Math.pow(0.02, dt))
  shipGroup.position.y += (py - shipGroup.position.y) * (1 - Math.pow(0.02, dt))
  shipGroup.rotation.z = -(tx - px) * 0.18
  shipGroup.rotation.x = (ty - py) * 0.1

  // Engine pulse
  const pulse = 0.85 + Math.sin(now * 0.006) * 0.15
  engineMat.color.setRGB(0.26 * pulse, 0.67 * pulse, 1.0 * pulse)
  engineLight.intensity = 1.4 + Math.sin(now * 0.008) * 0.4

  // Camera subtle drift
  camera.position.x += (px * 0.06 - camera.position.x) * (1 - Math.pow(0.05, dt))
  camera.position.y += (py * 0.06 - camera.position.y) * (1 - Math.pow(0.05, dt))

  // Screen shake
  if (shakeAmt > 0.01) {
    camera.position.x += (Math.random() - 0.5) * shakeAmt
    camera.position.y += (Math.random() - 0.5) * shakeAmt
    shakeAmt *= 0.8
  }

  // ── Rings ────────────────────────────────────────────────────────────────
  const camZ = camera.position.z

  for (const ring of ringPool) {
    // Spin rings slowly
    ring.mesh.rotation.z += dt * 0.4

    // Move ring toward camera (world-space: ring moves in +z as camera is static)
    ring.mesh.position.z += speed * dt

    // When ring passes the ship z plane — check collision
    const rz = ring.mesh.position.z
    if (!ring.passed && !ring.missed && rz >= -2 && rz <= 2) {
      const dx = shipGroup.position.x - ring.mesh.position.x
      const dy = shipGroup.position.y - ring.mesh.position.y
      const dist = Math.sqrt(dx * dx + dy * dy)

      if (dist < RING_RADIUS - 0.3) {
        // PASS THROUGH ✓
        ring.passed = true
        combo++
        const pts = 10 + combo * 2
        score += pts
        scoreEl.textContent = String(score)
        burst(ring.mesh.position.x, ring.mesh.position.y, 0,
          Number(ring.mesh.material.color.getHex()))
        // Flash ring white
        ring.mesh.material.emissive.setHex(0xffffff)
        ring.mesh.material.emissiveIntensity = 2
        ring.mesh.scale.setScalar(1.25)
        if (combo >= 2) showCombo(combo, COMBO_COLORS[Math.min(combo - 2, 4)])
      } else if (dist >= RING_RADIUS + 0.1) {
        // MISSED ✗
        ring.missed = true
        combo = 0
        lives--
        updateLives()
        shake(0.18)
        ring.mesh.material.emissive.setHex(0xff2200)
        ring.mesh.material.emissiveIntensity = 1.5
        if (lives <= 0) { endGame(); return }
      }
    }

    // Recycle ring when it passes camera
    if (rz > 8) resetRing(ring)

    // Fade ring material back
    ring.mesh.material.emissiveIntensity += (0.7 - ring.mesh.material.emissiveIntensity) * (1 - Math.pow(0.01, dt))
    ring.mesh.scale.x += (1 - ring.mesh.scale.x) * (1 - Math.pow(0.01, dt))
    ring.mesh.scale.y += (1 - ring.mesh.scale.y) * (1 - Math.pow(0.01, dt))
  }

  // ── Speed lines ───────────────────────────────────────────────────────────
  const lineOpacity = Math.max(0, (speedMult - 1.5) / (MAX_SPEED_MULT - 1.5)) * 0.55
  speedLines.material.opacity = lineOpacity

  // ── Particles ─────────────────────────────────────────────────────────────
  updateParticles(dt)

  // ── Stars parallax ────────────────────────────────────────────────────────
  stars.position.z += speed * dt * 0.05
  if (stars.position.z > 40) stars.position.z = 0

  renderer.render(scene, camera)
}

// ── Resize ────────────────────────────────────────────────────────────────────
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight
  camera.updateProjectionMatrix()
  renderer.setSize(window.innerWidth, window.innerHeight)
})

// Kick off
requestAnimationFrame(tick)
