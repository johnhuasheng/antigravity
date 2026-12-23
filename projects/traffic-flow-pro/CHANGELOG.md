# TrafficFlow Pro 变更日志 (`CHANGELOG.md`)

## [1.1.0] - 2026-12-23
### 新增
- **预训练 PPO 基线模型开箱即用**：在 `backend/data/models/ppo_cbd_verified.zip` 随库提供真实训练并经独立随机种子（`seed=7777`）验证的 Stable-Baselines3 PPO 权重，后端启动时自动挂载至 RL 调度器，并为 RL 在线推理加入独立防相位饥饿与防空放安全护盾。
- **SUMO TraCI 全 8 大算法实时闭环控制**：补齐 `_collect_traci_obs` 与 `_sync_signal_to_traci_tls`，使 Max-Pressure、排队自适应、绿波带、Mamdani 模糊与强化学习均能直接读取 SUMO 排队占有率并实时接管 SUMO 信号机。
- **内嵌曲线图表的 PDF / Word 实验报告**：PDF 报告新增 ReportLab 矢量速度/延误演化曲线图与多算法对比柱状图；Word (`.docx`) 报告新增纯 Python 零外部依赖渲染的高清 PNG 演化曲线插图。
- **仿真历史时间轴回放与快速锁车追踪**：报告中心新增交互式仿真关键帧回放滑块（Replay Scrubber）与 SQLite 历史实验记录对比表；右侧遥测栏新增在途/特种车辆一键锁定列表与实时单车轨迹轮询。
- **Playwright E2E 测试套件与 3D 资产许可证清单**：新增 `frontend/playwright.config.ts`、`frontend/e2e/trafficflow.spec.ts` 与 `docs/ASSETS_AND_LICENSES.md`。

### 性能优化与视觉升级
- **18 层全城 GPU InstancedMesh 深度合批**：将车道虚线、双黄线、停止线、左/直/右导向箭头、斑马线、人行道、护栏、行道树、路灯与地面光斑以及全城 36 组四向悬臂红绿灯（含动态变色 R/Y/G 灯头与点击交互）合并为 18 个 `THREE.InstancedMesh`，实测全城 Draw Calls 从 `1,746` 骤降至 **`258`（降低 85.2%）**。
- **程序化 PMREM HDR 环境反射、SMAA 抗锯齿与电影级暗夜光效**：新增 `RoomEnvironment` PBR 反射贴图、随太阳高度角动态调节的 `environmentIntensity`、星空穹顶、夜间路灯暖黄地面光斑及汽车前向加色混合车灯光锥。
- **交通流工程容量标定与转向分道对齐**：修复发车车道与路口出弯车道预对齐逻辑并匹配外围 12 门户饱和流率，长时间运行稳定保持 `18 ~ 32 km/h` 合理多流态（早高峰 `200s` 同种子对比中 Max-Pressure 较固定周期平均等待时间降低 `50.0%`）。
- **Vite 生产构建代码分包**：将 `three-core`、`r3f-ecosystem` 与 `echarts-vendor` 拆分为独立缓存 chunk，主业务 bundle 缩减至 `186.4 kB`（gzip `52.2 kB`），构建 0 警告。

---

## [1.0.0] - 2026-12-22
### 新增
- 完成双内核交通流仿真系统（内置 IDM/Krauss 高精度微观内核 + Eclipse SUMO 1.18 TraCI 实时桥接器）。
- 完成 3×3 核心金融区、5×5 现代都会区、10×10 特大城市路网及完整 18 类程序化 3D 城市地标与河流斜拉桥/高架/隧道。
- 完成 GPU 实例化 11 车型多部件 3D 车队（独立滚动/转向轮胎、透明玻璃、前灯/尾灯/刹车灯/闪烁转向灯）与行人过街系统。
- 完成 8×8 相位冲突互锁状态机、可拖拽甘特时间轴配时编辑器与 8 大智能交通信号控制算法。
- 完成 Gymnasium + Stable-Baselines3 + PyTorch (PPO / DQN / A2C) 强化学习训练工作台。
- 完成 2D/3D 城市道路规划编辑器、OpenStreetMap (`.osm`) 导入器、11 类突发事件、10 关挑战战役与双城同步公平竞技场。
- 完成 ECharts 8 大实时图表、SQLite 项目存档、PDF/Word/Excel/CSV/JSON 多格式实验报告导出、Windows 11 一键脚本与 Electron 桌面客户端工程。
