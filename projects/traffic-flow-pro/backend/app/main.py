"""TrafficFlow Pro FastAPI + WebSocket 核心协调与实时流服务器。"""

from __future__ import annotations

import asyncio
import base64
from contextlib import asynccontextmanager
from datetime import datetime, timezone
import json
import time
from typing import Any, Literal

from fastapi import FastAPI, HTTPException, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from pydantic import BaseModel, Field

from .config import MAPS_DIR, PROJECTS_DIR, detect_gpu_and_system, detect_sumo
from .controllers.algorithms import ALGORITHM_CATALOG
from .controllers.signal_fsm import get_conflict_matrix_dict
from .database import (
    CampaignScoreRecord,
    ExperimentRecord,
    ProjectRecord,
    SignalPresetRecord,
    get_session,
    init_db,
    serialize_experiment,
)
from .engine.arena import SynchronizedArena
from .engine.campaigns import CAMPAIGN_LEVELS, evaluate_campaign_progress
from .engine.events import EVENT_CATALOG, EventKind
from .engine.micro_engine import MicroTrafficEngine
from .engine.network import ensure_default_maps
from .engine.osm_importer import ensure_sample_osm_file, parse_osm_xml_to_city_map
from .engine.sumo_bridge import SumoTrafficEngine
from .models.schemas import VEHICLE_SPECS, CityMap, SignalPlanConfig, WeatherKind
from .reports.exporter import (
    export_csv_bytes,
    export_excel_bytes,
    export_pdf_bytes,
    export_project_json_bytes,
    export_word_bytes,
)
from .rl.trainer import RLAlgoName, RLTrainingManager


