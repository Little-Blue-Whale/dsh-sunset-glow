/**
 * Client 半边自检：node selftest-client.mjs
 *
 * 页面里没有浏览器可用，这里用一个最小 React 替身把 client.js 跑一遍：
 * 装模块 → apply() → 取槽注册 → 渲染主区那一页 → 假装点一下「换城市」，
 * 看有没有抛错、文案键有没有漏、数字有没有真上去。
 *
 * 它不验真实外观（那是装完在页面里看的事），只保证「点开不会白屏」。
 */

/* ───────────────── 最小 React ───────────────── */

let current = null

function createElement(type, props, ...children) {
  const merged = { ...(props || {}) }
  const flat = []
  for (const child of children) {
    if (Array.isArray(child)) flat.push(...child)
    else flat.push(child)
  }
  if (flat.length > 0) merged.children = flat.length === 1 ? flat[0] : flat
  else if (props && 'children' in props) merged.children = props.children
  return { $$el: true, type, key: props && props.key, props: merged }
}

const React = {
  createElement,
  useState(init) {
    const index = current.cursor += 1
    if (!(index in current.slots)) {
      current.slots[index] = typeof init === 'function' ? init() : init
    }
    const inst = current
    return [inst.slots[index], (value) => {
      const next = typeof value === 'function' ? value(inst.slots[index]) : value
      if (Object.is(next, inst.slots[index])) return
      inst.slots[index] = next
      inst.rerender = true
    }]
  },
  useRef(init) {
    const index = current.cursor += 1
    if (!(index in current.refs)) current.refs[index] = { current: init }
    return current.refs[index]
  },
  useEffect(fn, deps) {
    const index = current.cursor += 1
    current.effects[index] = fn
    current.deps[index] = deps
  },
  // 真 React 的 useCallback 依赖变了会换一份新函数。替身不尊重依赖的话，
  // loadFrame 会一直闭包着首渲染时的 null frameUtc，点击等于空跑。
  useCallback(fn, deps) {
    const index = current.cursor += 1
    const entry = current.callbacks[index]
    const changed = !entry
      || !Array.isArray(deps)
      || !Array.isArray(entry.deps)
      || deps.length !== entry.deps.length
      || deps.some((value, i) => !Object.is(value, entry.deps[i]))
    if (changed) current.callbacks[index] = { fn, deps: Array.isArray(deps) ? deps.slice() : null }
    return current.callbacks[index].fn
  },
}

/* ───────────────── 替身环境 ───────────────── */

const styleNodes = []
globalThis.document = {
  visibilityState: 'visible',
  listeners: {},
  addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn) },
  removeEventListener(name, fn) {
    const list = this.listeners[name] || []
    const at = list.indexOf(fn)
    if (at >= 0) list.splice(at, 1)
  },
  querySelectorAll: () => [],
  createElement: () => {
    const node = {
      attributes: {},
      textContent: '',
      setAttribute(name, value) { node.attributes[name] = value },
      remove() {
        const at = styleNodes.indexOf(node)
        if (at >= 0) styleNodes.splice(at, 1)
      },
    }
    return node
  },
  head: { appendChild: (node) => { styleNodes.push(node); return node } },
}

const requests = []
function reply(url, payload) {
  requests.push(url)
  const text = JSON.stringify(payload)
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(JSON.parse(text)),
  })
}

