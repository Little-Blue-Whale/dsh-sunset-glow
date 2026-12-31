/**
 * 火烧云（晚霞 + 朝霞）推算。数据全部来自 Open-Meteo 的免费接口，不用 key：
 *
 *   forecast   https://api.open-meteo.com/v1/forecast     日出与日落时间 + 分层云量 + 降水
 *   air        https://air-quality-api.open-meteo.com/v1/air-quality   气溶胶 / PM2.5
 *   geocoding  https://geocoding-api.open-meteo.com/v1/search          换城市时找坐标
 *
 * 分层云量和降水优先用 15 分钟序列（minutely_15）：日落那一刻正好落在两格之间时，
 * 靠它插出来的值比拿整点线性插值更贴近那一刻。接口没给 15 分钟数据就退回逐时。
 *
 * 为什么在服务端拉：浏览器直接 fetch 会碰 CORS，而且这台机器的网络出口、
 * 代理设置由 Host 统一管，走 Host 最稳。这里只做「取数 + 算分」，
 * 不写任何给人看的句子 —— 文案全在 Client 的 locale 里。
 */

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast'
const AIR_URL = 'https://air-quality-api.open-meteo.com/v1/air-quality'
const GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search'
const TIMEOUT_MS = 15000

/** 火烧云最该抬头的时段，相对日落（或日出）时刻的分钟偏移。早晚共用这一套。 */
const WINDOW_OFFSETS = { start: -20, peakStart: -5, peakEnd: 15, end: 28 }

/**
 * 朝霞判定时对 AOD 的放宽系数：真值除以它再查表。
 * 1.35 是折中 —— 完全不放宽，早晨动辄 0.8-1.2 的 AOD 会把朝霞压到「偏弱」；
 * 放宽太多，真碰上沙尘或重霾那天又会误报「极佳」。
 */
const SUNRISE_AOD_RELIEF = 1.35

/* ───────────────────────────── 小工具 ───────────────────────────── */

function num(value) {
  // Number(null) 是 0、Number('') 也是 0 —— 缺数据不能悄悄变成「零」，
  // 否则「没有气溶胶」会被读成「气溶胶正好是 0」。
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v)

/** 百分数（0-100）→ 0-1。空值保持 null，让上层知道这项是「没有」。 */
function pct(value) {
  const n = num(value)
  return n === null ? null : clamp01(n / 100)
}

/** 折线查表：points 按 x 递增，区间外取端点值。 */
function piecewise(x, points) {
  if (x <= points[0][0]) return points[0][1]
  for (let i = 1; i < points.length; i += 1) {
    if (x <= points[i][0]) {
      const [x0, y0] = points[i - 1]
      const [x1, y1] = points[i]
      const span = x1 - x0 || 1
      return y0 + (y1 - y0) * ((x - x0) / span)
    }
  }
  return points[points.length - 1][1]
}

/** 'YYYY-MM-DDTHH:MM[:SS]' → 当天经过的小时数（17:40 → 17.666…）。 */
function hourOf(iso) {
  const m = /T(\d{2}):(\d{2})/.exec(String(iso ?? ''))
  if (!m) return null
  return Number(m[1]) + Number(m[2]) / 60
}

/** 日期部分换算成「第几天」，只用来算两天之间的差。 */
function dayNumber(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''))
  if (!m) return null
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000
}

/**
 * 某个时刻在逐时数组里的下标。跨天必须算进去 —— 明早日出落在数组第 30 格，
 * 只看钟点会取到今天早上那一格，出来是份完全对不上的分数。
 */
function hourIndexOf(iso, baseIso) {
  const hour = hourOf(iso)
  const day = dayNumber(iso)
  const baseDay = dayNumber(baseIso)
  if (hour === null || day === null || baseDay === null) return null
  return (day - baseDay) * 24 + hour
}

