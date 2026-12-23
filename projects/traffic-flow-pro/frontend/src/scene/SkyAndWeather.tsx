import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Sky } from '@react-three/drei';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { motionBuffer } from '../store/useSimStore';
import type { QualityPreset, WeatherKind } from '../types/simulation';

interface Props {
  quality: QualityPreset;
  weather: WeatherKind;
}

/**
 * 24 小时昼夜太阳轨迹、PMREM HDR 环境反射光照、大气散射天空、动态雾效与雨滴粒子系统。
 */
export function SkyAndWeather({ quality, weather }: Props) {
  const { scene, gl } = useThree();
  const sunLightRef = useRef<THREE.DirectionalLight>(null);
  const ambientRef = useRef<THREE.AmbientLight>(null);
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const rainRef = useRef<THREE.Points>(null);

  // 程序化 PMREM HDR 环境光照贴图（零网络依赖，大幅提升玻璃幕墙、汽车金属漆与水面反射质感）
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    pmrem.compileEquirectangularShader();
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    return () => {
      scene.environment = null;
      envRT.dispose();
      roomEnv.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);

  const rainCount = quality === 'performance' ? 700 : quality === 'standard' ? 1400 : 2400;

  const rainPositions = useMemo(() => {
    const arr = new Float32Array(rainCount * 3);
    for (let i = 0; i < rainCount; i++) {
      arr[i * 3] = (Math.random() - 0.5) * 620;
      arr[i * 3 + 1] = Math.random() * 140;
      arr[i * 3 + 2] = (Math.random() - 0.5) * 620;
    }
    return arr;
  }, [rainCount]);

  const sunPosVec = useMemo(() => new THREE.Vector3(120, 160, 80), []);
  const skyColor = useMemo(() => new THREE.Color('#0f172a'), []);

  const skyGroupRef = useRef<THREE.Group>(null);
  const starsRef = useRef<THREE.Points>(null);

  const starPositions = useMemo(() => {
    const count = 420;
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.random() * Math.PI * 0.44;
      const r = 900;
      arr[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      arr[i * 3 + 1] = Math.max(45, r * Math.cos(phi));
      arr[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    return arr;
  }, []);

  useFrame((_, delta) => {
    const h = motionBuffer.timeOfDay % 24;
    const w = motionBuffer.weather;

    // 太阳高度角：06:00 日出 (0°), 12:00 正午 (75°), 18:30 日落 (0°), 夜间转入地平线下
    const dayAngle = ((h - 6.0) / 12.5) * Math.PI;
    const sunElev = Math.sin(dayAngle);
    const sunAzim = ((h - 12.0) / 12.0) * Math.PI * 0.85;

    const radius = 260;
    const sy = Math.max(-60, sunElev * radius * 0.88);
    const sx = Math.sin(sunAzim) * radius;
    const sz = Math.cos(sunAzim) * radius * 0.65;
    sunPosVec.set(sx, Math.max(14, sy), sz);

    const daylight = THREE.MathUtils.clamp((sunElev + 0.14) / 0.85, 0, 1);
    const duskFactor = THREE.MathUtils.clamp(1.0 - Math.abs(sunElev) * 3.2, 0, 1);

    // 夜间隐藏白昼瑞利散射 Sky 球体，呈现深邃午夜蓝天空与繁星
    if (skyGroupRef.current) {
      skyGroupRef.current.visible = w === 'sunny' && daylight > 0.16;
    }
    if (starsRef.current) {
      starsRef.current.visible = w !== 'rainy' && w !== 'foggy' && daylight < 0.22;
    }

    const weatherDim = w === 'rainy' ? 0.52 : w === 'foggy' ? 0.62 : w === 'cloudy' ? 0.76 : 1.0;

    if (sunLightRef.current) {
      sunLightRef.current.position.copy(sunPosVec);
      sunLightRef.current.intensity = Math.max(0.14, daylight * 2.55 * weatherDim);
      if (duskFactor > 0.35 && daylight > 0.08) {
        sunLightRef.current.color.setRGB(1.0, 0.72, 0.48);
      } else if (daylight < 0.12) {
        // 夜间清冷月光
        sunLightRef.current.color.setRGB(0.36, 0.52, 0.84);
      } else {
        sunLightRef.current.color.setRGB(1.0, 0.97, 0.92);
      }
    }

    // 夜间动态压暗 HDR 室内环境漫反射强度，使城市夜幕呈现深邃电影级明暗对比，凸显建筑霓虹窗光、路灯光斑与车灯光锥
    scene.environmentIntensity = 0.06 + daylight * 0.9;

    if (ambientRef.current) {
      ambientRef.current.intensity = (0.14 + daylight * 0.58) * (w === 'cloudy' ? 1.08 : 1.0);
    }
    if (hemiRef.current) {
      hemiRef.current.intensity = (0.12 + daylight * 0.64) * weatherDim;
    }

    // 动态背景天空与大气雾效颜色
    if (w === 'foggy') {
      skyColor.setRGB(0.55 * daylight + 0.08, 0.59 * daylight + 0.1, 0.65 * daylight + 0.14);
    } else if (w === 'rainy') {
      skyColor.setRGB(0.24 * daylight + 0.025, 0.29 * daylight + 0.04, 0.37 * daylight + 0.075);
    } else if (duskFactor > 0.4 && daylight > 0.05) {
      skyColor.setRGB(0.68 * daylight + 0.08, 0.42 * daylight + 0.06, 0.36 * daylight + 0.1);
    } else {
      skyColor.setRGB(0.44 * daylight + 0.014, 0.62 * daylight + 0.024, 0.86 * daylight + 0.055);
    }

    scene.background = skyColor;
    if (scene.fog instanceof THREE.FogExp2) {
      scene.fog.color.copy(skyColor);
      scene.fog.density =
        w === 'foggy' ? 0.0036 : w === 'rainy' ? 0.0019 : w === 'cloudy' ? 0.0011 : 0.00055;
    }

    // 雨滴粒子高速下落更新
    if (rainRef.current && w === 'rainy') {
      const posAttr = rainRef.current.geometry.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const fall = delta * 115;
      for (let i = 0; i < rainCount; i++) {
        arr[i * 3 + 1] -= fall;
        arr[i * 3] -= delta * 9;
        if (arr[i * 3 + 1] < 0) {
          arr[i * 3 + 1] = 135;
          arr[i * 3] = (Math.random() - 0.5) * 620;
        }
      }
      posAttr.needsUpdate = true;
    }
  });

  const castShadow = quality !== 'performance';
  const shadowMapSize = quality === 'ultra' ? 2048 : quality === 'high' ? 1536 : 1024;

  return (
    <>
      <fogExp2 attach="fog" args={['#0b1120', 0.0006]} />
      <ambientLight ref={ambientRef} intensity={0.6} color="#dbeafe" />
      <hemisphereLight ref={hemiRef} args={['#bae6fd', '#0f172a', 0.65]} />
      <directionalLight
        ref={sunLightRef}
        position={[120, 170, 90]}
        intensity={2.2}
        castShadow={castShadow}
        shadow-mapSize-width={shadowMapSize}
        shadow-mapSize-height={shadowMapSize}
        shadow-camera-near={10}
        shadow-camera-far={720}
        shadow-camera-left={-280}
        shadow-camera-right={280}
        shadow-camera-top={280}
        shadow-camera-bottom={-280}
        shadow-bias={-0.0004}
      />

      <group ref={skyGroupRef}>
        {weather === 'sunny' && (
          <Sky
            distance={4500}
            sunPosition={[120, 140, 80]}
            inclination={0.52}
            azimuth={0.25}
            turbidity={6}
            rayleigh={1.6}
          />
        )}
      </group>

      {/* 晴朗/多云夜空繁星点缀 */}
      <points ref={starsRef} visible={false} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute
            attach="attributes-position"
            count={420}
            array={starPositions}
            itemSize={3}
          />
        </bufferGeometry>
        <pointsMaterial color="#e2e8f0" size={2.2} sizeAttenuation={false} transparent opacity={0.8} />
      </points>

      {weather === 'rainy' && (
        <points ref={rainRef} frustumCulled={false}>
          <bufferGeometry>
            <bufferAttribute
              attach="attributes-position"
              count={rainCount}
              array={rainPositions}
              itemSize={3}
            />
          </bufferGeometry>
          <pointsMaterial
            color="#bae6fd"
            size={0.75}
            transparent
            opacity={0.55}
            depthWrite={false}
          />
        </points>
      )}
    </>
  );
}
