import assert from 'node:assert/strict'
import { futureWeights, ambiguity, finding, MEASURED, P_LEVELS } from './src/ballwall.js'

for (const p of P_LEVELS) {
  for (const cue of [false, true]) {
    for (const outcome of ['cont', 'back']) {
      const w = futureWeights(p, cue, outcome)
      assert.ok(Math.abs(w.cont + w.back - 1) < 1e-12, 'weights sum to 1')
    }
  }
}

assert.deepEqual(futureWeights(0.5, false, 'back'), { cont: 0.5, back: 0.5 }, 'no cue leaves both futures open')
assert.deepEqual(futureWeights(0.25, true, 'back'), { cont: 0, back: 1 }, 'a cue collapses to the true branch')
assert.deepEqual(futureWeights(0.25, true, 'cont'), { cont: 1, back: 0 })
assert.equal(ambiguity(0, false), 0, 'p = 0 has no ambiguity')
assert.equal(ambiguity(0.5, false), 1, 'p = 0.5 is the maximum')
assert.ok(ambiguity(0.25, false) > 0 && ambiguity(0.25, false) < 1)
assert.equal(ambiguity(0.5, true), 0, 'a cue removes ambiguity')

// the measured numbers back the claims made in the copy
const share = (m) => { const { A, F } = finding(m, 0.5, false); return Math.round(100 * A / (A + F)) }
assert.deepEqual(['tfull', 'slot', 'gru', 'ssm'].map(share), [79, 82, 87, 88], '79 to 88 percent for the four best')
for (const [i, p] of P_LEVELS.entries()) {
  assert.ok(Math.abs(MEASURED.A[i] / MEASURED.A[2] - ambiguity(p, false)) < 0.02, 'measured A follows p(1 - p)')
  for (const m of Object.keys(MEASURED.F)) for (const cue of [false, true]) {
    const { A, F, text } = finding(m, p, cue)
    assert.ok(F > 0 && A + F <= 55 && text.length > 20, `${m} fits the meter`)
    assert.ok(!cue || A === 0, 'a shown cue leaves no ambiguity')
  }
}

console.log('ok  ball and wall weights sum to 1, cue collapses the branch, ambiguity peaks at p = 0.5')
