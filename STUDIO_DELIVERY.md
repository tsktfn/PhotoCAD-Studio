# PhotoCAD Studio · 交付说明

> 工业照片 / 示意图 / 工程图 → 参数化 3D CAD 智能建模 Web 工作台（产品级可交互演示原型）
> 版本 **0.5.1 · 今日实测结果接入（AOI v1.1 / Creo 12.4 实机 PDF / 三层交付验包 / T1 冷启动 E2E）** · 2026-12-12 · 目录 `E:\PhotoCAD-Studio\`
> 演示数据：YKK U50 拉片 v0.3 客户签收版（`RELEASE_v0.3_u50_client_ready`，`DELIVERED_VERIFIED`）+ V24 直条圆头族 + Phase 2 纹理 / 出图 / 2D 求解 / 三标准出图归档 + SynthLab Gate 2/3 与 v2-vs-SAM3 实拍 A/B + SynthLab `metal_aoi_defect` 模型注册表（v1.0 / v1.1）+ Creo 12.4 实机 GB/T · JIS 出图 + YKK 三层交付包验包报告 + T1 冷启动端到端验收

---

## 0. v0.5.1 新增一览（今日实测结果接入客户演示）

| # | 能力 | 位置 | 数据来源（只读） |
|---|---|---|---|
| 1 | **AOI 模型升级到 `metal_aoi_defect v1.1`**：注册表自动识别 v1.1（无 accepted 版本时取“最新且 ONNX SHA-256 校验通过”的版本，状态 candidate，SHA `201acb0e…7d2735`），v1.0 保留注册、标“已由 v1.1 取代 · 可回滚”。模型卡读 v1.1 新版式（`gate2_v11` / `gate2_v10_same_sets` / `gate3_real_compare`），头条数值仍在 v1 验证集上取，与 v1.0 可直接比：mIoU(4 类) **0.8147**（v1.0 0.8161）、原良品误报 @25 px **4 %**（v1.0 6 %）、实拍误报连通域 **64 → 17（−73 %）**、新难负样本良品误报 @25 px 49 % → 13 %。`tools/precompute_aoi.py` 用 v1.1 在本机 CPU 重跑 10 个预设（49.4 s），旧 v1.0 批次保留在 `precomputed_v1.0/` 做逐样本对照；灯箱新增 v1.0→v1.1 真实照去误报对比图、难负样本对比、v1.1 训练曲线 | 工作流 04 | SynthLab `model_registry/metal_aoi_defect/v1.1`、`outputs/aoi_v1_1/` |
| 2 | **Creo 12.4 实机原生 PDF 对照**：Step 5「GB / JIS / ASME」新增出图来源切换「Python 矢量预览 ↔ Creo 12.4 实机原生 PDF」（U50 的 GB/T 与 JIS；ASME / 机加件无 Creo 实机图时该项置灰）。pdf.js 渲染原生 PDF，右栏为 Creo 会话回执：**11/11 必显尺寸**（含 **4.03 / 5.03**，图面放置 + PDF 文字双命中）、**STEP 复核最大误差 0.34 nm**、PDF 文字重叠 0、比例写入→回读、`.dtl` 17 项、JIS 字形替换 1 处如实披露；PDF / 300 DPI PNG 副本 SHA-256 = 回执 | 照片线 Step 5 | `photocad_phase2_creo_handoff` |
| 3 | **商业三层交付验包卡**：01 闭源底座 228 文件（**179 个无源 .pyc**，明文源码 0，客户词命中 0）/ 02 客户开源层 **27 文件**（底座代码泄漏 0，私有底座导入 0）/ 03 第三方声明（24 包，**GPL/AGPL 0**）；**10/10 验包通过**；**无源隔离实跑 43 op 逐字节一致**（输出 SHA-256 与源码运行相同），10 项检查可展开 | 照片线 Step 5 交付区 | `photocad_v12_ykk_release_bundle`（verify_report / comparison） |
| 4 | **T1 冷启动端到端**：Step 3 V24 视图新增「遮挡确认 · E2E」页签（外形族卡上也有入口），两段闭环——**真实挂衣照头端被遮挡 → 拒绝猜总长（`pending_user`，length_mm = null）→ 人工输入总长后同一回执变为已决 → 水密建模**（122 面 / 0 自由边 / STEP 体积相对差 2.6e-10 / 质量门 9/9）；3 款未见过的新拉片盲测卡（圆角矩形 RMS 4.3 µm、锥形 7.3 µm 通过；六瓣星形负对照 `OUTLINE_FAMILY_MISMATCH` 拒绝建模）。Step 4 新增子页「T1 冷启动跨件 E2E」：3 张验收大图（可缩放）+ 两段闭环 / 盲测卡 / U50 SAM3 vs SynthLab v2 两路分割对照表 | 照片线 Step 3 / Step 4 | `photocad_phase1_coldstart_e2e`（acceptance.json + 3 张图） |
| 5 | 版本 0.5.1；`tools/prepare_v051_assets.py`（15 份只读复制 + 10 份派生，SHA-256 15/15）；新测试 `backend/test_v051.py` 24 项；截图脚本 `--suite=v051`（21 张） | — | — |

---

### v0.5.0 新增（沿用）

| # | 能力 | 位置 | 数据来源（只读） |
|---|---|---|---|
| 1 | **多外形族**：U50 收腰带耳族 ↔ **V24 直条圆头族** 一键切换（Three.js 载入 V24 GLB）；BIC 外形族选型卡（错误族 RMS **0.975 → 0.038 mm**，BIC −166.3）、质量门（**122 面 / 270 边 · 0 自由边 · 水密 · 62.569 mm³**）、头端遮挡盲区卡（可见 14.954 → 补全 17.097 mm）；**SynthLab v2 vs SAM3** 实拍对比子页（覆盖 100 vs 63.57 %、背景误检 0、ONNX CPU = GPU 99.9888 %），缺数据时优雅降级 + 一键从只读源刷新 | 照片线 Step 3 / Step 4 | `DWG-2D-3D-cache` V24 交付件、`photocad_phase1_synth_bridge` |
| 2 | **新工作流 04 · 金属表面 AOI 缺陷质检**：读取 SynthLab `model_registry/metal_aoi_defect`（自动选 latest_accepted / 最新且 SHA-256 校验通过的版本，兼容 v1.0 / v1.1）；模型卡（版本 / mIoU / 良品误报 / SHA-256 状态）；10 个预设样本 + 上传；**本机 CPU ONNXRuntime 实时推理**（API 离线时显示明确标注的预计算结果，上传则拒绝，绝不伪造）；4 类缺陷掩膜 / 概率热力、类别图层开关、左右拖动对比、缺陷面积 %、放行 / 复检判定、耗时拆分、产线判定汇总 | 顶栏 04 | `PhotoCAD-SynthLab` 模型注册表（只读）、合成样本与对比图（复制） |
| 3 | **三标准一键切换**：GB/T 4458 × JIS B 0001 × ASME Y14.5，保留矢量 A4 交互；投影法符号（按图纸数据绘制）、图框边距 / 装订边（GB 左 25 mm）、标题栏语言、一般公差（GB/T 1804-m / JIS B 0405-m / ASME Y14.5-2018）、零碰撞与 16 项合规检查；U50 与机加件两套 | 照片线 Step 5「GB / JIS / ASME」 | `photocad_phase2_drawing_std` |
| 4 | **2D 在线参数重解**：改总长 / 总宽 / 孔径 / 孔距 / 圆角 → 生成失真示意图 DXF → **实时调用 PhotoCAD-Core `bricks.input_sketch_2d`**（Core 不可导入时用本地确定性求解器，API 离线时浏览器内同规则求解，均标注）；SVG 轮廓、残差、参数表实时刷新，矛盾标注注入与候选排序，**一键下载 1:1 毫米 SVG** | 工作流 02「在线参数重解」 | 只读导入 `E:\PhotoCAD-Core` |
| 5 | 后端 v0.5 接口（`/api/aoi/*`、`/api/drawing-std/standards`、`/api/sketch2d/solve`、`/api/assets/v05/*`）+ 21 项新测试；截图脚本 v0.5 套件（26 张，记录控制台与网络 ≥ 400） | `backend/v05.py` 等 | — |

工作流 03（工程图 DWG/PDF → SolidWorks）已由并行会话从“预留预览”升级为可用模式，详见 **[DWG_MODE_DELIVERY.md](DWG_MODE_DELIVERY.md)**。

---

### v0.4.0 新增（沿用）

---

| # | 能力 | 位置 | 数据来源（只读复制） |
|---|---|---|---|
| 1 | **防滑微纹理特征库**：U50 实体（EDM 光面）默认 + 60° 菱形滚花 / 六方球冠点阵 + Logo 避让岛 / 弧形防滑条纹 + Logo 避让岛，一键切换 3D 模型与工艺参数卡 | 照片线 Step 3「3D 数模审阅」 | `DWG-2D-3D-cache\photocad_phase2_patterns`（3 个 STEP → CPU OCP 轻量 GLB） |
| 2 | **AI 视觉分割引擎（零标注合成数据）**子页：KPI、U50 / V24 零样本盲测、逐字放大检视、如实披露 | 照片线 Step 4「叠图与质检」 | `PhotoCAD-SynthLab` Gate 2 指标 / Gate 3 盲测图 |
| 3 | **出图三联切换**：Creo 12.4 实机承认图 PDF ↔ Phase 2 自研 MILP 4-CBL 零碰撞矢量 A4 ↔ 11 款复杂零件压测总览 | 照片线 Step 5「工程图与交付」 | `DWG-2D-3D-cache` drawing_v2 归档 |
| 4 | **顶部多工作流切换器**：① 多视角照片 → 3D 参数化 ② 2D 非 1:1 示意图 → 1:1 约束求解 ③ 工程图 DWG/PDF → 3D 零件与总装（预留·插件槽） | 顶栏 | sketch2d 归档；机械线为接口样例 |
| 5 | **统一确认契约** `photocad_studio.confirmation/1`：`ConfirmationStatus = pending_user / confirmed / overridden / rejected`，触觉卡 / 2D 冲突卡 / 机械 AssumptionLedger 卡共用同一 `ConfirmationCard` 组件 | 前后端 | Core 契约镜像 |

---

## 1. 一键启动

```powershell
E:\PhotoCAD-Studio\start_studio.bat
```

双击即可。脚本检查 Python / Node，首次自动 `npm install` + `npm run build`，然后在 **127.0.0.1:8787** 启动前端 + API（同一端口），
健康检查通过后自动打开浏览器。关闭窗口或 Ctrl+C 即停止。

| 命令 | 用途 |
|---|---|
| `start_studio.bat` | 标准演示（单端口 :8787） |
| `start_studio.bat rebuild` | 强制重新构建后启动（**从 v0.4 升级到 v0.5 后请先跑一次**：先关掉旧的 :8787 窗口，再运行它，让 :8787 托管新的 `dist/` 与 v0.5 后端） |
| `start_studio.bat dev` | 开发模式：API :8787 + Vite :5173（`/api` 代理） |
| `start_studio.bat test` | 后端单元测试 + 契约自检 |

- 工作流可直接用地址定位：`http://127.0.0.1:8787/#wf=photo` / `#wf=sketch2d` / `#wf=dwg` / `#wf=aoi`；上次所选工作流记在浏览器本地。
- AOI 实时推理用启动脚本找到的 Python（`py -3`）里的 **onnxruntime（CPU 版）+ numpy + Pillow + scipy**；本机已具备（onnxruntime 1.24.1）。缺任一项时后端照常启动，AOI 页自动改为“预计算结果”模式并明确标注，上传检测返回 503 而不是假结果。
- 2D 在线重解优先只读导入 `E:\PhotoCAD-Core`；不可导入时自动改用本地确定性求解器，引擎卡写明原因。
- API 没启动时页面仍能打开：顶栏显示“API 离线 · 本地回放”，流水线与触觉确认在浏览器内按同一调度表回放；2D 冲突卡改为本地裁决（同一状态机），下载改走静态副本。
- 顶栏 API 端口标签取当前页面端口（生产）或 8787（开发代理），不再写死。

---

## 2. 截图（1920 × 1080）

`node tools/capture_screenshots.mjs <url> --suite=v05` 驱动无头 Edge（`--disable-gpu --use-angle=swiftshader`，纯 CPU 渲染）走完 v0.5 新页面，
输出到 **`docs/screenshots/v0.5/`**（浅色 22 张 + 深色 4 张）；同时记录页面异常、控制台日志、**每个 HTTP ≥ 400 响应与加载失败**，并实际点一次“下载求解 SVG”检查落盘文件，
全部写入 `docs/screenshots/v0.5/capture_report.json`。不带 `--suite` 时仍是 v0.4 套件（`docs/screenshots/`，32 张，本次未重截）。

**v0.5.1**：`--suite=v051` 走 AOI v1.1、Step 3 / 4 冷启动、Step 5 Creo 实机 PDF 切换与三层验包卡，输出到 **`docs/screenshots/v0.5.1/`**（浅色 18 张 + 深色 3 张），索引见第 7 节。v0.5 / v0.4 套件本次未重截。

### v0.5 截图索引（`docs/screenshots/v0.5/`，26 张）

| | |
|---|---|
| ![](docs/screenshots/v0.5/01-home-four-workflows.png) **01 顶栏四条工作流**，API 0.5.0 在线 | ![](docs/screenshots/v0.5/02-v24-3d-family-card.png) **02 V24 直条圆头族 3D** + BIC 选型 / 质量门 / 头端盲区浮卡 |
| ![](docs/screenshots/v0.5/03-v24-bic-selection.png) **03 外形族选型 · BIC**：19 候选 / 6 可接受，U50 回归 43 ops 0 差异 | ![](docs/screenshots/v0.5/04-v24-quality-gate.png) **04 质量门 · 盲区**：水密 · 0 自由边 · +2.143 mm 补全 · 假设入账 · STEP/GLB/JSON |
| ![](docs/screenshots/v0.5/06-synthlab-v2-vs-sam3.png) **06 SynthLab v2 vs SAM3 实拍 A/B** | ![](docs/screenshots/v0.5/08-synthlab-ab-known-failure.png) **08 已知失败照常展示**：V24 侧视被守门拒收 |
| ![](docs/screenshots/v0.5/09-std-gb.png) **09 GB/T 4458**：第一角法 · 装订边 25 mm · 中文标题栏 · GB/T 1804-m | ![](docs/screenshots/v0.5/10-std-jis.png) **10 JIS B 0001**：第三角法 · 日文标题栏 · JIS B 0405-m · φ |
| ![](docs/screenshots/v0.5/11-std-asme.png) **11 ASME Y14.5**：英文标题栏 · 2X 数量写法 | ![](docs/screenshots/v0.5/13-std-mech-gb-checks.png) **13 机加件 GB/T** + 16 项合规检查展开 |
| ![](docs/screenshots/v0.5/14-sketch2d-live.png) **14 2D 在线重解**：Core 求解残差 4.3e-14 mm | ![](docs/screenshots/v0.5/16-sketch2d-live-conflict.png) **16 注入矛盾标注** → Core 冲突报告与候选 |
| ![](docs/screenshots/v0.5/18-aoi-live-multi.png) **18 AOI 实时 CPU 推理**（4 类同框，与真值判定一致） | ![](docs/screenshots/v0.5/20-aoi-real-v24.png) **20 实拍 V24**（无真值，复检） |

其余：`05` V24 拔模热力图 · `07` U50 斜拍 A/B 放大 · `12` 机加件 ASME · `15` 改参后重解（90 × 40 · Ø10 · P56 · R8）· `17` 不可行参数就地提示 ·
`19` AOI 概率热力 + 关闭污渍层 · `21` 良品放行 · `22` 工作流 03 DWG 模式入口 · `23`–`26` 深色主题（AOI / 2D 冲突 / JIS / V24）。

### v0.4 页面（`docs/screenshots/`，沿用）

| | |
|---|---|
| ![](docs/screenshots/12-pattern-diamond-knurl.png) **12 纹理库 · 60° 菱形滚花**（178 格 · 51.3° · 5 特征）+ 工艺参数卡 | ![](docs/screenshots/13-pattern-hex-dots-draft.png) **13 六方球冠点阵 + Logo 避让岛**（242 点 · 35.3°），拔模热力图 |
| ![](docs/screenshots/14-pattern-arc-ribs-ops.png) **14 弧形防滑条纹 + 避让岛**（13 条 · 10.0°），CAD 特征序列 + Creo / SolidWorks 映射 | ![](docs/screenshots/15-synthlab-u50.png) **15 AI 视觉分割引擎**：0 真图 / 2,000 合成 / DINOv2-ViT-B/14 / 22.7 ms / mIoU 0.9792 |
| ![](docs/screenshots/16-synthlab-u50-logo-zoom.png) **16 U50 正拍 · 逐字抠出 U50**（493% 检视） | ![](docs/screenshots/17-synthlab-v24-ykk-zoom.png) **17 V24 跨零件零样本 · 逐字抠出 YKK** |
| ![](docs/screenshots/18-milp-vector-a4.png) **18 MILP 4-CBL 矢量 A4**：0 文字碰撞 / 0 视图压盖 / 0 线压线，4.03 / 5.03 高亮 | ![](docs/screenshots/19-milp-locate-4.03.png) **19 一键定位 4.03 弧边孔宽**（矢量无损 438%） |
| ![](docs/screenshots/20-stress-grid-11.png) **20 11 款复杂零件压测总览** | ![](docs/screenshots/21-sketch2d-solve.png) **21 2D 示意图 → 1:1 约束求解**（失真 30%，误差 ≤ 4.65e-13 mm） |
| ![](docs/screenshots/22-sketch2d-conflict-pending.png) **22 冲突 60 ≠ 30 + 20 + 15 → 复核卡，导出阻断** | ![](docs/screenshots/23-sketch2d-conflict-confirmed.png) **23 经 API 确认 X01.1 → 归档重解，暂定可导出** |
| ![](docs/screenshots/24-mechanical-preview.png) **24 工程图线预留**：AssumptionLedger 审核卡 / HLR 三色叠图滑块 / SolidWorks 交付槽 | ![](docs/screenshots/31-light-stress-zoom.png) **31 浅色 · 压测放大到 irregular_plate** |

浅色主题另有：`25` 机械预留页、`26`/`27` 2D 求解与冲突卡、`11` U50、`28` 菱形滚花、`29` AI 分割、`30` MILP 矢量 A4。

### 沿用 v0.3 页面（已重截）

`00` 空工作区 + 工作流切换器 · `01` 照片预检 · `02` 流水线运行中 · `03` 触觉卡（状态 `pending_user`）· `04` 锁定（`confirmed`）· `05` 五阶段完成 ·
`06` 电镀 PBR + 纹理库面板 · `07` 拔模热力图 + 孔 2 剖切 · `08` 审计账本 · `09` 实拍 ↔ CAD 滑块 · `10` Creo PDF + SHA-256 8/8 + API 契约 15 × 200。

---

## 3. 功能清单

### 顶栏 · 多工作流切换器（v0.4）
- [x] 三个入口：**01 多视角照片 → 3D 参数化**（原五步）· **02 2D 非 1:1 示意图 → 1:1 约束求解** · **03 工程图 DWG/PDF → 3D 零件与总装**（置灰“预留”标签，可进入预览页）
- [x] 左栏随工作流切换：照片线显示项目面包屑 + 五步；其他线显示工作流卡（输入 / 输出 / 状态）、所用契约与**统一确认状态图例**
- [x] 工作流注册表 `src/lib/workflows.ts`：机械线插件槽 `assumption_ledger_card`（ready）、`hlr_overlay` / `solidworks_delivery` / `drawing_intake`（reserved）

### 照片线 Step 1 · 多视角照片导入与拍摄预检（沿用 v0.3）
- [x] 拖拽 / 选择上传，浏览器端读取 EXIF 并按朝向纠偏；一键载入 U50 演示包（4 张原图 + Core 进图门控报告）
- [x] 预检卡片：清晰度、过曝 / 欠曝、焦距、ChArUco 码数与板倾角、px/mm；失焦伪斜视照自动拦截，下游 0 泄漏
- [x] 工程配置：对称开关、防滑工艺、目标 CAD（Creo 12.4 / SolidWorks）

### 照片线 Step 2 · 透明流水线（零中断）
- [x] 5 阶段实时日志与关键读数；60% 处 M2 三门控黄灯 → 3 秒触觉确认卡；选择后锁定变绿、自动收起、无缝续跑
- [x] **v0.4**：门控框与触觉卡顶部显示统一 `ConfirmationStatusPill`（`pending_user` → `confirmed` / `overridden`）；卡片线格式保持 `photocad.tactile_confirmation_card/1` 不变

### 照片线 Step 3 · 3D 数模审阅（Three.js）
- [x] U50 交付数模：101,184 三角面 / 570 B-rep 面，电镀锌合金 PBR / 线框 / 拔模热力图，五视图、全屏、剖切（孔 1 / 孔 2 中心预设），测量台账 / 审计账本 / 特征树
- [x] **v0.4 防滑微纹理特征库**（视口右上浮层，带缩略图，可折叠）：

| 样件 | 实例 | 最小纹理拔模 | CAD 特征 | B-rep 面 | 三角面 | GLB | 体积 mm³ |
|---|---|---|---|---|---|---|---|
| U50 实体 · EDM 光面（默认交付件） | — | 3°（尾墙） | 43 项特征树 | 570 | 101,184 | u50_v03.glb | 142.452 |
| 60° 菱形滚花 | 178 格 | **51.3°** | 5（seed_pattern） | 907 | 2,816 | 0.19 MB | 1671.358 |
| 六方球冠点阵 + Logo 避让岛 | 242 点 | **35.3°** | 5（seed_pattern） | 263 | 81,978 | 2.56 MB | 1546.636 |
| 弧形防滑条纹 + Logo 避让岛 | 13 条 | **10.0°** | 4（multi_contour） | 141 | 47,020 | 1.39 MB | 2000.999 |

- [x] 切换后 3D 视口、剖切量程、截面预设（纹理根部）、信息条同步更新；右栏切为 **工艺参数卡**（图纸注释、驱动参数表：可编辑 / 派生公式、避让与留边布尔后实测、排布证书、耗时条、展示图灯箱、STEP / GLB 文件）与 **CAD 特征 N**（特征序列 + Creo / SolidWorks 操作映射 + 特征级自检）
- [x] GLB 由 `tools/convert_patterns_to_glb.py` 用 **CPU OCP** 细分（弦差 0.006 / 0.012 / 0.006 mm），体积与报告一致

### 照片线 Step 4 · 叠图与质检
- [x] 子页 1「叠图对比与四轨盲审」：Before / After 滑块、轮廓偏差 1.35 px、四轨总览、缺陷台账（沿用 v0.3）
- [x] **v0.4 子页 2「AI 视觉分割引擎（零标注合成数据）」**：
  - KPI：**0** 张真图训练 · **2,000** 张物理光追合成图（训练 1800 / 验证 200）· **DINOv2-ViT-B/14** + 高分辨率细节 FPN（90.54 M 参数，Apache-2.0）· **22.7 ms** 单帧推理（1024²，bf16）· **mIoU 0.9792**（5 类，合成验证集；困难子集 0.978）
  - U50 盲测（正拍 2336×3504 / 斜拍 4096×3072）：一键聚焦「剥离孔壁暗影」「逐字抠出 U50」，已知误判「透明胶带边」
  - V24 跨零件零样本：「#1 / #2 逐字抠出 YKK」，已知误判「布料背景泄漏」、已知漏检「#3 尾端小孔」
  - 检视器：滚轮 / 按钮缩放、拖拽平移、全屏；类别图例；右栏全部 200 / 困难 121 切换、逐类 IoU / 边界 F1、训练与推理 KV、训练曲线灯箱、如实披露

### 照片线 Step 5 · 工程图与交付
- [x] **v0.4 三联切换**：
  - **Creo 12.4 承认图 PDF**：pdf.js 页内渲染（沿用）
  - **MILP 4-CBL 零碰撞矢量 A4**：页面内联 SVG，缩放时重写 viewBox → 任意倍率无损；顶部徽章 **0 文字碰撞 / 0 视图压盖 / 0 线压线**；**4.03 / 5.03 弧边孔宽**橙色光晕完整标出，右栏“定位”一键放大（与 STEP 实测 W 4.0289 / 5.0306 一致）；排版质检（线穿文字 0、出框 0、必显 11/11）、软目标（线交叉 2、尺寸界线交叉 9 如实列出）、全部 17 个尺寸、MILP 求解 optimal 0.789 s / 294 候选 / 1585 约束行
  - **11 款压测**：3×4 总览图，点行即放大到对应图纸；11 款全部硬约束为 0，评分 76–97（均值 90.3）
- [x] 交付文件 SHA-256 逐一校验（8/8）、一键 `.zip`（新增 `studio/confirmation.json`）、后端 API 契约面板 **15/15 → 200**

### 工作流 02 · 2D 非 1:1 示意图 → 1:1 约束求解（v0.4）
- [x] 输入失真条：横向 ×1.30（+30%）、剪切 0.05、旋转 3°、抖动 0.006、seed 7
- [x] 4 例切换（Before 按图绘制 / After 1:1 求解）：圆角孔板 DXF **1.43e-13** · L 形支架 PDF **1.17e-13** · 长圆孔连杆 DXF **4.65e-13** · 60° 梯形块 PDF **8.99e-14** mm，DOF 0
- [x] 求解器说明：H1 结构同伦 → H2 尺寸同伦（LM）→ Polish → 拓扑守卫
- [x] **冲突样例 `60 ≠ 30 + 20 + 15 = 65`**（标题由数据计算）：弹出 `ConfirmationCard`，列出 X01.1–X01.4 四个候选（相对改动、草图偏离），**导出阻断**；未裁决前 After 图位显示“等待人工裁决”，**系统绝不静默改值**
- [x] 确认推荐 X01.1 → `confirmed`，归档重解（残差 8.88e-15）显示，导出状态 `provisional`；改选其他 → `overridden`（`resolve_pending`，需在 Core 重解）；全部驳回 → `rejected`（`blocked`）。在线时经 `POST /api/sketch2d/conflicts/X01/resolve`，离线本地裁决

### 工作流 03 · 工程图 DWG/PDF → SolidWorks
> v0.5 起已是可用模式（并行会话交付），功能、接口与验收见 **[DWG_MODE_DELIVERY.md](DWG_MODE_DELIVERY.md)**；下面是 v0.4 预留预览时的记录。

#### v0.4 预留预览（历史）
- [x] 预览横幅：插件槽已预留，示例数据均为接口样例，**不对应任何真实图纸或客户**；前端不内置任何客户名称（客户、图号、零件名由读图入口在运行时填入）
- [x] A · **AssumptionLedger 审核卡**（ready）：通用样例 `DWG-SAMPLE-001` · 未注倒角 C0.5 / C0.3 / C1.0，与照片线同一 `ConfirmationCard`；Core `SIGNOFF_STATUSES` ↔ `ConfirmationStatus` 映射表
- [x] B · **HLR 三色叠图滑块**（reserved）：蓝 = 图纸线、红 = 模型 HLR 投影、橙 = 偏差，滑块擦除对比，图层开关
- [x] C · **SolidWorks 交付槽**（reserved）：`.SLDPRT` 零件 · `.SLDASM` 总装 · AssumptionLedger JSON · STEP AP242
- [x] 右栏：插件槽位注册表与“与照片线共用”组件清单

### v0.5 · 照片线 Step 3 多外形族
- [x] 纹理库面板分组为“真实样例 · 多外形族”（U50 收腰带耳族 / **V24 直条圆头族**）与“防滑微纹理”；切换即换 GLB（V24：26,548 三角面，弦差 0.004 mm，CPU OCP 细分）
- [x] 视口左上 **BIC 外形族选型卡**：收腰带耳族（U50 型）RMS 0.975 mm，轮廓被拆成 4 段遮挡（> 2）判为不可接受 → 直条圆头族 `convex_knee:flat+flat` RMS 0.038 mm，BIC −166.3；质量门一行；头端遮挡盲区条（可见 14.954 / 补全 +2.143 mm，依据入账）
- [x] 右栏「外形族选型 · BIC」：判据、阈值、19 个候选按 BIC 升序（选中 / 可接受 / 不可接受 / 边界钉死），U50 回归 43 ops 与 v0.3 差异 0；「质量门 · 盲区」：外形 17.10 × 6.93 × 0.90 mm、B-rep 122 / 270、自由边 0、水密实体、体积 62.569 mm³（重放一致）、6 组棱边倒圆、假设清单、STEP / GLB / JSON 下载

### v0.5 · 照片线 Step 4 SynthLab v2 vs SAM3
- [x] 盲测零件切换加第三项「v2 vs SAM3 实测」：KPI（U50 正 / 斜拍覆盖 100 / 100 vs SAM3 63.57 / 56.02 %，背景误检 0.00 %，ONNX CPU vs Torch GPU 像素一致 99.9888 %，7 个视角中 1 个被守门拒收）、对比大图 7 个聚焦预设、覆盖率条形表、腿端 R 与凹区尺寸对 v0.3 参考值、来源与如实披露
- [x] 数据缺失时降级为说明 + 返回 Gate 3 盲测的按钮，并每 30 s 自动复查；右栏「数据刷新入口」比对只读源与副本（`GET /api/assets/v05/status`），一键 `POST /api/assets/v05/refresh` 重新复制并校验

### v0.5 · 工作流 04 金属表面 AOI 缺陷质检
- [x] 模型卡：从注册表扫描 `v*` 目录，逐版判定 ready / incomplete / invalid_card / pending / sha256_mismatch / missing / size_mismatch / no_onnx；**活动版本 = latest_accepted（若校验通过）否则最新的校验通过版本**；SHA-256 在后台线程计算并按 路径+大小+mtime 缓存到 `.cache/aoi_sha256.json`。v1.1 尚未注册时显示占位卡，注册后自动纳入
- [x] 当前 v1.0：mIoU（4 类缺陷）**0.8161** · 良品误报 @25 px **6.0 %** · 缺陷图召回 **93.9 %** · SHA-256 `2b085738…8cd4fb` 已校验
- [x] 推理：`CUDA_VISIBLE_DEVICES=""` 后导入 onnxruntime，`providers=["CPUExecutionProvider"]` 并断言；1024 输入、ImageNet 归一化、反射填充；输出 4 类热力 PNG + 标签图、各类像素与占零件面积 %、连通域（≥ 25 px，前 60）、判定（任一缺陷连通域 ≥ 25 px → 复检，口径与模型卡良品误报一致）、耗时拆分；合成样本附与真值的逐类 IoU / 判定对比
- [x] 实测（截图这次）：每帧 ONNX 前向约 **5.9–6.1 s**（CPU 8 线程），总耗时 6.1–7.2 s；`syn_multi_10` 复检（与真值一致）、`real_v24_p10` 复检（33.5 %，手指 / 布带被判为污渍，见诚实说明）、`syn_good_07` 放行
- [x] 产线判定汇总：`tools/precompute_aoi.py` 用同一模型在本机 CPU 跑完 10 个样本（75.7 s）：放行 1 · 复检 9 · 合成件与真值判定一致 **7/7**；点行即切样本
- [x] 界面：左右拖动对比 + 悬停放大、掩膜 / 概率热力、4 类图层开关（含各类处数与面积 %）、连通域表、耗时条、真值对比表、模型卡逐类 IoU、归档展示图灯箱

### v0.5 · 照片线 Step 5 三标准切换
- [x] 出图切换加第四项「GB / JIS / ASME」：标准切换 + 零件切换（U50 拉片 4:1 / 5:1、机加件 1:1）；顶部状态条：硬碰撞 0、合规项（U50 15/15，另 1 项孔标注不适用；机加件 16/16）、必显尺寸（11/11、6/6）
- [x] 图纸角标：按 `projection_symbol` 数据绘制的投影法符号 + 标准名 + 公差 + 比例 + 语言；矢量 A4 缩放 / 平移照旧
- [x] 右栏三标准对照表（投影法、图框边距、装订边、标题栏布局与语言、一般公差、Ø / 数量写法、比例、线宽、字高、硬碰撞、合规、排版评分），点列头切换；当前标准的硬碰撞分项、软交叉、求解器、16 项合规检查（可展开）、技术要求原文；三图对照 PNG 灯箱

### v0.5 · 工作流 02 在线参数重解
- [x] 子页「在线参数重解」（默认）与「归档样例 · 冲突复核卡」（v0.4 原页面）
- [x] 6 个名义尺寸（数字框 + 滑块）、手绘失真（横向拉伸 / 旋转）、3 个预设、注入矛盾标注开关；改动 220 ms 防抖后重解
- [x] 可行性规则前后端一致（圆角上限、孔距 ≥ 孔径 + 1、孔边壁厚 ≥ 1 mm、圆角不侵入孔周）：浏览器先校验，不可行就地提示并保留上次有效结果，不发请求；后端同规则返回 422 `infeasible_parameters`
- [x] 结果：失真示意图（实际交给求解器的 DXF 几何）与 1:1 求解轮廓（尺寸数值取自求解后的几何）；残差、剩余自由度、对真值最大误差、求解耗时与往返；参数表 标注 / 求解 / Δ；冲突卡（Core 原始说明可展开）；重解记录；**下载 1:1 毫米 SVG**（截图脚本实测落盘并校验）

### 通用
- [x] 深色 / 浅色主题，演示缩放（100% / 110% / 125%），1920 × 1080 布局，中文界面，IBM Plex 字体（本地打包，无外链）
- [x] 尊重 `prefers-reduced-motion`；键盘可操作（触觉卡 1/2/3、Esc）

---

## 4. 统一确认契约 `photocad_studio.confirmation/1`（v0.4）

信封只**读取**源文档，不改源文档：触觉卡仍逐字节是 `photocad.tactile_confirmation_card/1`。

| 状态 `ConfirmationStatus` | 照片线 触觉卡 | 2D 线 `input_sketch_2d.conflict_report/1` | 机械线 Core `SIGNOFF_STATUSES` | 审计动作 |
|---|---|---|---|---|
| `pending_user` 待人工确认 | `receipt is None`（`uncertain`） | `requires_confirmation` | `pending_customer` | — |
| `confirmed` 已确认 | 回执 = 安全默认 | 确认推荐项 | `confirmed_default` | `preserve` |
| `overridden` 已改选 | 回执 ≠ 安全默认 | 改选其他候选 | `confirmed_alternative` | `override` |
| `rejected` 已驳回 | —（触觉卡无驳回） | 全部驳回 | `rejected_rework` | `veto_blocked` |

- 信封字段：`schema / confirmation_id / line / source_contract / source_ref / subject / question_zh / options / default_option / chosen_option / status / source_status / receipt_ref / blocking`
- 三条线共用一个判定函数 `status_from_choice`；前端 `ConfirmationCard` / `ConfirmationStatusPill` 是同一组件，机械线 AssumptionLedger 卡直接复用
- `backend/test_contracts_mirror.py` 验证：触觉卡线格式与 v0.3 字节一致、机械线四态与 Core `SIGNOFF_STATUSES` 一一对应、2D 冲突三种裁决、校验器反例、交付包携带信封

---

## 5. 本地后端 API

`backend/server.py`（v0.5.1）：Python 标准库 `ThreadingHTTPServer`，只绑定 127.0.0.1；同时托管 `dist/`。核心接口零第三方依赖；AOI 实时推理按需导入 onnxruntime / numpy / Pillow / scipy（缺失时自动降级，见第 1 节）。

#### v0.5.1

无新增接口。`/api/health` 返回 `version: 0.5.1`；`/api/aoi/models` 的活动版本变为 v1.1，`summary` 增加 `layout / supersedes / compare_v10 / v11 / gate3_real`（v1.0 卡新增 `layout: v1.0`，其余字段不变）；`precomputed` 为 v1.1 批次。工作流 03（DWG 模式）协议未改动。

#### v0.5 新增

| 方法 | 路径 | 说明 / 验收 |
|---|---|---|
| GET | `/api/health` | 200，`version`（v0.5.0 时为 0.5.0），新增 `v05`（AOI 引擎 / 版本、三标准张数、Core 状态） |
| GET | `/api/aoi/models` | 200：注册表扫描结果、活动版本、引擎（CPU）状态 |
| GET | `/api/aoi/samples` | 200：10 个预设样本（合成 7 · 实拍 3）+ 预计算结果地址 |
| POST | `/api/aoi/inspect` | `{sample_id, mode: live\|precomputed}` 或 `{image: dataURL, name}` → 200 结果；引擎不可用时样本回退为标注过的预计算结果、上传返回 503 `aoi_engine_unavailable`；未知样本 404、非图片或 base64 损坏 400、超 16 MB 413 |
| POST | `/api/aoi/warmup` | 预热 CPU 会话 |
| GET | `/api/drawing-std/standards` | 200：2 零件 × 3 标准汇总（与静态 `standards_summary.json` 逐字段一致） |
| POST | `/api/sketch2d/solve` | 200 求解结果；不可行参数 422 `infeasible_parameters`（带 `field`） |
| GET | `/api/sketch2d/live` | 200：Core 是否可导入、默认值、范围 |
| GET / POST | `/api/assets/v05/status` · `/api/assets/v05/refresh` | 只读源与副本比对 / 重新复制 + SHA-256 复核并同步到 `dist/demo` |

#### v0.4 接口（沿用）

| 方法 | 路径 | 验收结果 |
|---|---|---|
| GET | `/api/health` | 200（`contracts.confirmation`） |
| GET / POST | `/api/jobs` | 200 / 200 |
| GET | `/api/jobs/:id` | 200（新增 `confirmation` 字段） |
| GET | `/api/jobs/:id/tactile-card` | 200（门控前 409 `card_not_issued`） |
| POST | `/api/jobs/:id/confirm-polarity` | 200；重复同答案 200 `idempotent`；不同答案 409；`RAISED` 422；签收版只读 409 |
| GET | `/api/jobs/:id/audit-ledger` · `/evidence-slots` · `/artifacts` · `/artifacts/<file>` · `/bundle.zip` | 200 |
| GET | **`/api/jobs/:id/confirmations`**（v0.4） | 200 |
| GET | **`/api/confirmations/schema`**（v0.4） | 200：状态词表 + 三类来源映射 |
| GET | **`/api/sketch2d/conflicts`**（v0.4） | 200：归档冲突样例的确认信封 |
| POST | **`/api/sketch2d/conflicts/:cid/resolve`**（v0.4） | 200 `{confirmation, export, alternative, confirmed_by, audit_action}`；无状态；`decision` 非法 / `confirm` 非推荐项 / `confirmed_by` 不合 ID_PATTERN → 422 |
| GET | `/api/jobs/nope` · 越界路径 | 404 |

---

## 6. 演示素材（只读复制 + 派生）

**v0.5.1**：`tools/prepare_v051_assets.py`（复用 v0.5 的复制 / 复核函数与 `public/demo` 写入守卫）只读打开源文件 → 复制 → SHA-256 复核，清单写入 `public/demo/data/asset_index_v051.json`：**15 份 · 5.8 MB · 复核 15/15 一致**（`creo_live` 5 · `aoi_v11` 4 · `coldstart_e2e` 4 · `ykk_bundle` 2），另派生 10 份（网页缩略图 + `creo_live_summary.json`，后者由两份 Creo 回执汇总，并核对 PDF / PNG 副本 SHA-256 = 回执记录）。同时用 v0.5 脚本刷新 `aoi` 组（`registry_index.json` 与新增 `cards/metal_aoi_defect_v1.1.json`，59/59 一致）；`public/demo/aoi/precomputed/` 由 `tools/precompute_aoi.py` 用 v1.1 重新生成，`precomputed_v1.0/index.json` 是上一提交里 v1.0 批次索引的逐字节副本（用于对照）。

**v0.5**：`tools/prepare_v05_assets.py` 只读打开源文件 → 复制进 `public/demo/` → 逐一 SHA-256 复核，清单写入 `public/demo/data/asset_index_v05.json`：
**58 份 · 12.5 MB · 复核 58/58 一致**（`drawing_std` 26 · `aoi` 21 · `v24` 8 · `synth_bridge` 3），另派生 10 个网页缩略图 / 汇总文件；
V24 GLB 由 `tools/convert_step_to_glb.py --sample v24`（CPU OCP）生成；AOI 批次结果由 `tools/precompute_aoi.py`（CPU ONNXRuntime）生成于 `public/demo/aoi/precomputed/`。
AOI 模型权重**不复制**：推理时直接只读打开 SynthLab 注册表里的 ONNX 并校验 SHA-256。

**v0.4**：`tools/prepare_v04_assets.py` 只读打开源文件，复制进 `public/demo/`，复制后逐一 SHA-256 比对，清单写入 `public/demo/data/asset_index_v04.json`。

| 来源 | 目标 | 份数 |
|---|---|---|
| `E:\DWG-2D-3D-cache`（Phase 2 纹理 STEP / 报告 / 展示图；drawing_v2 MILP SVG / 报告 / 压测图；sketch2d 归档） | `public/demo/patterns` 11 · `drawing_v2` 4 · `sketch2d` 3 | 18 |
| `E:\PhotoCAD-SynthLab`（Gate 2 指标 / 训练曲线，Gate 3 盲测图与统计） | `public/demo/synthlab` | 5 |
| **合计** | 11.4 MB | **23 份，交付前复核 23/23 SHA-256 与源文件一致** |

派生：23 张网页用缩略图 / 裁切图（`*/web/`），3 个纹理 GLB + `patterns_meta.json`（含源 STEP SHA-256、GLB SHA-256、细分参数）。

---

## 7. 验收记录（v0.5.1）

| 项目 | 结果 |
|---|---|
| `npm run build`（`tsc -b` + `vite build`） | **0 个 TS 错误、0 个打包警告**（1.84 s） |
| 后端单元测试 `py -3 -B -m unittest discover -s backend`（`CUDA_VISIBLE_DEVICES=""`） | **Ran 80 tests · OK，0 skipped** = 契约镜像 `test_contracts_mirror` 20 + DWG 模式 `test_dwg_mode` 15（未改动）+ `test_v05_endpoints` 21（仅把期望版本改为 0.5.1）+ **v0.5.1 新增 `test_v051` 24**（版本 1 · v1.1 卡 5 · 注册表自动选 v1.1 1 · v1.1 批次 3 · 素材清单 / 只读源复核 3 · Creo 3 · 三层验包 2 · 冷启动 4 · HTTP 2） |
| 同上，用指定的 zipper-cad 解释器 `$PY` | **Ran 80 tests · OK（skipped=3）**：该环境没有 onnxruntime，AOI 实时推理 3 项按设计跳过；其余全部通过。AOI 实时推理与 `precompute_aoi.py` 因此用本机 `py -3`（onnxruntime 1.24.1 CPU 版）运行 |
| `py -3 -B backend/server.py --check` | `ok: true`；`v05.aoi_versions ["v1.0:ready", "v1.1:ready"]`、`aoi_engine true`、10 样本、三标准 `6/6 compliant, hard 0`；`dwg_mode` 115 确认项 / 9 零件 |
| 无头截图 `node tools/capture_screenshots.mjs http://127.0.0.1:8797/ --suite=v051` | **21 张** → `docs/screenshots/v0.5.1/`；`capture_report.json`：**exceptions 0 · console_errors 0 · log_errors 0 · console_warnings 0 · http_errors 0 · http_404 0 · failed_loads 0** |
| 截图中的实测（`capture_report.json` → `checks`） | API `0.5.1 · ok`；AOI 活动版本 **v1.1**，两次均为“实时 CPU 推理 · v1.1 · 201acb0e…7d2735”；模型卡条 `实拍误报连通域 64 → 17 −73%`；Creo 区 `11/11 必显尺寸 · 含 4.03 / 5.03 · 0.34 nm STEP 复核 · 0 文字重叠`；切到 ASME 时 Creo 选项 `disabled = true`；验包卡 `10/10 验包通过`；V24 闭环 `pending_user` |
| 版式人工复核（1920×1080，浅 / 深） | 逐张查看后修正：Step 3 窄栏里盲测卡三列挤压成竖排（改为单列）、实体指标四格截断（改为两列）、冷启动大图白底与深色验收图不协调（改为深色舞台）、KPI 说明截断 |
| 依赖 | npm / Python 依赖**均未新增** |
| 临时进程清理 | 截图用 API（`py -3 backend/server.py --port 8797`，python PID 29784）已按 PID 关闭；无头 Edge 由脚本 `Browser.close` 关闭；8797 / 9343 无 LISTENING，无带调试口的 msedge、无 server.py 进程。截图期间 :8787 无服务在运行，未触碰任何他人进程 |

