# 工作流 03 · 工程图 DWG/PDF → SolidWorks — 交付说明

> 通用工业总成 Demo（Pack 1/2/3）· Pack 1 = 图号 TLJ300-01-01 铜刮刀总成，SolidWorks 实机首包（存为 2024 格式，版本码 17000）。
> 本模式全部数据为**只读复制**的实机归档，界面不出现客户名称、内部路径或配方 ID。

## 一、怎么打开

| 方式 | 命令 | 打开 |
|---|---|---|
| 单端口（推荐演示） | `npm run build`，再 `py -3 -B backend\server.py` | http://127.0.0.1:8787/#wf=dwg |
| 开发（前后端分开） | 终端 1：`py -3 -B backend\server.py`；终端 2：`npm run dev` | http://127.0.0.1:5173/#wf=dwg |
| 仅前端（无后端） | `npm run dev` | 同上；确认卡自动切到「离线 · 浏览器内同规则」 |

- 顶栏工作流切换器：**01 实物照片 → Creo** ↔ **03 工程图 DWG/PDF → SolidWorks**（原「预留」槽位，现已启用）。`#wf=dwg` 直达。
- 后端只用 Python 标准库，绑定 127.0.0.1。确认状态保存在 `backend/.state/dwg_confirmations.json`；
  环境变量 `PHOTOCAD_STUDIO_DWG_STATE=<路径>` 可改位置，设为 `-` 则只存内存。
- 不启动 SolidWorks / Creo，不占 GPU，不调用云端模型，没有新增 npm 或 pip 依赖。

## 二、四个步骤

| 步骤 | 页面 | 内容 |
|---|---|---|
| 1 | 老图批量预审体检 | 3 包 · 35 张图 · **141 项缺陷**（错误 58 / 警告 62 / 提示 21）· **115 条工程假设**（高风险 57）；按 5 个缺陷大类、严重度、所挂假设的风险等级、图包、关键词筛选；缺陷行上的 ASM 编号一点直达确认卡。右栏是 **2 份坏 CRC 旧档拦截**（Pack 2 的 `-02M4 碟形弹簧`、`-03M4 盖板`，AC1015，已被替代、不进入建模），以及三包的 DimensionLedger / audit_hash 绑定。 |
| 2 | 缺陷与工程假设确认卡 | 每条 AssumptionLedger 假设一张卡，状态严格按 `contracts/human_confirmation.py`：`pending_user` → `confirmed` / `overridden` / `rejected`，**已决定的卡不再改写**（同一决定重复提交是空操作，不同决定返回 409）。一键操作：**确认按标注 / 改回图面 / 采用备选 / 自定义数值 / 驳回返工**。顶部四态计数与左栏高风险进度实时刷新；决定带账本绑定 POST 到 `/api/dwg/confirmations`。重点案例置顶：**ASM-0005**（6-Ø13 人工改字 vs 图面 Ø14）、**ASM-0017**（Ø14 三套冲突公差）、**ASM-0010**（压实轮 40 片碟簧组合）、**ASM-0040 / ASM-0063**（标题栏 / 明细表材料冲突）。右栏显示关联缺陷、实时 `photocad.human_confirmation/1` 记录 JSON、绑定哈希、本条审计账本，以及接口清单（可逐个探测）。 |
| 3 | 3D 零件审阅台 | 左侧 9 件实机零件：`pass` / `pass+ASM` 判定灯、`SW 2024 · 17000` 徽章、「重开 0 错 0 警」徽章与外形尺寸。中间是 Three.js 视图：金属 / 线框、前 · 后 · 左 · 右 · 上 · 下 · 等轴测七个视角（带过渡动画），包围盒与 X/Y/Z 三向尺寸，零件局部原点三轴。右栏有交付与重开核验、草图状态码原值、可选特征跳过告警、网格与 SHA-256，以及总装 TLJ300-01-01-00（9 零件 / 24 配合 / 0 干涉 / 8 爆炸步，附如实的位姿说明）。 |
| 4 | 3D→2D 蓝红橙闭环比对 | 9 件零件切换；Track A / Track B 分数卡（`visible_recall`、`raw_draw_score`、`explained_draw_score`、引用的 ASM，可点击跳到确认卡）。对比台支持**滑块对比**（4 视图 HLR 渲染 ↔ 三色叠图）、并排、仅叠图、仅渲染，可滚轮缩放、拖动平移、全屏。**「定位 ASM-0005 ×6」**按钮在 04 号件的 6 个橙框之间逐个放大；橙框热区可点。04 号件正视图提示条：原始 74.06% → 解释后 97.61%，并显示 ASM-0005 的签核状态。 |

## 三、数据从哪来（只读复制，脚本可复现）

`tools/prepare_dwg_pack1.py`（需要带 OCP 的 Python）**只读**实机归档，写入 `public/demo/dwg_pack1/`，共 4.8 MB：

