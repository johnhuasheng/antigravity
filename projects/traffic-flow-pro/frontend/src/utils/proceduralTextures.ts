import * as THREE from 'three';

const textureCache = new Map<string, THREE.CanvasTexture>();

function makeCachedTexture(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const fullKey = `${key}_${repeatX}_${repeatY}`;
  const hit = textureCache.get(fullKey);
  if (hit) return hit;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    draw(ctx, width, height);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  textureCache.set(fullKey, tex);
  return tex;
}

/**
 * 现代玻璃幕墙摩天大楼立面纹理（含窗框竖向金属龙骨与楼层横梁层次）
 */
export function getGlassFacadeTexture(tint = '#1e3a5f', repX = 2, repY = 6): THREE.CanvasTexture {
  return makeCachedTexture(
    `glass_${tint}`,
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, w, h);

      const cols = 8;
      const rows = 8;
      const cw = w / cols;
      const rh = h / rows;

      for (let r = 0; r < rows; r++) {
        // 楼板设备层暗带
        ctx.fillStyle = 'rgba(10, 15, 24, 0.72)';
        ctx.fillRect(0, r * rh, w, 5);

        for (let c = 0; c < cols; c++) {
          const hash = ((r * 13 + c * 29) % 17) / 17;
          ctx.fillStyle =
            hash > 0.65
              ? 'rgba(125, 211, 252, 0.28)'
              : hash > 0.3
                ? 'rgba(56, 189, 248, 0.14)'
                : 'rgba(15, 23, 42, 0.38)';
          ctx.fillRect(c * cw + 3, r * rh + 6, cw - 6, rh - 8);

          // 竖向铝合金立柱
          ctx.fillStyle = 'rgba(148, 163, 184, 0.42)';
          ctx.fillRect(c * cw, r * rh, 2, rh);
        }
      }
    },
    repX,
    repY
  );
}

/**
 * 建筑夜间室内灯光自发光贴图（暖白/暖黄/科技青错落亮灯，拒绝死板全亮）
 */
export function getBuildingEmissiveTexture(style: 'office' | 'residential' | 'mall', seed = 1): THREE.CanvasTexture {
  return makeCachedTexture(
    `emissive_${style}_${seed % 7}`,
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, w, h);

      const cols = style === 'mall' ? 6 : 8;
      const rows = style === 'mall' ? 4 : 8;
      const cw = w / cols;
      const rh = h / rows;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const pseudo = Math.sin((r + 1) * 12.9898 + (c + 1) * 78.233 + seed * 3.17) * 43758.5453;
          const frac = pseudo - Math.floor(pseudo);
          const threshold = style === 'mall' ? 0.22 : style === 'office' ? 0.46 : 0.42;
          if (frac > threshold) {
            if (style === 'office') {
              ctx.fillStyle = frac > 0.8 ? '#bae6fd' : '#fef3c7';
            } else if (style === 'mall') {
              ctx.fillStyle = frac > 0.7 ? '#fde68a' : '#e0f2fe';
            } else {
              ctx.fillStyle = frac > 0.75 ? '#fed7aa' : '#fde68a';
            }
            ctx.fillRect(c * cw + 4, r * rh + 7, cw - 8, rh - 11);
          }
        }
      }
    },
    2,
    4
  );
}

/**
 * 现代住宅公寓立面贴图（暖米灰外墙砖、阳台护栏与窗格细节）
 */
export function getResidentialFacadeTexture(baseColor = '#cbd5e1'): THREE.CanvasTexture {
  return makeCachedTexture(
    `res_${baseColor}`,
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = baseColor;
      ctx.fillRect(0, 0, w, h);
      const cols = 6;
      const rows = 8;
      const cw = w / cols;
      const rh = h / rows;

      for (let r = 0; r < rows; r++) {
        ctx.fillStyle = 'rgba(71, 85, 105, 0.28)';
        ctx.fillRect(0, r * rh, w, 3);
        for (let c = 0; c < cols; c++) {
          // 窗户深色玻璃
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(c * cw + 6, r * rh + 6, cw - 12, rh - 12);
          // 阳台玻璃栏板
          ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
          ctx.fillRect(c * cw + 4, r * rh + rh - 9, cw - 8, 5);
        }
      }
    },
    2,
    4
  );
}

