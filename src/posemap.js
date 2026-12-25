/* ==========================================================================
   One real drive, four sources of poses. The office map, the true path, and
   every pose come from the project's own run on lt_changes_dynamics_0 of
   LILocBench, one pose per second. The visitor picks where the poses come
   from and can draw the map repair that those poses would make.
   public/projects/loc-run.json holds positions in centimetres from the top
   left corner of the crop. loc-run.png holds the 5 cm map cells, red for
   walls, green and blue as one bit per source for added and removed cells.
   WRONG holds the numbers in the report. The maths is pure, so a headless
   test can check the data against them.
   ========================================================================== */

export const SOURCES = ['odo', 'filt', 'ls', 'cau']
export const LIMIT = 60          // cm, a pose further off than this is wrong
export const WRONG = { odo: 56.8, filt: 34.2, ls: 11.6, cau: 0 }

const TEXT = {
  odo: 'Wheel odometry never jumps, but it drifts, and nothing pulls it back.',
  filt: 'On the old map the filter jumps into rooms the robot never entered. The scan fits better there.',
  ls: 'With plain least squares, a few wrong anchors bend parts of the path.',
  cau: 'With the Cauchy cost the wrong anchors lose their weight. Half of the poses are within 5 cm of the truth.',
}
const REPAIR = {
  bad: ' Wrong poses also add and remove the wrong cells.',
  cau: ' The repaired map explains 88.4% of the scan points of another session, against 76.7% for the old map.',
}
export const finding = (src, repair) => TEXT[src] + (repair ? REPAIR[src] || REPAIR.bad : '')

/* Distance of every pose of one source from the truth, in cm. */
export function errors(run, src) {
  const [x, y] = run[src], [tx, ty] = run.truth
  return x.map((v, i) => Math.hypot(v - tx[i], y[i] - ty[i]))
}

const SPEED = 9                  // seconds of the drive per second on screen
const MORPH = 0.8

