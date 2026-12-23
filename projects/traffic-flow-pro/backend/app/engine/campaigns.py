"""10 大渐进式可玩交通管理挑战关卡系统 (CampaignSystem)。"""

from __future__ import annotations

from typing import Any

from .micro_engine import MicroTrafficEngine

CAMPAIGN_LEVELS: list[dict[str, Any]] = [
    {
        "level_id": 1,
        "title": "第一关：管理单个十字路口",
        "subtitle": "基础信号配时与红绿灯秩序启蒙",
        "background": "金融中路核心十字路口迎来晨间车流，试着调节直行与左转绿灯配时或开启感应控制，使车辆有序排队与快速消散。",
        "map_id": "city_3x3_cbd",
        "focus_node": "N_1_1",
        "time_of_day": 8.0,
        "weather": "sunny",
        "demand_scale": 0.85,
        "initial_algorithm": "fixed_time",
        "initial_events": [],
        "permissions": ["manual_signal", "edit_timing", "switch_basic_algo"],
        "time_limit_sec": 90.0,
        "targets": {"min_completed_trips": 24, "max_avg_wait_sec": 28.0, "max_congestion_index": 5.5},
    },
    {
        "level_id": 2,
        "title": "第二关：解决主干道拥堵",
        "subtitle": "潮汐主干流绿信比倾斜调优",
        "background": "世纪大道东西向主干道出现持续车流高峰，固定均分绿灯导致东西方向排起长龙，请提升主干道放行效率。",
        "map_id": "city_3x3_cbd",
        "focus_node": "N_1_0",
        "time_of_day": 8.3,
        "weather": "sunny",
        "demand_scale": 1.15,
        "initial_algorithm": "fixed_time",
        "initial_events": [],
        "permissions": ["manual_signal", "edit_timing", "switch_all_algo"],
        "time_limit_sec": 110.0,
        "targets": {"min_completed_trips": 36, "max_avg_wait_sec": 26.0, "max_congestion_index": 5.2},
    },
    {
        "level_id": 3,
        "title": "第三关：设计三个路口的绿波带",
        "subtitle": "多路口相位差 Offset 协同控制",
        "background": "请为东西主干道连续 3 个十字路口设置合理的公共周期与相位差（或启用干线绿波协调控制），让车队一路绿灯通过！",
        "map_id": "city_3x3_cbd",
        "focus_node": "N_1_1",
        "time_of_day": 10.5,
        "weather": "sunny",
        "demand_scale": 1.10,
        "initial_algorithm": "fixed_time",
        "initial_events": [],
        "permissions": ["edit_timing", "green_wave"],
        "time_limit_sec": 120.0,
        "targets": {"min_completed_trips": 42, "max_avg_wait_sec": 22.0, "max_congestion_index": 4.8},
    },
    {
        "level_id": 4,
        "title": "第四关：解决学校放学拥堵",
        "subtitle": "校园周边短时脉冲接送车流与行人保护",
        "background": "下午 16:30 实验附属中小学与理工大学集中放学，接送车流与过街学生陡增，需兼顾疏散效率与行人过街安全。",
        "map_id": "city_3x3_cbd",
        "focus_node": "N_0_2",
        "time_of_day": 16.5,
        "weather": "cloudy",
        "demand_scale": 1.25,
        "initial_algorithm": "fixed_time",
        "initial_events": ["school_dismissal"],
        "permissions": ["manual_signal", "edit_timing", "switch_all_algo"],
        "time_limit_sec": 120.0,
        "targets": {"min_completed_trips": 40, "max_avg_wait_sec": 30.0, "max_congestion_index": 6.0},
    },
    {
        "level_id": 5,
        "title": "第五关：处理城市晚高峰",
        "subtitle": "5×5 现代都会区全网返程大流量调度",
        "background": "17:45 晚高峰来临，写字楼与商业区大量车辆涌向居住区，25 个信号路口面临全方位饱和考验。",
        "map_id": "city_5x5_metropolis",
        "focus_node": "N_2_2",
        "time_of_day": 17.75,
        "weather": "cloudy",
        "demand_scale": 1.30,
        "initial_algorithm": "fixed_time",
        "initial_events": ["mall_closing"],
        "permissions": ["edit_timing", "switch_all_algo"],
        "time_limit_sec": 130.0,
        "targets": {"min_completed_trips": 52, "max_avg_wait_sec": 32.0, "max_congestion_index": 6.2},
    },
    {
        "level_id": 6,
        "title": "第六关：应对道路施工",
        "subtitle": "干道半幅围挡降速与动态分流",
        "background": "核心城区市政管网紧急抢修占用车道，局部通行能力减半，请配合自适应或最大压力算法引导车流平稳绕行。",
        "map_id": "city_3x3_cbd",
        "focus_node": "N_1_1",
        "time_of_day": 14.0,
        "weather": "sunny",
        "demand_scale": 1.15,
        "initial_algorithm": "actuated",
        "initial_events": ["construction", "road_closure"],
        "permissions": ["manual_signal", "edit_timing", "switch_all_algo"],
        "time_limit_sec": 120.0,
        "targets": {"min_completed_trips": 35, "max_avg_wait_sec": 31.0, "max_congestion_index": 6.2},
    },
    {
        "level_id": 7,
        "title": "第七关：救护车紧急通行",
        "subtitle": "暴雨天气下的生命救援绿波抢占",
        "background": "强降雨中发生追尾事故，急救救护车与重型消防车紧急出动赶往现场与三甲医院，必须在最短时间内保障特种车辆畅通！",
        "map_id": "city_3x3_cbd",
        "focus_node": "N_1_1",
        "time_of_day": 18.2,
        "weather": "rainy",
        "demand_scale": 1.10,
        "initial_algorithm": "queue_adaptive",
        "initial_events": ["accident", "ambulance_mission", "firetruck_mission"],
        "permissions": ["manual_signal", "edit_timing", "switch_all_algo"],
        "time_limit_sec": 110.0,
        "targets": {"min_completed_trips": 32, "max_avg_wait_sec": 32.0, "max_congestion_index": 6.5},
    },
    {
        "level_id": 8,
        "title": "第八关：处理多个路口同时拥堵",
        "subtitle": "体育场与购物中心双散场并发冲击防死锁",
        "background": "大型球赛与购物中心同刻散场，多个相邻路口同时濒临回溢锁死（Gridlock），极其考验 Max-Pressure 等防回溢调度策略。",
        "map_id": "city_5x5_metropolis",
        "focus_node": "N_2_2",
        "time_of_day": 20.5,
        "weather": "rainy",
        "demand_scale": 1.35,
        "initial_algorithm": "fixed_time",
        "initial_events": ["stadium_exit", "mall_closing", "breakdown"],
        "permissions": ["manual_signal", "edit_timing", "switch_all_algo"],
        "time_limit_sec": 140.0,
        "targets": {"min_completed_trips": 55, "max_avg_wait_sec": 35.0, "max_congestion_index": 6.8},
    },
    {
        "level_id": 9,
        "title": "第九关：管理大型城市路网",
        "subtitle": "10×10 百路口特大城市宏观稳定运行",
        "background": "接管拥有 100 个信号交叉口的京华特大城市核心路网，在大雾低能见度早高峰中维持全网高吞吐低延误。",
        "map_id": "city_10x10_megacity",
        "focus_node": "N_5_5",
        "time_of_day": 8.1,
        "weather": "foggy",
        "demand_scale": 1.20,
        "initial_algorithm": "webster",
        "initial_events": ["construction"],
        "permissions": ["edit_timing", "switch_all_algo"],
        "time_limit_sec": 150.0,
        "targets": {"min_completed_trips": 65, "max_avg_wait_sec": 36.0, "max_congestion_index": 6.8},
    },
    {
        "level_id": 10,
        "title": "第十关：挑战强化学习控制算法",
        "subtitle": "终极考核：在复合极端场景下超越基准 AI 指标",
        "background": "终极试炼！面对晚高峰 + 暴雨 + 事故封路三重压力，你可以自由组合调参或部署自己训练的强化学习模型冲击三星满分！",
        "map_id": "city_5x5_metropolis",
        "focus_node": "N_2_2",
        "time_of_day": 18.0,
        "weather": "rainy",
        "demand_scale": 1.40,
        "initial_algorithm": "rl_agent",
        "initial_events": ["heavy_rain", "accident", "stadium_exit"],
        "permissions": ["manual_signal", "edit_timing", "switch_all_algo", "rl_model"],
        "time_limit_sec": 150.0,
        "targets": {"min_completed_trips": 58, "max_avg_wait_sec": 33.0, "max_congestion_index": 6.4},
    },
]


