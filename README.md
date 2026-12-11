# PhotoCAD Studio

工业照片 / 示意图 / 工程图 → 参数化 3D CAD 智能建模 Web 工作台（产品级可交互演示原型）· **v0.4.0 全产品矩阵演示版**。

顶栏切换三条工作流：**01 多视角照片 → 3D 参数化** · **02 2D 非 1:1 示意图 → 1:1 约束求解** · **03 工程图 DWG/PDF → 3D 零件与总装**（预留插件槽）。
三条线的人工确认卡共用同一契约 `photocad_studio.confirmation/1`（`pending_user / confirmed / overridden / rejected`）与同一 `ConfirmationCard` 组件。

照片线以真实样件 **YKK U50 拉片 v0.3 客户签收版**（`DELIVERED_VERIFIED`）为数据，五步走完整条链路：
照片预检 → 透明流水线（含 M2 微浮雕 3 秒触觉确认）→ 3D 数模审阅 → 叠图对比与四轨盲审 → A4 承认图与交付包。

![工作台](docs/screenshots/06-model-metal.png)

---

## 一键启动

双击 **`start_studio.bat`**（或在本目录运行 `start_studio.bat`）。

- 首次运行会 `npm install` 并 `npm run build`，之后直接启动。
- 启动后自动打开 <http://127.0.0.1:8787/>：前端与 API 同一端口（Python 标准库服务，仅绑定 127.0.0.1）。
- 关闭该命令行窗口或按 Ctrl+C 即停止。

需要：Python 3.9+（只用标准库），Node.js 18+（仅构建/开发时需要，本机为 Node 24 / npm 11）。

| 命令 | 作用 |
|---|---|
| `start_studio.bat` | 缺 `dist/` 时先构建；启动单端口服务 :8787 并打开浏览器 |
| `start_studio.bat rebuild` | 强制重新 `npm run build` 后启动 |
| `start_studio.bat dev` | API :8787 独立窗口 + Vite 开发服务器 <http://127.0.0.1:5173/>（`/api` 代理到 :8787） |
| `start_studio.bat test` | 后端单元测试 + 契约自检，不启动服务 |

API 未启动时前端仍可用：顶栏显示“API 离线 · 本地回放”，流水线按同一调度表在浏览器内回放，下载改走静态副本。

---

## 五步工作台

| 步骤 | 内容 |
|---|---|
| 01 照片导入与预检 | 拖拽上传或一键载入 U50 演示包；清晰度 / 过曝 / 焦距 / EXIF 朝向纠偏卡片；“相机对焦不准”斜视照被拦截（伪斜视 2.16° < 5° + 严重失焦），其余 3 张通过（1 张过曝告警）；工程配置：左右对称、正反对称、防滑工艺（EDM 蚀纹 / 网格滚花 / 点阵）、目标 CAD（Creo 12.4 / SolidWorks） |
| 02 透明流水线 | 5 阶段：进图预检与标定 → 亚像素透光边 & 光学极性测量 → 显式特征图与不变量校验 → Creo 参数化建模 & A4 出图 → 四轨独立盲审；M2 三门控黄灯时弹出 **3 秒触觉确认卡**（凸起 / 凹刻 / 齐平护城河三张矢量剖面，键盘 1/2/3），锁定后变绿、回执写回审计账本、流水线无缝续跑 |
| 03 3D 数模审阅 | **v0.4 防滑微纹理特征库**：U50 实体（EDM 光面）/ 60° 菱形滚花（178 格 · 51.3°）/ 六方球冠点阵 + Logo 避让岛（242 点 · 35.3°）/ 弧形防滑条纹 + Logo 避让岛（13 条 · 10.0°）一键切换，工艺参数卡 + CAD 特征序列；Three.js 渲染 v0.3 交付 STEP 离线网格（101,184 三角面 / 570 B-rep 面）；电镀锌合金 PBR / 线框 / 拔模热力图；正背侧端轴测视图、轨道缩放、长宽厚三向剖切（孔 1 / 孔 2 中心预设）；右栏读取 `DELIVERY_MANIFEST.json`：21.60 × 8.00 × 2.25 mm、尾墙 3° 单拔模 0.000 mm 台阶、AuditLedger 24 条、特征树 43 项 |
| 04 叠图与质检 | **v0.4 子页「AI 视觉分割引擎（零标注合成数据）」**：0 真图 / 2,000 合成图 / DINOv2-ViT-B/14 / 22.7 ms / mIoU 0.9792，U50 与 V24 零样本盲测逐字放大；子页「叠图对比与四轨盲审」：真实照片 ↔ CAD 轮廓重投影 / PBR 重渲染 / 实时 3D 电镀↔拔模 三种滑块；正视外轮廓中位偏差 1.35 px（20.2 µm）；T0 水密单实体 / T1 qwen4-max 零上下文盲审 P0 = 0 / T2 同域法向 / 尾墙剖面四轨总览；14 条缺陷台账 |
| 05 工程图与交付 | **v0.4 三联切换**：Creo 12.4 承认图 PDF ↔ 自研 MILP 4-CBL 零碰撞矢量 A4（0 文字碰撞 / 0 视图压盖 / 0 线压线，4.03 / 5.03 弧边孔宽高亮定位）↔ 11 款复杂零件压测；pdf.js 页内渲染 A4 承认图；.prt / .drw / .stp / .pdf / .stl / 清单 下载与浏览器端 SHA-256 校验；一键下载交付包 .zip；后端 API 契约逐条自测 |