/** 把墙上时间当 UTC 存成毫秒数，方便做加减和比较（不参与真实时区换算）。 */
function wallClockMs(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(iso ?? ''))
  if (!m) return null
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]))
}

const pad2 = (n) => String(n).padStart(2, '0')

/** 日落时刻加 offset 分钟后的钟点，'HH:MM'。 */
function clockOf(iso, offsetMinutes = 0) {
  const base = wallClockMs(iso)
  if (base === null) return null
  const d = new Date(base + offsetMinutes * 60000)
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`
}

/** 逐时数组在任意小时刻度上线性插值；越界取端点。 */
function sample(values, atHour) {
  if (!Array.isArray(values) || values.length === 0) return null
  const last = values.length - 1
  const clamped = Math.min(Math.max(atHour, 0), last)
  const lo = Math.floor(clamped)
  const hi = Math.min(lo + 1, last)
  const a = num(values[lo])
  const b = num(values[hi])
  if (a === null) return b
  if (b === null) return a
  return a + (b - a) * (clamped - lo)
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!response.ok) {
    throw new Error(`数据服务返回 HTTP ${response.status}`)
  }
  return response.json()
}

/* ───────────────────────────── 取数 ───────────────────────────── */

function forecastUrl(city) {
  const query = new URLSearchParams({
    latitude: String(city.latitude),
    longitude: String(city.longitude),
    hourly: 'cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation,precipitation_probability',
    minutely_15: 'cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation,precipitation_probability',
    daily: 'sunrise,sunset',
    timezone: 'auto',
    // 两天：今天的晚霞 + 明天的晚霞（今天这场结束后自动翻过去）+ 下一次朝霞。
    forecast_days: '2',
  })
  return `${FORECAST_URL}?${query.toString()}`
}

function airUrl(city) {
  const query = new URLSearchParams({
    latitude: String(city.latitude),
    longitude: String(city.longitude),
    hourly: 'pm2_5,pm10,aerosol_optical_depth',
    timezone: 'auto',
    forecast_days: '2',
  })
  return `${AIR_URL}?${query.toString()}`
}

/* ───────────────────────────── 取哪套序列 ───────────────────────────── */

const CLOUD_KEYS = ['cloud_cover_high', 'cloud_cover_mid', 'cloud_cover_low', 'precipitation', 'precipitation_probability']

/**
 * 15 分钟序列要五层数据齐全才用；缺一样（有些格点不提供）就整套退回逐时，
 * 别一半用 15 分钟一半用小时，插值会错位。导出给 selftest.mjs。
 */
export function chooseSeries(forecast) {
  const m = forecast && forecast.minutely_15
  if (m && Array.isArray(m.time) && m.time.length > 0
    && CLOUD_KEYS.every((key) => Array.isArray(m[key]) && m[key].length === m.time.length)) {
    return { series: m, stepMinutes: 15 }
  }
  const h = forecast && forecast.hourly
  if (h && Array.isArray(h.time) && h.time.length > 0) {
    return { series: h, stepMinutes: 60 }
  }
  return null
}

/* ───────────────────────────── 算分 ───────────────────────────── */

/**
 * 火烧云要同时满足四件事，所以按乘积算，不是加权平均：
 *
 *   canvas  天上得有合适的云做「画布」：高云最佳、中云次之；晴空没东西可烧，
 *           铺满高云会灰成一片。
 *   path    太阳的光得够到那些云：低云压在地平线上就把光挡死了。
 *   air     空气里的悬浮物：太少天太干净、红不起来；太多又会把红吃掉。
 *   rain    日落前后下雨会把云层压死，也看不出去。
 *
 * 阈值（great/good/fair/weak/none）另外放在 Client 的 locale 里，这里只给数字。
 */
/**
 * 导出给 selftest.mjs 用；插件运行时只走 buildReport。
 * stepMinutes 只影响云量和降水（hourly 参数里装的是那套序列）的取样步长；
 * 气溶胶永远是逐时数据。
 */
export function scoreGlow({ peakHour, hourly, air, kind = 'sunset', stepMinutes = 60 }) {
  // 函数体里还叫 sunsetHour：这条曲线原本是照着晚霞定出来的形状，朝霞只是换了
  // 抬头的时刻、并单独折算气溶胶，其余照样适用。
  const sunsetHour = peakHour
  // 每小时几格：逐时是 1，15 分钟是 4。
  const perHour = stepMinutes === 15 ? 4 : 1
  const peakIndex = sunsetHour * perHour
  const high = pct(sample(hourly.cloud_cover_high, peakIndex))
  const mid = pct(sample(hourly.cloud_cover_mid, peakIndex))
  const low = pct(sample(hourly.cloud_cover_low, peakIndex))

  // 降水看日落前后一小时内的最大值 —— 一场过云雨也会把晚霞毁掉。
  const rainSamples = [peakIndex - perHour, peakIndex, peakIndex + perHour]
  const rainMm = Math.max(0, ...rainSamples.map((h) => num(sample(hourly.precipitation, h)) ?? 0))
  const rainProb = Math.max(0, ...rainSamples.map((h) => num(sample(hourly.precipitation_probability, h)) ?? 0))

  // 气溶胶：优先用 AOD；没有就按 PM2.5 估一个等效值（60 µg/m³ ≈ 0.5 AOD）。
  let aod = null
  let pm25 = null
  let aerosolSource = 'unavailable'
  if (air && air.hourly) {
    pm25 = num(sample(air.hourly.pm2_5, sunsetHour))
    const direct = num(sample(air.hourly.aerosol_optical_depth, sunsetHour))
    if (direct !== null && direct >= 0) {
      aod = direct
      aerosolSource = 'aod'
    } else if (pm25 !== null && pm25 >= 0) {
      aod = pm25 / 120
      aerosolSource = 'pm25'
    }
  }

  const highSuit = high === null ? null : piecewise(high, [[0, 0.10], [0.30, 1], [0.75, 0.85], [1, 0.30]])
  const midSuit = mid === null ? null : piecewise(mid, [[0, 0.85], [0.45, 1], [0.75, 0.45], [1, 0.20]])
  const lowSuit = low === null ? null : piecewise(low, [[0, 1], [0.25, 0.9], [0.5, 0.5], [0.75, 0.2], [1, 0.05]])
  // 早上有逆温、又攒了一夜的悬浮物，AOD 天然比傍晚高一截；多出来那部分主要是
  // 水汽（散射偏白）而不是干霾。照傍晚的曲线直判，朝霞会被系统性地压低，
  // 所以先在判定用的值上折回来一点，显示给用户看的仍然是实测 AOD。
  const aodSeen = aod === null ? null : aod / (kind === 'sunrise' ? SUNRISE_AOD_RELIEF : 1)
  const aeroSuit = aodSeen === null ? null : piecewise(aodSeen, [[0.02, 0.45], [0.15, 0.95], [0.55, 1], [1, 0.6], [2, 0.25]])
  const mmSuit = piecewise(rainMm, [[0, 1], [0.2, 0.92], [1, 0.60], [3, 0.22], [8, 0.02]])
  const probSuit = piecewise(rainProb, [[0, 1], [30, 0.95], [60, 0.82], [85, 0.55], [100, 0.32]])
  // 实测降水量为主，概率只做微调：预报有雨但没下，不该跟真下雨一个待遇。
  const rainSuit = mmSuit * (0.85 + 0.15 * probSuit)

  const canvas = highSuit !== null && midSuit !== null
    ? highSuit * 0.68 + midSuit * 0.32
    : highSuit ?? midSuit ?? 0.3
  const path = lowSuit ?? 1
  const airFactor = aeroSuit === null ? 1 : Math.pow(aeroSuit, 0.6)

  let score = 100 * canvas * path * airFactor * rainSuit

  // 硬上限：有些组合算出来再漂亮，实际也看不到东西。
  const caps = []
  if (low !== null && low >= 0.85) caps.push({ key: 'low', cap: 15 })
  if (rainMm >= 2) caps.push({ key: 'rain', cap: 16 })
  if (high !== null && high >= 0.92 && mid !== null && mid >= 0.7) caps.push({ key: 'overcast', cap: 26 })
  if (high !== null && high <= 0.08 && mid !== null && mid <= 0.08) caps.push({ key: 'cloudless', cap: 14 })

  // 取最狠的那条上限；只有它真的比算出来的低才压下去。
  let capKey = null
  let strictest = null
  for (const item of caps) {
    if (strictest === null || item.cap < strictest.cap) strictest = item
  }
  if (strictest !== null && score > strictest.cap) {
    score = strictest.cap
    capKey = strictest.key
  }
  score = Math.max(0, Math.min(100, Math.round(score)))

  const level = score >= 78 ? 'great'
    : score >= 58 ? 'good'
      : score >= 36 ? 'fair'
        : score >= 18 ? 'weak'
          : 'none'

  // 结论里要说的那一句「为什么」：挑分量最重的短板。
  const factors = [
    { key: 'high', weight: 0.40, suit: highSuit, value: high === null ? null : high * 100 },
    { key: 'low', weight: 0.24, suit: lowSuit, value: low === null ? null : low * 100 },
    { key: 'mid', weight: 0.19, suit: midSuit, value: mid === null ? null : mid * 100 },
    { key: 'aerosol', weight: 0.09, suit: aeroSuit, value: aod },
    { key: 'rain', weight: 0.08, suit: rainSuit, value: rainMm },
  ]

  let limiter = capKey
  if (limiter === null) {
    let worst = null
    for (const factor of factors) {
      if (factor.suit === null) continue
      const deficit = factor.weight * (1 - factor.suit)
      if (worst === null || deficit > worst.deficit) worst = { key: factor.key, deficit }
    }
    if (worst !== null && worst.deficit >= 0.06) {
      if (worst.key === 'high') limiter = (high ?? 0) > 0.75 ? 'overcast' : 'cloudless'
      else if (worst.key === 'mid') limiter = 'overcast'
      else limiter = worst.key
    }
  }

  return {
    kind,
    score,
    level,
    limiter: limiter || 'none',
    clouds: {
      high: high === null ? null : Math.round(high * 100),
      mid: mid === null ? null : Math.round(mid * 100),
      low: low === null ? null : Math.round(low * 100),
    },
    aerosol: {
      aod: aod === null ? null : Math.round(aod * 100) / 100,
      pm25: pm25 === null ? null : Math.round(pm25 * 10) / 10,
      source: aerosolSource,
    },
    rain: { mm: Math.round(rainMm * 100) / 100, prob: Math.round(rainProb) },
    factors: factors.map((factor) => ({
      key: factor.key,
      weight: factor.weight,
      suit: factor.suit === null ? null : Math.round(factor.suit * 1000) / 1000,
      value: factor.value === null ? null : Math.round(factor.value * 100) / 100,
    })),
  }
}

/* ───────────────────────────── 对外 ───────────────────────────── */

/**
 * 一个时刻的完整结果：算分 + 抬头时段 + 过没过（passed）/ 抬头的窗口结没结束（ended）。
 * 晚霞和朝霞除时刻、气溶胶折算外没有别的差别，走同一个函数。
 * startsAt / endsAt 是给界面用的真实 UTC 时刻：跨过 endsAt 这场就结束了，
 * 晚霞在那一刻翻到明天（不是等零点）。导出给 selftest.mjs。
 */
export function eventReport({ raw, kind, hourly, air, base, nowMs, offsetSec = 0, stepMinutes = 60 }) {
  const peakHour = hourIndexOf(raw, base)
  if (peakHour === null) {
    throw new Error(kind === 'sunrise' ? '日出时间格式不对' : '日落时间格式不对')
  }
  const scored = scoreGlow({ peakHour, hourly, air, kind, stepMinutes })
  const wallMs = wallClockMs(raw)
  const offsetMs = (Number(offsetSec) || 0) * 1000
  const startsWall = wallMs === null ? null : wallMs + WINDOW_OFFSETS.start * 60000
  const endsWall = wallMs === null ? null : wallMs + WINDOW_OFFSETS.end * 60000

  return {
    kind,
    date: String(raw).slice(0, 10),
    clock: clockOf(raw, 0),
    passed: wallMs !== null && nowMs >= wallMs,
    ended: endsWall !== null && nowMs >= endsWall,
    startsAt: startsWall === null ? null : new Date(startsWall - offsetMs).toISOString(),
    endsAt: endsWall === null ? null : new Date(endsWall - offsetMs).toISOString(),
    window: {
      start: clockOf(raw, WINDOW_OFFSETS.start),
      peakStart: clockOf(raw, WINDOW_OFFSETS.peakStart),
      peakEnd: clockOf(raw, WINDOW_OFFSETS.peakEnd),
      end: clockOf(raw, WINDOW_OFFSETS.end),
    },
    score: scored.score,
    level: scored.level,
    limiter: scored.limiter,
    clouds: scored.clouds,
    aerosol: scored.aerosol,
    rain: scored.rain,
    factors: scored.factors,
  }
}

/**
 * 拉一次数据、算好今天傍晚的晚霞 + 明天傍晚的晚霞 + 下一次朝霞。
 * 抛出的都是能直接显示的中文短语。
 *
 * sunset 永远是「今天」这一场，sunsetNext 是「明天」那一场；界面上用日期和
 * endsAt 判断今天这场结束了没有 —— 结束了就显示 sunsetNext，不等到零点。
 */
export async function buildReport(city) {
  if (!city || typeof city !== 'object') throw new Error('还没有选城市')

  const forecast = await fetchJson(forecastUrl(city))
  const picked = chooseSeries(forecast)
  if (!picked) {
    throw new Error('天气服务没返回逐时数据')
  }
  const { series, stepMinutes } = picked
  const daily = (forecast && forecast.daily) || {}
  const sunsets = Array.isArray(daily.sunset) ? daily.sunset : []
  const sunrises = Array.isArray(daily.sunrise) ? daily.sunrise : []
  const sunsetRaw = sunsets[0] || null
  if (!sunsetRaw) throw new Error('天气服务没返回今天的日落时间')
  if (!sunrises[0]) throw new Error('天气服务没返回今天的日出时间')

  // 序列从哪天几点开始 —— 后面所有下标都相对它算。
  const base = series.time[0]
  const offsetSec = num(forecast.utc_offset_seconds) ?? 0
  const nowMs = Date.now() + offsetSec * 1000
  const perHour = stepMinutes === 15 ? 4 : 1
  const lastHour = (series.time.length - 1) / perHour

  // 气溶胶是加分项，不是必需项：这一块挂了就当没有，别让整页失败。
  let air = null
  try {
    air = await fetchJson(airUrl(city))
  } catch {
    air = null
  }

  const make = (raw, kind) => eventReport({ raw, kind, hourly: series, air, base, nowMs, offsetSec, stepMinutes })
  // 数组没覆盖到这个时刻就不能算：越界会被插值悄悄夹到最后一格，出来是假数。
  const covers = (raw) => {
    const peak = hourIndexOf(raw, base)
    return peak !== null && peak <= lastHour + 0.01
  }

  const todaySunset = make(sunsetRaw, 'sunset')
  const sunsetNext = sunsets[1] && covers(sunsets[1]) ? make(sunsets[1], 'sunset') : null

  // 朝霞取「下一次还没到的日出」：今天早上已经过去了就给明天早上。
  // 下午打开这一页的人要的是明早，不是一份早就作废的今早分数。
  const todaySunrise = make(sunrises[0], 'sunrise')
  const tomorrowSunrise = sunrises[1] && covers(sunrises[1])
    // 数组没覆盖到明早时不能取第 2 天的格 —— 越界会被插值悄悄夹到最后一格。
    ? make(sunrises[1], 'sunrise')
    : null
  const sunrise = todaySunrise.passed && tomorrowSunrise ? tomorrowSunrise : todaySunrise

  return {
    city: {
      name: city.name,
      admin1: city.admin1 || '',
      country: city.country || '',
      latitude: city.latitude,
      longitude: city.longitude,
    },
    date: todaySunset.date,
    // 云图要用：把 report 里的当地墙上时间换算成 UTC 需要它。
    utcOffsetSeconds: offsetSec,
    // 云量和降水用的步长（15 或 60 分钟），界面要标数据粗细分时用得上。
    resolution: stepMinutes,
    sunset: todaySunset,
    sunsetNext,
    sunrise,
    updatedAt: new Date().toISOString(),
  }
}

/**
 * 现在该看哪一场晚霞：今天这场抬头的窗口结束前看今天，结束后看明天。
 * 没到零点就已经翻过去，所以判断的是 endsAt 而不是日期。
 */
export function activeSunset(report, nowMs = Date.now()) {
  const today = report && report.sunset ? report.sunset : null
  const next = report && report.sunsetNext ? report.sunsetNext : null
  if (today && next && next.date !== today.date && today.endsAt) {
    const ends = Date.parse(today.endsAt)
    if (Number.isFinite(ends) && nowMs >= ends) return next
  }
  return today
}

/**
 * 云图预热要的那一帧：日落往前 5 分钟、对齐到卫星 10 分钟节拍的 UTC 时刻（12 位）。
 * report 里的钟点是当地墙上时间，用 utcOffsetSeconds 换回 UTC。
 * 「日落」取的是 activeSunset：今天这场结束、界面翻到明天后，预热的是明天那一帧。
 *
 * ⚠️ 这段算法和 client.js 里的 frameUtc 必须逐字一致 —— client 跑在浏览器里，
 * 没法 import 本模块，只能各自内联。selftest-client.mjs 有断言把两边锁死。
 */
export function sunsetFrameUtc(report, nowMs = Date.now()) {
  const w = activeSunset(report, nowMs)
  if (!w || !w.date || !w.clock) return null
  const wall = Date.parse(`${w.date}T${w.clock}:00Z`)
  if (Number.isNaN(wall)) return null
  const utcMs = wall - (report.utcOffsetSeconds || 0) * 1000 - 5 * 60000
  const slot = new Date(Math.floor(utcMs / 600000) * 600000)
  const p = (n) => String(n).padStart(2, '0')
  return `${slot.getUTCFullYear()}${p(slot.getUTCMonth() + 1)}${p(slot.getUTCDate())}${p(slot.getUTCHours())}${p(slot.getUTCMinutes())}`
}

/** 找城市。空查询直接返回空列表，不浪费一次请求。 */
export async function geocode(query, lang = 'zh') {
  const q = typeof query === 'string' ? query.trim() : ''
  if (!q) return []
  const params = new URLSearchParams({
    name: q.slice(0, 80),
    count: '6',
    language: lang === 'en' ? 'en' : 'zh',
    format: 'json',
  })
  const data = await fetchJson(`${GEOCODE_URL}?${params.toString()}`)
  const list = data && Array.isArray(data.results) ? data.results : []
  return list
    .map((item) => ({
      name: typeof item.name === 'string' ? item.name.trim() : '',
      admin1: typeof item.admin1 === 'string' ? item.admin1.trim() : '',
      country: typeof item.country === 'string' ? item.country.trim() : '',
      latitude: num(item.latitude),
      longitude: num(item.longitude),
    }))
    .filter((item) => item.name && item.latitude !== null && item.longitude !== null)
}