class SimulationRuntimeCoordinator:
    """单例管理当前主仿真世界、竞技场双世界、关卡考核状态、强化学习训练器与 WebSocket 广播。"""

    def __init__(self) -> None:
        init_db()
        self.maps: dict[str, CityMap] = ensure_default_maps()
        ensure_sample_osm_file()
        self._load_extra_maps()

        default_map = self.maps["city_3x3_cbd"]
        self.engine: MicroTrafficEngine | SumoTrafficEngine = MicroTrafficEngine(
            city_map=default_map,
            seed=42,
            car_following="IDM",
            routing_algo="astar",
            algorithm_id="queue_adaptive",
            time_of_day_hours=8.25,
            weather="sunny",
            demand_scale=1.05,
        )
        # 预先推进 20 步让路口形成自然的初始运动与排队态势
        self.engine.step(20)

        self.running: bool = True
        self.speed_multiplier: float = 1.0
        self.active_campaign: dict[str, Any] | None = None
        self.arena: SynchronizedArena | None = None
        self.arena_running: bool = False
        self.benchmark_comparisons: list[dict[str, Any]] = []

        self.rl_manager = RLTrainingManager()
        self.rl_manager.set_model_ready_hook(self._on_rl_model_updated)
        try:
            if (self.rl_manager.list_saved_models()):
                preferred = next(
                    (m["name"] for m in self.rl_manager.list_saved_models() if "verified" in m["name"]),
                    self.rl_manager.list_saved_models()[0]["name"],
                )
                self.rl_manager.load_saved_model(preferred)
        except Exception:
            pass

        self.ws_clients: set[WebSocket] = set()
        self.ws_ready_ts: dict[WebSocket, float] = {}
        self._loop_task: asyncio.Task[Any] | None = None
        self._autosave_counter = 0
        self._ensure_sample_project()

    def _load_extra_maps(self) -> None:
        for fp in sorted(MAPS_DIR.glob("*.json")):
            if fp.stem in self.maps:
                continue
            try:
                cmap = CityMap.model_validate_json(fp.read_text(encoding="utf-8"))
                self.maps[cmap.id] = cmap
            except Exception:
                pass

    def _ensure_sample_project(self) -> None:
        sample_proj = PROJECTS_DIR / "greenwave_experiment.json"
        if not sample_proj.exists():
            payload = {
                "name": "世纪大道干线绿波与自适应对比示范项目",
                "description": "预置 3×3 核心金融示范城早高峰场景，用于快速体验干线绿波协调与多算法实验报告导出。",
                "map_id": "city_3x3_cbd",
                "algorithm": "green_wave",
                "car_following": "IDM",
                "routing_algo": "astar",
                "weather": "sunny",
                "time_of_day": 8.3,
                "demand_scale": 1.15,
                "seed": 42,
            }
            sample_proj.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    def _on_rl_model_updated(self, sb3_model: Any, meta: dict[str, Any]) -> None:
        self.engine.dispatcher.bind_rl_model(sb3_model, meta)

    def switch_engine_or_map(
        self,
        city_map: CityMap | None = None,
        engine_type: Literal["micro", "sumo"] | None = None,
        seed: int | None = None,
        car_following: Literal["IDM", "Krauss"] | None = None,
        routing_algo: Literal["astar", "dijkstra"] | None = None,
        algorithm_id: str | None = None,
        time_of_day: float | None = None,
        weather: WeatherKind | None = None,
        demand_scale: float | None = None,
    ) -> None:
        cmap = city_map or self.engine.city_map
        etype = engine_type or self.engine.engine_name
        sd = seed if seed is not None else self.engine.seed
        cf = car_following or self.engine.car_following
        rt = routing_algo or self.engine.routing_algo
        algo = algorithm_id or self.engine.dispatcher.algorithm_id
        tod = time_of_day if time_of_day is not None else self.engine.time_of_day
        wth = weather or self.engine.weather
        dsc = demand_scale if demand_scale is not None else self.engine.demand_scale

        if isinstance(self.engine, SumoTrafficEngine):
            self.engine.close()

        if etype == "sumo":
            self.engine = SumoTrafficEngine(
                city_map=cmap,
                seed=sd,
                car_following=cf,
                routing_algo=rt,
                algorithm_id=algo,
                time_of_day_hours=tod,
                weather=wth,
                demand_scale=dsc,
            )
        else:
            self.engine = MicroTrafficEngine(
                city_map=cmap,
                seed=sd,
                car_following=cf,
                routing_algo=rt,
                algorithm_id=algo,
                time_of_day_hours=tod,
                weather=wth,
                demand_scale=dsc,
            )
        if self.rl_manager.active_model is not None:
            self.engine.dispatcher.bind_rl_model(
                self.rl_manager.active_model, {"algo": self.rl_manager.active_algo}
            )
        self.engine.step(12)

    async def background_tick_loop(self) -> None:
        """10Hz 稳定异步物理推进与防积压 WebSocket 广播主循环。"""
        tick_wall = 0.10  # 10 ticks/sec，兼顾 60FPS 前端插值与低带宽零积压
        sim_accum = 0.0
        hw_cache = detect_gpu_and_system()
        hw_timer = 0.0

        while True:
            loop_t0 = time.perf_counter()
            try:
                if self.running:
                    sim_accum += tick_wall * self.speed_multiplier
                    substeps = int(sim_accum / self.engine.dt)
                    if substeps > 0:
                        substeps = min(substeps, 16)
                        sim_accum -= substeps * self.engine.dt
                        self.engine.step(substeps)
                        self._autosave_counter += substeps

                    # 关卡自动结案检测
                    if self.active_campaign is not None and isinstance(self.engine, MicroTrafficEngine):
                        ev = evaluate_campaign_progress(self.active_campaign, self.engine)
                        if ev["finished"]:
                            self._persist_campaign_result(ev)
                            self.running = False

                if self.arena is not None and self.arena_running and not self.arena.finished:
                    self.arena.step(substeps=max(1, int(round(self.speed_multiplier))))
                    if self.arena.finished:
                        self.arena_running = False

                # 每 3 秒刷新一次系统 CPU/RAM/GPU 硬件状态缓存与定期自动保存
                hw_timer += tick_wall
                if hw_timer >= 3.0:
                    hw_timer = 0.0
                    hw_cache = detect_gpu_and_system()
                    if self._autosave_counter >= 240:
                        self._autosave_counter = 0
                        self._perform_autosave()

                if self.ws_clients:
                    now_mono = time.monotonic()
                    ready_Targets = [
                        ws
                        for ws in list(self.ws_clients)
                        if (now_mono - self.ws_ready_ts.get(ws, 0.0)) >= 0.0
                    ]
                    if ready_Targets:
                        frame_payload: dict[str, Any] = {
                            "type": "sim_frame",
                            "server_ts_ms": int(time.time() * 1000),
                            "running": self.running,
                            "speed": self.speed_multiplier,
                            "world": self.engine.snapshot(include_entities=True),
                            "hardware": hw_cache,
                        }
                        if self.active_campaign and isinstance(self.engine, MicroTrafficEngine):
                            frame_payload["campaign"] = evaluate_campaign_progress(self.active_campaign, self.engine)
                        if self.arena is not None:
                            frame_payload["arena"] = self.arena.snapshot()
                        if self.rl_manager.status in ("running", "paused"):
                            frame_payload["rl_live"] = self.rl_manager.get_status()

                        msg_text = json.dumps(frame_payload, ensure_ascii=False)
                        stale: list[WebSocket] = []
                        for ws in ready_Targets:
                            try:
                                # 发送一帧后等待客户端渲染完成回传 ack（最多等 1.2s 保底续推），彻底根除 TCP 队列积压
                                self.ws_ready_ts[ws] = now_mono + 1.2
                                await asyncio.wait_for(ws.send_text(msg_text), timeout=0.25)
                            except asyncio.TimeoutError:
                                pass
                            except Exception:
                                stale.append(ws)
                        for ws in stale:
                            self.ws_clients.discard(ws)
                            self.ws_ready_ts.pop(ws, None)

            except Exception as exc:
                self.engine.log_event("ERROR", f"仿真循环异常已捕获恢复: {exc}")

            elapsed = time.perf_counter() - loop_t0
            await asyncio.sleep(max(0.02, tick_wall - elapsed))

    def _perform_autosave(self) -> None:
        try:
            with get_session() as db:
                bundle = self.export_project_bundle("自动保存快照 (Autosave)")
                existing = db.query(ProjectRecord).filter(ProjectRecord.is_autosave == 1).first()
                if existing:
                    existing.map_id = self.engine.city_map.id
                    existing.algorithm = self.engine.dispatcher.algorithm_id
                    existing.payload_json = json.dumps(bundle, ensure_ascii=False)
                    existing.updated_at = datetime.now(timezone.utc)
                else:
                    db.add(
                        ProjectRecord(
                            name="自动保存快照 (Autosave)",
                            description="系统运行期间自动保存的最新工程状态",
                            map_id=self.engine.city_map.id,
                            algorithm=self.engine.dispatcher.algorithm_id,
                            payload_json=json.dumps(bundle, ensure_ascii=False),
                            is_autosave=1,
                        )
                    )
                db.commit()
        except Exception:
            pass

    def _persist_campaign_result(self, evaluation: dict[str, Any]) -> None:
        try:
            with get_session() as db:
                lid = int(evaluation["level_id"])
                rec = db.query(CampaignScoreRecord).filter(CampaignScoreRecord.level_id == lid).first()
                if rec is None:
                    db.add(
                        CampaignScoreRecord(
                            level_id=lid,
                            best_score=float(evaluation["score"]),
                            stars=int(evaluation["stars"]),
                            passed=1 if evaluation["passed"] else 0,
                            report_json=json.dumps(evaluation, ensure_ascii=False),
                        )
                    )
                elif float(evaluation["score"]) >= rec.best_score:
                    rec.best_score = float(evaluation["score"])
                    rec.stars = max(rec.stars, int(evaluation["stars"]))
                    rec.passed = max(rec.passed, 1 if evaluation["passed"] else 0)
                    rec.report_json = json.dumps(evaluation, ensure_ascii=False)
                    rec.updated_at = datetime.now(timezone.utc)
                db.commit()
        except Exception:
            pass

    def export_project_bundle(self, name: str, description: str = "") -> dict[str, Any]:
        return {
            "name": name,
            "description": description,
            "saved_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
            "map": self.engine.city_map.model_dump(),
            "config": {
                "engine": self.engine.engine_name,
                "car_following": self.engine.car_following,
                "routing_algo": self.engine.routing_algo,
                "algorithm": self.engine.dispatcher.algorithm_id,
                "algorithm_params": self.engine.dispatcher.params,
                "seed": self.engine.seed,
                "time_of_day": self.engine.time_of_day,
                "weather": self.engine.weather,
                "demand_scale": self.engine.demand_scale,
            },
            "metrics_summary": self.engine.compute_metrics(),
            "metrics_history": list(self.engine.metrics_history),
            "replay_frames": list(self.engine.replay_frames),
            "benchmark_comparisons": self.benchmark_comparisons,
        }