const FAKE_REPORT = {
  city: { name: '广州', admin1: '广东', country: '中国', latitude: 23.1167, longitude: 113.25 },
  date: '2026-12-14',
  utcOffsetSeconds: 28800,
  resolution: 15,
  sunset: {
    kind: 'sunset',
    date: '2026-12-14',
    clock: '17:43',
    passed: false,
    ended: false,
    startsAt: '2026-12-14T09:23:00.000Z',
    endsAt: '2026-12-14T10:11:00.000Z',
    window: { start: '17:23', peakStart: '17:38', peakEnd: '17:58', end: '18:11' },
    score: 82,
    level: 'good',
    limiter: 'none',
    clouds: { high: 55, mid: 25, low: 12 },
    aerosol: { aod: 0.35, pm25: 31.2, source: 'aod' },
    rain: { mm: 0, prob: 10 },
    factors: [
      { key: 'high', weight: 0.4, suit: 0.917, value: 55 },
      { key: 'low', weight: 0.24, suit: 0.952, value: 12 },
      { key: 'mid', weight: 0.19, suit: 0.933, value: 25 },
      { key: 'aerosol', weight: 0.09, suit: 0.975, value: 0.35 },
      { key: 'rain', weight: 0.08, suit: 1, value: 0 },
    ],
  },
  sunsetNext: {
    kind: 'sunset',
    date: '2026-12-15',
    clock: '17:44',
    passed: false,
    ended: false,
    startsAt: '2026-12-15T09:24:00.000Z',
    endsAt: '2026-12-15T10:12:00.000Z',
    window: { start: '17:24', peakStart: '17:39', peakEnd: '17:59', end: '18:12' },
    score: 71,
    level: 'good',
    limiter: 'none',
    clouds: { high: 60, mid: 20, low: 10 },
    aerosol: { aod: 0.35, pm25: 31.2, source: 'aod' },
    rain: { mm: 0, prob: 10 },
    factors: [
      { key: 'high', weight: 0.4, suit: 0.917, value: 60 },
      { key: 'low', weight: 0.24, suit: 0.96, value: 10 },
      { key: 'mid', weight: 0.19, suit: 0.95, value: 20 },
      { key: 'aerosol', weight: 0.09, suit: 0.975, value: 0.35 },
      { key: 'rain', weight: 0.08, suit: 1, value: 0 },
    ],
  },
  sunrise: {
    kind: 'sunrise',
    date: '2026-12-15',
    clock: '07:00',
    passed: false,
    ended: false,
    startsAt: '2026-12-14T22:40:00.000Z',
    endsAt: '2026-12-14T23:28:00.000Z',
    window: { start: '06:40', peakStart: '06:55', peakEnd: '07:15', end: '07:28' },
    // 故意给一个「基本没有」：这一档的结论文案带 {when}，能验出「明早」有没有替换成功。
    score: 12,
    level: 'none',
    limiter: 'cloudless',
    clouds: { high: 30, mid: 18, low: 62 },
    aerosol: { aod: 0.42, pm25: 35, source: 'aod' },
    rain: { mm: 0, prob: 5 },
    factors: [
      { key: 'high', weight: 0.4, suit: 1, value: 30 },
      { key: 'low', weight: 0.24, suit: 0.26, value: 62 },
      { key: 'mid', weight: 0.19, suit: 1, value: 18 },
      { key: 'aerosol', weight: 0.09, suit: 0.94, value: 0.42 },
      { key: 'rain', weight: 0.08, suit: 1, value: 0 },
    ],
  },
  updatedAt: '2026-12-14T09:43:00.000Z',
}

// 默认看哪一场是按钟点定的；测试里把钟点钉死，不然上午跑和下午跑断言不一样。
// 「现在」也钉死：广州 18:00（UTC 10:00），在抬头时段 17:23–18:11 之内。
const RealDate = globalThis.Date
let fakeNowMs = Date.parse('2026-12-14T10:00:00.000Z')
globalThis.Date = class extends RealDate {
  constructor(...args) {
    if (args.length === 0) super(fakeNowMs)
    else super(...args)
  }
  getHours() { return 18 }
  static now() { return fakeNowMs }
}

