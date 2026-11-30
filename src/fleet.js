/* Robot dynamics for the lab floor and drive mode. No three.js here, so
   test_fleet.mjs can run it headlessly.

   Units are page pixels and seconds. x runs right and y runs down the page,
   so a heading h points along (cos h, sin h) and a positive yaw rate turns
   clockwise on screen, which is a right turn seen from above. z is height
   above the page.

   Every robot takes the same command, a desired velocity {x, y} as a
   fraction of its top speed. Each drive type has to reach it in its own way.
   A skid-steer base has to turn before it can go, a mecanum base can strafe
   at once, Spot walks with a trot whose feet stay planted, and the quadrotor
   leans into its acceleration. */

export const KINDS = {
  husky: {
    name: 'Clearpath Husky', drive: 'skid',
    note: 'Skid steer. Heavy, so it is slow to get going.',
    jump: 430,
    r: 50, mass: 50, vmax: 300, accel: 260, brake: 700, wmax: 2.2, alpha: 6, steer: 4,
    grip: 10, track: 56, wheelR: 16.5,
  },
  jackal: {
    name: 'Clearpath Jackal', drive: 'skid',
    note: 'Skid steer. Light and quick to turn.',
    jump: 600,
    r: 33, mass: 17, vmax: 430, accel: 650, brake: 1200, wmax: 4.2, alpha: 16, steer: 6,
    grip: 12, track: 44, wheelR: 11.5,
  },
  spot: {
    name: 'Boston Dynamics Spot', drive: 'legs',
    note: 'Trot gait. Diagonal legs swing together and planted feet do not slide.',
    jump: 680,
    r: 42, mass: 32, vmax: 320, accel: 520, brake: 900, wmax: 2.8, alpha: 9, steer: 3.5,
    lateral: .45, lift: 9,
    // hip positions in the body frame, [forward, right], in the order FL FR RL RR
    hips: [[25, -14], [25, 14], [-25, -14], [-25, 14]],
  },
  robomaster: {
    name: 'DJI RoboMaster EP', drive: 'mecanum',
    note: 'Mecanum wheels, so it strafes without turning. The base under Hive-Nav.',
    jump: 540,
    r: 27, mass: 3.3, vmax: 400, accel: 1100, brake: 1600, wmax: 4.5, alpha: 14, steer: 1.6,
    wheelR: 8.5, lxy: 32,
  },
  quad: {
    name: 'Quadrotor', drive: 'air',
    note: 'Tilts into its acceleration and holds altitude. Flies over everything.',
    jump: 420,
    r: 30, mass: 1.4, vmax: 520, accel: 900, brake: 900, wmax: 3, alpha: 8, resp: 2.6,
    alt: 34,
  },
}

export const GRAVITY = 1800
const TAU = Math.PI * 2

export const clamp = (n, a, b) => Math.min(b, Math.max(a, n))
export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a))

export function makeRobot(kind, x, y, h = 0) {
  const spec = KINDS[kind]
  return {
    kind, spec, x, y, h,
    z: spec.drive === 'air' ? spec.alt : 0,
    vx: 0, vy: 0, vz: 0, w: 0,
    alt: spec.alt ?? 0,
    // body attitude in radians, nose up and right side up positive
    pitch: 0, roll: 0,
    // forward acceleration and the forward and lateral speed, for rendering
    af: 0, ar: 0, vf: 0, vl: 0,
    wheels: [0, 0, 0, 0],
    phase: 0, gait: 0,
    held: null,
    impact: 0,
  }
}

/* Move cur toward target. Speeding up uses up, slowing or reversing uses down. */
function approach(cur, target, up, down, dt) {
  const rate = Math.abs(target) > Math.abs(cur) && target * cur >= 0 ? up : down
  return cur + clamp(target - cur, -rate * dt, rate * dt)
}

/* Advance one robot by dt seconds. cmd is {x, y, brake}, bounds is
   {x0, y0, x1, y1} for the robot's centre. Returns true when it hit a wall. */
