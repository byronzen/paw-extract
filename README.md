# 《金港柴兵 · PAW EXTRACT》

> **3D 卡通阳光海港搜打撤动作射击游戏 · AI 游戏产品经理多模态工业化管线（V4.0）实战作品（v1.0.0）**
>
> [![CI Verify](https://github.com/byronzen/paw-extract/actions/workflows/ci.yml/badge.svg)](https://github.com/byronzen/paw-extract/actions/workflows/ci.yml)
> [![Deploy Pages](https://github.com/byronzen/paw-extract/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/byronzen/paw-extract/actions/workflows/deploy-pages.yml)
> [![License: MIT](https://img.shields.io/badge/Code%20License-MIT-FFB109.svg)](./LICENSE)

**作者 / AI 产品经理**：`byronzen` · **[个人作品集主页](https://github.com/byronzen)** · **[作品 #1：《赤霄绘卷 / Crimson Scroll》](https://github.com/byronzen/crimson-scroll)** · **[作品 #2：《极速破界：霓虹湾 / Apex Rush: Neon Bay》](https://github.com/byronzen/apex-rush-neon-bay)**  
**在线即玩（桌面 & 移动端免安装，推荐开启声音体验）**：👉 **[https://byronzen.github.io/paw-extract/](https://byronzen.github.io/paw-extract/)**

---

## 项目简介

《金港柴兵（PAW EXTRACT）》是一款跨桌面与移动端横屏的 **3D 卡通阳光海港「搜 · 打 · 撤 · 建」动作射击游戏**（视觉对标《Brawl Stars》×《Kingshot》明快高饱和卡通 PBR，玩法提炼轻量 3 分钟硬核搜打撤循环），基于 **Vite 6 + TypeScript 5.8 + Three.js r187（WebGL2 + MSAA HDR Selective Bloom）+ 9 骨实时双骨 IK 骨骼系统 + Web Audio API** 独立构思并与多模态 AI 管线协同打造。

玩家化身佩戴战术护目镜的柴犬特工 **阿柴**，空降阳光灿烂的 `68m × 68m` 金港集装箱码头，在 **2.5–3.5 分钟**单局节奏内深入三层风险区掠夺大金、迎战重装海盗猫小队与机械巨蟹 Boss，并在 8 秒撤离倒计时中带着满仓战利品杀出重围：

- **双 360° 无缝视角 × 赏柴情感黏连**：支持 **`V` 键** 或 HUD 按钮在 **俯瞰战术 360°** 与 **越右肩平视 TPS 360°** 之间平滑切换（含集装箱弹簧臂避墙与 144Hz/240Hz 零重影渲染插值）；平视非开火态下 360° 自由环视可直接绕到正前方欣赏阿柴微笑正脸与俏皮歪头互动，开火瞬间无缝回正准星。
- **9 骨真实骨骼 × 实时双骨 IK 单/双手持枪系统**：彻底告别“浮空架肩”假持枪——采用 Blender 5.3 绑定的 9 骨蒙皮骨骼与实时双骨 IK，按武器类型真实区分 **单手敏捷持枪（电弧冲锋枪右爪单持 + 左臂自由平衡摆动）** 与 **双手稳固持枪（海港突击枪 / 暴风霰弹炮 / 金港重狙炮，右爪紧握握把 + 左爪前托护木与 7.5 cm 真实泵动行程）**，战局、码头工坊与翻滚残影各拥独立骨骼。
- **四枪金箱爆装 × 专属切枪演出 × 长按 `W` 小步奔跑**：全图 4 座金色宝箱在爆出传奇大金的同时随机解锁本局未持有的专属枪械（暴风霰弹炮 / 电弧冲锋枪 / 金港重狙炮），支持 `1–4` / `F` / `Tab` / 滚轮 / 手机换枪键随时瞬切并触发独立切枪动作与专属拟音；连续长按 `W`（或摇杆前推）超过 2 秒平滑切换至轻快小步奔跑（`4.8 → 6.1 m/s` + 暖阳足尘）。
- **硬核攻防博弈 × 三档抗揍敌群 × 10% 残血保底防秒杀**：
  - 全图 21 名初始敌人编组为 7 支联动小队（上限 27），引入显式 **防御值 `defense`** 减伤公式与世界空间双层血甲条：**海盗猫杂兵**（`HP 165 / 防 45` 标准抗揍版）→ **6 只红皮精英怪**（`HP 360 / 盾 210 / 防 90` 特别加强版，正面扇形压制 + 杂兵包抄）→ **港湾机械巨蟹 Boss**（`HP 1800 / 甲 420 / 防 145` 终极加强版，破甲硬直 + 65° 巨钳横扫 + 三连迫击炮 + 半血二阶段增援）；
  - 主角防御盾大幅压低至 `12–32`（集中/连续火力迅速破防并触发破盾警示，严禁站桩硬扛），同时内置 **单发伤害上限 + 连续集火缓冲 + 10% 残血防秒杀保底（`1.35s` 险境脱战保护窗）**，让玩家在高压交火中感受极限翻滚反杀的爽感。
- **反挫败「钛金安全箱」× 7 轨 3D 阳光码头工坊**：6 格主背包 + 1 格自动锁定最高价值战利品的 **钛金安全箱（100% 保底）**，撤离成功享 **`×1.5`** 倍金雨结算，失利则展示精准 Near-Miss 距撤离秒数/米数复盘并支持 **`< 0.5s` 一键再战**；首页 3D 阳光码头工坊提供 **4 把枪械专属升级轨 + 3 条战术装备轨**（`localStorage` 持久化）与大金图鉴实景展柜，点选任意枪械阿柴实时换枪试持。

---

## 实机画面预览（RTX 4090 真机实拍）

| 3D 阳光码头首页 · 实时双手持枪待机 | 中央金库 TPS 360° · 暴风霰弹炮 × 精英小队 | 重装 Boss 警戒区 · 机械巨蟹双层血甲条 |
| :---: | :---: | :---: |
| ![3D阳光码头首页](docs/screenshots/01_title_dock.jpg) | ![中央金库激战](docs/screenshots/02_vault_squad.jpg) | ![港湾机械巨蟹Boss](docs/screenshots/03_boss_crab.jpg) |
| **8 秒撤离高潮 · 彩色信号烟柱与终极围剿** | **3D 码头工坊 · 7 轨双栏与 4 枪实时试持** | **移动端横屏 `844×390` · 虚拟摇杆与四键触控** |
| ![8秒撤离防守](docs/screenshots/04_extract_climax.jpg) | ![码头工坊升级](docs/screenshots/05_workshop_4guns.jpg) | ![移动端横屏实机](docs/screenshots/06_mobile_combat.jpg) |

### 金箱开箱爆枪 × 3 帧动态连拍条（`t` / `t+60ms` / `t+120ms`）

![金箱开箱爆枪三连拍](docs/screenshots/07_loot_strip.jpg)

---

## 操作键位（桌面键鼠 × 移动端触控双端原生支持）

| 操作方式 | 桌面端（键鼠） | 移动端（横屏 `844×390` 触控） | 核心机制说明 |
| :--- | :--- | :--- | :--- |
| **移动 & 小步奔跑** | `W A S D` 或 方向键（长按 `W` ≥ 2s 进入小步奔跑） | 左侧虚拟摇杆（持续前推 ≥ 2s 进入小步奔跑） | 随当前 360° 相机朝向自然推进，`4.8 → 6.1 m/s` 平滑提速 |
| **360° 双视角与环视** | `V` 键切换俯瞰/平视；右键拖拽 / `Q` & `R` / 平视左键锁鼠（`Esc` 解锁） | 右上视角按钮切换；右半屏滑动 360° 环视 | 平视静止态绕前必看阿柴笑脸与歪头互动，开火瞬时对齐准星 |
| **瞄准 & 射击** | 鼠标瞄准 + 左键点按/连射 | 右下金色「开火」大键（俯视自动辅助锁敌） | 单/双手真实 IK 持枪射击，枪口火光与弹道精准对齐真实枪管 |
| **无敌翻滚** | `Space` 空格键 | 右侧「翻滚」键 | `0.32s` 无敌帧 + 右肩战术侧滚与独立骨骼青蓝残影，躲避 Boss 拍地与破防集火 |
| **开箱 & 呼叫撤离** | 长按 `E` 开箱 / 点按 `E` 点燃 8 秒撤离信号塔 | 右上蓝色「开箱 / 撤离」键 | 开金箱必掉大金 + 随机解锁新枪；点燃信号塔坚守 8 秒享 `×1.5` 撤离加成 |
| **同局多枪切换** | `1–4` / `F` / `Tab` / 鼠标滚轮 / 点击底部枪栏 | 右侧「换枪」键 | 4 把武器各自触发专属切枪动作与拟音 |

---

## AI 游戏产品经理实战复盘（Case Study）

本项目是个人自研 **AI Game Factory V4.0（2 小时极简 3D 精品产线）** 的首款全链路实盘验真案例，并完整经历了 **V1 首版交付 → 3 轮真实人类试玩驱动精修（Phase-2 / Phase-3 / Phase-4）** 的闭环迭代。

### 1. 研发方法论：V4.0 极简主线 + 试玩驱动四期演进

1. **V1 首版 55 分 52 秒极速交付（硬红线 `≤ 120m`）**：先行冻结双契约（`docs/visual-contract.md` + `docs/experience-contract.md`）与最小生产资产（7 个 Tripo H3.5 GLB + 1 首 Lyria 3.5 AI 实听 BGM + 18 条 ElevenLabs v3 拟音），通过双模型协同单发完成引擎与 67 条玩法单测，全 5 项 RTX 4090 门禁与 12 图独立视觉盲审达 **`P0 = 0`** 后立刻出包试玩，彻底避免传统 3D 项目的“8 小时返工黑洞”。
2. **三轮独立人类试玩精修冲刺（每次聚焦 `≤ 3–4` 项痛点，严控单轮墙钟与成本）**：
   - **Phase-2（`34m 57s`）**：根治 144Hz 移动残影（`60Hz` 固定步长到高刷逐帧插值）、上线双 360° 视角（含弹簧臂避墙）、升级 4 视图 27k 面原生拓扑阿柴与港口龙门吊/拖船地标 + `PMREM` 阳光 IBL；
   - **Phase-3（`34m 26s`）**：平视 360° 解耦朝向实现“绕前赏柴正脸”、新增 `W` 长按 2 秒小步奔跑、扩产 3 把 Tripo H3.5 精雕武器与 4 条武器拟音（金箱随机爆枪 + 7 轨工坊试持）、扩军至 21 初始敌兵 / 6 红皮精英小队围攻；
   - **Phase-4（本正式发行版）**：通过 Blender 5.3 9 骨真实蒙皮骨骼 + Three.js 实时双骨 IK 彻底根治“肩部浮空架枪”，实装单手（冲锋枪）vs 双手（突击枪/霰弹炮/重狙炮）真实握持（实测掌心误差 `< 4mm`），并完成三档高防厚血敌群与主角快速破防 + 10% 残血防秒杀保底重平衡。

### 2. 多模态 AI 生产管线与真实成本账单（ROI）

| 资产 / 质控维度 | 工具 / 模型管线 | 核心工程化质控 | 累计真实外部成本 |
| :--- | :--- | :--- | :---: |
| **12 个 3D GLB 模型** | Nano Banana 3（含阿柴 4 视图）→ Tripo H3.5（`v3.5-20261108`, 2K WebP PBR）→ Blender 5.3 无损精修与 **9 骨绑定** | 全部剥离 `COLOR_0` 顶点色防发黑、贴地 `minY=0`、枪管 `< 0.3°` 水平校直、阿柴 9 骨零背包畸变蒙皮；单包全部 `< 2.1 MB`（最大 `2.01 MB`） | Tripo **`730 积分 = $7.30`** + NB3 约 **`$0.65`** |
| **阳光港湾 BGM（1 首）** | Google Lyria 3.5（`gemini-api music`）+ AI 实听淘汰 + `ffmpeg` | AI 实听质检裁去人声段，`-13.5 LUFS` 响度归一与 0ms 无缝循环母带 | 含于 Gemini 开发者配额 |
| **战术武器与交互拟音（22 条）** | ElevenLabs Sound Effects v3（`eleven_text_to_sound_v3`）+ `ffmpeg` | 覆盖 4 把武器独立枪声/切枪声、破甲/命中/击倒/翻滚/开箱/大金高潮/巨蟹拍地/直升机撤离；全量 `-42dB` 裁首实现 0ms 瞬态咬合，`-11 LUFS` 统一母带 | **`65.5 积分`（约 `$0.012`）** |
| **独立视觉盲审（4 期共 31 图次）** | `vision-qa` CLI（Claude Opus 5.5 `medium`, `≤ 4` 图分片并行） | 零主会话 PNG 污染；严格执行 `P0 = 0` 止损闸门，四期累计盲审全部 **`PASS (P0 = 0)`** | **`$2.70`**（首版仅 `$0.97`） |

### 3. 关键产品迭代与玩家反馈闭环

| 真实试玩痛点 | 产品决策与工程方案 | 量化验收结果 |
| :--- | :--- | :--- |
| 早期高刷显示器移动存在微残影、仅单俯视角缺乏临场感 | 实现 `60Hz → 144Hz/240Hz` 逐帧位置/角度插值，并引入 `V` 键双 360° 视角（平视非开火态解耦朝向必看阿柴正脸） | 144Hz 连续 6 帧位置严格单调递增；TPS 正脸余弦实测 `0.995–0.999`，弹簧臂避墙 `>= 0.38m` |
| 单一初始枪械易审美疲劳、敌兵偏少缺乏围攻紧迫感 | 金箱新增随机爆枪（4 枪差异化定位 + 专属切枪动作）与 7 轨工坊升级；扩至 21 初始敌兵 / 6 红皮精英小队联动包抄 | 4 枪全部实机可切可升；移动端 25 敌撤离激战绘制峰值仅 `71 <= 90` |
| **枪械浮空架在左肩显假、敌人易被秒杀、主角硬扛缺乏危机感** | Blender 5.3 为 `shiba_operator.glb` 绑定 9 骨骨骼 + Three.js 实时双骨 IK（电弧冲锋单手 / 其余三枪双手）；新增敌人防御值 `defense`（45 / 90 / 145）与巨蟹 420 重甲护盾；主角护盾压降至 12–32 并实装 10% 残血保底 | 实测四枪持握高度 `0.55–0.60m`、双爪误差 `< 4mm`；Lv0 全 4 枪均无法秒杀杂兵；114/114 单测全绿，6 图盲审 `P0 = 0` |

---

## 本地运行与自动化质量门禁

### 环境要求
- Node.js 20+（推荐 Node 22）

### 快速启动
```bash
npm install
npm run dev
```

Windows 用户也可直接双击根目录的 [启动金港柴兵.bat](./启动金港柴兵.bat)，自动拉起本地生产预览服务并打开 `http://127.0.0.1:4173/`。

### 5 项自动化验收门禁
```bash
npm run verify        # TypeScript 严格检查 + 114 项 60Hz 纯逻辑单测 + Vite 生产包构建
npm run guard         # AST 静态门禁（src/game 零 DOM/Three、GLSL NaN 防护、Bloom 阈值、12 GLB + 23 音频校验）
npm run release-gate  # 发行体检（< 5MB 单包、密钥/路径扫描、标题图标、.bat CRLF 合规）
npm run audio-gate    # 真 Chromium AudioContext.decodeAudioData() 23/23 全音轨解码验真（支持 --url <live-url>）
npm run capture       # Playwright WebGL2 12 图实拍 + 双端触控/键鼠/四枪 IK 间距 + 绘制预算门禁
```

---

## 技术栈与核心目录

- **引擎与渲染**：TypeScript 5.8 · Vite 6 · Three.js r187（WebGL2、`HalfFloatType` MSAA `EffectComposer`、选择性 `UnrealBloomPass`、`PMREM` IBL、9 骨 `SkinnedMesh` + 实时双骨 IK）
- **音频引擎**：Web Audio API（`BGM / SFX / Master` 三总线均衡与动态压缩、23 条真解码音轨、双变体防重复枪声池）
- **核心目录**：
  - `src/game/`：100% 纯逻辑 60Hz 确定性内核（`simulation.ts`、`combat.ts`、`weapons.ts`、`upgrades.ts`、`loot.ts`、`map.ts`、`cameraMath.ts`、`simulation.test.ts`）
  - `src/render/`：3D 海港场景、PBR 材质、9 骨双骨 IK（`ShibaRig.ts`）、`SkeletonUtils` 独立蒙皮（`ModelLibrary.ts`）、双 360° 弹簧臂相机（`RaidCamera.ts`）与 3D 码头工坊（`DockHideout.ts`）
  - `src/vfx/`：纯 WebGL2 程序化战斗特效套件（弹道光轨、枪口锥焰、冲击波后处理、撤离烟柱、金箱光柱与硬币雨）
  - `src/ui/`：桌面 & 移动端横屏响应式中文 HUD、实时战术雷达与虚拟摇杆/四键触控层
  - `scripts/` & `tests/`：4 项自动化门禁脚本、12 场景 Playwright 采集验真与资产许可台账（`asset-license-manifest.json`）

---

## 开源协议与 AI 资产说明

- **源代码**：采用 [MIT License](./LICENSE) 开源，欢迎学习、交流与二次开发。
- **3D 模型与音频资产（`public/assets/`）**：由本项目作者 `byronzen` 借助多模态 AI 工具（Nano Banana 3、Tripo H3.5、Google Lyria 3.5、ElevenLabs v3）结合 Blender 5.3 骨骼绑定与 `ffmpeg` 音频母带工程化整合，全量 35 项资产清单登记于 [asset-license-manifest.json](./asset-license-manifest.json)，**仅供个人作品集展示、在线试玩体验与非商业学习交流**，未经许可请勿用于商业分发。
