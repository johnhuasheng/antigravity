"""强化学习后台训练管理器 (RLTrainingManager)。

支持 Stable-Baselines3 的 DQN、PPO、A2C 三种离散动作强化学习算法：
- 自动检测 CUDA / CPU 设备
- 无渲染高速训练循环（支持开始、暂停、继续、停止、断点续训）
- 自动保存历史最佳 Reward 模型与手动命名保存/加载
- 实时记录每轮 Reward、平均等待时间、平均排队长度、通行车辆数、训练速度 (steps/s) 与硬件状态
- 使用独立随机种子测试集评估已训练模型并对比固定周期基线
"""

from __future__ import annotations

import json
from pathlib import Path
import threading
import time
from typing import Any, Literal

import torch
from stable_baselines3 import A2C, DQN, PPO
from stable_baselines3.common.callbacks import BaseCallback

from ..config import MODELS_DIR, detect_gpu_and_system
from ..models.schemas import CityMap
from .traffic_env import DEFAULT_REWARD_WEIGHTS, TrafficSignalGymEnv

RLAlgoName = Literal["DQN", "PPO", "A2C"]

ALGO_CLASSES = {
    "DQN": DQN,
    "PPO": PPO,
    "A2C": A2C,
}


class _PauseStopProgressCallback(BaseCallback):
    """SB3 训练回调：响应暂停/停止信号并采集每轮真实指标。"""

    def __init__(self, manager: "RLTrainingManager") -> None:
        super().__init__(verbose=0)
        self.manager = manager
        self.ep_reward = 0.0
        self.ep_waits: list[float] = []
        self.ep_queues: list[float] = []

    def _on_step(self) -> bool:
        while self.manager.paused and not self.manager.stop_requested:
            time.sleep(0.15)
        if self.manager.stop_requested:
            return False

        rewards = self.locals.get("rewards")
        infos = self.locals.get("infos")
        dones = self.locals.get("dones")

        if rewards is not None and len(rewards) > 0:
            self.ep_reward += float(rewards[0])
        if infos and len(infos) > 0:
            inf = infos[0]
            self.ep_waits.append(float(inf.get("avg_wait_sec", 0.0)))
            self.ep_queues.append(float(inf.get("queue_length", 0.0)))

        self.manager.current_timesteps = int(self.num_timesteps)
        elapsed = max(0.05, time.perf_counter() - self.manager.start_wall_time)
        self.manager.elapsed_sec = round(elapsed, 1)
        self.manager.steps_per_sec = round(self.num_timesteps / elapsed, 1)

        if dones is not None and len(dones) > 0 and bool(dones[0]):
            inf = infos[0] if infos else {}
            avg_w = sum(self.ep_waits) / max(1, len(self.ep_waits))
            avg_q = sum(self.ep_queues) / max(1, len(self.ep_queues))
            completed = int(inf.get("completed_trips", 0))
            ep_idx = len(self.manager.history) + 1
            rec = {
                "episode": ep_idx,
                "reward": round(self.ep_reward, 2),
                "avg_wait_sec": round(avg_w, 2),
                "avg_queue": round(avg_q, 2),
                "completed_trips": completed,
                "timesteps": int(self.num_timesteps),
            }
            self.manager.history.append(rec)

            # 自动保存最佳模型
            if self.ep_reward > self.manager.best_reward:
                self.manager.best_reward = round(self.ep_reward, 2)
                self.manager._save_checkpoint(f"best_{self.manager.active_algo.lower()}", is_best=True)

            self.ep_reward = 0.0
            self.ep_waits.clear()
            self.ep_queues.clear()

        return not self.manager.stop_requested


