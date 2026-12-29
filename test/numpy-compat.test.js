import { describe, test, expect } from 'vitest'
import { SeedSequence, PCG64, createGenerator, seed, random, getState, setState } from '../index.js'

// Reference values produced with numpy 2.x (see scripts/make_reference.py for scipy data)
describe('SeedSequence (numpy.random.SeedSequence)', () => {
  test('generate_state for integer, big and array entropy', () => {
    expect(new SeedSequence(42).generateState64(4).map(String)).toEqual(
      ['11465652750463011511', '15382171918060459190', '9018504550953525431', '3703499796004394495'])
    expect(new SeedSequence(2n ** 70n + 5n).generateState64(4).map(String)).toEqual(
      ['726263078096862806', '7809400558599790184', '11174137857383931066', '8975618194489585486'])
    expect(new SeedSequence([1, 2, 3]).generateState(8)).toEqual(
      [3822189696, 3026158655, 540542919, 1119972918, 171197509, 284685159, 4103278476, 2559395354])
    expect(new SeedSequence(0).generateState(2)).toEqual([2968811710, 3677149159])
  })

  test('spawn matches numpy', () => {
    const child = new SeedSequence(42).spawn(2)[1]
    expect(child.generateState(4)).toEqual([4091952314, 31242083, 366899054, 1794014678])
  })

  test('random entropy and validation', () => {
    expect(new SeedSequence().generateState(1)[0]).not.toBe(new SeedSequence().generateState(1)[0])
    expect(() => new SeedSequence(-1)).toThrow()
    expect(() => new SeedSequence(1.5)).toThrow()
  })
})

describe('PCG64 (numpy default bit generator)', () => {
  test('raw 64-bit outputs match PCG64(42).random_raw(3)', () => {
    const b = new PCG64(42)
    expect([b.nextUint64(), b.nextUint64(), b.nextUint64()].map(String)).toEqual(
      ['14276969152011380360', '8095878257575067585', '15838336090824644132'])
  })

  test('advance matches numpy', () => {
    expect(String(new PCG64(42).advance(1000).nextUint64())).toBe('1144862242765613434')
  })

  test('state round trip, also through JSON and the global seed', () => {
    const b = new PCG64(5)
    b.nextUint32()
    const snapshot = JSON.parse(JSON.stringify(b.getState()))
    const expected = [b.nextUint32(), b.random()]
    const c = new PCG64(1)
    c.setState(snapshot)
    expect([c.nextUint32(), c.random()]).toEqual(expected)
    expect(() => c.setState({})).toThrow()
    seed(3, 'pcg64')
    const st = getState()
    const r = random()
    setState(st)
    expect(random()).toBe(r)
  })
})

describe('createGenerator(seed, "pcg64") reproduces np.random.default_rng(seed)', () => {
  test('random()', () => {
    expect(createGenerator(42, 'pcg64').random(3)).toEqual([0.7739560485559633, 0.4388784397520523, 0.8585979199113825])
    expect(createGenerator(12345, 'pcg64').random(2)).toEqual([0.22733602246716966, 0.31675833970975287])
    expect(createGenerator(2n ** 100n, 'pcg64').random()).toBe(0.004225874802662788)
  })

  test('integers() with small, negative, 64-bit and inclusive ranges', () => {
    const rng = createGenerator(42, 'pcg64')
    expect(rng.integers(0, 10, 5)).toEqual([0, 7, 6, 4, 4])
    expect(rng.integers(0, 2 ** 40, 3)).toEqual([766764256790, 103549089075, 1072708119942])
    const g = createGenerator(7, 'pcg64')
    expect(g.integers(0, 1000, 6)).toEqual([944, 625, 684, 897, 578, 775])
    expect(g.integers(-5, 5, 4)).toEqual([3, -3, -5, -2])
    expect(g.integers(0, 2 ** 33, 2)).toEqual([7503766958, 45228621])
    expect(g.integers(1, 7, 3, true)).toEqual([4, 6, 1])
    expect(g.random()).toBe(0.4679349528437208)
  })

  test('uniform() and array seeds', () => {
    const u = createGenerator(42, 'pcg64').uniform(-3, 5, 2)
    expect(u[0]).toBeCloseTo(3.1916483884477067, 14)
    expect(u[1]).toBeCloseTo(0.5110275180164185, 14)
    expect(createGenerator([1, 2, 3], 'pcg64').integers(0, 2 ** 32, 2)).toEqual([4140415376, 2879656440])
  })
})

