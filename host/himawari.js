
/**
 * Himawari-9 红外云图：从 AWS 公开桶取 AHI-L1b 分块，裁一块以某点为中心的方形，
 * 编码成 PNG 给前端当背景图。
 *
 * 为什么是红外（B13）而不是真彩：火烧云发生在日落那一刻，可见光早就暗了。
 * 红外看云顶温度，白天黑夜都能用。
 *
 * 数据：https://noaa-himawari9.s3.amazonaws.com/AHI-L1b-FLDK/{YYYY}/{MM}/{DD}/{HHMM}/
 * 每 10 分钟一轮，10 个分块，每块 5500 列 x 550 行 uint16。
 * 文件是 bz2，解开后前 1523 字节是自有头，之后才是像素。
 */
import { deflateSync } from 'node:zlib'
import { Readable } from 'node:stream'
import unbzip2 from 'unbzip2-stream'

const BUCKET = 'https://noaa-himawari9.s3.amazonaws.com/AHI-L1b-FLDK'
const COLS = 5500
const ROWS_PER_SEG = 550
const N_SEG = 10

/* 地球静止投影常数（AHI 2km）。K 是「像素 / 度扫描角」。 */
const SUB_LON = 140.7
const SAT_H = 42164.0
const R_EQ = 6378.137
const R_POL = 6356.7523
const K_PX = 40923202.0 / 65536.0 / 2
const COFF = 2750.5
const C1 = (R_POL / R_EQ) ** 2
const C2 = 1 - C1

/** 经纬度 -> 全圆盘 2km 行/列（浮点）。圆盘外返回 null。 */
export function project(lat, lon) {
  const la = (lat * Math.PI) / 180
  const lo = ((lon - SUB_LON) * Math.PI) / 180
  const cl = Math.atan(C1 * Math.tan(la))
  const rl = R_POL / Math.sqrt(1 - C2 * Math.cos(cl) ** 2)
  const r1 = SAT_H - rl * Math.cos(cl) * Math.cos(lo)
  const r2 = -rl * Math.cos(cl) * Math.sin(lo)
  const r3 = rl * Math.sin(cl)
  const rn = Math.sqrt(r1 * r1 + r2 * r2 + r3 * r3)
  const y = Math.asin(-r3 / rn)
  const x = Math.atan2(-r2, r1)
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return { row: COFF + (y * 180 / Math.PI) * K_PX, col: COFF + (x * 180 / Math.PI) * K_PX }
}

/**
 * 裁剪范围真正压到哪几个分块。
 * 320 像素 = 320 行（2km），比一整段 550 行还窄，所以通常只下一块；
 * 压在段边界上才多下一块。少下一块就少 2.4MB、少 3 倍等待。
 */
function segmentsFor(center, size) {
  const p = project(center.lat, center.lon)
  if (!p) throw new Error('这个位置在全圆盘外，Himawari 看不到')
  const top = Math.floor(p.row - Math.floor(size / 2))
  const bottom = Math.floor(p.row + Math.ceil(size / 2))
  const first = Math.max(1, Math.floor(top / ROWS_PER_SEG) + 1)
  const last = Math.min(N_SEG, Math.floor(bottom / ROWS_PER_SEG) + 1)
  const out = []
  for (let s = first; s <= last; s += 1) out.push(s)
  return out
}

function segUrl(timeUtc, seg) {
  const y = timeUtc.slice(0, 4), m = timeUtc.slice(4, 6), d = timeUtc.slice(6, 8), hm = timeUtc.slice(8, 12)
  const name = 'HS_H09_' + y + m + d + '_' + hm + '_B13_FLDK_R20_S' + String(seg).padStart(2, '0') + '10.DAT.bz2'
  return { url: BUCKET + '/' + y + '/' + m + '/' + d + '/' + hm + '/' + name, name }
}

async function fetchSegment(timeUtc, seg) {
  const { url } = segUrl(timeUtc, seg)
  // 这块网络到 S3 有时很慢（实测 2.4MB 要近一分钟），别一超时就判死。
  const res = await fetch(url, { signal: AbortSignal.timeout(150000) })
  if (!res.ok) throw new Error('取卫星数据失败 HTTP ' + res.status + '（' + url.split('/').pop() + '）')
  return Buffer.from(await res.arrayBuffer())
}

