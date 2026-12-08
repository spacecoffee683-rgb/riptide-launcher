// 生成启动器图标（纯 Node + zlib，无第三方依赖）
import { deflateSync } from 'node:zlib'
import { writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'

const SIZE = 256
const SS = 3 // 超采样倍数
const W = SIZE * SS
const H = SIZE * SS

function crc32(buf) {
  let c
  const table = []
  for (let n = 0; n < 256; n++) {
    c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  let crc = 0xffffffff
  for (const byte of buf) crc = table[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const typeBuf = Buffer.from(type, 'ascii')
  const body = Buffer.concat([typeBuf, data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

const px = new Float32Array(W * H * 4)

function mix(a, b, t) {
  return a + (b - a) * t
}

function hexToRgb(hex) {
  const v = parseInt(hex.slice(1), 16)
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255]
}

const c1 = hexToRgb('#4cc9f0')
const c2 = hexToRgb('#7c5cff')

const radius = SIZE * 0.22
const cx = SIZE / 2

function insideRoundedRect(x, y, r) {
  const dx = Math.max(Math.abs(x - cx) - (SIZE / 2 - r), 0)
  const dy = Math.max(Math.abs(y - cx) - (SIZE / 2 - r), 0)
  return Math.hypot(dx, dy) <= r
}

for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const sx = x / SS
    const sy = y / SS
    const idx = (y * W + x) * 4
    if (!insideRoundedRect(sx, sy, radius)) continue
    const t = (sx / SIZE) * 0.65 + (sy / SIZE) * 0.35
    let r = mix(c1[0], c2[0], t)
    let g = mix(c1[1], c2[1], t)
    let b = mix(c1[2], c2[2], t)
    // 柔和径向高光
    const d = Math.hypot(sx - SIZE * 0.3, sy - SIZE * 0.24) / (SIZE * 0.55)
    const glow = Math.max(0, 1 - d) * 34
    r += glow
    g += glow
    b += glow

    // 波浪线条（3 条）
    const waves = [
      { y: 0.44, amp: 0.075, phase: 0, width: 0.062, alpha: 0.95 },
      { y: 0.58, amp: 0.06, phase: 1.7, width: 0.05, alpha: 0.7 },
      { y: 0.7, amp: 0.045, phase: 3.1, width: 0.038, alpha: 0.45 },
    ]
    for (const wv of waves) {
      const wy = SIZE * wv.y + Math.sin(sx / SIZE * Math.PI * 2 * 1.15 + wv.phase) * SIZE * wv.amp
      const dist = Math.abs(sy - wy)
      const half = (SIZE * wv.width) / 2
      if (dist < half) {
        const a = wv.alpha * (1 - (dist / half) ** 6)
        r = mix(r, 255, a)
        g = mix(g, 255, a)
        b = mix(b, 255, a)
      }
    }

    px[idx] = Math.min(255, r)
    px[idx + 1] = Math.min(255, g)
    px[idx + 2] = Math.min(255, b)
    px[idx + 3] = 255
  }
}

// 下采样
const out = Buffer.alloc(SIZE * SIZE * 4)
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    let r = 0
    let g = 0
    let b = 0
    let a = 0
    for (let oy = 0; oy < SS; oy++) {
      for (let ox = 0; ox < SS; ox++) {
        const i = ((y * SS + oy) * W + (x * SS + ox)) * 4
        r += px[i]
        g += px[i + 1]
        b += px[i + 2]
        a += px[i + 3]
      }
    }
    const n = SS * SS
    const o = (y * SIZE + x) * 4
    out[o] = Math.round(r / n)
    out[o + 1] = Math.round(g / n)
    out[o + 2] = Math.round(b / n)
    out[o + 3] = Math.round(a / n)
  }
}

// PNG 编码
const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE)
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0
  out.copy(raw, y * (SIZE * 4 + 1) + 1, y * SIZE * 4, (y + 1) * SIZE * 4)
}

const ihdr = Buffer.alloc(13)
ihdr.writeUInt32BE(SIZE, 0)
ihdr.writeUInt32BE(SIZE, 4)
ihdr[8] = 8
ihdr[9] = 6
ihdr[10] = 0
ihdr[11] = 0
ihdr[12] = 0

const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk('IHDR', ihdr),
  chunk('IDAT', deflateSync(raw, { level: 9 })),
  chunk('IEND', Buffer.alloc(0)),
])

const dir = resolve(import.meta.dirname, '..', 'assets')
mkdirSync(dir, { recursive: true })
writeFileSync(resolve(dir, 'icon.png'), png)

// 生成 ICO（单张 256x256 PNG 负载，Windows Vista+ 支持）
const header = Buffer.alloc(6)
header.writeUInt16LE(0, 0)
header.writeUInt16LE(1, 2)
header.writeUInt16LE(1, 4)
const entry = Buffer.alloc(16)
entry[0] = 0
entry[1] = 0
entry[2] = 0
entry[3] = 0
entry.writeUInt16LE(1, 4)
entry.writeUInt16LE(32, 6)
entry.writeUInt32LE(png.length, 8)
entry.writeUInt32LE(22, 12)
writeFileSync(resolve(dir, 'icon.ico'), Buffer.concat([header, entry, png]))

console.log('[icon] written', resolve(dir, 'icon.png'), png.length, 'bytes')