describe('numpy Generator distribution parity (pcg64)', () => {
  // np.random.default_rng(42) drawing, in order, the same calls as below
  test('normal, exponential, gamma, beta, binomial, poisson, chisquare', () => {
    const g = createGenerator(42, 'pcg64')
    // bit-identical: ziggurat normal, binomial (inversion and BTPE), Poisson (P1971)
    expect(g.standardNormal(3)).toEqual([0.30471707975443135, -1.0399841062404955, 0.7504511958064572])
    const close = (actual, expected) => actual.forEach((v, i) => expect(Math.abs(v - expected[i])).toBeLessThanOrEqual(4e-15 * Math.abs(expected[i])))
    // equal up to last-bit differences of Math.log/pow versus C's libm
    close(g.standardExponential(3), [0.2797942898515832, 0.08643739969837702, 1.4526605157061507])
    close(g.standardGamma(0.5, 3), [0.7557948464629789, 0.016413102877324694, 0.1374911747747859])
    close(g.standardGamma(3.2, 3), [2.979924431052228, 3.73330785476338, 3.537429789965427])
    close(g.beta(2, 3, 2), [0.5643058890979785, 0.6519194715482499])
    expect(g.binomial(1000, 0.3, 4)).toEqual([319, 287, 303, 315])
    expect(g.binomial(20, 0.2, 4)).toEqual([2, 4, 3, 5])
    expect(g.poisson(55, 3)).toEqual([54, 59, 63])
    expect(g.normal(10, 2, 2)).toEqual([10.233371618281456, 10.437377193458026])
    close(g.chisquare(4, 2), [6.127581239922296, 5.4115180288923215])
    expect(g.binomial(1e12, 0.6, 2)).toEqual([599999835857, 599999958395])
  })

  test('100000 normals sum to the same value as numpy', () => {
    const xs = createGenerator(5, 'pcg64').standardNormal(100000)
    expect(xs.reduce((a, b) => a + b, 0)).toBe(91.06279549240762)
  })
})

describe('SFC64, Philox and PCG64DXSM (numpy bit generators)', async () => {
  const { SFC64, Philox, PCG64DXSM } = await import('../index.js')
  const raw = (g, n) => Array.from({ length: n }, () => String(g.nextUint64()))

  test('raw outputs match numpy random_raw', () => {
    expect(raw(new SFC64(42), 3)).toEqual(['9775594601838723485', '6977463094773878866', '17439770048677797496'])
    expect(raw(new Philox(42), 6)).toEqual(['1587852024645073290', '2611271723512893552', '4982337093617253890',
      '16123152800351476682', '3138981475030020977', '9349039075912046124'])
    expect(raw(new PCG64DXSM(42), 3)).toEqual(['12329818062196000797', '125530269004142706', '12137922674892001441'])
  })

  test('random() and distributions through createGenerator', () => {
    expect(createGenerator(7, 'sfc64').random(2)).toEqual([0.04386058169831253, 0.5872743236851424])
    expect(createGenerator(7, 'philox').random(2)).toEqual([0.46881748695593284, 0.42614583623918467])
    expect(createGenerator(7, 'pcg64dxsm').random(2)).toEqual([0.09710597727685988, 0.8237666169088104])
    const g = createGenerator(3, 'sfc64')
    expect(g.standardNormal(2)).toEqual([-0.03227010887197446, -1.3223879367601985])
    expect(g.integers(0, 100, 3)).toEqual([41, 78, 71])
  })

  test('Philox advance, explicit key and state round trips', () => {
    expect(raw(new Philox(42).advance(10), 2)).toEqual(['13314018475772627179', '13152455771049288516'])
    const p = new Philox(undefined, { key: [1n, 2n], counter: [0n, 0n, 0n, 0n] })
    expect(raw(p, 1)).toEqual(raw(new Philox(undefined, { key: [1, 2] }), 1))
    for (const g of [new SFC64(1), new Philox(1), new PCG64DXSM(1)]) {
      g.nextUint32()
      const snapshot = JSON.parse(JSON.stringify(g.getState()))
      const expected = [g.nextUint32(), g.random(), g.random(), g.random(), g.random()]
      const h = g.clone()
      h.setState(snapshot)
      expect([h.nextUint32(), h.random(), h.random(), h.random(), h.random()]).toEqual(expected)
      expect(() => h.setState({})).toThrow()
    }
    const wrap = new Philox(undefined, { key: [0, 0], counter: [2n ** 64n - 1n, 0n, 0n, 0n] })
    wrap.nextUint64()
    expect(wrap.counter.map(String)).toEqual(['0', '1', '0', '0'])
  })
})

