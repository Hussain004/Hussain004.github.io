import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { SOURCES, LIMIT, WRONG, errors, finding } from './src/posemap.js'

const run = JSON.parse(readFileSync('./public/projects/loc-run.json', 'utf8'))
const n = run.truth[0].length
for (const k of ['truth', ...SOURCES]) assert.ok(run[k].every((a) => a.length === n), `${k} has one pose per second`)

// the drawn poses back the numbers shown under them
for (const k of SOURCES) {
  const e = errors(run, k).slice(run.first)
  const share = 100 * e.filter((v) => v > LIMIT).length / e.length
  assert.ok(Math.abs(share - WRONG[k]) < 0.5, `${k}: ${share.toFixed(1)}% wrong in the data, ${WRONG[k]}% on the page`)
  for (const on of [false, true]) assert.ok(finding(k, on).length > 20)
}
const cau = errors(run, 'cau').sort((a, b) => a - b)
assert.ok(cau[n >> 1] < 5, 'half of the graph poses are within 5 cm')

console.log(`ok  ${n} real poses per source, wrong shares match the report`)
