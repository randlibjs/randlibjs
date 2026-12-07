// Throughput benchmark in millions of samples per second: median and interquartile range of
// several timed runs per case, after a warm-up run.
//   node scripts/benchmark.mjs [--runs 7] [--n 1000000] [--generators xoshiro128**,pcg64]
//   node scripts/benchmark.mjs --json baseline.json            save the results
//   node scripts/benchmark.mjs --compare baseline.json [--threshold 0.15]
// --compare exits with status 1 when the median of any case falls more than the threshold
// (a fraction) below the baseline and the interquartile ranges do not overlap. Timings on a
// laptop can vary by 20-40 % between runs: compare on the same idle machine and Node version only.
import { readFileSync, writeFileSync } from 'node:fs'
import { createGenerator } from '../index.js'

const option = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : fallback
}
const RUNS = Number(option('runs', 7))
const N = Number(option('n', 1_000_000))
const THRESHOLD = Number(option('threshold', 0.15))
const GENERATORS = option('generators', 'xoshiro128**,xoshiro128++,xoshiro256++,pcg32,mt19937,pcg64').split(',')
const out64 = new Float64Array(N)
const out32 = new Float32Array(N)

const cases = [
  ['random', (g) => g.random(out64)],
  ['random float32', (g) => g.random(out32, { dtype: 'float32' })],
  ['integers(0, 100)', (g) => g.integers(0, 100, out64)],
  ['standardNormal', (g) => g.standardNormal(out64)],
  ['standardExponential', (g) => g.standardExponential(out64)],
  ['gamma(2.5)', (g) => g.gamma(2.5, 1, out64)],
  ['poisson(30)', (g) => g.poisson(30, out64)],
  ['binomial(1000, 0.3)', (g) => g.binomial(1000, 0.3, out64)],
]

function quantile(sorted, q) {
  const h = (sorted.length - 1) * q
  const lo = Math.floor(h)
  return sorted[lo] + (h - lo) * ((sorted[lo + 1] ?? sorted[lo]) - sorted[lo])
}

function measure(run) {
  run()
  const rates = []
  for (let r = 0; r < RUNS; r++) {
    const t0 = performance.now()
    run()
    rates.push(N / ((performance.now() - t0) / 1000) / 1e6)
  }
  rates.sort((a, b) => a - b)
  return { median: quantile(rates, 0.5), q1: quantile(rates, 0.25), q3: quantile(rates, 0.75) }
}

const results = {}
const cell = (r) => `${r.median.toFixed(1)} ±${((r.q3 - r.q1) / 2).toFixed(1)}`.padStart(20)
console.log(`Node ${process.version}, ${RUNS} runs of ${N} samples; median M/s ± half the IQR`)
console.log('bit generator  ' + cases.map(([name]) => name.padStart(20)).join(''))
for (const bg of GENERATORS) {
  const g = createGenerator(1, bg)
  const row = cases.map(([name, run]) => {
    const r = measure(() => run(g))
    results[`${bg} ${name}`] = r
    return cell(r)
  })
  console.log(bg.padEnd(15) + row.join(''))
}
const mathRandom = measure(() => {
  for (let i = 0; i < N; i++) out64[i] = Math.random()
})
results['Math.random'] = mathRandom
console.log('Math.random    ' + cell(mathRandom))

const jsonPath = option('json')
if (jsonPath) {
  writeFileSync(jsonPath, JSON.stringify({ node: process.version, runs: RUNS, n: N, results }, null, 2))
  console.log(`saved ${jsonPath}`)
}

const comparePath = option('compare')
if (comparePath) {
  const baseline = JSON.parse(readFileSync(comparePath, 'utf8'))
  if (baseline.node !== process.version) {
    console.log(`note: baseline from Node ${baseline.node}, this run Node ${process.version}`)
  }
  const regressions = []
  for (const [key, r] of Object.entries(results)) {
    const before = baseline.results[key]
    if (!before) continue
    const change = r.median / before.median - 1
    // flag only clear slowdowns: the median fell by more than the threshold and the IQRs are disjoint
    if (change < -THRESHOLD && r.q3 < before.q1) regressions.push(`${key}: ${before.median.toFixed(1)} → ${r.median.toFixed(1)} M/s (${(100 * change).toFixed(0)} %)`)
  }
  if (regressions.length > 0) {
    console.log(`\nslower than the baseline by more than ${100 * THRESHOLD} % (interquartile ranges disjoint):\n  ` + regressions.join('\n  '))
    process.exit(1)
  }
  console.log(`\nno case clearly slower than the baseline (threshold ${100 * THRESHOLD} %)`)
}