let cityName = '广州'
let reportData = FAKE_REPORT
globalThis.fetch = async (url, init) => {
  const path = String(url)
  if (path.endsWith('/state')) {
    requests.push(path)
    return reply(path, { ok: true, city: { name: cityName, admin1: '广东', country: '中国', latitude: 23.1167, longitude: 113.25 } })
  }
  if (path.endsWith('/forecast')) {
    return reply(path, { ok: true, report: { ...reportData, city: { ...reportData.city, name: cityName } } })
  }
  if (path.includes('/geocode')) {
    return reply(path, {
      ok: true,
      results: [
        { name: '上海', admin1: '上海', country: '中国', latitude: 31.2222, longitude: 121.4581 },
        { name: 'Shanghai', admin1: 'Shanghai', country: 'China', latitude: 31.2304, longitude: 121.4737 },
      ],
    })
  }
  if (path.endsWith('/city')) {
    const body = JSON.parse(init.body)
    cityName = body.name
    return reply(path, { ok: true, city: { ...body } })
  }
  if (path.includes('/satellite')) {
    requests.push(path)
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: { get: (name) => (name === 'x-frame-time' ? '202612150800' : null) },
      blob: () => Promise.resolve(new Blob(['fake png'])),
      json: () => Promise.resolve({ ok: true }),
    })
  }
  return reply(path, { ok: false, error: `unexpected ${path}` })
}

/* ───────────────── 抓模块 ───────────────── */

let captured = null
globalThis.window = {
  listeners: {},
  addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn) },
  removeEventListener(name, fn) {
    const list = this.listeners[name] || []
    const at = list.indexOf(fn)
    if (at >= 0) list.splice(at, 1)
  },
  __ModuleLoader__: {
    load(spec) { captured = spec },
  },
}

await import('./client.js')
if (!captured) throw new Error('client.js 没有调用 __ModuleLoader__.load')

const moduleExport = captured.factory((name) => {
  if (name === 'react') return React
  throw new Error(`client.js 不该 require(${JSON.stringify(name)})`)
})

/* ───────────────── 装插件 ───────────────── */

const registrations = []
const injections = []
const cleanups = []
let boundDicts = null
let boundNs = null

const locale = {
  register(ns, dicts) { boundNs = ns; boundDicts = dicts; return () => {} },
  bind() {
    return (key, params) => {
      const dict = (boundDicts && boundDicts.zh) || {}
      let text = typeof dict[key] === 'string' ? dict[key] : `\u0000${key}`
      if (params) for (const [name, value] of Object.entries(params)) text = text.replace(`{${name}}`, String(value))
      return text
    }
  },
  getLocale: () => ({ active: 'zh' }),
}

const ctx = {
  locale,
  slots: {
    inject(key, callback) { injections.push({ key, callback }); return () => {} },
    register(options, component) {
      const entry = { options, component }
      registrations.push(entry)
      return () => {
        const at = registrations.indexOf(entry)
        if (at >= 0) registrations.splice(at, 1)
      }
    },
  },
  effect(fn) {
    const cleanup = fn()
    if (typeof cleanup === 'function') cleanups.push(cleanup)
    return () => {}
  },
  get: () => undefined,
}

moduleExport.apply(ctx)

let failures = 0
function check(name, condition, extra = '') {
  if (condition) {
    console.log(`  ok   ${name}`)
    return
  }
  failures += 1
  console.log(`  FAIL ${name}${extra ? ` — ${extra}` : ''}`)
}

console.log('注册：')
check('apply 返回 slots/locale 依赖', Array.isArray(moduleExport.inject)
  && moduleExport.inject.includes('slots') && moduleExport.inject.includes('locale'))
check('注册了 locale 字典', boundDicts !== null && typeof boundNs === 'string', String(boundNs))
check('样式装上了', styleNodes.length === 1)

for (const injection of injections) injection.callback()

const mainEntry = registrations.find((entry) => entry.options.name === 'main')
const rowEntry = registrations.find((entry) => entry.options.name === 'sidebar.panellist')
check('main 槽注册了', Boolean(mainEntry), registrations.map((e) => e.options.name).join(','))
check('main 的 key 对得上侧栏 id', mainEntry && rowEntry && mainEntry.options.key === rowEntry.options.id)
check('侧栏 id 是 sunset-glow', rowEntry && rowEntry.options.id === 'sunset-glow', rowEntry && rowEntry.options.id)
check('侧栏有 label 函数', rowEntry && typeof rowEntry.options.label === 'function')
check('侧栏 label 是「火烧云预报」', rowEntry && rowEntry.options.label() === '火烧云预报', rowEntry && rowEntry.options.label())

