import type { GestureType, HandTrackingFrame } from '../sim/types';

const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

type MediaPipeLandmarker = {
  detectForVideo: (
    video: HTMLVideoElement,
    timestampMs: number
  ) => { landmarks?: Array<Array<{ x: number; y: number; z: number }>> };
  close: () => void;
};

/**
 * Real-time Webcam Hand Gesture Tracker.
 * Primary backend: MediaPipe Tasks Vision HandLandmarker (21-point skeleton).
 * Automatic fallback: Zero-dependency native Canvas YCbCr skin-contour CV tracker
 * so webcam hand tracking works even if external model CDNs are unavailable.
 */
export class WebcamHandTracker {
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private offscreenCanvas: HTMLCanvasElement;
  private offscreenCtx: CanvasRenderingContext2D;
  private landmarker: MediaPipeLandmarker | null = null;
  private backend: 'mediapipe' | 'canvas-cv' | 'idle' = 'idle';
  private active = false;
  private lastVideoTime = -1;

  // Exponential smoothing state for noise-free robot commands
  private smoothX = 0.5;
  private smoothY = 0.5;
  private smoothZ = 0.45;
  private smoothPinch = 1.0;
  private smoothRoll = 0.0;

  private latestFrame: HandTrackingFrame = {
    detected: false,
    gesture: 'none',
    nx: 0.5,
    ny: 0.5,
    nz: 0.45,
    pinchRatio: 1.0,
    rollAngle: 0,
    landmarks: [],
    trackerBackend: 'idle',
  };

  constructor() {
    this.offscreenCanvas = document.createElement('canvas');
    this.offscreenCanvas.width = 96;
    this.offscreenCanvas.height = 72;
    this.offscreenCtx = this.offscreenCanvas.getContext('2d', {
      willReadFrequently: true,
    })!;
  }

  public isActive(): boolean {
    return this.active;
  }

  public getBackend(): 'mediapipe' | 'canvas-cv' | 'idle' {
    return this.backend;
  }

  public getLatestFrame(): HandTrackingFrame {
    return this.latestFrame;
  }

