# v0.3 STEP 的 qwen4-max 生产盲审（1 次实跑）

- 对象：`../deliver/ykk_u50_v2-creo12_4.stp`，SHA256 `8ef56b14139bb0dc8cbd77607d04921d5f1b8d1fad01599130c7cdeff0a19ee9`
- 核验器：冻结版 `E:\DWG-2D-3D-verify`，只读调用（`PYTHONPATH` 指向它，`PYTHONDONTWRITEBYTECODE=1`）
- 参数：`--mode full --vlm-profile staging_qwen4_cloud --require-vlm --fail-on-p0`，加 `--spec ../deliver/stage2_coldstart.spec.json`，`--prev-best-step` 取 v0.2（live_creo_phase1_m1 的 STEP），照片与 detox3 相同，不带图纸
- 调用次数：1 次（核验器在 openai_api 模式只发一次请求，不重试），网络正常，退出码 0
- 时间：2026-12-11 13:27:07 至 13:28:29（+08:00）。核验器总耗时 80.70 s，其中 T1 69.32 s，模型请求 49.17 s
- token：prompt 9,657（图像 8,338，文字 1,319），completion 4,203（推理 2,257），总计 13,860；9 张证据图

## 结果
- overall_status **PASS**，vlm_audit_status WARN
- open P0 **0**，P1 **4**，P2 **2**，INFO 7；STEP 数值判为误报 1 条
- P1：INTAKE-OVEREXPOSED-02、T2-01 Z1 缺框肩、T2-02 Z3 多余起伏（这三条与 detox3 相同，与模型无关）；V01 侧面厚度包络（模型称 CAD 中段平在 1.85 mm、尾段才收，实物是连续楔形）
- P2：V02 头端耳尖比上一版低 0.1–0.2 mm；V03 轨道渐隐处多出 +0.10–0.14 mm 台阶
- INFO：V05 尾孔 V 腿角比上一版削掉 0.05–0.1 mm（本轮有意的改动）；V06 中间折痕略降
- 误报：V04 字的凸凹，STEP 数值判定推翻

## 与 dev_hydrogen 零上下文盲审对照（detox3 裁决后：P0 0、P1 0、P2 2、INFO 1，误报 2）
1. 两边都没有 P0，没有指出尾杆内壁台阶或孔壁劈裂，D1-4 改的两处都没被判成缺陷。
2. 厚度：dev_hydrogen 只给 P2“厚度未确认”；qwen4-max 给 P1，说中段过平。两边都指向侧面厚度包络，该用卡尺核实物。
3. 字凸凹：两边都提了，都被 STEP 数值判为误报。
4. qwen4-max 多看了上一版对照图，报出耳尖、轨道渐隐、折痕三处与 v0.2 的差（P2/INFO）；dev_hydrogen 报的是尾孔头侧角偏小、凹槽上角偏尖。
5. 尾孔腿端角：两边都看到这次改小了，都只给 INFO，没有算缺陷。
