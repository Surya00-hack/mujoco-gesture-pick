import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { ServoAudioEngine } from '../audio/servoAudio';
import { AutoPickPlaceController } from '../sim/autoDemo';
import {
  clampTargetToWorkspace,
  computeForwardKinematics,
  dampJoints,
  HOME_JOINTS,
  HOME_TARGET,
  solveInverseKinematics,
  TABLE_Y,
  WORKSPACE_BOUNDS,
} from '../sim/kinematics';
import { createInitialBlocks, stepBlockPhysics } from '../sim/physics';
import type {
  CameraPreset,
  ControlMode,
  GestureType,
  JointAngles,
  SimBlock,
  TelemetrySnapshot,
  Vec3,
} from '../sim/types';
import { WebcamHandTracker } from '../vision/handTracker';
import { createLabMaterials, type LabMaterialLibrary } from './materials';
import { createRobotArmRig, type RobotArmRig } from './robotArm';
import { createLabEnvironment, type LabEnvironmentRig } from './workbench';

// Module-scope reusable scratch objects (Zero GC inside render loop)
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _camGoalPos = new THREE.Vector3();
const _camGoalTarget = new THREE.Vector3();
const _worldTmp = new THREE.Vector3();
const _prevEePos: Vec3 = { ...HOME_TARGET };

const CAMERA_PRESETS: Record<
  Exclude<CameraPreset, 'gripper'>,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  isometric: { pos: [1.18, 1.56, 1.38], target: [0.0, 0.96, 0.06] },
  top: { pos: [0.0, 2.28, 0.34], target: [0.0, 0.82, 0.1] },
  side: { pos: [-1.42, 1.24, 0.18], target: [0.02, 0.96, 0.08] },
};

function detectSoftwareWebGL(): boolean {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return true;
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
  const gpu = String(gl.getParameter(param));
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
}

export interface SceneControllerCallbacks {
  onTelemetry: (snapshot: TelemetrySnapshot) => void;
  onWebGLContextLost?: (lost: boolean) => void;
}

/**
 * Self-contained Three.js MuJoCo-inspired Robotics Simulation Engine.
 * Owns WebGLRenderer, RoomEnvironment, 6-DOF kinematics, rigid-body physics,
 * autonomous demo controller, webcam gesture bridge, and keyboard/pointer teleop.
 */
export class SceneController {
  private container: HTMLElement;
  private callbacks: SceneControllerCallbacks;
  private isSoftwareGl: boolean;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private envTexture: THREE.Texture;

  private mats: LabMaterialLibrary;
  private arm: RobotArmRig;
  private env: LabEnvironmentRig;
  private audio = new ServoAudioEngine();
  private autoDemo = new AutoPickPlaceController();
  public handTracker = new WebcamHandTracker();
  private previewCanvas: HTMLCanvasElement | null = null;

  private blocks: SimBlock[] = createInitialBlocks();
  private currentJoints: JointAngles = { ...HOME_JOINTS };
  private desiredJoints: JointAngles = { ...HOME_JOINTS };
  private targetPos: Vec3 = { ...HOME_TARGET };
  private wristRoll = 0;
  private desiredAperture = 1.0;

  private controlMode: ControlMode = 'pointer';
  private activeGesture: GestureType = 'open_palm';
  private cameraPreset: CameraPreset = 'isometric';
  private cameraTransitionActive = false;
  private directDragEnabled = true;
  private isDraggingTarget = false;

  private keysPressed = new Set<string>();
  private frameId = 0;
  private lastTickTime = performance.now();
  private lastTelemetryTime = 0;
  private simElapsed = 0;
  private disposed = false;

  // Bound event listeners for clean disposal
  private boundResize: () => void;
  private boundPointerDown: (e: PointerEvent) => void;
  private boundPointerMove: (e: PointerEvent) => void;
  private boundPointerUp: () => void;
  private boundWheel: (e: WheelEvent) => void;
  private boundKeyDown: (e: KeyboardEvent) => void;
  private boundKeyUp: (e: KeyboardEvent) => void;
  private boundContextLost: (e: Event) => void;
  private boundContextRestored: () => void;

