"""SQLite + SQLAlchemy 持久化存储层。

用于存储：
1. 项目存档 (ProjectRecord)
2. 历史仿真实验与性能指标 (ExperimentRecord)
3. 自定义信号配时方案 (SignalPresetRecord)
4. 10 关挑战模式历史最佳成绩 (CampaignScoreRecord)
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any
import json

from sqlalchemy import Column, DateTime, Float, Integer, String, Text, create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import DB_PATH

ENGINE = create_engine(
    f"sqlite:///{DB_PATH}",
    connect_args={"check_same_thread": False},
)
SessionLocal = sessionmaker(bind=ENGINE, autoflush=False, autocommit=False)


class Base(DeclarativeBase):
    pass


class ProjectRecord(Base):
    __tablename__ = "projects"

    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String(128), nullable=False)
    description = Column(String(512), default="")
    map_id = Column(String(64), default="city_3x3_cbd")
    algorithm = Column(String(64), default="fixed_time")
    payload_json = Column(Text, nullable=False)
    is_autosave = Column(Integer, default=0)
    updated_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))


class ExperimentRecord(Base):
    __tablename__ = "experiments"

    id = Column(Integer, primary_key=True, autoincrement=True)
    title = Column(String(160), nullable=False)
    map_name = Column(String(128), nullable=False)
    engine_type = Column(String(32), default="micro")
    car_following_model = Column(String(32), default="IDM")
    algorithm = Column(String(64), nullable=False)
    seed = Column(Integer, default=42)
    duration_sim_sec = Column(Float, default=0.0)
    completed_trips = Column(Integer, default=0)
    avg_speed_kmh = Column(Float, default=0.0)
    avg_wait_sec = Column(Float, default=0.0)
    avg_travel_sec = Column(Float, default=0.0)
    congestion_index = Column(Float, default=0.0)
    total_fuel_liters = Column(Float, default=0.0)
    total_co2_kg = Column(Float, default=0.0)
    metrics_series_json = Column(Text, default="[]")
    params_json = Column(Text, default="{}")
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))


class SignalPresetRecord(Base):
    __tablename__ = "signal_presets"

    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String(128), nullable=False)
    plan_json = Column(Text, nullable=False)
    created_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))


class CampaignScoreRecord(Base):
    __tablename__ = "campaign_scores"

    id = Column(Integer, primary_key=True, autoincrement=True)
    level_id = Column(Integer, nullable=False, index=True)
    best_score = Column(Float, nullable=False)
    stars = Column(Integer, default=1)
    passed = Column(Integer, default=0)
    report_json = Column(Text, default="{}")
    updated_at = Column(DateTime, default=lambda: datetime.now(timezone.utc))


def init_db() -> None:
    Base.metadata.create_all(bind=ENGINE)


def get_session() -> Session:
    return SessionLocal()


def serialize_experiment(rec: ExperimentRecord) -> dict[str, Any]:
    return {
        "id": rec.id,
        "title": rec.title,
        "map_name": rec.map_name,
        "engine_type": rec.engine_type,
        "car_following_model": rec.car_following_model,
        "algorithm": rec.algorithm,
        "seed": rec.seed,
        "duration_sim_sec": rec.duration_sim_sec,
        "completed_trips": rec.completed_trips,
        "avg_speed_kmh": rec.avg_speed_kmh,
        "avg_wait_sec": rec.avg_wait_sec,
        "avg_travel_sec": rec.avg_travel_sec,
        "congestion_index": rec.congestion_index,
        "total_fuel_liters": rec.total_fuel_liters,
        "total_co2_kg": rec.total_co2_kg,
        "metrics_series": json.loads(rec.metrics_series_json or "[]"),
        "params": json.loads(rec.params_json or "{}"),
        "created_at": rec.created_at.isoformat() if rec.created_at else "",
    }