#### v0.5.1 截图索引（`docs/screenshots/v0.5.1/`）

| 文件 | 内容 |
|---|---|
| `01-aoi-v11-live.png` | 工作流 04：v1.1 自动选中并实时 CPU 推理；v1.0 卡标“已由 v1.1 取代 · 可回滚” |
| `02-aoi-v11-card-iou.png` | v1.1 模型卡：与 v1.0 同验证集的逐类 IoU、良品误报、训练数据 |
| `03-aoi-v11-gate3-compare.png` | v1.0 → v1.1 去误报：64 → 17（−73 %）、逐张实拍、难负样本良品误报 |
| `04-aoi-v11-rerun.png` | Studio 本机复跑同 10 个预设：v1.0 vs v1.1 连通域 / IoU（含下降项） |
| `05-aoi-gate3-real-compare-lightbox.png` | 灯箱：`aoi_v1_1_gate3_real_compare.jpg`（只读副本） |
| `06-aoi-v11-real-v24.png` | 实拍 V24 p10 用 v1.1 实时推理（v1.0 批次此样本 62 个连通域） |
| `07-v24-coldstart-loop.png` | Step 3 · V24「遮挡确认 · E2E」：pending_user → 输入总长 → 水密；外形族卡入口 |
| `08-v24-coldstart-unseen.png` | 同页签下 3 款未见过新拉片盲测卡 |
| `09-coldstart-e2e-v24.png` | Step 4「T1 冷启动跨件 E2E」：V24 验收大图 + 5 项 KPI |
| `10-coldstart-e2e-v24-loop.png` | 大图下方两段闭环（01 待人工确认 → 02 已改选 · 水密） |
| `11-coldstart-e2e-unseen.png` | 3 款新拉片盲测大图 + 卡片（2 通过 · 1 拒绝建模） |
| `12-coldstart-e2e-u50.png` | U50 SAM3 vs SynthLab v2 两路分割 vs v0.3 参考对照表 |
| `13-std-gb-creo-live.png` | Step 5 GB/T 4458 · Creo 12.4 实机原生 PDF + 会话回执 |
| `14-creo-must-show-dims.png` | 11 项必显尺寸表（4.03 / 5.03 高亮）、PDF 文字检查、STEP 复核、文件 SHA-256 = 回执 |
| `15-std-jis-creo-live.png` | JIS B 0001 · Creo 12.4 实机原生 PDF（含字形替换披露） |
| `16-std-jis-python-vector.png` | 同一 JIS 图切回 Python 矢量预览（来源切换） |
| `17-release-bundle-card.png` | 商业三层交付验包卡（01 / 02 / 03 + 无源隔离实跑 43 op 逐字节一致） |
| `18-release-bundle-checks.png` | 展开 10 项验包明细 |
| `19-dark-std-gb-creo-live.png` | 深色 · GB/T Creo 实机 PDF |
| `20-dark-coldstart-e2e.png` | 深色 · T1 冷启动 E2E |
| `21-dark-aoi-v11-compare.png` | 深色 · AOI v1.0 → v1.1 对比 |

