/* The lab floor and drive mode.

   Robots live in page coordinates: x across the page, y down it, z up off
   it. In three.js that is X = x, Z = y, Y = z, so the page is the ground
   plane. One perspective camera is built from the same numbers as a CSS
   transform, `translate(c) perspective(P) rotateX(th) rotateZ(phi)
   translate(-r)`. While the page lies flat (th = 0) the camera looks straight
   down and the canvas lines up with the document pixel for pixel. In drive
   mode the same transform tilts the page itself, so the robot drives on the
   live document.

   Looking straight down at a robot shows only its roof, so on the flat page
   each model leans back toward the reader (LEAN) and reads as a three
   quarter view. The lean eases out as the page tilts in, where the camera
   supplies the angle for real.

   Dynamics are in fleet.js. This file draws, takes input, and runs the
   drive mode. */

import {
  WebGLRenderer, Scene, PerspectiveCamera, HemisphereLight, DirectionalLight,
  Group, Mesh, BoxGeometry, CylinderGeometry, SphereGeometry, CircleGeometry, PlaneGeometry,
  RingGeometry, MeshStandardMaterial, MeshBasicMaterial, ShadowMaterial, ShaderMaterial,
  InstancedMesh, InstancedBufferAttribute, CanvasTexture, Matrix4, Vector2, Vector3, Vector4,
  Quaternion, Plane, Raycaster, Color, DoubleSide, DynamicDrawUsage,
} from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { KINDS, makeRobot, stepRobot, collide, wander, arrive, feet, jump, clamp, wrap } from './fleet.js'

const LEAN = .62          // how far each model leans toward the reader on the flat page
const P_FLAT = 1600       // perspective distance while the page is flat
const MARGIN = { x: 60, top: 90, bottom: 75 }   // canvas overhang around the floor
const TRACK_LIFE = 14
const STOPS = [
  ['top', 'Start'], ['questions', 'Questions'], ['research', 'Research'], ['publications', 'Publications'],
  ['projects', 'Projects'], ['experience', 'Experience'], ['about', 'About'], ['contact', 'Contact'],
]
const ZONES = '.card[data-open], .ev, .selected-list a, .earlier a, .pub, .hero-actions a, .project .pub-actions a, .text-link, .mailto'

const ease = (t) => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
const lerp = (a, b, t) => a + (b - a) * t