def evaluate_campaign_progress(level_cfg: dict[str, Any], engine: MicroTrafficEngine) -> dict[str, Any]:
    """根据当前真实仿真数据评估关卡进度、得分、星级与完成报告。"""
    m = engine.compute_metrics()
    targets = level_cfg["targets"]
    elapsed = engine.sim_time
    limit_sec = float(level_cfg["time_limit_sec"])

    trip_ratio = min(1.3, m["completed_trips"] / max(1, targets["min_completed_trips"]))
    wait_penalty = max(0.0, (m["avg_wait_sec"] - targets["max_avg_wait_sec"]) * 1.4)
    tci_penalty = max(0.0, (m["congestion_index"] - targets["max_congestion_index"]) * 5.0)
    backlog_penalty = m["backlog_vehicles"] * 0.6

    raw_score = 55.0 * trip_ratio + 45.0 - wait_penalty - tci_penalty - backlog_penalty
    score = round(max(0.0, min(100.0, raw_score)), 1)

    finished = elapsed >= limit_sec
    passed = (
        m["completed_trips"] >= targets["min_completed_trips"]
        and m["avg_wait_sec"] <= targets["max_avg_wait_sec"] * 1.15
        and score >= 60.0
    )
    stars = 3 if score >= 88.0 else (2 if score >= 74.0 else (1 if passed else 0))

    return {
        "level_id": level_cfg["level_id"],
        "title": level_cfg["title"],
        "elapsed_sec": round(elapsed, 1),
        "remaining_sec": round(max(0.0, limit_sec - elapsed), 1),
        "finished": finished,
        "passed": passed,
        "score": score,
        "stars": stars,
        "targets": targets,
        "current_metrics": {
            "completed_trips": m["completed_trips"],
            "avg_wait_sec": m["avg_wait_sec"],
            "congestion_index": m["congestion_index"],
            "avg_speed_kmh": m["avg_speed_kmh"],
            "backlog_vehicles": m["backlog_vehicles"],
            "fuel_liters": m["fuel_liters"],
            "co2_kg": m["co2_kg"],
        },
        "summary_zh": (
            f"在 {elapsed:.0f}s 考核期内累计送达 {m['completed_trips']} 辆车，"
            f"全城平均等待 {m['avg_wait_sec']:.1f}s，拥堵指数 {m['congestion_index']:.2f}，"
            f"综合评分 {score} 分（{'通关成功' if passed else '尚未达标'}）。"
        ),
    }