/* ───────────────── 渲染 ───────────────── */

function textOf(node) {
  if (node === null || node === undefined || node === false || node === true) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join(' ')
  if (node.$$el) return textOf(node.props && node.props.children)
  return ''
}

function findAll(node, predicate, out = []) {
  if (node === null || node === undefined) return out
  if (Array.isArray(node)) {
    for (const child of node) findAll(child, predicate, out)
    return out
  }
  if (!node.$$el) return out
  if (predicate(node)) out.push(node)
  findAll(node.props && node.props.children, predicate, out)
  return out
}

function mount(component, props) {
  const inst = {
    cursor: 0,
    slots: {},
    refs: {},
    callbacks: {},
    effects: [],
    deps: [],
    lastDeps: [],
    ran: {},
    cleanups: {},
    rerender: false,
    tree: null,
  }
  const runRender = () => {
    current = inst
    inst.cursor = 0
    inst.rerender = false
    inst.tree = component(props)
  }
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  const sameDeps = (a, b) => {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((value, index) => Object.is(value, b[index]))
  }

  async function pump(rounds = 20, step = 10) {
    for (let round = 0; round < rounds; round += 1) {
      for (let index = 0; index < inst.effects.length; index += 1) {
        const effect = inst.effects[index]
        if (typeof effect !== 'function') continue
        const deps = inst.deps[index]
        if (inst.ran[index] && Array.isArray(deps) && sameDeps(deps, inst.lastDeps[index])) continue
        if (typeof inst.cleanups[index] === 'function') {
          inst.cleanups[index]()
          inst.cleanups[index] = undefined
        }
        inst.ran[index] = true
        inst.lastDeps[index] = Array.isArray(deps) ? deps.slice() : null
        const cleanup = effect()
        if (typeof cleanup === 'function') inst.cleanups[index] = cleanup
      }
      await sleep(step)
      if (inst.rerender) runRender()
    }
    if (inst.rerender) runRender()
  }
  runRender()
  return {
    inst,
    pump,
    render: runRender,
    unmount() {
      for (const cleanup of Object.values(inst.cleanups)) {
        if (typeof cleanup === 'function') cleanup()
      }
      inst.cleanups = {}
    },
  }
}

console.log('主区页面：')
const mainFactory = mainEntry.component
const element = mainFactory({})
check('main 工厂返回一个组件元素', element && element.$$el && typeof element.type === 'function', String(element && element.type))

const mounted = mount(element.type, element.props)
await mounted.pump()
const tree = mounted.inst.tree
const pageText = textOf(tree)

check('页面渲染出来了', Boolean(tree) && tree.$$el && tree.props.className === 'sg-page')
check('没有漏掉的文案键', !pageText.includes('\u0000'), pageText.split(' ').filter((s) => s.startsWith('\u0000')).join(','))
check('显示了分数 82', pageText.includes('82'), pageText.slice(0, 120))
check('显示了城市名', pageText.includes('广州'), pageText.slice(0, 120))
check('显示了日落时间', pageText.includes('17:43'), '')
check('显示了可看时段', pageText.includes('17:23'), '')
check('拉了 /state 和 /forecast', requests.some((u) => u.endsWith('/state')) && requests.some((u) => u.endsWith('/forecast')), requests.join(' | '))
check('三层云量都在', ['55%', '25%', '12%'].every((v) => pageText.includes(v)), pageText.match(/\d+%/g)?.join(','))
check('气溶胶显示了 AOD', pageText.includes('0.35'), '')
check('降水显示了概率', pageText.includes('10%'), '')
check('没有报错条', findAll(tree, (node) => node.props && node.props.role === 'alert').length === 0)

