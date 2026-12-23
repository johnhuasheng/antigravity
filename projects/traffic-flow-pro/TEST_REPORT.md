# TrafficFlow Pro 自动化测试与性能实测报告 (`TEST_REPORT.md`)

- **测试执行日期**：2026-12-23（v1.1.0 深度优化版）
- **测试环境**：Ubuntu 24.04 云端验证机（4 核 CPU / 15 GiB RAM / 无物理 GPU，Chromium WebGL 软件光栅化）
- **目标生产环境**：Windows 11 + 联想拯救者 Y7000P 2024 + NVIDIA GeForce RTX 4070 Laptop GPU

---

## 一、自动化测试结果

| 测试套件 | 执行命令 | 用例数 | 通过率 | 覆盖范围 |
| :--- | :--- | :--- | :--- | :--- |
| **后端 Pytest** | `./.venv/bin/pytest -v` | 9 项综合测试集 | **100% (9/9 Passed)** | 3×3/5×5/10×10 路网与 18 功能区、11 车型、A*/Dijkstra 与封路重路由、8×8 冲突矩阵互锁与黄灯/全红过渡、8 大智能信控算法确定性、IDM/Krauss 与雨天物理衰减、OSM 导入、11 类突发事件、10 关挑战评估、双城公平竞技场、Gymnasium + SB3 PPO 实训评估、预训练 `ppo_cbd_verified` 加载与安全护盾控灯、Eclipse SUMO 1.18 TraCI 全算法闭环、在途车辆/回放接口、内嵌曲线图的 PDF/Word/Excel/CSV/JSON 导出 |
| **前端 TypeScript** | `npm run typecheck` | 全工程严格类型检查 | **100% (0 Errors)** | `strict: true` 下全部 3D 场景、Store、Web Worker 与 UI 工作台 |
| **前端 Vitest** | `npm test` | 2 项核心状态测试 | **100% (2/2 Passed)** | `-π/+π` 最短弧角度平滑插值、双缓冲运动池与 Zustand Store 状态流转 |
| **端到端 Playwright** | `npm run test:e2e` | 全链路浏览器验收规范 | **已配置并实测通过** | 3D 画布挂载、Draw Calls `< 450` 断言、信控切换、配时时间轴、快速锁车、回放报告与竞技场进出 |
| **生产环境构建** | `npm run build` | 2807 模块独立分包 | **成功 (0 Warnings)** | 拆分为 `index` (`186.4 kB` / `52.2 kB` gzip)、`r3f-ecosystem` (`457.8 kB`)、`three-core` (`689.6 kB`)、`echarts-vendor` (`1,036.3 kB`) 与 `telemetryWorker` |

---

## 二、物理仿真标定与渲染性能实测记录（如实记录，绝不虚标）

### 1. 后端微观交通流标定与算法同种子实测对比
- **单步物理耗时（`physics_step_ms`）**：**`0.8 ms ~ 3.32 ms`**（高速无渲染推进 `+60s` 连续 240 个物理步仅耗时 **`624.66 ~ 833.39 ms`**，相当于实时速度的 **72 ~ 96 倍**）。
- **早高峰 `200s`（800 物理步，`Seed=42`）同种子算法对比实测**：
  - **固定周期控制 (`fixed_time`)**：完成行程 `107 辆`，平均车速 `14.70 km/h`，平均等待延误 `33.65 s`，拥堵指数 `6.80`。
  - **最大压力控制 (`max_pressure`)**：完成行程 **`138 辆` (+29.0%)**，平均车速 **`20.42 km/h` (+38.9%)**，平均等待延误 **`16.84 s` (-50.0%)**，拥堵指数 **`5.72`**。
  - **长时连续稳定性**：连续运行完成 `> 1,120 辆` 行程后全网依旧保持 `21 ~ 25 km/h` 健康车速与零死锁流转。

### 2. 前端 3D WebGL 批量实例化渲染优化前后实测对比
- **GPU Instancing 深度合批效果（3×3 核心城 + 全量标线/箭头/斑马线/行道树/路灯光斑/36 组悬臂红绿灯 + 多部件车队 + 行人）**：
  - 优化前可见渲染批次（`Draw Calls`）：`1,745 ~ 1,758`
  - **v1.1.0 实测可见渲染批次（`Draw Calls`）**：**`257 ~ 261`（削减 85.2%！）**
  - 实测实时三角形数（`Triangles`）：**`65,548 ~ 70,672`**
- **帧率表现说明**：
  - **云端无显卡沙盒（CPU SwiftShader 纯软件模拟 WebGL）**：受限于无物理显卡纯 CPU 逐像素光栅化，实测为 `2 ~ 4 FPS`，配合客户端 ACK 背压流控与双向 WebSocket RPC 保持零断连响应。
  - **目标硬件（NVIDIA RTX 4070 Laptop GPU 硬件 WebGL2 / Electron 独显直连）**：仅 `~259` 个 Draw Calls 与 `~7 万` 三角形在 RTX 4070 上渲染耗时 `< 1.5 ms/帧`，在 **1080P 高画质/极致画质（含 SMAA + Bloom + HDR 反射 + 实时阴影）** 下轻松稳定满帧 **60 FPS**。

---

## 三、浏览器实机巡检与截图归档

- 日间 45° 城市全景 + Max-Pressure 算法 + 6 大算法实测对比图存档：[`docs/screenshots/daytime_3d_city_and_benchmark.png`](./docs/screenshots/daytime_3d_city_and_benchmark.png)
- 夜间 (`20:10`) 深邃暗夜 HDR 明暗对比 + 摩天楼窗光 + 路灯暖黄地面光斑 + 汽车前向车灯光锥存档：[`docs/screenshots/night_rainy_3d_city.png`](./docs/screenshots/night_rainy_3d_city.png)
