import { HOME_TARGET, TABLE_Y } from './kinematics';
import { TARGET_BINS } from './physics';
import type { SimBlock, Vec3 } from './types';

type AutoStage =
  | 'idle'
  | 'approach_pick'
  | 'descend_pick'
  | 'close_grip'
  | 'lift_pick'
  | 'transit_bin'
  | 'lower_bin'
  | 'open_grip'
  | 'retract_bin'
  | 'complete';

export interface AutoCommand {
  targetPos: Vec3;
  wristRoll: number;
  aperture: number;
  phaseLabel: string;
  finished: boolean;
}

/**
 * Autonomous Pick-and-Place Trajectory Planner:
 * Smoothly selects each unsorted block and executes a full industrial
 * pick-lift-transit-place-retract trajectory.
 */
export class AutoPickPlaceController {
  private stage: AutoStage = 'idle';
  private activeBlockId: string | null = null;
  private stageTimer = 0;
  private dropOffset = 0;
  private currentTarget: Vec3 = { ...HOME_TARGET };

  public reset() {
    this.stage = 'idle';
    this.activeBlockId = null;
    this.stageTimer = 0;
    this.currentTarget = { ...HOME_TARGET };
  }

  public start() {
    this.stage = 'idle';
    this.activeBlockId = null;
    this.stageTimer = 0;
  }

  public getPhaseLabel(): string {
    switch (this.stage) {
      case 'idle':
        return 'Selecting Payload';
      case 'approach_pick':
        return 'Approaching Target';
      case 'descend_pick':
        return 'Descending to Grasp';
      case 'close_grip':
        return 'Clamping Gripper';
      case 'lift_pick':
        return 'Lifting Payload';
      case 'transit_bin':
        return 'Moving to Bin';
      case 'lower_bin':
        return 'Lowering into Zone';
      case 'open_grip':
        return 'Releasing Payload';
      case 'retract_bin':
        return 'Retracting';
      case 'complete':
        return 'All Blocks Sorted';
    }
  }

  public step(blocks: SimBlock[], eePos: Vec3, dt: number): AutoCommand {
    this.stageTimer += dt;

    if (this.stage === 'idle' || this.stage === 'complete') {
      const nextBlock = blocks.find((b) => !b.sorted && !b.grasped);
      if (!nextBlock) {
        this.stage = 'complete';
        return {
          targetPos: { ...HOME_TARGET },
          wristRoll: 0,
          aperture: 1.0,
          phaseLabel: this.getPhaseLabel(),
          finished: true,
        };
      }
      this.activeBlockId = nextBlock.id;

      // Compute clean side-by-side offset if multiple blocks share a target bin (e.g. Zone A)
      const alreadyInSameBin = blocks.filter(
        (b) => b.id !== nextBlock.id && b.targetBin === nextBlock.targetBin && b.sorted
      ).length;
      this.dropOffset = alreadyInSameBin === 0 ? -0.042 : 0.042;
      this.stage = 'approach_pick';
      this.stageTimer = 0;
    }

    const block = blocks.find((b) => b.id === this.activeBlockId);
    if (!block) {
      this.stage = 'idle';
      return {
        targetPos: { ...HOME_TARGET },
        wristRoll: 0,
        aperture: 1.0,
        phaseLabel: this.getPhaseLabel(),
        finished: false,
      };
    }

    const bin = TARGET_BINS.find((t) => t.id === block.targetBin) ?? TARGET_BINS[0];
    const distTo = (p: Vec3) =>
      Math.hypot(eePos.x - p.x, eePos.y - p.y, eePos.z - p.z);

    const hoverHeight = TABLE_Y + 0.24;
    const pickPos: Vec3 = {
      x: block.position.x,
      y: block.position.y + 0.004,
      z: block.position.z,
    };
    const dropPos: Vec3 = {
      x: bin.center.x + (block.targetBin === 'A' ? this.dropOffset : 0),
      y: TABLE_Y + block.halfSize + 0.025,
      z: bin.center.z,
    };

    let aperture = 1.0;
    let wristRoll = block.yaw;

    switch (this.stage) {
      case 'approach_pick': {
        this.currentTarget = { x: pickPos.x, y: hoverHeight, z: pickPos.z };
        aperture = 1.0;
        if (distTo(this.currentTarget) < 0.032 || this.stageTimer > 2.2) {
          this.stage = 'descend_pick';
          this.stageTimer = 0;
        }
        break;
      }
      case 'descend_pick': {
        this.currentTarget = pickPos;
        aperture = 1.0;
        if (distTo(this.currentTarget) < 0.02 || this.stageTimer > 1.8) {
          this.stage = 'close_grip';
          this.stageTimer = 0;
        }
        break;
      }
      case 'close_grip': {
        this.currentTarget = pickPos;
        aperture = 0.0;
        if ((block.grasped && this.stageTimer > 0.25) || this.stageTimer > 0.7) {
          this.stage = 'lift_pick';
          this.stageTimer = 0;
        }
        break;
      }
      case 'lift_pick': {
        this.currentTarget = { x: pickPos.x, y: hoverHeight + 0.04, z: pickPos.z };
        aperture = 0.0;
        wristRoll = 0;
        if (distTo(this.currentTarget) < 0.035 || this.stageTimer > 1.6) {
          this.stage = 'transit_bin';
          this.stageTimer = 0;
        }
        break;
      }
      case 'transit_bin': {
        this.currentTarget = { x: dropPos.x, y: hoverHeight + 0.04, z: dropPos.z };
        aperture = 0.0;
        wristRoll = 0;
        if (distTo(this.currentTarget) < 0.035 || this.stageTimer > 2.2) {
          this.stage = 'lower_bin';
          this.stageTimer = 0;
        }
        break;
      }
      case 'lower_bin': {
        this.currentTarget = dropPos;
        aperture = 0.0;
        wristRoll = 0;
        if (distTo(this.currentTarget) < 0.022 || this.stageTimer > 1.6) {
          this.stage = 'open_grip';
          this.stageTimer = 0;
        }
        break;
      }
      case 'open_grip': {
        this.currentTarget = dropPos;
        aperture = 1.0;
        wristRoll = 0;
        if (this.stageTimer > 0.35) {
          this.stage = 'retract_bin';
          this.stageTimer = 0;
        }
        break;
      }
      case 'retract_bin': {
        this.currentTarget = { x: dropPos.x, y: hoverHeight, z: dropPos.z };
        aperture = 1.0;
        wristRoll = 0;
        if (distTo(this.currentTarget) < 0.04 || this.stageTimer > 1.2) {
          this.stage = 'idle';
          this.stageTimer = 0;
        }
        break;
      }
    }

    return {
      targetPos: { ...this.currentTarget },
      wristRoll,
      aperture,
      phaseLabel: this.getPhaseLabel(),
      finished: false,
    };
  }
}