/**
 * 细颗粒沥青路面 PBR 漫反射纹理
 */
export function getAsphaltTexture(): THREE.CanvasTexture {
  return makeCachedTexture(
    'asphalt_pbr',
    256,
    256,
    (ctx, w, h) => {
      ctx.fillStyle = '#242933';
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 3600; i++) {
        const x = (i * 73) % w;
        const y = (i * 139 + Math.floor(i / 4)) % h;
        const shade = 28 + (i % 24);
        ctx.fillStyle = `rgb(${shade}, ${shade + 3}, ${shade + 8})`;
        ctx.fillRect(x, y, 2, 2);
      }
    },
    6,
    6
  );
}

/**
 * 路面车道导向箭头透明贴图（左转 'L' / 直行 'S' / 右转 'R'）
 */
export function getLaneArrowTexture(dir: 'L' | 'S' | 'R'): THREE.CanvasTexture {
  return makeCachedTexture(`arrow_${dir}`, 128, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(241, 245, 249, 0.92)';
    ctx.strokeStyle = 'rgba(241, 245, 249, 0.92)';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (dir === 'S') {
      ctx.fillRect(w / 2 - 7, 72, 14, 145);
      ctx.beginPath();
      ctx.moveTo(w / 2, 24);
      ctx.lineTo(w / 2 - 26, 82);
      ctx.lineTo(w / 2 + 26, 82);
      ctx.closePath();
      ctx.fill();
    } else if (dir === 'L') {
      ctx.beginPath();
      ctx.moveTo(w / 2 + 12, 215);
      ctx.lineTo(w / 2 + 12, 95);
      ctx.lineTo(28, 95);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(14, 95);
      ctx.lineTo(44, 68);
      ctx.lineTo(44, 122);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.moveTo(w / 2 - 12, 215);
      ctx.lineTo(w / 2 - 12, 95);
      ctx.lineTo(w - 28, 95);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(w - 14, 95);
      ctx.lineTo(w - 44, 68);
      ctx.lineTo(w - 44, 122);
      ctx.closePath();
      ctx.fill();
    }
  });
}

/**
 * 城市龙门架蓝底白字指路标志牌纹理
 */
export function getRoadSignTexture(roadName: string, speedLimitKmh: number): THREE.CanvasTexture {
  const safeTitle = roadName.slice(0, 8) || '世纪大道';
  return makeCachedTexture(`sign_${safeTitle}_${speedLimitKmh}`, 512, 160, (ctx, w, h) => {
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, w - 16, h - 16);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 42px "Noto Sans SC", "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`↑ ${safeTitle}`, 32, h / 2);

    // 右侧限速圆牌
    const cx = w - 82;
    const cy = h / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 46, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 9;
    ctx.strokeStyle = '#dc2626';
    ctx.stroke();

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 34px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(Math.round(speedLimitKmh)), cx, cy + 2);
  });
}

/**
 * 路灯夜间地面柔和暖黄圆形光斑透明贴图（Additive 叠加照明）
 */
export function getLightPoolTexture(): THREE.CanvasTexture {
  return makeCachedTexture('lamp_ground_pool', 128, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const grad = ctx.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, w / 2);
    grad.addColorStop(0, 'rgba(253, 224, 71, 0.62)');
    grad.addColorStop(0.45, 'rgba(251, 191, 36, 0.24)');
    grad.addColorStop(1, 'rgba(251, 191, 36, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  });
}

/**
 * 车辆夜间前照大灯地面扇形光锥贴图（本地 +X 向前投射）
 */
export function getHeadlightBeamTexture(): THREE.CanvasTexture {
  return makeCachedTexture('veh_headlight_cone', 256, 128, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const grad = ctx.createLinearGradient(0, h / 2, w, h / 2);
    grad.addColorStop(0, 'rgba(254, 249, 195, 0.58)');
    grad.addColorStop(0.5, 'rgba(186, 230, 253, 0.22)');
    grad.addColorStop(1, 'rgba(186, 230, 253, 0)');

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(4, h * 0.34);
    ctx.lineTo(w - 4, 4);
    ctx.lineTo(w - 4, h - 4);
    ctx.lineTo(4, h * 0.66);
    ctx.closePath();
    ctx.fill();
  });
}