- `qa/`：18 张 QA 图（9 × 4 视图 HLR 渲染 + 9 × 三色叠图），按字节原样复制。
- `models/`：9 个 GLB，由交付 STEP 经 OCP `BRepMesh` 细分（线性 0.01 mm / 角度 0.1 rad），**保留零件自身坐标与原点**（Y 向上，单位 mm）。包围盒与实机建模报告逐件一致（`bbox_matches_live_build: true`）。
- `data/`：`live_run.json`、`closed_loop.json`、`audit_dashboard.json`、`audit_packs.json`、`manifest.json`（每个源文件和产出文件的 sha256）。叠图中的橙框坐标由色相阈值 + 连通域自动检出：04 号件正好 6 处 ASM-0005，另有 1 处 GB/T 4459.1 简化画法。
- 脚本最后做泄漏检查：产出中不得出现客户名、内部目录名或绝对路径；命中即失败。

## 四、接口（`backend/dwg_mode.py`，挂在 `backend/server.py` 的 `/api/dwg/*`）

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/dwg/summary` | 图包 / 零件 / 确认计数 |
| GET | `/api/dwg/audit` | 3 包预审总览 |
| GET | `/api/dwg/audit/findings` | 141 项缺陷，`?pack=&class=&severity=` |
| GET | `/api/dwg/parts` | 9 件零件、重开核验、闭环判定、GLB / QA 图地址 |
| GET | `/api/dwg/closed-loop` | Track A / B 分数 + 橙框坐标 |
| GET | `/api/dwg/confirmations` | `photocad.human_confirmation/1` 记录 + 卡片信封，`?pack=&risk=&status=&category=` |
| POST | `/api/dwg/confirmations` | `{confirmation_id, decision: confirm\|override\|reject, resolution, decided_by, binding}` |
| GET / POST | `/api/dwg/confirmations/:cid` | 读取 / 决定单条 |
| POST | `/api/dwg/confirmations/reset` | 演示重置（全部回到 `pending_user`） |
| GET | `/api/dwg/audit-ledger` | 本会话决定的 `evidence_gate.audit_ledger.v1` |

错误码：未知 id 返回 404；请求不合法返回 422；已决定的确认被改写返回 409 `confirmation_already_decided`；账本绑定不匹配返回 409 `binding_mismatch`。

## 五、验收结果（2026-12-12，本机）

- `npm run build`：exit 0，TypeScript 与打包均 **0 错误**。
- `py -3 -B -m unittest discover -s backend`：**56 个测试全部通过**，其中 15 个是本模式的 `test_dwg_mode.py`（含一项交叉校验：用 PhotoCAD-Core 原版 `human_confirmation.py` 只读导入，解析本后端产出的记录）。
- `py -3 -B backend\server.py --check`：`ok: true`，`dwg_mode` 有 115 条确认、9 件零件。
- 冒烟测试：后端 :8787 与 Vite :5173 分开启动（Vite 经代理访问后端），共 **162 个请求，0 失败**：
  - 照片模式全部接口 200（新建任务 → 触觉确认卡 → 极性确认、审计账本、证据槽、交付文件、bundle.zip、确认词表、sketch2d 冲突）。归档种子任务的 `tactile-card` 按设计返回 404（该版本没有签发确认卡）。
  - 工程图模式全部接口 200，并验证了 409 两种拒绝（已决定不再改写、绑定不匹配）。
  - 9 个 GLB、18 张 QA PNG 与 6 个 JSON 从两个端口取回，均与 `public/` 中的文件**逐字节一致**。
  - 测试使用临时状态文件，结束时已重置；两个临时进程已关闭。
- 浏览器检查：四个步骤都能渲染，确认写回与计数刷新正常，3D 线框 / 前视正常，「定位 ASM-0005」能放大到第 1/6 处橙框，照片模式页面正常，控制台无错误。

## 六、改动范围

- 新增：`src/dwgMode/`（12 个文件，样式全部以 `dwg-` 前缀隔离）、`backend/dwg_mode.py`、`backend/test_dwg_mode.py`、`tools/prepare_dwg_pack1.py`、`public/demo/dwg_pack1/`、本文件。
- 原地小改：`src/App.tsx`（工作流 03 路由到 DWG 页、左栏换成 DWG 步骤栏、`#wf=dwg`）、`src/lib/workflows.ts`（03 槽位启用、标题改名）、`backend/server.py`（`/api/dwg/*` 路由、health 与 `--check` 增加 `dwg_mode` 字段）。照片模式的页面、组件与接口未改动。
- 只读使用、未写入：`E:\PhotoCAD-Core*`、`E:\PhotoCAD-SynthLab`、`E:\DWG-2D-3D*`。

## 七、如实说明

- 总装是「确定性无干涉布局堆叠 + 真实基准面配合」，不是按装配图求解的位姿；页面上原文写明。
- 草图状态码按 SolidWorks 实机报告原值显示，不做解释。
- 「已解释偏差」只说明该偏差被某条工程假设覆盖；在甲方签核之前，04 号件保持 `pass+ASM`。
- Track A / B 的分数、判定与引用全部取自归档的闭环报告，前端不重新计算。
