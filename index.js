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
import { buildReport, geocode } from './host/forecast.js'
import { normalizeCity, readSettings, writeSettings } from './host/state.js'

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
          sendJson(res, 200, await route(req, url))
        } catch (error) {
          sendJson(res, 400, { ok: false, error: String((error && error.message) || error) })
        }
      },
    }),
    'sunset-glow: /api/sunset-glow 路由',
  )

  logger.log?.(`火烧云预报已加载（城市设置：${readSettings().city.name}）`)
}
