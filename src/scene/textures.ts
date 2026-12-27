import * as THREE from 'three';

/**
 * Procedural MuJoCo-inspired robotics laboratory floor tile texture.
 */
export function createMujocoFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const half = size / 2;
  // Subtle cool architectural slate-blue checkerboard reminiscent of MuJoCo studios
  ctx.fillStyle = '#181e27';
  ctx.fillRect(0, 0, size, size);

  ctx.fillStyle = '#1e2632';
  ctx.fillRect(0, 0, half, half);
  ctx.fillRect(half, half, half, half);

  // Fine calibration sub-grid lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
  ctx.lineWidth = 1;
  const step = size / 8;
  for (let i = 0; i <= 8; i++) {
    const p = i * step;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Tile seam borders
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.14)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, half, half);
  ctx.strokeRect(half, half, half, half);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(16, 16);
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural optical breadboard workbench surface texture with M6 threaded
 * mounting hole grid, metric scale markings, and subtle staging markings.
 */
export function createBreadboardTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const w = 1024;
  const h = 680;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Matte anodized dark slate-steel base
  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#232933');
  grad.addColorStop(0.5, '#1e242d');
  grad.addColorStop(1, '#252c37');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle brushed metal horizontal striations
  ctx.fillStyle = 'rgba(255, 255, 255, 0.015)';
  for (let y = 0; y < h; y += 3) {
    ctx.fillRect(0, y, w, 1);
  }

  // Optical breadboard M6 threaded hole grid
  const cols = 30;
  const rows = 20;
  const padX = 48;
  const padY = 44;
  const stepX = (w - padX * 2) / (cols - 1);
  const stepY = (h - padY * 2) / (rows - 1);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const cx = padX + c * stepX;
      const cy = padY + r * stepY;

      // Countersunk chamfer ring
      ctx.beginPath();
      ctx.arc(cx, cy, 3.1, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(203, 213, 225, 0.14)';
      ctx.fill();

      // Inner tapped bore
      ctx.beginPath();
      ctx.arc(cx, cy, 1.8, 0, Math.PI * 2);
      ctx.fillStyle = '#0f1319';
      ctx.fill();
    }
  }

  // Workspace perimeter hairline border
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.2)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  // Staging zone outline on the left half
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.42)';
  ctx.lineWidth = 2.5;
  ctx.setLineDash([10, 6]);
  ctx.strokeRect(110, 265, 285, 290);
  ctx.setLineDash([]);

  // Staging zone crisp label
  ctx.font = '600 18px "IBM Plex Mono", monospace';
  ctx.fillStyle = 'rgba(245, 158, 11, 0.78)';
  ctx.textAlign = 'left';
  ctx.fillText('STAGING BAY', 120, 252);

  // Sorting bay header on the right half
  ctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
  ctx.fillText('SORTING ZONES', 636, 252);

  // Metric millimeter ticks along front edge
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.38)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i <= 40; i++) {
    const x = 64 + ((w - 128) * i) / 40;
    const tickH = i % 5 === 0 ? 12 : 6;
    ctx.beginPath();
    ctx.moveTo(x, h - 24);
    ctx.lineTo(x, h - 24 - tickH);
    ctx.stroke();
  }

  // Origin axes indicator near center
  const ox = w * 0.5;
  const oy = h * 0.62;
  ctx.strokeStyle = 'rgba(239, 68, 68, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(ox, oy);
  ctx.lineTo(ox + 34, oy);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(59, 130, 246, 0.55)';
  ctx.beginPath();
  ctx.moveTo(ox, oy);
  ctx.lineTo(ox, oy + 34);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Procedural sorting zone landing pad texture with target crosshairs and typography.
 */
export function createZonePadTexture(
  label: string,
  accentColor: string,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const w = 384;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#171c24';
  ctx.fillRect(0, 0, w, h);

  // Subtle colored border frame
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  // Inner technical alignment grid
  ctx.strokeStyle = 'rgba(226, 232, 240, 0.14)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w / 2, 26);
  ctx.lineTo(w / 2, h - 26);
  ctx.moveTo(26, h / 2);
  ctx.lineTo(w - 26, h / 2);
  ctx.stroke();

  // Center landing ring
  ctx.strokeStyle = accentColor;
  ctx.globalAlpha = 0.55;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(w / 2, h / 2, 42, 0, Math.PI * 2);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Zone text label
  ctx.font = '700 32px "IBM Plex Mono", monospace';
  ctx.fillStyle = '#e2e8f0';
  ctx.textAlign = 'left';
  ctx.fillText(label.toUpperCase(), 28, 56);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Soft radial contact shadow plane texture for grounding props cleanly.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size / 2,
    size / 2,
    size * 0.08,
    size / 2,
    size / 2,
    size * 0.5
  );
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
  grad.addColorStop(0.5, 'rgba(0, 0, 0, 0.28)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}
