import * as THREE from 'three';
import {
  TABLE_Y,
  WORKBENCH_DEPTH,
  WORKBENCH_THICKNESS,
  WORKBENCH_WIDTH,
} from '../sim/kinematics';
import { TARGET_BINS } from '../sim/physics';
import type { BinId, SimBlock } from '../sim/types';
import type { LabMaterialLibrary } from './materials';
import {
  createBreadboardTexture,
  createContactShadowTexture,
  createMujocoFloorTexture,
  createZonePadTexture,
} from './textures';

export interface PayloadVisual {
  id: string;
  group: THREE.Group;
  shadowPlane: THREE.Mesh;
  ringMat: THREE.MeshStandardMaterial;
}

export interface LabEnvironmentRig {
  group: THREE.Group;
  payloadVisuals: Map<string, PayloadVisual>;
  zoneGlowMats: Map<BinId, THREE.MeshStandardMaterial>;
  tableRaycastMesh: THREE.Mesh;
  syncBlocks: (blocks: SimBlock[]) => void;
  dispose: () => void;
}

/**
 * Helper to create a beveled rounded-square extrusion for industrial payload modules.
 */
function createRoundedSquareExtrude(
  halfSize: number,
  height: number,
  cornerRadius: number
): THREE.ExtrudeGeometry {
  const s = halfSize - cornerRadius;
  const shape = new THREE.Shape();
  shape.moveTo(-s, -halfSize);
  shape.lineTo(s, -halfSize);
  shape.quadraticCurveTo(halfSize, -halfSize, halfSize, -s);
  shape.lineTo(halfSize, s);
  shape.quadraticCurveTo(halfSize, halfSize, s, halfSize);
  shape.lineTo(-s, halfSize);
  shape.quadraticCurveTo(-halfSize, halfSize, -halfSize, s);
  shape.lineTo(-halfSize, -s);
  shape.quadraticCurveTo(-halfSize, -halfSize, -s, -halfSize);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.0035,
    bevelSegments: 2,
    curveSegments: 8,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -height / 2, 0);
  return geo;
}

/**
 * Builds the MuJoCo-inspired lab studio floor, optical breadboard workbench,
 * 3-bay sorting tray, staging corner brackets, and composite payload modules.
 */
