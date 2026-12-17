/**
 * 火烧云预报 · Client 半边
 * ============================================================================
 * 左侧栏一枚日落图标（`sidebar.panellist`，id=sunset-glow）+ 主区一整页
 * （`main` 槽，key=sunset-glow —— 宿主按 panellist 的 id 去 main 里取同名 key）。
 *
 * 数据全在 Host 侧（`/api/sunset-glow/*`），这里只做视图和交互：
 * 不要求任何 Harness Client 包，只 require('react')；样式只用 --dsw-alias-*
 * 主题令牌，亮/暗两套都能看。给人看的每一句都走 ctx.locale。
 *
 * 卸载时：两个槽注册随 ctx 一起摘掉；如果这一页正好在主区显示，先退回对话页
 * （只在 activePanelId 就是我们的时候才动，别人的页面一根手指都不碰）。
 * ============================================================================
 */
window.__ModuleLoader__.load({
  id: 'dsh-sunset-glow',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'sunsetGlow.panel'
    const ROUTE = '/api/sunset-glow'
    const PANEL_ID = 'sunset-glow'
    /** 内存里留最近一次结果：切走再切回来、二十分钟内不再打一次接口。 */
    const FRESH_MS = 20 * 60 * 1000
    const memo = { report: null, at: 0 }

    const dictionaries = {
      zh: {
        title: '火烧云预报',
        section_air: '空气与降水',
        tagline: '打开就拉一次 · 看这次天上会不会烧起来',
        tab_sunset: '晚霞',
        tab_sunrise: '朝霞',
        when_sunset: '今晚',
        when_sunrise_today: '今早',
        when_sunrise_next: '明早',
        refresh: '刷新',
        refreshing: '正在拉取…',
        retry: '重试',
        empty: '还没有数据',
        loading: '正在拉日落、日出和云量…',
        errorPrefix: '没拉成：',
        cityFallback: '选城市',
        searchPlaceholder: '搜索城市，中英文都行',
        searching: '正在找…',
        noMatch: '没有叫这个名字的地方',
        chip_sunset: '日落',
        chip_sunrise: '日出',
        chip_window: '可看',
        chip_peak: '最亮',
        chip_passed_sunset: '今天的日落已经过了',
        chip_passed_sunrise: '这一场朝霞已经过了',
        chip_next_day: '看的是明天',
        level_great: '极佳',
        level_good: '好',
        level_fair: '一般',
        level_weak: '偏弱',
        level_none: '基本没有',
        verdict_great: '{when}大概率烧得起来，值得提前找个视野没挡的地方。',
        verdict_good: '有机会，抬个头看看天边，说不定有惊喜。',
        verdict_fair: '一般般，云能红一小片，别抱太大期望。',
        verdict_weak: '云不太配合，只能指望一点点边角。',
        verdict_none: '{when}基本没戏，省一趟。',
        reason_none: '高云、中云和地平线的位置刚好配合，空气也合适。',
        reason_low: '低云压在地平线上，太阳的光够不到上面那层云。',
        reason_rain: '前后一小时有降水，云层太厚，看不出去。',
        reason_overcast: '高云或中云铺得太满，天会灰成一片，红不起来。',
        reason_cloudless: '天上几乎没有云，没东西可烧。',
        reason_aerosol: '空气里的悬浮物偏多，红光会被吃掉一截。',
        section_clouds: '云量分层',
        label_high: '高云',
        label_mid: '中云',
        label_low: '低云',
        ideal_hint: '细框是这一层最容易烧起来的区间。',
        label_aerosol: '气溶胶',
        label_pm25: 'PM2.5',
        label_rain: '降水',
        unit_mm: 'mm',
        rain_prob: '降雨概率 {n}%',
        aerosol_derived: '按 PM2.5 折算',
        aerosol_morning: '早晨按水汽折算过',
        aerosol_missing: '这一带没有气溶胶数据，已跳过这项',
        section_frame: '日落时刻云图',
        frame_hint: '红外云图，亮的是冷云顶（高云），暗的是地表或低云。这是那一刻天上真实的云，不是预报。',
        frame_load: '拉一张云图',
        frame_loading: '正在取卫星图…（第一次要下载几 MB，慢的时候一两分钟；之后走缓存）',
        frame_error: '没拉到：',
        frame_time: '卫星时刻 {time} UTC',
        frame_marker: '{name}（你在这儿）',
        source: '数据：Open-Meteo · 估算值，以肉眼为准',
        updated_at: '更新于 {time}',
      },
      en: {
        title: 'Sunset glow',
        section_air: 'Air and rain',
        tagline: 'Opens with a fresh pull · will the sky burn this time?',
        tab_sunset: 'Sunset',
        tab_sunrise: 'Sunrise',
        when_sunset: 'Tonight',
        when_sunrise_today: 'This morning',
        when_sunrise_next: 'Tomorrow morning',
        refresh: 'Refresh',
        refreshing: 'Fetching…',
        retry: 'Retry',
        empty: 'No data yet',
        loading: 'Pulling sunrise, sunset and cloud layers…',
        errorPrefix: 'Failed: ',
        cityFallback: 'Pick a city',
        searchPlaceholder: 'Search a city, any language',
        searching: 'Searching…',
        noMatch: 'No place by that name',
        chip_sunset: 'Sunset',
        chip_sunrise: 'Sunrise',
        chip_window: 'Window',
        chip_peak: 'Peak',
        chip_passed_sunset: "Today's sunset has passed",
        chip_passed_sunrise: 'This sunrise has passed',
        chip_next_day: "Tomorrow's forecast",
        level_great: 'Excellent',
        level_good: 'Good',
        level_fair: 'Fair',
        level_weak: 'Weak',
        level_none: 'Unlikely',
        verdict_great: '{when}: very likely to burn — worth finding a clear view of the horizon.',
        verdict_good: 'A real chance. Look at the horizon and you may get a show.',
        verdict_fair: 'Middling. A patch will glow, but do not expect the whole sky.',
        verdict_weak: 'The clouds are not cooperating; at best a faint edge.',
        verdict_none: '{when}: practically no chance — save the trip.',
        reason_none: 'High cloud, mid cloud, the horizon and the air all line up.',
        reason_low: 'Low cloud sits on the horizon, so sunlight cannot reach the upper deck.',
        reason_rain: 'Precipitation within an hour thickens the cloud and blocks the view.',
        reason_overcast: 'High or mid cloud is too thick, so the sky goes flat grey.',
        reason_cloudless: 'There is almost no cloud to catch the light.',
        reason_aerosol: 'Too much airborne haze, which eats the red.',
        section_clouds: 'Cloud layers',
        label_high: 'High',
        label_mid: 'Mid',
        label_low: 'Low',
        ideal_hint: 'The outlined band is where that layer glows best.',
        label_aerosol: 'Aerosol',
        label_pm25: 'PM2.5',
        label_rain: 'Rain',
        unit_mm: 'mm',
        rain_prob: '{n}% chance of rain',
        aerosol_derived: 'derived from PM2.5',
        aerosol_morning: 'morning moisture allowed for',
        aerosol_missing: 'No aerosol data for this area; the factor was skipped',
        section_frame: 'Cloud image at sunset',
        frame_hint: 'Infrared: bright is a cold cloud top (high cloud), dark is surface or low cloud. This is what the sky actually held at that moment, not a forecast.',
        frame_load: 'Fetch a cloud image',
        frame_loading: 'Fetching satellite image… (a few MB the first time, up to a minute or two on a slow link; cached afterwards)',
        frame_error: 'Failed: ',
        frame_time: 'Satellite time {time} UTC',
        frame_marker: '{name} (you are here)',
        source: 'Data: Open-Meteo · an estimate, trust your eyes',
        updated_at: 'Updated {time}',
      },
    }

    const CSS = `
.sg-page{box-sizing:border-box;height:100%;min-height:0;overflow-y:auto;display:flex;flex-direction:column;align-items:center;gap:16px;padding:26px clamp(20px,4vw,44px) 44px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px}
.sg-page>*{width:100%;max-width:760px}
.sg-head{display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap}
.sg-head-main{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 220px}
.sg-title{font-size:16px;line-height:24px;font-weight:600}
.sg-sub{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.sg-actions{display:flex;align-items:center;gap:8px;flex:none;flex-wrap:wrap;justify-content:flex-end}
.sg-tabs{display:inline-flex;gap:2px;padding:2px;border-radius:9px;background:var(--dsw-alias-bg-layer-2)}
.sg-tab{height:26px;padding:0 11px;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary);font-family:inherit;font-size:12px;line-height:18px;cursor:pointer;white-space:nowrap}
.sg-tab:hover{color:var(--dsw-alias-label-primary)}
.sg-tab-on{background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-weight:600}
.sg-btn{display:inline-flex;align-items:center;gap:6px;height:30px;padding:0 12px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px;line-height:18px;cursor:pointer;white-space:nowrap}
.sg-btn:hover{background:var(--dsw-alias-bg-layer-2)}
.sg-btn:disabled{opacity:.55;cursor:default}
.sg-btn-primary{border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary);background:transparent}
.sg-btn-primary:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2)}
.sg-caret{font-size:10px;line-height:1;opacity:.7}
.sg-hero{display:flex;gap:18px;align-items:stretch;border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1);padding:18px}
.sg-dial{flex:none;width:104px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px}
.sg-score{font-size:34px;line-height:38px;font-weight:600;font-variant-numeric:tabular-nums}
.sg-level{font-size:12px;line-height:18px;padding:1px 9px;border-radius:999px;border:1px solid currentColor;white-space:nowrap}
.sg-hero-body{display:flex;flex-direction:column;gap:6px;justify-content:center;min-width:0;flex:1}
.sg-verdict{font-size:15px;line-height:23px;font-weight:600}
.sg-reason{font-size:12.5px;line-height:19px;color:var(--dsw-alias-label-secondary)}
.sg-chips{display:flex;flex-wrap:wrap;gap:8px;margin-top:2px}
.sg-chip{display:inline-flex;align-items:center;gap:5px;height:24px;padding:0 9px;border-radius:7px;background:var(--dsw-alias-bg-layer-2);font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
.sg-chip b{font-weight:600;color:var(--dsw-alias-label-primary)}
.sg-chip-warn{color:var(--dsw-alias-state-warn-primary)}
.sg-section{display:flex;flex-direction:column;gap:11px;border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1);padding:16px 18px}
.sg-section-title{font-size:12px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.sg-bar-row{display:grid;grid-template-columns:44px 1fr 44px;align-items:center;gap:12px}
.sg-bar-label{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary)}
.sg-bar-value{font-size:12px;line-height:18px;text-align:right;font-variant-numeric:tabular-nums}
.sg-track{position:relative;height:8px;border-radius:999px;background:var(--dsw-alias-bg-layer-2)}
.sg-fill{position:absolute;left:0;top:0;bottom:0;border-radius:999px}
.sg-band{box-sizing:border-box;position:absolute;top:-3px;bottom:-3px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);pointer-events:none}
.sg-hint{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary)}
.sg-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px}
.sg-metric{display:flex;flex-direction:column;gap:1px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-2);padding:10px 12px;min-width:0}
.sg-metric-k{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary)}
.sg-metric-v{font-size:15px;line-height:22px;font-weight:600;font-variant-numeric:tabular-nums}
.sg-metric-u{font-size:11.5px;font-weight:400;color:var(--dsw-alias-label-secondary)}
.sg-metric-note{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}
.sg-picker{display:flex;flex-direction:column;gap:9px;border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1);padding:14px 16px}
.sg-input{box-sizing:border-box;width:100%;height:32px;padding:0 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font-family:inherit;font-size:13px;line-height:20px}
.sg-input:focus{outline:none;border-color:var(--dsw-alias-brand-primary)}
.sg-results{display:flex;flex-direction:column;gap:1px;max-height:232px;overflow-y:auto}
.sg-result{display:flex;align-items:baseline;gap:8px;width:100%;padding:7px 9px;border:0;border-radius:8px;background:transparent;text-align:left;font-family:inherit;font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary);cursor:pointer}
.sg-result:hover{background:var(--dsw-alias-bg-layer-2)}
.sg-result-detail{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary)}
.sg-placeholder{align-items:flex-start}
.sg-placeholder-text{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary)}
.sg-error{display:flex;align-items:center;gap:10px;flex-wrap:wrap;border:1px solid var(--dsw-alias-state-error-primary);border-radius:12px;background:var(--dsw-alias-bg-layer-1);padding:10px 14px;font-size:12.5px;line-height:19px;color:var(--dsw-alias-state-error-primary)}
.sg-error-inline{font-size:11.5px;line-height:17px;color:var(--dsw-alias-state-error-primary)}
.sg-frame{display:flex;flex-direction:column;gap:10px;align-items:flex-start}
.sg-frame-imgwrap{position:relative;width:100%;max-width:420px}
.sg-frame-imgwrap img{width:100%;border-radius:10px;border:1px solid var(--dsw-alias-border-l1);image-rendering:auto;display:block}
.sg-frame-marker{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:2px;pointer-events:none}
.sg-frame-marker-dot{width:14px;height:14px;border-radius:50%;border:2px solid #ffe14d;box-shadow:0 0 0 2px rgba(0,0,0,.45),0 0 8px rgba(255,225,77,.9);background:rgba(255,225,77,.25)}
.sg-frame-marker-label{font-size:11px;line-height:15px;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.85);white-space:nowrap}
.sg-frame-meta{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary)}
.sg-foot{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-secondary)}
@media (max-width:560px){
  .sg-hero{flex-direction:column;gap:12px}
  .sg-dial{width:auto;flex-direction:row;align-items:baseline;gap:10px}
  .sg-score{font-size:28px;line-height:32px}
  .sg-bar-row{grid-template-columns:40px 1fr 40px}
}
`

    /* ───────────────────────── 接口 ───────────────────────── */

    async function call(path, init) {
      const response = await fetch(`${ROUTE}${path}`, init)
      let payload = null
      try {
        payload = await response.json()
      } catch {
        throw new Error(`HTTP ${response.status}`)
      }
      if (!response.ok || payload?.ok === false) {
        throw new Error((payload && payload.error) || `HTTP ${response.status}`)
      }
      return payload
    }

    const sameCity = (a, b) => Boolean(a && b) && a.name === b.name
      && Math.abs(Number(a.latitude) - Number(b.latitude)) < 1e-6
      && Math.abs(Number(a.longitude) - Number(b.longitude)) < 1e-6

    function errorText(error) {
      const message = error && error.message ? error.message : String(error)
      return message.length > 160 ? `${message.slice(0, 160)}…` : message
    }

    function formatTime(iso) {
      try {
        const date = new Date(iso)
        if (Number.isNaN(date.getTime())) return ''
        return date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false })
      } catch {
        return ''
      }
    }

    function levelTone(level) {
      switch (level) {
        case 'great': return 'var(--dsw-alias-state-success-primary)'
        case 'good': return 'var(--dsw-alias-brand-primary)'
        case 'fair': return 'var(--dsw-alias-state-warn-primary)'
        case 'weak': return 'var(--dsw-alias-state-idle-primary)'
        default: return 'var(--dsw-alias-label-secondary)'
      }
    }

    function fillTone(suit) {
      if (suit === null || suit === undefined) return 'var(--dsw-alias-state-idle-primary)'
      if (suit >= 0.72) return 'var(--dsw-alias-state-success-primary)'
      if (suit >= 0.45) return 'var(--dsw-alias-state-warn-primary)'
      return 'var(--dsw-alias-state-error-primary)'
    }

    function suitOf(report, key) {
      if (!report || !Array.isArray(report.factors)) return null
      const found = report.factors.find((factor) => factor.key === key)
      return found && typeof found.suit === 'number' ? found.suit : null
    }

    function localeTag(localeService) {
      try {
        const snapshot = localeService.getLocale()
        const id = typeof snapshot === 'string'
          ? snapshot
          : snapshot && (snapshot.active ?? snapshot.locale ?? snapshot.id)
        return typeof id === 'string' && id.toLowerCase().startsWith('zh') ? 'zh' : 'en'
      } catch {
        return 'en'
      }
    }

    /* ───────────────────────── 图标 ───────────────────────── */

    function SidebarIcon(props) {
      const size = typeof props?.size === 'number' ? props.size : 20
      return h('svg', {
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        'aria-hidden': true,
        style: { display: 'block' },
      },
        h('path', {
          d: 'M6.6 16.8a5.4 5.4 0 0 1 10.8 0Z',
          fill: 'currentColor',
          opacity: 0.16,
        }),
        h('path', {
          d: 'M6.6 16.8a5.4 5.4 0 0 1 10.8 0',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
        }),
        h('path', {
          d: 'M2.8 16.8h18.4',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
        }),
        h('path', {
          d: 'M12 6.4v1.9M7.9 8.2l1.3 1.3M16.1 8.2l-1.3 1.3',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
        }),
      )
    }

    /* ───────────────────────── 面板 ───────────────────────── */

    function FireCloudPanel(props) {
      const t = props.t
      const lang = props.lang

      const [city, setCity] = React.useState(null)
      const [report, setReport] = React.useState(memo.report)
      // 默认看哪一场：上午打开就看朝霞，其余时间看晚霞。之后用户自己点。
      const [kind, setKind] = React.useState(() => (new Date().getHours() < 12 ? 'sunrise' : 'sunset'))
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState('')

      // 云图：null 表示还没拉，{loading} / {url,utc} / {error}
      const [frame, setFrame] = React.useState(null)

      const [picker, setPicker] = React.useState(false)
      const [query, setQuery] = React.useState('')
      const [hits, setHits] = React.useState([])
      const [searching, setSearching] = React.useState(false)
      const [searchError, setSearchError] = React.useState('')

      const alive = React.useRef(true)
      React.useEffect(() => () => { alive.current = false }, [])

      const load = React.useCallback(async () => {
        setBusy(true)
        setError('')
        try {
          const payload = await call('/forecast')
          if (!alive.current) return
          const next = payload.report || null
          setReport(next)
          if (next && next.city) setCity(next.city)
          memo.report = next
          memo.at = Date.now()
        } catch (err) {
          if (alive.current) setError(errorText(err))
        } finally {
          if (alive.current) setBusy(false)
        }
      }, [])

      // 云图时刻：日落那一刻往前 5 分钟，对齐到卫星的 10 分钟节拍。
      // report 里的钟点是当地墙上时间，要用 utcOffsetSeconds 换算成 UTC。
      // ⚠️ 这段算法必须和 host/forecast.js 的 sunsetFrameUtc 逐字一致 —— 启动预热
      // 按那边算出的时刻拉图，两边对不上就还是缓存 miss。selftest-client 锁死一致。
      const frameUtc = (() => {
        const w = report ? report.sunset : null
        if (!w || !w.date || !w.clock) return null
        const wall = Date.parse(`${w.date}T${w.clock}:00Z`)
        if (Number.isNaN(wall)) return null
        const utcMs = wall - (report.utcOffsetSeconds || 0) * 1000 - 5 * 60000
        const slot = new Date(Math.floor(utcMs / 600000) * 600000)
        const p = (n) => String(n).padStart(2, '0')
        return `${slot.getUTCFullYear()}${p(slot.getUTCMonth() + 1)}${p(slot.getUTCDate())}${p(slot.getUTCHours())}${p(slot.getUTCMinutes())}`
      })()

      const loadFrame = React.useCallback(async () => {
        if (!frameUtc) return
        setFrame({ loading: true, utc: frameUtc })
        try {
          const res = await fetch(`${ROUTE}/satellite?utc=${frameUtc}&size=320`)
          if (!res.ok) {
            let msg = `HTTP ${res.status}`
            try { const j = await res.json(); if (j && j.error) msg = j.error } catch { /* 不是 JSON 就算了 */ }
            throw new Error(msg)
          }
          const blob = await res.blob()
          const url = URL.createObjectURL(blob)
          if (!alive.current) { URL.revokeObjectURL(url); return }
          // 服务端可能把时刻往前挪了（日落还没到、或那张图还没发布），以它回的为准。
          const actual = res.headers.get('x-frame-time') || frameUtc
          setFrame((prev) => {
            if (prev && prev.url) URL.revokeObjectURL(prev.url)
            return { url, utc: actual, shifted: actual !== frameUtc }
          })
        } catch (err) {
          if (alive.current) setFrame({ error: errorText(err), utc: frameUtc })
        }
      }, [frameUtc])

      // 组件走的时候把 blob 收掉，别漏内存。
      React.useEffect(() => () => {
        setFrame((prev) => { if (prev && prev.url) URL.revokeObjectURL(prev.url); return null })
      }, [])

      // 打开这一页：先问本机存的是哪个城市，再看内存里那份还新不新。
      // 新就先用着（切走切回来不重复打接口），旧就拉一次。
      React.useEffect(() => {
        let cancelled = false
        ;(async () => {
          try {
            const state = await call('/state')
            if (cancelled) return
            const stored = state.city || null
            setCity(stored)
            const fresh = memo.report && Date.now() - memo.at < FRESH_MS
              && sameCity(stored, memo.report.city)
            if (fresh) setReport(memo.report)
            else await load()
          } catch (err) {
            if (!cancelled) setError(errorText(err))
          }
        })()
        return () => { cancelled = true }
      }, [load])

      // 换城市的搜索：停手 420ms 再发，别每敲一个字打一次接口。
      React.useEffect(() => {
        if (!picker) return undefined
        const text = query.trim()
        if (!text) {
          setHits([])
          setSearching(false)
          setSearchError('')
          return undefined
        }
        let cancelled = false
        setSearching(true)
        const timer = setTimeout(async () => {
          try {
            const payload = await call(`/geocode?q=${encodeURIComponent(text)}&lang=${lang}`)
            if (cancelled) return
            setHits(Array.isArray(payload.results) ? payload.results : [])
            setSearchError('')
          } catch (err) {
            if (cancelled) return
            setHits([])
            setSearchError(errorText(err))
          } finally {
            if (!cancelled) setSearching(false)
          }
        }, 420)
        return () => { cancelled = true; clearTimeout(timer) }
      }, [query, picker, lang])

      const pickCity = async (hit) => {
        setBusy(true)
        setError('')
        try {
          const payload = await call('/city', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(hit),
          })
          if (!alive.current) return
          setCity(payload.city || hit)
          memo.report = null
          // 换城市后先把上一座城的数字撤掉，别让新城市名配旧城市的分数。
          setReport(null)
          setPicker(false)
          setQuery('')
          setHits([])
          await load()
        } catch (err) {
          if (alive.current) {
            setError(errorText(err))
            setBusy(false)
          }
        }
      }

      const cityLabel = city
        ? (city.admin1 ? `${city.name} · ${city.admin1}` : city.name)
        : t('cityFallback')

      // 一场的具体数字都在 view 里；report 只剩城市、日期和这两场本身。
      const view = report ? report[kind] || null : null
      const sunriseIsToday = Boolean(
        report && report.sunrise && report.sunset && report.sunrise.date === report.sunset.date,
      )
      // 说「今晚」还是「明早」：朝霞翻到第二天时必须改口，不然读起来像在讲今天早上。
      const showWhen = kind === 'sunrise'
        ? t(sunriseIsToday ? 'when_sunrise_today' : 'when_sunrise_next')
        : t('when_sunset')

      const head = h('div', { className: 'sg-head' },
        h('div', { className: 'sg-head-main' },
          h('div', { className: 'sg-title' }, t('title')),
          h('div', { className: 'sg-sub' }, view ? `${view.date} · ${t(`tab_${kind}`)}` : t('tagline')),
        ),
        h('div', { className: 'sg-actions' },
          h('div', { className: 'sg-tabs', role: 'tablist' },
            ['sunset', 'sunrise'].map((key) => h('button', {
              key,
              type: 'button',
              role: 'tab',
              'aria-selected': kind === key ? 'true' : 'false',
              className: kind === key ? 'sg-tab sg-tab-on' : 'sg-tab',
              onClick: () => setKind(key),
            }, t(`tab_${key}`)))),
          h('button', {
            type: 'button',
            className: 'sg-btn',
            onClick: () => setPicker((open) => !open),
            'aria-expanded': picker ? 'true' : 'false',
          }, cityLabel, h('span', { className: 'sg-caret', 'aria-hidden': true }, '\u25BE')),
          h('button', {
            type: 'button',
            className: 'sg-btn sg-btn-primary',
            onClick: load,
            disabled: busy,
          }, busy ? t('refreshing') : t('refresh')),
        ),
      )

      const pickerNode = picker ? h('div', { className: 'sg-picker' },
        h('input', {
          type: 'search',
          className: 'sg-input',
          value: query,
          placeholder: t('searchPlaceholder'),
          'aria-label': t('searchPlaceholder'),
          autoFocus: true,
          onChange: (event) => setQuery(event.target.value),
        }),
        searching ? h('div', { className: 'sg-hint' }, t('searching')) : null,
        searchError ? h('div', { className: 'sg-error-inline', role: 'alert' }, searchError) : null,
        !searching && !searchError && query.trim() && hits.length === 0
          ? h('div', { className: 'sg-hint' }, t('noMatch'))
          : null,
        h('div', { className: 'sg-results' }, hits.map((hit) => h('button', {
          key: `${hit.name}|${hit.latitude}|${hit.longitude}`,
          type: 'button',
          className: 'sg-result',
          onClick: () => pickCity(hit),
        },
          h('span', null, hit.name),
          h('span', { className: 'sg-result-detail' }, [hit.admin1, hit.country].filter(Boolean).join(' · ')),
        ))),
      ) : null

      const errorNode = error ? h('div', { className: 'sg-error', role: 'alert' },
        h('span', null, `${t('errorPrefix')}${error}`),
        h('button', { type: 'button', className: 'sg-btn', onClick: () => { setError(''); load() } }, t('retry')),
      ) : null

      let body
      if (report && view) {
        const tone = levelTone(view.level)
        const chips = []
        if (view.passed) {
          chips.push(h('span', { key: 'passed', className: 'sg-chip sg-chip-warn' },
            t(kind === 'sunrise' ? 'chip_passed_sunrise' : 'chip_passed_sunset')))
        }
        if (kind === 'sunrise' && !sunriseIsToday) {
          chips.push(h('span', { key: 'nextday', className: 'sg-chip' }, t('chip_next_day')))
        }
        const chip = (key, labelKey, value) => h('span', { key, className: 'sg-chip' },
          h('span', null, t(labelKey)),
          h('b', null, value || '—'),
        )
        chips.push(chip(kind, kind === 'sunrise' ? 'chip_sunrise' : 'chip_sunset', view.clock))
        chips.push(chip('window', 'chip_window',
          view.window && view.window.start && view.window.end
            ? `${view.window.start}\u2013${view.window.end}`
            : ''))
        chips.push(chip('peak', 'chip_peak',
          view.window && view.window.peakStart && view.window.peakEnd
            ? `${view.window.peakStart}\u2013${view.window.peakEnd}`
            : ''))

        const hero = h('div', { className: 'sg-hero', key: 'hero' },
          h('div', { className: 'sg-dial' },
            h('div', { className: 'sg-score', style: { color: tone } }, String(view.score)),
            h('div', { className: 'sg-level', style: { color: tone } }, t(`level_${view.level}`)),
          ),
          h('div', { className: 'sg-hero-body' },
            h('div', { className: 'sg-verdict' }, t(`verdict_${view.level}`, { when: showWhen })),
            h('div', { className: 'sg-reason' }, t(`reason_${view.limiter}`)),
            h('div', { className: 'sg-chips' }, chips),
          ),
        )

        const bars = [
          { key: 'high', label: t('label_high'), ideal: [30, 75] },
          { key: 'mid', label: t('label_mid'), ideal: [0, 45] },
          { key: 'low', label: t('label_low'), ideal: [0, 25] },
        ].map((bar) => {
          const value = view.clouds ? view.clouds[bar.key] : null
          const suit = suitOf(view, bar.key)
          const width = value === null ? 0 : Math.max(0, Math.min(100, value))
          return h('div', { key: bar.key, className: 'sg-bar-row' },
            h('span', { className: 'sg-bar-label' }, bar.label),
            h('div', { className: 'sg-track' },
              h('div', {
                className: 'sg-fill',
                style: { width: `${width}%`, background: fillTone(suit) },
              }),
              h('div', {
                className: 'sg-band',
                style: { left: `${bar.ideal[0]}%`, width: `${bar.ideal[1] - bar.ideal[0]}%` },
              }),
            ),
            h('span', { className: 'sg-bar-value' }, value === null ? '\u2014' : `${value}%`),
          )
        })

        const cloudsSection = h('div', { className: 'sg-section', key: 'clouds' },
          h('div', { className: 'sg-section-title' }, t('section_clouds')),
          bars,
          h('div', { className: 'sg-hint' }, t('ideal_hint')),
        )

        const aerosol = view.aerosol || {}
        let aerosolNote = ''
        if (aerosol.source === 'pm25') aerosolNote = t('aerosol_derived')
        else if (aerosol.source === 'unavailable') aerosolNote = t('aerosol_missing')
        // 朝霞那一场的 AOD 判得宽一些，不说清楚会让人以为工具在乱报。
        if (kind === 'sunrise') aerosolNote = [aerosolNote, t('aerosol_morning')].filter(Boolean).join(' · ')

        const rain = view.rain || {}
        const metrics = [
          {
            key: 'aerosol',
            label: t('label_aerosol'),
            value: typeof aerosol.aod === 'number' ? aerosol.aod.toFixed(2) : '\u2014',
            unit: 'AOD',
            note: aerosolNote,
          },
          {
            key: 'pm25',
            label: t('label_pm25'),
            value: typeof aerosol.pm25 === 'number' ? String(aerosol.pm25) : '\u2014',
            unit: 'µg/m³',
            note: '',
          },
          {
            key: 'rain',
            label: t('label_rain'),
            value: typeof rain.mm === 'number' ? String(rain.mm) : '\u2014',
            unit: t('unit_mm'),
            note: typeof rain.prob === 'number' ? t('rain_prob', { n: rain.prob }) : '',
          },
        ].map((metric) => h('div', { key: metric.key, className: 'sg-metric' },
          h('span', { className: 'sg-metric-k' }, metric.label),
          h('span', { className: 'sg-metric-v' }, metric.value,
            metric.unit ? h('span', { className: 'sg-metric-u' }, ` ${metric.unit}`) : null),
          metric.note ? h('span', { className: 'sg-metric-note' }, metric.note) : null,
        ))

        const surfaceSection = h('div', { className: 'sg-section', key: 'surface' },
          h('div', { className: 'sg-section-title' }, t('section_air')),
          h('div', { className: 'sg-metrics' }, metrics),
        )

        const frameBody = (() => {
          if (!frame) {
            return h('button', {
              type: 'button',
              className: 'sg-btn sg-btn-primary',
              onClick: loadFrame,
              disabled: !frameUtc,
            }, t('frame_load'))
          }
          if (frame.loading) return h('div', { className: 'sg-hint' }, t('frame_loading'))
          if (frame.error) return h('div', { className: 'sg-error-inline', role: 'alert' }, `${t('frame_error')}${frame.error}`)
          // 图本来就是以当前城市为中心裁的，标记点固定在图中央——
          // 告诉看的人：这个点就是你这儿，周围哪块亮哪块暗一眼就对上了。
          return h('div', null,
            h('div', { className: 'sg-frame-imgwrap' },
              h('img', { src: frame.url, alt: t('section_frame'), width: 320, height: 320 }),
              h('div', { className: 'sg-frame-marker' },
                h('div', { className: 'sg-frame-marker-dot' }),
                h('div', { className: 'sg-frame-marker-label' }, t('frame_marker', { name: report.city.name })),
              ),
            ),
            h('div', { className: 'sg-frame-meta' },
              t('frame_time', { time: `${frame.utc.slice(0, 4)}-${frame.utc.slice(4, 6)}-${frame.utc.slice(6, 8)} ${frame.utc.slice(8, 10)}:${frame.utc.slice(10, 12)}` })),
          )
        })()

        const frameSection = h('div', { className: 'sg-section', key: 'frame' },
          h('div', { className: 'sg-section-title' }, t('section_frame')),
          h('div', { className: 'sg-frame' },
            frameBody,
            h('div', { className: 'sg-hint' }, t('frame_hint')),
          ),
        )

        body = [hero, cloudsSection, surfaceSection, frameSection]
      } else {
        body = [h('div', { className: 'sg-section sg-placeholder', key: 'empty' },
          h('div', { className: 'sg-placeholder-text' }, busy ? t('loading') : t('empty')),
          busy ? null : h('button', {
            type: 'button',
            className: 'sg-btn sg-btn-primary',
            onClick: load,
          }, t('refresh')),
        )]
      }

      const foot = h('div', { className: 'sg-foot' },
        h('span', null, t('source')),
        report && report.updatedAt
          ? h('span', null, t('updated_at', { time: formatTime(report.updatedAt) }))
          : null,
      )

      return h('div', { className: 'sg-page' },
        head,
        pickerNode,
        errorNode,
        body,
        foot,
      )
    }

    /* ───────────────────────── 插件 ───────────────────────── */

    function installStyle() {
      const id = 'sunset-glow-css'
      for (const stale of document.querySelectorAll(`style[data-plugin-css="${id}"]`)) stale.remove()
      const style = document.createElement('style')
      style.setAttribute('data-plugin-css', id)
      style.textContent = CSS
      document.head.appendChild(style)
      return () => { style.remove() }
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, dictionaries), 'sunset-glow: locale')
      ctx.effect(() => installStyle(), 'sunset-glow: styles')

      const t = ctx.locale.bind(NS)
      const lang = localeTag(ctx.locale)

      // main 必须先于 panellist 就绪：宿主按 panellist 的 id 去 main 里取页面，
      // 行先出现而页面还没注册的话，点击会被拒。
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
      }, () => h(FireCloudPanel, { t, lang })))

      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 12,
        label: () => t('title'),
        locale: NS,
      }, SidebarIcon))

      // 卸载时只在自己占着主区的情况下退回去；别人选中的页面不动。
      ctx.effect(() => () => {
        try {
          const layout = ctx.get('layout')
          const active = layout?.panelInfo?.getSnapshot?.()?.activePanelId
          if (active === PANEL_ID && typeof layout.selectPanel === 'function') layout.selectPanel(null)
        } catch {
          // 面板已经先一步没了也不用补偿，宿主自己会把选中项收回。
        }
      }, 'sunset-glow: 离开主区')
    }

    return { apply, inject: ['slots', 'locale'] }
  },
})
