export type GestureType = 'open_palm' | 'pinch' | 'fist' | 'peace' | 'none';

export type ControlMode = 'pointer' | 'webcam' | 'joints' | 'auto';

export type CameraPreset = 'isometric' | 'top' | 'side' | 'gripper';

export type BinId = 'A' | 'B' | 'C';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface JointAngles {
  q1: number; // Base yaw (rad)
  q2: number; // Shoulder pitch (rad)
  q3: number; // Elbow pitch (rad)
  q4: number; // Wrist pitch (rad)
  q5: number; // Wrist roll (rad)
  aperture: number; // Gripper opening [0 = closed, 1 = open]
}

export interface TargetBin {
  id: BinId;
  label: string;
  color: string;
  hex: number;
  center: Vec3;
  size: { x: number; z: number };
}

export interface SimBlock {
  id: string;
  name: string;
  color: string;
  hex: number;
  accentHex: number;
  targetBin: BinId;
  halfSize: number;
  position: Vec3;
  velocity: Vec3;
  yaw: number;
  angularVelocity: number;
  grasped: boolean;
  sorted: boolean;
  initialPos: Vec3;
  initialYaw: number;
}

export interface HandTrackingFrame {
  detected: boolean;
  gesture: GestureType;
  /** Normalized hand position [0..1] in camera frame */
  nx: number;
  ny: number;
  /** Estimated depth [0..1] where larger = closer/lower or higher */
  nz: number;
  /** Pinch ratio [0 = fully pinched, 1 = wide open] */
  pinchRatio: number;
  /** Wrist roll angle in radians */
  rollAngle: number;
  /** 21 landmarks in normalized [0..1] image coords if MediaPipe active, or simplified points */
  landmarks: Array<{ x: number; y: number }>;
  trackerBackend: 'mediapipe' | 'canvas-cv' | 'idle';
}

export interface TelemetrySnapshot {
  eePos: Vec3;
  targetPos: Vec3;
  joints: JointAngles;
  gesture: GestureType;
  graspedBlockName: string | null;
  sortedCount: number;
  totalBlocks: number;
  allSorted: boolean;
  controlMode: ControlMode;
  autoPhase: string;
  elapsedSeconds: number;
}
