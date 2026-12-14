/**
 * 城市选择存在本机。
 *
 * 位置：`$DSH_HOME/sunset-glow/settings.json`（默认 `~/.dsh/sunset-glow/settings.json`），
 * 可以用环境变量 `DSH_SUNSET_GLOW_HOME` 整个换掉目录。
 *
 * 为什么不写进 cordis.patch.yml：那是用户的配置文件，城市是用户在界面里点的
 * 一次选择，不是插件配置；写进用户文件会污染他的 patch 层。
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** 没选过城市时的默认值：广州。 */
export const DEFAULT_CITY = Object.freeze({
  name: '广州',
  admin1: '广东',
  country: '中国',
  latitude: 23.1167,
  longitude: 113.25,
})

/** 存盘文件所在目录。DSH_HOME 可能不存在，退回家目录下的 .dsh。 */
export function stateDir() {
  const override = process.env.DSH_SUNSET_GLOW_HOME
  if (typeof override === 'string' && override.trim()) return override.trim()
  const home = process.env.DSH_HOME
  const base = typeof home === 'string' && home.trim() ? home.trim() : join(homedir(), '.dsh')
  return join(base, 'sunset-glow')
}

export function settingsPath() {
  return join(stateDir(), 'settings.json')
}

const round5 = (n) => Math.round(n * 1e5) / 1e5

/**
 * 城市对象只认这几个字段。经纬度必须是真的数、在合法区间里；名字为空就当无效。
 * 界面传上来的东西一律过这一道，别信客户端。
 */
export function normalizeCity(input) {
  if (!input || typeof input !== 'object') return null
  const name = typeof input.name === 'string' ? input.name.trim().slice(0, 80) : ''
  if (!name) return null
  const latitude = Number(input.latitude)
  const longitude = Number(input.longitude)
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) return null
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) return null
  const admin1 = typeof input.admin1 === 'string' ? input.admin1.trim().slice(0, 80) : ''
  const country = typeof input.country === 'string' ? input.country.trim().slice(0, 80) : ''
  return { name, admin1, country, latitude: round5(latitude), longitude: round5(longitude) }
}

/**
 * 读设置。文件不存在、坏了、字段不对，都退回默认城市 —— 别让一次坏盘
 * 把整页顶崩，界面还能继续用、还能再选一次。
 */
export function readSettings() {
  const file = settingsPath()
  let parsed = null
  try {
    parsed = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    parsed = null
  }
  const city = normalizeCity(parsed && parsed.city)
  return {
    city: city || { ...DEFAULT_CITY },
    updatedAt: parsed && typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
  }
}

/** 写设置：先写临时文件再改名，写一半断电也不会留下半个 JSON。 */
export function writeSettings({ city }) {
  const normalized = normalizeCity(city)
  if (!normalized) throw new Error('城市信息不完整')
  const dir = stateDir()
  mkdirSync(dir, { recursive: true })
  const file = settingsPath()
  const temp = `${file}.${process.pid}.tmp`
  const payload = { version: 1, city: normalized, updatedAt: new Date().toISOString() }
  writeFileSync(temp, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
  renameSync(temp, file)
  return payload
}