console.log('云图：')
{
  const t2 = textOf(tree)
  check('有云图区块标题', t2.includes('日落时刻云图'), '')
  const btn = findAll(tree, (node) => node.type === 'button' && String(textOf(node)) === '拉一张云图')[0]
  check('有取云图按钮', Boolean(btn))
  check('按钮可点（说明算出了卫星时刻）', btn && btn.props.disabled === false, String(btn && btn.props.disabled))
  check('说明了红外图的读法', t2.includes('亮的是冷云顶'), '')

  // 启动预热按 host 侧同一套算法拉图，两边必须算出同一个 utc，缓存才不会 miss。
  const { sunsetFrameUtc } = await import('./host/forecast.js')
  const expectedUtc = sunsetFrameUtc(FAKE_REPORT)
  check('host 算出日落帧 202612140930', expectedUtc === '202612140930', String(expectedUtc))

  // 点一下，看云图出来后有没有把「你在这儿」标出来。
  if (btn) {
    btn.props.onClick()
    await mounted.pump()
    const satReq = requests.find((u) => u.includes('/satellite?utc='))
    check('前端请求的正是预热那一帧', Boolean(satReq && satReq.includes(`utc=${expectedUtc}`)), String(satReq))
    const t3 = textOf(mounted.inst.tree)
    const imgs = findAll(mounted.inst.tree, (node) => node.type === 'img' && String(node.props.src).startsWith('blob:'))
    check('云图出来了', imgs.length === 1, `img ${imgs.length}`)
    check('标记点标了城市位置', t3.includes('广州（你在这儿）'), t3.slice(0, 200))
    check('显示的是服务端回的真实时刻', t3.includes('2026-12-15 08:00'), t3.match(/20\d\d-\d\d-\d\d \d\d:\d\d/)?.[0] || '没找到')
  }
}

console.log('切到朝霞：')
{
  const tabs = findAll(mounted.inst.tree, (node) => node.props && node.props.role === 'tab')
  check('顶部有晚霞/朝霞两个切换', tabs.length === 2, String(tabs.length))
  const dawnTab = tabs.find((node) => textOf(node) === '朝霞')
  check('找得到朝霞那个', Boolean(dawnTab))
  if (dawnTab) {
    dawnTab.props.onClick()
    await mounted.pump()
    const dawnText = textOf(mounted.inst.tree)
    check('切过去显示朝霞的分数 12', dawnText.includes('12'), dawnText.slice(0, 160))
    check('切过去显示朝霞的等级', dawnText.includes('基本没有'), dawnText.slice(0, 160))
    check('切过去显示日出时间', dawnText.includes('07:00'), '')
    check('切过去日期翻到明天', dawnText.includes('2026-12-15') && dawnText.includes('看的是明天'), dawnText.slice(0, 200))
    check('结论里说的是「明早」', dawnText.includes('明早基本没戏'), dawnText.slice(0, 240))
    check('切过去说明气溶胶按水汽折算过', dawnText.includes('早晨按水汽折算过'), '')
    check('切过去不再出现「今晚」', !dawnText.includes('今晚'), dawnText.slice(0, 160))

    const duskTab = findAll(mounted.inst.tree, (node) => node.props && node.props.role === 'tab')
      .find((node) => textOf(node) === '晚霞')
    if (duskTab) duskTab.props.onClick()
    await mounted.pump()
    check('切得回晚霞', textOf(mounted.inst.tree).includes('82'))
  }
}

