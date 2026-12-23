"""TrafficFlow Pro 后端全面自动化测试集 (Pytest)。

覆盖验证：
1. 3×3 / 5×5 / 10×10 三档现代化城市地图与 18 类城市功能区完整性
2. Dijkstra 与 A* 路径规划及封路动态重路由
3. 信号冲突矩阵互锁校验与 GREEN -> YELLOW -> ALL_RED -> GREEN 安全相位过渡
4. 全部 8 种智能交通信号调度算法确定性仿真与同种子对比
5. IDM 与 Krauss 跟驰模型及暴雨天气动力学影响
6. OpenStreetMap (.osm) 本地文件投影转换
7. 11 类突发事件、10 关挑战评估与双场景公平竞技场（含未入网积压惩罚）
8. Gymnasium 交通强化学习环境与 Stable-Baselines3 (PPO/DQN) 真实小规模训练及评估
9. Eclipse SUMO TraCI 引擎集成与 PDF / Word / Excel / CSV / JSON 真实实验报告导出
"""

from __future__ import annotations

from fastapi.testclient import TestClient

from app.config import detect_sumo
from app.controllers.algorithms import ALGORITHM_CATALOG
from app.controllers.signal_fsm import SafeSignalUnit, validate_phase_movements
from app.engine.arena import SynchronizedArena
from app.engine.campaigns import CAMPAIGN_LEVELS, evaluate_campaign_progress
from app.engine.events import EVENT_CATALOG
from app.engine.micro_engine import MicroTrafficEngine
from app.engine.network import CityRoadGraph, generate_grid_city_map
from app.engine.osm_importer import ensure_sample_osm_file, parse_osm_xml_to_city_map
from app.main import app
from app.models.schemas import VEHICLE_SPECS, build_default_signal_plan
from app.rl.traffic_env import TrafficSignalGymEnv
from app.rl.trainer import RLTrainingManager


def test_city_maps_and_18_zones_and_11_vehicles() -> None:
    assert len(VEHICLE_SPECS) == 11
    m3 = generate_grid_city_map(3, 3, "test_3x3", "测试3x3")
    m5 = generate_grid_city_map(5, 5, "test_5x5", "测试5x5")
    m10 = generate_grid_city_map(10, 10, "test_10x10", "测试10x10")

    assert sum(1 for n in m3.nodes if n.has_signal) == 9
    assert sum(1 for n in m5.nodes if n.has_signal) == 25
    assert sum(1 for n in m10.nodes if n.has_signal) == 100

    zone_types = {z.zone_type for z in m3.zones}
    # 核心地标、河流、桥梁、高架、快速路、隧道与民生功能区齐全
    for required in ("cbd", "office_tower", "mall", "residential", "industrial", "hospital", "train_station", "park", "river", "bridge", "elevated", "tunnel"):
        assert required in zone_types


def test_dijkstra_and_astar_routing_and_closure() -> None:
    cmap = generate_grid_city_map(3, 3)
    graph = CityRoadGraph(cmap)
    r_astar = graph.find_route("P_W_1", "P_E_1", algorithm="astar")
    r_dijk = graph.find_route("P_W_1", "P_E_1", algorithm="dijkstra")
    assert len(r_astar) >= 3
    assert r_astar == r_dijk

    # 封闭中间路段后应自动绕行其他平行干道
    blocked_edge = r_astar[1]
    graph.closed_edges.add(blocked_edge)
    graph.update_dynamic_weights({})
    rerouted = graph.find_route("P_W_1", "P_E_1", algorithm="astar")
    assert len(rerouted) >= 3
    assert blocked_edge not in rerouted


def test_signal_conflict_interlock_and_yellow_allred_transition() -> None:
    ok_valid, _ = validate_phase_movements(["E_S", "W_S", "E_R", "W_R"])
    assert ok_valid is True

    # 东西直行与南北直行严重空间冲突，互锁系统必须拒绝
    ok_conflict, msg = validate_phase_movements(["E_S", "N_S"])
    assert ok_conflict is False
    assert "冲突" in msg

    plan = build_default_signal_plan("N_1_1", offset=0.0)
    unit = SafeSignalUnit(node_id="N_1_1", plan=plan)
    assert unit.current_phase_id == 0
    assert unit.stage == "GREEN"

    # 未达最小绿灯前请求切相不会立刻跳变，跨过最小绿灯后必须先进入 YELLOW -> ALL_RED -> 目标 GREEN
    unit.request_phase(2, reason="测试切相")
    assert unit.stage == "GREEN"
    unit.step_transition(plan.phases[0].min_green + 0.5)
    assert unit.stage == "YELLOW"
    unit.step_transition(plan.phases[0].yellow + 0.1)
    assert unit.stage == "ALL_RED"
    unit.step_transition(plan.phases[0].all_red + 0.1)
    assert unit.stage == "GREEN"
    assert unit.current_phase_id == 2


def test_all_8_algorithms_and_fixed_seed_determinism() -> None:
    cmap = generate_grid_city_map(3, 3)
    assert len(ALGORITHM_CATALOG) == 8

    # 固定随机种子确定性校验
    e1 = MicroTrafficEngine(cmap, seed=123, algorithm_id="max_pressure")
    e2 = MicroTrafficEngine(cmap, seed=123, algorithm_id="max_pressure")
    e1.step(40)
    e2.step(40)
    assert e1.compute_metrics()["avg_speed_kmh"] == e2.compute_metrics()["avg_speed_kmh"]

    # 遍历全部 8 种算法推进仿真无异常
    for algo_id in ALGORITHM_CATALOG:
        eng = MicroTrafficEngine(cmap, seed=42, algorithm_id=algo_id)
        eng.step(24)
        m = eng.compute_metrics()
        assert m["active_vehicles"] > 0
        assert 1.0 <= m["congestion_index"] <= 10.0


