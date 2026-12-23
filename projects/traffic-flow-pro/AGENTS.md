---
description: TrafficFlow Pro 子项目工程规范与持续开发维护准则
---

# TrafficFlow Pro 项目级规则 (`AGENTS.md`)

1. **真实仿真铁律**：
   - 严禁使用静态图片冒充 3D 城市、严禁使用固定循环路径冒充微观交通流、严禁使用随机数填充 ECharts 监控图表或伪造算法对比结果。
   - 所有车辆必须具备独立 OD 起点终点、路径规划（Dijkstra / A*）、跟驰动力学（IDM / Krauss）、换道（MOBIL）、路口信号灯停车排队与转向轨迹。
   - 8 种交通信号控制算法及强化学习（DQN / PPO / A2C）控制器必须真实介入信号状态机（含相位冲突矩阵互锁、黄灯与全红安全过渡）。
2. **性能与渲染**：
   - 针对高分屏及 NVIDIA RTX 4070 Laptop GPU 优化，3D 车辆与道路元素优先采用 `THREE.InstancedMesh`、对象复用与帧间平滑插值，避免每帧触发 React 组件树重渲染。
   - 硬件监控指标（FPS、Frame Time、Draw Calls、Triangles、物理步耗时、WS 延迟、CPU/内存占用）如实采集；浏览器或无物理 GPU 环境无法读取的指标明确标注 `N/A`，绝不伪造。
3. **长期文档同步**：
   - 每完成一个阶段或核心子系统，同步更新 `PROGRESS.md`、`TODO.md`、`CHANGELOG.md` 与 `TEST_REPORT.md`。
