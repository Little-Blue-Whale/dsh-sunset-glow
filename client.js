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
    /** 内存里留最近一次结果：切走再切回来，两分钟内不再打一次接口。 */
    const FRESH_MS = 2 * 60 * 1000
    /** 平时多久自动拉一次；临近可看时段（窗口开始前两小时到窗口结束）改成更勤的节奏。 */
    const AUTO_IDLE_MS = 15 * 60 * 1000
    const AUTO_HOT_MS = 5 * 60 * 1000
    /** 切回页面（可见性变化或窗口得焦）时，数据超过这么久就立刻补拉一次。 */
    const STALE_ON_FOCUS_MS = 2 * 60 * 1000
    /** 窗口开始前多久算「临近」，进入高频刷新。 */
    const HOT_LEAD_MS = 2 * 60 * 60 * 1000
    /** 分数跟上一次比变了这么多才标箭头。 */
    const DELTA_SHOW = 10
    const memo = { report: null, at: 0 }
    const memoExtra = { scores: {}, delta: {} }

    const dictionaries = {
      zh: {
        title: '火烧云预报',
        section_air: '空气与降水',
        tagline: '打开就拉一次 · 看这次天上会不会烧起来',
        tab_sunset: '晚霞',
        tab_sunrise: '朝霞',
        when_sunset: '今晚',
        when_sunset_next: '明晚',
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
        chip_now: '就在这会儿，抬头看看',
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
        ideal_hint: '圆点 = 这层今天的云量。浅色带 = 它最合适的区间；颜色：绿 = 帮上忙，黄 = 一般，红 = 拖后腿。',
        layer_drag: '最拖后腿',
        layer_fit: '合适区间 {lo}–{hi}%',
        layer_nodata: '没有这层的数据，已跳过',
        high_none: '几乎没有：没东西可烧',
        high_sparse: '偏少：能红的地方不多',
        high_ideal: '正合适：能接住光',
        high_dense: '偏满：天容易发灰',
        high_over: '铺得太满：会灰成一片',
        mid_none: '基本没有：靠高云撑场子',
        mid_ideal: '正好：添一层红，不挡光',
        mid_heavy: '偏多：光会暗一截',
        mid_over: '太厚：容易发灰',
        low_ideal: '不挡光：光能照到上面的云',
        low_some: '有点多：会挡掉一些光',
        low_heavy: '压得低：光很难透过来',
        low_over: '压死地平线：下面全暗',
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
        updated_at: '更新于 {time} · {age}',
        age_now: '刚刚',
        age_minutes: '{n} 分钟前',
        age_hours: '{n} 小时前',
        auto_hot: '临近可看时段，每 5 分钟自动更新',
        auto_idle: '每 15 分钟自动更新',
        resolution_15: '云量：15 分钟一档',
        resolution_60: '云量：整点一档',
        delta_up: '比上次高 {n}',
        delta_down: '比上次低 {n}',
      },
      en: {
        title: 'Sunset glow',
        section_air: 'Air and rain',
        tagline: 'Opens with a fresh pull · will the sky burn this time?',
        tab_sunset: 'Sunset',
        tab_sunrise: 'Sunrise',
        when_sunset: 'Tonight',
        when_sunset_next: 'Tomorrow evening',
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
        chip_now: 'This is the moment — look up',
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
        ideal_hint: 'Dot = that layer\u2019s cloud cover today. Shaded band = its sweet spot. Colour: green helps, amber is middling, red drags.',
        layer_drag: 'Biggest drag',
        layer_fit: 'Sweet spot {lo}–{hi}%',
        layer_nodata: 'No data for this layer; skipped',
        high_none: 'Almost none: nothing to light up',
        high_sparse: 'Sparse: only small patches will glow',
        high_ideal: 'Just right: it can catch the light',
        high_dense: 'A bit full: the sky may turn grey',
        high_over: 'Too thick: it will go flat grey',
        mid_none: 'Barely any: the high layer carries it',
        mid_ideal: 'Good: adds colour without blocking light',
        mid_heavy: 'Too much: the light dims a notch',
        mid_over: 'Too thick: it turns grey',
        low_ideal: 'No blockage: light reaches the clouds above',
        low_some: 'A bit much: it blocks some light',
        low_heavy: 'Sitting low: light struggles to get through',
        low_over: 'Sealing the horizon: everything below goes dark',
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
        updated_at: 'Updated {time} · {age}',
        age_now: 'just now',
        age_minutes: '{n} min ago',
        age_hours: '{n} h ago',
        auto_hot: 'Near the viewing window, refreshing every 5 min',
        auto_idle: 'Refreshes every 15 min',
        resolution_15: 'Clouds: 15-minute steps',
        resolution_60: 'Clouds: hourly steps',
        delta_up: '{n} higher than last time',
        delta_down: '{n} lower than last time',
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
.sg-chip-now{color:var(--dsw-alias-brand-primary)}
.sg-delta{font-size:11px;line-height:16px;font-weight:600;margin-left:6px;vertical-align:middle;font-variant-numeric:tabular-nums}
.sg-section{display:flex;flex-direction:column;gap:11px;border:1px solid var(--dsw-alias-border-l1);border-radius:14px;background:var(--dsw-alias-bg-layer-1);padding:16px 18px}
.sg-section-title{font-size:12px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-secondary)}
.sg-layers{display:flex;flex-direction:column;gap:14px}
.sg-layer{display:flex;flex-direction:column;gap:6px}
.sg-layer-head{display:flex;align-items:center;gap:8px}
.sg-layer-name{font-size:12px;line-height:18px;font-weight:600}
.sg-layer-drag{font-size:10.5px;line-height:16px;padding:0 6px;border-radius:999px;border:1px solid currentColor;color:var(--dsw-alias-state-warn-primary);white-space:nowrap}
.sg-layer-value{margin-left:auto;font-size:15px;line-height:20px;font-weight:600;font-variant-numeric:tabular-nums}
.sg-track{position:relative;height:10px;border-radius:999px;background:var(--dsw-alias-bg-layer-2)}
.sg-band{position:absolute;top:0;bottom:0;border-radius:999px;background:color-mix(in srgb,var(--dsw-alias-brand-primary) 28%,transparent);pointer-events:none}
.sg-dot{position:absolute;top:50%;width:14px;height:14px;border-radius:50%;box-sizing:border-box;border:2px solid var(--dsw-alias-bg-layer-1);box-shadow:0 0 0 1px var(--dsw-alias-border-l2);transform:translate(-50%,-50%);pointer-events:none}
.sg-layer-foot{display:flex;align-items:baseline;justify-content:space-between;gap:4px 10px;flex-wrap:wrap}
.sg-layer-note{font-size:12px;line-height:18px;color:var(--dsw-alias-label-primary)}
.sg-layer-range{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap}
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

    /** 一层云量的直白说法：区间来自打分曲线（forecast.js 的 piecewise），跟颜色同源。 */
    const LAYER_BANDS = {
      high: { lo: 30, hi: 75, none: 8, sparse: 30, dense: 75, over: 88 },
      mid: { lo: 0, hi: 45, none: 8, heavy: 45, over: 70 },
      low: { lo: 0, hi: 25, some: 25, heavy: 50, over: 75 },
    }
    function layerNoteKey(key, value) {
      const b = LAYER_BANDS[key]
      if (!b) return null
      if (key === 'high') {
        if (value < b.none) return 'high_none'
        if (value < b.sparse) return 'high_sparse'
        if (value <= b.hi) return 'high_ideal'
        if (value < b.over) return 'high_dense'
        return 'high_over'
      }
      if (key === 'mid') {
        if (value < b.none) return 'mid_none'
        if (value <= b.hi) return 'mid_ideal'
        if (value < b.over) return 'mid_heavy'
        return 'mid_over'
      }
      if (value <= b.hi) return 'low_ideal'
      if (value < b.over) return value < b.heavy ? 'low_some' : 'low_heavy'
      return 'low_over'
    }

    function suitOf(report, key) {
      if (!report || !Array.isArray(report.factors)) return null
      const found = report.factors.find((factor) => factor.key === key)
      return found && typeof found.suit === 'number' ? found.suit : null
    }

    /**
     * 现在该看哪一场晚霞：今天这场的抬头时段结束（endsAt）就翻到明天，不等零点。
     * ⚠️ 和 host/forecast.js 的 activeSunset 同一套判断；selftest-client 锁死一致。
     */
    function pickSunset(report, nowMs) {
      const today = report && report.sunset ? report.sunset : null
      const next = report && report.sunsetNext ? report.sunsetNext : null
      if (today && next && next.date !== today.date && today.endsAt) {
        const ends = Date.parse(today.endsAt)
        if (Number.isFinite(ends) && nowMs >= ends) return next
      }
      return today
    }

    /**
     * 晚霞的云图时刻：今晚或明晚（看 pickSunset 的结果），日落往前 5 分钟、
     * 对齐到卫星的 10 分钟节拍。朝霞仍是下一次日出。
     */
    function frameUtcOf(report, kind, nowMs) {
      const w = report ? (kind === 'sunset' ? pickSunset(report, nowMs) : report.sunrise) : null
      if (!w || !w.date || !w.clock) return null
      const wall = Date.parse(`${w.date}T${w.clock}:00Z`)
      if (Number.isNaN(wall)) return null
      const utcMs = wall - (report.utcOffsetSeconds || 0) * 1000 - 5 * 60000
      const slot = new Date(Math.floor(utcMs / 600000) * 600000)
      const p = (n) => String(n).padStart(2, '0')
      return `${slot.getUTCFullYear()}${p(slot.getUTCMonth() + 1)}${p(slot.getUTCDate())}${p(slot.getUTCHours())}${p(slot.getUTCMinutes())}`
    }

    /** 下一场晚霞抬头窗口的起点（毫秒）：用来决定自动刷新的节奏。 */
    function nextWindowStartMs(report, nowMs) {
      const today = report && report.sunset ? report.sunset : null
      const next = report && report.sunsetNext ? report.sunsetNext : null
      const upcoming = today && today.endsAt && nowMs < Date.parse(today.endsAt) ? today : next
      const starts = upcoming && upcoming.startsAt ? Date.parse(upcoming.startsAt) : NaN
      return Number.isFinite(starts) ? starts : null
    }

    function autoIntervalMs(report, nowMs) {
      const starts = nextWindowStartMs(report, nowMs)
      if (starts === null) return AUTO_IDLE_MS
      return nowMs >= starts - HOT_LEAD_MS ? AUTO_HOT_MS : AUTO_IDLE_MS
    }

    function ageText(t, at, nowMs) {
      const minutes = Math.max(0, Math.round((nowMs - at) / 60000))
      if (minutes < 1) return t('age_now')
      if (minutes < 60) return t('age_minutes', { n: minutes })
      return t('age_hours', { n: Math.round(minutes / 60) })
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
      // 让「现在」跟着时间走：晚霞结束自动翻篇、更新年龄、自动刷新节奏都靠它。
      // 不用时钟（setInterval）直接算一个 tick：浏览器对后台页面的定时器会节流，
      // 但面板重新可见时立刻重算一次，就追得上。
      const [nowMs, setNowMs] = React.useState(() => Date.now())

      // 云图：null 表示还没拉，{loading} / {url,utc} / {error}
      const [frame, setFrame] = React.useState(null)

      const [picker, setPicker] = React.useState(false)
      const [query, setQuery] = React.useState('')
      const [hits, setHits] = React.useState([])
      const [searching, setSearching] = React.useState(false)
      const [searchError, setSearchError] = React.useState('')

      const alive = React.useRef(true)
      React.useEffect(() => () => { alive.current = false }, [])

      // 手动刷新和自动刷新都走这里；silent 时不显示「正在拉取」，保留旧数据。
      const load = React.useCallback(async (silent = false) => {
        if (!silent) setBusy(true)
        setError('')
        try {
          const payload = await call('/forecast')
          if (!alive.current) return
          const next = payload.report || null
          // 分数变化：只跟同一城市、同一天、同一场比；换了城市或换了一天就不比。
          const rememberScores = (rep) => {
            const out = {}
            if (rep && rep.sunset) out[`sunset|${rep.sunset.date}`] = rep.sunset
            if (rep && rep.sunrise) out[`sunrise|${rep.sunrise.date}`] = rep.sunrise
            if (rep && rep.sunsetNext) out[`sunset|${rep.sunsetNext.date}`] = rep.sunsetNext
            const delta = {}
            for (const [key, event] of Object.entries(out)) {
              const old = memoExtra.scores[key]
              if (typeof old === 'number') {
                const d = event.score - old
                if (Math.abs(d) >= DELTA_SHOW) delta[key] = d
              }
            }
            const prevCity = memo.report && memo.report.city
            const sameCityNow = prevCity && next && next.city
              && sameCity(prevCity, next.city)
            memoExtra.delta = sameCityNow ? delta : {}
            // 只留当前这份报告里的场次：旧日期的分数沉掉，别越攒越多。
            memoExtra.scores = Object.fromEntries(Object.entries(out).map(([k, e]) => [k, e.score]))
            return sameCityNow ? delta : {}
          }
          if (next) {
            memoExtra.delta = rememberScores(next)
          }
          setReport(next)
          if (next && next.city) setCity(next.city)
          memo.report = next
          memo.at = Date.now()
          setNowMs(Date.now())
        } catch (err) {
          // 自动刷新失败：旧数据照留着，只在还没数据的时候把错误亮出来；
          // 有旧数据就静默，下次重试。
          if (alive.current && (!silent || !memo.report)) setError(errorText(err))
        } finally {
          if (alive.current && !silent) setBusy(false)
        }
      }, [])

      // 静止时每 30 秒走一格「现在」；面板重新可见时立刻对一次表。
      React.useEffect(() => {
        const tick = () => { if (alive.current) setNowMs(Date.now()) }
        const timer = setInterval(tick, 30000)
        const onVisible = () => { if (document.visibilityState === 'visible') tick() }
        document.addEventListener('visibilitychange', onVisible)
        window.addEventListener('focus', tick)
        return () => {
          clearInterval(timer)
          document.removeEventListener('visibilitychange', onVisible)
          window.removeEventListener('focus', tick)
        }
      }, [])

      // 自动刷新：临近可看时段（窗口开始前两小时到窗口结束）5 分钟一次，
      // 平时 15 分钟一次；面板重新可见或窗口得焦、数据超过两分钟旧就立刻补拉。
      React.useEffect(() => {
        let cancelled = false
        const timer = setInterval(() => {
          if (cancelled || busy || !memo.report) return
          if (document.visibilityState !== 'visible') return
          const now = Date.now()
          if (now - memo.at >= autoIntervalMs(memo.report, now)) load(true)
        }, 30000)
        const staleCheck = () => {
          if (cancelled || busy || !memo.report) return
          const now = Date.now()
          if (document.visibilityState === 'visible' && now - memo.at >= STALE_ON_FOCUS_MS) load(true)
        }
        const onVisible = () => { if (document.visibilityState === 'visible') staleCheck() }
        document.addEventListener('visibilitychange', onVisible)
        window.addEventListener('focus', staleCheck)
        return () => {
          cancelled = true
          clearInterval(timer)
          document.removeEventListener('visibilitychange', onVisible)
          window.removeEventListener('focus', staleCheck)
        }
      }, [busy, load])

      // 已经有一份结果的时候，不主动打接口：每 30 秒的 tick 自己会判断。
      const manualLoad = React.useCallback(() => { load(false) }, [load])

      // 云图时刻跟着当前看的那一场走：晚霞翻到明天后，云图也换成明天日落那一帧。
      // ⚠️ 这套算法必须和 host/forecast.js 的 sunsetFrameUtc（sunset 取 activeSunset）
      // 一致 —— 启动预热按那边算出的时刻拉图，两边对不上就还是缓存 miss。
      const frameUtc = frameUtcOf(report, kind, nowMs)
      // 换了一场（比如晚霞翻到明晚）就把旧云图收掉，别让明晚的标题配今晚的图。
      React.useEffect(() => {
        setFrame((prev) => { if (prev && prev.url) URL.revokeObjectURL(prev.url); return null })
      }, [frameUtc])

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
            else await load(false)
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

      // 一场的具体数字都在 view 里；report 只剩城市、日期和这几场本身。
      // 晚霞：今天这场抬头窗口结束了就显示明天，不等零点（pickSunset 跟 host 同一套判断）。
      const view = report ? (kind === 'sunset' ? pickSunset(report, nowMs) : report.sunrise || null) : null
      const sunriseIsToday = Boolean(
        report && report.sunrise && report.sunset && report.sunrise.date === report.sunset.date,
      )
      // 说「今晚」/「明晚」/「今早」/「明早」：翻到第二天时必须改口，不然读起来像在讲今天。
      const sunsetIsTomorrow = Boolean(
        report && kind === 'sunset' && report.sunsetNext && view && view.date === report.sunsetNext.date
          && view.date !== report.sunset.date,
      )
      const showWhen = kind === 'sunrise'
        ? t(sunriseIsToday ? 'when_sunrise_today' : 'when_sunrise_next')
        : t(sunsetIsTomorrow ? 'when_sunset_next' : 'when_sunset')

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
            onClick: manualLoad,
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
        h('button', { type: 'button', className: 'sg-btn', onClick: () => { setError(''); manualLoad() } }, t('retry')),
      ) : null

      let body
      if (report && view) {
        const tone = levelTone(view.level)
        const chips = []
        // 今晚 / 明晚 / 今早 / 明早，永远放在第一枚，翻篇时一眼能看出来。
        chips.push(h('span', { key: 'when', className: 'sg-chip' }, h('b', null, showWhen)))
        if (view.passed) {
          chips.push(h('span', { key: 'passed', className: 'sg-chip sg-chip-warn' },
            t(kind === 'sunrise' ? 'chip_passed_sunrise' : 'chip_passed_sunset')))
        }
        // 正在可看时段里：就这一会儿，抬头看看。
        if (view.startsAt && view.endsAt && !view.ended) {
          const starts = Date.parse(view.startsAt)
          const ends = Date.parse(view.endsAt)
          if (nowMs >= starts && nowMs < ends) {
            chips.push(h('span', { key: 'now', className: 'sg-chip sg-chip-now' }, t('chip_now')))
          }
        }
        if (kind === 'sunrise' && !sunriseIsToday) {
          chips.push(h('span', { key: 'nextday', className: 'sg-chip' }, t('chip_next_day')))
        }
        const delta = memoExtra.delta[`${kind}|${view.date}`]
        const deltaNode = typeof delta === 'number' && delta !== 0
          ? h('span', {
            className: 'sg-delta',
            style: { color: delta > 0 ? 'var(--dsw-alias-state-success-primary)' : 'var(--dsw-alias-state-error-primary)' },
            title: delta > 0 ? t('delta_up', { n: Math.abs(delta) }) : t('delta_down', { n: Math.abs(delta) }),
          }, `${delta > 0 ? '\u2191' : '\u2193'}${Math.abs(delta)}`)
          : null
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
            h('div', { className: 'sg-score', style: { color: tone } }, String(view.score), deltaNode),
            h('div', { className: 'sg-level', style: { color: tone } }, t(`level_${view.level}`)),
          ),
          h('div', { className: 'sg-hero-body' },
            h('div', { className: 'sg-verdict' }, t(`verdict_${view.level}`, { when: showWhen })),
            h('div', { className: 'sg-reason' }, t(`reason_${view.limiter}`)),
            h('div', { className: 'sg-chips' }, chips),
          ),
        )

        // 三层云：圆点 = 这层今天的云量（落在 0–100 的尺上），浅色带 = 最合适的区间，
        // 圆点颜色跟 liftTone 一致：绿 = 帮得上忙、黄 = 一般、红 = 拖后腿。
        // 文字结论和颜色同源，第一次看的人不用猜颜色、也不用猜条的长度。
        const dragging = view.limiter
        const layers = [
          { key: 'high', label: t('label_high') },
          { key: 'mid', label: t('label_mid') },
          { key: 'low', label: t('label_low') },
        ].map((layer) => {
          const value = view.clouds ? view.clouds[layer.key] : null
          const suit = suitOf(view, layer.key)
          const band = LAYER_BANDS[layer.key]
          const pctValue = value === null || value === undefined ? null : Math.max(0, Math.min(100, value))
          const noteKey = layerNoteKey(layer.key, pctValue)
          const isDrag = dragging === layer.key
            || (layer.key === 'high' && dragging === 'overcast')
            || (layer.key === 'mid' && dragging === 'overcast')
          return h('div', { key: layer.key, className: 'sg-layer' },
            h('div', { className: 'sg-layer-head' },
              h('span', { className: 'sg-layer-name' }, layer.label),
              isDrag ? h('span', { className: 'sg-layer-drag' }, t('layer_drag')) : null,
              h('span', { className: 'sg-layer-value', style: { color: fillTone(suit) } },
                pctValue === null ? '\u2014' : `${pctValue}%`),
            ),
            h('div', { className: 'sg-track', role: 'img', 'aria-label': `${layer.label} ${pctValue === null ? '\u2014' : `${pctValue}%`}` },
              h('div', {
                className: 'sg-band',
                style: { left: `${band.lo}%`, width: `${Math.max(0, band.hi - band.lo)}%` },
              }),
              pctValue === null ? null : h('div', {
                className: 'sg-dot',
                style: { left: `${pctValue}%`, background: fillTone(suit) },
              }),
            ),
            h('div', { className: 'sg-layer-foot' },
              h('span', { className: 'sg-layer-note' }, pctValue === null ? t('layer_nodata') : t(noteKey)),
              h('span', { className: 'sg-layer-range' }, t('layer_fit', { lo: band.lo, hi: band.hi })),
            ),
          )
        })

        const cloudsSection = h('div', { className: 'sg-section', key: 'clouds' },
          h('div', { className: 'sg-section-title' }, t('section_clouds')),
          h('div', { className: 'sg-layers' }, layers),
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
            onClick: manualLoad,
          }, t('refresh')),
        )]
      }

      const hotNow = report ? autoIntervalMs(report, nowMs) === AUTO_HOT_MS : false
      const foot = h('div', { className: 'sg-foot' },
        h('span', null, t('source')),
        report && report.updatedAt
          ? h('span', null, t('updated_at', { time: formatTime(report.updatedAt), age: ageText(t, memo.at || Date.parse(report.updatedAt), nowMs) }))
          : null,
        report
          ? h('span', null, hotNow ? t('auto_hot') : t('auto_idle'))
          : null,
        report
          ? h('span', null, report.resolution === 15 ? t('resolution_15') : t('resolution_60'))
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

    return {
      apply,
      inject: ['slots', 'locale'],
      // 给 selftest-client.mjs 用：纯函数直接验，不依赖真实页面。
      __test: { pickSunset, frameUtcOf, autoIntervalMs, nextWindowStartMs, layerNoteKey, LAYER_BANDS },
    }
  },
})