coordinator = SimulationRuntimeCoordinator()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    coordinator._loop_task = asyncio.create_task(coordinator.background_tick_loop())
    try:
        yield
    finally:
        if coordinator._loop_task:
            coordinator._loop_task.cancel()
        if isinstance(coordinator.engine, SumoTrafficEngine):
            coordinator.engine.close()


app = FastAPI(
    title="TrafficFlow Pro API",
    description="智慧城市交通仿真与智能调度系统后端核心服务",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# =============================================================================
# 请求数据体 Schema
# =============================================================================
class SimControlReq(BaseModel):
    action: Literal["play", "pause", "step", "reset"]
    speed: float | None = None
    seed: int | None = None
    substeps: int = 4


class FastForwardReq(BaseModel):
    duration_sec: float = Field(default=60.0, ge=5.0, le=600.0)


class SimConfigReq(BaseModel):
    engine_type: Literal["micro", "sumo"] | None = None
    car_following: Literal["IDM", "Krauss"] | None = None
    routing_algo: Literal["astar", "dijkstra"] | None = None
    weather: WeatherKind | None = None
    time_of_day: float | None = Field(default=None, ge=0.0, le=24.0)
    demand_scale: float | None = Field(default=None, ge=0.2, le=3.0)
    speed: float | None = Field(default=None, ge=0.25, le=20.0)


class AlgorithmSwitchReq(BaseModel):
    algorithm_id: str
    params: dict[str, Any] | None = None


class CopyPlanReq(BaseModel):
    source_node_id: str
    target_node_ids: list[str] = Field(default_factory=list)


class SignalPresetReq(BaseModel):
    name: str
    plan: SignalPlanConfig


class SelectMapReq(BaseModel):
    map_id: str


class OsmImportReq(BaseModel):
    osm_xml: str = ""
    map_name: str = "OSM 导入真实路网"
    use_sample: bool = False


class TriggerEventReq(BaseModel):
    kind: EventKind


class BenchmarkReq(BaseModel):
    algorithms: list[str] = Field(default_factory=lambda: ["fixed_time", "actuated", "queue_adaptive", "max_pressure"])
    duration_sec: float = Field(default=75.0, ge=20.0, le=300.0)
    seed: int = 42


class ArenaStartReq(BaseModel):
    left_controller: str = "manual"
    right_controller: str = "max_pressure"
    seed: int = 2026
    duration_sec: float = Field(default=120.0, ge=30.0, le=360.0)
    weather: WeatherKind = "sunny"
    demand_scale: float = 1.25


class ArenaControlReq(BaseModel):
    action: Literal["play", "pause", "step", "stop"]
    node_id: str | None = None
    phase_id: int | None = None
    event_kind: EventKind | None = None


class RLTrainReq(BaseModel):
    algo: RLAlgoName = "PPO"
    learning_rate: float = 3e-4
    episodes: int = Field(default=6, ge=1, le=80)
    episode_duration_sec: float = Field(default=100.0, ge=40.0, le=300.0)
    demand_scale: float = 1.15
    reward_weights: dict[str, float] | None = None
    resume_existing: bool = False


class RLModelNameReq(BaseModel):
    name: str


class SaveProjectReq(BaseModel):
    name: str
    description: str = ""


# =============================================================================
# REST API 路由
# =============================================================================
@app.get("/api/health")
def health_check() -> dict[str, Any]:
    return {
        "status": "ok",
        "service": "TrafficFlow Pro Backend",
        "sumo": detect_sumo(),
        "hardware": detect_gpu_and_system(),
    }


@app.get("/api/bootstrap")
def get_bootstrap() -> dict[str, Any]:
    with get_session() as db:
        best_scores = {
            r.level_id: {"best_score": r.best_score, "stars": r.stars, "passed": bool(r.passed)}
            for r in db.query(CampaignScoreRecord).all()
        }
        presets = [
            {"id": p.id, "name": p.name, "plan": json.loads(p.plan_json)}
            for p in db.query(SignalPresetRecord).order_by(SignalPresetRecord.id.desc()).limit(20).all()
        ]
        experiments = [
            serialize_experiment(e)
            for e in db.query(ExperimentRecord).order_by(ExperimentRecord.id.desc()).limit(20).all()
        ]
        projects = [
            {
                "id": pr.id,
                "name": pr.name,
                "description": pr.description,
                "map_id": pr.map_id,
                "algorithm": pr.algorithm,
                "is_autosave": bool(pr.is_autosave),
                "updated_at": pr.updated_at.isoformat() if pr.updated_at else "",
            }
            for pr in db.query(ProjectRecord).order_by(ProjectRecord.updated_at.desc()).limit(20).all()
        ]

    campaigns_with_scores = []
    for lv in CAMPAIGN_LEVELS:
        item = dict(lv)
        item["best_record"] = best_scores.get(lv["level_id"])
        campaigns_with_scores.append(item)

    return {
        "running": coordinator.running,
        "speed": coordinator.speed_multiplier,
        "sumo": detect_sumo(),
        "hardware": detect_gpu_and_system(),
        "maps": [
            {
                "id": m.id,
                "name": m.name,
                "description": m.description,
                "grid_label": m.grid_label,
                "node_count": len(m.nodes),
                "edge_count": len(m.edges),
                "zone_count": len(m.zones),
            }
            for m in coordinator.maps.values()
        ],
        "active_map": coordinator.engine.city_map.model_dump(),
        "vehicle_specs": {k: v.model_dump() for k, v in VEHICLE_SPECS.items()},
        "conflict_matrix": get_conflict_matrix_dict(),
        "algorithms": ALGORITHM_CATALOG,
        "events_catalog": EVENT_CATALOG,
        "campaigns": campaigns_with_scores,
        "signal_presets": presets,
        "experiments": experiments,
        "projects": projects,
        "benchmark_comparisons": coordinator.benchmark_comparisons,
        "rl_status": coordinator.rl_manager.get_status(),
        "world": coordinator.engine.snapshot(include_entities=True),
        "metrics_history": list(coordinator.engine.metrics_history),
    }


@app.post("/api/sim/control")
def control_simulation(req: SimControlReq) -> dict[str, Any]:
    if req.speed is not None:
        coordinator.speed_multiplier = max(0.25, min(20.0, req.speed))

    if req.action == "play":
        coordinator.running = True
    elif req.action == "pause":
        coordinator.running = False
    elif req.action == "step":
        coordinator.running = False
        coordinator.engine.step(max(1, req.substeps))
    elif req.action == "reset":
        coordinator.active_campaign = None
        coordinator.switch_engine_or_map(seed=req.seed if req.seed is not None else coordinator.engine.seed)

    return {
        "running": coordinator.running,
        "speed": coordinator.speed_multiplier,
        "world": coordinator.engine.snapshot(include_entities=True),
    }


@app.post("/api/sim/fast-forward")
def fast_forward_headless(req: FastForwardReq) -> dict[str, Any]:
    """高速无渲染仿真推进：在后台一次性执行数百个物理步并记录完整实验曲线。"""
    t0 = time.perf_counter()
    steps = max(1, int(round(req.duration_sec / coordinator.engine.dt)))
    coordinator.engine.step(steps)
    wall_ms = round((time.perf_counter() - t0) * 1000.0, 2)
    coordinator.engine.log_event(
        "INFO", f"完成高速无渲染仿真推进 +{req.duration_sec:.0f}s（耗时 {wall_ms} ms）"
    )
    return {
        "wall_ms": wall_ms,
        "sim_advanced_sec": req.duration_sec,
        "world": coordinator.engine.snapshot(include_entities=True),
        "metrics_history": list(coordinator.engine.metrics_history),
    }


@app.post("/api/sim/config")
def update_sim_config(req: SimConfigReq) -> dict[str, Any]:
    if req.speed is not None:
        coordinator.speed_multiplier = req.speed

    if req.engine_type and req.engine_type != coordinator.engine.engine_name:
        try:
            coordinator.switch_engine_or_map(
                engine_type=req.engine_type,
                car_following=req.car_following,
                routing_algo=req.routing_algo,
                weather=req.weather,
                time_of_day=req.time_of_day,
                demand_scale=req.demand_scale,
            )
        except Exception as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    else:
        if req.car_following:
            coordinator.engine.car_following = req.car_following
        if req.routing_algo:
            coordinator.engine.routing_algo = req.routing_algo
        if req.weather:
            coordinator.engine.weather = req.weather
        if req.time_of_day is not None:
            coordinator.engine.time_of_day = req.time_of_day % 24.0
        if req.demand_scale is not None:
            coordinator.engine.demand_scale = req.demand_scale

    return {
        "speed": coordinator.speed_multiplier,
        "world": coordinator.engine.snapshot(include_entities=True),
    }


@app.post("/api/signals/algorithm")
def switch_signal_algorithm(req: AlgorithmSwitchReq) -> dict[str, Any]:
    if req.algorithm_id not in ALGORITHM_CATALOG:
        raise HTTPException(status_code=400, detail=f"未知的控制算法: {req.algorithm_id}")
    # 若之前有手动锁定的路口，切换智能算法时统一切回自动智能调度并走安全黄灯过渡
    for unit in coordinator.engine.signals.values():
        unit.plan.mode = "auto"
        unit.plan.manual_target_phase = None
    coordinator.engine.dispatcher.set_algorithm(req.algorithm_id, req.params)
    coordinator.engine.log_event(
        "INFO", f"信号调度算法已平滑切换至：{ALGORITHM_CATALOG[req.algorithm_id]['name_zh']}"
    )
    return {
        "algorithm": req.algorithm_id,
        "params": coordinator.engine.dispatcher.params,
        "signals": {k: u.serialize() for k, u in coordinator.engine.signals.items()},
    }


@app.post("/api/signals/plan/{node_id}")
def update_node_signal_plan(node_id: str, plan: SignalPlanConfig) -> dict[str, Any]:
    plan.node_id = node_id
    ok, msg = coordinator.engine.update_signal_plan(node_id, plan)
    if not ok:
        raise HTTPException(status_code=400, detail=msg)
    coordinator.engine.log_event("INFO", f"路口 {node_id} 信号配时已安全更新 ({msg})")
    return {
        "message": msg,
        "signal": coordinator.engine.signals[node_id].serialize(),
        "plan": coordinator.engine.signals[node_id].plan.model_dump(),
    }


@app.post("/api/signals/copy")
def copy_signal_plan(req: CopyPlanReq) -> dict[str, Any]:
    if req.source_node_id not in coordinator.engine.signals:
        raise HTTPException(status_code=404, detail="源路口不存在")
    src_plan = coordinator.engine.signals[req.source_node_id].plan
    targets = req.target_node_ids or [nid for nid in coordinator.engine.signals if nid != req.source_node_id]
    updated = 0
    for tid in targets:
        if tid in coordinator.engine.signals:
            cloned = src_plan.model_copy(deep=True)
            cloned.node_id = tid
            ok, _ = coordinator.engine.update_signal_plan(tid, cloned)
            if ok:
                updated += 1
    return {"copied_count": updated}


@app.post("/api/signals/presets")
def save_signal_preset(req: SignalPresetReq) -> dict[str, Any]:
    with get_session() as db:
        rec = SignalPresetRecord(name=req.name, plan_json=json.dumps(req.plan.model_dump(), ensure_ascii=False))
        db.add(rec)
        db.commit()
        db.refresh(rec)
        return {"id": rec.id, "name": rec.name, "plan": req.plan.model_dump()}


@app.get("/api/vehicles")
def list_active_vehicles(limit: int = 16) -> dict[str, Any]:
    """返回当前在途车辆精简列表（特种急救/公交/货运车辆优先排序，方便前端一键锁定追踪）。"""
    eng = coordinator.engine
    rows: list[dict[str, Any]] = []
    if isinstance(eng, MicroTrafficEngine):
        vehs = list(eng.vehicles.values())
        vehs.sort(
            key=lambda v: (
                0 if v.spec.is_emergency else (1 if v.spec.kind in ("bus", "heavy_truck") else 2),
                -v.wait_time,
                v.id,
            )
        )
        for v in vehs[: max(1, min(60, limit))]:
            rows.append(
                {
                    "id": v.id,
                    "kind": v.spec.kind,
                    "label_zh": v.spec.label_zh,
                    "is_emergency": v.spec.is_emergency,
                    "speed_kmh": round(v.speed * 3.6, 1),
                    "wait_time_sec": round(v.wait_time, 1),
                    "edge_id": v.edge_id,
                    "dest_node": v.dest_node,
                }
            )
    else:
        snap = eng.snapshot(include_entities=True)
        for raw_v in snap.get("vehicles", [])[: max(1, min(60, limit))]:
            k = str(raw_v.get("k", "sedan"))
            spec = VEHICLE_SPECS.get(k, VEHICLE_SPECS["sedan"])
            rows.append(
                {
                    "id": raw_v.get("id", ""),
                    "kind": k,
                    "label_zh": spec.label_zh,
                    "is_emergency": spec.is_emergency,
                    "speed_kmh": round(float(raw_v.get("v", 0.0)) * 3.6, 1),
                    "wait_time_sec": 0.0,
                    "edge_id": "",
                    "dest_node": "",
                }
            )
    return {"total_active": len(eng.vehicles) if isinstance(eng, MicroTrafficEngine) else len(rows), "vehicles": rows}


@app.get("/api/vehicles/{vehicle_id}")
def get_vehicle_info(vehicle_id: str) -> dict[str, Any]:
    detail = coordinator.engine.get_vehicle_detail(vehicle_id)
    if not detail:
        raise HTTPException(status_code=404, detail="该车辆已完成行程驶离路网或不存在")
    return detail


@app.get("/api/replay")
def get_simulation_replay_and_history() -> dict[str, Any]:
    """返回内存录制的仿真时间轴关键帧序列以及 SQLite 持久化的历史实验与项目列表。"""
    with get_session() as db:
        experiments = [
            serialize_experiment(e)
            for e in db.query(ExperimentRecord).order_by(ExperimentRecord.id.desc()).limit(25).all()
        ]
        projects = [
            {
                "id": pr.id,
                "name": pr.name,
                "description": pr.description,
                "map_id": pr.map_id,
                "algorithm": pr.algorithm,
                "is_autosave": bool(pr.is_autosave),
                "updated_at": pr.updated_at.isoformat() if pr.updated_at else "",
            }
            for pr in db.query(ProjectRecord).order_by(ProjectRecord.updated_at.desc()).limit(20).all()
        ]
    replay_frames = list(getattr(coordinator.engine, "replay_frames", []))
    return {
        "replay_frames": replay_frames,
        "experiments": experiments,
        "projects": projects,
    }


@app.post("/api/maps/select")
def select_city_map(req: SelectMapReq) -> dict[str, Any]:
    if req.map_id not in coordinator.maps:
        raise HTTPException(status_code=404, detail=f"未找到地图: {req.map_id}")
    coordinator.active_campaign = None
    coordinator.switch_engine_or_map(city_map=coordinator.maps[req.map_id], engine_type="micro")
    return {
        "active_map": coordinator.engine.city_map.model_dump(),
        "world": coordinator.engine.snapshot(include_entities=True),
    }


@app.post("/api/maps/save")
def save_and_activate_custom_map(city_map: CityMap) -> dict[str, Any]:
    if len(city_map.nodes) < 2 or len(city_map.edges) < 1:
        raise HTTPException(status_code=400, detail="地图至少需要包含 2 个节点与 1 条道路。")
    safe_id = "".join(ch for ch in city_map.id if ch.isalnum() or ch in ("_", "-")) or "custom_city"
    city_map.id = safe_id
    out_path = MAPS_DIR / f"{safe_id}.json"
    out_path.write_text(json.dumps(city_map.model_dump(), ensure_ascii=False, indent=2), encoding="utf-8")
    coordinator.maps[safe_id] = city_map
    coordinator.switch_engine_or_map(city_map=city_map, engine_type="micro")
    return {
        "saved_path": str(out_path.name),
        "active_map": coordinator.engine.city_map.model_dump(),
        "maps": [
            {"id": m.id, "name": m.name, "description": m.description, "grid_label": m.grid_label, "node_count": len(m.nodes), "edge_count": len(m.edges), "zone_count": len(m.zones)}
            for m in coordinator.maps.values()
        ],
        "world": coordinator.engine.snapshot(include_entities=True),
    }


@app.post("/api/maps/import-osm")
def import_osm_map(req: OsmImportReq) -> dict[str, Any]:
    try:
        if req.use_sample or not req.osm_xml.strip():
            osm_path = ensure_sample_osm_file()
            xml_str = osm_path.read_text(encoding="utf-8")
            mname = req.map_name if req.map_name != "OSM 导入真实路网" else "OSM 示范中心街区路网"
        else:
            xml_str = req.osm_xml
            mname = req.map_name

        cmap = parse_osm_xml_to_city_map(xml_str, map_name=mname)
        cmap.id = f"osm_{int(time.time()) % 100000}"
        (MAPS_DIR / f"{cmap.id}.json").write_text(
            json.dumps(cmap.model_dump(), ensure_ascii=False, indent=2), encoding="utf-8"
        )
        coordinator.maps[cmap.id] = cmap
        coordinator.switch_engine_or_map(city_map=cmap, engine_type="micro")
        return {
            "active_map": coordinator.engine.city_map.model_dump(),
            "maps": [
                {"id": m.id, "name": m.name, "description": m.description, "grid_label": m.grid_label, "node_count": len(m.nodes), "edge_count": len(m.edges), "zone_count": len(m.zones)}
                for m in coordinator.maps.values()
            ],
            "world": coordinator.engine.snapshot(include_entities=True),
        }
    except Exception as exc:
        raise HTTPException(status_code=400, detail=f"OSM 路网解析失败：{exc}") from exc


@app.post("/api/events/trigger")
def trigger_traffic_event(req: TriggerEventReq) -> dict[str, Any]:
    ev = coordinator.engine.trigger_event(req.kind)
    return {"event": ev, "world": coordinator.engine.snapshot(include_entities=True)}


@app.post("/api/campaigns/start/{level_id}")
def start_campaign_level(level_id: int) -> dict[str, Any]:
    lv = next((x for x in CAMPAIGN_LEVELS if x["level_id"] == level_id), None)
    if not lv:
        raise HTTPException(status_code=404, detail="未找到指定关卡")
    cmap = coordinator.maps.get(lv["map_id"], coordinator.maps["city_3x3_cbd"])
    coordinator.switch_engine_or_map(
        city_map=cmap,
        engine_type="micro",
        seed=100 + level_id * 7,
        algorithm_id=lv["initial_algorithm"],
        time_of_day=lv["time_of_day"],
        weather=lv["weather"],
        demand_scale=lv["demand_scale"],
    )
    for ek in lv["initial_events"]:
        coordinator.engine.trigger_event(ek)
    coordinator.active_campaign = lv
    coordinator.running = True
    assert isinstance(coordinator.engine, MicroTrafficEngine)
    return {
        "level": lv,
        "active_map": coordinator.engine.city_map.model_dump(),
        "campaign": evaluate_campaign_progress(lv, coordinator.engine),
        "world": coordinator.engine.snapshot(include_entities=True),
    }


@app.post("/api/campaigns/stop")
def stop_campaign() -> dict[str, Any]:
    report = None
    if coordinator.active_campaign and isinstance(coordinator.engine, MicroTrafficEngine):
        report = evaluate_campaign_progress(coordinator.active_campaign, coordinator.engine)
        coordinator._persist_campaign_result(report)
    coordinator.active_campaign = None
    return {"report": report}


@app.post("/api/arena/start")
def start_arena_match(req: ArenaStartReq) -> dict[str, Any]:
    coordinator.arena = SynchronizedArena(
        city_map=coordinator.engine.city_map,
        left_controller=req.left_controller,
        right_controller=req.right_controller,
        seed=req.seed,
        duration_sec=req.duration_sec,
        weather=req.weather,
        demand_scale=req.demand_scale,
        rl_model=coordinator.rl_manager.active_model,
        rl_meta={"algo": coordinator.rl_manager.active_algo},
    )
    coordinator.arena_running = True
    return coordinator.arena.snapshot()


@app.post("/api/arena/control")
def control_arena_match(req: ArenaControlReq) -> dict[str, Any]:
    if coordinator.arena is None:
        raise HTTPException(status_code=400, detail="当前未启动竞技场对决")
    if req.action == "play":
        coordinator.arena_running = True
    elif req.action == "pause":
        coordinator.arena_running = False
    elif req.action == "step":
        coordinator.arena_running = False
        coordinator.arena.step(substeps=4)
    elif req.action == "stop":
        coordinator.arena_running = False
        snap = coordinator.arena.snapshot()
        coordinator.arena = None
        return {"stopped": True, "final_report": snap}

    if req.node_id is not None and req.phase_id is not None:
        coordinator.arena.update_left_manual_phase(req.node_id, req.phase_id)
    if req.event_kind is not None:
        coordinator.arena.trigger_synced_event(req.event_kind)

    return coordinator.arena.snapshot()


@app.post("/api/experiments/benchmark")
def run_multi_algorithm_benchmark(req: BenchmarkReq) -> dict[str, Any]:
    """在完全一致的地图、初始车流、OD需求与随机种子下真实执行多个控制算法并持久化实验结果。"""
    cmap = coordinator.engine.city_map
    substeps = max(20, int(round(req.duration_sec / 0.25)))
    results: list[dict[str, Any]] = []

    with get_session() as db:
        for algo_id in req.algorithms:
            if algo_id not in ALGORITHM_CATALOG:
                continue
            sim = MicroTrafficEngine(
                city_map=cmap,
                seed=req.seed,
                car_following=coordinator.engine.car_following,
                routing_algo=coordinator.engine.routing_algo,
                algorithm_id=algo_id,
                time_of_day_hours=coordinator.engine.time_of_day,
                weather=coordinator.engine.weather,
                demand_scale=coordinator.engine.demand_scale,
            )
            if coordinator.rl_manager.active_model is not None:
                sim.dispatcher.bind_rl_model(
                    coordinator.rl_manager.active_model, {"algo": coordinator.rl_manager.active_algo}
                )
            sim.step(substeps)
            m = sim.compute_metrics()
            fair = SynchronizedArena.compute_fair_arena_score(sim)
            item = {
                "algorithm": algo_id,
                "algorithm_zh": ALGORITHM_CATALOG[algo_id]["name_zh"],
                "seed": req.seed,
                "duration_sec": req.duration_sec,
                "completed_trips": m["completed_trips"],
                "avg_speed_kmh": m["avg_speed_kmh"],
                "avg_wait_sec": m["avg_wait_sec"],
                "avg_travel_sec": m["avg_travel_sec"],
                "queue_length": m["queue_length"],
                "congestion_index": m["congestion_index"],
                "fuel_liters": m["fuel_liters"],
                "co2_kg": m["co2_kg"],
                "fair_score": fair["fair_score"],
            }
            results.append(item)

            exp_rec = ExperimentRecord(
                title=f"同种子对比实验 - {ALGORITHM_CATALOG[algo_id]['name_zh']}",
                map_name=cmap.name,
                engine_type="micro",
                car_following_model=sim.car_following,
                algorithm=algo_id,
                seed=req.seed,
                duration_sim_sec=req.duration_sec,
                completed_trips=m["completed_trips"],
                avg_speed_kmh=m["avg_speed_kmh"],
                avg_wait_sec=m["avg_wait_sec"],
                avg_travel_sec=m["avg_travel_sec"],
                congestion_index=m["congestion_index"],
                total_fuel_liters=m["fuel_liters"],
                total_co2_kg=m["co2_kg"],
                metrics_series_json=json.dumps(list(sim.metrics_history), ensure_ascii=False),
                params_json=json.dumps(sim.dispatcher.params, ensure_ascii=False),
            )
            db.add(exp_rec)
        db.commit()

    coordinator.benchmark_comparisons = results
    return {"seed": req.seed, "duration_sec": req.duration_sec, "results": results}


# =============================================================================
# 强化学习训练中心 API
# =============================================================================
@app.get("/api/rl/status")
def get_rl_training_status() -> dict[str, Any]:
    return coordinator.rl_manager.get_status()


@app.post("/api/rl/start")
def start_rl_training(req: RLTrainReq) -> dict[str, Any]:
    try:
        return coordinator.rl_manager.start_training(
            city_map=coordinator.engine.city_map,
            algo=req.algo,
            learning_rate=req.learning_rate,
            episodes=req.episodes,
            episode_duration_sec=req.episode_duration_sec,
            demand_scale=req.demand_scale,
            reward_weights=req.reward_weights,
            resume_existing=req.resume_existing,
        )
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/rl/pause")
def pause_rl_training() -> dict[str, Any]:
    return coordinator.rl_manager.pause()


@app.post("/api/rl/resume")
def resume_rl_training() -> dict[str, Any]:
    return coordinator.rl_manager.resume()


@app.post("/api/rl/stop")
def stop_rl_training() -> dict[str, Any]:
    return coordinator.rl_manager.stop()


@app.post("/api/rl/save")
def save_rl_model(req: RLModelNameReq) -> dict[str, Any]:
    try:
        return coordinator.rl_manager.save_named_model(req.name)
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/rl/load")
def load_rl_model(req: RLModelNameReq) -> dict[str, Any]:
    try:
        return coordinator.rl_manager.load_saved_model(req.name)
    except Exception as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.post("/api/rl/evaluate")
def evaluate_rl_model() -> dict[str, Any]:
    try:
        res = coordinator.rl_manager.evaluate_current_model(coordinator.engine.city_map, eval_seed=8888)
        coordinator.rl_manager.last_evaluation = res
        return res
    except Exception as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# =============================================================================
# 项目存档与多格式实验报告导出 API
# =============================================================================
@app.post("/api/projects/save")
def save_project_record(req: SaveProjectReq) -> dict[str, Any]:
    bundle = coordinator.export_project_bundle(req.name, req.description)
    with get_session() as db:
        rec = ProjectRecord(
            name=req.name,
            description=req.description,
            map_id=coordinator.engine.city_map.id,
            algorithm=coordinator.engine.dispatcher.algorithm_id,
            payload_json=json.dumps(bundle, ensure_ascii=False),
            is_autosave=0,
        )
        db.add(rec)
        db.commit()
        db.refresh(rec)
        return {"id": rec.id, "name": rec.name}


@app.post("/api/projects/load/{project_id}")
def load_project_record(project_id: int) -> dict[str, Any]:
    with get_session() as db:
        rec = db.query(ProjectRecord).filter(ProjectRecord.id == project_id).first()
        if not rec:
            raise HTTPException(status_code=404, detail="项目存档不存在")
        bundle = json.loads(rec.payload_json)
        cmap = CityMap.model_validate(bundle["map"])
        cfg = bundle.get("config", {})
        coordinator.maps[cmap.id] = cmap
        coordinator.switch_engine_or_map(
            city_map=cmap,
            engine_type="micro",
            seed=cfg.get("seed", 42),
            car_following=cfg.get("car_following", "IDM"),
            routing_algo=cfg.get("routing_algo", "astar"),
            algorithm_id=cfg.get("algorithm", "fixed_time"),
            time_of_day=cfg.get("time_of_day", 8.2),
            weather=cfg.get("weather", "sunny"),
            demand_scale=cfg.get("demand_scale", 1.0),
        )
        return {
            "loaded": rec.name,
            "active_map": coordinator.engine.city_map.model_dump(),
            "world": coordinator.engine.snapshot(include_entities=True),
        }


@app.get("/api/reports/export/{fmt}")
def download_experiment_report(fmt: Literal["pdf", "docx", "xlsx", "csv", "json"]) -> Response:
    eng = coordinator.engine
    summary = eng.compute_metrics()
    history = list(eng.metrics_history) or [summary]
    algo_id = eng.dispatcher.algorithm_id
    context = {
        "map_name": eng.city_map.name,
        "node_count": len(eng.city_map.nodes),
        "edge_count": len(eng.city_map.edges),
        "engine": eng.engine_name,
        "car_following": eng.car_following,
        "routing_algo": eng.routing_algo,
        "algorithm": algo_id,
        "algorithm_zh": ALGORITHM_CATALOG.get(algo_id, {}).get("name_zh", algo_id),
        "seed": eng.seed,
        "weather": eng.weather,
        "demand_scale": eng.demand_scale,
    }
    ts_tag = datetime.now().strftime("%Y%m%d_%H%M%S")

    if fmt == "csv":
        data = export_csv_bytes(history)
        return Response(
            content=data,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="trafficflow_data_{ts_tag}.csv"'},
        )
    if fmt == "xlsx":
        data = export_excel_bytes(context, summary, history, coordinator.benchmark_comparisons)
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            headers={"Content-Disposition": f'attachment; filename="trafficflow_report_{ts_tag}.xlsx"'},
        )
    if fmt == "docx":
        data = export_word_bytes(context, summary, coordinator.benchmark_comparisons, history=history)
        return Response(
            content=data,
            media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            headers={"Content-Disposition": f'attachment; filename="trafficflow_report_{ts_tag}.docx"'},
        )
    if fmt == "pdf":
        data = export_pdf_bytes(context, summary, coordinator.benchmark_comparisons, history=history)
        return Response(
            content=data,
            media_type="application/pdf",
            headers={"Content-Disposition": f'attachment; filename="trafficflow_report_{ts_tag}.pdf"'},
        )

    bundle = coordinator.export_project_bundle(f"TrafficFlowPro_Project_{ts_tag}")
    data = export_project_json_bytes(bundle)
    return Response(
        content=data,
        media_type="application/json; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="trafficflow_project_{ts_tag}.json"'},
    )


