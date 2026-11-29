import {
  WebGLRenderer, Scene, PerspectiveCamera, AmbientLight, DirectionalLight,
  Group, Mesh, BoxGeometry, CylinderGeometry, SphereGeometry, RingGeometry,
  MeshLambertMaterial, MeshBasicMaterial, DoubleSide,
} from 'three'

/* Decorative robot mascots in the page gutters, rendered as low-poly clay
   models with three.js so they match the Hive-Nav stage. The canvas ignores
   pointer events; drags are picked up from document events so links and
   buttons underneath stay clickable. Robots are clamped to the margins,
   including after a drop, so they never sit on the copy. */

const clamp = (n, a, b) => Math.min(b, Math.max(a, n))
const TAU = Math.PI * 2

const KINDS = [
  { shape: 'quad',   tone: 'peri',   r: 15, speed: .34 },
  { shape: 'jackal', tone: 'amber',  r: 13, speed: .44 },
  { shape: 'husky',  tone: 'sprout', r: 16, speed: .28 },
  { shape: 'spot',   tone: 'clay',   r: 14, speed: .38 },
]

function measure() {
  const vw = innerWidth
  const vh = innerHeight
  const gutter = clamp(vw * .05, 20, 80)
  const wrap = Math.min(vw - gutter * 2, 1240)
  const bandWidth = (vw - wrap) / 2
  if (bandWidth < 56) return null
  const pad = Math.max(8, bandWidth * .16)
  return {
    vw,
    vh,
    dpr: Math.min(devicePixelRatio || 1, 2),
    bands: {
      left: { min: pad, max: bandWidth - pad },
      right: { min: vw - bandWidth + pad, max: vw - pad },
    },
    top: 90,
    bottom: vh - 26,
  }
}