### v0.5.0 验收记录（沿用）

| 项目 | 结果 |
|---|---|
| `npm run build`（`tsc -b` + `vite build`） | **0 个 TS 错误**，含并行会话的 `src/dwgMode/**` |
| 后端单元测试 `py -3 -B -m unittest discover -s backend` | **Ran 56 tests · OK**（约 17 s）= 契约镜像 20 + DWG 模式 15（并行会话）+ **v0.5 新增 21**（三标准 3 · AOI 注册表 3 · AOI 实时 CPU 推理 3 · AOI 降级 3 · 2D 在线求解 5 · HTTP 4） |
| `py -3 -B backend/server.py --check` | `ok: true`；`v05`：`aoi_versions ["v1.0:ready"]`、`aoi_engine true`、10 样本、三标准 `6/6 compliant, hard 0`、本地求解 `solved / conflict` |
| 无头截图 `node tools/capture_screenshots.mjs http://127.0.0.1:8797/ --suite=v05` | **26 张** → `docs/screenshots/v0.5/`；`capture_report.json`：**exceptions 0 · console_errors 0 · log_errors 0 · console_warnings 0 · http_errors 0 · http_404 0 · failed_loads 0** |
| 截图中的实测 | 2D 引擎 = PhotoCAD-Core（真实调用）；SVG 下载 `plate_90x40_D10_P56_R8_solved.svg` 5,099 B，XML 完整、毫米单位；AOI 三次均为“实时 CPU 推理”（v1.0，`2b085738…8cd4fb`） |
| 版式人工复核（1920×1080，浅 / 深） | 逐张查看后修正：BIC 表与三标准表右侧溢出、盲区条标签截断、合规项“15/16”易误读（改为 适用项 15/15 + 1 项不适用）、必显尺寸口径、AOI 对比图超出首屏、实拍图连通域标签堆叠（只标最大的 10 个且互不重叠）、产线汇总单元格折行、2D 孔标注压轮廓、`t=` 注记压尺寸线、Core 冲突长说明折叠、2D 两图高度不一致 |
| 依赖 | npm 依赖 **未新增**；Python 侧 AOI 用到的 onnxruntime（MIT）、numpy / scipy（BSD-3）、Pillow（MIT-CMU）均为本机已装，**无 GPL / AGPL** |