# =============================================================================
# WebSocket 实时双向通道
# =============================================================================
def _dispatch_ws_rpc(path: str, body: dict[str, Any]) -> Any:
    """支持通过已建立的双向 WebSocket 通道执行全部控制指令（兼容严格代理沙盒环境）。"""
    if path == "/api/sim/control":
        return control_simulation(SimControlReq.model_validate(body))
    if path == "/api/sim/fast-forward":
        return fast_forward_headless(FastForwardReq.model_validate(body))
    if path == "/api/sim/config":
        return update_sim_config(SimConfigReq.model_validate(body))
    if path == "/api/signals/algorithm":
        return switch_signal_algorithm(AlgorithmSwitchReq.model_validate(body))
    if path.startswith("/api/signals/plan/"):
        nid = path.split("/api/signals/plan/", 1)[1]
        return update_node_signal_plan(nid, SignalPlanConfig.model_validate(body))
    if path == "/api/signals/copy":
        return copy_signal_plan(CopyPlanReq.model_validate(body))
    if path == "/api/signals/presets":
        return save_signal_preset(SignalPresetReq.model_validate(body))
    if path == "/api/maps/select":
        return select_city_map(SelectMapReq.model_validate(body))
    if path == "/api/maps/save":
        return save_and_activate_custom_map(CityMap.model_validate(body))
    if path == "/api/maps/import-osm":
        return import_osm_map(OsmImportReq.model_validate(body))
    if path == "/api/events/trigger":
        return trigger_traffic_event(TriggerEventReq.model_validate(body))
    if path.startswith("/api/campaigns/start/"):
        lid = int(path.split("/api/campaigns/start/", 1)[1])
        return start_campaign_level(lid)
    if path == "/api/campaigns/stop":
        return stop_campaign()
    if path == "/api/arena/start":
        return start_arena_match(ArenaStartReq.model_validate(body))
    if path == "/api/arena/control":
        return control_arena_match(ArenaControlReq.model_validate(body))
    if path == "/api/experiments/benchmark":
        return run_multi_algorithm_benchmark(BenchmarkReq.model_validate(body))
    if path == "/api/rl/start":
        return start_rl_training(RLTrainReq.model_validate(body))
    if path == "/api/rl/pause":
        return pause_rl_training()
    if path == "/api/rl/resume":
        return resume_rl_training()
    if path == "/api/rl/stop":
        return stop_rl_training()
    if path == "/api/rl/save":
        return save_rl_model(RLModelNameReq.model_validate(body))
    if path == "/api/rl/load":
        return load_rl_model(RLModelNameReq.model_validate(body))
    if path == "/api/rl/evaluate":
        return evaluate_rl_model()
    if path == "/api/projects/save":
        return save_project_record(SaveProjectReq.model_validate(body))
    if path.startswith("/api/projects/load/"):
        pid = int(path.split("/api/projects/load/", 1)[1])
        return load_project_record(pid)
    if path == "/api/bootstrap":
        return get_bootstrap()
    if path == "/api/rl/status":
        return get_rl_training_status()
    if path == "/api/vehicles" or path.startswith("/api/vehicles?"):
        return list_active_vehicles(limit=int(body.get("limit", 16)))
    if path.startswith("/api/vehicles/"):
        vid = path.split("/api/vehicles/", 1)[1]
        return get_vehicle_info(vid)
    if path == "/api/replay":
        return get_simulation_replay_and_history()
    if path.startswith("/api/reports/export-rpc/"):
        fmt_str = path.split("/api/reports/export-rpc/", 1)[1]
        if fmt_str not in ("pdf", "docx", "xlsx", "csv", "json"):
            raise ValueError(f"Unsupported report format: {fmt_str}")
        resp = download_experiment_report(fmt_str)  # type: ignore[arg-type]
        disp = resp.headers.get("Content-Disposition", "")
        fname = f"trafficflow_report.{fmt_str}"
        if 'filename="' in disp:
            fname = disp.split('filename="', 1)[1].split('"', 1)[0]
        return {
            "filename": fname,
            "mime": resp.media_type or "application/octet-stream",
            "base64": base64.b64encode(bytes(resp.body)).decode("ascii"),
        }
    raise ValueError(f"Unsupported RPC path: {path}")


