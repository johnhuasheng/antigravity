# TrafficFlow Pro 系统技术架构 (`ARCHITECTURE.md`)

系统严格遵循**关注点分离**与**单一运动状态真源**原则，划分为五大核心层次，杜绝前端重复做物理步进计算，仅在渲染层做无抖动帧间插值。

```mermaid
flowchart TB
    subgraph UI["用户交互与工作台层 (React 18 + Zustand + Framer Motion + ECharts)"]
        Toolbar["顶部全局运行栏 (倍速/天气/时间/画质/录屏)"]
        Editor["2D/3D 道路与城市编辑器 + OSM 导入"]
        Timing["可拖拽相位甘特图配时器 & 冲突矩阵"]
        RLPanel["RL 训练工作台 (DQN/PPO/A2C)"]
        ArenaUI["人机/多算法同步双场景竞技场"]
        Charts["ECharts 8大交通工程实时监控图表"]
    end

    subgraph Render["高性能 3D 渲染层 (Three.js + R3F + Postprocessing + Web Worker)"]
        Interp["双缓冲快照线性/角度平滑插值器 (60 FPS)"]
        City3D["18类程序化城市建筑/河流桥梁/高架隧道"]
        Roads3D["PBR道路/标线/斑马线/护栏/悬臂红绿灯/热力图层"]
        Fleet3D["GPU InstancedMesh 11类多部件车辆 (独立旋转/转向车轮+车灯)"]
        Peds3D["实例化行人流与斑马线等待过街动画"]
        Cams["9种摄像机模式 + 四分屏多视口监控"]
    end

    subgraph Control["控制算法与 AI 层 (Python Control & PyTorch/SB3)"]
        FSM["独立安全信号状态机 (冲突矩阵互锁 + 黄灯/全红过渡)"]
        Algos["8大信号控制器 (Fixed/Actuated/Queue/MaxPressure/Webster/GreenWave/Fuzzy/RL)"]
        GymEnv["Gymnasium 强化学习环境 & 无渲染后台训练器"]
    end

    subgraph Sim["微观交通流仿真层 (统一 SimulationBackend 接口)"]
        Micro["内置微观交通引擎 (Krauss & IDM 跟驰 / MOBIL 换道 / 弧线转向 / A* & Dijkstra)"]
        Sumo["Eclipse SUMO + TraCI / netconvert 实时桥接内核"]
        Events["11类突发事件 & 24h 分区 OD 需求 & 天气动力学修正"]
        ArenaCore["双实例同随机种子同步竞技内核 & 10关挑战评估器"]
    end

    subgraph Data["数据持久化与报告层 (SQLite + SQLAlchemy + Report Exporters)"]
        DB["SQLite (项目存档 / 配时方案 / 实验历史 / 关卡最佳纪录)"]
        Export["多格式报告导出器 (PDF / Word .docx / Excel .xlsx / CSV / JSON)"]
    end

    UI <-->|"REST API & WebSocket 控制指令"| Control
    UI <-->|"REST API"| Data
    Sim -->|"WebSocket 高频增量状态帧"| Render
    Sim -->|"实时聚合交通工程指标"| Charts
    Control <-->|"相位观测 & 目标相位指令"| Sim
    Sim --> Data
```

## 关键架构设计决策

1. **双仿真内核统一接口 (`SimulationBackend`)**：
   - `MicroTrafficEngine` 提供开箱即用、毫秒级响应、支持多车道弧线转向、车轮转向角输出、11 种车型及双竞技场并行的高精度微观仿真。
   - `SumoSimulationEngine` 将同一份 `CityMap` JSON 自动生成 SUMO `.nod.xml` / `.edg.xml` / `.net.xml` / `.rou.xml`，调用系统 `netconvert` 与 `sumo` 通过 `traci` 步进驱动，实现工业标准引擎无缝切换。
2. **独立安全相位转换器 (`SafeSignalUnit`)**：
   - 任何上层算法（无论是玩家手动点击、Max-Pressure 还是 RL 智能体输出离散动作）都只能向 `SafeSignalUnit` 提交**目标绿灯相位请求**；
   - 状态机强制校核**相位冲突矩阵**、**最小绿灯时间**，并自动插入 **黄灯时间 → 全红清空时间 → 新相位绿灯**，从底层根绝冲突车流同时放行。
3. **高频 3D 渲染零 React 重绘瓶颈**：
   - WebSocket 推送的车辆与行人姿态存储在非响应式环形双缓冲（`prevFrame` / `currFrame`）中，并在 Web Worker 中预处理空间统计与热力索引；
   - `useFrame` 在 60Hz `requestAnimationFrame` 循环中按时间戳插值（位置 `lerp` + 航向角最短弧插值 + 车轮累计转角 $\Delta s / r$），直接批量写入 `THREE.InstancedMesh` 矩阵与实例颜色缓冲，仅低频（2~4Hz）向 Zustand 更新仪表盘统计卡片与 ECharts 序列。