export function createPoseMap(canvas, opts = {}) {
  const root = opts.root || canvas.parentElement
  const ctx = canvas.getContext('2d')
  if (!ctx) return null

  const buttons = [...root.querySelectorAll('[data-src]')]
  const repairBox = root.querySelector('[data-repair]')
  const readout = root.querySelector('[data-readout]')
  const bar = root.querySelector('[data-bar]')
  const out = root.querySelector('[data-wrong]')

  let src = 'filt'
  let repair = repairBox?.checked || false
  let run = null, cells = null, layers = null, err = null
  let from = null, morph = 1     // poses of the previous source, while they slide over
  let t = 100, raf = 0, last = 0
  let w = 1, h = 1
  let c = readColours()

  function readColours() {
    const cs = getComputedStyle(document.documentElement)
    const v = (n) => cs.getPropertyValue(n).trim()
    return { ink: v('--ink'), text: v('--ink-3'), paper: v('--paper-raised'), ok: v('--sprout'), bad: v('--amber'), add: v('--peri'), rem: v('--clay') }
  }

  /* one tinted canvas per layer, so the map follows the theme */
  function tint(test, colour) {
    const cv = document.createElement('canvas')
    cv.width = cells.width; cv.height = cells.height
    const g = cv.getContext('2d')
    g.fillStyle = colour
    for (let i = 0, d = cells.data; i < d.length; i += 4) {
      if (test(d, i)) g.fillRect((i / 4) % cells.width, (i / 4 / cells.width) | 0, 1, 1)
    }
    return cv
  }
  function build() {
    if (!cells) return
    const bit = 1 << SOURCES.indexOf(src)
    layers = {
      walls: tint((d, i) => d[i] > 127, c.ink),
      add: tint((d, i) => d[i + 1] & bit, c.add),
      rem: tint((d, i) => d[i + 2] & bit, c.rem),
    }
  }

  function report() {
    buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.src === src)))
    bar?.style.setProperty('--f', (WRONG[src] / 100).toFixed(3))
    if (out) out.textContent = `${WRONG[src].toFixed(1)}%`
    if (readout) readout.textContent = finding(src, repair)
  }

  function setSource(next) {
    if (next === src) return
    from = run && run[src]
    morph = opts.reduced ? 1 : 0
    src = next
    if (run) err = errors(run, src)
    build(); report(); paint()
  }
  function setRepair(on) { repair = on; report(); paint() }

  buttons.forEach((b) => b.addEventListener('click', () => setSource(b.dataset.src)))
  repairBox?.addEventListener('change', () => setRepair(repairBox.checked))
  report()

  async function load() {
    const img = new Image()
    img.src = '/projects/loc-run.png'
    const [json] = await Promise.all([fetch('/projects/loc-run.json').then((r) => r.json()), img.decode()])
    const cv = document.createElement('canvas')
    cv.width = img.naturalWidth; cv.height = img.naturalHeight
    const g = cv.getContext('2d', { willReadFrequently: true })
    g.drawImage(img, 0, 0)
    cells = g.getImageData(0, 0, cv.width, cv.height)
    run = json
    err = errors(run, src)
    build(); paint()
  }
  load().catch(() => { if (readout) readout.textContent = 'The recorded drive did not load. Reload the page to try again.' })

  function resize() {
    w = canvas.clientWidth || 1
    h = canvas.clientHeight || 1
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    paint()
  }

  function dot(x, y, r, fill, ring) {
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fillStyle = fill
    ctx.fill()
    if (ring) { ctx.strokeStyle = ring; ctx.lineWidth = 2; ctx.stroke() }
  }

  function paint() {
    ctx.clearRect(0, 0, w, h)
    if (!run) return
    const strip = 10
    const s = Math.min(w / run.size[0], (h - strip - 8) / run.size[1])
    const ox = (w - s * run.size[0]) / 2, oy = (h - strip - 8 - s * run.size[1]) / 2
    const X = (v) => ox + v * s, Y = (v) => oy + v * s
    const [tx, ty] = run.truth, [px, py] = run[src]
    const n = tx.length, first = src === 'filt' ? run.first : 0
    const k = 1 - (1 - morph) ** 3
    const at = (i) => from && morph < 1 ? [from[0][i] + (px[i] - from[0][i]) * k, from[1][i] + (py[i] - from[1][i]) * k] : [px[i], py[i]]
    const layer = (cv, a) => { ctx.globalAlpha = a; ctx.drawImage(cv, ox, oy, s * run.size[0], s * run.size[1]); ctx.globalAlpha = 1 }

    layer(layers.walls, repair ? 0.32 : 0.45)
    if (repair) { layer(layers.rem, 1); layer(layers.add, 1) }

    // the true path
    ctx.globalAlpha = repair ? 0.25 : 0.55
    ctx.strokeStyle = c.ink
    ctx.lineWidth = 1
    ctx.beginPath()
    for (let i = 0; i < n; i++) ctx.lineTo(X(tx[i]), Y(ty[i]))
    ctx.stroke()

    // every pose of this source, wrong ones on top
    ctx.globalAlpha = repair ? 0.35 : 0.9
    const r = Math.max(1.5, w * 0.0036)
    for (const wrong of [false, true]) {
      for (let i = first; i < n; i++) {
        if ((err[i] > LIMIT) !== wrong) continue
        const [x, y] = at(i)
        dot(X(x), Y(y), wrong ? r * 1.25 : r, wrong ? c.bad : c.ok)
      }
    }
    ctx.globalAlpha = 1

    // the robot now, where it is and where this source says it is
    const i = Math.min(n - 1, Math.max(first, Math.floor(t)))
    const [ex, ey] = at(i)
    const bad = err[i] > LIMIT
    if (bad) {
      ctx.strokeStyle = c.bad
      ctx.lineWidth = 1.5
      ctx.setLineDash([5, 4])
      ctx.beginPath()
      ctx.moveTo(X(tx[i]), Y(ty[i]))
      ctx.lineTo(X(ex), Y(ey))
      ctx.stroke()
      ctx.setLineDash([])
    }
    dot(X(tx[i]), Y(ty[i]), r * 3.4, c.paper, c.ink)
    dot(X(ex), Y(ey), r * 2.4, bad ? c.bad : c.ok, c.paper)
    if (bad) {
      const label = `${(err[i] / 100).toFixed(1)} m off`
      ctx.font = `600 ${Math.max(11, w * 0.024)}px ui-monospace, monospace`
      const lw = ctx.measureText(label).width
      const lx = Math.min(w - lw - 6, X(ex) + r * 4), ly = Math.max(16, Y(ey) - r * 4)
      ctx.lineWidth = 4
      ctx.lineJoin = 'round'
      ctx.strokeStyle = c.paper
      ctx.strokeText(label, lx, ly)
      ctx.fillStyle = c.bad
      ctx.fillText(label, lx, ly)
    }

    // the whole drive as a strip, wrong seconds in rust
    const sy = h - strip, sw = w / n
    for (let j = 0; j < n; j++) {
      ctx.fillStyle = j < first ? c.text : err[j] > LIMIT ? c.bad : c.ok
      ctx.globalAlpha = j < first ? 0.3 : j <= i ? 1 : 0.4
      ctx.fillRect(j * sw, sy, sw + 0.6, strip)
    }
    ctx.globalAlpha = 1
    ctx.fillStyle = c.ink
    ctx.fillRect(i * sw - 1, sy - 4, 2.5, strip + 4)
  }

  function frame(now) {
    const dt = last ? Math.min((now - last) / 1000, 0.1) : 0
    last = now
    if (run) {
      t += dt * SPEED
      if (t >= run.truth[0].length) t = 0
      morph = Math.min(1, morph + dt / MORPH)
      paint()
    }
    raf = requestAnimationFrame(frame)
  }

  return {
    resize,
    renderOnce: paint,
    start() { if (!raf) { last = 0; raf = requestAnimationFrame(frame) } },
    stop() { cancelAnimationFrame(raf); raf = 0 },
    refreshTheme() { c = readColours(); build(); paint() },
    setSource, setRepair,
  }
}