@app.get("/api/rpc")
def http_get_rpc_bridge(path: str, body: str = "{}") -> Any:
    """兼容严格代理沙盒环境的同源 GET 控制桥接端点。"""
    try:
        parsed_body = json.loads(body) if body else {}
        return _dispatch_ws_rpc(path, parsed_body)
    except HTTPException:
        raise
    except Exception as exc:
        detail = getattr(exc, "detail", str(exc))
        raise HTTPException(status_code=400, detail=str(detail)) from exc


@app.websocket("/ws/simulation")
async def simulation_websocket(ws: WebSocket) -> None:
    await ws.accept()
    coordinator.ws_clients.add(ws)
    coordinator.ws_ready_ts[ws] = 0.0
    try:
        while True:
            raw = await ws.receive_text()
            try:
                cmd = json.loads(raw)
                ctype = cmd.get("type")
                if ctype == "ack":
                    coordinator.ws_ready_ts[ws] = 0.0
                elif ctype == "ping":
                    coordinator.ws_ready_ts[ws] = 0.0
                    await ws.send_text(
                        json.dumps(
                            {
                                "type": "pong",
                                "client_ts": cmd.get("client_ts"),
                                "server_ts_ms": int(time.time() * 1000),
                            }
                        )
                    )
                elif ctype == "rpc":
                    coordinator.ws_ready_ts[ws] = 0.0
                    req_id = cmd.get("req_id")
                    rpc_path = str(cmd.get("path", ""))
                    rpc_body = cmd.get("body") or {}
                    try:
                        res_data = _dispatch_ws_rpc(rpc_path, rpc_body)
                        await ws.send_text(
                            json.dumps(
                                {"type": "rpc_res", "req_id": req_id, "ok": True, "data": res_data},
                                ensure_ascii=False,
                            )
                        )
                    except Exception as rpc_exc:
                        detail = getattr(rpc_exc, "detail", str(rpc_exc))
                        await ws.send_text(
                            json.dumps(
                                {"type": "rpc_res", "req_id": req_id, "ok": False, "error": str(detail)},
                                ensure_ascii=False,
                            )
                        )
                elif ctype == "set_speed":
                    coordinator.speed_multiplier = max(0.25, min(20.0, float(cmd.get("speed", 1.0))))
                elif ctype == "toggle_play":
                    coordinator.running = not coordinator.running
            except Exception:
                pass
    except WebSocketDisconnect:
        coordinator.ws_clients.discard(ws)
        coordinator.ws_ready_ts.pop(ws, None)
    except Exception:
        coordinator.ws_clients.discard(ws)
        coordinator.ws_ready_ts.pop(ws, None)
