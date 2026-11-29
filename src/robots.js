/* Decorative robot mascots in the page gutters, rendered as low-poly clay
   models with three.js so they match the Hive-Nav stage. Models face the
   camera and have real depth; ground vehicles use forward-only steering
   kinematics, while the quadrotor is free to strafe. The canvas ignores
   pointer events, so links and buttons underneath stay clickable. */

import {
  WebGLRenderer, Scene, PerspectiveCamera, AmbientLight, DirectionalLight,
  Group, Mesh, BoxGeometry, CylinderGeometry, SphereGeometry, CircleGeometry,
  RingGeometry, MeshStandardMaterial, MeshBasicMaterial, DoubleSide,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'

const clamp = (n, a, b) => Math.min(b, Math.max(a, n))
const TAU = Math.PI * 2

const KINDS = [
  { shape: 'quad',   tone: 'peri',   r: 17, speed: .48, turn: .05, holonomic: true },
  { shape: 'jackal', tone: 'amber',  r: 16, speed: .42, turn: .055 },
  { shape: 'husky',  tone: 'sprout', r: 18, speed: .34, turn: .04 },
  { shape: 'spot',   tone: 'clay',   r: 16, speed: .46, turn: .075 },
]

function measure() {
  const vw = innerWidth
  const vh = innerHeight
  const gutter = clamp(vw * .05, 20, 80)
  const wrap = Math.min(vw - gutter * 2, 1240)
  const bandWidth = (vw - wrap) / 2
  if (bandWidth < 62) return null
  const pad = Math.max(8, bandWidth * .16)
  return {
    vw, vh,
    dpr: Math.min(devicePixelRatio || 1, 2),
    bands: {
      left: { min: pad, max: bandWidth - pad },
      right: { min: vw - bandWidth + pad, max: vw - pad },
    },
    top: 92,
    bottom: vh - 28,
  }
}

export function createRobots(canvas, { reduced = false } = {}) {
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
  const camera = new PerspectiveCamera(2 * Math.atan(metrics.vh / 1800) * 180 / Math.PI,
                                       metrics.vw / metrics.vh, 1, 3000)
  camera.position.set(0, 0, 900)

  scene.add(new AmbientLight(0xffffff, .85))
  const key = new DirectionalLight(0xffffff, 1.55)
  key.position.set(-320, 460, 720)
  scene.add(key)
  const fill = new DirectionalLight(0xffffff, .5)
  fill.position.set(400, -220, 500)
  scene.add(fill)
  const rim = new DirectionalLight(0xffffff, .6)
  rim.position.set(80, 120, -500)
  scene.add(rim)

  const style = getComputedStyle(document.documentElement)
  const read = (name, fallback) => style.getPropertyValue(name).trim() || fallback
  const fallbacks = ['#4f46b8', '#a8431e', '#456917', '#c3455e']
  const bodyMats = ['peri', 'amber', 'sprout', 'clay'].map((tone, i) => ({
    tone: `--${tone}`, fallback: fallbacks[i],
    mat: new MeshStandardMaterial({ color: read(`--${tone}`, fallbacks[i]), roughness: .74, metalness: .04 }),
  }))
  const darkMat = new MeshStandardMaterial({ color: read('--ink', '#14231b'), roughness: .66 })
  const trimMat = new MeshStandardMaterial({ color: read('--rule-strong', '#c3bea6'), roughness: .7 })
  const signalMat = new MeshBasicMaterial({ color: read('--signal', '#c6ec4a') })
  const shadowMat = new MeshBasicMaterial({ color: read('--ink', '#14231b'), transparent: true, opacity: .12, depthWrite: false })
  const themed = [
    { tone: '--ink', fallback: '#14231b', mat: darkMat },
    { tone: '--rule-strong', fallback: '#c3bea6', mat: trimMat },
    { tone: '--signal', fallback: '#c6ec4a', mat: signalMat },
    { tone: '--ink', fallback: '#14231b', mat: shadowMat },
    ...bodyMats,
  ]

  function refreshTheme() {
    const cs = getComputedStyle(document.documentElement)
    themed.forEach((entry) => entry.mat.color.set(cs.getPropertyValue(entry.tone).trim() || entry.fallback))
  }

  /* --- geometry helpers -------------------------------------------------- */
  const mesh = (geometry, mat, x = 0, y = 0, z = 0) => {
    const m = new Mesh(geometry, mat)
    m.position.set(x, y, z)
    return m
  }
  const box = (w, h, d, mat, x = 0, y = 0, z = 0) => mesh(new BoxGeometry(w, h, d), mat, x, y, z)
  const rounded = (w, h, d, r, mat, x = 0, y = 0, z = 0) =>
    mesh(new RoundedBoxGeometry(w, h, d, 3, r), mat, x, y, z)
  const dot = (r, x = 0, y = 0, z = 0) => mesh(new SphereGeometry(r, 10, 8), signalMat, x, y, z)

  function wheel(x, y, radius = 3.3) {
    const group = new Group()
    const tyre = mesh(new CylinderGeometry(radius, radius, 2.8, 16), darkMat)
    tyre.rotation.x = Math.PI / 2
    const hub = mesh(new CylinderGeometry(radius * .42, radius * .42, 3, 12), trimMat)
    hub.rotation.x = Math.PI / 2
    const spoke = box(1, radius * 1.2, .8, trimMat, 0, 0, 2)
    group.add(tyre, hub, spoke)
    group.position.set(x, y, 0)
    return group
  }

  function build(kind) {
    const group = new Group()
    const body = bodyMats[{ quad: 0, jackal: 1, husky: 2, spot: 3 }[kind]].mat
    const parts = { rotors: [], wheels: [], legs: [] }

    if (kind === 'quad') {
      group.add(rounded(18, 9, 9, 2.5, body))
      group.add(rounded(11, 6, 3, 1.2, darkMat, 0, 0, 5))
      group.add(dot(1.6, 0, 0, 7))
      for (const x of [-10, 10]) group.add(box(2, 2, 15, darkMat, x, -6, 0))
      for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        const arm = box(12, 1.8, 1.8, darkMat, sx * 6, sy * 5)
        arm.rotation.z = Math.atan2(sy * 5, sx * 6)
        group.add(arm)
        const rotor = new Group()
        rotor.position.set(sx * 11, sy * 9, 2)
        const disc = mesh(new CylinderGeometry(4.6, 4.6, .9, 18), darkMat)
        disc.rotation.x = Math.PI / 2
        const blurMat = new MeshBasicMaterial({ color: signalMat.color, transparent: true, opacity: .32, side: DoubleSide, depthWrite: false })
        const blur = mesh(new RingGeometry(2.6, 4.7, 22), blurMat, 0, 0, 1)
        rotor.add(disc, blur)
        group.add(rotor)
        parts.rotors.push(rotor)
      }
    } else if (kind === 'jackal') {
      group.add(rounded(24, 12, 10, 2.6, body))
      group.add(rounded(9, 4, 3, 1.2, darkMat, 0, -5, 5))
      group.add(dot(1.8, 0, -5, 7))
      const lidar = mesh(new CylinderGeometry(2.6, 2.6, 2.4, 16), darkMat, 0, 8, 0)
      group.add(lidar, dot(1.4, 0, 9.5, 0))
      group.add(box(2, 5, 2, trimMat, -8, 8, -2))
      for (const [x, y] of [[-10, -6], [10, -6], [-10, 6], [10, 6]]) {
        const w = wheel(x, y, 3.2)
        group.add(w)
        parts.wheels.push(w)
      }
    } else if (kind === 'husky') {
      group.add(rounded(28, 13, 11, 2.8, body))
      group.add(rounded(11, 4, 4, 1.4, darkMat, 0, -5.5, 5.5))
      group.add(dot(2, 0, -5.5, 8))
      group.add(box(20, 2, 2, trimMat, 0, 9, -3))
      group.add(box(2, 7, 2, trimMat, -10, 6, -3))
      group.add(box(2, 7, 2, trimMat, 10, 6, -3))
      const lidar = mesh(new CylinderGeometry(2.9, 2.9, 2.6, 16), darkMat, 0, 9, 0)
      group.add(lidar, dot(1.5, 0, 10.6, 0))
      for (const x of [-11, 0, 11]) for (const y of [-7, 7]) {
        const w = wheel(x, y, 3.4)
        group.add(w)
        parts.wheels.push(w)
      }
    } else {
      group.add(rounded(20, 10, 10, 2.6, body))
      group.add(rounded(7, 8, 8, 2, body, 13, 1, 0))
      group.add(dot(1.7, 15.5, 2, 4))
      for (const x of [-8, 8]) for (const y of [-6, 6]) {
        const leg = new Group()
        leg.position.set(x, y, 0)
        leg.add(rounded(3, 8, 3, 1, darkMat, 0, -3))
        leg.add(rounded(2.6, 7, 2.6, 1, trimMat, 0, -8))
        group.add(leg)
        parts.legs.push(leg)
      }
      group.add(box(8, 2, 3, darkMat, -2, 6, 0))
    }

    const shadow = mesh(new CircleGeometry(KINDS[['quad', 'jackal', 'husky', 'spot'].indexOf(kind)].r * .78, 24), shadowMat, 0, 0, -4)
    group.add(shadow)
    scene.add(group)
    return { group, parts }
  }

  const robots = [0, 1, 2, 3, 0, 1].map((kind, i) => {
    const side = i % 2 ? 'right' : 'left'
    const band = metrics.bands[side]
    return {
      kind,
      side,
      model: build(KINDS[kind].shape),
      x: band.min + Math.random() * (band.max - band.min),
      y: metrics.top + (Math.floor(i / 2) + 1) * (metrics.bottom - metrics.top) / 4 + (Math.random() - .5) * 24,
      heading: Math.random() * TAU,
      speed: KINDS[kind].speed * (.75 + Math.random() * .4),
      vx: (Math.random() - .5) * KINDS[kind].speed,
      vy: (Math.random() - .5) * KINDS[kind].speed,
      slow: 0,
      lastHit: 0,
    }
  })

  function place(robot) {
    robot.model.group.position.set(robot.x - metrics.vw / 2, metrics.vh / 2 - robot.y, 0)
    robot.model.group.rotation.z = robot.heading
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
    const ring = mesh(new RingGeometry(4, 5.4, 24), mat, x - metrics.vw / 2, metrics.vh / 2 - y, 10)
    scene.add(ring)
    const sparks = Array.from({ length: 5 }, () => {
      const angle = Math.random() * TAU
      const speed = .5 + Math.random() * .9
      const spark = mesh(new SphereGeometry(1.4, 6, 5), signalMat, ring.position.x, ring.position.y, 11)
      scene.add(spark)
      return { mesh: spark, vx: Math.cos(angle) * speed, vy: -Math.sin(angle) * speed }
    })
    effects.push({ ring, mat, sparks, t: 0 })
  }

  function step(dt) {
    clock += dt
    for (const robot of robots) {
      if (robot === dragged) continue
      const kind = KINDS[robot.kind]
      robot.slow = Math.max(0, robot.slow - dt * .02)
      if (kind.holonomic) {
        robot.vx += (Math.random() - .5) * .022 * dt
        robot.vy += (Math.random() - .5) * .022 * dt
        const magnitude = Math.hypot(robot.vx, robot.vy)
        if (magnitude > kind.speed) { robot.vx *= kind.speed / magnitude; robot.vy *= kind.speed / magnitude }
        robot.x += robot.vx * dt
        robot.y += robot.vy * dt
        robot.heading = Math.atan2(-robot.vy, robot.vx)
      } else {
        robot.heading += (Math.random() - .5) * kind.turn * dt
        robot.speed += (Math.random() - .5) * .012 * dt
        robot.speed = clamp(robot.speed, kind.speed * .6, kind.speed * 1.25)
        const forward = robot.speed * (1 - robot.slow) * dt
        robot.x += Math.cos(robot.heading) * forward
        robot.y -= Math.sin(robot.heading) * forward
      }

      const band = metrics.bands[robot.side]
      if (robot.x < band.min) {
        robot.x = band.min
        if (kind.holonomic) robot.vx = Math.abs(robot.vx)
        else { robot.heading = Math.PI - robot.heading; robot.slow = .5 }
      }
      if (robot.x > band.max) {
        robot.x = band.max
        if (kind.holonomic) robot.vx = -Math.abs(robot.vx)
        else { robot.heading = Math.PI - robot.heading; robot.slow = .5 }
      }
      if (robot.y < metrics.top) {
        robot.y = metrics.top
        if (kind.holonomic) robot.vy = Math.abs(robot.vy)
        else { robot.heading = -robot.heading; robot.slow = .5 }
      }
      if (robot.y > metrics.bottom) {
        robot.y = metrics.bottom
        if (kind.holonomic) robot.vy = -Math.abs(robot.vy)
        else { robot.heading = -robot.heading; robot.slow = .5 }
      }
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
        effect.sparks.forEach((s) => { scene.remove(s.mesh); s.mesh.geometry.dispose() })
        scene.remove(effect.ring)
        effect.ring.geometry.dispose()
        effect.mat.dispose()
        effects.splice(i, 1)
      }
    }

    robots.forEach((robot) => {
      const parts = robot.model.parts
      const shape = KINDS[robot.kind].shape
      if (shape === 'quad') parts.rotors.forEach((rotor, j) => { rotor.rotation.z += (j % 2 ? 1 : -1) * .48 * dt })
      if (shape === 'spot') parts.legs.forEach((leg, j) => { leg.rotation.z = Math.sin(clock * 6 + j * 1.7 + robot.x * .01) * .14 })
      parts.wheels.forEach((wheel) => { wheel.rotation.z -= robot.speed * (1 - robot.slow) * dt * .12 })
    })
    robots.forEach(place)
  }

  function worldVelocity(robot) {
    if (robot === dragged) return { x: pointer.vx * .12, y: -pointer.vy * .12 }
    if (KINDS[robot.kind].holonomic) return { x: robot.vx, y: -robot.vy }
    return { x: Math.cos(robot.heading) * robot.speed * (1 - robot.slow),
             y: Math.sin(robot.heading) * robot.speed * (1 - robot.slow) }
  }

  function bounce(robot, nx, ny) {
    if (robot === dragged) return
    if (KINDS[robot.kind].holonomic) {
      const into = robot.vx * nx - robot.vy * ny
      if (into > 0) { robot.vx -= 2 * into * nx; robot.vy += 2 * into * ny }
    } else {
      const fx = Math.cos(robot.heading)
      const fy = Math.sin(robot.heading)
      const into = fx * nx + fy * ny
      if (into > 0) {
        robot.heading = Math.atan2(fy - 2 * into * ny, fx - 2 * into * nx)
        robot.speed *= .6
        robot.slow = .8
      }
    }
  }

  function collide(a, b) {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const dist = Math.hypot(dx, dy) || .01
    const sum = KINDS[a.kind].r + KINDS[b.kind].r
    if (dist >= sum) return
    const nx = dx / dist
    const ny = -dy / dist
    const push = (sum - dist) / 2
    if (a !== dragged) { a.x -= nx * push; a.y += ny * push }
    if (b !== dragged) { b.x += nx * push; b.y -= ny * push }

    const va = worldVelocity(a)
    const vb = worldVelocity(b)
    if ((vb.x - va.x) * nx + (vb.y - va.y) * ny < 0) {
      bounce(a, nx, ny)
      bounce(b, -nx, -ny)
    }

    const now = performance.now()
    if (now - a.lastHit > 420 && now - b.lastHit > 420) {
      a.lastHit = b.lastHit = now
      spawnEffect(a.x + dx / dist * KINDS[a.kind].r, a.y + dy / dist * KINDS[a.kind].r)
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
    if (!KINDS[dragged.kind].holonomic) dragged.heading = Math.atan2(-pointer.vy, pointer.vx)
  }

  function onUp(event) {
    if (!dragged) return
    event?.preventDefault()
    suppressClick = true
    setTimeout(() => { suppressClick = false }, 0)
    const side = dragged.x < innerWidth / 2 ? 'left' : 'right'
    const band = metrics.bands[side]
    const thrown = Math.hypot(pointer.vx, pointer.vy)
    dragged.side = side
    dragged.x = clamp(dragged.x, band.min, band.max)
    dragged.y = clamp(dragged.y, metrics.top, metrics.bottom)
    if (KINDS[dragged.kind].holonomic) {
      dragged.vx = clamp(pointer.vx * .16, -3.2, 3.2)
      dragged.vy = clamp(pointer.vy * .16, -3.2, 3.2)
    } else {
      dragged.heading = Math.atan2(-pointer.vy, pointer.vx)
      dragged.speed = clamp(thrown * .16, KINDS[dragged.kind].speed * .6, 1.8)
    }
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
    if (!next) { stop(); canvas.style.display = 'none'; return }
    Object.assign(metrics, next)
    renderer.setPixelRatio(metrics.dpr)
    renderer.setSize(metrics.vw, metrics.vh, false)
    camera.aspect = metrics.vw / metrics.vh
    camera.fov = 2 * Math.atan(metrics.vh / 1800) * 180 / Math.PI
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
