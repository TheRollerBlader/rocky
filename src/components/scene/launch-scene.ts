import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { EXPLODE_GROUPS, FINISH, smoothstep } from "@/lib/rocket";
import runs from "@/lib/flight-data.json";
import { rng } from "./textures";
import { buildField, buildSky, softDot } from "./world";
import { STOPS, T, flightTime } from "./timeline";

const FT = 0.3048;
/** Baseline 10 mph OpenRocket run: [seconds, altitude ft, speed ft/s, distance from pad ft]. */
const FLIGHT = runs[2].points;
const EJECT = 9;
const LAND = FLIGHT[FLIGHT.length - 1][0];
/** Parts that stay with the payload section when the ejection charge fires. */
const UPPER = new Set(["nose_cone", "payload_bay", "launch_lug", "altimeter", "altimeter_cradle", "egg_capsule", "egg_1", "egg_2", "ballast_cartridge", "ballast_clay", "bulkhead"]);
const HIDDEN_IN_FLIGHT = new Set(["parachute", "chute_protector"]);

export function sample(t: number) {
  const next = FLIGHT.findIndex((p) => p[0] >= t);
  if (next <= 0) return next === 0 ? FLIGHT[0] : FLIGHT[FLIGHT.length - 1];
  const a = FLIGHT[next - 1];
  const b = FLIGHT[next];
  const k = (t - a[0]) / (b[0] - a[0]);
  return a.map((v, i) => v + (b[i] - v) * k);
}

const position = (t: number, out = new THREE.Vector3()) => {
  const [, alt, , drift] = sample(t);
  return out.set(drift * FT, alt * FT, 0);
};