describe('random(size, { dtype: "float32" }) reproduces numpy Generator.random(dtype=np.float32) (#52)', () => {
  // numpy 2.4.6: np.random.Generator(np.random.<BitGenerator>(42)).random(5, dtype=np.float32)
  test.each([
    ['pcg64', [0.08925092220306396, 0.7739560008049011, 0.6545714735984802, 0.4388784170150757, 0.43301522731781006]],
    ['sfc64', [0.24540334939956665, 0.5299360156059265, 0.4273233413696289, 0.37824898958206177, 0.6091288328170776]],
    ['philox', [0.9252124428749084, 0.08607763051986694, 0.1406564712524414, 0.14155727624893188, 0.40745532512664795]],
    ['pcg64dxsm', [0.5562024116516113, 0.668400764465332, 0.3302779197692871, 0.006805002689361572, 0.01600360870361328]],
  ])('%s', (name, expected) => {
    expect(createGenerator(42, name).random(5, { dtype: 'float32' })).toEqual(expected)
    expect(Array.from(createGenerator(42, name).random(new Float32Array(5), { dtype: 'float32' }))).toEqual(expected)
  })

  test('float32 and float64 draws interleave as numpy (buffered 32-bit halves)', () => {
    const g = createGenerator(7, 'pcg64')
    g.random(null, { dtype: 'float32' })
    expect(g.random()).toBe(0.8972138009695755)
    expect(g.random(3, { dtype: 'float32' })).toEqual([0.6250954270362854, 0.5782924294471741, 0.7756856679916382])
  })

  test('values are exact float32 in [0, 1) and dtype is validated', () => {
    const v = createGenerator(1).random(10000, { dtype: 'float32' })
    expect(v.every((x) => x >= 0 && x < 1 && Math.fround(x) === x)).toBe(true)
    expect(() => random(3, { dtype: 'float16' })).toThrow(/dtype/)
  })
})

describe('sampler corrections of numpy 2.4 to 2.6 (3.0)', () => {
  const sum = (xs) => xs.reduce((a, b) => a + b, 0)
  const close = (actual, expected, tolerance) => actual.forEach((v, i) =>
    expect(Math.abs(v / expected[i] - 1)).toBeLessThanOrEqual(tolerance))

  // The corrected Stirling series changes this stream from draw 4666 onwards.
  test('binomial BTPE follows numpy >= 2.5', () => {
    const x = createGenerator(42, 'pcg64').binomial(500, 0.5, 5000)
    expect(x.slice(4660, 4672)).toEqual([265, 267, 261, 237, 267, 251, 245, 263, 261, 236, 269, 236])
    expect(sum(x)).toBe(1249497)
  })

  test('binomial BTPE regression state of numpy (gh-31238)', () => {
    const g = createGenerator(0, 'pcg64')
    g.setState({ ...g.getState(), state: '339225526786748945562563845880185242573', inc: '114135179160287400024908587472913682319' })
    expect(g.binomial(500, 0.5)).toBe(238)
  })

  // 1 - 1e-16 rounds to 1 - 2^-53, so log(1 - p) is 11 % off; log1p(-p) is exact.
  test('binomial with a tiny p follows numpy >= 2.4', () => {
    expect(sum(createGenerator(42, 'pcg64').binomial(1e15, 1e-16, 20000))).toBe(2013)
    expect(sum(createGenerator(42).binomial(1e15, 5e-17, 20000))).toBeGreaterThan(0)
  })

  test('poisson with a large lambda follows numpy >= 2.6', () => {
    expect(createGenerator(42, 'pcg64').poisson(1e15, 6)).toEqual([1000000026733235, 1000000038765643,
      999999950411381, 1000000025236309, 999999958714002, 999999988278723])
    expect(createGenerator(42, 'pcg64').poisson(1e12, 620).slice(610, 618)).toEqual([999999730161, 1000000438430,
      1000000385722, 999999805535, 1000000096881, 1000002556230, 1000000608552, 1000001541478])
  })

  test('poisson variance stays equal to lambda up to 1e15', () => {
    const n = 200000
    const d = createGenerator(5).poisson(1e15, n).map((v) => v - 1e15)
    const mean = sum(d) / n
    const variance = sum(d.map((v) => (v - mean) ** 2)) / n
    // standard error sqrt(2 / n) = 0.0032; it was 1.038 before
    expect(Math.abs(variance / 1e15 - 1)).toBeLessThan(0.016)
  })

  // mpmath, 60 digits, from the normals and uniforms of default_rng(42)
  test('wald keeps full precision when mean >> scale', () => {
    close(createGenerator(42, 'pcg64').wald(1e9, 2.25, 5), [24.231979996245634, 3.995191552316994, 0.5910882317896121, 137.6721628625775, 7970.713304717016], 1e-14)
    close(createGenerator(42, 'pcg64').wald(1e4, 1, 5), [10.746634092966998, 1.7750104039064714, 0.26269207913641185, 60.45012061446806, 2171.239103774982], 1e-14)
    expect(createGenerator(1).wald(1e9, 2.25, 100000).every((v) => v > 0)).toBe(true)
  })

  test('wald returns the mean when scale / normal^2 overflows', () => {
    const g = createGenerator(1)
    expect(g.wald(1e-300, 1e10, 100).every((v) => Math.abs(v / 1e-300 - 1) < 1e-12)).toBe(true)
  })

  // numpy.random.RandomState keeps its old formulas on purpose, so mt19937 does too
  test('mt19937 still reproduces RandomState', () => {
    const g = () => createGenerator(42, 'mt19937')
    expect(sum(g().binomial(500, 0.5, 20000))).toBe(4999481)
    expect(sum(g().binomial(1e15, 1e-16, 20000))).toBe(1971)
    expect(g().poisson(1e15, 5)).toEqual([1000000022000035, 999999963719928, 999999934415903, 1000000009096922, 1000000034480080])
    close(g().wald(1e6, 1, 4), [4.053057637065649, 52.30394526734017, 18.238257325720042, 18.240814824821427], 1e-12)
  })
})

