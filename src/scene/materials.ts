import * as THREE from 'three';

export interface LabMaterialLibrary {
  porcelainShell: THREE.MeshPhysicalMaterial;
  anodizedGraphite: THREE.MeshStandardMaterial;
  brushedSteel: THREE.MeshStandardMaterial;
  anodizedBronze: THREE.MeshStandardMaterial;
  vulcanizedRubber: THREE.MeshStandardMaterial;
  braidedCable: THREE.MeshStandardMaterial;
  tableExtrusion: THREE.MeshStandardMaterial;
  statusHalo: THREE.MeshStandardMaterial;
  dispose: () => void;
}

/**
 * Calibrated PBR material library with deliberate roughness/metalness contrast
 * (>= 0.25 roughness delta between adjacent mechanical parts) for crisp studio reads.
 */
export function createLabMaterials(): LabMaterialLibrary {
  const porcelainShell = new THREE.MeshPhysicalMaterial({
    color: 0xeef1f6,
    roughness: 0.34,
    metalness: 0.06,
    clearcoat: 0.38,
    clearcoatRoughness: 0.24,
  });

  const anodizedGraphite = new THREE.MeshStandardMaterial({
    color: 0x222832,
    roughness: 0.64,
    metalness: 0.62,
  });

  const brushedSteel = new THREE.MeshStandardMaterial({
    color: 0xc2cbd6,
    roughness: 0.22,
    metalness: 0.92,
  });

  const anodizedBronze = new THREE.MeshStandardMaterial({
    color: 0xd98628,
    roughness: 0.3,
    metalness: 0.85,
  });

  const vulcanizedRubber = new THREE.MeshStandardMaterial({
    color: 0x14171c,
    roughness: 0.92,
    metalness: 0.0,
  });

  const braidedCable = new THREE.MeshStandardMaterial({
    color: 0x1b2029,
    roughness: 0.82,
    metalness: 0.14,
  });

  const tableExtrusion = new THREE.MeshStandardMaterial({
    color: 0x8d97a6,
    roughness: 0.32,
    metalness: 0.84,
  });

  const statusHalo = new THREE.MeshStandardMaterial({
    color: 0x38bdf8,
    emissive: 0x38bdf8,
    emissiveIntensity: 1.2,
    roughness: 0.25,
    metalness: 0.1,
  });

  const all = [
    porcelainShell,
    anodizedGraphite,
    brushedSteel,
    anodizedBronze,
    vulcanizedRubber,
    braidedCable,
    tableExtrusion,
    statusHalo,
  ];

  return {
    porcelainShell,
    anodizedGraphite,
    brushedSteel,
    anodizedBronze,
    vulcanizedRubber,
    braidedCable,
    tableExtrusion,
    statusHalo,
    dispose: () => {
      for (const m of all) m.dispose();
    },
  };
}
