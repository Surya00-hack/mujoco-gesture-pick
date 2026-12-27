import * as THREE from 'three';
import {
  ARM_D1,
  ARM_L1,
  ARM_L2,
  ARM_L_TOOL,
  BASE_POS,
  TABLE_Y,
} from '../sim/kinematics';
import type { JointAngles, Vec3 } from '../sim/types';
import type { LabMaterialLibrary } from './materials';

export interface RobotArmRig {
  root: THREE.Group;
  j1Group: THREE.Group;
  j2Group: THREE.Group;
  j3Group: THREE.Group;
  j4Group: THREE.Group;
  j5Group: THREE.Group;
  leftFinger: THREE.Group;
  rightFinger: THREE.Group;
  gripperTipAnchor: THREE.Object3D;
  targetReticle: THREE.Group;
  dropLine: THREE.Line;
  tableCrosshair: THREE.Group;
  updatePose: (
    joints: JointAngles,
    effectiveAperture: number,
    isGrasping: boolean,
    targetPos: Vec3,
    eePos: Vec3
  ) => void;
  dispose: () => void;
}

const _mat4 = new THREE.Matrix4();
const _colorGrasp = new THREE.Color(0x22c55e);
const _colorIdle = new THREE.Color(0xf59e0b);
const _colorClosing = new THREE.Color(0x38bdf8);

/**
 * Helper to create a beveled extruded structural link strut for realistic
 * industrial robot arm geometry instead of flat boxes.
 */
function createLinkStrutGeometry(
  length: number,
  bottomRadius: number,
  topRadius: number,
  depth: number
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, bottomRadius, Math.PI, Math.PI * 2, false);
  shape.lineTo(topRadius, length);
  shape.absarc(0, length, topRadius, 0, Math.PI, false);
  shape.lineTo(-bottomRadius, 0);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.005,
    bevelSegments: 3,
    curveSegments: 16,
  });
  // Center along Z
  geo.translate(0, 0, -depth / 2);
  return geo;
}

/**
 * Builds a multi-part composite 6-DOF collaborative manipulator inspired by
 * Franka Emika Panda / UR5e industrial arms with harmonic drive drums,
 * sculpted beveled struts, braided cable conduits, and a parallel-jaw gripper.
 */