export function stepRobot(r, cmd, dt, bounds) {
  const k = r.spec
  const c = Math.cos(r.h)
  const s = Math.sin(r.h)
  let vf = r.vx * c + r.vy * s
  let vl = -r.vx * s + r.vy * c
  const vf0 = vf
  const vl0 = vl
  const mag = Math.min(1, Math.hypot(cmd.x, cmd.y))
  const want = mag > .02 && !cmd.brake
  const err = want ? wrap(Math.atan2(cmd.y, cmd.x) - r.h) : 0

  if (r.held) {
    // springs toward the pointer, so letting go keeps the throw velocity
    r.vx = (r.held.x - r.x) * 16
    r.vy = (r.held.y - r.y) * 16
    r.vz = (r.held.z - r.z) * 14
    r.w *= Math.exp(-4 * dt)
    vf = r.vx * c + r.vy * s
    vl = -r.vx * s + r.vy * c
  } else if (k.drive === 'air') {
    const tx = want ? cmd.x / Math.max(mag, 1e-6) * mag * k.vmax : 0
    const ty = want ? cmd.y / Math.max(mag, 1e-6) * mag * k.vmax : 0
    let ax = (tx - r.vx) * k.resp * 3
    let ay = (ty - r.vy) * k.resp * 3
    const a = Math.hypot(ax, ay)
    if (a > k.accel) { ax *= k.accel / a; ay *= k.accel / a }
    r.vx += ax * dt
    r.vy += ay * dt
    const speed = Math.hypot(r.vx, r.vy)
    const wT = speed > 80 ? clamp(wrap(Math.atan2(r.vy, r.vx) - r.h) * 2, -k.wmax, k.wmax) : 0
    r.w = approach(r.w, wT, k.alpha, k.alpha, dt)
    // altitude hold, a damped spring standing in for thrust control
    r.vz += (14 * (r.alt - r.z) - 7 * r.vz) * dt
    vf = r.vx * c + r.vy * s
    vl = -r.vx * s + r.vy * c
  } else if (r.z > .5) {
    // airborne after a throw, only a little air drag
    const drag = Math.exp(-.6 * dt)
    vf *= drag
    vl *= drag
    r.w *= drag
  } else if (k.drive === 'skid') {
    // turn toward the command and only drive as the nose comes round
    const wT = want ? clamp(err * k.steer, -k.wmax, k.wmax) : 0
    const vT = want ? k.vmax * mag * Math.max(0, Math.cos(err)) : 0
    vf = approach(vf, vT, k.accel, cmd.brake ? k.brake * 1.6 : k.brake, dt)
    r.w = approach(r.w, wT, k.alpha, k.alpha * 1.5, dt)
    // tyres do not slide sideways, so lateral velocity bleeds off fast
    vl *= Math.exp(-k.grip * dt)
  } else {
    // mecanum and legs track the command vector directly in the body frame
    const bx = want ? (cmd.x * c + cmd.y * s) * k.vmax : 0
    let by = want ? (-cmd.x * s + cmd.y * c) * k.vmax : 0
    if (k.lateral) by = clamp(by, -k.vmax * k.lateral, k.vmax * k.lateral)
    let dx = bx - vf
    let dy = by - vl
    const d = Math.hypot(dx, dy)
    const speeding = Math.hypot(bx, by) > Math.hypot(vf, vl)
    const lim = (speeding ? k.accel : cmd.brake ? k.brake * 1.6 : k.brake) * dt
    if (d > lim) { dx *= lim / d; dy *= lim / d }
    vf += dx
    vl += dy
    // a mecanum base swings round to face its motion slowly, so the strafe shows
    const cap = k.drive === 'mecanum' ? k.wmax * .3 : k.wmax
    const wT = want && mag > .2 ? clamp(err * k.steer, -cap, cap) : 0
    r.w = approach(r.w, wT, k.alpha, k.alpha, dt)
  }

  // vertical motion for everything that is not flying or held
  if (!r.held && k.drive !== 'air') {
    if (r.z > 0 || r.vz > 0) {
      r.vz -= GRAVITY * dt
      r.z += r.vz * dt
      if (r.z <= 0) {
        r.impact = Math.max(r.impact, -r.vz)
        r.z = 0
        r.vz = r.vz < -260 ? -r.vz * .28 : 0
      }
    }
  } else {
    r.z = Math.max(0, r.z + r.vz * dt)
  }

  if (!r.held && k.drive !== 'air') {
    r.vx = vf * c - vl * s
    r.vy = vf * s + vl * c
  }
  r.h = wrap(r.h + r.w * dt)
  r.x += r.vx * dt
  r.y += r.vy * dt

  // attitude, smoothed, from the accelerations the body actually felt
  const blend = 1 - Math.exp(-10 * dt)
  r.af += ((vf - vf0) / Math.max(dt, 1e-4) - r.af) * blend
  r.ar += ((vl - vl0) / Math.max(dt, 1e-4) + vf * r.w - r.ar) * blend
  let pitch = 0
  let roll = 0
  if (k.drive === 'air') {
    pitch = -Math.atan(r.af / 1400)
    roll = Math.atan(r.ar / 1400)
  } else if (r.held) {
    pitch = clamp(-vf * .0006, -.5, .5)
    roll = clamp(vl * .0006, -.5, .5)
  } else if (r.z <= .5) {
    // squat under acceleration, dive under braking, lean out of a turn
    pitch = clamp(r.af * .00011, -.08, .08)
    roll = clamp(-r.ar * .00009, -.07, .07)
  }
  r.pitch += (pitch - r.pitch) * blend
  r.roll += (roll - r.roll) * blend
  r.impact *= Math.exp(-8 * dt)

  // wheels and gait follow from the motion the body actually made
  r.vf = vf
  r.vl = vl
  if (k.drive === 'skid' && r.z <= .5 && !r.held) {
    const left = (vf + r.w * k.track / 2) / k.wheelR * dt
    const right = (vf - r.w * k.track / 2) / k.wheelR * dt
    r.wheels[0] += left; r.wheels[2] += left
    r.wheels[1] += right; r.wheels[3] += right
  } else if (k.drive === 'mecanum' && r.z <= .5 && !r.held) {
    // standard mecanum inverse kinematics, FL FR RL RR, with lateral and yaw
    // converted to left-positive and counter-clockwise-positive
    const vy = -vl
    const wz = -r.w
    const R = k.wheelR
    r.wheels[0] += (vf - vy - k.lxy * wz) / R * dt
    r.wheels[1] += (vf + vy + k.lxy * wz) / R * dt
    r.wheels[2] += (vf + vy - k.lxy * wz) / R * dt
    r.wheels[3] += (vf - vy + k.lxy * wz) / R * dt
  } else if (k.drive === 'legs') {
    stepGait(r, dt)
  }

  return keepIn(r, bounds)
}

