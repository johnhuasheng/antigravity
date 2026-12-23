# TrafficFlow Pro 交通流模型与八大信号控制算法手册 (`ALGORITHMS.md`)

本手册汇总系统中真实参与微观仿真的车辆动力学公式及八种交通信号控制算法原理。

---

## 一、微观车辆跟驰动力学模型

### 1. 智能驾驶员模型 (IDM, Intelligent Driver Model)

$$s^*(v, \Delta v) = s_0 + \max\left(0,\; v T + \frac{v \Delta v}{2\sqrt{a b}}\right)$$

$$\dot{v}_{\text{IDM}} = a \left[ 1 - \left(\frac{v}{v_0}\right)^4 - \left(\frac{s^*(v, \Delta v)}{s}\right)^2 \right]$$

其中 $v_0$ 为期望自由流速度，$T$ 为安全车头时距，$s_0$ 为静止最小车距，$a$ 为最大加速度，$b$ 为舒适减速度。雨天与雾天通过气象衰减系数实时修正 $v_0$、$T$ 与 $b$。

### 2. Krauss 安全速度跟驰模型 (SUMO 标准模型)

$$v_{\text{safe}} = v_l + \frac{g - s_0 - v_l \tau}{\frac{v + v_l}{2 b} + \tau}, \quad v_{\text{des}} = \min\big(v_0,\; v + a \Delta t,\; v_{\text{safe}}\big)$$

---

## 二、八大智能交通信号控制算法

| 序号 | 算法标识 | 算法名称 | 核心数学表达式 / 决策机制 | 最优适用场景 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `fixed_time` | **固定周期控制** | $C = \sum (G_i + Y_i + AR_i)$，按固定绿信比与预设相位差循环 | 流量平稳的常规平峰与对照基线 |
| 2 | `actuated` | **全感应式信号控制** | 监测停止线前 35m 检测区：无后续紧随车流（Gap-out）立即切相，有连续车流续绿至 $G_{\max}$ | 主支路流量悬殊、夜间随机到达路口 |
| 3 | `queue_adaptive` | **排队长度自适应控制** | 急迫度 $U_\phi = \sum_{m\in\phi} Q_m + 0.35 N_{\text{near}} + \alpha W_{\max,\phi}$，冲突相位急迫度超阈值比时动态抢占 | 早晚潮汐方向性突增的城市主次干道 |
| 4 | `max_pressure` | **最大压力控制 (Max-Pressure)** | $P_\phi = \sum (Q_{\text{up}} - \beta \rho_{\text{down}}) + \gamma W_{\max}$，显式抑制向已饱和下游灌车，最大化路网吞吐稳定性域 | 5×5 / 10×10 高饱和网格防回溢锁死 |
| 5 | `webster` | **Webster 在线最优配时** | 在线平滑估计流量比 $Y = \sum (q_i / s_i)$，周期初动态重整 $C_0 = \frac{1.5L+5}{1-Y}$ 与 $g_i = \frac{y_i}{Y}(C_0-L)$ | 全天 24 小时需求平缓演变的城市干道 |
| 6 | `green_wave` | **多路口干线绿波协调** | 锁定全网公共周期 $C$，按空间坐标与设计推进速度计算相位差 $\theta_k = (D_k / v_{\text{prog}}) \bmod C$ | 城市迎宾主干道连续不停车绿波走廊 |
| 7 | `fuzzy_logic` | **Mamdani 模糊逻辑控制** | 对当前来车密度与冲突排队构建 {少, 中, 多} 三角隶属度与 9 条推理规则，以重心法 Centroid 解模糊输出续绿时长 | 强非线性、检测噪声较大的多变路口 |
| 8 | `rl_agent` | **深度强化学习控制** | 14 维实时归一化交通状态输入已训练的 DQN / PPO / A2C 神经网络，动作经 `SafeSignalUnit` 安全互锁执行 | 经强化学习中心针对性训练收敛后的复杂场景 |
