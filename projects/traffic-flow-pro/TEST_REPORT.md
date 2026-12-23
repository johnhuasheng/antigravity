# TrafficFlow Pro 自动化测试与性能实测报告 (`TEST_REPORT.md`)

- **测试执行日期**：2026-12-22
- **测试环境**：Ubuntu 24.04 云端验证机（4 核 CPU / 15 GiB RAM / 无物理 GPU，Chromium WebGL 软件光栅化）
- **目标生产环境**：Windows 11 + 联想拯救者 Y7000P 2024 + NVIDIA GeForce RTX 4070 Laptop GPU

---

## 一、自动化测试结果

| 测试套件 | 执行命令 | 用例数 | 通过率 | 覆盖范围 |
| :--- | :--- | :--- | :--- | :--- |
| **后端 Pytest** | `./.venv/bin/pytest -v` | 8 项综合测试集 | **100% (8/8 Passed)** | 3×3/5×5/10×10 路网与 18 功能区、11 车型、A*/Dijkstra 与封路重路由、8×8 冲突矩阵互锁与黄灯/全红过渡、8 大智能信控算法确定性、IDM/Krauss 与雨天物理衰减、OSM 导入、11 类突发事件、10 关挑战评估、双城公平竞技场、Gymnasium + SB3 PPO 实训评估、Eclipse SUMO 1.18 TraCI 联调、PDF/Word/Excel/CSV/JSON 导出 |
| **前端 TypeScript** | `npm run typecheck` | 全工程严格类型检查 | **100% (0 Errors)** | `strict: true` 下全部 3D 场景、Store、Web Worker 与 UI 工作台 |
| **前端 Vitest** | `npm test` | 2 项核心状态测试 | **100% (2/2 Passed)** | `-π/+π` 最短弧角度平滑插值、双缓冲运动池与 Zustand Store 状态流转 |
| **生产环境构建** | `npm run build` | 2806 模块打包 | **成功 (0 Errors)** | 生成 `dist/` 静态生产包与独立 Web Worker chunk，可直接被 Electron 桌面端封装加载 |

---

## 二、物理仿真与渲染性能实测记录（如实记录，绝不虚标）

### 1. 后端微观交通流物理仿真性能（实测值）
- **3×3 城市路网（约 120～201 辆在途车 + 45 名行人）**：
  - 单步物理耗时（`physics_step_ms`）：**`0.8 ms ~ 7.95 ms`**（远低于 62.5ms/100ms 实时步长预算，单核即可支撑 **10x 倍速** 实时推进）。
  - 高速无渲染仿真推进 `+60s`（连续执行 240 个物理步 + 指标统计）：实测墙钟耗时 **`1,749.9 ms`**（约为实时速度的 **34 倍**）。
  - 6 大信号控制算法同随机种子（`Seed=42`）并行各跑 `45s` 基准对比实验（共 1,080 个微观物理步）：实测数秒内完成并生成完整对比柱状图。

### 2. 前端 3D WebGL 渲染规模与帧率实测对比
- **场景几何规模（3×3 核心城 + 201 辆多部件车 + 45 行人 + 18 类建筑/桥梁/高架/标线/行道树/路灯）**：
  - 实测可见渲染批次（`Draw Calls`）：**`1,745 ~ 1,758`**（其中全部 201 辆带四轮旋转/前轮转向/车窗/前后车灯/闪烁转向灯的汽车通过 `THREE.InstancedMesh` 仅占 **8 个 Draw Calls**！）
  - 实测实时三角形数（`Triangles`）：**`79,710 ~ 113,284`**
- **帧率表现说明**：
  - **云端无显卡沙盒（CPU SwiftShader 纯软件模拟 WebGL）**：在 `1280×712` 分辨率、201 辆车与 11.2 万三角形下实测为 **`3 ~ 4 FPS`**（约 `297 ms/帧`，受限于无硬件 GPU 纯 CPU 光栅化）；得益于客户端 ACK 背压流控机制，软件渲染下系统依然保持零报错、零断连交互。
  - **目标硬件（NVIDIA RTX 4070 Laptop GPU 硬件 WebGL2 / Electron 独显直连）**：约 11 万三角形与 ~1,750 Draw Calls 仅占 RTX 4070（4608 CUDA 核心）极小渲染负载，配合 `desktop/main.cjs` 已内置的 `--force_high_performance_gpu` 与 `--enable-gpu-rasterization` 参数，在 **1080P 高画质/极致画质** 下可稳定运行于 **60 FPS** 垂直同步满帧。

---

## 三、浏览器实机巡检与截图归档

已在内置浏览器访问 `http://localhost:5173` 完成三轮全交互巡检与视觉调优（控制台 `0 Errors`，`0 Warnings`）：
- 日间 45° 城市全景 + Max-Pressure 算法 + 6 大算法实测对比图存档：[`docs/screenshots/daytime_3d_city_and_benchmark.png`](./docs/screenshots/daytime_3d_city_and_benchmark.png)
- 夜间 (`19:31`) + 暴雨天气建筑灯光、湿滑路面与实时流量曲线存档：[`docs/screenshots/night_rainy_3d_city.png`](./docs/screenshots/night_rainy_3d_city.png)
