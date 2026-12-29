import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { bark, foliage, rng } from "./textures";

export type Planting = { x: number; y?: number; z: number; height: number; turn: number };
type Kind = "pine" | "oak";

const UP = new THREE.Vector3(0, 1, 0);

function limb(from: THREE.Vector3, to: THREE.Vector3, thick: number, thin: number) {
  const length = from.distanceTo(to);
  const g = new THREE.CylinderGeometry(thin, thick, length, 6, 1, true);
  g.translate(0, length / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, to.clone().sub(from).normalize()));
  g.translate(from.x, from.y, from.z);
  return g;
}

/** A card whose normals point away from the crown's middle, so light falls on the tree and not on flat planes. */
function card(width: number, height: number, at: THREE.Vector3, turn: THREE.Quaternion, crown: THREE.Vector3) {
  const g = new THREE.PlaneGeometry(width, height);
  g.applyQuaternion(turn);
  g.translate(at.x, at.y, at.z);
  const p = g.attributes.position;
  const normal = g.attributes.normal;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).sub(crown).normalize();
    v.y += 0.35;
    v.normalize();
    normal.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

/** One tree, 10 units tall. `detail` 1 is for trees near the camera. */
function grow(kind: Kind, detail: number, seed: number) {
  const random = rng(seed);
  const wood: THREE.BufferGeometry[] = [];
  const leaves: THREE.BufferGeometry[] = [];
  const euler = new THREE.Euler();
  const q = () => new THREE.Quaternion().setFromEuler(euler);
  if (kind === "pine") {
    wood.push(limb(new THREE.Vector3(), new THREE.Vector3(0, 9.6, 0), 0.24, 0.03));
    const tiers = detail ? 17 : 8;
    const around = detail ? 7 : 5;
    for (let t = 0; t < tiers; t++) {
      const k = t / (tiers - 1);
      const y = 1.6 + k * 8;
      const reach = (1 - k * 0.86) * 2.7 + 0.25;
      for (let i = 0; i < around; i++) {
        const a = (i / around) * Math.PI * 2 + t * 2.4 + random() * 0.5;
        const long = reach * (0.8 + random() * 0.45);
        const droop = -0.2 - random() * 0.25 + k * 0.45;
        const at = new THREE.Vector3(Math.cos(a) * long * 0.48, y + random() * 0.3 + Math.sin(droop) * long * 0.45, -Math.sin(a) * long * 0.48);
        euler.set(-Math.PI / 2 + (random() - 0.5) * 0.5, a, droop, "YZX");
        leaves.push(card(long, long * 0.82, at, q(), new THREE.Vector3(0, y - 1, 0)));
      }
    }
    euler.set(0, 0, Math.PI / 2);
    leaves.push(card(1.4, 0.8, new THREE.Vector3(0, 9.6, 0), q(), new THREE.Vector3(0, 8, 0)));
  } else {
    const fork = new THREE.Vector3(0, 3.2, 0);
    wood.push(limb(new THREE.Vector3(), fork, 0.34, 0.22));
    const crown = new THREE.Vector3(0, 6.4, 0);
    const tips: THREE.Vector3[] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + random();
      const spread = 1.3 + random() * 1.5;
      const tip = new THREE.Vector3(Math.cos(a) * spread, 5.2 + random() * 3, Math.sin(a) * spread);
      wood.push(limb(fork, tip, 0.17, 0.04));
      tips.push(tip);
    }
    tips.push(new THREE.Vector3(0, 8.4, 0));
    const perTip = detail ? 22 : 7;
    const size = detail ? 1.55 : 2.6;
    for (const tip of tips) {
      for (let i = 0; i < perTip; i++) {
        const at = tip.clone().add(new THREE.Vector3((random() - 0.5) * 2.6, (random() - 0.5) * 2, (random() - 0.5) * 2.6));
        euler.set((random() - 0.5) * 2.4, random() * 6.3, random() * 6.3);
        leaves.push(card(size, size, at, q(), crown));
      }
    }
  }
  return { wood: mergeGeometries(wood), leaves: mergeGeometries(leaves) };
}

export function forest() {
  const skin = bark();
  skin.map.repeat.set(2, 4);
  const wood = new THREE.MeshStandardMaterial({ map: skin.map, normalMap: skin.normalMap, roughness: 1 });
  const leafy = (kind: "leaf" | "needle") => new THREE.MeshStandardMaterial({ map: foliage(kind), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85 });
  const materials = { pine: leafy("needle"), oak: leafy("leaf") };
  // Double-sided cards flip their normals on the back face; keep the outward ones instead.
  for (const m of Object.values(materials)) {
    m.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal *= faceDirection;");
    };
  }

  return (trees: Planting[], detail: number, seed: number) => {
    const group = new THREE.Group();
    const random = rng(seed);
    const variants = [
      { kind: "pine" as const, ...grow("pine", detail, seed + 1) },
      { kind: "pine" as const, ...grow("pine", detail, seed + 2) },
      { kind: "oak" as const, ...grow("oak", detail, seed + 3) },
    ];
    const lists = variants.map(() => [] as Planting[]);
    for (const tree of trees) lists[Math.floor(random() * variants.length)].push(tree);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const tint = new THREE.Color();
    variants.forEach((variant, v) => {
      const trunks = new THREE.InstancedMesh(variant.wood, wood, lists[v].length);
      const crowns = new THREE.InstancedMesh(variant.leaves, materials[variant.kind], lists[v].length);
      lists[v].forEach((tree, i) => {
        const s = tree.height / 10;
        q.setFromAxisAngle(UP, tree.turn);
        m.compose(new THREE.Vector3(tree.x, tree.y ?? 0, tree.z), q, new THREE.Vector3(s * (0.85 + random() * 0.3), s, s * (0.85 + random() * 0.3)));
        trunks.setMatrixAt(i, m);
        crowns.setMatrixAt(i, m);
        const l = 0.75 + random() * 0.5;
        crowns.setColorAt(i, tint.setRGB(l * (0.9 + random() * 0.25), l, l * 0.95));
      });
      trunks.castShadow = crowns.castShadow = detail > 0;
      group.add(trunks, crowns);
    });
    return group;
  };
}
