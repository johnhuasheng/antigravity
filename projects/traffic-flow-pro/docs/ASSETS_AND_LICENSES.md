# TrafficFlow Pro 3D 资产、纹理与第三方开源库许可证清单 (`ASSETS_AND_LICENSES.md`)

本项目遵循开源合规与知识产权透明原则，现将全部 3D 模型、纹理资源及前后端第三方开源组件来源与许可证登记如下：

---

## 一、3D 城市建筑、道路与车辆模型及纹理资产

| 资产类别 | 生成/来源方式 | 代码位置 | 授权许可证 |
| :--- | :--- | :--- | :--- |
| **18 类现代化城市地标建筑群**（CBD 玻璃塔楼、写字楼、穹顶商场、住宅楼、工业园、大学/中小学、红十字医院、消防站、高铁站与动车组、公园、跨河斜拉大桥、高架与隧道） | 100% 原创程序化参数几何建模（Three.js BufferGeometry 组合） | `frontend/src/scene/ProceduralCity.tsx`, `RoadNetworkMesh.tsx` | MIT（项目原创） |
| **11 类独立多部件 3D 车辆与行人模型**（轿车、SUV、新能源车、出租车、公交车、集卡大货车、厢式小货车、救护车、云梯消防车、摩托车、自行车、行人） | 100% 原创多图层同步 GPU `InstancedMesh` 铰接建模 | `frontend/src/scene/VehicleFleet.tsx`, `PedestrianCrowd.tsx` | MIT（项目原创） |
| **PBR 建筑玻璃幕墙、夜间亮灯贴图、住宅外墙、沥青微粒、车道导向箭头、交通门架标志牌、HDR 环境反射贴图** | 100% 原创运行时内存 HTML5 Canvas / PMREM 程序化生成（零外部版权图片依赖） | `frontend/src/utils/proceduralTextures.ts`, `hdrEnvironment.ts` | MIT（项目原创） |

---

## 二、核心第三方开源软件与库许可证

| 组件名称 | 用途 | 许可证类型 | 官方来源 |
| :--- | :--- | :--- | :--- |
| **Three.js / @react-three/fiber / @react-three/drei / postprocessing** | WebGL2 3D 渲染、相机控制与 HDR Bloom/SMAA 后期处理 | MIT License | https://threejs.org |
| **React / Zustand / Framer Motion / Tailwind CSS** | 工业级石墨灰响应式工作台与状态管理 | MIT License | https://react.dev |
| **Apache ECharts** | 8 大实时交通工程统计图表与宏观基本图可视化 | Apache-2.0 License | https://echarts.apache.org |
| **Lucide Icons (`lucide-react`)** | 专业工程矢量图标库 | ISC License | https://lucide.dev |
| **Eclipse SUMO (`sumo`, `netconvert`, `traci`, `sumolib`)** | 工业标准开源微观交通仿真引擎与路网编译器 | Eclipse Public License 2.0 (EPL-2.0) | https://eclipse.dev/sumo |
| **FastAPI / Uvicorn / Pydantic / SQLAlchemy** | 异步高性能后端 REST + WebSocket 服务与 SQLite ORM | MIT License | https://fastapi.tiangolo.com |
| **NumPy / SciPy / Pandas / NetworkX** | 矩阵运算、Dijkstra/A* 路网图算法与统计处理 | BSD-3-Clause License | https://networkx.org |
| **PyTorch / Gymnasium / Stable-Baselines3** | 交通信号强化学习环境与 DQN / PPO / A2C 深度神经网络训练 | BSD-3 / MIT License | https://stable-baselines3.readthedocs.io |
| **ReportLab / python-docx / OpenPyXL** | PDF（含中文 CID 字体与矢量图表）、Word、Excel 实验报告生成 | BSD / MIT License | https://www.reportlab.com |
| **Electron / Playwright / Vitest / Pytest** | Windows 11 桌面客户端封装与全栈自动化测试 | MIT / Apache-2.0 License | https://www.electronjs.org |