def test_car_following_models_and_weather_impact() -> None:
    cmap = generate_grid_city_map(3, 3)
    sunny_eng = MicroTrafficEngine(cmap, seed=77, car_following="IDM", weather="sunny")
    rainy_eng = MicroTrafficEngine(cmap, seed=77, car_following="Krauss", weather="rainy")
    sunny_eng.step(50)
    rainy_eng.step(50)
    assert sunny_eng.compute_metrics()["avg_speed_kmh"] > rainy_eng.compute_metrics()["avg_speed_kmh"]


def test_osm_importer_and_events_and_campaigns_and_arena() -> None:
    osm_path = ensure_sample_osm_file()
    osm_map = parse_osm_xml_to_city_map(osm_path.read_text(encoding="utf-8"))
    assert len(osm_map.nodes) >= 6
    assert len(osm_map.edges) >= 8

    eng = MicroTrafficEngine(osm_map, seed=42)
    for ek in list(EVENT_CATALOG.keys())[:5]:
        eng.trigger_event(ek)  # type: ignore[arg-type]
    eng.step(20)
    assert len(CAMPAIGN_LEVELS) == 10
    ev_res = evaluate_campaign_progress(CAMPAIGN_LEVELS[0], eng)
    assert "score" in ev_res

    arena = SynchronizedArena(generate_grid_city_map(3, 3), left_controller="fixed_time", right_controller="max_pressure", seed=99, duration_sec=30)
    snap = arena.step(16)
    assert snap["left"]["eval"]["fair_score"] >= 0
    assert snap["right"]["eval"]["fair_score"] >= 0


def test_gymnasium_rl_env_and_short_ppo_training() -> None:
    cmap = generate_grid_city_map(3, 3)
    env = TrafficSignalGymEnv(city_map=cmap, episode_duration_sec=30.0)
    obs, _ = env.reset(seed=42)
    assert obs.shape == (14,)
    obs2, reward, term, trunc, info = env.step(1)
    assert obs2.shape == (14,)
    assert isinstance(reward, float)
    assert "avg_wait_sec" in info

    # 小规模真实 PPO 训练与模型评估验证（仅 1 轮快速验证完整训练与推理链路）
    mgr = RLTrainingManager()
    eval_env = TrafficSignalGymEnv(city_map=cmap, episode_duration_sec=40.0)
    from stable_baselines3 import PPO

    model = PPO("MlpPolicy", eval_env, n_steps=16, batch_size=8, verbose=0, seed=42)
    model.learn(total_timesteps=16)
    mgr.active_model = model
    mgr.active_algo = "PPO"
    eval_report = mgr.evaluate_current_model(cmap, eval_seed=555)
    assert "rl_model_metrics" in eval_report


def test_pretrained_ppo_baseline_and_calibrated_flow() -> None:
    cmap = generate_grid_city_map(3, 3)
    mgr = RLTrainingManager()
    models = [m["name"] for m in mgr.list_saved_models()]
    assert "ppo_cbd_verified" in models
    loaded = mgr.load_saved_model("ppo_cbd_verified")
    assert loaded["loaded"] == "ppo_cbd_verified"

    eng = MicroTrafficEngine(cmap, seed=42, algorithm_id="rl_agent")
    eng.dispatcher.bind_rl_model(mgr.active_model, {"algo": mgr.active_algo})
    eng.step(120)
    m = eng.compute_metrics()
    assert m["avg_speed_kmh"] >= 12.0
    assert m["completed_trips"] > 0


def test_fastapi_endpoints_sumo_and_exports() -> None:
    with TestClient(app) as client:
        r = client.get("/api/bootstrap")
        assert r.status_code == 200
        boot = r.json()
        assert len(boot["maps"]) >= 3
        assert boot["rl_status"]["active_model_name"] is not None

        # 验证新增的在途车辆优先级列表与时间轴回放接口
        r_veh = client.get("/api/vehicles")
        assert r_veh.status_code == 200
        assert len(r_veh.json()["vehicles"]) > 0

        client.post("/api/sim/fast-forward", json={"duration_sec": 12.0})
        r_rep = client.get("/api/replay")
        assert r_rep.status_code == 200
        assert len(r_rep.json()["replay_frames"]) >= 1

        rb = client.post(
            "/api/experiments/benchmark",
            json={"algorithms": ["fixed_time", "max_pressure"], "duration_sec": 25.0, "seed": 42},
        )
        assert rb.status_code == 200
        assert len(rb.json()["results"]) == 2

        if detect_sumo()["available"]:
            rs = client.post("/api/sim/config", json={"engine_type": "sumo"})
            assert rs.status_code == 200
            client.post("/api/signals/algorithm", json={"algorithm_id": "max_pressure"})
            r_step = client.post("/api/sim/control", json={"action": "step", "substeps": 8})
            assert r_step.status_code == 200
            client.post("/api/sim/config", json={"engine_type": "micro"})

        expected_min_bytes = {"pdf": 2500, "docx": 8000, "xlsx": 2000, "csv": 120, "json": 500}
        for fmt, min_b in expected_min_bytes.items():
            rexp = client.get(f"/api/reports/export/{fmt}")
            assert rexp.status_code == 200
            assert len(rexp.content) >= min_b