export function createRobotArmRig(
  mats: LabMaterialLibrary,
  castShadows: boolean
): RobotArmRig {
  const geometries: THREE.BufferGeometry[] = [];
  const extraMaterials: THREE.Material[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    extraMaterials.push(m);
    return m;
  };

  const makeMesh = (
    geo: THREE.BufferGeometry,
    mat: THREE.Material
  ): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = castShadows;
    m.receiveShadow = castShadows;
    return m;
  };

  const root = new THREE.Group();
  root.position.set(BASE_POS.x, BASE_POS.y, BASE_POS.z);

  // =========================================================================
  // 0. PEDESTAL BASE (Static mounting flange bolted to optical breadboard)
  // =========================================================================
  const flangePlate = makeMesh(
    trackGeo(new THREE.CylinderGeometry(0.115, 0.125, 0.022, 32)),
    mats.anodizedGraphite
  );
  flangePlate.position.y = 0.011;
  root.add(flangePlate);

  // 8 instanced hex socket cap bolts around base perimeter
  const boltGeo = trackGeo(new THREE.CylinderGeometry(0.0065, 0.0065, 0.012, 6));
  const boltInst = new THREE.InstancedMesh(boltGeo, mats.brushedSteel, 8);
  boltInst.castShadow = castShadows;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    _mat4.makeTranslation(Math.cos(a) * 0.102, 0.024, Math.sin(a) * 0.102);
    boltInst.setMatrixAt(i, _mat4);
  }
  boltInst.instanceMatrix.needsUpdate = true;
  boltInst.computeBoundingSphere();
  root.add(boltInst);

  // Lower cast column
  const pedestalCol = makeMesh(
    trackGeo(new THREE.CylinderGeometry(0.082, 0.094, 0.11, 32)),
    mats.porcelainShell
  );
  pedestalCol.position.y = 0.077;
  root.add(pedestalCol);

  // Status halo ring embedded between pedestal and waist turret
  const statusRing = makeMesh(
    trackGeo(new THREE.TorusGeometry(0.083, 0.0045, 12, 40)),
    mats.statusHalo
  );
  statusRing.rotation.x = Math.PI / 2;
  statusRing.position.y = 0.132;
  root.add(statusRing);

  // Rear umbilical power & Ethernet junction box
  const powerBox = makeMesh(
    trackGeo(new THREE.BoxGeometry(0.068, 0.056, 0.044)),
    mats.anodizedGraphite
  );
  powerBox.position.set(0, 0.06, -0.095);
  root.add(powerBox);

  // =========================================================================
  // 1. JOINT 1 — WAIST YAW TURRET (rotates around +Y)
  // =========================================================================
  const j1Group = new THREE.Group();
  root.add(j1Group);

  const turretCollar = makeMesh(
    trackGeo(new THREE.CylinderGeometry(0.084, 0.084, 0.028, 32)),
    mats.anodizedGraphite
  );
  turretCollar.position.y = 0.146;
  j1Group.add(turretCollar);

  const turretBody = makeMesh(
    trackGeo(new THREE.CylinderGeometry(0.076, 0.082, 0.095, 28)),
    mats.porcelainShell
  );
  turretBody.position.y = 0.206;
  j1Group.add(turretBody);

  // Dual shoulder yoke ears supporting Joint 2 transverse axle
  const yokeGeo = trackGeo(createLinkStrutGeometry(0.08, 0.052, 0.046, 0.024));
  const leftYoke = makeMesh(yokeGeo, mats.anodizedGraphite);
  leftYoke.rotation.y = Math.PI / 2;
  leftYoke.position.set(-0.062, 0.2, 0);
  j1Group.add(leftYoke);

  const rightYoke = makeMesh(yokeGeo, mats.anodizedGraphite);
  rightYoke.rotation.y = Math.PI / 2;
  rightYoke.position.set(0.062, 0.2, 0);
  j1Group.add(rightYoke);

  // Shoulder harmonic-drive end caps (anodized bronze)
  const capGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.036, 0.012, 24));
  const leftShoulderCap = makeMesh(capGeo, mats.anodizedBronze);
  leftShoulderCap.rotation.z = Math.PI / 2;
  leftShoulderCap.position.set(-0.082, ARM_D1, 0);
  j1Group.add(leftShoulderCap);

  const rightShoulderCap = makeMesh(capGeo, mats.anodizedBronze);
  rightShoulderCap.rotation.z = Math.PI / 2;
  rightShoulderCap.position.set(0.082, ARM_D1, 0);
  j1Group.add(rightShoulderCap);

  // =========================================================================
  // 2. JOINT 2 — SHOULDER PITCH & UPPER ARM (extends along +Y by ARM_L1)
  // =========================================================================
  const j2Group = new THREE.Group();
  j2Group.position.set(0, ARM_D1, 0);
  j1Group.add(j2Group);

  // Central transverse servo drum
  const shoulderDrum = makeMesh(
    trackGeo(new THREE.CylinderGeometry(0.054, 0.054, 0.148, 28)),
    mats.anodizedGraphite
  );
  shoulderDrum.rotation.z = Math.PI / 2;
  j2Group.add(shoulderDrum);

  // Sculpted beveled upper arm core housing (porcelain white)
  const upperCoreGeo = trackGeo(createLinkStrutGeometry(ARM_L1, 0.048, 0.038, 0.064));
  const upperCore = makeMesh(upperCoreGeo, mats.porcelainShell);
  upperCore.rotation.y = Math.PI / 2;
  j2Group.add(upperCore);

  // Side machined stiffening ribs (dark graphite)
  const ribGeo = trackGeo(new THREE.BoxGeometry(0.014, ARM_L1 * 0.62, 0.024));
  const leftRib = makeMesh(ribGeo, mats.anodizedGraphite);
  leftRib.position.set(-0.04, ARM_L1 * 0.48, 0);
  j2Group.add(leftRib);

  const rightRib = makeMesh(ribGeo, mats.anodizedGraphite);
  rightRib.position.set(0.04, ARM_L1 * 0.48, 0);
  j2Group.add(rightRib);

  // Braided flexible cable conduit routed along rear of upper arm
  const upperCableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.048, 0.04, -0.028),
    new THREE.Vector3(-0.056, ARM_L1 * 0.35, -0.058),
    new THREE.Vector3(-0.052, ARM_L1 * 0.72, -0.052),
    new THREE.Vector3(-0.042, ARM_L1 - 0.03, -0.025),
  ]);
  const upperCable = makeMesh(
    trackGeo(new THREE.TubeGeometry(upperCableCurve, 20, 0.0085, 8, false)),
    mats.braidedCable
  );
  j2Group.add(upperCable);

  // =========================================================================
  // 3. JOINT 3 — ELBOW PITCH & FOREARM (extends along +Y by ARM_L2)
  // =========================================================================
  const j3Group = new THREE.Group();
  j3Group.position.set(0, ARM_L1, 0);
  j2Group.add(j3Group);

  const elbowDrum = makeMesh(
    trackGeo(new THREE.CylinderGeometry(0.046, 0.046, 0.118, 28)),
    mats.anodizedGraphite
  );
  elbowDrum.rotation.z = Math.PI / 2;
  j3Group.add(elbowDrum);

  const elbowCapGeo = trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.01, 24));
  const leftElbowCap = makeMesh(elbowCapGeo, mats.anodizedBronze);
  leftElbowCap.rotation.z = Math.PI / 2;
  leftElbowCap.position.set(-0.062, 0, 0);
  j3Group.add(leftElbowCap);

  const rightElbowCap = makeMesh(elbowCapGeo, mats.anodizedBronze);
  rightElbowCap.rotation.z = Math.PI / 2;
  rightElbowCap.position.set(0.062, 0, 0);
  j3Group.add(rightElbowCap);

  // Tapered forearm shell
  const forearmGeo = trackGeo(createLinkStrutGeometry(ARM_L2, 0.04, 0.028, 0.052));
  const forearmCore = makeMesh(forearmGeo, mats.porcelainShell);
  forearmCore.rotation.y = Math.PI / 2;
  j3Group.add(forearmCore);

  // Forearm stainless steel cuff collar near wrist
  const forearmCuff = makeMesh(
    trackGeo(new THREE.CylinderGeometry(0.033, 0.036, 0.038, 24)),
    mats.brushedSteel
  );
  forearmCuff.position.y = ARM_L2 * 0.78;
  j3Group.add(forearmCuff);

  // Secondary forearm flex conduit
  const forearmCableCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.038, 0.03, -0.02),
    new THREE.Vector3(0.044, ARM_L2 * 0.45, -0.044),
    new THREE.Vector3(0.034, ARM_L2 - 0.04, -0.022),
  ]);
  const forearmCable = makeMesh(
    trackGeo(new THREE.TubeGeometry(forearmCableCurve, 16, 0.0065, 8, false)),
    mats.braidedCable
  );
  j3Group.add(forearmCable);

  // =========================================================================
  // 4. JOINT 4 — WRIST PITCH (keeps gripper aligned straight downward)
  // =========================================================================
  const j4Group = new THREE.Group();
  j4Group.position.set(0, ARM_L2, 0);
  j3Group.add(j4Group);

  const wristDrum = makeMesh(
    trackGeo(new THREE.CylinderGeometry(0.034, 0.034, 0.088, 24)),
    mats.anodizedGraphite
  );
  wristDrum.rotation.z = Math.PI / 2;
  j4Group.add(wristDrum);

  const wristCapGeo = trackGeo(new THREE.CylinderGeometry(0.021, 0.021, 0.008, 20));
  const leftWristCap = makeMesh(wristCapGeo, mats.anodizedBronze);
  leftWristCap.rotation.z = Math.PI / 2;
  leftWristCap.position.set(-0.046, 0, 0);
  j4Group.add(leftWristCap);

  const rightWristCap = makeMesh(wristCapGeo, mats.anodizedBronze);
  rightWristCap.rotation.z = Math.PI / 2;
  rightWristCap.position.set(0.046, 0, 0);
  j4Group.add(rightWristCap);

  // Tool flange neck extending along +Y (which points straight DOWN at cumulative pitch PI)
  const wristNeck = makeMesh(
    trackGeo(new THREE.CylinderGeometry(0.028, 0.032, 0.056, 24)),
    mats.porcelainShell
  );
  wristNeck.position.y = 0.028;
  j4Group.add(wristNeck);

  // =========================================================================
  // 5. JOINT 5 — WRIST ROLL & PARALLEL-JAW SERVO GRIPPER
  // =========================================================================
  const j5Group = new THREE.Group();
  j5Group.position.set(0, 0.056, 0);
  j4Group.add(j5Group);

  // ISO tool flange ring
  const isoFlange = makeMesh(
    trackGeo(new THREE.CylinderGeometry(0.034, 0.034, 0.014, 24)),
    mats.brushedSteel
  );
  isoFlange.position.y = 0.007;
  j5Group.add(isoFlange);

  // Parallel-jaw electric actuator block
  const gripperBody = makeMesh(
    trackGeo(new THREE.BoxGeometry(0.138, 0.046, 0.046)),
    mats.anodizedGraphite
  );
  gripperBody.position.y = 0.037;
  j5Group.add(gripperBody);

  // Linear precision slide rail (brushed steel)
  const slideRail = makeMesh(
    trackGeo(new THREE.BoxGeometry(0.146, 0.014, 0.024)),
    mats.brushedSteel
  );
  slideRail.position.y = 0.062;
  j5Group.add(slideRail);

  // Accent plates on gripper actuator
  const gripperFace = makeMesh(
    trackGeo(new THREE.BoxGeometry(0.052, 0.026, 0.05)),
    mats.porcelainShell
  );
  gripperFace.position.y = 0.037;
  j5Group.add(gripperFace);

  // Build composite left & right parallel fingers
  const buildFinger = (sign: 1 | -1): THREE.Group => {
    const fg = new THREE.Group();
    // Carriage block on linear rail
    const carriage = makeMesh(
      trackGeo(new THREE.BoxGeometry(0.022, 0.022, 0.032)),
      mats.brushedSteel
    );
    carriage.position.set(sign * 0.005, 0.072, 0);
    fg.add(carriage);

    // Main aluminum finger blade
    const blade = makeMesh(
      trackGeo(new THREE.BoxGeometry(0.013, 0.074, 0.024)),
      mats.porcelainShell
    );
    blade.position.set(sign * 0.007, 0.114, 0);
    fg.add(blade);

    // Vulcanized high-friction rubber inner pad (faces inward toward grasped block)
    const pad = makeMesh(
      trackGeo(new THREE.BoxGeometry(0.007, 0.054, 0.026)),
      mats.vulcanizedRubber
    );
    pad.position.set(-sign * 0.002, 0.122, 0);
    fg.add(pad);

    // Tip bevel cap
    const tip = makeMesh(
      trackGeo(new THREE.BoxGeometry(0.012, 0.01, 0.024)),
      mats.anodizedBronze
    );
    tip.position.set(sign * 0.004, 0.152, 0);
    fg.add(tip);

    return fg;
  };

  const leftFinger = buildFinger(-1);
  const rightFinger = buildFinger(1);
  j5Group.add(leftFinger);
  j5Group.add(rightFinger);

  // Exact gripper center anchor at ARM_L_TOOL (0.195 - 0.056 = 0.139 in j5 local Y)
  const gripperTipAnchor = new THREE.Object3D();
  gripperTipAnchor.position.set(0, ARM_L_TOOL - 0.056, 0);
  j5Group.add(gripperTipAnchor);

  // =========================================================================
  // 6. 3D IK TARGET RETICLE & LASER ALIGNMENT PROJECTION ON TABLE
  // =========================================================================
  const targetReticle = new THREE.Group();
  const ringMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  const ringMesh = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.028, 0.035, 32)),
    ringMat
  );
  ringMesh.rotation.x = -Math.PI / 2;
  targetReticle.add(ringMesh);

  const centerDot = new THREE.Mesh(
    trackGeo(new THREE.SphereGeometry(0.006, 12, 12)),
    trackMat(
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.85,
      })
    )
  );
  targetReticle.add(centerDot);

  // Vertical dashed alignment drop line from EE down to tabletop
  const linePositions = new Float32Array(6);
  const lineGeo = trackGeo(new THREE.BufferGeometry());
  lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
  const dropLineMat = trackMat(
    new THREE.LineDashedMaterial({
      color: 0xf59e0b,
      dashSize: 0.018,
      gapSize: 0.012,
      transparent: true,
      opacity: 0.55,
    })
  );
  const dropLine = new THREE.Line(lineGeo, dropLineMat);

  // Subtle projected alignment crosshair right on tabletop directly below gripper
  const tableCrosshair = new THREE.Group();
  const crossMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.45,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const crossRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.038, 0.043, 32)),
    crossMat
  );
  crossRing.rotation.x = -Math.PI / 2;
  tableCrosshair.add(crossRing);

  const crossBarGeo = trackGeo(new THREE.PlaneGeometry(0.024, 0.003));
  for (let i = 0; i < 4; i++) {
    const bar = new THREE.Mesh(crossBarGeo, crossMat);
    bar.rotation.x = -Math.PI / 2;
    const angle = (i * Math.PI) / 2;
    bar.rotation.z = angle;
    bar.position.set(Math.cos(angle) * 0.052, 0, Math.sin(angle) * 0.052);
    tableCrosshair.add(bar);
  }

  const updatePose = (
    joints: JointAngles,
    effectiveAperture: number,
    isGrasping: boolean,
    targetPos: Vec3,
    eePos: Vec3
  ) => {
    j1Group.rotation.y = joints.q1;
    j2Group.rotation.x = joints.q2;
    j3Group.rotation.x = joints.q3;
    j4Group.rotation.x = joints.q4;
    j5Group.rotation.y = joints.q5;

    // Parallel jaw separation: closed = 0.008 m half-gap, open = 0.058 m half-gap
    // At effectiveAperture = 0.54 (grasping 7.2cm block): 0.008 + 0.54 * 0.054 = 0.037m (flush with 0.036m half-block!)
    const halfGap = 0.008 + THREE.MathUtils.clamp(effectiveAperture, 0, 1) * 0.054;
    leftFinger.position.x = -halfGap;
    rightFinger.position.x = halfGap;

    // Update static status halo color based on grasp state (no pulsing!)
    const targetColor = isGrasping
      ? _colorGrasp
      : joints.aperture < 0.45
        ? _colorClosing
        : _colorIdle;
    mats.statusHalo.color.copy(targetColor);
    mats.statusHalo.emissive.copy(targetColor);
    ringMat.color.copy(targetColor);
    crossMat.color.copy(targetColor);
    dropLineMat.color.copy(targetColor);

    // Update target reticle and vertical laser projection
    targetReticle.position.set(targetPos.x, targetPos.y, targetPos.z);

    const posAttr = lineGeo.attributes.position as THREE.BufferAttribute;
    posAttr.setXYZ(0, eePos.x, eePos.y - 0.02, eePos.z);
    posAttr.setXYZ(1, eePos.x, TABLE_Y + 0.003, eePos.z);
    posAttr.needsUpdate = true;
    dropLine.computeLineDistances();

    tableCrosshair.position.set(eePos.x, TABLE_Y + 0.003, eePos.z);
  };

  return {
    root,
    j1Group,
    j2Group,
    j3Group,
    j4Group,
    j5Group,
    leftFinger,
    rightFinger,
    gripperTipAnchor,
    targetReticle,
    dropLine,
    tableCrosshair,
    updatePose,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of extraMaterials) m.dispose();
    },
  };
}
