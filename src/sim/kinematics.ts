import * as THREE from 'three';
import type { JointAngles, Vec3 } from './types';

/** Physical workspace & manipulator constants (meters, MuJoCo-aligned scale) */
export const TABLE_Y = 0.78;
export const WORKBENCH_WIDTH = 1.48;
export const WORKBENCH_DEPTH = 0.96;
export const WORKBENCH_THICKNESS = 0.055;

export const BASE_POS: Vec3 = { x: 0, y: TABLE_Y, z: -0.34 };

/** 6-DOF Arm Link Lengths (meters) */
export const ARM_D1 = 0.28; // Base flange to shoulder pitch axis
export const ARM_L1 = 0.48; // Shoulder to elbow
export const ARM_L2 = 0.44; // Elbow to wrist pitch axis
export const ARM_L_TOOL = 0.195; // Wrist pitch axis to gripper finger center

/** Workspace safe bounds for gripper tip (meters in Three.js world space) */
export const WORKSPACE_BOUNDS = {
  minX: -0.52,
  maxX: 0.52,
  minY: TABLE_Y + 0.038,
  maxY: TABLE_Y + 0.56,
  minZ: -0.04,
  maxZ: 0.36,
};

export const HOME_TARGET: Vec3 = {
  x: 0.0,
  y: TABLE_Y + 0.34,
  z: 0.14,
};

export const HOME_JOINTS: JointAngles = solveInverseKinematics(
  HOME_TARGET,
  0,
  1.0
);

/**
 * Clamp a desired end-effector world target to the physical reachable volume
 * of the workbench and robot kinematics.
 */
export function clampTargetToWorkspace(target: Vec3): Vec3 {
  const x = THREE.MathUtils.clamp(
    target.x,
    WORKSPACE_BOUNDS.minX,
    WORKSPACE_BOUNDS.maxX
  );
  const y = THREE.MathUtils.clamp(
    target.y,
    WORKSPACE_BOUNDS.minY,
    WORKSPACE_BOUNDS.maxY
  );
  const z = THREE.MathUtils.clamp(
    target.z,
    WORKSPACE_BOUNDS.minZ,
    WORKSPACE_BOUNDS.maxZ
  );

  // Also ensure wrist point stays inside reachable sphere from shoulder
  const dx = x - BASE_POS.x;
  const dz = z - BASE_POS.z;
  const wy = y + ARM_L_TOOL;
  const dh = wy - (BASE_POS.y + ARM_D1);
  const maxReach = ARM_L1 + ARM_L2 - 0.03;
  const minReach = Math.abs(ARM_L1 - ARM_L2) + 0.06;
  const dist = Math.hypot(dx, dz, dh);

  if (dist > maxReach && dist > 1e-5) {
    const scale = maxReach / dist;
    return {
      x: BASE_POS.x + dx * scale,
      y: Math.max(
        WORKSPACE_BOUNDS.minY,
        BASE_POS.y + ARM_D1 + dh * scale - ARM_L_TOOL
      ),
      z: BASE_POS.z + dz * scale,
    };
  }

  if (dist < minReach && dist > 1e-5) {
    const scale = minReach / dist;
    return {
      x: BASE_POS.x + dx * scale,
      y: Math.max(
        WORKSPACE_BOUNDS.minY,
        BASE_POS.y + ARM_D1 + dh * scale - ARM_L_TOOL
      ),
      z: BASE_POS.z + dz * scale,
    };
  }

  return { x, y, z };
}

/**
 * Exact analytical elbow-up Inverse Kinematics for a 5-DOF vertical-grasp
 * collaborative manipulator (base yaw, shoulder pitch, elbow pitch, wrist pitch, wrist roll).
 */