export function createRobots(canvas, { reduced = false } = {}) {
  // The whole point of these is motion; a static 3D scene would still cost a
  // three.js download, so reduced-motion readers get the calmer page instead.
  if (reduced) return null
  const metrics = measure()
  if (!metrics) return null

  let renderer
  try {
    renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' })
  } catch { return null }

  renderer.setPixelRatio(metrics.dpr)
  renderer.setSize(metrics.vw, metrics.vh, false)
  renderer.setClearColor(0x000000, 0)

  const scene = new Scene()
  const camera = new PerspectiveCamera(fov(metrics.vh), metrics.vw / metrics.vh, 1, 3000)
  camera.position.set(0, 0, 900)
  scene.add(new AmbientLight(0xffffff, .95))
  const key = new DirectionalLight(0xffffff, 1.35)
  key.position.set(-260, 420, 620)
  scene.add(key)
  const fill = new DirectionalLight(0xffffff, .4)
  fill.position.set(320, -180, 420)
  scene.add(fill)

  function fov(height) { return 2 * Math.atan(height / 1800) * 180 / Math.PI }

  const css = getComputedStyle(document.documentElement)
  const read = (name, fallback) => css.getPropertyValue(name).trim() || fallback
  const bodyMats = ['peri', 'amber', 'sprout', 'clay'].map((tone, i) => ({
    tone: `--${tone}`,
    fallback: ['#4f46b8', '#a8431e', '#456917', '#c3455e'][i],
    mat: new MeshLambertMaterial({ color: read(`--${tone}`, ['#4f46b8', '#a8431e', '#456917', '#c3455e'][i]), flatShading: true }),
  }))
  const darkMat = new MeshLambertMaterial({ color: read('--ink', '#14231b'), flatShading: true })
  const trimMat = new MeshLambertMaterial({ color: read('--rule-strong', '#c3bea6'), flatShading: true })
  const signalMat = new MeshBasicMaterial({ color: read('--signal', '#c6ec4a') })
  const themed = [{ tone: '--ink', fallback: '#14231b', mat: darkMat },
                  { tone: '--rule-strong', fallback: '#c3bea6', mat: trimMat },
                  { tone: '--signal', fallback: '#c6ec4a', mat: signalMat }, ...bodyMats]

  function refreshTheme() {
    const style = getComputedStyle(document.documentElement)
    themed.forEach((entry) => entry.mat.color.set(style.getPropertyValue(entry.tone).trim() || entry.fallback))
  }

  const box = (w, h, d, mat, x = 0, y = 0, z = 0) => {
    const mesh = new Mesh(new BoxGeometry(w, h, d), mat)
    mesh.position.set(x, y, z)
    return mesh
  }
  const disc = (radius, mat, x, y, depth = 2.4) => {
    const mesh = new Mesh(new CylinderGeometry(radius, radius, depth, 10), mat)
    mesh.rotation.x = Math.PI / 2
    mesh.position.set(x, y, 0)
    return mesh
  }

  function build(kind) {
    const group = new Group()
    const body = bodyMats[{ quad: 0, jackal: 1, husky: 2, spot: 3 }[kind]].mat
    const parts = { rotors: [], legs: [] }

    if (kind === 'quad') {
      group.add(box(16, 8, 8, body))
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const arm = box(14, 1.8, 1.8, darkMat, sx * 6.5, sy * 5)
        arm.rotation.z = Math.atan2(sy * 5, sx * 6.5)
        group.add(arm)
        const pivot = new Group()
        pivot.position.set(sx * 12, sy * 9, 1)
        pivot.add(disc(4.6, darkMat, 0, 0))
        pivot.add(new Mesh(new SphereGeometry(1.5, 6, 5), signalMat))
        group.add(pivot)
        parts.rotors.push(pivot)
      }
      group.add(new Mesh(new SphereGeometry(2, 8, 6), signalMat))
    } else if (kind === 'jackal') {
      group.add(box(23, 11, 9, body))
      for (const [x, y] of [[-9, -5.5], [9, -5.5], [-9, 5.5], [9, 5.5]]) group.add(disc(3, darkMat, x, y, 3))
      group.add(box(9, 2.5, 6, trimMat, 0, 7))
      group.add(new Mesh(new SphereGeometry(1.8, 6, 5), signalMat))
    } else if (kind === 'husky') {
      group.add(box(27, 12, 10, body))
      for (const x of [-11, 0, 11]) for (const y of [-6.5, 6.5]) group.add(disc(3.2, darkMat, x, y, 3))
      group.add(box(11, 2.5, 7, trimMat, 0, 8))
      group.add(new Mesh(new SphereGeometry(1.9, 6, 5), signalMat))
    } else {
      group.add(box(19, 9, 9, body))
      group.add(box(6, 7, 7, body, 12, 1))
      for (const x of [-7, 7]) for (const y of [-6, 6]) {
        const leg = box(3, 9, 3, darkMat, x, y - 2)
        group.add(leg)
        parts.legs.push(leg)
      }
      group.add(new Mesh(new SphereGeometry(1.7, 6, 5), signalMat))
    }

    group.rotation.x = -.32
    scene.add(group)
    return { group, parts }
  }

  const models = KINDS.map((kind) => build(kind.shape))
  const robots = [0, 1, 2, 3, 0, 1].map((kind, i) => {
    const side = i % 2 ? 'right' : 'left'
    const band = metrics.bands[side]
    const lane = Math.floor(i / 2)
    return {
      kind,
      side,
      model: models[kind],
      x: band.min + Math.random() * (band.max - band.min),
      y: metrics.top + (lane + 1) * (metrics.bottom - metrics.top) / 4 + (Math.random() - .5) * 30,
      vx: (Math.random() - .5) * KINDS[kind].speed,
      vy: (Math.random() - .5) * KINDS[kind].speed,
      angle: 0,
      lastHit: 0,
    }
  })

  function place(robot) {
    robot.model.group.position.set(robot.x - metrics.vw / 2, metrics.vh / 2 - robot.y, 0)
  }

  const effects = []
  let dragged = null
  let suppressClick = false
  let pointer = { x: 0, y: 0, vx: 0, vy: 0 }
  let raf = 0
  let running = false
  let last = 0
  let clock = 0

  function spawnEffect(x, y) {
    const mat = new MeshBasicMaterial({ color: signalMat.color, transparent: true, opacity: 1, side: DoubleSide, depthWrite: false })
    const ring = new Mesh(new RingGeometry(4, 5.4, 24), mat)
    ring.position.set(x - metrics.vw / 2, metrics.vh / 2 - y, 8)
    scene.add(ring)
    const sparks = Array.from({ length: 5 }, () => {
      const angle = Math.random() * TAU
      const speed = .5 + Math.random() * .9
      const spark = new Mesh(new SphereGeometry(1.3, 5, 4), signalMat)
      spark.position.copy(ring.position)
      scene.add(spark)
      return { mesh: spark, vx: Math.cos(angle) * speed, vy: -Math.sin(angle) * speed }
    })
    effects.push({ ring, mat, sparks, t: 0 })
  }

  function step(dt) {
    clock += dt
    for (const robot of robots) {
      if (robot === dragged) continue
      robot.vx += (Math.random() - .5) * .022 * dt
      robot.vy += (Math.random() - .5) * .022 * dt
      const max = KINDS[robot.kind].speed
      const speed = Math.hypot(robot.vx, robot.vy)
      if (speed > max) { robot.vx *= max / speed; robot.vy *= max / speed }
      robot.x += robot.vx * dt
      robot.y += robot.vy * dt
      const band = metrics.bands[robot.side]
      if (robot.x < band.min) { robot.x = band.min; robot.vx = Math.abs(robot.vx) }
      if (robot.x > band.max) { robot.x = band.max; robot.vx = -Math.abs(robot.vx) }
      if (robot.y < metrics.top) { robot.y = metrics.top; robot.vy = Math.abs(robot.vy) }
      if (robot.y > metrics.bottom) { robot.y = metrics.bottom; robot.vy = -Math.abs(robot.vy) }
      robot.angle = Math.atan2(robot.vy, robot.vx)
    }

    for (let i = 0; i < robots.length; i++) {
      for (let j = i + 1; j < robots.length; j++) collide(robots[i], robots[j])
    }

    for (let i = effects.length - 1; i >= 0; i--) {
      const effect = effects[i]
      effect.t += dt
      effect.ring.scale.setScalar(1 + effect.t * .85)
      effect.mat.opacity = Math.max(0, 1 - effect.t / 26)
      effect.sparks.forEach((spark) => {
        spark.mesh.position.x += spark.vx * dt
        spark.mesh.position.y += spark.vy * dt
      })
      if (effect.t >= 26) {
        effect.sparks.forEach((spark) => { scene.remove(spark.mesh); spark.mesh.geometry.dispose() })
        scene.remove(effect.ring)
        effect.ring.geometry.dispose()
        effect.mat.dispose()
        effects.splice(i, 1)
      }
    }

    KINDS.forEach((kind, i) => {
      const parts = models[i].parts
      if (kind.shape === 'quad') parts.rotors.forEach((rotor, j) => { rotor.rotation.z += (j % 2 ? 1 : -1) * .5 * dt })
      if (kind.shape === 'spot') parts.legs.forEach((leg, j) => { leg.rotation.z = Math.sin(clock * 7 + j) * .13 })
    })
    robots.forEach(place)
  }

  function collide(a, b) {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const dist = Math.hypot(dx, dy) || .01
    const sum = KINDS[a.kind].r + KINDS[b.kind].r
    if (dist >= sum) return
    const nx = dx / dist
    const ny = dy / dist
    const push = (sum - dist) / 2
    if (a !== dragged) { a.x -= nx * push; a.y -= ny * push }
    if (b !== dragged) { b.x += nx * push; b.y += ny * push }

    const avx = a === dragged ? pointer.vx * .12 : a.vx
    const avy = a === dragged ? pointer.vy * .12 : a.vy
    const bvx = b === dragged ? pointer.vx * .12 : b.vx
    const bvy = b === dragged ? pointer.vy * .12 : b.vy
    const approach = (bvx - avx) * nx + (bvy - avy) * ny
    if (approach < 0) {
      const impulse = -(1 + .82) * approach / 2
      if (a !== dragged) { a.vx -= impulse * nx; a.vy -= impulse * ny }
      if (b !== dragged) { b.vx += impulse * nx; b.vy += impulse * ny }
    }

    const now = performance.now()
    if (now - a.lastHit > 420 && now - b.lastHit > 420) {
      a.lastHit = b.lastHit = now
      spawnEffect(a.x + nx * KINDS[a.kind].r, a.y + ny * KINDS[a.kind].r)
    }
  }

  function pick(x, y) {
    for (let i = robots.length - 1; i >= 0; i--) {
      if (Math.hypot(robots[i].x - x, robots[i].y - y) <= KINDS[robots[i].kind].r + 10) return robots[i]
    }
    return null
  }

  function onDown(event) {
    if (event.button !== 0 || event.target.closest('button, a, input, select, summary, dialog')) return
    const hit = pick(event.clientX, event.clientY)
    if (!hit) return
    event.preventDefault()
    dragged = hit
    hit.vx = hit.vy = 0
    pointer = { x: event.clientX, y: event.clientY, vx: 0, vy: 0 }
    document.body.style.cursor = 'grabbing'
    document.body.style.userSelect = 'none'
    addEventListener('pointermove', onMove)
    addEventListener('pointerup', onUp)
    addEventListener('pointercancel', onUp)
  }

  function onMove(event) {
    pointer.vx = event.clientX - pointer.x
    pointer.vy = event.clientY - pointer.y
    pointer.x = event.clientX
    pointer.y = event.clientY
    if (!dragged) return
    dragged.x = pointer.x
    dragged.y = pointer.y
    dragged.angle = Math.atan2(pointer.vy, pointer.vx)
  }

  function onUp(event) {
    if (!dragged) return
    event?.preventDefault()
    suppressClick = true
    setTimeout(() => { suppressClick = false }, 0)
    const side = dragged.x < innerWidth / 2 ? 'left' : 'right'
    const band = metrics.bands[side]
    dragged.side = side
    dragged.x = clamp(dragged.x, band.min, band.max)
    dragged.y = clamp(dragged.y, metrics.top, metrics.bottom)
    dragged.vx = clamp(pointer.vx * .16, -3.2, 3.2)
    dragged.vy = clamp(pointer.vy * .16, -3.2, 3.2)
    dragged = null
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    removeEventListener('pointermove', onMove)
    removeEventListener('pointerup', onUp)
    removeEventListener('pointercancel', onUp)
  }

  function onHover(event) {
    if (dragged) return
    document.body.style.cursor = pick(event.clientX, event.clientY) ? 'grab' : ''
  }

  function onClick(event) {
    if (!suppressClick) return
    event.preventDefault()
    event.stopPropagation()
  }

  function frame(now) {
    if (!running) return
    const dt = Math.min((now - last) / 16.67, 2)
    last = now
    step(dt)
    renderer.render(scene, camera)
    raf = requestAnimationFrame(frame)
  }

  function start() {
    if (running || document.hidden) return
    running = true
    last = performance.now()
    raf = requestAnimationFrame(frame)
  }

  function stop() {
    running = false
    cancelAnimationFrame(raf)
  }

  function onResize() {
    const next = measure()
    if (!next) {
      stop()
      canvas.style.display = 'none'
      return
    }
    Object.assign(metrics, next)
    renderer.setPixelRatio(metrics.dpr)
    renderer.setSize(metrics.vw, metrics.vh, false)
    camera.aspect = metrics.vw / metrics.vh
    camera.fov = fov(metrics.vh)
    camera.updateProjectionMatrix()
    canvas.style.display = 'block'
    robots.forEach((robot) => {
      const band = metrics.bands[robot.side]
      robot.x = clamp(robot.x, band.min, band.max)
      robot.y = clamp(robot.y, metrics.top, metrics.bottom)
      place(robot)
    })
    renderer.render(scene, camera)
    start()
  }

  canvas.style.display = 'block'
  robots.forEach(place)
  document.addEventListener('pointerdown', onDown)
  document.addEventListener('pointermove', onHover, { passive: true })
  document.addEventListener('click', onClick, true)
  addEventListener('resize', onResize)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
    else if (canvas.style.display !== 'none') start()
  })
  start()

  return { refreshTheme, start, stop }
}