截图见 [docs/screenshots/](docs/screenshots/)，交付报告见 [STUDIO_DELIVERY.md](STUDIO_DELIVERY.md)。

---

## 本地 API（`backend/server.py`，Python 标准库）

| 方法 | 路径 | 契约 |
|---|---|---|
| GET | `/api/health` | 服务状态、契约版本、交付文件 SHA-256 核对数 |
| GET | `/api/jobs` | 任务列表（含种子任务 `u50-v0.3-release`） |
| POST | `/api/jobs` | 创建建模任务，返回 200 + 任务文档 |
| GET | `/api/jobs/:id` | 任务文档；进度由 `created_at_ms` / `confirmed_at_ms` 推导 |
| GET | `/api/jobs/:id/tactile-card` | `photocad.tactile_confirmation_card/1`（门控变黄后签发；之前 409） |
| POST | `/api/jobs/:id/confirm-polarity` | 写回 `ConfirmationReceipt` + AuditLedger 记录；同答案重复提交幂等，不同答案 409，非法输入 422 |
| GET | `/api/jobs/:id/audit-ledger` | `evidence_gate.audit_ledger.v1`（交付清单 24 条 + 本会话记录） |
| GET | `/api/jobs/:id/evidence-slots` | EvidencePack 预留槽位 `preflight.capture_batch/1`、`relief_polarity.micro_relief/1` |
| GET | `/api/jobs/:id/artifacts` | 交付文件清单（角色、字节、SHA-256、下载地址） |
| GET | `/api/jobs/:id/artifacts/<文件名>` | 单文件下载（白名单；`?inline=1` 内联） |
| GET | `/api/jobs/:id/bundle.zip` | 交付文件 + 本任务回执（账本、槽位、触觉卡、`studio/confirmation.json`）打包 |
| GET | `/api/jobs/:id/confirmations` | 本任务确认卡的 `photocad_studio.confirmation/1` 信封（v0.4） |
| GET | `/api/confirmations/schema` | `ConfirmationStatus` 词表 + 三类来源映射（v0.4） |
| GET | `/api/sketch2d/conflicts` | 归档 2D 冲突样例（60 vs 15+30+20）的确认信封（v0.4） |
| POST | `/api/sketch2d/conflicts/:cid/resolve` | confirm / override / reject，无状态，返回状态与导出状态（v0.4） |