export function solveInverseKinematics(
  rawTarget: Vec3,
  wristRoll: number,
  aperture: number,
  wristPitchOffset = 0
): JointAngles {
  const target = clampTargetToWorkspace(rawTarget);

  // Wrist pivot directly above the gripper tip along +Y (when pointing straight down)
  const wx = target.x;
  const wy = target.y + ARM_L_TOOL;
  const wz = target.z;

  const dx = wx - BASE_POS.x;
  const dz = wz - BASE_POS.z;
  const q1 = Math.atan2(dx, dz);

  const r = Math.hypot(dx, dz);
  const h = wy - (BASE_POS.y + ARM_D1);

  const minD = Math.abs(ARM_L1 - ARM_L2) + 0.04;
  const maxD = ARM_L1 + ARM_L2 - 0.015;
  const d = THREE.MathUtils.clamp(Math.hypot(r, h), minD, maxD);

  // Law of cosines for elbow bend (elbow-up => positive q3)
  const cosQ3 = THREE.MathUtils.clamp(
    (d * d - ARM_L1 * ARM_L1 - ARM_L2 * ARM_L2) / (2 * ARM_L1 * ARM_L2),
    -1,
    1
  );
  const q3 = Math.acos(cosQ3);

  const phi = Math.atan2(r, h);
  const beta = Math.atan2(
    ARM_L2 * Math.sin(q3),
    ARM_L1 + ARM_L2 * Math.cos(q3)
  );
  const q2 = phi - beta;

  // Keep tool axis pointing straight down (-Y => cumulative pitch = PI)
  const q4 = Math.PI - q2 - q3 + wristPitchOffset;

  // Compensate base yaw in wrist roll so gripper fingers maintain world-aligned orientation
  // when wristRoll = 0
  const q5 = wristRoll - q1;

  return {
    q1,
    q2,
    q3,
    q4,
    q5,
    aperture: THREE.MathUtils.clamp(aperture, 0, 1),
  };
}

/**
 * Forward Kinematics: compute exact end-effector world position from joint angles.
 */
export function computeForwardKinematics(joints: JointAngles): Vec3 {
  const { q1, q2, q3, q4 } = joints;
  const r =
    ARM_L1 * Math.sin(q2) +
    ARM_L2 * Math.sin(q2 + q3) +
    ARM_L_TOOL * Math.sin(q2 + q3 + q4);
  const h =
    ARM_L1 * Math.cos(q2) +
    ARM_L2 * Math.cos(q2 + q3) +
    ARM_L_TOOL * Math.cos(q2 + q3 + q4);

  return {
    x: BASE_POS.x + r * Math.sin(q1),
    y: BASE_POS.y + ARM_D1 + h,
    z: BASE_POS.z + r * Math.cos(q1),
  };
}

/**
 * Frame-rate independent exponential damping between current and desired joints.
 * Returns average angular velocity magnitude for procedural servo audio modulation.
 */
export function dampJoints(
  current: JointAngles,
  desired: JointAngles,
  dt: number,
  lambda = 12
): number {
  const prevQ1 = current.q1;
  const prevQ2 = current.q2;
  const prevQ3 = current.q3;
  const prevQ4 = current.q4;
  const prevQ5 = current.q5;

  current.q1 = THREE.MathUtils.damp(current.q1, desired.q1, lambda, dt);
  current.q2 = THREE.MathUtils.damp(current.q2, desired.q2, lambda, dt);
  current.q3 = THREE.MathUtils.damp(current.q3, desired.q3, lambda, dt);
  current.q4 = THREE.MathUtils.damp(current.q4, desired.q4, lambda, dt);
  current.q5 = THREE.MathUtils.damp(current.q5, desired.q5, lambda, dt);
  current.aperture = THREE.MathUtils.damp(
    current.aperture,
    desired.aperture,
    lambda * 1.6,
    dt
  );

  const safeDt = Math.max(dt, 1 / 240);
  const speed =
    (Math.abs(current.q1 - prevQ1) +
      Math.abs(current.q2 - prevQ2) +
      Math.abs(current.q3 - prevQ3) +
      Math.abs(current.q4 - prevQ4) +
      Math.abs(current.q5 - prevQ5)) /
    safeDt;

  return speed;
}
