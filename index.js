/**
 * 火烧云预报 · Host 半边
 * ============================================================================
 * 这一侧只做三件本机的事：
 *   1. 记住用户选的城市（落盘 $DSH_HOME/sunset-glow/settings.json）；
 *   2. 代浏览器去 Open-Meteo 取数（浏览器直连会碰 CORS，走 Host 最稳）；
 *   3. 把日落时间、分层云量、气溶胶、降水算成一个分数和等级。
 *
 * 文案一句都不在这里 —— 语言在 Client，句子在 locale 里。
 * 接口挂在 /api/sunset-glow 前缀下，只接本机请求，随插件卸载一起摘掉。
 * ============================================================================
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildReport, geocode, sunsetFrameUtc } from './host/forecast.js'
import { grabIrFrame, encodeGrayPng, alignToSlot } from './host/himawari.js'
import { normalizeCity, readSettings, stateDir, writeSettings } from './host/state.js'

const ROUTE = '/api/sunset-glow'
const MAX_BODY = 64 * 1024

/** 云图边长（像素）。前端默认也是这个。 */
const FRAME_SIZE = 320
/** 一张缓存最多算新鲜多久：比这更旧就不拿来顶替用户要的那一张。 */
const FRAME_FRESH_MS = 2 * 60 * 60 * 1000

const frameFile = (dir, utc, city, size) =>
  join(dir, `${utc}_${city.latitude.toFixed(2)}_${city.longitude.toFixed(2)}_${size}.png`)

function readCached(dir, utc, city, size) {
  try {
    return readFileSync(frameFile(dir, utc, city, size))
  } catch {
    return null
  }
}

/** 同一座城、同样大小里最新的一张；比 FRAME_FRESH_MS 还旧就不算。 */
function readLatestCached(dir, city, size) {
  const tail = `_${city.latitude.toFixed(2)}_${city.longitude.toFixed(2)}_${size}.png`
  let names
  try {
    names = readdirSync(dir)
  } catch {
    return null
  }
  const stamps = names
    .filter((n) => n.endsWith(tail) && /^\d{12}_/.test(n))
    .map((n) => n.slice(0, 12))
    .sort()
  for (let i = stamps.length - 1; i >= 0; i -= 1) {
    const utc = stamps[i]
    const ms = Date.parse(`${utc.slice(0, 4)}-${utc.slice(4, 6)}-${utc.slice(6, 8)}T${utc.slice(8, 10)}:${utc.slice(10, 12)}:00Z`)
    if (!Number.isFinite(ms) || Date.now() - ms > FRAME_FRESH_MS) break
    const hit = readCached(dir, utc, city, size)
    if (hit) return { png: hit, utc }
  }
  return null
}

/** 真去拉一张并存盘；这一时刻已经存过就直接返回。 */
async function buildFrame(dir, utc, city, size) {
  const hit = readCached(dir, utc, city, size)
  if (hit) return hit
  const frame = await grabIrFrame({
    timeUtc: utc,
    center: { lat: city.latitude, lon: city.longitude },
    size,
  })
  const png = encodeGrayPng(frame.width, frame.height, frame.gray)
  mkdirSync(dir, { recursive: true })
  writeFileSync(frameFile(dir, utc, city, size), png)
  return png
}

function isLocalRequest(req) {
  const addr = String(req?.socket?.remoteAddress || '')
  return addr === '127.0.0.1' || addr === '::1' || addr.endsWith('127.0.0.1')
}

function sendJson(res, status, payload) {
  if (res.headersSent) {
    res.end()
    return
  }
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(payload))
}

async function readJsonBody(req, limit = MAX_BODY) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('请求体太大')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  return text ? JSON.parse(text) : {}
}

export const name = 'dsh-sunset-glow'
export const inject = ['webServer']

