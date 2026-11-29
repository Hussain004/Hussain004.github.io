/* Decorative robot mascots that roam the empty page gutters.
   The canvas ignores pointer events; drags are picked up from document events
   so links and buttons underneath stay fully clickable. Robots are clamped to
   the margins, including after a drop, so they never sit on top of the copy. */

const clamp = (n, a, b) => Math.min(b, Math.max(a, n))
const TAU = Math.PI * 2

const KINDS = [
  { shape: 'quad',   tone: 'peri',   r: 15, speed: .34 },
  { shape: 'jackal', tone: 'amber',  r: 13, speed: .44 },
  { shape: 'husky',  tone: 'sprout', r: 16, speed: .28 },
  { shape: 'spot',   tone: 'clay',   r: 14, speed: .38 },
]

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

export function createRobots(canvas, { reduced = false } = {}) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  let palette = {}
  let bounds = null
  let robots = []
  let effects = []
  let raf = 0
  let running = false
  let last = 0
  let clock = 0
  let dragged = null
  let suppressClick = false
  let pointer = { x: 0, y: 0, vx: 0, vy: 0 }

  function readPalette() {
    const cs = getComputedStyle(document.documentElement)
    const v = (name, fallback) => cs.getPropertyValue(name).trim() || fallback
    palette = {
      ink: v('--ink', '#14231b'),
      peri: v('--peri', '#4f46b8'),
      amber: v('--amber', '#a8431e'),
      sprout: v('--sprout', '#456917'),
      clay: v('--clay', '#c3455e'),
      signal: v('--signal', '#c6ec4a'),
    }
    if (reduced) draw()
  }

  function layout() {
    const vw = innerWidth
    const vh = innerHeight
    const dpr = Math.min(devicePixelRatio || 1, 2)
    canvas.width = Math.round(vw * dpr)
    canvas.height = Math.round(vh * dpr)
    canvas.style.width = `${vw}px`
    canvas.style.height = `${vh}px`
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)

    // Mirror .wrap: clamp(1.25rem, 5vw, 5rem) gutters, capped at 1240px.
    const gutter = clamp(vw * .05, 20, 80)
    const wrap = Math.min(vw - gutter * 2, 1240)
    const bandWidth = (vw - wrap) / 2
    if (bandWidth < 56) {
      bounds = null
      canvas.style.display = 'none'
      stop()
      return
    }
    canvas.style.display = 'block'
    const pad = Math.max(8, bandWidth * .16)
    bounds = {
      left: { min: pad, max: bandWidth - pad },
      right: { min: vw - bandWidth + pad, max: vw - pad },
      top: 90,
      bottom: vh - 26,
    }
    if (bounds.bottom <= bounds.top) { bounds = null; stop(); return }

    if (!robots.length) seed()
    else robots.forEach((robot) => {
      const band = bounds[robot.side]
      robot.x = clamp(robot.x, band.min, band.max)
      robot.y = clamp(robot.y, bounds.top, bounds.bottom)
    })
    if (reduced) draw()
  }

  function seed() {
    const order = [0, 1, 2, 3, 0, 1]
    robots = order.map((kind, i) => {
      const side = i % 2 ? 'right' : 'left'
      const band = bounds[side]
      const lane = Math.floor(i / 2)
      return {
        kind,
        side,
        x: band.min + Math.random() * (band.max - band.min),
        y: bounds.top + (lane + 1) * (bounds.bottom - bounds.top) / 4 + (Math.random() - .5) * 30,
        vx: (Math.random() - .5) * KINDS[kind].speed,
        vy: (Math.random() - .5) * KINDS[kind].speed,
        angle: 0,
        lastHit: 0,
      }
    })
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

      const band = bounds[robot.side]
      if (robot.x < band.min) { robot.x = band.min; robot.vx = Math.abs(robot.vx) }
      if (robot.x > band.max) { robot.x = band.max; robot.vx = -Math.abs(robot.vx) }
      if (robot.y < bounds.top) { robot.y = bounds.top; robot.vy = Math.abs(robot.vy) }
      if (robot.y > bounds.bottom) { robot.y = bounds.bottom; robot.vy = -Math.abs(robot.vy) }
      robot.angle = Math.atan2(robot.vy, robot.vx)
    }

    for (let i = 0; i < robots.length; i++) {
      for (let j = i + 1; j < robots.length; j++) {
        collide(robots[i], robots[j])
      }
    }
    effects.forEach((e) => { e.t += dt })
    effects = effects.filter((e) => e.t < 26)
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
      const particles = Array.from({ length: 6 }, () => {
        const angle = Math.random() * TAU
        const speed = .45 + Math.random() * .85
        return { x: Math.cos(angle) * speed, y: Math.sin(angle) * speed, warm: Math.random() > .6 }
      })
      effects.push({ x: a.x + nx * KINDS[a.kind].r, y: a.y + ny * KINDS[a.kind].r, t: 0, particles })
    }
  }

  function drawRobot(robot) {
    const kind = KINDS[robot.kind]
    const colour = palette[kind.tone]

    ctx.globalAlpha = .13
    ctx.fillStyle = palette.ink
    ctx.beginPath()
    ctx.ellipse(robot.x, robot.y + kind.r * .72, kind.r * .82, kind.r * .26, 0, 0, TAU)
    ctx.fill()
    ctx.globalAlpha = 1

    ctx.save()
    ctx.translate(robot.x, robot.y)
    if (kind.shape !== 'quad') ctx.rotate(robot.angle)
    ctx.lineWidth = 1.2
    ctx.strokeStyle = palette.ink
    ctx.fillStyle = colour

    if (kind.shape === 'quad') {
      ctx.beginPath()
      ctx.moveTo(-10, -10); ctx.lineTo(10, 10)
      ctx.moveTo(10, -10); ctx.lineTo(-10, 10)
      ctx.stroke()
      for (const [x, y] of [[-10, -10], [10, -10], [-10, 10], [10, 10]]) {
        ctx.beginPath(); ctx.arc(x, y, 5, 0, TAU); ctx.stroke()
        const blade = Math.sin(clock * 9 + x + y) * 1.8
        ctx.beginPath(); ctx.moveTo(x - 3, y + blade); ctx.lineTo(x + 3, y + blade); ctx.stroke()
      }
      roundRect(ctx, -7, -5, 14, 10, 4); ctx.fill(); ctx.stroke()
    } else if (kind.shape === 'jackal') {
      ctx.fillStyle = palette.ink
      for (const [x, y] of [[-9, -5], [9, -5], [-9, 5], [9, 5]]) {
        ctx.beginPath(); ctx.ellipse(x, y, 2.7, 1.9, 0, 0, TAU); ctx.fill()
      }
      ctx.fillStyle = colour
      roundRect(ctx, -12, -6, 24, 12, 4); ctx.fill(); ctx.stroke()
    } else if (kind.shape === 'husky') {
      ctx.fillStyle = palette.ink
      for (const [x, y] of [[-11, -6], [0, -6], [11, -6], [-11, 6], [0, 6], [11, 6]]) {
        ctx.beginPath(); ctx.ellipse(x, y, 2.5, 2.1, 0, 0, TAU); ctx.fill()
      }
      ctx.fillStyle = colour
      roundRect(ctx, -15, -7, 30, 14, 5); ctx.fill(); ctx.stroke()
      roundRect(ctx, -5, -9, 10, 3, 1.5); ctx.fill(); ctx.stroke()
    } else {
      const gait = Math.sin(clock * 7) * 2
      ctx.lineWidth = 2
      for (const [x, dir] of [[-8, -1], [8, 1]]) {
        ctx.beginPath()
        ctx.moveTo(x, -4); ctx.lineTo(x + dir * 3, 2 + gait * dir)
        ctx.moveTo(x, 4); ctx.lineTo(x + dir * 3, 10 - gait * dir)
        ctx.stroke()
      }
      ctx.lineWidth = 1.2
      roundRect(ctx, -11, -6, 22, 12, 4); ctx.fill(); ctx.stroke()
      roundRect(ctx, 9, -4, 6, 8, 2); ctx.fill(); ctx.stroke()
    }

    ctx.fillStyle = palette.signal
    ctx.beginPath(); ctx.arc(0, 0, 2.1, 0, TAU); ctx.fill()
    ctx.restore()
  }

  function draw() {
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    if (!bounds) return
    for (const e of effects) {
      const alpha = 1 - e.t / 26
      ctx.globalAlpha = alpha
      ctx.strokeStyle = palette.signal
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.arc(e.x, e.y, 4 + e.t * 1.15, 0, TAU)
      ctx.stroke()
      for (const p of e.particles) {
        ctx.fillStyle = p.warm ? palette.amber : palette.signal
        ctx.beginPath()
        ctx.arc(e.x + p.x * e.t, e.y + p.y * e.t, 1.7 * alpha, 0, TAU)
        ctx.fill()
      }
    }
    ctx.globalAlpha = 1
    robots.forEach(drawRobot)
  }

  function frame(now) {
    if (!running) return
    const dt = Math.min((now - last) / 16.67, 2)
    last = now
    step(dt)
    draw()
    raf = requestAnimationFrame(frame)
  }

  function start() {
    if (!bounds || reduced || running || document.hidden) return
    running = true
    last = performance.now()
    raf = requestAnimationFrame(frame)
  }

  function stop() {
    running = false
    cancelAnimationFrame(raf)
  }

  function pick(x, y) {
    for (let i = robots.length - 1; i >= 0; i--) {
      const robot = robots[i]
      if (Math.hypot(robot.x - x, robot.y - y) <= KINDS[robot.kind].r + 9) return robot
    }
    return null
  }

  function onDown(event) {
    if (!bounds || event.button !== 0 || event.target.closest('button, a, input, select, summary, dialog')) return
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
    if (reduced) draw()
  }

  function onUp(event) {
    if (!dragged) return
    event?.preventDefault()
    suppressClick = true
    setTimeout(() => { suppressClick = false }, 0)
    const side = dragged.x < innerWidth / 2 ? 'left' : 'right'
    const band = bounds[side]
    dragged.side = side
    dragged.x = clamp(dragged.x, band.min, band.max)
    dragged.y = clamp(dragged.y, bounds.top, bounds.bottom)
    dragged.vx = clamp(pointer.vx * .16, -3.2, 3.2)
    dragged.vy = clamp(pointer.vy * .16, -3.2, 3.2)
    dragged = null
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
    removeEventListener('pointermove', onMove)
    removeEventListener('pointerup', onUp)
    removeEventListener('pointercancel', onUp)
    if (reduced) draw()
  }

  function onHover(event) {
    if (dragged || !bounds) return
    document.body.style.cursor = pick(event.clientX, event.clientY) ? 'grab' : ''
  }

  function onClick(event) {
    if (!suppressClick) return
    event.preventDefault()
    event.stopPropagation()
  }

  readPalette()
  document.addEventListener('pointerdown', onDown)
  document.addEventListener('pointermove', onHover, { passive: true })
  document.addEventListener('click', onClick, true)
  addEventListener('resize', layout)
  document.addEventListener('visibilitychange', () => { document.hidden ? stop() : start() })

  layout()
  if (reduced) draw()
  else start()

  return {
    refreshTheme: readPalette,
    start,
    stop,
  }
}