class RLTrainingManager:
    """管理强化学习模型生命周期、后台训练线程与独立验证评估。"""

    def __init__(self) -> None:
        self.status: Literal["idle", "running", "paused", "completed", "stopped", "error"] = "idle"
        self.active_algo: RLAlgoName = "PPO"
        self.learning_rate: float = 3e-4
        self.episodes: int = 8
        self.episode_duration_sec: float = 120.0
        self.decision_interval_sec: float = 5.0
        self.demand_scale: float = 1.15
        self.map_id: str = "city_3x3_cbd"
        self.reward_weights: dict[str, float] = dict(DEFAULT_REWARD_WEIGHTS)

        self.device_used: str = "cuda" if torch.cuda.is_available() else "cpu"
        self.current_timesteps: int = 0
        self.total_target_timesteps: int = 0
        self.steps_per_sec: float = 0.0
        self.elapsed_sec: float = 0.0
        self.start_wall_time: float = 0.0
        self.best_reward: float = -1e9
        self.error_message: str = ""

        self.paused = False
        self.stop_requested = False
        self.history: list[dict[str, Any]] = []
        self.last_evaluation: dict[str, Any] | None = None

        self.active_model: Any | None = None
        self.active_model_name: str | None = None
        self._thread: threading.Thread | None = None
        self._on_model_ready: Any | None = None

    def set_model_ready_hook(self, hook: Any) -> None:
        self._on_model_ready = hook

    def start_training(
        self,
        city_map: CityMap,
        algo: RLAlgoName = "PPO",
        learning_rate: float = 3e-4,
        episodes: int = 8,
        episode_duration_sec: float = 120.0,
        demand_scale: float = 1.15,
        reward_weights: dict[str, float] | None = None,
        resume_existing: bool = False,
    ) -> dict[str, Any]:
        if self.status in ("running", "paused"):
            raise RuntimeError("当前已有正在进行的强化学习训练任务，请先停止或等待完成。")

        self.active_algo = algo
        self.learning_rate = learning_rate
        self.episodes = max(1, min(100, episodes))
        self.episode_duration_sec = max(60.0, min(360.0, episode_duration_sec))
        self.demand_scale = demand_scale
        self.map_id = city_map.id
        if reward_weights:
            self.reward_weights.update(reward_weights)

        steps_per_ep = max(10, int(round(self.episode_duration_sec / self.decision_interval_sec)))
        self.total_target_timesteps = self.episodes * steps_per_ep
        self.current_timesteps = 0
        self.steps_per_sec = 0.0
        self.elapsed_sec = 0.0
        self.error_message = ""
        self.paused = False
        self.stop_requested = False
        if not resume_existing:
            self.history.clear()
            self.best_reward = -1e9

        self.device_used = "cuda" if torch.cuda.is_available() else "cpu"
        self.status = "running"

        map_copy = city_map.model_copy(deep=True)
        self._thread = threading.Thread(
            target=self._train_worker,
            args=(map_copy, resume_existing, steps_per_ep),
            daemon=True,
        )
        self._thread.start()
        return self.get_status()

    def _train_worker(self, city_map: CityMap, resume_existing: bool, steps_per_ep: int) -> None:
        try:
            env = TrafficSignalGymEnv(
                city_map=city_map,
                decision_interval_sec=self.decision_interval_sec,
                episode_duration_sec=self.episode_duration_sec,
                demand_scale=self.demand_scale,
                seed=1024,
                reward_weights=self.reward_weights,
            )
            cls = ALGO_CLASSES[self.active_algo]

            if resume_existing and self.active_model is not None and isinstance(self.active_model, cls):
                model = self.active_model
                model.set_env(env)
                model.learning_rate = self.learning_rate
            else:
                kwargs: dict[str, Any] = {
                    "policy": "MlpPolicy",
                    "env": env,
                    "learning_rate": self.learning_rate,
                    "device": self.device_used,
                    "verbose": 0,
                    "seed": 1024,
                }
                if self.active_algo == "PPO":
                    n_s = max(16, min(64, steps_per_ep))
                    kwargs["n_steps"] = n_s
                    kwargs["batch_size"] = 16 if (n_s % 16 == 0) else (8 if (n_s % 8 == 0) else 4)
                elif self.active_algo == "DQN":
                    kwargs["learning_starts"] = 16
                    kwargs["batch_size"] = 16
                    kwargs["buffer_size"] = 5000
                elif self.active_algo == "A2C":
                    kwargs["n_steps"] = 16
                model = cls(**kwargs)

            self.active_model = model
            self.start_wall_time = time.perf_counter()
            cb = _PauseStopProgressCallback(self)
            model.learn(total_timesteps=self.total_target_timesteps, callback=cb, reset_num_timesteps=not resume_existing)

            model_tag = f"{self.active_algo.lower()}_{self.map_id}_latest"
            self._save_checkpoint(model_tag, is_best=False)
            self.active_model_name = model_tag
            if self._on_model_ready:
                self._on_model_ready(self.active_model, {"algo": self.active_algo, "name": model_tag})

            # 使用独立测试随机种子 (seed=7777) 自动执行客观评估对比
            self.last_evaluation = self.evaluate_current_model(city_map, eval_seed=7777)
            self.status = "stopped" if self.stop_requested else "completed"
        except Exception as exc:
            self.error_message = str(exc)
            self.status = "error"

    def pause(self) -> dict[str, Any]:
        if self.status == "running":
            self.paused = True
            self.status = "paused"
        return self.get_status()

    def resume(self) -> dict[str, Any]:
        if self.status == "paused":
            self.paused = False
            self.status = "running"
        return self.get_status()

    def stop(self) -> dict[str, Any]:
        if self.status in ("running", "paused"):
            self.stop_requested = True
            self.paused = False
        return self.get_status()

    def _save_checkpoint(self, model_name: str, is_best: bool = False) -> Path:
        if self.active_model is None:
            raise RuntimeError("当前内存中尚无已训练的模型可保存。")
        safe_name = "".join(ch for ch in model_name if ch.isalnum() or ch in ("_", "-")) or "rl_model"
        zip_path = MODELS_DIR / f"{safe_name}.zip"
        meta_path = MODELS_DIR / f"{safe_name}.meta.json"
        self.active_model.save(str(zip_path))
        meta = {
            "name": safe_name,
            "algo": self.active_algo,
            "map_id": self.map_id,
            "learning_rate": self.learning_rate,
            "timesteps": self.current_timesteps,
            "best_reward": None if self.best_reward < -1e8 else self.best_reward,
            "is_best": is_best,
            "device": self.device_used,
            "saved_at": time.strftime("%Y-%m-%d %H:%M:%S"),
        }
        meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
        return zip_path

    def save_named_model(self, name: str) -> dict[str, Any]:
        path = self._save_checkpoint(name, is_best=False)
        self.active_model_name = path.stem
        return {"saved": path.name, "models": self.list_saved_models()}

    def load_saved_model(self, name: str) -> dict[str, Any]:
        safe = name[:-4] if name.endswith(".zip") else name
        zip_path = MODELS_DIR / f"{safe}.zip"
        meta_path = MODELS_DIR / f"{safe}.meta.json"
        if not zip_path.exists():
            raise FileNotFoundError(f"未找到模型文件: {zip_path.name}")

        algo: RLAlgoName = "PPO"
        meta: dict[str, Any] = {"name": safe, "algo": "PPO"}
        if meta_path.exists():
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            algo = meta.get("algo", "PPO")

        cls = ALGO_CLASSES.get(algo, PPO)
        device = "cuda" if torch.cuda.is_available() else "cpu"
        model = cls.load(str(zip_path), device=device)
        self.active_model = model
        self.active_algo = algo
        self.active_model_name = safe
        if self._on_model_ready:
            self._on_model_ready(model, meta)
        return {"loaded": safe, "meta": meta}

    def list_saved_models(self) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        for zp in sorted(MODELS_DIR.glob("*.zip")):
            mp = MODELS_DIR / f"{zp.stem}.meta.json"
            if mp.exists():
                try:
                    items.append(json.loads(mp.read_text(encoding="utf-8")))
                    continue
                except Exception:
                    pass
            items.append({"name": zp.stem, "algo": "PPO", "saved_at": ""})
        return items

    def evaluate_current_model(self, city_map: CityMap, eval_seed: int = 7777) -> dict[str, Any]:
        """在独立未见随机种子场景下将当前已训练 RL 模型与固定周期控制做公平同种子对比验证。"""
        if self.active_model is None:
            raise RuntimeError("尚未加载或训练任何强化学习模型，无法执行模型评估。")

        from ..engine.micro_engine import MicroTrafficEngine

        eval_dur = 90.0
        substeps = int(round(eval_dur / 0.25))

        # 1) 固定周期基线 (同随机种子)
        base_eng = MicroTrafficEngine(city_map=city_map, seed=eval_seed, algorithm_id="fixed_time", demand_scale=self.demand_scale)
        base_eng.step(substeps)
        bm = base_eng.compute_metrics()

        # 2) RL 模型推理控制 (同随机种子)
        rl_eng = MicroTrafficEngine(city_map=city_map, seed=eval_seed, algorithm_id="rl_agent", demand_scale=self.demand_scale)
        rl_eng.dispatcher.bind_rl_model(self.active_model, {"algo": self.active_algo})
        rl_eng.step(substeps)
        rm = rl_eng.compute_metrics()

        wait_diff_pct = round(((bm["avg_wait_sec"] - rm["avg_wait_sec"]) / max(0.5, bm["avg_wait_sec"])) * 100.0, 1)
        return {
            "eval_seed": eval_seed,
            "duration_sec": eval_dur,
            "algo": self.active_algo,
            "baseline_fixed_time": {
                "completed_trips": bm["completed_trips"],
                "avg_wait_sec": bm["avg_wait_sec"],
                "avg_speed_kmh": bm["avg_speed_kmh"],
                "congestion_index": bm["congestion_index"],
            },
            "rl_model_metrics": {
                "completed_trips": rm["completed_trips"],
                "avg_wait_sec": rm["avg_wait_sec"],
                "avg_speed_kmh": rm["avg_speed_kmh"],
                "congestion_index": rm["congestion_index"],
            },
            "wait_reduction_pct": wait_diff_pct,
        }

    def get_status(self) -> dict[str, Any]:
        hw = detect_gpu_and_system()
        progress_pct = (
            round(min(100.0, (self.current_timesteps / max(1, self.total_target_timesteps)) * 100.0), 1)
            if self.total_target_timesteps > 0
            else 0.0
        )
        return {
            "status": self.status,
            "algo": self.active_algo,
            "learning_rate": self.learning_rate,
            "episodes": self.episodes,
            "episode_duration_sec": self.episode_duration_sec,
            "demand_scale": self.demand_scale,
            "map_id": self.map_id,
            "reward_weights": self.reward_weights,
            "device": self.device_used,
            "current_timesteps": self.current_timesteps,
            "total_target_timesteps": self.total_target_timesteps,
            "progress_pct": progress_pct,
            "steps_per_sec": self.steps_per_sec,
            "elapsed_sec": self.elapsed_sec,
            "best_reward": None if self.best_reward < -1e8 else self.best_reward,
            "active_model_name": self.active_model_name,
            "model_loaded": self.active_model is not None,
            "error_message": self.error_message,
            "history": self.history[-80:],
            "last_evaluation": self.last_evaluation,
            "saved_models": self.list_saved_models(),
            "hardware": hw,
        }