契约形状与 PhotoCAD-Core `contracts/`（`audit_ledger.py`、`evidence_pack.py`、`tactile_confirmation.py`）及
`bricks/input_photo/relief_confirmation.py` 的写回规则一致：门控变黄 → `conflict_review`（保留安全默认、签发卡片）；
回执与安全默认相同 → `preserve`，不同 → `override`。`backend/contracts_mirror.py` 是不依赖 Core 的标准库镜像；
`backend/test_contracts_mirror.py` 在找到 Core 检出时用 **Core 自己的类** 反解析 Studio 输出（只读导入，不写字节码）。

---

## 数据来源与标注

- **真实数据**（只读复制进 `public/demo/`，复制后逐一 SHA-256 比对）：交付 .stp / .prt / .drw / .pdf、建模计划、读图规格、
  `DELIVERY_MANIFEST.json`、T0/T2/重投影/拔模/尾墙剖面报告、qwen4-max 盲审归档、4 张原始照片（字节一致）。
- **离线派生**：GLB/STL 网格由 `tools/convert_step_to_glb.py`（OCP，CPU）从交付 STEP 细分（弦差 0.003 mm），体积 142.452 mm³、面积 340.8716 mm² 与 T0 一致；网页缩略图与滑块对齐裁切由 `tools/prepare_demo_assets.py` 生成。
- **演示回放（界面已标注）**：流水线是对 v0.3 交付的定时回放；M2 三门控数值（R² 0.71、ΔLLR 3.1 等）为示意值，阈值取自 Core `MicroReliefConfig`；T1 qwen4-max 结果读取归档回执，**不调用云端**。
- 上传照片的浏览器粗筛：清晰度阈值用 4 张实拍原图在浏览器内标定（清晰 1521–2136，偏软 65.5–93.9），偏软照片标“待复核”。像素统计区分不了“侧视浅景深可用”与“对焦失败”——正式门控靠标定板清晰度 + 板倾角判定，这一步只在 Core 预检里做。

---

## 约束与合规

- 所有代码、依赖、构建产物均在 `E:\PhotoCAD-Studio\` 内；源素材目录只读。
- 不启动 Creo、不调用云端模型、不运行 GPU 计算任务。3D 预览为浏览器 WebGL，渲染器设 `powerPreference: 'low-power'`；
  浏览器实际用哪块显卡由浏览器与 Windows 决定——需要固定时在“设置 → 系统 → 屏幕 → 显示卡”里为浏览器指定 GPU。
  截图脚本使用 `--disable-gpu` + SwiftShader（纯 CPU）。
- 依赖许可：MIT / ISC / Apache-2.0 / BSD-3-Clause / OFL-1.1（IBM Plex 字体）/ CC-BY-4.0（caniuse-lite，仅构建期），无 GPL / AGPL。

---

## 开发

```powershell
npm install
npm run dev          # Vite :5173（另开 py -3 -B backend\server.py）
npm run build        # tsc -b + vite build → dist/
py -3 -B -m unittest discover -s backend -v
py -3 -B backend\server.py --check
node tools\capture_screenshots.mjs   # 需服务在 :8787 运行；输出 docs\screenshots\
```

```
backend/        server.py（API + 静态服务）· contracts_mirror.py · test_contracts_mirror.py
src/            App.tsx · steps/Step1–5 · components/（ModelViewer、TactileConfirm、CompareSlider、PdfViewer…）· lib/
public/demo/    deliver/ · data/ · model/ · photos/ · photos_web/ · views/ · views_thumb/
public/pdfjs/   pdf.js CMap 与标准字体（构建前由 tools/copy_pdfjs_assets.mjs 从 pdfjs-dist 复制）
tools/          prepare_demo_assets.py · convert_step_to_glb.py · copy_pdfjs_assets.mjs · capture_screenshots.mjs
docs/           screenshots/
```

素材重新生成（一般不需要；用带 Pillow / OCP 的 Python，例如 photo-lab 的 zipper-cad 环境）：

```powershell
python -B -I tools\prepare_demo_assets.py
python -B -I tools\convert_step_to_glb.py --deflection 0.003
```