function unbzip(buf) {
  return new Promise((resolve, reject) => {
    const chunks = []
    Readable.from(buf).pipe(unbzip2())
      .on('data', (c) => chunks.push(c))
      .on('end', () => resolve(Buffer.concat(chunks)))
      .on('error', reject)
  })
}

/** 解一块：返回 { rows, cols, data: Uint16Array, firstRow }，firstRow 是该块第一行的全局行号。 */
async function loadSegment(timeUtc, seg) {
  const compressed = await fetchSegment(timeUtc, seg)
  const raw = await unbzip(compressed)
  const pixels = COLS * ROWS_PER_SEG
  const headerLen = raw.length - pixels * 2
  if (headerLen < 0) throw new Error('分块大小不对：' + raw.length)
  const data = new Uint16Array(pixels)
  for (let i = 0; i < pixels; i += 1) data[i] = raw.readUInt16LE(headerLen + i * 2)
  return { rows: ROWS_PER_SEG, cols: COLS, data, firstRow: (seg - 1) * ROWS_PER_SEG }
}

/**
 * 取一张以 center 为中心、边长 size 像素（2km/像素）的红外灰度图。
 * 返回 { width, height, gray: Uint8Array }，gray 已做反色（亮 = 冷云顶）。
 */
export async function grabIrFrame({ timeUtc, center, size = 320 }) {
  const segs = segmentsFor(center, size)
  const loaded = await Promise.all(segs.map((s) => loadSegment(timeUtc, s)))
  const baseRow = Math.min(...loaded.map((l) => l.firstRow))
  const totalRows = loaded.reduce((n, l) => n + l.rows, 0)

  const p = project(center.lat, center.lon)
  const row0 = Math.round(p.row) - Math.floor(size / 2)
  const col0 = Math.round(p.col) - Math.floor(size / 2)

  const vals = new Float32Array(size * size)
  let sum = 0, n = 0
  for (let r = 0; r < size; r += 1) {
    const globalRow = row0 + r
    for (let c = 0; c < size; c += 1) {
      const col = col0 + c
      let v = NaN
      for (const seg of loaded) {
        const local = globalRow - seg.firstRow
        if (local >= 0 && local < seg.rows && col >= 0 && col < seg.cols) {
          v = seg.data[local * seg.cols + col]
          break
        }
      }
      vals[r * size + c] = v
      if (Number.isFinite(v) && v < 65000) { sum += v; n += 1 }
    }
  }
  if (n === 0) throw new Error('这块区域没有有效像素')

  // 用分位做拉伸：2% / 98% 定两端，再反色让冷云顶变亮。
  const valid = Array.from(vals).filter((v) => Number.isFinite(v) && v < 65000).sort((a, b) => a - b)
  const lo = valid[Math.floor(valid.length * 0.02)]
  const hi = valid[Math.floor(valid.length * 0.98)]
  const span = Math.max(1, hi - lo)
  const gray = new Uint8Array(size * size)
  for (let i = 0; i < gray.length; i += 1) {
    const v = vals[i]
    if (!Number.isFinite(v) || v >= 65000) { gray[i] = 40; continue }
    const t = Math.min(1, Math.max(0, (v - lo) / span))
    gray[i] = Math.round((1 - t) * 255)
  }
  return { width: size, height: size, gray, baseRow, totalRows }
}

/* ───────────── 最小 PNG 编码（灰度 8bit） ───────────── */

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n += 1) {
    let c = n
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}

export function encodeGrayPng(width, height, gray) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8   // bit depth
  ihdr[9] = 0   // color type: grayscale
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const raw = Buffer.alloc(height * (width + 1))
  for (let y = 0; y < height; y += 1) {
    raw[y * (width + 1)] = 0
    Buffer.from(gray.buffer, gray.byteOffset + y * width, width).copy(raw, y * (width + 1) + 1)
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

/** 把 UTC 时刻对齐到 10 分钟（卫星快照的节拍）。 */
export function alignToSlot(date) {
  const d = new Date(Math.floor(date.getTime() / 600000) * 600000)
  const pad = (n) => String(n).padStart(2, '0')
  return d.getUTCFullYear() + pad(d.getUTCMonth() + 1) + pad(d.getUTCDate()) + pad(d.getUTCHours()) + pad(d.getUTCMinutes())
}