export function createRobots(canvas, { floor, world, hud, button, reduced = false }) {
  if (!floor || !world) return null
  let renderer
  try {
    renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' })
  } catch { return null }
  renderer.setClearColor(0x000000, 0)
  renderer.shadowMap.enabled = true

  const html = document.documentElement
  const scene = new Scene()
  const camera = new PerspectiveCamera(30, 1, 2, 10000)
  camera.matrixAutoUpdate = true

  /* --- light ------------------------------------------------------------------ */
  const hemi = new HemisphereLight(0xffffff, 0xb8ad93, 1.9)
  scene.add(hemi)
  const sun = new DirectionalLight(0xffffff, 2.4)
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.camera.near = 100
  sun.shadow.camera.far = 4000
  Object.assign(sun.shadow.camera, { left: -900, right: 900, top: 900, bottom: -900 })
  sun.shadow.bias = -.0004
  sun.shadow.normalBias = .6
  scene.add(sun, sun.target)
  const SUN_DIR = new Vector3(-.42, 1, -.55).normalize().multiplyScalar(1600)

  const shadowPlane = new Mesh(new PlaneGeometry(6000, 6000), new ShadowMaterial({ opacity: .16 }))
  shadowPlane.rotation.x = -Math.PI / 2
  shadowPlane.receiveShadow = true
  scene.add(shadowPlane)

  /* --- materials ---------------------------------------------------------------- */
  const std = (color, roughness = .6, metalness = 0) => new MeshStandardMaterial({ color, roughness, metalness })
  const glow = (color) => new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: .9, roughness: .4 })
  const M = {
    yellow: std('#f2b215', .5),
    black: std('#25282b', .55),
    charcoal: std('#3b4045', .5),
    rubber: std('#17191b', .92),
    metal: std('#aab1b5', .35, .45),
    white: std('#efede7', .45),
    glass: std('#0b0f12', .15, .3),
    pcb: std('#2e6a3c', .6),
    lime: glow('#c6ec4a'),
    red: glow('#ff4d3d'),
    blur: new MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: .1, depthWrite: false, side: DoubleSide }),
  }

  /* --- geometry helpers ---------------------------------------------------------- */
  const put = (mesh, x = 0, y = 0, z = 0) => { mesh.position.set(x, y, z); return mesh }
  const box = (w, h, d, mat, x, y, z) => put(new Mesh(new BoxGeometry(w, h, d), mat), x, y, z)
  const rbox = (w, h, d, r, mat, x, y, z) => put(new Mesh(new RoundedBoxGeometry(w, h, d, 2, r), mat), x, y, z)
  const cyl = (rt, rb, h, mat, x, y, z, seg = 18) => put(new Mesh(new CylinderGeometry(rt, rb, h, seg), mat), x, y, z)
  const ball = (r, mat, x, y, z) => put(new Mesh(new SphereGeometry(r, 14, 10), mat), x, y, z)

  /* A wheel whose axle runs along local Z. Spokes on both faces make the spin
     visible, which a plain cylinder never shows. */
  function wheel(R, w, x, y, z) {
    const g = new Group()
    const tyre = new Mesh(new CylinderGeometry(R, R, w, 22), M.rubber)
    tyre.rotation.x = Math.PI / 2
    const hub = new Mesh(new CylinderGeometry(R * .52, R * .52, w + .5, 16), M.charcoal)
    hub.rotation.x = Math.PI / 2
    g.add(tyre, hub)
    for (const face of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const spoke = box(R * 1.02, R * .17, .6, M.metal, 0, 0, face * (w / 2 + .35))
        spoke.rotation.z = i * Math.PI / 3
        g.add(spoke)
      }
    }
    // tread lugs, so the tyre edge reads as rolling from the side
    for (let i = 0; i < 10; i++) {
      const a = i / 10 * Math.PI * 2
      const lug = box(R * .26, R * .14, w * 1.04, M.rubber, Math.cos(a) * R, Math.sin(a) * R, 0)
      lug.rotation.z = a
      g.add(lug)
    }
    return put(g, x, y, z)
  }

  /* A mecanum wheel. Rollers sit at 45 degrees to the axle, mirrored on
     opposite corners, which is what lets the base strafe. */
  function mecanum(R, w, x, y, z, hand) {
    const g = new Group()
    const hub = new Mesh(new CylinderGeometry(R * .62, R * .62, w * .9, 14), M.charcoal)
    hub.rotation.x = Math.PI / 2
    g.add(hub)
    for (const face of [-1, 1]) g.add(put(new Mesh(new CylinderGeometry(R * .8, R * .8, .8, 16), M.black), 0, 0, face * w / 2))
    g.children.slice(1).forEach((m) => { m.rotation.x = Math.PI / 2 })
    for (let i = 0; i < 9; i++) {
      const a = i / 9 * Math.PI * 2
      const holder = new Group()
      holder.position.set(Math.cos(a) * R * .78, Math.sin(a) * R * .78, 0)
      holder.rotation.z = a
      const roller = new Mesh(new CylinderGeometry(R * .24, R * .24, w * 1.15, 8), M.metal)
      roller.rotation.x = Math.PI / 2 + hand * Math.PI / 4
      holder.add(roller)
      g.add(holder)
    }
    return put(g, x, y, z)
  }

  /* --- the five models. Local frame: +X forward, +Y up, +Z to the right. ---- */
  function buildHusky(body, parts) {
    for (const x of [-27, 27]) for (const z of [-29, 29]) {
      const wh = wheel(16.5, 11, x, 16.5, z)
      body.add(wh)
      parts.wheels.push(wh)
    }
    body.add(box(70, 6, 36, M.black, 0, 11, 0))
    body.add(rbox(82, 20, 42, 4, M.yellow, 0, 23, 0))
    body.add(box(82.6, 4, 42.6, M.black, 0, 27, 0))
    for (const x of [-44, 44]) body.add(rbox(7, 14, 54, 2, M.black, x, 18, 0))
    body.add(box(72, 3, 38, M.charcoal, 0, 34.5, 0))
    for (const z of [-15, 15]) body.add(box(70, 3, 3, M.black, 0, 37.5, z))
    body.add(cyl(4.6, 5.2, 5, M.black, 24, 39, 0))
    body.add(cyl(6, 6, 6, M.charcoal, 24, 44, 0))
    body.add(cyl(6.1, 6.1, 1.2, M.lime, 24, 44.5, 0))
    body.add(cyl(2.4, 2.4, 2.4, M.red, -32, 38, 14))
    for (const z of [-17, 17]) body.add(box(1, 3, 6, M.lime, 47.6, 20, z))
  }

  function buildJackal(body, parts) {
    for (const x of [-18, 18]) for (const z of [-23, 23]) {
      const wh = wheel(11.5, 9, x, 11.5, z)
      body.add(wh)
      parts.wheels.push(wh)
    }
    body.add(rbox(54, 15, 34, 4, M.black, 0, 15, 0))
    body.add(rbox(48, 6, 30, 3, M.yellow, 0, 25, 0))
    for (const z of [-23, 23]) body.add(rbox(50, 3, 10, 1.5, M.black, 0, 24.5, z))
    body.add(box(4, 9, 24, M.charcoal, 28, 14, 0))
    for (const z of [-6, 6]) {
      const lens = cyl(1.8, 1.8, 2, M.glass, 30.2, 15, z, 12)
      lens.rotation.z = Math.PI / 2
      body.add(lens)
    }
    for (const z of [-12, 12]) body.add(box(1, 2.4, 4, M.lime, 30, 19.5, z))
    body.add(box(3, 12, 3, M.black, 4, 34, 0))
    body.add(cyl(4.6, 4.6, 4.6, M.charcoal, 4, 42, 0))
    body.add(cyl(4.7, 4.7, 1, M.lime, 4, 42.5, 0))
  }

  function buildSpot(body, parts) {
    body.add(rbox(64, 15, 24, 5, M.yellow, 0, 50, 0))
    body.add(box(58, 5, 24.4, M.charcoal, 0, 44.5, 0))
    body.add(box(38, 2.5, 8, M.black, -2, 58.5, 0))
    const face = rbox(12, 13, 23, 3, M.black, 35, 49, 0)
    face.rotation.z = -.18
    body.add(face, rbox(10, 12, 22, 3, M.black, -34, 49, 0))
    for (const z of [-5, 5]) {
      const lens = cyl(1.9, 1.9, 2, M.glass, 41.5, 49, z, 12)
      lens.rotation.z = Math.PI / 2
      body.add(lens)
    }
    const { hips } = KINDS.spot
    for (const [hx, hz] of hips) {
      const hip = new Group()
      hip.position.set(hx, 44, hz)
      const abd = new Group()
      const thigh = new Group()
      thigh.add(ball(5.2, M.charcoal, 0, 0, 0))
      thigh.add(rbox(7, 30, 8, 2.5, M.yellow, 0, -13, 0))
      const knee = new Group()
      knee.position.y = -26
      knee.add(ball(3.4, M.black, 0, 0, 0))
      knee.add(rbox(4.6, 28, 5, 2, M.black, 0, -14, 0))
      knee.add(ball(3.3, M.rubber, 0, -28, 0))
      thigh.add(knee)
      abd.add(thigh)
      hip.add(abd)
      body.add(hip)
      parts.legs.push({ abd, thigh, knee })
    }
  }

  function buildRoboMaster(body, parts) {
    for (const [x, z, hand] of [[15, -17, 1], [15, 17, -1], [-15, -17, -1], [-15, 17, 1]]) {
      const wh = mecanum(8.5, 7, x, 8.5, z, hand)
      body.add(wh)
      parts.wheels.push(wh)
    }
    body.add(rbox(40, 9, 24, 2.5, M.charcoal, 0, 13, 0))
    body.add(rbox(34, 3, 22, 1.5, M.black, 0, 19, 0))
    body.add(box(1, 3, 10, M.lime, 20.4, 13, 0), box(1, 3, 10, M.lime, -20.4, 13, 0))
    for (const z of [-12.3, 12.3]) body.add(box(10, 3, 1, M.lime, 0, 13, z))
    body.add(box(12, 1.6, 9, M.pcb, -7, 21.5, 0))
    body.add(cyl(1.4, 1.4, 8, M.black, -7, 26, 0, 8))
    body.add(cyl(5, 5, 4, M.black, -7, 31, 0))
    body.add(cyl(4, 4, 2, M.charcoal, -7, 34, 0))
    body.add(cyl(3, 3, 4, M.charcoal, 9, 22.5, 0))
    const upper = box(3, 15, 3, M.black, 9, 31, 0)
    upper.rotation.z = -.25
    const fore = box(14, 2.6, 2.6, M.black, 16, 37.5, 0)
    fore.rotation.z = -.3
    body.add(upper, fore)
    for (const z of [-2.2, 2.2]) body.add(box(5, 2, 1.2, M.charcoal, 23.5, 34.5, z))
  }

  function buildQuad(body, parts) {
    body.add(rbox(22, 8, 16, 3, M.white, 0, 0, 0))
    body.add(rbox(14, 3, 10, 1.5, M.charcoal, -1, 5, 0))
    for (const [sx, sz] of [[1, -1], [1, 1], [-1, -1], [-1, 1]]) {
      const arm = box(26, 2.6, 3.2, M.charcoal, sx * 9.5, 1, sz * 9.5)
      arm.rotation.y = Math.atan2(-sz, sx)
      body.add(arm)
      body.add(cyl(3.2, 3.2, 5, M.black, sx * 19, 2.6, sz * 19, 12))
      body.add(ball(1.3, sx > 0 ? M.lime : M.red, sx * 19, -.6, sz * 19))
      const prop = new Group()
      prop.position.set(sx * 19, 5.6, sz * 19)
      prop.add(box(23, .7, 2.6, M.black, 0, 0, 0))
      const disc = new Mesh(new CircleGeometry(12, 24), M.blur)
      disc.rotation.x = -Math.PI / 2
      prop.add(disc)
      body.add(prop)
      parts.props.push(prop)
    }
    for (const z of [-7, 7]) {
      body.add(box(1.6, 7, 1.6, M.charcoal, 5, -6, z), box(1.6, 7, 1.6, M.charcoal, -5, -6, z))
      body.add(box(20, 1.6, 1.6, M.charcoal, 0, -9.6, z))
    }
    body.add(ball(3.2, M.charcoal, 8, -5, 0))
    const lens = cyl(1.6, 1.6, 1.4, M.glass, 11, -5, 0, 10)
    lens.rotation.z = Math.PI / 2
    body.add(lens)
  }

  const BUILD = { husky: buildHusky, jackal: buildJackal, spot: buildSpot, robomaster: buildRoboMaster, quad: buildQuad }

  /* Soft contact shadow, a radial gradient on a quad. */
  const blobTex = (() => {
    const c = document.createElement('canvas')
    c.width = c.height = 64
    const g = c.getContext('2d')
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
    grad.addColorStop(0, 'rgba(0,0,0,1)')
    grad.addColorStop(.55, 'rgba(0,0,0,.55)')
    grad.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, 64, 64)
    return new CanvasTexture(c)
  })()
  const blobGeo = new PlaneGeometry(1, 1)
  blobGeo.rotateX(-Math.PI / 2)
  const pickable = []

  function buildModel(r) {
    const root = new Group()
    const lean = new Group()
    const body = new Group()
    body.rotation.order = 'YZX'
    const parts = { wheels: [], legs: [], props: [] }
    BUILD[r.kind](body, parts)
    body.traverse((m) => {
      if (!m.isMesh) return
      m.castShadow = m.material !== M.blur
      m.userData.robot = r
      pickable.push(m)
    })
    lean.add(body)
    root.add(lean)
    const blob = new Mesh(blobGeo, new MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: .3 }))
    blob.position.y = .3
    scene.add(root, blob)
    return { root, lean, body, parts, blob }
  }

  /* --- tyre tracks and footprints, faded in a tiny shader ------------------------ */
  const TRACKS = 1600
  const trackGeo = new PlaneGeometry(1, 1)
  trackGeo.rotateX(-Math.PI / 2)
  const births = new Float32Array(TRACKS).fill(-1e6)
  const birthAttr = new InstancedBufferAttribute(births, 1)
  birthAttr.setUsage(DynamicDrawUsage)
  trackGeo.setAttribute('aBirth', birthAttr)
  const trackMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uTime: { value: 0 }, uLife: { value: TRACK_LIFE }, uColor: { value: new Color() }, uAlpha: { value: .16 } },
    vertexShader: `
      attribute float aBirth;
      uniform float uTime, uLife;
      varying float vA;
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vA = clamp(1.0 - (uTime - aBirth) / uLife, 0.0, 1.0);
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uColor;
      uniform float uAlpha;
      varying float vA;
      varying vec2 vUv;
      void main() {
        float edge = 1.0 - smoothstep(.28, .5, max(abs(vUv.x - .5), abs(vUv.y - .5)));
        gl_FragColor = vec4(uColor, uAlpha * vA * vA * edge);
        #include <colorspace_fragment>
      }`,
  })
  const tracks = new InstancedMesh(trackGeo, trackMat, TRACKS)
  tracks.instanceMatrix.setUsage(DynamicDrawUsage)
  tracks.frustumCulled = false
  scene.add(tracks)
  let trackHead = 0
  const tm = new Matrix4()
  const tq = new Quaternion()
  const tv = new Vector3()
  const ts = new Vector3()
  const UP = new Vector3(0, 1, 0)
  let clock = 0

  function mark(x, y, h, len, width) {
    tq.setFromAxisAngle(UP, -h)
    tm.compose(tv.set(x, .25, y), tq, ts.set(len, 1, width))
    tracks.setMatrixAt(trackHead, tm)
    births[trackHead] = clock
    trackHead = (trackHead + 1) % TRACKS
    tracks.instanceMatrix.needsUpdate = true
    birthAttr.needsUpdate = true
  }

  function leaveTracks(r, dt) {
    if (r.held || r.z > .5 || r.spec.drive === 'air') return
    if (r.spec.drive === 'legs') {
      const now = feet(r)
      const c = Math.cos(r.h)
      const s = Math.sin(r.h)
      now.forEach(([f, l, lift], i) => {
        if (r.lifts && r.lifts[i] > 0 && lift === 0) {
          const [hx, hz] = r.spec.hips[i]
          mark(r.x + (hx + f) * c - (hz + l) * s, r.y + (hx + f) * s + (hz + l) * c, r.h, 7, 6)
        }
      })
      r.lifts = now.map((p) => p[2])
      return
    }
    const half = r.spec.drive === 'skid' ? r.spec.track / 2 + 6 : 17
    r.trail = (r.trail || 0) + (Math.abs(r.vf) + Math.abs(r.vl) + Math.abs(r.w) * half) * dt
    if (r.trail < 8) return
    r.trail = 0
    const width = r.kind === 'husky' ? 9 : 6
    const c = Math.cos(r.h)
    const s = Math.sin(r.h)
    for (const side of [-1, 1]) mark(r.x - side * half * s, r.y + side * half * c, r.h, 7, width)
  }

  /* --- bump rings ------------------------------------------------------------------ */
  const rings = Array.from({ length: 8 }, () => {
    const m = new Mesh(new RingGeometry(.8, 1, 32), new MeshBasicMaterial({ color: 0xc6ec4a, transparent: true, opacity: 0, depthWrite: false }))
    m.rotation.x = -Math.PI / 2
    m.visible = false
    scene.add(m)
    return { m, t: 1 }
  })
  let ringHead = 0
  function bump(x, y, strength) {
    const ring = rings[ringHead++ % rings.length]
    ring.m.position.set(x, 1, y)
    ring.t = 0
    ring.k = clamp(strength / 300, .5, 1.6)
    ring.m.visible = true
  }

  /* --- world border -----------------------------------------------------------
     A translucent striped wall, like the edge of a Minecraft world. Each edge
     is one quad. It fades in near any robot that comes close to that edge
     and is brightest right beside it. On the flat page the walls lean
     outward, the same trick as the models, so they read from above. */
  const WALL_H = 110
  const wallGeo = new PlaneGeometry(1, WALL_H)
  wallGeo.translate(0, WALL_H / 2, 0)
  const wallTime = { value: 0 }
  const wallColor = { value: new Color('#2f9bff') }
  const WALL_VERT = `
    uniform float uLen;
    varying vec2 vBase;
    varying float vH, vS;
    void main() {
      vH = position.y / ${WALL_H}.0;
      vS = position.x * uLen + position.y;
      vBase = (modelMatrix * vec4(position.x, 0.0, 0.0, 1.0)).xz;
      gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0);
    }`
  const WALL_FRAG = `
    uniform vec4 uBots[6];
    uniform float uTime;
    uniform vec3 uColor;
    varying vec2 vBase;
    varying float vH, vS;
    void main() {
      float a = 0.0;
      for (int i = 0; i < 6; i++) {
        vec4 b = uBots[i];
        a = max(a, b.z * (1.0 - smoothstep(30.0, 230.0, distance(vBase, b.xy))));
      }
      float stripe = step(0.5, fract(vS / 24.0 - uTime * 0.4));
      float alpha = a * (0.14 + 0.36 * stripe) * (1.0 - smoothstep(0.5, 1.0, vH));
      if (alpha < 0.004) discard;
      gl_FragColor = vec4(uColor, alpha);
      #include <colorspace_fragment>
    }`

  function makeWalls() {
    return ['top', 'bottom', 'left', 'right'].map((side) => {
      const mat = new ShaderMaterial({
        transparent: true, depthWrite: false, side: DoubleSide,
        uniforms: { uBots: { value: Array.from({ length: 6 }, () => new Vector4()) }, uLen: { value: 1 }, uTime: wallTime, uColor: wallColor },
        vertexShader: WALL_VERT, fragmentShader: WALL_FRAG,
      })
      const mesh = new Mesh(wallGeo, mat)
      if (side === 'left' || side === 'right') mesh.rotation.y = Math.PI / 2
      const tilt = new Group()
      tilt.add(mesh)
      tilt.visible = false
      scene.add(tilt)
      return { side, tilt, mesh, mat }
    })
  }
  const floorWalls = makeWalls()
  const pageWalls = makeWalls()

  /* near is how far out the wall starts to show. A driven robot sees it
     coming, a wandering one only on contact. */
  function setWalls(walls, b, bots) {
    if (!b) return
    for (const w of walls) {
      const along = w.side === 'top' || w.side === 'bottom'
      w.mesh.scale.x = along ? b.x1 - b.x0 : b.y1 - b.y0
      w.mat.uniforms.uLen.value = w.mesh.scale.x
      if (w.side === 'top') { w.tilt.position.set((b.x0 + b.x1) / 2, 0, b.y0); w.tilt.rotation.set(-lean, 0, 0) }
      if (w.side === 'bottom') { w.tilt.position.set((b.x0 + b.x1) / 2, 0, b.y1); w.tilt.rotation.set(lean, 0, 0) }
      if (w.side === 'left') { w.tilt.position.set(b.x0, 0, (b.y0 + b.y1) / 2); w.tilt.rotation.set(0, 0, lean * .8) }
      if (w.side === 'right') { w.tilt.position.set(b.x1, 0, (b.y0 + b.y1) / 2); w.tilt.rotation.set(0, 0, -lean * .8) }
      let any = false
      w.mat.uniforms.uBots.value.forEach((v, i) => {
        const r = bots[i]
        if (!r) { v.set(0, 0, 0, 0); return }
        const m = r.spec.r * .7
        const d = { top: r.y - b.y0, bottom: b.y1 - r.y, left: r.x - b.x0, right: b.x1 - r.x }[w.side] - m
        const near = r === driven ? 160 : 26
        const p = clamp(1 - d / near, 0, 1)
        v.set(r.x, r.y, p, 0)
        any ||= p > .01
      })
      w.tilt.visible = any
    }
  }

  /* --- the fleet ------------------------------------------------------------------- */
  const narrow = floor.clientWidth < 560
  const order = narrow ? ['robomaster', 'spot', 'quad'] : ['husky', 'robomaster', 'spot', 'quad', 'jackal']
  let floorBox = null
  const robots = order.map((kind) => makeRobot(kind, 0, 0, Math.random() * 6.28))
  const models = new Map(robots.map((r) => [r, buildModel(r)]))

  /* --- view: one set of numbers for the CSS tilt and the camera --------------------- */
  const mA = new Matrix4().set(1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1)
  const mT = new Matrix4()
  const mRz = new Matrix4()
  const mRx = new Matrix4()
  const mB = new Matrix4()
  const mV = new Matrix4()

  function applyCamera(v, W, H) {
    const ct = Math.cos(v.th)
    const st = Math.sin(v.th)
    const cp = Math.cos(v.phi)
    const sp = Math.sin(v.phi)
    mT.makeTranslation(-v.rx, -v.ry, 0)
    mRz.set(cp, -sp, 0, 0, sp, cp, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)
    mRx.set(1, 0, 0, 0, 0, ct, -st, 0, 0, st, ct, 0, 0, 0, 0, 1)
    mB.set(1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, -v.P, 0, 0, 0, 1)
    mV.copy(mB).multiply(mRx).multiply(mRz).multiply(mT).multiply(mA).invert()
    mV.decompose(camera.position, camera.quaternion, camera.scale)
    const fw = 2 * Math.max(v.cx, W - v.cx)
    const fh = 2 * Math.max(v.cy, H - v.cy)
    camera.fov = 2 * Math.atan(fh / 2 / v.P) * 180 / Math.PI
    camera.aspect = fw / fh
    camera.far = v.P * 10
    camera.setViewOffset(fw, fh, fw / 2 - v.cx, fh / 2 - v.cy, W, H)
  }
  const cssOf = (v) => `translate(${v.cx}px, ${v.cy}px) perspective(${v.P}px) rotateX(${v.th}rad) rotateZ(${v.phi}rad) translate(${-v.rx}px, ${-v.ry}px)`

  /* --- canvas placement -------------------------------------------------------------
     'yard' puts a small canvas over the floor in document flow, so it scrolls
     with the page natively. 'screen' is fixed and full window, for drive mode
     and for robots driving home afterwards. */
  let mode = 'yard'
  let box0 = { L: 0, T: 0, W: 1, H: 1 }

  function pageRect(el) {
    const b = el.getBoundingClientRect()
    return { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height }
  }

  function layout() {
    const dpr = Math.min(devicePixelRatio || 1, mode === 'screen' ? 1.75 : 2)
    if (!driving) {
      const f = pageRect(floor)
      floorBox = { x0: f.x + 10, y0: f.y + 10, x1: f.x + f.w - 10, y1: f.y + f.h - 10 }
    }
    if (mode === 'screen') {
      box0 = { L: 0, T: 0, W: html.clientWidth, H: innerHeight }
      Object.assign(canvas.style, { left: '', top: '', width: '', height: '' })
    } else {
      const f = pageRect(floor)
      // never wider than the page, or a phone could pan sideways onto it
      const L = Math.max(0, f.x - MARGIN.x)
      const R = Math.min(html.clientWidth, f.x + f.w + MARGIN.x)
      box0 = { L, T: f.y - MARGIN.top, W: R - L, H: f.h + MARGIN.top + MARGIN.bottom }
      Object.assign(canvas.style, { left: `${box0.L}px`, top: `${box0.T}px`, width: `${box0.W}px`, height: `${box0.H}px` })
    }
    renderer.setPixelRatio(dpr)
    renderer.setSize(box0.W, box0.H, false)
  }

  function setMode(next) {
    if (mode === next) return
    mode = next
    canvas.classList.toggle('is-screen', mode === 'screen')
    layout()
  }

  function flatView() {
    const { W, H } = box0
    if (mode === 'screen') return { cx: W / 2, cy: H / 2, P: P_FLAT, th: 0, phi: 0, rx: W / 2, ry: scrollY + H / 2 }
    return { cx: W / 2, cy: H / 2, P: P_FLAT, th: 0, phi: 0, rx: box0.L + W / 2, ry: box0.T + H / 2 }
  }

  /* --- drive mode state -------------------------------------------------------------- */
  let driving = false
  let driven = null
  let chase = false
  let trans = null
  let lean = LEAN
  let view = null
  const cam = { x: 0, y: 0, yaw: 0, down: 0 }
  const keys = { up: 0, down: 0, left: 0, right: 0, brake: 0 }
  let steer = null
  let autopilot = null
  let worldBox = { x0: 0, y0: 0, x1: 1, y1: 1 }
  let zones = []
  let stops = []
  let zone = null

  const DRIVE_TH = reduced ? 0 : (innerWidth < 700 ? .62 : .8)
  // with reduced motion the page never tilts, so the models keep their lean
  const DRIVE_LEAN = DRIVE_TH ? 0 : LEAN
  function driveP() { return clamp(box0.H * 1.15, 760, 1300) }
  function driveView() {
    const { W, H } = box0
    return {
      // heading down the page, the robot rides higher so more of what is ahead shows
      cx: W / 2, cy: H * (chase ? .7 : .64 - .2 * cam.down), P: driveP(), th: DRIVE_TH,
      phi: chase ? -Math.PI / 2 - cam.yaw : 0, rx: cam.x, ry: cam.y,
    }
  }

  function measureWorld() {
    const prev = world.style.transform
    world.style.transform = 'none'
    const base = world.getBoundingClientRect()
    const at = (el) => {
      const b = el.getBoundingClientRect()
      return { x0: b.left - base.left, y0: b.top - base.top, x1: b.right - base.left, y1: b.bottom - base.top }
    }
    worldBox = { x0: 0, y0: 0, x1: base.width, y1: base.height }
    zones = [...world.querySelectorAll(ZONES)].map((el) => ({ el, ...at(el), ...describe(el) })).filter((z) => z.act)
    stops = STOPS.map(([id, label]) => {
      const el = document.getElementById(id)
      if (!el) return null
      const b = at(el)
      return { id, label, top: b.y0, x: base.width / 2, y: id === 'top' ? (floorBox.y0 + floorBox.y1) / 2 : b.y0 + 150 }
    }).filter(Boolean)
    world.style.transform = prev
  }

  /* What driving onto an element does, and what the prompt says. */
  function describe(el) {
    const title = (el.querySelector('.card-title, b, h3') || el).childNodes[0]?.textContent?.trim() || el.textContent.trim()
    let short = title.split(':')[0]
    if (short.length > 44) short = `${short.slice(0, 42).replace(/\s+\S*$/, '')}...`
    const verb = /^(open|read|see)\b/i.test(short) ? '' : 'Open '
    if (el.dataset.open) return { act: () => el.click(), label: `${verb}${short}` }
    const a = el.matches('a[href]') ? el : el.querySelector('a.btn[href]')
    if (!a) return {}
    const href = a.getAttribute('href')
    if (href.startsWith('#')) {
      const id = href.slice(1)
      const name = STOPS.find(([s]) => s === id)?.[1] || short
      return { act: () => { autopilot = stops.find((s) => s.id === id) || null }, label: `Drive to ${name}` }
    }
    if (href.startsWith('mailto:')) return { act: () => { location.href = a.href }, label: 'Write an email' }
    return { act: () => window.open(a.href, '_blank', 'noopener'), label: `${verb}${short}` }
  }

  /* --- HUD ------------------------------------------------------------------------------ */
  hud.innerHTML = `
    <div class="hud-who">
      <p class="mono">Driving</p>
      <p class="hud-name" data-name></p>
      <p class="hud-note" data-note></p>
      <p class="hud-where mono" data-where></p>
    </div>
    <button class="hud-exit" type="button" data-exit>Park <kbd>Esc</kbd></button>
    <nav class="hud-map" aria-label="Drive to a section">
      <span class="hud-rail" aria-hidden="true"><i data-dot></i></span>
      <ol data-stops></ol>
    </nav>
    <p class="hud-prompt-wrap" aria-live="polite"><button class="hud-prompt" type="button" data-prompt hidden><kbd>Enter</kbd><span data-label></span></button></p>
    <p class="hud-keys">
      <span class="hud-fine"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrows to drive. Hold the mouse to steer.
      <kbd>Space</kbd> jumps. <kbd>Shift</kbd> brakes. <kbd>C</kbd> <span data-cam>chase camera</span>.</span>
      <span class="hud-coarse">Hold anywhere to steer toward your finger.</span>
    </p>
    <button class="hud-jump" type="button" data-jump>Jump</button>`
  const H$ = (sel) => hud.querySelector(sel)
  H$('[data-exit]').addEventListener('click', () => exitDrive())
  H$('[data-jump]').addEventListener('click', (e) => { if (driven && !trans) jump(driven); if (e.detail) e.currentTarget.blur() })
  H$('[data-prompt]').addEventListener('click', () => zone?.act())

  function buildStops() {
    const list = H$('[data-stops]')
    list.innerHTML = ''
    for (const s of stops) {
      const li = document.createElement('li')
      li.style.top = `${s.top / worldBox.y1 * 100}%`
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = s.label
      // a pointer click hands focus back to the page, so Enter opens what the robot is on
      b.addEventListener('click', (e) => { autopilot = s; if (e.detail) b.blur() })
      li.append(b)
      list.append(li)
    }
  }

  function updateHud() {
    if (!driven) return
    const where = [...stops].reverse().find((s) => s.top <= driven.y + 1)
    H$('[data-where]').textContent = where ? `Now in ${where.label}` : ''
    H$('[data-dot]').style.top = `${clamp(driven.y / worldBox.y1, 0, 1) * 100}%`
    H$('[data-cam]').textContent = chase ? 'map camera' : 'chase camera'
  }

  function setZone(next) {
    if (next === zone) return
    zone?.el.classList.remove('is-drive-target')
    zone = next
    zone?.el.classList.add('is-drive-target')
    const prompt = H$('[data-prompt]')
    prompt.hidden = !zone
    if (zone) H$('[data-label]').textContent = zone.label
  }

  /* --- entering and leaving ------------------------------------------------------------- */
  function enterDrive(r) {
    if (driving || trans || !r) return
    const y0 = scrollY
    driving = true
    driven = r
    r.ai = null
    r.home = null
    r.held = null
    document.querySelectorAll('.reveal').forEach((el) => el.classList.add('is-in'))
    document.querySelectorAll('img[loading="lazy"]').forEach((img) => { img.loading = 'eager' })
    document.activeElement?.blur?.()
    tip.hidden = true
    html.style.cursor = ''

    setMode('screen')
    const from = { cx: box0.W / 2, cy: box0.H / 2, P: P_FLAT, th: 0, phi: 0, rx: box0.W / 2, ry: y0 + box0.H / 2 }
    world.style.transform = cssOf(from)
    html.style.scrollBehavior = 'auto'
    html.classList.add('is-driving')
    measureWorld()
    buildStops()
    cam.x = r.x
    cam.y = r.y
    cam.yaw = r.h
    cam.down = 0
    chase = false
    view = from
    trans = { from, t: 0, dur: reduced ? 0 : .95, leanFrom: LEAN, leanTo: DRIVE_LEAN }
    H$('[data-name]').textContent = r.spec.name
    H$('[data-note]').textContent = r.spec.note
    hud.hidden = false
    updateHud()
    wake()
  }

  function exitDrive() {
    if (!driving || trans) return
    const { W, H } = box0
    const ry = clamp(cam.y, H / 2, Math.max(H / 2, worldBox.y1 - H / 2))
    const to = { cx: W / 2, cy: H / 2, P: P_FLAT, th: 0, phi: view.phi - wrap(view.phi), rx: W / 2, ry }
    setZone(null)
    steer = null
    autopilot = null
    Object.keys(keys).forEach((k) => { keys[k] = 0 })
    trans = {
      from: { ...view }, to, t: 0, dur: reduced ? 0 : .8, leanFrom: DRIVE_LEAN, leanTo: LEAN,
      done() {
        html.classList.remove('is-driving')
        world.style.transform = ''
        scrollTo({ top: ry - H / 2, behavior: 'instant' })
        dispatchEvent(new Event('robots:parked'))
        html.style.scrollBehavior = ''
        hud.hidden = true
        driving = false
        // park, then drive home to the floor on its own
        driven.home = homeSpot(driven)
        driven = null
        layout()
      },
    }
  }

  function homeSpot(r) {
    const m = r.spec.r + 10
    return {
      x: floorBox.x0 + m + Math.random() * Math.max(1, floorBox.x1 - floorBox.x0 - 2 * m),
      y: floorBox.y0 + m + Math.random() * Math.max(1, floorBox.y1 - floorBox.y0 - 2 * m),
    }
  }

  /* --- input ------------------------------------------------------------------------------ */
  const ray = new Raycaster()
  const ndc = new Vector2()
  const ground = new Plane(new Vector3(0, 1, 0), 0)
  const hit = new Vector3()

  function toNdc(clientX, clientY) {
    const b = canvas.getBoundingClientRect()
    ndc.set((clientX - b.left) / b.width * 2 - 1, -(clientY - b.top) / b.height * 2 + 1)
    ray.setFromCamera(ndc, camera)
    return b
  }
  function groundAt(clientX, clientY) {
    toNdc(clientX, clientY)
    return ray.ray.intersectPlane(ground, hit) ? { x: hit.x, y: hit.z } : null
  }
  function pick(clientX, clientY) {
    const b = canvas.getBoundingClientRect()
    if (clientX < b.left || clientX > b.right || clientY < b.top || clientY > b.bottom) return null
    toNdc(clientX, clientY)
    return ray.intersectObjects(pickable, false)[0]?.object.userData.robot || null
  }

  const tip = document.createElement('div')
  tip.className = 'robot-tip'
  tip.hidden = true
  document.body.append(tip)

  let grab = null
  let lastTap = { r: null, t: 0 }
  let hop = 0

  function onDown(e) {
    if (driving) {
      if (trans || e.target.closest('.drive-hud') || document.querySelector('dialog[open]')) return
      if (e.pointerType === 'mouse' && e.button !== 0) return
      e.preventDefault()
      steer = { id: e.pointerId, x: e.clientX, y: e.clientY }
      return
    }
    if (e.pointerType === 'mouse' && e.button !== 0) return
    if (e.target.closest('a, button, input, select, summary, dialog')) return
    const r = pick(e.clientX, e.clientY)
    if (!r) return
    e.preventDefault()
    const now = performance.now()
    if (lastTap.r === r && now - lastTap.t < 400) {
      clearTimeout(hop)
      lastTap = { r: null, t: 0 }
      grab = null
      r.held = null
      enterDrive(r)
      return
    }
    lastTap = { r, t: now }
    grab = { r, x: e.clientX, y: e.clientY, lifted: false }
    html.style.cursor = 'grabbing'
  }

  function onMove(e) {
    if (driving) {
      if (steer && e.pointerId === steer.id) { steer.x = e.clientX; steer.y = e.clientY }
      return
    }
    if (grab) {
      if (!grab.lifted && Math.hypot(e.clientX - grab.x, e.clientY - grab.y) < 5) return
      grab.lifted = true
      tip.hidden = true
      const p = groundAt(e.clientX, e.clientY)
      if (!p) return
      const r = grab.r
      const b = r.home ? worldBox : floorBox
      r.ai = null
      r.held = { x: clamp(p.x, b.x0, b.x1), y: clamp(p.y, b.y0, b.y1), z: r.alt + 34 }
      wake()
      return
    }
    if (e.pointerType !== 'mouse') return
    const r = pick(e.clientX, e.clientY)
    html.style.cursor = r ? 'grab' : ''
    if (!r) { tip.hidden = true; return }
    tip.innerHTML = `<b>${r.spec.name}</b><span>${r.spec.note}</span><em>Click to jump. Drag to throw. Double-click to drive.</em>`
    tip.style.transform = `translate(${Math.min(e.clientX + 16, innerWidth - 280)}px, ${e.clientY + 18}px)`
    tip.hidden = false
  }

  function onUp(e) {
    if (steer && e.pointerId === steer.id) steer = null
    if (!grab) return
    const r = grab.r
    // a click that never became a drag is a hop, unless a second click makes it a drive
    if (!grab.lifted) { clearTimeout(hop); hop = setTimeout(() => { jump(r); wake() }, 280) }
    r.held = null
    grab = null
    html.style.cursor = ''
  }

  const KEYMAP = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ShiftLeft: 'brake', ShiftRight: 'brake' }
  function onKey(e) {
    if (!driving || trans || document.querySelector('dialog[open]')) return
    const down = e.type === 'keydown'
    const onHud = e.target.closest?.('.drive-hud button')
    if (e.code === 'Space' && !onHud) {
      e.preventDefault()
      if (down && !e.repeat) jump(driven)
      return
    }
    if (KEYMAP[e.code]) {
      keys[KEYMAP[e.code]] = down ? 1 : 0
      e.preventDefault()
      return
    }
    if (!down) return
    if (e.key === 'Escape') { e.preventDefault(); exitDrive() }
    else if (e.key === 'Enter' && !onHud) { e.preventDefault(); zone?.act() }
    else if (e.code === 'KeyC') { chase = !chase; cam.yaw = driven.h; updateHud() }
  }

  // a click on the tilted page while driving is a steering gesture, not a link
  function swallow(e) {
    if (driving && e.isTrusted && world.contains(e.target)) { e.preventDefault(); e.stopPropagation() }
  }

  function driveCommand(r) {
    if (trans || document.querySelector('dialog[open]')) return { x: 0, y: 0, brake: true }
    let x = keys.right - keys.left
    let y = keys.down - keys.up
    if (x || y) {
      autopilot = null
      const m = Math.hypot(x, y)
      const c = Math.cos(-view.phi)
      const s = Math.sin(-view.phi)
      return { x: (x * c - y * s) / m, y: (x * s + y * c) / m, brake: !!keys.brake }
    }
    if (steer) {
      autopilot = null
      const p = groundAt(steer.x, steer.y)
      if (p) return arrive(r, p.x, p.y, 1, 160)
    }
    if (autopilot) {
      if (Math.hypot(autopilot.x - r.x, autopilot.y - r.y) < 30) autopilot = null
      else return arrive(r, autopilot.x, autopilot.y, 1, 160)
    }
    return { x: 0, y: 0, brake: !!keys.brake }
  }

  /* --- simulation and drawing ------------------------------------------------------------ */
  function update(dt) {
    clock += dt
    for (const r of robots) {
      let cmd
      let bounds = floorBox
      if (r === driven) {
        cmd = driveCommand(r)
        bounds = worldBox
      } else if (r.home) {
        bounds = worldBox
        if (r.held) cmd = { x: 0, y: 0 }
        else {
          cmd = arrive(r, r.home.x, r.home.y, .9, 120)
          const inside = r.x > floorBox.x0 + r.spec.r && r.x < floorBox.x1 - r.spec.r &&
                         r.y > floorBox.y0 + r.spec.r && r.y < floorBox.y1 - r.spec.r
          if (inside && Math.hypot(r.home.x - r.x, r.home.y - r.y) < 40) { r.home = null; r.ai = null }
        }
      } else if (reduced || r.held) {
        cmd = { x: 0, y: 0 }
      } else {
        cmd = wander(r, floorBox, dt)
      }
      const speed = Math.hypot(r.vx, r.vy)
      if (stepRobot(r, cmd, dt, bounds) && speed > 160) bump(r.x, r.y, speed)
      leaveTracks(r, dt)
      if (r.impact > 260 && !r.held) { bump(r.x, r.y, r.impact); r.impact = 0 }
    }
    for (const h of collide(robots)) bump(h.x, h.y, h.s)

    for (const ring of rings) {
      if (ring.t >= 1) continue
      ring.t = Math.min(1, ring.t + dt * 2.2)
      const s = (12 + ring.t * 42) * ring.k
      ring.m.scale.set(s, s, 1)
      ring.m.material.opacity = (1 - ring.t) * .8
      ring.m.visible = ring.t < 1
    }

    if (driving && !trans) {
      const r = driven
      const follow = 1 - Math.exp(-(reduced ? 30 : 4) * dt)
      const lead = reduced ? 0 : .3
      cam.down += (clamp(r.vy / r.spec.vmax, 0, 1) - cam.down) * (1 - Math.exp(-1.5 * dt))
      cam.x += (r.x + r.vx * lead - cam.x) * follow
      cam.y += (r.y + r.vy * (lead + cam.down * .35) - cam.y) * follow
      cam.yaw += wrap(r.h - cam.yaw) * (1 - Math.exp(-2.2 * dt))
      let best = null
      for (const z of zones) {
        if (r.x < z.x0 - 6 || r.x > z.x1 + 6 || r.y < z.y0 - 6 || r.y > z.y1 + 6) continue
        if (!best || (z.x1 - z.x0) * (z.y1 - z.y0) < (best.x1 - best.x0) * (best.y1 - best.y0)) best = z
      }
      setZone(best)
      updateHud()
    }
  }

  function currentView(dt) {
    if (trans) {
      trans.t = trans.dur ? Math.min(1, trans.t + dt / trans.dur) : 1
      const e = ease(trans.t)
      const to = trans.to || driveView()
      lean = lerp(trans.leanFrom, trans.leanTo, e)
      const f = trans.from
      view = {
        cx: lerp(f.cx, to.cx, e), cy: lerp(f.cy, to.cy, e), P: lerp(f.P, to.P, e), th: lerp(f.th, to.th, e),
        phi: f.phi + wrap(to.phi - f.phi) * e, rx: lerp(f.rx, to.rx, e), ry: lerp(f.ry, to.ry, e),
      }
      if (trans.t >= 1) {
        const done = trans.done
        trans = null
        if (done) { done(); return flatView() }
      }
      return view
    }
    lean = driving ? DRIVE_LEAN : LEAN
    view = driving ? driveView() : flatView()
    return view
  }

  function draw(r, m, dt) {
    m.root.position.set(r.x, 0, r.y)
    m.lean.rotation.x = -lean
    const b = m.body
    b.rotation.y = -r.h
    b.rotation.z = r.pitch
    b.rotation.x = r.roll
    const squash = Math.min(.14, r.impact / 3000)
    b.scale.set(1 + squash * .5, 1 - squash, 1 + squash * .5)
    let y = r.z
    const k = r.spec
    if (k.drive === 'air') {
      y += 10 + Math.sin(clock * 2.3 + r.x * .01) * 1.6
      const spin = 40 + Math.hypot(r.vx, r.vy) * .05
      m.parts.props.forEach((p, i) => { p.rotation.y += (i === 0 || i === 3 ? 1 : -1) * spin * dt })
    } else if (k.drive === 'legs') {
      y += -r.gait * 1.4 * (.5 - .5 * Math.cos(r.phase * Math.PI * 4))
      const f = feet(r)
      m.parts.legs.forEach((leg, i) => {
        const [fx, fz, lift] = f[i]
        const depth = 44 - 3.3 - lift
        leg.abd.rotation.x = -Math.atan2(fz, depth)
        const side = Math.hypot(depth, fz)
        const d = Math.min(Math.hypot(fx, side), 26 + 28 - .01)
        const alpha = Math.atan2(fx, side)
        const beta = Math.acos(clamp((26 * 26 + d * d - 28 * 28) / (2 * 26 * d), -1, 1))
        const bend = Math.PI - Math.acos(clamp((26 * 26 + 28 * 28 - d * d) / (2 * 26 * 28), -1, 1))
        leg.thigh.rotation.z = alpha - beta
        leg.knee.rotation.z = bend
      })
    } else {
      m.parts.wheels.forEach((w, i) => { w.rotation.z = -r.wheels[i] })
    }
    b.position.y = y
    const s = k.r * 2.3 * (1 + r.z / 160)
    m.blob.position.set(r.x, .3, r.y)
    m.blob.rotation.y = -r.h
    m.blob.scale.set(s * 1.15, 1, s * .85)
    m.blob.material.opacity = (driving ? .2 : .3) * Math.max(0, 1 - r.z / 180)
  }

  function render(dt) {
    const v = currentView(dt)
    if (mode === 'screen' && (driving || trans)) world.style.transform = cssOf(v)
    applyCamera(v, box0.W, box0.H)
    const real = lean < .15
    sun.castShadow = real
    shadowPlane.visible = real
    const fx = driving ? cam.x : v.rx
    const fy = driving ? cam.y : v.ry
    sun.target.position.set(fx, 0, fy)
    sun.position.copy(sun.target.position).add(SUN_DIR)
    shadowPlane.position.set(fx, 0, fy)
    trackMat.uniforms.uTime.value = clock
    wallTime.value = clock
    setWalls(floorWalls, floorBox, robots.filter((r) => r !== driven && !r.home))
    setWalls(pageWalls, worldBox, robots.filter((r) => r === driven || r.home))
    for (const r of robots) draw(r, models.get(r), dt)
    renderer.render(scene, camera)
  }

  /* --- loop --------------------------------------------------------------------------------
     Runs while the floor is on screen, or while something happens in screen
     mode. Stops otherwise, so a reader deep in the page pays nothing. */
  let running = false
  let raf = 0
  let last = 0
  let onScreen = false

  function frame(now) {
    if (!running) return
    // a frame timestamp can predate the performance.now() taken in wake()
    const dt = clamp((now - last) / 1000, 0, 1 / 20)
    last = now
    const n = Math.ceil(dt / (1 / 120))
    for (let i = 0; i < n; i++) update(dt / n)
    if (mode === 'screen' && !driving && !trans && !robots.some((r) => r.home)) setMode('yard')
    render(dt)
    if (mode === 'yard' && !onScreen) { running = false; return }
    raf = requestAnimationFrame(frame)
  }

  function wake() {
    if (running || document.hidden) return
    if (mode === 'yard' && !onScreen) return
    running = true
    last = performance.now()
    raf = requestAnimationFrame(frame)
  }

  function refreshTheme() {
    const cs = getComputedStyle(html)
    const ink = cs.getPropertyValue('--ink').trim() || '#14231b'
    const dark = html.dataset.theme === 'dark'
    trackMat.uniforms.uColor.value.set(ink)
    trackMat.uniforms.uAlpha.value = dark ? .2 : .14
    wallColor.value.set(dark ? '#59c3ff' : '#2f9bff')
    shadowPlane.material.color.set(dark ? '#000000' : ink)
    shadowPlane.material.opacity = dark ? .35 : .16
    for (const m of models.values()) m.blob.material.color.set(dark ? '#000000' : ink)
    hemi.groundColor.set(dark ? '#3e3c37' : '#b8ad93')
    if (!running) render(0)
  }

  /* --- start -------------------------------------------------------------------------------- */
  layout()
  robots.forEach((r, i) => {
    const span = floorBox.x1 - floorBox.x0
    r.x = floorBox.x0 + span * (i + .5) / robots.length
    r.y = (floorBox.y0 + floorBox.y1) / 2 + (Math.random() - .5) * 50
  })
  refreshTheme()
  canvas.style.display = 'block'

  new IntersectionObserver((entries) => {
    onScreen = entries[0].isIntersecting
    wake()
  }, { rootMargin: '100px' }).observe(canvas)
  new ResizeObserver(() => {
    if (driving) { measureWorld(); buildStops() }
    layout()
    if (!running) render(0)
  }).observe(document.body)
  addEventListener('resize', () => { layout(); if (driving) { measureWorld(); buildStops() } })
  document.addEventListener('visibilitychange', () => { if (document.hidden) running = false; else wake() })
  document.addEventListener('pointerdown', onDown)
  addEventListener('pointermove', onMove, { passive: true })
  addEventListener('pointerup', onUp)
  addEventListener('pointercancel', onUp)
  addEventListener('keydown', onKey)
  addEventListener('keyup', onKey)
  addEventListener('blur', () => { Object.keys(keys).forEach((k) => { keys[k] = 0 }); steer = null })
  document.addEventListener('click', swallow, true)
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); running = false })
  button?.addEventListener('click', () => enterDrive(robots.find((r) => r.kind === 'jackal') || robots[0]))
  wake()

  const api = { refreshTheme, enterDrive, exitDrive }
  if (import.meta.env?.DEV) {
    window.__robots = Object.assign(api, { robots, camera, scene, box: () => box0, state: () => ({ driving, trans: !!trans, zone: zone?.label || null, cam: { ...cam }, mode }) })
  }
  return api
}