console.log('云量分层（新读法）：')
{
  const t4 = textOf(mounted.inst.tree)
  check('高云现实测值和结论', t4.includes('55%') && t4.includes('正合适：能接住光'), '')
  check('中云现实测值和结论', t4.includes('25%') && t4.includes('正好：添一层红，不挡光'), '')
  check('低云现实测值和结论', t4.includes('12%') && t4.includes('不挡光：光能照到上面的云'), '')
  check('每层都标了合适区间', t4.includes('合适区间 30–75%') && t4.includes('合适区间 0–45%') && t4.includes('合适区间 0–25%'), '')
  check('底部说明了圆点/色带/颜色', t4.includes('圆点 = 这层今天的云量') && t4.includes('绿 = 帮上忙'), '')
  const dots = findAll(mounted.inst.tree, (n) => n.props && n.props.className === 'sg-dot')
  check('三层各一个圆点', dots.length === 3, String(dots.length))
  check('圆点位置就是实测百分比', dots.length === 3 && dots[0].props.style.left === '55%' && dots[1].props.style.left === '25%' && dots[2].props.style.left === '12%',
    dots.map((d) => d.props.style.left).join(','))
  const bands = findAll(mounted.inst.tree, (n) => n.props && n.props.className === 'sg-band')
  check('每层一个合适区间色带', bands.length === 3 && bands[0].props.style.left === '30%' && bands[0].props.style.width === '45%', bands.map((b) => `${b.props.style.left}/${b.props.style.width}`).join(','))
  // 红/绿只是颜色，结论文字要能直接读懂；给一个拖后腿的层看有没有标出来。
  const dragReport = {
    ...FAKE_REPORT,
    sunset: {
      ...FAKE_REPORT.sunset,
      score: 30, level: 'weak', limiter: 'low',
      clouds: { high: 55, mid: 25, low: 90 },
      factors: FAKE_REPORT.sunset.factors.map((f) => (f.key === 'low' ? { ...f, suit: 0.05, value: 90 } : f)),
    },
  }
  reportData = dragReport
  const reloadBtn = findAll(mounted.inst.tree, (n) => n.type === 'button' && String(textOf(n)) === '刷新')[0]
  reloadBtn.props.onClick()
  await mounted.pump()
  const t5 = textOf(mounted.inst.tree)
  check('低云 90% 给的是「压死地平线」', t5.includes('90%') && t5.includes('压死地平线：下面全暗'), t5.match(/[^ ]{0,12}90%[^ ]{0,12}/)?.[0] || '')
  check('拖后腿的那层打了标', t5.includes('最拖后腿'), '')
  check('高云 55% 仍说正合适', t5.includes('正合适：能接住光'), '')
  check('分数变化标了箭头', t5.includes('\u2193') && findAll(mounted.inst.tree, (n) => n.props && n.props.className === 'sg-delta').length === 1, '')
  reportData = FAKE_REPORT
}

console.log('晚霞翻篇（不等零点）：')
{
  const { pickSunset, autoIntervalMs } = moduleExport.__test
  // 广州 18:00（假时间）还在抬头时段里：今天。
  check('窗口结束前看今天', pickSunset(FAKE_REPORT, Date.parse('2026-12-14T10:00:00Z')).date === '2026-12-14', '')
  // 18:12（UTC 10:12）刚过窗口结束：翻到明天，哪怕还没到零点。
  check('窗口一结束就翻到明天', pickSunset(FAKE_REPORT, Date.parse('2026-12-14T10:12:00Z')).date === '2026-12-15', '')
  check('没到结束那一刻不提前翻', pickSunset(FAKE_REPORT, Date.parse('2026-12-14T10:10:59Z')).date === '2026-12-14', '')
  // 临近可看时段（窗口开始前两小时内）5 分钟；平时 15 分钟。
  check('平时 15 分钟刷一次', autoIntervalMs(FAKE_REPORT, Date.parse('2026-12-14T02:00:00Z')) === 15 * 60000, '')
  check('窗口开始前两小时内改 5 分钟', autoIntervalMs(FAKE_REPORT, Date.parse('2026-12-14T08:00:00Z')) === 5 * 60000, '')
  // 今天那场结束后，节奏跟着「明天」那一场走，不冷掉。
  check('翻到明天后仍按明天的窗口提速', autoIntervalMs(FAKE_REPORT, Date.parse('2026-12-14T12:00:00Z')) === 15 * 60000
    && autoIntervalMs(FAKE_REPORT, Date.parse('2026-12-15T07:30:00Z')) === 5 * 60000, '')

  // 真把「现在」拨过结束时刻，再触发一次对表：页面自己换成明天。
  fakeNowMs = Date.parse('2026-12-14T10:12:00.000Z')
  for (const fn of window.listeners.focus || []) fn()
  await mounted.pump()
  const t6 = textOf(mounted.inst.tree)
  check('过了结束时刻页面自动显示明天', t6.includes('2026-12-15') && t6.includes('71') && !t6.includes('82'), '')
  check('结论改口说「明晚」', t6.includes('明晚'), '')
  check('不再标「今天的日落已经过了」', !t6.includes('今天的日落已经过了'), '')
  // 明天这场还没到，所以也不再显示「就在这会儿」。
  check('明天这场不显示「就在这会儿」', !t6.includes('就在这会儿'), '')
  check('翻篇后云图按钮还可用（算的是明晚那一帧）', (() => {
    const btn = findAll(mounted.inst.tree, (n) => n.type === 'button' && String(textOf(n)) === '拉一张云图')[0]
    return Boolean(btn) && btn.props.disabled === false
  })(), '')
  // 回到今天看颜色：窗口开始前 2 小时到结束内显示「就在这会儿」。
  fakeNowMs = Date.parse('2026-12-14T10:00:00.000Z')
  for (const fn of window.listeners.focus || []) fn()
  await mounted.pump()
  const t7 = textOf(mounted.inst.tree)
  check('窗口内显示「就在这会儿，抬头看看」', t7.includes('就在这会儿，抬头看看'), '')
  check('回到今天这场（82）', t7.includes('82'), '')
  check('页脚写了自动更新节奏', t7.includes('每 15 分钟自动更新') || t7.includes('每 5 分钟自动更新'), '')
  check('页脚写了云量数据步长', t7.includes('云量：15 分钟一档'), '')
  check('页脚写了更新年龄', t7.includes('更新于') && (t7.includes('刚刚') || t7.includes('分钟前')), '')
}