type Part = { mesh: THREE.Mesh; name: string };
type Shot = { pos: THREE.Vector3; look: THREE.Vector3 };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export class LaunchScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(34, 1, 0.01, 9000);
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private sky = buildSky();
  private upper = new THREE.Group();
  private lower = new THREE.Group();
  private parts: Part[] = [];
  private partCenter = new Map<string, THREE.Vector3>();
  private length = 0.77;
  private split = 0.4;
  private rod: THREE.Mesh;
  private flame = new THREE.Group();
  private flameLight = new THREE.PointLight("#ff9a3c", 0, 30, 1.6);
  private flameTime = { value: 0 };
  private smoke: THREE.Sprite[] = [];
  private chute = new THREE.Group();
  private cords: THREE.LineSegments;
  private width = 1;
  private height = 1;

  constructor(private canvas: HTMLCanvasElement, onReady: () => void) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance", logarithmicDepthBuffer: true });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.28;
    this.scene.fog = new THREE.FogExp2("#0b1526", 0.0011);
    this.scene.add(this.sky.group, buildField(FLIGHT[FLIGHT.length - 1][3] * FT), this.upper, this.lower);

    const moon = new THREE.DirectionalLight("#b9ccff", 1.5);
    moon.position.set(-3, 5, 2);
    const work = new THREE.SpotLight("#ffd3a1", 26, 12, 0.5, 0.7, 1.6);
    work.position.set(2.2, 2.4, 2.6);
    work.target.position.set(0, 0.4, 0);
    work.castShadow = true;
    work.shadow.mapSize.setScalar(2048);
    work.shadow.bias = -0.0002;
    const rim = new THREE.DirectionalLight("#5f8dff", 1.4);
    rim.position.set(2, 1.5, -4);
    this.scene.add(moon, work, work.target, rim, new THREE.HemisphereLight("#2a3b5c", "#14120e", 0.7), this.flameLight);

    const steel = new THREE.MeshStandardMaterial({ color: "#9aa0a8", metalness: 0.95, roughness: 0.32 });
    this.rod = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 1.83, 16), steel);
    this.rod.position.set(0.04, 0.915, 0);
    const deflector = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.012, 40), steel);
    deflector.position.y = 0.006;
    deflector.receiveShadow = true;
    this.scene.add(this.rod, deflector);

    this.buildFlame();
    this.buildSmoke();
    this.buildChute();
    const cordGeometry = new THREE.BufferGeometry();
    cordGeometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(10 * 2 * 3), 3));
    this.cords = new THREE.LineSegments(cordGeometry, new THREE.LineBasicMaterial({ color: "#d8d2c4", transparent: true, opacity: 0.75 }));
    this.cords.frustumCulled = false;
    this.scene.add(this.cords);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.5, 0.92);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.load(onReady);
  }

  private load(onReady: () => void) {
    new GLTFLoader().load("/rocky.glb", (gltf) => {
      const meshes: THREE.Mesh[] = [];
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.name = mesh.name || mesh.parent?.name || "";
          meshes.push(mesh);
        }
      });
      const bounds = new THREE.Box3();
      for (const mesh of meshes) {
        mesh.geometry.computeBoundingBox();
        bounds.union(mesh.geometry.boundingBox!);
      }
      this.length = (bounds.max.z - bounds.min.z) * 0.001;
      const transition = meshes.find((m) => m.name === "transition");
      if (transition) this.split = (transition.geometry.boundingBox!.max.z - bounds.min.z) * 0.001;

      for (const mesh of meshes) {
        const finish = FINISH[mesh.name] ?? { color: "#eeeae0", roughness: 0.6, metalness: 0, kind: "paper" as const };
        mesh.material = new THREE.MeshPhysicalMaterial({
          color: finish.color,
          roughness: finish.kind === "paint" ? 0.3 : finish.roughness,
          metalness: finish.metalness,
          clearcoat: finish.kind === "paint" ? 0.9 : 0,
          clearcoatRoughness: 0.18,
          side: THREE.DoubleSide,
        });
        mesh.castShadow = mesh.receiveShadow = true;
        // glTF is in millimetres with +Z toward the nose; stand it up with the tail at y = 0.
        const holder = new THREE.Group();
        holder.scale.setScalar(0.001);
        holder.rotation.x = -Math.PI / 2;
        holder.position.y = -bounds.min.z * 0.001;
        holder.add(mesh);
        (UPPER.has(mesh.name) ? this.upper : this.lower).add(holder);
        this.parts.push({ mesh, name: mesh.name });
        const c = mesh.geometry.boundingBox!.getCenter(V());
        this.partCenter.set(mesh.name, V(c.x * 0.001, (c.z - bounds.min.z) * 0.001, -c.y * 0.001));
      }
      const lug = this.partCenter.get("launch_lug");
      if (lug) this.rod.position.set(lug.x, 0.915, lug.z);
      onReady();
    });
  }

  private buildFlame() {
    const material = (color: string, power: number) =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        uniforms: { t: this.flameTime, color: { value: new THREE.Color(color).multiplyScalar(power) } },
        vertexShader: `varying vec2 u;uniform float t;\n#include <common>\n#include <logdepthbuf_pars_vertex>\nvoid main(){u=uv;vec3 p=position;float k=1.-uv.y;p.x+=sin(t*47.+uv.y*19.)*.006*k;p.z+=cos(t*53.+uv.y*23.)*.006*k;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);\n#include <logdepthbuf_vertex>\n}`,
        fragmentShader: `varying vec2 u;uniform float t;uniform vec3 color;\n#include <logdepthbuf_pars_fragment>\nvoid main(){\n#include <logdepthbuf_fragment>\nfloat f=.75+.25*sin(u.y*40.+t*61.)*sin(u.x*31.-t*37.);float a=pow(u.y,1.7)*f;gl_FragColor=vec4(color*a,a);}`,
      });
    for (const [radius, long, color, power] of [[0.02, 0.2, "#fff1c4", 5], [0.038, 0.42, "#ff8a2a", 2.6], [0.06, 0.62, "#ff4d12", 0.9]] as const) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(radius, long, 32, 24, true), material(color, power));
      cone.rotation.x = Math.PI;
      cone.position.y = -long / 2;
      this.flame.add(cone);
    }
    this.scene.add(this.flame);
  }

  private buildSmoke() {
    const texture = softDot("rgba(255,255,255,0.9)");
    for (let i = 0; i < 170; i++) {
      const puff = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, color: "#8d939f", transparent: true, depthWrite: false, opacity: 0 }));
      this.smoke.push(puff);
      this.scene.add(puff);
    }
  }

  private buildChute() {
    const radius = 0.2;
    const geometry = new THREE.SphereGeometry(radius, 64, 24, 0, Math.PI * 2, 0, Math.PI * 0.4).toNonIndexed();
    const points = geometry.attributes.position;
    const colors = new Float32Array(points.count * 3);
    const blue = new THREE.Color("#0f6fd1");
    const white = new THREE.Color("#ece8de");
    for (let i = 0; i < points.count; i += 3) {
      const x = (points.getX(i) + points.getX(i + 1) + points.getX(i + 2)) / 3;
      const z = (points.getZ(i) + points.getZ(i + 1) + points.getZ(i + 2)) / 3;
      const gore = Math.floor(((Math.atan2(z, x) + Math.PI) / (Math.PI * 2)) * 8) % 2;
      for (let k = 0; k < 3; k++) (gore ? white : blue).toArray(colors, (i + k) * 3);
    }
    // Scallop the skirt between the eight shroud lines.
    for (let i = 0; i < points.count; i++) {
      const x = points.getX(i);
      const y = points.getY(i);
      const z = points.getZ(i);
      const sag = 1 + 0.05 * Math.abs(Math.sin(Math.atan2(z, x) * 4)) * (1 - y / radius);
      points.setXYZ(i, x * sag, y, z * sag);
    }
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geometry.computeVertexNormals();
    const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide, emissive: "#101a2a" });
    const canopy = new THREE.Mesh(geometry, cloth);
    canopy.position.y = -radius * 0.55;
    this.chute.add(canopy);
    this.scene.add(this.chute);
  }

  resize() {
    this.width = this.canvas.clientWidth;
    this.height = this.canvas.clientHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 1.6);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(this.width, this.height);
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
  }

  /** Pose everything for scroll position p. `now` only drives flicker and idle drift. */
  render(p: number, now: number) {
    if (!this.parts.length) return;
    const tall = this.width < this.height;
    const t = flightTime(p);
    const flying = p >= T.ignition;
    const explode = smoothstep(T.explode, T.explode + 0.04, p) * (1 - smoothstep(T.assemble, T.assemble + 0.04, p));
    const lift = explode * 0.42;

    // Parts
    for (const part of this.parts) {
      const group = EXPLODE_GROUPS.find((g) => g.parts.includes(part.name));
      part.mesh.position.set(group ? group.x * explode : 0, 0, group ? group.z * explode : 0);
      // See-through capsule so the eggs show once the rocket is apart.
      if (part.name === "egg_capsule") {
        const skin = part.mesh.material as THREE.MeshPhysicalMaterial;
        skin.transparent = true;
        skin.opacity = 1 - 0.78 * explode;
        skin.depthWrite = explode < 0.5;
      }
      part.mesh.visible = !(flying && t > 0 && HIDDEN_IN_FLIGHT.has(part.name));
    }

    // Trajectory and attitude
    const at = position(t);
    const ejected = smoothstep(EJECT, EJECT + 1.1, t);
    const landed = smoothstep(LAND - 0.25, LAND, t);
    const coastTilt = smoothstep(2, 7.4, t) * 1.45;
    const tilt = flying ? 0.04 * smoothstep(0.2, 1, t) + coastTilt : 0;
    const pivot = this.length / 2;
    const yaw = explode > 0 ? 0 : p < T.explode ? 0.5 + Math.sin(now * 0.00018) * 0.25 : 0;

    const hang = at.clone();
    const sway = Math.sin(t * 2.1) * 0.12 * (1 - landed);

    const place = (body: THREE.Group, from: number, hangAt: THREE.Vector3, hangTilt: number, restTilt: number, rest: THREE.Vector3) => {
      // `from` is the height of this body's middle above the tail.
      const angle = THREE.MathUtils.lerp(-tilt, hangTilt, ejected);
      const finalAngle = THREE.MathUtils.lerp(angle, restTilt, landed);
      const middle = at.clone().add(V(0, pivot + lift, 0)).add(V(Math.sin(tilt) * (from - pivot), Math.cos(tilt) * (from - pivot), 0));
      if (!flying) middle.set(0, from + lift, 0);
      middle.lerp(hangAt, ejected).lerp(rest, landed);
      body.quaternion.setFromEuler(new THREE.Euler(0, yaw, finalAngle, "ZYX"));
      body.position.copy(middle).sub(V(0, from, 0).applyQuaternion(body.quaternion));
      return middle;
    };

    const upperMid = (this.split + this.length) / 2;
    const lowerMid = this.split / 2;
    const upperAt = place(this.upper, upperMid, hang.clone().add(V(-0.13 + sway * 0.5, 0.08, 0)), 2.75, 1.57, V(at.x - 0.22, 0.04, 0.1));
    const lowerAt = place(this.lower, lowerMid, hang.clone().add(V(0.16 + sway, -0.22, 0.05)), -0.35, -1.5, V(at.x + 0.3, 0.025, -0.08));

    // Parachute and lines
    const open = smoothstep(EJECT + 0.1, EJECT + 1.6, t);
    this.chute.visible = this.cords.visible = t > EJECT;
    const chuteAt = hang.clone().add(V(sway * 1.3, 0.62, 0)).lerp(V(at.x - 0.55, 0.03, -0.2), landed);
    this.chute.position.copy(chuteAt);
    this.chute.scale.set(0.15 + 0.85 * open, (0.4 + 0.6 * open) * (1 - 0.85 * landed), 0.15 + 0.85 * open);
    this.chute.rotation.z = -sway * 0.6 + landed * 0.3;
    this.chute.updateMatrixWorld(true);
    const knot = chuteAt.clone().add(V(-sway * 0.3, -0.33, 0)).lerp(V(at.x, 0.02, -0.1), landed);
    const line = this.cords.geometry.attributes.position as THREE.BufferAttribute;
    let n = 0;
    const seg = (a: THREE.Vector3, b: THREE.Vector3) => {
      line.setXYZ(n++, a.x, a.y, a.z);
      line.setXYZ(n++, b.x, b.y, b.z);
    };
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const rim = V(Math.cos(a) * 0.19, -0.047, Math.sin(a) * 0.19).applyMatrix4(this.chute.matrixWorld);
      seg(rim, knot);
    }
    seg(knot, upperAt);
    seg(knot, lowerAt);
    line.needsUpdate = true;

    // Motor
    const burning = flying && t > 0.02 && t < 1.05 ? 1 - smoothstep(0.85, 1.05, t) : 0;
    this.flame.visible = burning > 0.01;
    this.flame.position.copy(this.lower.position);
    this.flame.quaternion.copy(this.lower.quaternion);
    this.flame.scale.setScalar(Math.max(burning, 0.001) * (0.9 + 0.1 * Math.sin(now * 0.09)));
    this.flameTime.value = now * 0.001;
    this.flameLight.position.copy(at).add(V(0, -0.15, 0.1));
    this.flameLight.intensity = burning * (9 + Math.sin(now * 0.05) * 2);

    // Smoke: each puff is born at a fixed flight time, so scrubbing works both ways.
    const random = rng(21);
    for (let i = 0; i < this.smoke.length; i++) {
      const born = i < 70 ? (i / 70) * 0.35 : 0.1 + ((i - 70) / 100) * 1.6;
      const age = t - born;
      const [a, b, c] = [random() - 0.5, random() - 0.5, random() - 0.5];
      const puff = this.smoke[i];
      puff.visible = flying && age > 0 && age < 9;
      if (!puff.visible) continue;
      const pad = i < 70;
      const origin = position(born);
      const spread = 1 - Math.exp(-age * (pad ? 2.4 : 1.2));
      puff.position.set(
        origin.x + a * (pad ? 2.2 : 0.35) * spread + age * 0.12,
        Math.max(0.03, origin.y - (pad ? 0 : 0.2) + (pad ? Math.abs(b) * 0.5 : b * 0.25) * spread),
        c * (pad ? 2.2 : 0.35) * spread,
      );
      puff.scale.setScalar(0.05 + spread * (pad ? 0.7 : 0.45) + age * 0.05);
      const near = burning * Math.max(0, 1 - age * 4);
      puff.material.color.setRGB(0.25 + near * 1.6, 0.27 + near * 0.7, 0.32 + near * 0.15);
      puff.material.opacity = smoothstep(0, 0.08, age) * (1 - smoothstep(1.5, 9, age)) * (pad ? 0.32 : 0.22);
    }

    // Camera
    const shot = this.shot(p, t, at, hang, tall);
    this.camera.position.copy(shot.pos);
    this.camera.position.y = Math.max(0.12, this.camera.position.y);
    const shake = burning * 0.006;
    this.camera.position.x += Math.sin(now * 0.083) * shake;
    this.camera.position.y += Math.sin(now * 0.107) * shake;
    this.camera.lookAt(shot.look);
    this.camera.fov = tall ? 46 : 34;
    // Slide the subject off-centre so the words have room.
    this.camera.setViewOffset(this.width, this.height, tall ? 0 : -this.width * 0.17, tall ? this.height * 0.14 : 0, this.width, this.height);
    this.sky.group.position.set(this.camera.position.x, 0, this.camera.position.z);
    this.sky.height.value = THREE.MathUtils.clamp(at.y / 240, 0, 1);
    this.composer.render();
  }

  private shot(p: number, t: number, at: THREE.Vector3, hang: THREE.Vector3, tall: boolean): Shot {
    const mid = this.length / 2;
    const keys: [number, Shot][] = [];
    const key = (when: number, pos: THREE.Vector3, look: THREE.Vector3) => keys.push([when, { pos, look }]);
    const far = tall ? 1.35 : 1;

    key(0, V(0.55 * far, 0.2, 1.75 * far), V(0, mid + 0.04, 0));
    key(T.explode - 0.015, V(-0.5 * far, 0.62, 1.55 * far), V(0, mid, 0));
    // Pull back far enough to see every part at once.
    key(T.explode + 0.03, V(-0.7 * far, 0.95, 2.6 * far), V(0, mid + 0.4, 0));
    for (const stop of STOPS) {
      const group = EXPLODE_GROUPS.find((g) => g.id === stop.id)!;
      const names = group.parts.filter((n) => this.partCenter.has(n));
      const center = names.reduce((sum, n) => sum.add(this.partCenter.get(n)!), V()).divideScalar(names.length || 1);
      center.add(V(group.x * 0.001, group.z * 0.001 + 0.42, 0));
      const distance = stop.distance * far;
      const pos = center.clone().add(V(Math.sin(stop.angle) * distance, distance * 0.18, Math.cos(stop.angle) * distance));
      key(stop.from, pos, center);
      key(stop.to, pos.clone().add(V(0.06, -0.015, 0)), center);
    }
    key(T.assemble + 0.04, V(0.9 * far, 0.3, 1.5 * far), V(0, mid, 0));
    key(T.ignition, V(0.75 * far, 0.16, 1.45 * far), V(0, mid + 0.12, 0));

    if (p < T.ignition) {
      let i = 0;
      while (i < keys.length - 2 && keys[i + 1][0] <= p) i++;
      const [a, A] = keys[i];
      const [b, B] = keys[i + 1];
      const k = smoothstep(a, b, p);
      return { pos: A.pos.clone().lerp(B.pos, k), look: A.look.clone().lerp(B.look, k) };
    }

    const body = at.clone().add(V(0, mid, 0));
    const start = keys[keys.length - 1][1];
    // Boost: stay low and watch it leave. Coast: chase. Apogee: look down. Descent: orbit.
    const boost: Shot = { pos: V(1.2 * far, 0.18 + at.y * 0.7, 2.6 * far), look: body.clone() };
    const chase: Shot = { pos: body.clone().add(V(0.9 * far, -0.55, 1.7 * far)), look: body.clone().add(V(0, 0.1, 0)) };
    const apogee: Shot = { pos: body.clone().add(V(-0.4 * far, 0.9, 1.7 * far)), look: body.clone().add(V(0, -0.12, 0)) };
    const turn = smoothstep(EJECT, LAND, t) * 1.9 - 0.5;
    const distance = 2.15 * far;
    const drift: Shot = { pos: hang.clone().add(V(Math.sin(turn) * distance, 0.55, Math.cos(turn) * distance)), look: hang.clone().add(V(0, 0.18, 0)) };
    const rest: Shot = { pos: V(at.x + 0.5, 0.75, 1.9 * far), look: V(at.x - 0.1, 0.08, 0) };
    const mix = (a: Shot, b: Shot, k: number): Shot => ({ pos: a.pos.clone().lerp(b.pos, k), look: a.look.clone().lerp(b.look, k) });

    let shot = mix(start, boost, smoothstep(0, 0.45, t));
    shot = mix(shot, chase, smoothstep(0.7, 2.4, t));
    shot = mix(shot, apogee, smoothstep(5, 7.4, t));
    shot = mix(shot, drift, smoothstep(8.8, 11.5, t));
    return mix(shot, rest, smoothstep(LAND - 4, LAND, t));
  }

  dispose() {
    this.composer.dispose();
    this.renderer.dispose();
    this.scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
    });
  }
}