  constructor(container: HTMLElement, callbacks: SceneControllerCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 240);

    // 1. Renderer with modern PBR color pipeline & software-WebGL guard
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2)
    );
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);

    // 2. Scene, Studio Background, Horizon-Matched Fog & RoomEnvironment
    this.scene = new THREE.Scene();
    const bgHex = 0x11151d;
    this.scene.background = new THREE.Color(bgHex);
    this.scene.fog = new THREE.FogExp2(bgHex, 0.085);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envTexture;
    pmrem.dispose();

    // 3. Camera & OrbitControls
    this.camera = new THREE.PerspectiveCamera(42, width / height, 0.04, 30);
    this.camera.position.set(...CAMERA_PRESETS.isometric.pos);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(...CAMERA_PRESETS.isometric.target);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.06;
    this.controls.minDistance = 0.55;
    this.controls.maxDistance = 4.2;
    this.controls.maxPolarAngle = Math.PI * 0.485;
    this.controls.addEventListener('start', () => {
      this.cameraTransitionActive = false;
      if (this.cameraPreset === 'gripper') {
        this.cameraPreset = 'isometric';
      }
    });
    this.controls.update();

    // 4. Three-Point Warm/Cool Robotics Studio Lighting Rig (1 crisp shadow caster)
    const hemiLight = new THREE.HemisphereLight(0xc7dcff, 0x1b2029, 0.85);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 2.2);
    keyLight.position.set(2.2, 3.8, 2.1);
    keyLight.castShadow = !this.isSoftwareGl;
    if (keyLight.castShadow) {
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.near = 0.8;
      keyLight.shadow.camera.far = 9.0;
      const d = 1.35;
      keyLight.shadow.camera.left = -d;
      keyLight.shadow.camera.right = d;
      keyLight.shadow.camera.top = d;
      keyLight.shadow.camera.bottom = -d;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7cb3f5, 0.95);
    rimLight.position.set(-2.4, 2.3, -2.2);
    this.scene.add(rimLight);

    // 5. Materials, Lab Environment & 6-DOF Robotic Arm
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.mats = createLabMaterials();
    this.env = createLabEnvironment(
      this.mats,
      this.blocks,
      maxAniso,
      !this.isSoftwareGl
    );
    this.scene.add(this.env.group);

    this.arm = createRobotArmRig(this.mats, !this.isSoftwareGl);
    this.scene.add(this.arm.root);
    this.scene.add(this.arm.targetReticle);
    this.scene.add(this.arm.dropLine);
    this.scene.add(this.arm.tableCrosshair);

    // Initial pose sync
    const initEe = computeForwardKinematics(this.currentJoints);
    this.arm.updatePose(
      this.currentJoints,
      this.currentJoints.aperture,
      false,
      this.targetPos,
      initEe
    );

    // Pre-warm shaders once on hardware GPU
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind events
    this.boundResize = this.handleResize.bind(this);
    this.boundPointerDown = this.handlePointerDown.bind(this);
    this.boundPointerMove = this.handlePointerMove.bind(this);
    this.boundPointerUp = this.handlePointerUp.bind(this);
    this.boundWheel = this.handleWheel.bind(this);
    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyUp = this.handleKeyUp.bind(this);
    this.boundContextLost = (e: Event) => {
      e.preventDefault();
      this.callbacks.onWebGLContextLost?.(true);
    };
    this.boundContextRestored = () => {
      this.callbacks.onWebGLContextLost?.(false);
    };

    window.addEventListener('resize', this.boundResize);
    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.boundPointerDown);
    dom.addEventListener('pointermove', this.boundPointerMove);
    window.addEventListener('pointerup', this.boundPointerUp);
    dom.addEventListener('wheel', this.boundWheel, { passive: false });
    dom.addEventListener('webglcontextlost', this.boundContextLost);
    dom.addEventListener('webglcontextrestored', this.boundContextRestored);

    // Start loop
    this.lastTickTime = performance.now();
    this.tick();
  }

  // =========================================================================
  // PUBLIC CONTROL API (Called from React Dock UI without re-mounting WebGL)
  // =========================================================================

  public setControlMode(mode: ControlMode): void {
    this.controlMode = mode;
    if (mode === 'auto') {
      this.autoDemo.start();
    } else if (mode === 'pointer') {
      this.activeGesture = this.desiredAperture < 0.45 ? 'pinch' : 'open_palm';
    }
    this.controls.enabled = !this.isDraggingTarget;
  }

  public setDirectDragEnabled(enabled: boolean): void {
    this.directDragEnabled = enabled;
  }

  public setPreviewCanvas(canvas: HTMLCanvasElement | null): void {
    this.previewCanvas = canvas;
  }

  public setTargetPosition(partial: Partial<Vec3>): void {
    if (this.controlMode === 'auto') {
      this.controlMode = 'pointer';
    }
    this.targetPos = clampTargetToWorkspace({
      x: partial.x ?? this.targetPos.x,
      y: partial.y ?? this.targetPos.y,
      z: partial.z ?? this.targetPos.z,
    });
  }

  public setWristRoll(rollRad: number): void {
    this.wristRoll = THREE.MathUtils.clamp(rollRad, -Math.PI, Math.PI);
  }

  public setAperture(aperture: number): void {
    const prevClosed = this.desiredAperture < 0.45;
    this.desiredAperture = THREE.MathUtils.clamp(aperture, 0, 1);
    const nowClosed = this.desiredAperture < 0.45;
    if (prevClosed !== nowClosed) {
      this.audio.playGripperActuate(nowClosed);
    }
    this.activeGesture = nowClosed ? 'pinch' : 'open_palm';
  }

  public toggleGripper(): void {
    this.setAperture(this.desiredAperture < 0.45 ? 1.0 : 0.0);
  }

  public triggerSimulatedGesture(gesture: GestureType): void {
    if (this.controlMode === 'auto') {
      this.controlMode = 'pointer';
    }
    this.activeGesture = gesture;
    if (gesture === 'pinch') {
      this.setAperture(0.0);
    } else if (gesture === 'open_palm') {
      this.setAperture(1.0);
    } else if (gesture === 'fist') {
      // Lock grasp & safely elevate payload above workbench
      this.setAperture(0.0);
      this.targetPos = clampTargetToWorkspace({
        ...this.targetPos,
        y: Math.max(this.targetPos.y, TABLE_Y + 0.28),
      });
    } else if (gesture === 'peace') {
      this.wristRoll = ((this.wristRoll + Math.PI / 4 + Math.PI) % (Math.PI * 2)) - Math.PI;
    }
  }

  public setJointOverride(key: keyof JointAngles, value: number): void {
    this.controlMode = 'joints';
    this.desiredJoints[key] = value;
    if (key === 'aperture') {
      this.desiredAperture = value;
    }
    const fk = computeForwardKinematics(this.desiredJoints);
    this.targetPos = fk;
  }

  public goHome(): void {
    if (this.controlMode === 'auto') {
      this.controlMode = 'pointer';
    }
    this.targetPos = { ...HOME_TARGET };
    this.wristRoll = 0;
    this.setAperture(1.0);
    this.desiredJoints = { ...HOME_JOINTS };
  }

  public resetBlocks(): void {
    this.autoDemo.reset();
    const fresh = createInitialBlocks();
    for (let i = 0; i < this.blocks.length; i++) {
      Object.assign(this.blocks[i], fresh[i]);
    }
    this.goHome();
    this.simElapsed = 0;
  }

  public setCameraPreset(preset: CameraPreset): void {
    this.cameraPreset = preset;
    if (preset !== 'gripper') {
      const p = CAMERA_PRESETS[preset];
      _camGoalPos.set(...p.pos);
      _camGoalTarget.set(...p.target);
      this.cameraTransitionActive = true;
    } else {
      this.cameraTransitionActive = false;
    }
  }

  public setAudioEnabled(enabled: boolean): void {
    this.audio.setEnabled(enabled);
  }

  public snapAboveBlock(blockId: string): void {
    const b = this.blocks.find((item) => item.id === blockId);
    if (!b) return;
    if (this.controlMode === 'auto') {
      this.controlMode = 'pointer';
    }
    this.targetPos = clampTargetToWorkspace({
      x: b.position.x,
      y: b.position.y + 0.015,
      z: b.position.z,
    });
    this.wristRoll = b.yaw;
  }

  // =========================================================================
  // POINTER & KEYBOARD TELEOPERATION HANDLERS
  // =========================================================================

  private raycastTablePoint(e: PointerEvent): Vec3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    _pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    _pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    _raycaster.setFromCamera(_pointerNdc, this.camera);
    _raycaster.layers.set(1);
    const hits = _raycaster.intersectObject(this.env.tableRaycastMesh, false);
    if (hits.length === 0) return null;
    const pt = hits[0].point;
    return { x: pt.x, y: this.targetPos.y, z: pt.z };
  }

  private handlePointerDown(e: PointerEvent): void {
    // Allow direct target dragging with Shift+LeftClick or LeftClick when in direct pointer teleop
    const wantTeleopDrag =
      this.controlMode === 'pointer' &&
      e.button === 0 &&
      (e.shiftKey || this.directDragEnabled);

    if (!wantTeleopDrag) return;

    const pt = this.raycastTablePoint(e);
    if (!pt) return;

    // Check if user clicked right over a block — snap gently onto block's XZ center
    let snapped = pt;
    for (const b of this.blocks) {
      if (!b.grasped && Math.hypot(b.position.x - pt.x, b.position.z - pt.z) < 0.065) {
        snapped = { x: b.position.x, y: this.targetPos.y, z: b.position.z };
        break;
      }
    }

    this.isDraggingTarget = true;
    this.controls.enabled = false;
    this.targetPos = clampTargetToWorkspace(snapped);
  }

  private handlePointerMove(e: PointerEvent): void {
    if (!this.isDraggingTarget) return;
    const pt = this.raycastTablePoint(e);
    if (!pt) return;
    this.targetPos = clampTargetToWorkspace(pt);
  }

  private handlePointerUp(): void {
    if (this.isDraggingTarget) {
      this.isDraggingTarget = false;
      this.controls.enabled = true;
    }
  }

  private handleWheel(e: WheelEvent): void {
    // Shift + Scroll (or Scroll while dragging target) adjusts gripper height Z
    if (e.shiftKey || this.isDraggingTarget) {
      e.preventDefault();
      const deltaY = -Math.sign(e.deltaY) * 0.025;
      this.targetPos = clampTargetToWorkspace({
        ...this.targetPos,
        y: this.targetPos.y + deltaY,
      });
    }
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement
    ) {
      return;
    }
    this.keysPressed.add(e.code);

    if (e.code === 'Space') {
      e.preventDefault();
      this.toggleGripper();
    } else if (e.code === 'KeyR') {
      this.resetBlocks();
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keysPressed.delete(e.code);
  }

  private handleResize(): void {
    if (this.disposed) return;
    const width = Math.max(this.container.clientWidth, 320);
    const height = Math.max(this.container.clientHeight, 240);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  // =========================================================================
  // MAIN SIMULATION & RENDER LOOP (GPU rAF + Software-WebGL afterDraw Pacing)
  // =========================================================================

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const dt = Math.min((now - this.lastTickTime) / 1000, 0.05);
    this.lastTickTime = now;

    // 1. Update inputs based on active control mode
    this.stepControls(dt);

    // 2. Compute desired joint angles (IK or manual joint sliders)
    if (this.controlMode !== 'joints') {
      this.desiredJoints = solveInverseKinematics(
        this.targetPos,
        this.wristRoll,
        this.desiredAperture
      );
    }

    // 3. Smoothly damp physical robot joints & modulate procedural servo acoustics
    const prevEe = computeForwardKinematics(this.currentJoints);
    _prevEePos.x = prevEe.x;
    _prevEePos.y = prevEe.y;
    _prevEePos.z = prevEe.z;

    const jointSpeed = dampJoints(this.currentJoints, this.desiredJoints, dt, 11.5);
    this.audio.updateServoSpeed(jointSpeed);

    const eePos = computeForwardKinematics(this.currentJoints);
    const eeWorldYaw = this.currentJoints.q1 + this.currentJoints.q5;

    // 4. Step rigid-body payload physics & grasp clamping
    const phys = stepBlockPhysics(
      this.blocks,
      eePos,
      _prevEePos,
      eeWorldYaw,
      this.desiredAperture,
      this.currentJoints.aperture,
      dt
    );

    if (phys.impactStrength > 0.08) {
      this.audio.playBlockImpact(phys.impactStrength);
    }
    if (phys.justSorted) {
      this.audio.playSortedChime();
    }

    const sortedCount = this.blocks.filter((b) => b.sorted).length;
    if (sortedCount < this.blocks.length) {
      this.simElapsed += dt;
    }

    // 5. Sync 3D visuals (robot arm, parallel fingers, reticle, blocks, shadows)
    this.arm.updatePose(
      this.currentJoints,
      phys.effectiveAperture,
      Boolean(phys.graspedBlock),
      this.targetPos,
      eePos
    );
    this.env.syncBlocks(this.blocks);

    // 6. Camera choreography (smooth preset transitions or Gripper POV cam)
    if (this.cameraPreset === 'gripper') {
      this.arm.j5Group.getWorldPosition(_worldTmp);
      this.camera.position.lerp(
        _camGoalPos.set(_worldTmp.x, _worldTmp.y + 0.06, _worldTmp.z - 0.16),
        1 - Math.exp(-8 * dt)
      );
      this.controls.target.lerp(
        _camGoalTarget.set(eePos.x, TABLE_Y, eePos.z + 0.02),
        1 - Math.exp(-10 * dt)
      );
      this.controls.update();
    } else if (this.cameraTransitionActive) {
      const alpha = 1 - Math.exp(-6.5 * dt);
      this.camera.position.lerp(_camGoalPos, alpha);
      this.controls.target.lerp(_camGoalTarget, alpha);
      this.controls.update();
      if (
        this.camera.position.distanceTo(_camGoalPos) < 0.01 &&
        this.controls.target.distanceTo(_camGoalTarget) < 0.01
      ) {
        this.cameraTransitionActive = false;
      }
    } else {
      this.controls.update();
    }

    // 7. Render frame
    this.renderer.render(this.scene, this.camera);

    // 8. Push throttled telemetry snapshot (~12 Hz) to React HUD
    if (now - this.lastTelemetryTime > 85) {
      this.lastTelemetryTime = now;
      this.callbacks.onTelemetry({
        eePos,
        targetPos: { ...this.targetPos },
        joints: { ...this.currentJoints },
        gesture: this.activeGesture,
        graspedBlockName: phys.graspedBlock?.name ?? null,
        sortedCount,
        totalBlocks: this.blocks.length,
        allSorted: sortedCount === this.blocks.length,
        controlMode: this.controlMode,
        autoPhase:
          this.controlMode === 'auto' ? this.autoDemo.getPhaseLabel() : '',
        elapsedSeconds: this.simElapsed,
      });
    }

    // 9. Schedule next frame safely
    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private stepControls(dt: number): void {
    // Keyboard continuous Cartesian jog (works in pointer mode)
    if (this.controlMode === 'pointer') {
      const speed = 0.48 * dt;
      let dx = 0;
      let dy = 0;
      let dz = 0;
      if (this.keysPressed.has('KeyA') || this.keysPressed.has('ArrowLeft')) dx -= speed;
      if (this.keysPressed.has('KeyD') || this.keysPressed.has('ArrowRight')) dx += speed;
      if (this.keysPressed.has('KeyW') || this.keysPressed.has('ArrowUp')) dz -= speed;
      if (this.keysPressed.has('KeyS') || this.keysPressed.has('ArrowDown')) dz += speed;
      if (this.keysPressed.has('KeyE')) dy += speed;
      if (this.keysPressed.has('KeyQ')) dy -= speed;

      if (dx !== 0 || dy !== 0 || dz !== 0) {
        this.targetPos = clampTargetToWorkspace({
          x: this.targetPos.x + dx,
          y: this.targetPos.y + dy,
          z: this.targetPos.z + dz,
        });
      }
    }

    // Autonomous pick-and-place trajectory execution
    if (this.controlMode === 'auto') {
      const eeNow = computeForwardKinematics(this.currentJoints);
      const cmd = this.autoDemo.step(this.blocks, eeNow, dt);
      this.targetPos = clampTargetToWorkspace(cmd.targetPos);
      this.wristRoll = cmd.wristRoll;
      this.desiredAperture = cmd.aperture;
      this.activeGesture = cmd.aperture < 0.45 ? 'pinch' : 'open_palm';
    }

    // Live Webcam Hand Tracking
    if (this.handTracker.isActive()) {
      const frame = this.handTracker.processFrame(this.previewCanvas);
      if (this.controlMode === 'webcam' && frame.detected) {
        this.activeGesture = frame.gesture;

        const mappedX = THREE.MathUtils.lerp(
          WORKSPACE_BOUNDS.minX,
          WORKSPACE_BOUNDS.maxX,
          THREE.MathUtils.clamp((frame.nx - 0.12) / 0.76, 0, 1)
        );
        const mappedY = THREE.MathUtils.lerp(
          WORKSPACE_BOUNDS.maxY - 0.06,
          WORKSPACE_BOUNDS.minY,
          THREE.MathUtils.clamp((frame.ny - 0.15) / 0.72, 0, 1)
        );
        const mappedZ = THREE.MathUtils.lerp(
          WORKSPACE_BOUNDS.minZ,
          WORKSPACE_BOUNDS.maxZ,
          frame.nz
        );

        this.targetPos = clampTargetToWorkspace({
          x: mappedX,
          y: frame.gesture === 'fist' ? Math.max(mappedY, TABLE_Y + 0.28) : mappedY,
          z: mappedZ,
        });

        if (frame.gesture === 'pinch' || frame.gesture === 'fist') {
          this.setAperture(0.0);
        } else if (frame.gesture === 'open_palm') {
          this.setAperture(1.0);
        } else if (frame.gesture === 'peace') {
          this.wristRoll = THREE.MathUtils.clamp(frame.rollAngle, -Math.PI, Math.PI);
        }
      }
    }
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.boundResize);
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('pointerup', this.boundPointerUp);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.boundPointerDown);
    dom.removeEventListener('pointermove', this.boundPointerMove);
    dom.removeEventListener('wheel', this.boundWheel);
    dom.removeEventListener('webglcontextlost', this.boundContextLost);
    dom.removeEventListener('webglcontextrestored', this.boundContextRestored);

    this.handTracker.stop();
    this.audio.dispose();
    this.controls.dispose();
    this.arm.dispose();
    this.env.dispose();
    this.mats.dispose();
    this.envTexture.dispose();
    this.renderer.dispose();

    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