### v0.4.0 验收记录（沿用）

| 项目 | 结果 |
|---|---|
| `npm run build`（`tsc -b` + `vite build`） | **0 个 TS 错误，0 个打包警告**（最终构建 1.95 s） |
| 后端单元测试 `py -3 -B -m unittest discover -s backend` | **Ran 20 tests · OK**（v0.3 的 12 项 + 统一确认契约 8 项，含 Core 交叉解析） |
| 无头截图 `node tools/capture_screenshots.mjs http://127.0.0.1:8797/` | **32 张**（深色 24 + 浅色 8），`capture_report.json`：**exceptions 0 · console_errors 0 · log_errors 0 · console_warnings 0** |
| 界面内 API 契约面板 | **15/15 → 200**（截图脚本等待并断言） |
| 版式人工复核（1920×1080，深 / 浅） | 新增页逐张查看：纹理库浮层不压工具条、参数表单行不折行、KPI 五格等宽、盲测检视器聚焦准确、MILP 徽章 / 定位 / 4.03·5.03 光晕、压测放大、2D 冲突卡三态、机械预留页三区块均无错位；复核中修正了参数名折行、契约名断词、API 端口标签写死 3 处 |
| 依赖许可证 | 84 个已安装包：MIT 71 · ISC 5 · Apache-2.0 4 · OFL-1.1 2 · BSD-3-Clause 1 · CC-BY-4.0 1（caniuse-lite，仅构建期）；**无 GPL / AGPL**；v0.4 未新增任何依赖 |
| 临时进程清理 | 截图用 API 服务（python PID 34792，端口 8797）已按 PID 关闭；无头 Edge（脚本内 `Browser.close`，兜底按 PID 结束）已退出，`msedge` 带 9333 调试口的进程 0 个；端口 8797 / 9333 无 LISTENING |
| 未触碰的进程 | 用户自己用 `start_studio.bat` 启动的 :8787 服务（python PID 42092，19:34 由资源管理器启动）**未动**。它运行的是旧后端代码，请关闭后用 `start_studio.bat rebuild` 重启以加载 v0.4 |

