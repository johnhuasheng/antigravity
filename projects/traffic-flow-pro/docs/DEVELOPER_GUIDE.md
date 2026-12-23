# TrafficFlow Pro 开发与二次扩展文档 (`DEVELOPER_GUIDE.md`)

本文档面向开发者，说明 TrafficFlow Pro 的工程目录结构、前后端通信协议、双仿真内核扩展接口、新增信号控制算法方法以及 Electron 桌面打包流程。

---

## 一、工程目录结构

```text
projects/traffic-flow-pro/
├── backend/                     # Python 3.12 + FastAPI 微观仿真、控制算法与强化学习服务
│   ├── app/
│   │   ├── main.py              # REST API + WebSocket 16Hz 广播主协调器
│   │   ├── config.py            # SUMO / CUDA GPU / CPU / 内存真实硬件探测
│   │   ├── database.py          # SQLite + SQLAlchemy ORM 模型
│   │   ├── models/schemas.py    # 11 车型、18 功能区、路网与五相位信号配时 Schema
│   │   ├── engine/              # MicroTrafficEngine + SumoTrafficEngine + OSM + Arena + Campaigns
│   │   ├── controllers/         # SafeSignalUnit 冲突互锁状态机 + 8 大控制算法实现
│   │   ├── rl/                  # TrafficSignalGymEnv + Stable-Baselines3 训练器
│   │   └── reports/exporter.py  # PDF (中文 CID 字体) / Word / Excel / CSV / JSON 导出器
│   └── tests/                   # Pytest 自动化测试集
├── frontend/                    # React 18 + TypeScript + Vite + Three.js (R3F) + Zustand + ECharts
│   └── src/
│       ├── store/useSimStore.ts # 60FPS 非响应式双缓冲运动插值池 + 4Hz 节流 UI Store
│       ├── workers/             # Web Worker 后台消息解析与空间网格统计
│       ├── utils/               # 程序化 Canvas PBR 建筑/沥青/导向箭头/标志牌纹理生成
│       ├── scene/               # Three.js 城市建筑、道路标线、GPU Instanced 车队与 9 模式相机
│       └── components/          # 石墨灰工业 UI 工作台、2D CAD 编辑器、可拖拽甘特配时器
├── desktop/                     # Electron Windows 11 桌面客户端封装与 electron-builder 配置
└── scripts/                     # Windows (.bat) 与 Linux (.sh) 一键安装/启动/停止脚本
```

---

## 二、如何扩展第 9 种自定义交通信号控制算法？

1. 打开 `backend/app/controllers/algorithms.py`：
   - 在 `ALGORITHM_CATALOG` 字典中注册新算法的 `id`、`name_zh`、`principle`、`formula_latex`、`pros`、`cons` 与 `default_params`。
   - 在 `MultiAlgorithmSignalDispatcher.step_unit(unit, obs, dt)` 中读取 `IntersectionObservation`（包含 8 流向排队数 `queue_by_movement`、35m 检测区来车数 `approaching_near_by_movement`、最大等待时长 `wait_time_by_movement`、平滑到达流率 `arrival_rate_by_movement` 与下游空间占有率 `downstream_occupancy_by_movement`）。
   - 调用 `unit.request_phase(target_phase_id, reason="...")` 即可！底层 `SafeSignalUnit` 会自动校验冲突矩阵、最小绿灯时间并插入黄灯与全红安全过渡，前端算法面板与多算法基准实验会自动加载新算法，无需改动前端代码。

---

## 三、开发调试与测试命令

```bash
# 1. 运行后端 Pytest 全套测试
cd backend && ./.venv/bin/pytest -v

# 2. 运行前端 TypeScript 检查、Vitest 单元测试与生产构建
cd frontend && npm run typecheck && npm test && npm run build

# 3. Windows 11 打包独立 Electron 桌面程序 (.exe)
cd desktop && npm install && npm run pack:win
```