/* Hard walls with a damped bounce. Returns true on contact. */
function keepIn(r, b) {
  if (!b) return false
  const m = r.spec.r * .7
  let hit = false
  if (r.x < b.x0 + m) { r.x = b.x0 + m; if (r.vx < 0) r.vx = -r.vx * .35; hit = true }
  if (r.x > b.x1 - m) { r.x = b.x1 - m; if (r.vx > 0) r.vx = -r.vx * .35; hit = true }
  if (r.y < b.y0 + m) { r.y = b.y0 + m; if (r.vy < 0) r.vy = -r.vy * .35; hit = true }
  if (r.y > b.y1 - m) { r.y = b.y1 - m; if (r.vy > 0) r.vy = -r.vy * .35; hit = true }
  return hit
}

/* --- Spot's trot ------------------------------------------------------------
   A diagonal pair (FL with RR, FR with RL) swings while the other pair is in
   stance. During stance a foot moves backward relative to its hip at exactly
   the hip's own velocity, so in the world it stays put. Cadence rises with
   speed so the stride stays within reach of the legs. */
export const TROT = [0, .5, .5, 0]

function hipVelocity(r, hip) {
  // velocity of a hip point in the body frame, forward and right
  return [r.vf - r.w * hip[1], r.vl + r.w * hip[0]]
}

export function cadence(r) {
  let fastest = 0
  for (const hip of r.spec.hips) fastest = Math.max(fastest, Math.hypot(...hipVelocity(r, hip)))
  return { hz: 1.8 + fastest / 220, fastest }
}

function stepGait(r, dt) {
  const { hz, fastest } = cadence(r)
  const target = r.held || r.z > .5 ? 0 : clamp(fastest / 60, 0, 1)
  r.gait += (target - r.gait) * (1 - Math.exp(-6 * dt))
  if (r.gait > .02) r.phase = (r.phase + hz * dt) % 1
}

/* Foot offsets from each hip's neutral point, in the body frame, plus lift.
   Returns four [forward, right, lift] triples. */
