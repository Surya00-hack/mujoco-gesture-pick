import * as THREE from 'three';
import { TABLE_Y } from './kinematics';
import type { BinId, SimBlock, TargetBin, Vec3 } from './types';

export const TARGET_BINS: TargetBin[] = [
  {
    id: 'A',
    label: 'Zone A',
    color: '#D94841',
    hex: 0xd94841,
    center: { x: 0.34, y: TABLE_Y, z: 0.02 },
    size: { x: 0.19, z: 0.13 },
  },
  {
    id: 'B',
    label: 'Zone B',
    color: '#2D6CDF',
    hex: 0x2d6cdf,
    center: { x: 0.34, y: TABLE_Y, z: 0.165 },
    size: { x: 0.19, z: 0.13 },
  },
  {
    id: 'C',
    label: 'Zone C',
    color: '#E08E2B',
    hex: 0xe08e2b,
    center: { x: 0.34, y: TABLE_Y, z: 0.31 },
    size: { x: 0.19, z: 0.13 },
  },
];

export const STAGING_ZONE = {
  center: { x: -0.32, y: TABLE_Y, z: 0.165 },
  size: { x: 0.34, z: 0.36 },
};

const BLOCK_HALF = 0.036; // 7.2cm precision payload modules

export function createInitialBlocks(): SimBlock[] {
  const specs: Array<{
    id: string;
    name: string;
    color: string;
    hex: number;
    accentHex: number;
    targetBin: BinId;
    pos: Vec3;
    yaw: number;
  }> = [
    {
      id: 'blk-crimson',
      name: 'Crimson Alloy',
      color: '#D94841',
      hex: 0xd94841,
      accentHex: 0xf4a59e,
      targetBin: 'A',
      pos: { x: -0.39, y: TABLE_Y + BLOCK_HALF, z: 0.07 },
      yaw: 0.14,
    },
    {
      id: 'blk-cobalt',
      name: 'Cobalt Core',
      color: '#2D6CDF',
      hex: 0x2d6cdf,
      accentHex: 0x93b8f8,
      targetBin: 'B',
      pos: { x: -0.24, y: TABLE_Y + BLOCK_HALF, z: 0.13 },
      yaw: -0.22,
    },
    {
      id: 'blk-amber',
      name: 'Amber Sensor',
      color: '#E08E2B',
      hex: 0xe08e2b,
      accentHex: 0xf7cd8a,
      targetBin: 'C',
      pos: { x: -0.38, y: TABLE_Y + BLOCK_HALF, z: 0.24 },
      yaw: 0.08,
    },
    {
      id: 'blk-crimson-2',
      name: 'Crimson Cell',
      color: '#C83E37',
      hex: 0xc83e37,
      accentHex: 0xf7b9b2,
      targetBin: 'A',
      pos: { x: -0.23, y: TABLE_Y + BLOCK_HALF, z: 0.27 },
      yaw: -0.09,
    },
  ];

  return specs.map((s) => ({
    id: s.id,
    name: s.name,
    color: s.color,
    hex: s.hex,
    accentHex: s.accentHex,
    targetBin: s.targetBin,
    halfSize: BLOCK_HALF,
    position: { ...s.pos },
    velocity: { x: 0, y: 0, z: 0 },
    yaw: s.yaw,
    angularVelocity: 0,
    grasped: false,
    sorted: false,
    initialPos: { ...s.pos },
    initialYaw: s.yaw,
  }));
}

export interface PhysicsStepResult {
  graspedBlock: SimBlock | null;
  effectiveAperture: number;
  impactStrength: number;
  justGrasped: boolean;
  justReleased: boolean;
  justSorted: boolean;
}

const GRAVITY = -9.81;
const TABLE_LIMIT_X = 0.64;
const TABLE_MIN_Z = -0.14;
const TABLE_MAX_Z = 0.42;

/**
 * Deterministic sub-stepped rigid-body physics for pick-and-place blocks:
 * handles gripper clamping, carried motion, release momentum, gravity,
 * table/bin bounds, and block-on-block stacking & separation.
 */
