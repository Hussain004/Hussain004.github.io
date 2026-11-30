import assert from 'node:assert/strict'
import { KINDS, makeRobot, stepRobot, collide, feet, wander, arrive, jump } from './src/fleet.js'

const dt = 1 / 60
const bounds = { x0: 0, y0: 0, x1: 900, y1: 260 }
let seed = 7
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)

// every kind stays on the floor and under its top speed while wandering
for (const kind of Object.keys(KINDS)) {
  const r = makeRobot(kind, 450, 130, rnd() * 6)
  let top = 0
  for (let i = 0; i < 60 * 40; i++) {
    stepRobot(r, wander(r, bounds, dt, rnd), dt, bounds)
    top = Math.max(top, Math.hypot(r.vx, r.vy))
    const m = r.spec.r * .7
    assert.ok(r.x >= m - 1e-6 && r.x <= 900 - m + 1e-6 && r.y >= m - 1e-6 && r.y <= 260 - m + 1e-6, `${kind} left the floor`)
  }
  assert.ok(top <= KINDS[kind].vmax * 1.01, `${kind} reached ${top.toFixed(0)} over ${KINDS[kind].vmax}`)
  assert.ok(top > KINDS[kind].vmax * .2, `${kind} barely moved`)
}

// a skid-steer base driving straight turns its wheels by distance over radius
{
  const r = makeRobot('jackal', 0, 0, 0)
  for (let i = 0; i < 120; i++) stepRobot(r, { x: 1, y: 0 }, dt, null)
  assert.ok(Math.abs(r.wheels[0] - r.x / KINDS.jackal.wheelR) < 1e-6, 'wheel angle does not match distance')
  assert.ok(Math.abs(r.wheels[0] - r.wheels[1]) < 1e-9, 'straight line but sides differ')
}

// asked to go sideways, a skid-steer base turns first, a mecanum base just goes
{
  const skid = makeRobot('jackal', 0, 0, 0)
  const mec = makeRobot('robomaster', 0, 0, 0)
  for (let i = 0; i < 15; i++) {
    stepRobot(skid, { x: 0, y: 1 }, dt, null)
    stepRobot(mec, { x: 0, y: 1 }, dt, null)
  }
  assert.ok(mec.y > 3 * Math.abs(mec.x) && Math.abs(mec.h) < .3, 'mecanum did not strafe')
  assert.ok(skid.h > .5, 'skid steer did not turn toward the command')
}

// Spot's stance feet do not slide while it walks
{
  const r = makeRobot('spot', 0, 0, 0)
  for (let i = 0; i < 180; i++) stepRobot(r, { x: .8, y: 0 }, dt, null)
  const world = () => feet(r).map(([f, s], i) => {
    const [hx, hz] = r.spec.hips[i]
    const c = Math.cos(r.h), sn = Math.sin(r.h)
    return { x: r.x + (hx + f) * c - (hz + s) * sn, y: r.y + (hx + f) * sn + (hz + s) * c, lift: feet(r)[i][2] }
  })
  let worst = 0
  let samples = 0
  for (let i = 0; i < 30; i++) {
    const before = world()
    stepRobot(r, { x: .8, y: 0 }, dt, null)
    const after = world()
    before.forEach((p, j) => {
      if (p.lift === 0 && after[j].lift === 0) { worst = Math.max(worst, Math.hypot(after[j].x - p.x, after[j].y - p.y)); samples++ }
    })
  }
  assert.ok(samples > 20 && worst < .5, `stance foot slid ${worst.toFixed(2)} px in a frame`)
}

// a thrown robot falls, bounces, and settles on the floor
{
  const r = makeRobot('husky', 400, 100, 0)
  r.z = 120
  for (let i = 0; i < 240; i++) stepRobot(r, { x: 0, y: 0 }, dt, bounds)
  assert.equal(r.z, 0)
  assert.ok(Math.abs(r.vz) < 1e-9)
}

// a jump leaves the ground, peaks near v^2 / 2g, lands, and cannot be repeated mid-air
for (const kind of ['husky', 'jackal', 'spot', 'robomaster']) {
  const r = makeRobot(kind, 400, 100, 0)
  assert.ok(jump(r), `${kind} did not jump`)
  let peak = 0
  let midAir = false
  for (let i = 0; i < 180; i++) {
    stepRobot(r, { x: 0, y: 0 }, dt, bounds)
    peak = Math.max(peak, r.z)
    if (i === 5) midAir = jump(r)
  }
  const ideal = KINDS[kind].jump ** 2 / (2 * 1800)
  assert.ok(Math.abs(peak - ideal) < ideal * .08, `${kind} peaked at ${peak.toFixed(0)}, expected about ${ideal.toFixed(0)}`)
  assert.equal(midAir, false, `${kind} jumped mid-air`)
  assert.equal(r.z, 0)
}
{
  const q = makeRobot('quad', 400, 100, 0)
  jump(q)
  let peak = 0
  for (let i = 0; i < 300; i++) { stepRobot(q, { x: 0, y: 0 }, dt, bounds); peak = Math.max(peak, q.z) }
  assert.ok(peak > q.alt + 10 && Math.abs(q.z - q.alt) < 2, 'quadrotor did not hop and settle back to altitude')
}

// a light robot bounces off a heavy one, momentum is conserved, they separate
{
  const a = makeRobot('robomaster', 100, 100, 0)
  const b = makeRobot('husky', 150, 100, Math.PI)
  a.vx = 300
  const before = a.vx * a.spec.mass + b.vx * b.spec.mass
  const hits = collide([a, b])
  const after = a.vx * a.spec.mass + b.vx * b.spec.mass
  assert.ok(Math.abs(before - after) < 1e-6, 'momentum changed')
  assert.ok(a.vx < 0 && b.vx > 0 && b.vx < 30, 'impulse went the wrong way')
  assert.ok(Math.hypot(b.x - a.x, b.y - a.y) >= a.spec.r + b.spec.r - 1e-6, 'still overlapping')
  assert.equal(hits.length, 1)
}

// the quadrotor flies over ground robots
{
  const q = makeRobot('quad', 100, 100, 0)
  const j = makeRobot('jackal', 110, 100, 0)
  assert.equal(collide([q, j]).length, 0)
  assert.equal(j.x, 110)
}

// arrive slows down near the goal
assert.ok(Math.hypot(...Object.values(arrive({ x: 0, y: 0 }, 10, 0))) < .2)

console.log('ok  robots stay in bounds and under speed, wheels roll, mecanum strafes, feet stay planted, jumps land, contacts conserve momentum')