export function feet(r) {
  const { hz } = cadence(r)
  const half = 1 / (4 * hz)   // half the stance duration, in seconds
  return r.spec.hips.map((hip, i) => {
    const [vx, vy] = hipVelocity(r, hip)
    const s = (r.phase + TROT[i]) % 1
    if (s < .5) {
      const t = s / hz
      return [vx * (half - t), vy * (half - t), 0]
    }
    const u = (s - .5) * 2
    const e = u * u * (3 - 2 * u)
    return [vx * half * (2 * e - 1), vy * half * (2 * e - 1), r.spec.lift * Math.sin(Math.PI * u) * r.gait]
  })
}

/* A jump is an upward kick. Ground robots need the ground under them, so
   there is no double jump. The quadrotor kicks up and its altitude hold
   pulls it back down. Returns true if the robot left the ground. */
export function jump(r) {
  if (r.held) return false
  if (r.spec.drive === 'air') { r.vz += r.spec.jump; return true }
  if (r.z > .5 || r.vz !== 0) return false
  r.vz = r.spec.jump
  r.z = .6
  return true
}

/* --- Robot to robot contact -------------------------------------------------
   Circles with mass-weighted impulses. Ground robots only meet ground robots,
   and the quadrotor flies over all of them. Returns contact points. */
export function collide(robots) {
  const hits = []
  for (let i = 0; i < robots.length; i++) {
    for (let j = i + 1; j < robots.length; j++) {
      const a = robots[i]
      const b = robots[j]
      if (a.held || b.held) continue
      if ((a.spec.drive === 'air') !== (b.spec.drive === 'air')) continue
      if (Math.abs(a.z - b.z) > 30) continue
      let dx = b.x - a.x
      let dy = b.y - a.y
      const d = Math.hypot(dx, dy) || 1e-3
      const reach = a.spec.r + b.spec.r
      if (d >= reach) continue
      dx /= d
      dy /= d
      const ia = 1 / a.spec.mass
      const ib = 1 / b.spec.mass
      const push = (reach - d) / (ia + ib)
      a.x -= dx * push * ia
      a.y -= dy * push * ia
      b.x += dx * push * ib
      b.y += dy * push * ib
      const closing = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy
      if (closing < 0) {
        const j = -(1 + .35) * closing / (ia + ib)
        a.vx -= j * ia * dx
        a.vy -= j * ia * dy
        b.vx += j * ib * dx
        b.vy += j * ib * dy
        if (-closing > 60) hits.push({ x: a.x + dx * a.spec.r, y: a.y + dy * a.spec.r, s: -closing })
      }
    }
  }
  return hits
}

/* --- Autopilots --------------------------------------------------------------- */

/* Head for a point and slow down on arrival. */
export function arrive(r, tx, ty, speed = 1, slow = 110) {
  const dx = tx - r.x
  const dy = ty - r.y
  const d = Math.hypot(dx, dy)
  if (d < 1) return { x: 0, y: 0 }
  const m = speed * Math.min(1, d / slow)
  return { x: dx / d * m, y: dy / d * m }
}

/* Pick a waypoint, drive there, pause, repeat. */
export function wander(r, b, dt, rnd = Math.random) {
  const ai = r.ai || (r.ai = { tx: r.x, ty: r.y, wait: rnd() * 2, speed: .4, clock: 0 })
  ai.clock += dt
  const d = Math.hypot(ai.tx - r.x, ai.ty - r.y)
  if (d < 14 || ai.clock > 7) {
    ai.wait -= dt
    if (ai.wait <= 0) {
      // keep clear of the walls, so the border only shows on a real bump
      const m = r.spec.r + 20
      for (let tries = 0; tries < 6; tries++) {
        ai.tx = b.x0 + m + rnd() * Math.max(1, b.x1 - b.x0 - 2 * m)
        ai.ty = b.y0 + m + rnd() * Math.max(1, b.y1 - b.y0 - 2 * m)
        if (Math.hypot(ai.tx - r.x, ai.ty - r.y) > 90) break
      }
      ai.wait = .6 + rnd() * 2.6
      ai.speed = .3 + rnd() * .35
      ai.clock = 0
    }
    return { x: 0, y: 0 }
  }
  return arrive(r, ai.tx, ai.ty, ai.speed, 70)
}

export { TAU }
