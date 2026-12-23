import { describe, expect, it } from 'vitest';
import {
  motionBuffer,
  pushWorldToMotionBuffer,
  shortestAngleLerp,
  useSimStore,
} from '../store/useSimStore';
import type { WorldSnapshot } from '../types/simulation';

describe('TrafficFlow Pro Frontend Core Store & Interpolation', () => {
  it('interpolates heading angles across -PI / +PI boundary via shortest arc', () => {
    const a = Math.PI - 0.1;
    const b = -Math.PI + 0.1;
    const mid = shortestAngleLerp(a, b, 0.5);
    expect(Math.abs(Math.abs(mid) - Math.PI)).toBeLessThan(0.05);
  });

  it('hydrates dual motion buffer and throttled store cleanly from world snapshot', () => {
    const mockWorld: WorldSnapshot = {
      engine: 'micro',
      car_following: 'IDM',
      routing_algo: 'astar',
      algorithm: 'max_pressure',
      sim_time: 25.5,
      time_of_day: 18.2,
      clock: '18:12',
      weather: 'rainy',
      seed: 42,
      vehicles: [
        {
          id: 'V0001',
          k: 'sedan',
          c: '#3b82f6',
          x: 10,
          y: 0,
          z: 20,
          h: 0.5,
          v: 11.2,
          a: 0.4,
          st: 0.05,
          wa: 1.2,
          br: 0,
          ts: 'L',
          em: 0,
        },
      ],
      pedestrians: [
        { id: 'PED_001', x: 5, z: 5, h: 0, w: 0, ph: 1.1, c: '#38bdf8' },
      ],
      signals: {},
      events: [],
      logs: [],
      metrics: {
        sim_time: 25.5,
        clock: '18:12',
        active_vehicles: 1,
        backlog_vehicles: 0,
        pedestrian_count: 1,
        completed_trips: 4,
        throughput_vph: 560,
        avg_speed_kmh: 40.3,
        avg_wait_sec: 6.2,
        avg_travel_sec: 32.1,
        queue_length: 0,
        congestion_index: 1.8,
        saturation_pct: 22.0,
        total_stops: 2,
        cumulative_delay_sec: 12.4,
        fuel_liters: 0.42,
        co2_kg: 0.98,
        density_veh_km: 8.4,
        mfd_flow_vph: 338.5,
        wait_histogram: [1, 0, 0, 0, 0],
        intersection_ranking: [],
        zone_demand: { cbd: 1 },
        edge_heat: {},
        physics_step_ms: 0.8,
      },
    };

    pushWorldToMotionBuffer(mockWorld);
    expect(motionBuffer.currVehicles.get('V0001')?.k).toBe('sedan');
    expect(motionBuffer.weather).toBe('rainy');

    useSimStore.getState().setQuality('ultra');
    useSimStore.getState().setCameraMode('driver_fpv');
    expect(useSimStore.getState().quality).toBe('ultra');
    expect(useSimStore.getState().cameraMode).toBe('driver_fpv');
  });
});