export function stepBlockPhysics(
  blocks: SimBlock[],
  eePos: Vec3,
  prevEePos: Vec3,
  eeWorldYaw: number,
  desiredAperture: number,
  currentAperture: number,
  dt: number
): PhysicsStepResult {
  const clampedDt = Math.min(dt, 0.04);
  const eeVelX = clampedDt > 1e-4 ? (eePos.x - prevEePos.x) / clampedDt : 0;
  const eeVelY = clampedDt > 1e-4 ? (eePos.y - prevEePos.y) / clampedDt : 0;
  const eeVelZ = clampedDt > 1e-4 ? (eePos.z - prevEePos.z) / clampedDt : 0;

  let graspedBlock: SimBlock | null = blocks.find((b) => b.grasped) ?? null;
  let justGrasped = false;
  let justReleased = false;
  let impactStrength = 0;
  let justSorted = false;

  const wantsClosed = desiredAperture < 0.42;

  // Release condition
  if (graspedBlock && !wantsClosed && currentAperture > 0.46) {
    graspedBlock.grasped = false;
    graspedBlock.velocity.x = THREE.MathUtils.clamp(eeVelX * 0.55, -1.2, 1.2);
    graspedBlock.velocity.y = THREE.MathUtils.clamp(eeVelY * 0.55, -1.2, 1.2);
    graspedBlock.velocity.z = THREE.MathUtils.clamp(eeVelZ * 0.55, -1.2, 1.2);
    graspedBlock = null;
    justReleased = true;
  }

  // Acquire grasp condition
  if (!graspedBlock && wantsClosed) {
    let bestCandidate: SimBlock | null = null;
    let bestDist = Infinity;

    for (const block of blocks) {
      const dx = block.position.x - eePos.x;
      const dy = block.position.y - eePos.y;
      const dz = block.position.z - eePos.z;
      const horizDist = Math.hypot(dx, dz);
      // Generous realistic finger capture envelope
      if (horizDist < block.halfSize * 1.65 && Math.abs(dy) < block.halfSize * 1.85) {
        const d3 = Math.hypot(dx, dy, dz);
        if (d3 < bestDist) {
          bestDist = d3;
          bestCandidate = block;
        }
      }
    }

    if (bestCandidate && currentAperture < 0.55) {
      bestCandidate.grasped = true;
      bestCandidate.velocity.x = 0;
      bestCandidate.velocity.y = 0;
      bestCandidate.velocity.z = 0;
      bestCandidate.angularVelocity = 0;
      graspedBlock = bestCandidate;
      justGrasped = true;
    }
  }

  // Update carried block smoothly inside jaws
  if (graspedBlock) {
    const followLambda = 28;
    graspedBlock.position.x = THREE.MathUtils.damp(
      graspedBlock.position.x,
      eePos.x,
      followLambda,
      clampedDt
    );
    graspedBlock.position.y = THREE.MathUtils.damp(
      graspedBlock.position.y,
      Math.max(TABLE_Y + graspedBlock.halfSize, eePos.y),
      followLambda,
      clampedDt
    );
    graspedBlock.position.z = THREE.MathUtils.damp(
      graspedBlock.position.z,
      eePos.z,
      followLambda,
      clampedDt
    );
    graspedBlock.yaw = THREE.MathUtils.damp(
      graspedBlock.yaw,
      eeWorldYaw,
      16,
      clampedDt
    );
  }

  // Integrate free blocks with 2 substeps for crisp stacking stability
  const substeps = 2;
  const subDt = clampedDt / substeps;

  for (let s = 0; s < substeps; s++) {
    for (const block of blocks) {
      if (block.grasped) continue;

      block.velocity.y += GRAVITY * subDt;
      block.position.x += block.velocity.x * subDt;
      block.position.y += block.velocity.y * subDt;
      block.position.z += block.velocity.z * subDt;
      block.yaw += block.angularVelocity * subDt;

      // Table plane contact
      const floorY = TABLE_Y + block.halfSize;
      if (block.position.y <= floorY) {
        if (block.velocity.y < -0.35) {
          impactStrength = Math.max(
            impactStrength,
            Math.min(1, Math.abs(block.velocity.y) / 2.2)
          );
        }
        block.position.y = floorY;
        if (Math.abs(block.velocity.y) > 0.18) {
          block.velocity.y = -block.velocity.y * 0.14;
        } else {
          block.velocity.y = 0;
        }
        // Surface friction
        const friction = Math.exp(-14 * subDt);
        block.velocity.x *= friction;
        block.velocity.z *= friction;
        block.angularVelocity *= friction;
        if (Math.hypot(block.velocity.x, block.velocity.z) < 0.004) {
          block.velocity.x = 0;
          block.velocity.z = 0;
        }
      } else {
        // Light air drag
        const drag = Math.exp(-0.6 * subDt);
        block.velocity.x *= drag;
        block.velocity.z *= drag;
      }

      // Workbench safety perimeter clamping
      const minX = -TABLE_LIMIT_X + block.halfSize;
      const maxX = TABLE_LIMIT_X - block.halfSize;
      const minZ = TABLE_MIN_Z + block.halfSize;
      const maxZ = TABLE_MAX_Z - block.halfSize;

      if (block.position.x < minX) {
        block.position.x = minX;
        block.velocity.x = Math.abs(block.velocity.x) * 0.25;
      } else if (block.position.x > maxX) {
        block.position.x = maxX;
        block.velocity.x = -Math.abs(block.velocity.x) * 0.25;
      }

      if (block.position.z < minZ) {
        block.position.z = minZ;
        block.velocity.z = Math.abs(block.velocity.z) * 0.25;
      } else if (block.position.z > maxZ) {
        block.position.z = maxZ;
        block.velocity.z = -Math.abs(block.velocity.z) * 0.25;
      }
    }

    // Pairwise block-block collision & stacking support
    for (let i = 0; i < blocks.length; i++) {
      for (let j = i + 1; j < blocks.length; j++) {
        const a = blocks[i];
        const b = blocks[j];
        if (a.grasped && b.grasped) continue;

        const minSum = a.halfSize + b.halfSize;
        const dx = b.position.x - a.position.x;
        const dy = b.position.y - a.position.y;
        const dz = b.position.z - a.position.z;

        const overlapX = minSum - Math.abs(dx);
        const overlapY = minSum - Math.abs(dy);
        const overlapZ = minSum - Math.abs(dz);

        if (overlapX > 0 && overlapY > 0 && overlapZ > 0) {
          // Resolve along axis of minimum penetration
          if (overlapY <= overlapX && overlapY <= overlapZ) {
            // Vertical stacking!
            const sign = dy >= 0 ? 1 : -1;
            const upper = sign > 0 ? b : a;
            const lower = sign > 0 ? a : b;

            if (!upper.grasped) {
              upper.position.y = lower.position.y + minSum;
              if (upper.velocity.y < -0.35) {
                impactStrength = Math.max(
                  impactStrength,
                  Math.min(1, Math.abs(upper.velocity.y) / 2.2)
                );
              }
              if (upper.velocity.y < 0) upper.velocity.y = 0;
              const stackFriction = Math.exp(-12 * subDt);
              upper.velocity.x *= stackFriction;
              upper.velocity.z *= stackFriction;
            }
          } else if (overlapX <= overlapZ) {
            const sign = dx >= 0 ? 1 : -1;
            if (a.grasped) {
              b.position.x += sign * overlapX;
            } else if (b.grasped) {
              a.position.x -= sign * overlapX;
            } else {
              a.position.x -= sign * overlapX * 0.5;
              b.position.x += sign * overlapX * 0.5;
              const avgVx = (a.velocity.x + b.velocity.x) * 0.5;
              a.velocity.x = avgVx;
              b.velocity.x = avgVx;
            }
          } else {
            const sign = dz >= 0 ? 1 : -1;
            if (a.grasped) {
              b.position.z += sign * overlapZ;
            } else if (b.grasped) {
              a.position.z -= sign * overlapZ;
            } else {
              a.position.z -= sign * overlapZ * 0.5;
              b.position.z += sign * overlapZ * 0.5;
              const avgVz = (a.velocity.z + b.velocity.z) * 0.5;
              a.velocity.z = avgVz;
              b.velocity.z = avgVz;
            }
          }
        }
      }
    }
  }

  // Evaluate sorting state for every block
  for (const block of blocks) {
    const wasSorted = block.sorted;
    const target = TARGET_BINS.find((bin) => bin.id === block.targetBin);
    if (target && !block.grasped) {
      const inX =
        Math.abs(block.position.x - target.center.x) <=
        target.size.x * 0.5 + 0.015;
      const inZ =
        Math.abs(block.position.z - target.center.z) <=
        target.size.z * 0.5 + 0.015;
      const speed = Math.hypot(
        block.velocity.x,
        block.velocity.y,
        block.velocity.z
      );
      block.sorted = inX && inZ && speed < 0.08;
    } else {
      block.sorted = false;
    }
    if (!wasSorted && block.sorted) {
      justSorted = true;
    }
  }

  // Physical finger clamp stop: when grasping a 7.2cm block, jaws stop at aperture 0.58
  // instead of interpenetrating the block!
  const effectiveAperture = graspedBlock
    ? Math.max(currentAperture, 0.54)
    : currentAperture;

  return {
    graspedBlock,
    effectiveAperture,
    impactStrength,
    justGrasped,
    justReleased,
    justSorted,
  };
}
