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
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildReport, geocode } from './host/forecast.js'
import { grabIrFrame, encodeGrayPng, alignToSlot } from './host/himawari.js'
import { normalizeCity, readSettings, stateDir, writeSettings } from './host/state.js'

const ROUTE = '/api/sunset-glow'
const MAX_BODY = 64 * 1024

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

    // 云图：给一个 UTC 时刻（YYYYMMDDHHMM），取那一刻广州上空的红外云图。
    // 返回 PNG 字节 + x-frame-time 响应头（实际用的时刻，可能替你往前挪过）。
    'GET /satellite': async (req, url) => {
      const asked = String(url.searchParams.get('utc') || '')
      if (!/^\d{12}$/.test(asked)) throw new Error('云图要一个 12 位的 UTC 时刻，例如 202612140940')
      const size = Math.min(640, Math.max(160, Number(url.searchParams.get('size')) || 320))
      const { city } = readSettings()
      const center = { lat: city.latitude, lon: city.longitude }
      const dir = join(stateDir(), 'frames')

      const cached = (utc) => {
        try {
          return readFileSync(join(dir, `${utc}_${center.lat.toFixed(2)}_${center.lon.toFixed(2)}_${size}.png`))
        } catch {
          return null
        }
      }
      const build = async (utc) => {
        const hit = cached(utc)
        if (hit) return hit
        const frame = await grabIrFrame({ timeUtc: utc, center, size })
        const png = encodeGrayPng(frame.width, frame.height, frame.gray)
        mkdirSync(dir, { recursive: true })
        writeFileSync(join(dir, `${utc}_${center.lat.toFixed(2)}_${center.lon.toFixed(2)}_${size}.png`), png)
        return png
      }

      // 先试请求的时刻。日落还没到、或那张图还没发布（404）就一路往前退，
      // 直到退回「现在 - 15 分钟」为止——卫星快照发布有十几分钟延迟。
      const askedMs = Date.parse(`${asked.slice(0,4)}-${asked.slice(4,6)}-${asked.slice(6,8)}T${asked.slice(8,10)}:${asked.slice(10,12)}:00Z`)
      const floorMs = Date.now() - 15 * 60000
      let lastError = null
      // 第一次用请求的时刻；之后一律从「现在 - 15 分钟」往回退，
      // 而不是从请求时刻往回退——请求的常常是几小时后的日落。
      for (let i = 0; i < 6; i += 1) {
        const base = i === 0
          ? (Number.isNaN(askedMs) ? floorMs : askedMs)
          : floorMs - (i - 1) * 10 * 60000
        const utc = alignToSlot(new Date(base))
        try {
          const png = await build(utc)
          return { png, utc }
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

  logger.log?.(`火烧云预报已加载（城市设置：${readSettings().city.name}）`)
}
