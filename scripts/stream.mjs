// Writes the raw 32-bit outputs of a bit generator to stdout as little-endian words, for
// external statistical batteries. Nothing else is printed to stdout.
//   node scripts/stream.mjs <bit generator> <seed> [--bytes N]
//   node scripts/stream.mjs xoshiro256++ 42 | RNG_test stdin32 -tlmax 1TB      (PractRand)
//   node scripts/stream.mjs pcg32 1 --bytes 1e9 > pcg32.bin                     (TestU01, dieharder)
// Without --bytes it runs until the reader closes the pipe.
import { createBitGenerator } from '../index.js'

const args = process.argv.slice(2)
const flag = args.indexOf('--bytes')
const limit = flag >= 0 ? Number(args.splice(flag, 2)[1]) : Infinity
const [name = 'xoshiro128**', seedArg = '1'] = args
if (!(limit >= 0) || (limit !== Infinity && limit % 4 !== 0)) {
    console.error('--bytes must be a non-negative multiple of 4.')
    process.exit(2)
}
// integer seeds as numbers when exact (so mt19937 uses init_genrand), else as bigints
const parseSeed = (s) => !/^\d+$/.test(s) ? s : Number.isSafeInteger(Number(s)) ? Number(s) : BigInt(s)
const bitGenerator = createBitGenerator(name, parseSeed(seedArg))

const WORDS = 1 << 16
const buffer = new Uint32Array(WORDS)
const view = new DataView(buffer.buffer)
const littleEndian = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1
let remaining = limit / 4

process.stdout.on('error', (error) => {
    if (error.code === 'EPIPE') process.exit(0)
    throw error
})

function fill(n) {
    for (let i = 0; i < n; i++) {
        const x = bitGenerator.nextUint32()
        if (littleEndian) buffer[i] = x
        else view.setUint32(4 * i, x, true)
    }
}

while (remaining > 0) {
    const n = Math.min(WORDS, remaining)
    fill(n)
    remaining -= n
    const chunk = Buffer.from(buffer.buffer, 0, 4 * n)
    if (!process.stdout.write(remaining > 0 ? Buffer.from(chunk) : chunk)) {
        await new Promise((resolve) => process.stdout.once('drain', resolve))
    }
}