describe('invalid states and negative arguments', () => {
  const NAMES = ['xoshiro128**', 'xoshiro128++', 'xoshiro256++', 'pcg32', 'mt19937', 'pcg64', 'pcg64dxsm', 'sfc64', 'philox']
  // a snapshot of another point of another stream, so that a partial restore is visible
  const other = (name) => {
    const g = createGenerator(2, name)
    g.random(5)
    return g.getState()
  }
  const rejects = (name, change) => {
    const g = createGenerator(1, name)
    g.random(3)
    const before = g.getState()
    expect(() => g.setState({ ...other(name), ...change })).toThrow()
    expect(g.getState()).toEqual(before)
    expect(g.random(10)).toEqual(createGenerator(1, name).random(13).slice(3))
  }

  test.each([
    ['pcg64', { inc: 'x' }], ['pcg64', { state: 'x' }],
    ['pcg64dxsm', { inc: 'x' }], ['pcg64dxsm', { state: 'x' }],
    ['sfc64', { state: ['1', '2', '3', 'x'] }],
    ['philox', { key: ['1', 'x'] }], ['philox', { buffer: ['1', '2', '3', 'x'] }],
    ['philox', { key: ['1'] }], ['philox', { counter: ['1', '2', '3'] }], ['philox', { buffer: ['1'] }],
    ['pcg32', { state: [1] }], ['pcg32', { inc: [1] }],
  ])('%s: a failed setState(%j) leaves the generator unchanged', (name, change) => rejects(name, change))

  // numpy: "state position must be between 0 and 624"
  test.each([-1, 625, 1.5, NaN, '3', undefined])('mt19937 rejects index %s', (index) => rejects('mt19937', { index }))

  // numpy: "buffer_pos must be between 1 and 4"
  test.each([-1, 0, 5, 1.5, NaN, '3'])('philox rejects bufferPos %s', (bufferPos) => rejects('philox', { bufferPos }))

  test('every position a generator can reach is still accepted', () => {
    for (const [name, draws] of [['mt19937', 1300], ['philox', 12]]) {
      const g = createGenerator(3, name).bitGenerator
      for (let i = 0; i < draws; i++) {
        const copy = g.clone()
        expect(copy.nextUint32()).toBe(g.nextUint32())
      }
    }
    for (const name of NAMES) {
      const g = createGenerator(4, name)
      g.setState(JSON.parse(JSON.stringify(other(name))))
      expect(g.getState()).toEqual(other(name))
    }
  })

  test('mt19937 at the limits of index matches numpy', () => {
    const at = (index) => {
      const g = createGenerator(1, 'mt19937').bitGenerator
      g.setState({ ...g.getState(), index })
      return [g.nextUint32(), g.nextUint32()]
    }
    expect(at(0)).toEqual([4194449, 1284266036])
    expect(at(624)).toEqual([1791095845, 4282876139])
  })

  test('Philox advance accepts negative steps, as numpy', async () => {
    const { Philox } = await import('../index.js')
    const raw = (g) => Array.from({ length: 3 }, () => String(g.nextUint64()))
    expect(raw(new Philox(42).advance(-1))).toEqual(['8325030314314475915', '9740503905916979327', '14661952272905906144'])
    const g = new Philox(42)
    for (let i = 0; i < 8; i++) g.nextUint64()
    expect(raw(g.advance(-1))).toEqual(['3138981475030020977', '9349039075912046124', '6107599588486284256'])
    expect(raw(new Philox(42).advance(2n ** 70n).advance(-(2n ** 70n)))).toEqual(raw(new Philox(42)))
  })

  test('SeedSequence.spawn validates n', () => {
    const s = new SeedSequence(1)
    expect(s.spawn(0)).toEqual([])
    for (const n of [-1, 1.5, NaN, '2', undefined]) {
      expect(() => s.spawn(n)).toThrow(/non-negative integer/)
    }
    expect(s.nChildrenSpawned).toBe(0)
  })
})