export function createLabEnvironment(
  mats: LabMaterialLibrary,
  initialBlocks: SimBlock[],
  maxAnisotropy: number,
  castShadows: boolean
): LabEnvironmentRig {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  // =========================================================================
  // 1. STUDIO CHECKERED FLOOR (y = 0)
  // =========================================================================
  const floorTex = trackTex(createMujocoFloorTexture(maxAnisotropy));
  const floorMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.78,
      metalness: 0.08,
    })
  );
  const floor = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(24, 24)), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = castShadows;
  group.add(floor);

  const contactTex = trackTex(createContactShadowTexture());

  // Soft contact shadow directly under workbench
  const benchShadow = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(WORKBENCH_WIDTH + 0.55, WORKBENCH_DEPTH + 0.55)),
    trackMat(
      new THREE.MeshBasicMaterial({
        map: contactTex,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      })
    )
  );
  benchShadow.rotation.x = -Math.PI / 2;
  benchShadow.position.set(0, 0.002, 0);
  group.add(benchShadow);

  // =========================================================================
  // 2. OPTICAL BREADBOARD WORKBENCH (grounded cleanly at y = 0, top = TABLE_Y)
  // =========================================================================
  const workbench = new THREE.Group();
  group.add(workbench);

  // Structural aluminum frame beneath tabletop
  const frameBox = new THREE.Mesh(
    trackGeo(
      new THREE.BoxGeometry(
        WORKBENCH_WIDTH,
        WORKBENCH_THICKNESS,
        WORKBENCH_DEPTH
      )
    ),
    mats.tableExtrusion
  );
  frameBox.position.set(0, TABLE_Y - WORKBENCH_THICKNESS / 2, 0);
  frameBox.castShadow = castShadows;
  frameBox.receiveShadow = castShadows;
  workbench.add(frameBox);

  // Optical breadboard top surface plate (slightly inset & elevated +0.002 to avoid Z-fighting)
  const breadboardTex = trackTex(createBreadboardTexture(maxAnisotropy));
  const breadboardMat = trackMat(
    new THREE.MeshStandardMaterial({
      map: breadboardTex,
      roughness: 0.58,
      metalness: 0.35,
    })
  );
  const topPlate = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(WORKBENCH_WIDTH - 0.028, WORKBENCH_DEPTH - 0.028)),
    breadboardMat
  );
  topPlate.rotation.x = -Math.PI / 2;
  topPlate.position.set(0, TABLE_Y + 0.001, 0);
  topPlate.receiveShadow = castShadows;
  workbench.add(topPlate);

  // Invisible raycast plane at tabletop for smooth pointer teleoperation
  const tableRaycastMesh = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(2.4, 2.0)),
    trackMat(new THREE.MeshBasicMaterial({ visible: false }))
  );
  tableRaycastMesh.rotation.x = -Math.PI / 2;
  tableRaycastMesh.position.set(0, TABLE_Y, 0);
  tableRaycastMesh.layers.set(1);
  workbench.add(tableRaycastMesh);

  // 4 machined aluminum 80/20 extrusion legs + rubber leveling feet grounded at y = 0
  const legHeight = TABLE_Y - WORKBENCH_THICKNESS - 0.024;
  const legGeo = trackGeo(new THREE.BoxGeometry(0.056, legHeight, 0.056));
  const footGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.042, 0.024, 20));
  const legOffsets: Array<[number, number]> = [
    [-WORKBENCH_WIDTH / 2 + 0.07, -WORKBENCH_DEPTH / 2 + 0.07],
    [WORKBENCH_WIDTH / 2 - 0.07, -WORKBENCH_DEPTH / 2 + 0.07],
    [-WORKBENCH_WIDTH / 2 + 0.07, WORKBENCH_DEPTH / 2 - 0.07],
    [WORKBENCH_WIDTH / 2 - 0.07, WORKBENCH_DEPTH / 2 - 0.07],
  ];

  for (const [lx, lz] of legOffsets) {
    const leg = new THREE.Mesh(legGeo, mats.tableExtrusion);
    leg.position.set(lx, 0.024 + legHeight / 2, lz);
    leg.castShadow = castShadows;
    leg.receiveShadow = castShadows;
    workbench.add(leg);

    const foot = new THREE.Mesh(footGeo, mats.vulcanizedRubber);
    foot.position.set(lx, 0.012, lz);
    foot.castShadow = castShadows;
    workbench.add(foot);
  }

  // Lower horizontal structural crossbars between legs
  const crossXGeo = trackGeo(new THREE.BoxGeometry(WORKBENCH_WIDTH - 0.18, 0.034, 0.034));
  const rearCross = new THREE.Mesh(crossXGeo, mats.anodizedGraphite);
  rearCross.position.set(0, 0.22, -WORKBENCH_DEPTH / 2 + 0.07);
  rearCross.castShadow = castShadows;
  workbench.add(rearCross);

  const crossZGeo = trackGeo(new THREE.BoxGeometry(0.034, 0.034, WORKBENCH_DEPTH - 0.18));
  for (const sx of [-1, 1]) {
    const sideCross = new THREE.Mesh(crossZGeo, mats.anodizedGraphite);
    sideCross.position.set(sx * (WORKBENCH_WIDTH / 2 - 0.07), 0.22, 0);
    sideCross.castShadow = castShadows;
    workbench.add(sideCross);
  }

  // Front chamfered anodized trim bar
  const frontTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(WORKBENCH_WIDTH + 0.008, 0.014, 0.014)),
    mats.anodizedGraphite
  );
  frontTrim.position.set(0, TABLE_Y - 0.007, WORKBENCH_DEPTH / 2 + 0.004);
  workbench.add(frontTrim);

  // =========================================================================
  // 3. 3-BAY TARGET SORTING TRAY (Right side: Zone A, B, C)
  // =========================================================================
  const zoneGlowMats = new Map<BinId, THREE.MeshStandardMaterial>();
  const wallH = 0.02;
  const wallT = 0.012;

  for (const bin of TARGET_BINS) {
    const binGroup = new THREE.Group();
    binGroup.position.set(bin.center.x, TABLE_Y, bin.center.z);
    group.add(binGroup);

    const padTex = trackTex(createZonePadTexture(bin.label, bin.color, maxAnisotropy));
    const padMat = trackMat(
      new THREE.MeshStandardMaterial({
        map: padTex,
        roughness: 0.52,
        metalness: 0.22,
        emissive: new THREE.Color(bin.hex),
        emissiveIntensity: 0.0,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    zoneGlowMats.set(bin.id, padMat);

    const padMesh = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(bin.size.x, bin.size.z)),
      padMat
    );
    padMesh.rotation.x = -Math.PI / 2;
    padMesh.position.y = 0.003;
    padMesh.receiveShadow = castShadows;
    binGroup.add(padMesh);

    // Low chamfered aluminum tray perimeter walls around each bay
    const wallLongGeo = trackGeo(new THREE.BoxGeometry(bin.size.x + wallT, wallH, wallT));
    const wallShortGeo = trackGeo(new THREE.BoxGeometry(wallT, wallH, bin.size.z + wallT));

    const northWall = new THREE.Mesh(wallLongGeo, mats.tableExtrusion);
    northWall.position.set(0, wallH / 2, -bin.size.z / 2 - wallT / 2);
    northWall.castShadow = castShadows;
    northWall.receiveShadow = castShadows;
    binGroup.add(northWall);

    const southWall = new THREE.Mesh(wallLongGeo, mats.tableExtrusion);
    southWall.position.set(0, wallH / 2, bin.size.z / 2 + wallT / 2);
    southWall.castShadow = castShadows;
    southWall.receiveShadow = castShadows;
    binGroup.add(southWall);

    const eastWall = new THREE.Mesh(wallShortGeo, mats.tableExtrusion);
    eastWall.position.set(bin.size.x / 2 + wallT / 2, wallH / 2, 0);
    eastWall.castShadow = castShadows;
    eastWall.receiveShadow = castShadows;
    binGroup.add(eastWall);

    // Colored front indicator bar on the west entry lip of each bay
    const lipMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: bin.hex,
        roughness: 0.35,
        metalness: 0.45,
      })
    );
    const westLip = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.009, 0.007, bin.size.z)),
      lipMat
    );
    westLip.position.set(-bin.size.x / 2 - 0.0045, 0.0035, 0);
    binGroup.add(westLip);
  }

  // =========================================================================
  // 4. COMPOSITE MULTI-PART INDUSTRIAL PAYLOAD BLOCKS
  // =========================================================================
  const payloadVisuals = new Map<string, PayloadVisual>();

  for (const block of initialBlocks) {
    const bGroup = new THREE.Group();
    const hs = block.halfSize;

    // 1. Primary beveled anodized aluminum body
    const bodyMat = trackMat(
      new THREE.MeshPhysicalMaterial({
        color: block.hex,
        roughness: 0.32,
        metalness: 0.38,
        clearcoat: 0.3,
        clearcoatRoughness: 0.25,
      })
    );
    const bodyGeo = trackGeo(createRoundedSquareExtrude(hs - 0.003, hs * 1.8, 0.007));
    const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
    bodyMesh.castShadow = castShadows;
    bodyMesh.receiveShadow = castShadows;
    bGroup.add(bodyMesh);

    // 2. Dark graphite equatorial grip band (gives tactile contrast for gripper pads!)
    const bandMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(hs * 2.02, hs * 0.42, hs * 2.02)),
      mats.anodizedGraphite
    );
    bandMesh.castShadow = castShadows;
    bandMesh.receiveShadow = castShadows;
    bGroup.add(bandMesh);

    // 3. Recessed top metallic calibration cap
    const topCap = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(hs * 0.56, hs * 0.62, 0.006, 20)),
      mats.brushedSteel
    );
    topCap.position.y = hs - 0.001;
    topCap.castShadow = castShadows;
    bGroup.add(topCap);

    // 4. Top alignment indicator ring (illuminates softly when sorted!)
    const ringMat = trackMat(
      new THREE.MeshStandardMaterial({
        color: block.accentHex,
        emissive: block.hex,
        emissiveIntensity: 0.15,
        roughness: 0.35,
        metalness: 0.5,
      })
    );
    const topRing = new THREE.Mesh(
      trackGeo(new THREE.TorusGeometry(hs * 0.38, 0.003, 10, 24)),
      ringMat
    );
    topRing.rotation.x = Math.PI / 2;
    topRing.position.y = hs + 0.0025;
    bGroup.add(topRing);

    // 5. Four brushed steel corner alignment pins on top face
    const pinGeo = trackGeo(new THREE.CylinderGeometry(0.0035, 0.0035, 0.005, 8));
    const pinOff = hs * 0.66;
    for (const [px, pz] of [
      [-pinOff, -pinOff],
      [pinOff, -pinOff],
      [-pinOff, pinOff],
      [pinOff, pinOff],
    ]) {
      const pin = new THREE.Mesh(pinGeo, mats.brushedSteel);
      pin.position.set(px, hs, pz);
      bGroup.add(pin);
    }

    bGroup.position.set(block.position.x, block.position.y, block.position.z);
    bGroup.rotation.y = block.yaw;
    group.add(bGroup);

    // Dynamic soft contact shadow plane on the table beneath each block
    const shadowPlane = new THREE.Mesh(
      trackGeo(new THREE.PlaneGeometry(hs * 3.1, hs * 3.1)),
      trackMat(
        new THREE.MeshBasicMaterial({
          map: contactTex,
          transparent: true,
          opacity: 0.5,
          depthWrite: false,
        })
      )
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(block.position.x, TABLE_Y + 0.002, block.position.z);
    group.add(shadowPlane);

    payloadVisuals.set(block.id, {
      id: block.id,
      group: bGroup,
      shadowPlane,
      ringMat,
    });
  }

  const syncBlocks = (blocks: SimBlock[]) => {
    const binHasSorted: Record<BinId, boolean> = { A: false, B: false, C: false };

    for (const block of blocks) {
      const vis = payloadVisuals.get(block.id);
      if (!vis) continue;

      vis.group.position.set(block.position.x, block.position.y, block.position.z);
      vis.group.rotation.y = block.yaw;

      // Scale & fade dynamic table shadow based on elevation above tabletop
      const heightAboveTable = Math.max(0, block.position.y - block.halfSize - TABLE_Y);
      const scale = 1 + heightAboveTable * 1.8;
      vis.shadowPlane.position.set(block.position.x, TABLE_Y + 0.002, block.position.z);
      vis.shadowPlane.scale.set(scale, scale, 1);
      (vis.shadowPlane.material as THREE.MeshBasicMaterial).opacity =
        THREE.MathUtils.clamp(0.5 - heightAboveTable * 1.1, 0.08, 0.5);

      vis.ringMat.emissiveIntensity = block.grasped
        ? 1.1
        : block.sorted
          ? 0.85
          : 0.12;

      if (block.sorted) {
        binHasSorted[block.targetBin] = true;
      }
    }

    for (const [binId, mat] of zoneGlowMats.entries()) {
      mat.emissiveIntensity = binHasSorted[binId] ? 0.32 : 0.0;
    }
  };

  return {
    group,
    payloadVisuals,
    zoneGlowMats,
    tableRaycastMesh,
    syncBlocks,
    dispose: () => {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
    },
  };
}