  public async start(): Promise<{ ok: boolean; error?: string; backend: string }> {
    if (this.active) {
      return { ok: true, backend: this.backend };
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      return {
        ok: false,
        error: 'Camera access is not available in this browser environment.',
        backend: 'idle',
      };
    }

    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 320 },
          height: { ideal: 240 },
          facingMode: 'user',
        },
        audio: false,
      });

      const video = document.createElement('video');
      video.srcObject = this.stream;
      video.muted = true;
      video.playsInline = true;
      await video.play();
      this.video = video;
      this.active = true;
      this.backend = 'canvas-cv';

      // Attempt to upgrade to full 21-point MediaPipe HandLandmarker asynchronously
      void this.tryInitMediaPipe();

      return { ok: true, backend: this.backend };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Camera permission denied or no webcam detected.';
      this.stop();
      return { ok: false, error: msg, backend: 'idle' };
    }
  }

  private async tryInitMediaPipe(): Promise<void> {
    try {
      const vision = await import('@mediapipe/tasks-vision');
      const fileset = await vision.FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.18/wasm'
      );
      const handLandmarker = await vision.HandLandmarker.createFromOptions(
        fileset,
        {
          baseOptions: {
            modelAssetPath:
              'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
            delegate: 'GPU',
          },
          runningMode: 'VIDEO',
          numHands: 1,
          minHandDetectionConfidence: 0.55,
          minHandPresenceConfidence: 0.55,
          minTrackingConfidence: 0.55,
        }
      );

      if (this.active) {
        this.landmarker = handLandmarker as unknown as MediaPipeLandmarker;
        this.backend = 'mediapipe';
      } else {
        handLandmarker.close();
      }
    } catch {
      // Seamlessly keep built-in Canvas CV backend if offline or blocked
      if (this.active) {
        this.backend = 'canvas-cv';
      }
    }
  }

  public processFrame(previewCanvas?: HTMLCanvasElement | null): HandTrackingFrame {
    if (!this.active || !this.video || this.video.readyState < 2) {
      return this.latestFrame;
    }

    const nowMs = performance.now();
    if (this.video.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = this.video.currentTime;
      if (this.landmarker) {
        this.runMediaPipe(nowMs);
      } else {
        this.runCanvasCvFallback();
      }
    }

    if (previewCanvas) {
      this.renderPreview(previewCanvas);
    }

    return this.latestFrame;
  }

  private runMediaPipe(nowMs: number): void {
    if (!this.landmarker || !this.video) return;
    try {
      const res = this.landmarker.detectForVideo(this.video, nowMs);
      const lm = res.landmarks?.[0];
      if (!lm || lm.length < 21) {
        this.latestFrame = {
          ...this.latestFrame,
          detected: false,
          gesture: 'none',
          landmarks: [],
          trackerBackend: 'mediapipe',
        };
        return;
      }

      // Mirror X so hand right moves robot right naturally
      const palmX = 1 - (lm[0].x + lm[5].x + lm[9].x + lm[13].x + lm[17].x) / 5;
      const palmY = (lm[0].y + lm[5].y + lm[9].y + lm[13].y + lm[17].y) / 5;

      // Palm scale as depth proxy (wrist #0 to middle MCP #9)
      const palmSize = Math.hypot(lm[9].x - lm[0].x, lm[9].y - lm[0].y);
      const rawZ = Math.min(1, Math.max(0, (palmSize - 0.1) / 0.24));

      // Pinch distance normalized by palm scale (thumb tip #4 to index tip #8)
      const pinchDist = Math.hypot(lm[4].x - lm[8].x, lm[4].y - lm[8].y);
      const pinchRatio = Math.min(
        1,
        Math.max(0, (pinchDist / Math.max(palmSize, 0.05) - 0.22) / 0.58)
      );

      // Finger extension states for gesture classification
      const isExtended = (tip: number, pip: number) =>
        Math.hypot(lm[tip].x - lm[0].x, lm[tip].y - lm[0].y) >
        Math.hypot(lm[pip].x - lm[0].x, lm[pip].y - lm[0].y) * 1.12;

      const indexUp = isExtended(8, 6);
      const middleUp = isExtended(12, 10);
      const ringUp = isExtended(16, 14);
      const pinkyUp = isExtended(20, 18);

      let gesture: GestureType = 'open_palm';
      if (pinchRatio < 0.28) {
        gesture = 'pinch';
      } else if (!indexUp && !middleUp && !ringUp && !pinkyUp) {
        gesture = 'fist';
      } else if (indexUp && middleUp && !ringUp && !pinkyUp) {
        gesture = 'peace';
      }

      // Wrist roll from index MCP (#5) to pinky MCP (#17)
      const rollAngle = Math.atan2(lm[17].y - lm[5].y, -(lm[17].x - lm[5].x));

      const alpha = 0.28;
      this.smoothX += (palmX - this.smoothX) * alpha;
      this.smoothY += (palmY - this.smoothY) * alpha;
      this.smoothZ += (rawZ - this.smoothZ) * alpha;
      this.smoothPinch += (pinchRatio - this.smoothPinch) * 0.35;
      this.smoothRoll += (rollAngle - this.smoothRoll) * 0.2;

      this.latestFrame = {
        detected: true,
        gesture,
        nx: this.smoothX,
        ny: this.smoothY,
        nz: this.smoothZ,
        pinchRatio: this.smoothPinch,
        rollAngle: this.smoothRoll,
        landmarks: lm.map((p) => ({ x: 1 - p.x, y: p.y })),
        trackerBackend: 'mediapipe',
      };
    } catch {
      this.landmarker = null;
      this.backend = 'canvas-cv';
    }
  }

  /**
   * Zero-dependency YCbCr skin-tone contour tracker fallback.
   * Tracks hand centroid (X, Y), hand area (Z depth), and compactness ratio (Pinch vs Open Palm).
   */
  private runCanvasCvFallback(): void {
    if (!this.video) return;
    const w = this.offscreenCanvas.width;
    const h = this.offscreenCanvas.height;
    this.offscreenCtx.save();
    this.offscreenCtx.scale(-1, 1);
    this.offscreenCtx.drawImage(this.video, -w, 0, w, h);
    this.offscreenCtx.restore();

    const img = this.offscreenCtx.getImageData(0, 0, w, h).data;
    let sumX = 0;
    let sumY = 0;
    let count = 0;
    let minX = w;
    let maxX = 0;
    let minY = h;
    let maxY = 0;

    for (let y = 2; y < h - 2; y++) {
      for (let x = 2; x < w - 2; x++) {
        const idx = (y * w + x) * 4;
        const r = img[idx];
        const g = img[idx + 1];
        const b = img[idx + 2];

        // YCbCr skin chrominance band
        const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
        const luma = 0.299 * r + 0.587 * g + 0.114 * b;

        if (luma > 55 && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173) {
          sumX += x;
          sumY += y;
          count++;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
      }
    }

    if (count < 45) {
      this.latestFrame = {
        ...this.latestFrame,
        detected: false,
        gesture: 'none',
        landmarks: [],
        trackerBackend: 'canvas-cv',
      };
      return;
    }

    const cx = sumX / count / w;
    const cy = sumY / count / h;
    const boxW = Math.max(1, maxX - minX);
    const boxH = Math.max(1, maxY - minY);
    const fillRatio = count / (boxW * boxH); // Compact fist/pinch has higher fill ratio
    const areaNorm = Math.min(1, Math.max(0, (count / (w * h) - 0.02) / 0.22));

    const isPinch = fillRatio > 0.56;
    const pinchRatio = isPinch ? 0.15 : 0.92;

    const alpha = 0.22;
    this.smoothX += (cx - this.smoothX) * alpha;
    this.smoothY += (cy - this.smoothY) * alpha;
    this.smoothZ += (areaNorm - this.smoothZ) * alpha;
    this.smoothPinch += (pinchRatio - this.smoothPinch) * 0.25;

    this.latestFrame = {
      detected: true,
      gesture: isPinch ? 'pinch' : 'open_palm',
      nx: this.smoothX,
      ny: this.smoothY,
      nz: this.smoothZ,
      pinchRatio: this.smoothPinch,
      rollAngle: 0,
      landmarks: [
        { x: this.smoothX, y: this.smoothY },
        { x: minX / w, y: minY / h },
        { x: maxX / w, y: maxY / h },
      ],
      trackerBackend: 'canvas-cv',
    };
  }

  private renderPreview(canvas: HTMLCanvasElement): void {
    if (!this.video) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;

    // Mirrored live camera frame
    ctx.save();
    ctx.scale(-1, 1);
    ctx.drawImage(this.video, -w, 0, w, h);
    ctx.restore();

    // Subtle dark vignette for skeleton clarity
    ctx.fillStyle = 'rgba(14, 17, 22, 0.28)';
    ctx.fillRect(0, 0, w, h);

    const f = this.latestFrame;
    if (!f.detected) return;

    const accent =
      f.gesture === 'pinch'
        ? '#22c55e'
        : f.gesture === 'fist'
          ? '#38bdf8'
          : '#f59e0b';

    if (f.trackerBackend === 'mediapipe' && f.landmarks.length === 21) {
      // Draw 21-point MediaPipe hand skeleton
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      for (const [a, b] of HAND_CONNECTIONS) {
        const pa = f.landmarks[a];
        const pb = f.landmarks[b];
        ctx.beginPath();
        ctx.moveTo(pa.x * w, pa.y * h);
        ctx.lineTo(pb.x * w, pb.y * h);
        ctx.stroke();
      }
      for (let i = 0; i < f.landmarks.length; i++) {
        const p = f.landmarks[i];
        ctx.beginPath();
        ctx.arc(p.x * w, p.y * h, i === 4 || i === 8 ? 4 : 2.2, 0, Math.PI * 2);
        ctx.fillStyle = i === 4 || i === 8 ? '#ffffff' : accent;
        ctx.fill();
      }
    } else if (f.landmarks.length >= 3) {
      // Draw Canvas-CV tracking reticle & bounding box
      const [center, tl, br] = f.landmarks;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(
        tl.x * w,
        tl.y * h,
        (br.x - tl.x) * w,
        (br.y - tl.y) * h
      );
      ctx.beginPath();
      ctx.arc(center.x * w, center.y * h, 6, 0, Math.PI * 2);
      ctx.fillStyle = accent;
      ctx.fill();
    }
  }

  public stop(): void {
    this.active = false;
    this.backend = 'idle';
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.video) {
      this.video.srcObject = null;
      this.video = null;
    }
    if (this.landmarker) {
      try {
        this.landmarker.close();
      } catch {
        // Ignore
      }
      this.landmarker = null;
    }
    this.latestFrame = {
      detected: false,
      gesture: 'none',
      nx: 0.5,
      ny: 0.5,
      nz: 0.45,
      pinchRatio: 1.0,
      rollAngle: 0,
      landmarks: [],
      trackerBackend: 'idle',
    };
  }
}