console.log('换城市：')
const cityButton = findAll(tree, (node) => node.type === 'button'
  && String(textOf(node)).includes('广州'))[0]
check('找得到城市按钮', Boolean(cityButton))
cityButton.props.onClick()
await mounted.pump()

const input = findAll(mounted.inst.tree, (node) => node.type === 'input')[0]
check('点开后有搜索框', Boolean(input))
input.props.onChange({ target: { value: '上海' } })
// 搜索有 420ms 的防抖，这一步得比别处多等一会儿。
await mounted.pump(24, 40)
const results = findAll(mounted.inst.tree, (node) => node.type === 'button'
  && node.props.className === 'sg-result')
check('搜出来两个候选', results.length === 2, String(results.length))
check('请求带了 lang', requests.some((u) => u.includes('/geocode') && u.includes('lang=zh')), requests.filter((u) => u.includes('geocode')).join(' | '))

if (results[0]) results[0].props.onClick()
await mounted.pump(24, 40)
const afterPick = textOf(mounted.inst.tree)
check('POST 了 /city', requests.some((u) => u.endsWith('/city')), requests.slice(-4).join(' | '))
check('选完变成上海', afterPick.includes('上海'), afterPick.slice(0, 140))
check('选完又拉了一次预报', requests.filter((u) => u.endsWith('/forecast')).length >= 2)
check('选完把搜索框收起来了', findAll(mounted.inst.tree, (node) => node.type === 'input').length === 0)

console.log('侧栏图标：')
const icon = rowEntry.component({ size: 20, active: true })
const svg = findAll(icon, (node) => node.type === 'svg')[0]
check('图标是个 svg', Boolean(svg))
check('图标尺寸跟着宿主给', svg && svg.props.width === 20)
check('图标没有写死颜色', !JSON.stringify(icon).includes('#') || JSON.stringify(icon).includes('currentColor'))

console.log('卸载：')
mounted.unmount()
for (const cleanup of cleanups.reverse()) {
  try { cleanup() } catch (error) {
    failures += 1
    console.log(`  FAIL cleanup 抛了错 — ${error && error.message}`)
  }
}
check('样式摘干净了', styleNodes.length === 0, String(styleNodes.length))

console.log(failures === 0 ? '\n全部通过。' : `\n${failures} 项没过。`)
process.exit(failures === 0 ? 0 : 1)
