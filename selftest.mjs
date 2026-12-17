/**
 * 自检：node selftest.mjs
 *
 * 默认只跑离线的算分用例（几毫秒）。加 --net 才真去拉一次广州的今日预报、
 * 搜一次城市 —— 这两步要出网，装到没网的地方也别让它红。
 */
import { scoreGlow, sunsetFrameUtc } from './host/forecast.js'
import { DEFAULT_CITY, readSettings, writeSettings } from './host/state.js'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

let failures = 0
function check(name, condition, extra = '') {
  if (condition) {
    console.log(`  ok   ${name}`)
    return
  }
  failures += 1
  console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ''}`)
}

/** 造一份逐时数据：三层云量全程不变，降水全程不变。 */
function hourly({ high, mid, low, rain = 0, prob = 0 }) {
  const fill = (value) => new Array(24).fill(value)
  return {
    time: fill('2026-12-14T00:00'),
    cloud_cover_high: fill(high),
    cloud_cover_mid: fill(mid),
    cloud_cover_low: fill(low),
    precipitation: fill(rain),
    precipitation_probability: fill(prob),
  }
}

function air({ aod = 0.35, pm25 = 30 } = {}) {
  return {
    hourly: {
      time: new Array(24).fill('2026-12-14T00:00'),
      pm2_5: new Array(24).fill(pm25),
      aerosol_optical_depth: new Array(24).fill(aod),
    },
  }
}

const at = 17.67

console.log('云图预热：')
{
  const report = { sunset: { date: '2026-12-14', clock: '17:43' }, utcOffsetSeconds: 28800 }
  // 17:43 当地（+8）= 09:43 UTC，减 5 分钟 = 09:38，对齐到 09:30 节拍。
  check('日落帧 = 日落-5min 并对齐 10min 节拍', sunsetFrameUtc(report) === '202612140930', String(sunsetFrameUtc(report)))
  check('没有日落钟点时不算帧时刻', sunsetFrameUtc({ sunset: {}, utcOffsetSeconds: 0 }) === null)
}

console.log('算分：')
{
  const ideal = scoreGlow({ peakHour: at, hourly: hourly({ high: 55, mid: 25, low: 12 }), air: air() })
  check('高云 55 / 中云 25 / 低云 12 → great', ideal.level === 'great', `${ideal.score} ${ideal.level}`)
  check('理想组合给出高分', ideal.score >= 78, String(ideal.score))
}
{
  const flat = scoreGlow({ peakHour: at, hourly: hourly({ high: 20, mid: 20, low: 15 }), air: air() })
  check('云太少不该算好', flat.level === 'good' || flat.level === 'fair', `${flat.score} ${flat.level}`)
}
{
  const clear = scoreGlow({ peakHour: at, hourly: hourly({ high: 0, mid: 2, low: 3 }), air: air() })
  check('晴空封顶在 14 以下', clear.score <= 14, String(clear.score))
  check('晴空算「基本没有」', clear.level === 'none', `${clear.score} ${clear.level}`)
  check('晴空的短板是 cloudless', clear.limiter === 'cloudless', clear.limiter)
}
{
  const blocked = scoreGlow({ peakHour: at, hourly: hourly({ high: 60, mid: 30, low: 92 }), air: air() })
  check('低云压地平线封顶 15', blocked.score <= 15, String(blocked.score))
  check('低云的短板是 low', blocked.limiter === 'low', blocked.limiter)
}
{
  const wet = scoreGlow({ peakHour: at, hourly: hourly({ high: 55, mid: 25, low: 12, rain: 3, prob: 90 }), air: air() })
  check('日落前后大雨封顶 16', wet.score <= 16, String(wet.score))
  check('下雨的短板是 rain', wet.limiter === 'rain', wet.limiter)
}
{
  const overcast = scoreGlow({ peakHour: at, hourly: hourly({ high: 96, mid: 80, low: 20 }), air: air() })
  check('高云铺满封顶 26', overcast.score <= 26, String(overcast.score))
  check('铺满的短板是 overcast', overcast.limiter === 'overcast', overcast.limiter)
}
{
  const noAir = scoreGlow({ peakHour: at, hourly: hourly({ high: 55, mid: 25, low: 12 }), air: null })
  check('没有气溶胶数据也出结果', Number.isFinite(noAir.score) && noAir.aerosol.source === 'unavailable')
  check('没有气溶胶时不把它算成短板', noAir.limiter !== 'aerosol', noAir.limiter)
}
{
  const pmOnly = scoreGlow({
    peakHour: at,
    hourly: hourly({ high: 55, mid: 25, low: 12 }),
    air: { hourly: { time: new Array(24).fill('x'), pm2_5: new Array(24).fill(48), aerosol_optical_depth: new Array(24).fill(null) } },
  })
  check('没有 AOD 时按 PM2.5 折算', pmOnly.aerosol.source === 'pm25', pmOnly.aerosol.source)
  check('折算值落在合理区间', pmOnly.aerosol.aod > 0 && pmOnly.aerosol.aod < 1, String(pmOnly.aerosol.aod))
}
{
  const onlyHigh = scoreGlow({ peakHour: at, hourly: hourly({ high: 60, mid: 0, low: 0 }), air: air() })
  check('只有高云也能算出分数', Number.isFinite(onlyHigh.score), String(onlyHigh.score))
}
{
  // 日落时刻的插值：17:40 应该落在 17 点和 18 点之间。
  const ramp = {
    time: new Array(24).fill('2026-12-14T00:00'),
    cloud_cover_high: new Array(24).fill(0),
    cloud_cover_mid: new Array(24).fill(0),
    cloud_cover_low: new Array(24).fill(0),
    precipitation: new Array(24).fill(0),
    precipitation_probability: new Array(24).fill(0),
  }
  ramp.cloud_cover_high[17] = 0
  ramp.cloud_cover_high[18] = 60
  const interpolated = scoreGlow({ peakHour: 17.5, hourly: ramp, air: air() })
  check('云量按分钟插值', interpolated.clouds.high === 30, String(interpolated.clouds.high))
}

console.log('朝霞：')
{
  const suitOf = (result, key) => result.factors.find((factor) => factor.key === key).suit
  const evening = scoreGlow({ peakHour: at, hourly: hourly({ high: 55, mid: 25, low: 12 }), air: air({ aod: 0.9 }), kind: 'sunset' })
  const morning = scoreGlow({ peakHour: at, hourly: hourly({ high: 55, mid: 25, low: 12 }), air: air({ aod: 0.9 }), kind: 'sunrise' })
  check('kind 带得出去', morning.kind === 'sunrise' && evening.kind === 'sunset', `${morning.kind} / ${evening.kind}`)
  check('同一份 AOD 下朝霞判得更宽', suitOf(morning, 'aerosol') >= suitOf(evening, 'aerosol'),
    `${suitOf(morning, 'aerosol')} vs ${suitOf(evening, 'aerosol')}`)
  check('放宽之后分数不该反而更低', morning.score >= evening.score - 1, `${morning.score} vs ${evening.score}`)
  check('显示给用户的仍是实测 AOD', morning.aerosol.aod === 0.9, String(morning.aerosol.aod))
}
{
  // 48 格：今天傍晚万里无云，明早七点高云拉满。取第 31 格（第 2 天 7 点）必须
  // 是「铺满」—— 取错天会拿到今天的晴空，出来一个假的高分。
  const zero = new Array(48).fill(0)
  const time = []
  for (let index = 0; index < 48; index += 1) {
    const day = index < 24 ? '14' : '15'
    time.push(`2026-12-${day}T${String(index % 24).padStart(2, '0')}:00`)
  }
  const high = new Array(48).fill(0)
  high[31] = 96
  const mid = new Array(48).fill(25)
  mid[31] = 80
  const cross = scoreGlow({
    peakHour: 31,
    hourly: {
      time,
      cloud_cover_high: high,
      cloud_cover_mid: mid,
      cloud_cover_low: zero,
      precipitation: zero,
      precipitation_probability: zero,
    },
    air: air(),
    kind: 'sunrise',
  })
  check('跨天取到的是明早那一格', cross.clouds.high === 96 && cross.clouds.mid === 80,
    `${cross.clouds.high}% / ${cross.clouds.mid}%`)
}

console.log('本机设置：')
{
  const savedHome = process.env.DSH_SUNSET_GLOW_HOME
  process.env.DSH_SUNSET_GLOW_HOME = mkdtempSync(join(tmpdir(), 'sunset-glow-'))
  try {
    check('没写过时给默认城市', readSettings().city.name === DEFAULT_CITY.name)
    writeSettings({ city: { name: '上海', admin1: '上海', latitude: 31.2222, longitude: 121.4581 } })
    const back = readSettings()
    check('写进去能读回来', back.city.name === '上海' && Math.abs(back.city.latitude - 31.2222) < 1e-6, JSON.stringify(back.city))
    writeSettings({ city: DEFAULT_CITY })
    check('能改回默认城市', readSettings().city.name === '广州')
  } finally {
    if (savedHome === undefined) delete process.env.DSH_SUNSET_GLOW_HOME
    else process.env.DSH_SUNSET_GLOW_HOME = savedHome
  }
}

if (process.argv.includes('--net')) {
  console.log('联网：')
  const { buildReport, geocode } = await import('./host/forecast.js')
  try {
    const sharing = await geocode('广州', 'zh')
    check('搜得到广州', sharing.length > 0 && sharing[0].name.length > 0, JSON.stringify(sharing[0] || null))
  } catch (error) {
    check('搜得到广州', false, String(error && error.message))
  }
  try {
    const report = await buildReport(DEFAULT_CITY)
    const levels = ['great', 'good', 'fair', 'weak', 'none']
    const shortlist = [['晚霞', report.sunset], ['朝霞', report.sunrise]]

    check('两次结果都带出来了', Boolean(report.sunset) && Boolean(report.sunrise))
    for (const [label, event] of shortlist) {
      if (!event) continue
      check(`${label}有钟点`, /^\d{2}:\d{2}$/.test(String(event.clock)), String(event.clock))
      check(`${label}分数在 0-100`, event.score >= 0 && event.score <= 100, String(event.score))
      check(`${label}等级是五个之一`, levels.includes(event.level), event.level)
      check(`${label}有抬头时段`, /^\d{2}:\d{2}$/.test(String(event.window.start)), String(event.window.start))
      console.log(`       ${label} ${event.date} ${event.clock} · ${event.score} 分 ${event.level} · 短板 ${event.limiter}`)
      console.log(`         高云 ${event.clouds.high}% 中云 ${event.clouds.mid}% 低云 ${event.clouds.low}% · AOD ${event.aerosol.aod} (${event.aerosol.source}) · 降水 ${event.rain.mm}mm/${event.rain.prob}%`)
    }
    // 朝霞要的是「下一次还没到的日出」：下午跑必然已经翻到明天，凌晨跑则是今天。
    check('朝霞取的是下一次日出', report.sunrise.date >= report.sunset.date, `${report.sunrise.date} vs ${report.sunset.date}`)
  } catch (error) {
    check('拿到今天的日落时间', false, String(error && error.message))
  }
}

console.log(failures === 0 ? '\n全部通过。' : `\n${failures} 项没过。`)
process.exit(failures === 0 ? 0 : 1)