export function apply(ctx) {
  const logger = ctx.logger ?? ctx.getLogger?.('sunset-glow') ?? console

  const routes = {
    // 当前存着的城市。界面一打开先问它。
    'GET /state': async () => ({ ok: true, ...readSettings() }),

    // 换城市：只收坐标和名字，别的一律丢掉。
    'POST /city': async (req) => {
      const body = await readJsonBody(req)
      const city = normalizeCity(body)
      if (!city) throw new Error('城市信息不完整')
      writeSettings({ city })
      return { ok: true, city }
    },

    // 换城市时的搜索。
    'GET /geocode': async (req, url) => {
      const q = url.searchParams.get('q') || ''
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'zh'
      return { ok: true, results: await geocode(q, lang) }
    },

    // 点「刷新」就走这里：取数 + 算分一次做完。
    'GET /forecast': async () => {
      const { city } = readSettings()
      const report = await buildReport(city)
      return { ok: true, report }
    },

    // 云图：取某个 UTC 时刻广州上空的红外图。
    // 返回 PNG 字节 + x-frame-time 响应头（实际用的时刻，可能替你往前挪过）。
    'GET /satellite': async (req, url) => {
      const asked = String(url.searchParams.get('utc') || '')
      if (!/^\d{12}$/.test(asked)) throw new Error('云图要一个 12 位的 UTC 时刻，例如 202612140940')
      const size = Math.min(640, Math.max(160, Number(url.searchParams.get('size')) || FRAME_SIZE))
      const { city } = readSettings()
      const dir = join(stateDir(), 'frames')

      // 1) 要的就是这一刻，而且存过。
      const exact = readCached(dir, asked, city, size)
      if (exact) return { png: exact, utc: asked }

      const askedMs = Date.parse(
        `${asked.slice(0, 4)}-${asked.slice(4, 6)}-${asked.slice(6, 8)}T${asked.slice(8, 10)}:${asked.slice(10, 12)}:00Z`,
      )

      // 2) 要的是还没发生的时刻（日落还没到），或那张图还没发布：先用手上最新的一张。
      //    让用户干等一两分钟去拉一张他本来也等不到的图，没有意义。
      if (Number.isFinite(askedMs) && askedMs > Date.now() - 15 * 60000) {
        const latest = readLatestCached(dir, city, size)
        if (latest) return latest
      }

      // 3) 真去拉。请求的是未来时刻就从「现在 - 15 分钟」往回退——
      //    卫星快照本身有十几分钟发布延迟。
      const floorMs = Date.now() - 15 * 60000
      let lastError = null
      for (let i = 0; i < 6; i += 1) {
        const base = i === 0
          ? (Number.isFinite(askedMs) ? Math.min(askedMs, floorMs) : floorMs)
          : floorMs - (i - 1) * 10 * 60000
        const utc = alignToSlot(new Date(base))
        try {
          return { png: await buildFrame(dir, utc, city, size), utc }
        } catch (error) {
          lastError = error
        }
      }
      throw lastError || new Error('没有能用的卫星图')
    },
  }

  ctx.effect(
    () => ctx.webServer.register({
      kind: 'prefix',
      path: ROUTE,
      handler: async (req, res) => {
        if (!isLocalRequest(req)) {
          sendJson(res, 403, { ok: false, error: '只接本机请求' })
          return
        }
        let url
        try {
          url = new URL(req.url, 'http://127.0.0.1')
        } catch {
          sendJson(res, 400, { ok: false, error: '地址不对' })
          return
        }
        const sub = url.pathname.slice(ROUTE.length) || '/'
        const route = routes[`${req.method} ${sub}`]
        if (!route) {
          sendJson(res, 404, { ok: false, error: `未知接口：${req.method} ${sub}` })
          return
        }
        try {
          const result = await route(req, url)
          // 云图是二进制，其余都是 JSON。
          if (result && result.png) {
            res.writeHead(200, {
              'content-type': 'image/png',
              'content-length': result.png.length,
              'cache-control': 'private, max-age=600',
              // 实际用的卫星时刻 —— 请求的时刻可能还没发布，被往前挪过。
              'x-frame-time': result.utc || '',
              'access-control-expose-headers': 'x-frame-time',
            })
            res.end(result.png)
          } else {
            sendJson(res, 200, result)
          }
        } catch (error) {
          sendJson(res, 400, { ok: false, error: String((error && error.message) || error) })
        }
      },
    }),
    'sunset-glow: /api/sunset-glow 路由',
  )

  // 启动时后台先拉：不阻塞启动，也不吵人。关键是拉对用户真正会点的那一帧 ——
  // 前端要的是「日落 - 5 分钟、对齐节拍」，不是「现在 - 15 分钟」，两者缓存键不同。
  ctx.effect(() => {
    let cancelled = false
    const warm = async () => {
      // 让 DSH 自己先启动完，别抢它开场的几秒。
      await new Promise((resolve) => setTimeout(resolve, 10000))
      if (cancelled) return
      const { city } = readSettings()
      const dir = join(stateDir(), 'frames')
      const done = []

      // 第一优先：日落帧。前端打开时请求的正是这一帧（client.js 的 frameUtc /
      // host/forecast.js 的 sunsetFrameUtc，同一套算法）。要先 buildReport 拿到
      // sunset 和时区；拿不到（断网等）就跳过，退到下面的兜底帧。
      try {
        const report = await buildReport(city)
        const frameUtc = sunsetFrameUtc(report)
        if (frameUtc) {
          await buildFrame(dir, frameUtc, city, FRAME_SIZE)
          done.push(`日落帧 ${frameUtc}`)
        }
      } catch (error) {
        // report 拉不到不致命，兜底帧照拉；不刷红，只留一行。
        logger.log?.(`日落帧预热跳过：${String((error && error.message) || error)}`)
      }
      if (cancelled) return

      // 兜底帧：日落还没到时，/satellite 会回 latest cached（见路由第 2 步），
      // 需要一张「现在 - 15 分钟」的近期图顶着。和关键帧分开缓存，互不影响。
      try {
        const utc = alignToSlot(new Date(Date.now() - 15 * 60000))
        await buildFrame(dir, utc, city, FRAME_SIZE)
        done.push(`兜底帧 ${utc}`)
      } catch (error) {
        logger.log?.(`云图兜底帧预热没成：${String((error && error.message) || error)}`)
      }
      logger.log?.(done.length ? `云图预热好了：${done.join('、')}` : '云图预热没成：两帧都没拉到')
    }
    warm()
    return () => { cancelled = true }
  }, 'sunset-glow: 启动时预热云图')

  logger.log?.(`火烧云预报已加载（城市设置：${readSettings().city.name}）`)
}
