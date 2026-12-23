# TrafficFlow Pro（智慧城市交通仿真与智能调度系统）

> 集 **3D 城市交通微观仿真**、**八大智能信号控制实验平台**、**2D/3D 城市道路规划编辑器**、**强化学习训练工作台（DQN / PPO / A2C）**、**人机/多算法同步竞技场** 与 **多维交通大数据可视化** 于一体的专业级桌面与 Web 仿真软件。

---

## 核心特性

1. **沉浸式 3D 现代化智慧城市**：涵盖商业中心 CBD、写字楼、大型商场、居民小区、工业园、大学校园、中小学、医院、消防站、火车站、公交枢纽、停车场、中央公园、穿城河流与跨河斜拉桥、高架快速路与下穿隧道共 18 类城市要素，支持 24 小时太阳昼夜光影循环、动态四态天气（晴/阴/雨/雾）与 4 档画质调节（针对 NVIDIA RTX 4070 1080P 60FPS 优化）。
2. **双内核微观交通流引擎**：
   - **原生高精度微观引擎**：内置 Krauss 与 IDM 跟驰模型、MOBIL 换道超车、左转/右转/掉头平滑弧线轨迹、路口冲突保护与防回溢死锁、Dijkstra 与 A* 动态重路由、11 类精细多部件车辆动力学及行人过街信号系统。
   - **Eclipse SUMO 实时桥接引擎**：支持一键将任意路网自动编译为 SUMO `.net.xml` / `.rou.xml` 并通过 TraCI 同步驱动。
3. **专业红绿灯与 8 大智能调度算法**：
   - 支持可拖拽相位时间轴甘特图编辑器、冲突矩阵互锁保护、黄灯与全红安全过渡。
   - 内置：固定周期、感应式控制、排队自适应控制、最大压力（Max-Pressure）、Webster 在线配时、干线多路口绿波协调、Mamdani 模糊逻辑控制、深度强化学习实时推理控制。
4. **强化学习训练中心**：基于 Gymnasium + Stable-Baselines3 + PyTorch，支持 DQN / PPO / A2C 无渲染高速训练、CUDA 自动探测加速、奖励函数权重自定义、暂停/续训、最佳模型自动保存与独立随机种子评估。
5. **2D/3D 城市地图编辑器 & OpenStreetMap 导入**：自由绘制单/双向多车道直线与曲线道路、高架/隧道、十字/T型/环岛交叉口、功能区与信号灯，支持撤销重做、JSON 保存加载及 `.osm` 真实路网投影转换。
6. **11 类突发事件、10 关挑战战役与双场景同步竞技场**：支持人机对战与任意双算法同种子公平 PK，以及一键导出 PDF / Word / Excel / CSV / JSON 实验报告。

---

## 快速启动

### Windows 11（推荐 RTX 4070 环境）

1. 双击或运行 `scripts\install_windows.bat`（自动创建 Python 虚拟环境、检测 NVIDIA GPU 安装 CUDA 版 PyTorch 并安装前端依赖）。
2. 双击 `scripts\start_windows.bat` 一键启动前后端服务并打开系统界面。
3. 停止服务可运行 `scripts\stop_windows.bat`。
4. 桌面客户端模式：进入 `desktop/` 执行 `npm install && npm start`（或 `npm run pack:win` 打包 Windows 桌面程序）。

### Linux / macOS 开发环境

```bash
bash scripts/start_linux.sh
# 停止服务
bash scripts/stop_linux.sh
```

详细文档请参阅：
- [软件使用手册](./docs/USER_MANUAL.md)
- [系统架构设计](./ARCHITECTURE.md)
- [开发与扩展指南](./docs/DEVELOPER_GUIDE.md)
- [八大交通控制算法手册](./docs/ALGORITHMS.md)
- [强化学习 AI 训练教程](./docs/AI_TRAINING_GUIDE.md)
