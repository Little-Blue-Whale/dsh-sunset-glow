# dsh-sunset-glow

DSH（DeepSeek Harness）左侧栏里的一页火烧云预报：看下一次日落或日出，天上会不会烧起来。

![燃烧的晚霞：低低的地平线上，层叠的云被落日映成橙色](docs/preview.svg)

## 它做什么

点侧栏那枚落日图标，打开一页：

- 顶部在 **晚霞 / 朝霞** 之间切换。
- 一个 0–100 的鲜艳度分数 + 五档等级（极佳 / 好 / 一般 / 偏弱 / 基本没有）。
- 一句结论，和一句「为什么不烧」——取扣分最狠的那一项。
- 最值得抬头的时段，以及三层云量、气溶胶、降水的实测值。

朝霞永远指向**下一次还没到的日出**：下午打开是明早，凌晨打开是今早。晚霞是今天这一场，过了会标一条「已经过了」。

## 怎么算的

四个因子相乘，不是加权平均——任何一项不合格，整场就没戏：

| 因子 | 看什么 | 为什么 |
|---|---|---|
| canvas | 高云、中云的量 | 云是画布。晴空没东西可烧，铺满又灰成一片 |
| path | 低云的量 | 低云压在地平线上，阳光够不到上面那层 |
| air | AOD（气溶胶光学厚度） | 太少红不起来，太多把红吃掉 |
| rain | 前后一小时的降水 | 一场过云雨就把云层压死 |

再叠几条硬上限：低云 ≥85% 封顶 15 分，降水 ≥2mm 封顶 16 分，高云中云同时铺满封顶 26 分，晴空封顶 14 分。

### 朝霞和晚霞的两处不同

同一条曲线，只有两处要分开：

1. **时刻**：一个取落日，一个取日出。抬头时段都是那一刻前 20 分钟到后 28 分钟。
2. **气溶胶的判法**：早晨有逆温，又攒了一夜的悬浮物，AOD 天然比傍晚高一截。多出来那部分主要是水汽（散射偏白）而不是干霾。照傍晚的曲线直判，朝霞会被系统性地压低，所以判定时先把 AOD 除以 1.35 再查表。**界面上显示的仍然是实测值。**

1.35 是折中的数：不放宽，早晨动辄 0.8–1.2 的 AOD 会把朝霞压到「偏弱」；放宽太多，真碰上沙尘那天又会误报「极佳」。

## 日落时刻云图

页面底部有个「拉一张云图」：取日落那一刻（往前 5 分钟、再对齐到卫星的 10 分钟节拍）的
Himawari-9 红外云图，以你选的城市为中心，边长约 640 公里。

用的是红外窗区（B13，10.4 µm），所以**白天黑夜都能用**——火烧云发生在日落，可见光早就暗了。
显示时做了反色：**亮的是冷云顶（高云），暗的是地表或低云**。

数据来自 AWS 上公开的 `noaa-himawari9` 桶：每个时刻取 2 个分块、约 5 MB，下完缓存在本机
（`~/.dsh/sunset-glow/frames/`），同一时刻只拉一次。

**这是实况，不是预报，也不参与分数计算。** 分数仍然只来自 Open-Meteo 的格点数据。
理由是：卫星能回答「西边有没有云」，但判「烧不烧」还要看云型、气溶胶和光照角度；
那套判据还没拿真值校准过，所以先不接进来，只做给人看。
## 已知局限

- **格点抓不住碎云**。数据是 9–25 km 的格点，地平线上那几片十几米宽的碎云它看不见。它回答的是「值不值得抬头」，不是「一定烧」。
- **只对 DSH 有效**。这一页靠 DSH 的 `__ModuleLoader__`、slots、locale 这些内部接口活着，DSH 升级一次可能就废。不是通用组件，也别指望能挪进别的前端。
- 气溶胶是加分项不是必需项：接口挂了会自动跳过该项，分数仍然给得出来。

## 装到 DSH 里

目前**没有发布到 npm**，只能手工装。DSH 的本地插件惯常做法是「源码放别处 + 在 profile 的 node_modules 里挂个链接」：

1. 把这个仓库放在任意位置，比如 `C:\plugins\dsh-sunset-glow`。
2. 在 profile 的 `node_modules` 里建一个目录链接指过去：

   ```powershell
   New-Item -ItemType Junction \
     -Path "$env:USERPROFILE\.dsh\profiles\<profile>\node_modules\dsh-sunset-glow" \
     -Target "C:\plugins\dsh-sunset-glow"
   ```

   macOS / Linux 用 `ln -s` 即可。

3. 在同一个 profile 的 `cordis.patch.yml` 里加一行 insert，照这个仓库里 `cordis.patch.yml` 的样子写，`id` 用 `dsh-sunset-glow:firecloud`，`name` 用 `dsh-sunset-glow`。
4. 重启 DSH。

城市默认广州，选过之后存在 `~/.dsh/sunset-glow/settings.json`（可用 `DSH_SUNSET_GLOW_HOME` 换目录）。

## 数据

全部来自 [Open-Meteo](https://open-meteo.com/) 的免费接口，不需要 API key：

- `api.open-meteo.com/v1/forecast` —— 日出日落、分层云量、降水
- `air-quality-api.open-meteo.com/v1/air-quality` —— AOD、PM2.5
- `geocoding-api.open-meteo.com/v1/search` —— 换城市时找坐标

取数在 Host 侧做，不走浏览器：浏览器直连会碰 CORS。

## 自己跑

```bash
node selftest.mjs          # 宿主侧：算分、跨天取数、设置落盘
node selftest.mjs --net    # 加一步真实联网，拉一次广州的预报
node selftest-client.mjs   # 界面侧：用一个最小 React 替身把页面渲染一遍
```

`selftest-client.mjs` 不验外观（那是装完在页面里看的事），只保证「点开不会白屏」。

## 许可

MIT。