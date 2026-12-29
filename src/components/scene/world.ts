import * as THREE from "three";
import { bark, concrete, rng, soil, tileNoise } from "./textures";
import { forest } from "./trees";

/** Seeded random so the field, stars and smoke look the same on every visit. */
export function softDot(inner = "rgba(255,255,255,1)", outer = "rgba(255,255,255,0)") {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const fill = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  fill.addColorStop(0, inner);
  fill.addColorStop(1, outer);
  g.fillStyle = fill;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Night sky: gradient, milky way and moon in a shader, stars as points. */
export function buildSky() {
  const group = new THREE.Group();
  const height = { value: 0 };
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(4000, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { height },
      vertexShader: `varying vec3 vd;void main(){vd=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec3 vd;uniform float height;
        float h(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
        float n(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
          return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
        float fbm(vec3 p){float a=.5,s=0.;for(int i=0;i<5;i++){s+=a*n(p);p*=2.03;a*=.5;}return s;}
        void main(){
          // Renormalise: interpolation across the dome shortens the direction and squares off the moon.
          vec3 d=normalize(vd);
          float up=clamp(d.y,0.,1.);
          vec3 zenith=mix(vec3(.004,.008,.022),vec3(.001,.002,.008),height);
          vec3 low=mix(vec3(.028,.055,.11),vec3(.012,.03,.085),height);
          vec3 c=mix(low,zenith,pow(up,.45));
          c+=vec3(.22,.085,.035)*pow(1.-abs(d.y),14.)*smoothstep(-.3,1.,dot(normalize(d.xz+1e-5),normalize(vec2(-.6,-1.))));
          float band=exp(-pow(dot(d,normalize(vec3(.55,.35,.75)))*3.6,2.));
          c+=vec3(.014,.016,.028)*band*(.6+height);
          vec3 moon=normalize(vec3(-.42,.34,-.84));
          float m=dot(d,moon);
          c+=vec3(.9,.92,1.)*smoothstep(.99982,.99988,m)*(.55+.6*fbm(d*260.));
          c+=vec3(.08,.1,.16)*pow(max(m,0.),220.);
          if(d.y<0.)c=mix(c,vec3(.008,.012,.016),smoothstep(0.,-.04,d.y));
          gl_FragColor=vec4(c,1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  dome.renderOrder = -2;
  group.add(dome);

  const random = rng(11);
  const count = 2600;
  const position = new Float32Array(count * 3);
  const color = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const y = random() ** 0.8;
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(1 - y * y);
    position.set([Math.cos(a) * r * 3900, y * 3900 + 60, Math.sin(a) * r * 3900], i * 3);
    const power = 0.15 + random() ** 4 * 2.2;
    const warm = random();
    color.set([power * (warm > 0.8 ? 1.15 : 0.95), power, power * (warm > 0.8 ? 0.85 : 1.12)], i * 3);
  }
  const stars = new THREE.BufferGeometry();
  stars.setAttribute("position", new THREE.BufferAttribute(position, 3));
  stars.setAttribute("color", new THREE.BufferAttribute(color, 3));
  group.add(new THREE.Points(stars, new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, fog: false, transparent: true, depthWrite: false })));
  return { group, height };
}

/** A clump of curved, tapered blades with darker roots. */
function clump(seed: number) {
  const random = rng(seed);
  const position: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const root = new THREE.Color("#1d2413");
  const c = new THREE.Color();
  for (let b = 0; b < 9; b++) {
    const a = random() * Math.PI * 2;
    const out = random() * 0.035;
    const tall = 0.035 + random() * 0.065;
    const lean = 0.01 + random() * 0.045;
    const wide = 0.0022 + random() * 0.002;
    const dir = new THREE.Vector2(Math.cos(a), Math.sin(a));
    const tip = new THREE.Color(random() > 0.75 ? "#8d8551" : "#647a35");
    const start = position.length / 3;
    for (let k = 0; k <= 3; k++) {
      const t = k / 3;
      const x = dir.x * (out + lean * t * t);
      const z = dir.y * (out + lean * t * t);
      const y = tall * (t - 0.18 * t * t);
      const w = wide * (1 - t * 0.9);
      position.push(x - dir.y * w, y, z + dir.x * w, x + dir.y * w, y, z - dir.x * w);
      c.copy(root).lerp(tip, t);
      color.push(c.r, c.g, c.b, c.r, c.g, c.b);
      if (k < 3) {
        const i = start + k * 2;
        index.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const normal = g.attributes.normal;
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, normal.getX(i) * 0.4, 0.9, normal.getZ(i) * 0.4);
  return g;
}

/** A launch field: rough soil, grass, stones, a fence, the pad and a deep tree line. */
export function buildField(landing = 0) {
  const group = new THREE.Group();
  const random = rng(3);
  const noise = tileNoise(41);

  const earth = soil();
  const floor = new THREE.PlaneGeometry(7000, 7000, 220, 220);
  floor.rotateX(-Math.PI / 2);
  const spots = floor.attributes.position;
  const shade = new Float32Array(spots.count * 3);
  for (let i = 0; i < spots.count; i++) {
    const n = noise((spots.getX(i) + 3500) / 7000, (spots.getZ(i) + 3500) / 7000, 24, 4);
    const k = 0.45 + n * 1.1;
    shade.set([k * (0.95 + n * 0.15), k, k * 0.92], i * 3);
  }
  floor.setAttribute("color", new THREE.BufferAttribute(shade, 3));
  const uv = floor.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2800, uv.getY(i) * 2800);
  const ground = new THREE.Mesh(floor, new THREE.MeshStandardMaterial({ map: earth.map, normalMap: earth.normalMap, vertexColors: true, roughness: 1 }));
  ground.receiveShadow = true;
  group.add(ground);

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const tint = new THREE.Color();
  const grass = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  for (let v = 0; v < 3; v++) {
    const blades = new THREE.InstancedMesh(clump(50 + v), grass, 4200);
    for (let i = 0; i < blades.count; i++) {
      const r = 0.2 + random() ** 0.85 * 13;
      const a = random() * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      // Thin out around the pad, where the ground is trampled.
      const patchy = noise(x / 30 + 0.5, z / 30 + 0.5, 12, 3);
      const s = r < 0.7 ? 0.25 : 0.25 + patchy * patchy * 1.35;
      q.setFromEuler(euler.set((random() - 0.5) * 0.3, random() * 6.3, (random() - 0.5) * 0.3));
      m.compose(new THREE.Vector3(x, -0.004, z), q, new THREE.Vector3(s, s * (0.7 + random() * 0.6), s));
      blades.setMatrixAt(i, m);
      blades.setColorAt(i, tint.setScalar(0.7 + random() * 0.6));
    }
    blades.receiveShadow = true;
    group.add(blades);
  }

  // More grass where it comes down.
  const meadow = new THREE.InstancedMesh(clump(61), grass, 3500);
  for (let i = 0; i < meadow.count; i++) {
    const r = random() ** 0.7 * 9;
    const a = random() * Math.PI * 2;
    const s = 0.3 + random() * 1.1;
    q.setFromEuler(euler.set(0, random() * 6.3, 0));
    m.compose(new THREE.Vector3(landing + Math.cos(a) * r, -0.004, Math.sin(a) * r), q, new THREE.Vector3(s, s, s));
    meadow.setMatrixAt(i, m);
    meadow.setColorAt(i, tint.setScalar(0.7 + random() * 0.6));
  }
  meadow.receiveShadow = true;
  group.add(meadow);

  const rock = concrete("#7d766a");
  const stones = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({ map: rock.map, roughness: 1, flatShading: true }), 900);
  for (let i = 0; i < stones.count; i++) {
    const r = 0.14 + random() ** 2 * 6;
    const a = random() * Math.PI * 2;
    const s = 0.003 + random() ** 4 * 0.018;
    q.setFromEuler(euler.set(random() * 6, random() * 6, random() * 6));
    m.compose(new THREE.Vector3(Math.cos(a) * r, s * 0.3, Math.sin(a) * r), q, new THREE.Vector3(s, s * 0.6, s * (0.7 + random())));
    stones.setMatrixAt(i, m);
  }
  stones.castShadow = stones.receiveShadow = true;
  group.add(stones);

  // Pad legs, the igniter lead and the launch controller.
  const steel = new THREE.MeshStandardMaterial({ color: "#73787f", metalness: 0.9, roughness: 0.45 });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.018, 0.028), steel);
    leg.position.set(Math.cos(a) * 0.19, 0.01, -Math.sin(a) * 0.19);
    leg.rotation.y = a;
    leg.castShadow = true;
    group.add(leg);
  }
  const lead = new THREE.CatmullRomCurve3([[0, 0.02, 0.02], [0.12, 0.008, 0.2], [-0.1, 0.008, 0.7], [0.5, 0.008, 1.5], [1.6, 0.008, 1.9], [2.3, 0.05, 2.3]].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  group.add(new THREE.Mesh(new THREE.TubeGeometry(lead, 120, 0.004, 6), new THREE.MeshStandardMaterial({ color: "#8c2a22", roughness: 0.6 })));
  const controller = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.14), new THREE.MeshStandardMaterial({ color: "#c9772a", roughness: 0.5 }));
  controller.position.set(2.3, 0.04, 2.3);
  controller.castShadow = true;
  group.add(controller);

  // A post and rail fence behind the pad.
  const timber = bark();
  const fence = new THREE.MeshStandardMaterial({ map: timber.map, normalMap: timber.normalMap, color: "#b9a58c", roughness: 1 });
  for (let x = -40; x <= 40; x += 2.5) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 1.1 + random() * 0.15, 8), fence);
    post.position.set(x, 0.55, -18 + Math.sin(x * 0.08) * 1.2);
    post.rotation.z = (random() - 0.5) * 0.08;
    group.add(post);
    for (const y of [0.55, 0.9]) {
      const next = -18 + Math.sin((x + 2.5) * 0.08) * 1.2;
      const rail = new THREE.Mesh(new THREE.BoxGeometry(2.55, 0.07, 0.035), fence);
      rail.position.set(x + 1.25, y + (random() - 0.5) * 0.04, (post.position.z + next) / 2);
      rail.rotation.y = -Math.atan2(next - post.position.z, 2.5);
      if (x < 40) group.add(rail);
    }
  }

  const plant = forest();
  const ring = (count: number, from: number, spread: number) =>
    Array.from({ length: count }, () => {
      const a = random() * Math.PI * 2;
      const r = from + random() * random() * spread;
      return { x: Math.cos(a) * r, z: Math.sin(a) * r, height: 6 + random() * 8, turn: random() * 6.3 };
    });
  group.add(plant(ring(70, 30, 70), 1, 5), plant(ring(1500, 110, 480), 0, 9));

  const lights = new Float32Array(1800 * 3);
  const glow = new Float32Array(1800 * 3);
  for (let i = 0; i < 1800; i++) {
    const street = Math.floor(random() * 22);
    const a = (street / 22) * Math.PI * 2 + (random() - 0.5) * 0.35;
    const r = 640 + random() * 2000;
    lights.set([Math.cos(a) * r, 1 + random() * 6, Math.sin(a) * r], i * 3);
    glow.set(random() > 0.2 ? [2.4, 1.35, 0.55] : [1.2, 1.5, 2.2], i * 3);
  }
  const town = new THREE.BufferGeometry();
  town.setAttribute("position", new THREE.BufferAttribute(lights, 3));
  town.setAttribute("color", new THREE.BufferAttribute(glow, 3));
  group.add(new THREE.Points(town, new THREE.PointsMaterial({ size: 2.2, sizeAttenuation: false, vertexColors: true, fog: false })));
  return group;
}