---

## 8. 红线遵守情况

| 约束 | 落实 |
|---|---|
| 只修改 `E:\PhotoCAD-Studio\` 内文件 | 代码、依赖、构建产物、截图、素材都在本目录；临时脚本放在会话临时目录 |
| 不写 `PhotoCAD-Core*` / `PhotoCAD-SynthLab` / `DWG-2D-3D*` | 只读打开 → 复制进 `public/demo/` → SHA-256 比对（v0.5.1 15/15，v0.5 刷新 59/59，v0.4 23/23）；AOI 直接只读打开注册表 ONNX；Core 以 `dont_write_bytecode` 只读导入，2D 在线求解的 DXF 写在本目录 `.cache/sketch2d_live/`；测试与服务均以 `-B` 运行。v0.5.1 例外 1 处：一条检查命令漏了 `-B`，留下 `backend/__pycache__/aoi.cpython-312.pyc`（已被 `.gitignore` 忽略、不在提交里；本会话的删除命令未获许可，可手动删除） |
| 不占用 GPU 0 | **v0.5 AOI 推理只走 CPU**：导入前清空 `CUDA_VISIBLE_DEVICES`，会话只给 `CPUExecutionProvider` 并断言，本机 onnxruntime 本身是 CPU 版；测试 `test_cpu_only` 断言之；后端测试与截图服务都以 `CUDA_VISIBLE_DEVICES=""` 运行。V24 GLB 用 CPU OCP 细分；截图用 `--disable-gpu` + SwiftShader；SynthLab A/B 与训练数值读取归档。**v0.5.1**：v1.1 预设批次（`precompute_aoi.py`）、80 项测试、截图服务均为 CPU，`CUDA_VISIBLE_DEVICES=""`；`server.py --check` 显示引擎 `CPUExecutionProvider` |
| 不改工作流 03（DWG 模式）的协议与测试 | v0.5.1 未改动 `backend/dwg_mode.py`、`backend/test_dwg_mode.py`、`src/dwgMode/**`、`DWG_MODE_DELIVERY.md`（`git status` 核对为 0 处）；`test_dwg_mode` 15/15 通过 |
| 不 push、提交信息不带 Co-Authored-By | 只做本地提交；未执行任何 `git push` |
| 不启动 Creo | 未启动；Creo / SolidWorks 映射只是特征序列的文字对照 |
| 不调用云端 LLM | 未调用；无任何外部网络请求（字体本地打包） |
| 无 GPL / AGPL 依赖 | 见第 7 节 |
| 不写死单一客户名 | 工作流 03、确认组件、工作流注册表中无客户名（已 grep 核对）；机械线样例用通用 `DWG-SAMPLE-001`。照片线中的 “YKK U50 / V24” 是既有演示样件与零件本身的压字，不是平台配置 |

---

## 9. 诚实说明（演示边界）

- **流水线是回放**：五阶段按固定调度表（16 s，门控在 4.88 s）重放 v0.3 已完成的交付；M2 门控数值为示意值（界面已标注）。
- **纹理样件是 31 × 22 × 3 mm 测试坯**，展示的是 Phase 2 纹理引擎的能力，**尚未套用到 U50 交付件**；U50 交付件仍是 EDM 光面（界面已标注）。
- **AI 分割 mIoU 0.9792 是在 200 张合成验证集上测得**；真实照片没有像素级真值，盲测只作定性展示。已知失败模式如实列出：U50 透明胶带边误判、V24 布料背景泄漏、V24 #3 尾端小孔漏检（透光孔 0.00%）。22.73 ms 为 1024² 单帧纯前向；整图分块推理 282–322 ms，首帧 1.29 s。
- **MILP 硬约束为 0 是可行性条件**；线交叉 2 处、尺寸界线交叉 9 处属软目标，已列出而非隐藏；尺寸放置 15/17（2×R1.61、3×R0.55 为可选项被舍弃）。客户承认仍以 Creo 12.4 出图 PDF 为准。
- **2D 冲突卡的 API 是无状态的**：只有推荐项 X01.1 有归档重解结果；改选其他候选时导出状态为 `resolve_pending`，需在 PhotoCAD-Core 重解，界面不伪造结果。
- **工作流 03** 在 v0.4 时是预留预览；v0.5 的 DWG 模式及其边界见 `DWG_MODE_DELIVERY.md`。
- **AOI v1.0 / v1.1 的 mIoU / 良品误报 / 召回都来自 SynthLab 验证集**（模型卡原值）。真实照片没有像素级真值：v1.0 会把手指、布带、拉链牙等大面积判为缺陷；v1.1 用难负样本微调后明显收敛，但实拍预设仍全部判“复检”（U50 正面 3 个连通域 / 0.10 %，V24 p10 / p12 仍 23 % / 27 %），只能定性参考。
- **AOI 产线汇总是批次预计算**（同一 ONNX、本机 CPU；v1.1 49.4 s / 10 张，v1.0 75.7 s），界面标明；页面上的单张检测默认实时推理。CPU 单帧约 4.5–9 s，不是产线节拍指标。
- **AOI v1.1 是 candidate，不是 accepted**：注册表没有 `latest_accepted`，按规则自动取最新且 SHA-256 校验通过的版本；v1.0 保留，可回滚。Gate 3 只量误报（5 张无缺陷实拍），不量召回；v1.1 在 v1 验证集上的缺陷图召回 93.9 %（与 v1.0 相同）、实例召回 0.814（v1.0 0.817），它减少误报而不是找到更多缺陷。Studio 同 10 个预设复跑：实拍误报连通域 105 → 26，合成样本判定与真值一致 7/7 → 7/7，但 syn_multi_10 IoU 0.677 → 0.500、syn_burr_130 0.744 → 0.652 下降，已在界面列出；失焦拉链特写、磨砂区仍是弱项。
- **Creo 12.4 实机图是 Phase 2 交接归档**：Creo 会话在交接机器上跑（GB 33.3 s / JIS 36.5 s），Studio 没有启动 Creo，只展示 PDF / PNG 副本与回执；“0.34 nm”是签名几何与出图模型的 STEP 复核最大误差，不是测量精度。JIS 注记里的「・」因 SimHei 缺字被替换为「·」，界面如实列出。
- **三层交付验包卡读的是验包报告**：`verify_report.json` / `comparison.json` 的只读副本；交付 zip 本身不随 Studio 分发，Studio 也没有重新验包。
- **T1 冷启动的 V24 总长 18.0 mm 是测试覆盖值**（`decided_by = acceptance_fixture`，NOT measured），只用来证明“给出总长即可闭环”；真实交付仍需实测总长或补拍两端无遮挡的正面照。3 款新拉片来自 0.025 mm/px 受控掩膜（真值不给求解器），不是实拍；U50 B 路线（SynthLab v2）边框宽比 v0.3 宽 0.1735 mm，如实列出。
- **三标准图纸是 Phase 2 归档产物**（排版器在 Phase 2 机器上生成），Studio 只展示与汇总，不在线重新排版。
- **2D 在线重解的“手绘图”由系统按名义尺寸生成**（仿射失真 + 固定种子抖动），用来演示“只认标注”；Core 的冲突报告原样展示（候选数以 Core 为准）。
- **SynthLab v2 vs SAM3 的推理在 SynthLab 机器上完成**（torch，GPU），Studio 只读取产物与指标，不加载权重。
- **STL / GLB 是 Studio 派生文件**：由交付 / 样件 STEP 细分得到，体积与报告一致；不计入“已校验”交付文件。

---

## 10. 目录

```
E:\PhotoCAD-Studio\
├─ start_studio.bat          一键启动（run / rebuild / dev / test）
├─ README.md                 说明与开发指南
├─ STUDIO_DELIVERY.md        本文件
├─ DWG_MODE_DELIVERY.md      工作流 03 DWG 模式交付说明（并行会话）
├─ backend\                  server.py · contracts_mirror.py · v05.py · aoi.py · sketch_live.py · standards.py · dwg_mode.py · 测试 80 项
├─ src\
│  ├─ App.tsx                顶栏工作流切换器 · 左栏 · 路由
│  ├─ steps\                 Step1–5 · SynthLabView · SynthBridgeView · ColdStartView · DrawingViews（MILP / 压测）· DrawingStandards · CreoLive · ReleaseBundle
│  ├─ workflows\             Sketch2DPage · Sketch2DLive · AoiInspectPage · MechanicalPreview
│  ├─ dwgMode\               工作流 03 DWG 模式（并行会话）
│  ├─ components\            ModelViewer · PatternLibrary · V24Family · ColdStartE2E · ConfirmationCard · CompareSlider · PanZoom · TactileConfirm · ui
│  └─ lib\                   api · aoi · sketchLive · confirmation · models · workflows · types …
├─ public\demo\              只读复制素材（patterns / synthlab / drawing_v2 / drawing_std / sketch2d / v24 / synth_bridge / aoi / dwg_pack1 / U50 / creo_live / ykk_bundle / coldstart_e2e / aoi/archive_v11）+ 派生 GLB / 缩略图 / AOI 预计算（v1.1，v1.0 对照）
├─ public\pdfjs\             pdf.js CMap 与标准字体（构建前自动复制）
├─ tools\                    prepare_v04/v05/v051_assets · precompute_aoi · convert_patterns_to_glb · convert_step_to_glb · 截图脚本（--suite=v04|v05|v051）
├─ docs\screenshots\         v0.4 32 张；v0.5\ 26 张；v0.5.1\ 21 张；各带 capture_report.json
└─ dist\                     构建产物（由 :8787 服务托管）
```
