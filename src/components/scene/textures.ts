import * as THREE from "three";

export function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable value noise: coordinates are 0..1 across the texture. */
export function tileNoise(seed: number) {
  const random = rng(seed);
  const table = Float32Array.from({ length: 4096 }, random);
  const at = (x: number, y: number, period: number) => table[((((y % period) + period) % period) * 67 + (((x % period) + period) % period)) & 4095];
  const single = (u: number, v: number, period: number) => {
    const x = Math.floor(u * period);
    const y = Math.floor(v * period);
    let fx = u * period - x;
    let fy = v * period - y;
    fx = fx * fx * (3 - 2 * fx);
    fy = fy * fy * (3 - 2 * fy);
    const top = at(x, y, period) + (at(x + 1, y, period) - at(x, y, period)) * fx;
    const bottom = at(x, y + 1, period) + (at(x + 1, y + 1, period) - at(x, y + 1, period)) * fx;
    return top + (bottom - top) * fy;
  };
  return (u: number, v: number, period: number, octaves = 4) => {
    let sum = 0;
    let amp = 0.5;
    for (let i = 0; i < octaves; i++) {
      sum += amp * single(u, v, period << i);
      amp *= 0.5;
    }
    return sum / (1 - amp * 2);
  };
}

export type Surface = { map: THREE.Texture; normalMap: THREE.Texture };
type Texel = (u: number, v: number) => [number, number, number, number]; // r, g, b (0-255), height (0-1)

function wrap(texture: THREE.Texture) {
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** Bakes a colour map and a matching normal map from one function. */
export function surface(size: number, strength: number, texel: Texel): Surface {
  const color = new Uint8Array(size * size * 4);
  const height = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [r, g, b, h] = texel(x / size, y / size);
      color.set([r, g, b, 255], (y * size + x) * 4);
      height[y * size + x] = h;
    }
  }
  const normal = new Uint8Array(size * size * 4);
  const n = new THREE.Vector3();
  const h = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      n.set((h(x - 1, y) - h(x + 1, y)) * strength, (h(x, y - 1) - h(x, y + 1)) * strength, 1).normalize();
      normal.set([(n.x * 0.5 + 0.5) * 255, (n.y * 0.5 + 0.5) * 255, (n.z * 0.5 + 0.5) * 255, 255], (y * size + x) * 4);
    }
  }
  const map = wrap(new THREE.DataTexture(color, size, size));
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap: wrap(new THREE.DataTexture(normal, size, size)) };
}

const shade = (hex: string, k: number, h: number): [number, number, number, number] => {
  const v = parseInt(hex.slice(1), 16);
  return [Math.min(255, (v >> 16) * k), Math.min(255, ((v >> 8) & 255) * k), Math.min(255, (v & 255) * k), h];
};

export function brick(base = "#8d5a48") {
  const noise = tileNoise(3);
  const random = rng(4);
  const tones = Array.from({ length: 256 }, () => 0.72 + random() * 0.5);
  return surface(512, 3, (u, v) => {
    const rows = 16;
    const row = Math.floor(v * rows);
    const x = u * 8 + (row % 2) * 0.5;
    const mortar = (v * rows) % 1 < 0.12 || x % 1 < 0.045;
    const grain = noise(u, v, 64, 3);
    if (mortar) return shade("#9a948a", 0.6 + grain * 0.6, 0.2 + grain * 0.2);
    return shade(base, tones[(row * 8 + (Math.floor(x) % 8)) & 255] * (0.7 + grain * 0.6), 0.7 + grain * 0.3);
  });
}

export function siding(base: string) {
  const noise = tileNoise(8);
  return surface(256, 4, (u, v) => {
    const board = (v * 10) % 1;
    const grain = noise(u, v, 16, 4);
    const streak = noise(u * 1, v, 4, 2);
    return shade(base, (board < 0.08 ? 0.55 : 0.85 + board * 0.2) * (0.82 + grain * 0.2 + streak * 0.16), 1 - board * 0.8);
  });
}

export function shingles(base = "#33373f") {
  const noise = tileNoise(12);
  const random = rng(13);
  const tones = Array.from({ length: 512 }, () => 0.7 + random() * 0.55);
  return surface(512, 3.5, (u, v) => {
    const rows = 14;
    const row = Math.floor(v * rows);
    const x = u * 12 + (row % 2) * 0.5;
    const t = (v * rows) % 1;
    const gap = x % 1 < 0.05;
    const grain = noise(u, v, 128, 2);
    return shade(base, tones[(row * 12 + (Math.floor(x) % 12)) & 511] * (gap ? 0.45 : 0.75 + grain * 0.5) * (0.75 + t * 0.35), gap ? 0 : t);
  });
}

export function concrete(base = "#8b8d8c") {
  const noise = tileNoise(17);
  return surface(512, 5, (u, v) => {
    const big = noise(u, v, 4, 5);
    const fine = noise(u, v, 128, 2);
    return shade(base, 0.62 + big * 0.55 + (fine - 0.5) * 0.35, big * 0.4 + fine * 0.25);
  });
}

export function ribbedMetal(base = "#3b4452") {
  const noise = tileNoise(19);
  return surface(256, 2.5, (u, v) => {
    const rib = Math.pow(Math.abs(Math.sin(u * Math.PI * 12)), 12);
    const wear = noise(u, v, 8, 4);
    return shade(base, 0.75 + wear * 0.4 + rib * 0.25, rib);
  });
}

export function soil() {
  const noise = tileNoise(23);
  return surface(512, 6, (u, v) => {
    const patch = noise(u, v, 6, 5);
    const fine = noise(u, v, 96, 3);
    const dry = Math.max(0, noise(u + 0.31, v + 0.57, 10, 4) - 0.52) * 4;
    const pebble = noise(u, v, 48, 2) > 0.7 ? 0.35 : 0;
    const k = 0.45 + fine * 1.1 + pebble * 0.5;
    const r = (44 + patch * 26 + dry * 40) * k;
    const g = (54 + patch * 34 + dry * 22) * k;
    const b = (30 + patch * 14 + dry * 12) * k;
    return [Math.min(255, r), Math.min(255, g), Math.min(255, b), fine * 0.6 + pebble];
  });
}

export function bark() {
  const noise = tileNoise(29);
  return surface(256, 6, (u, v) => {
    const ridge = Math.abs(noise(u, v * 0.25, 16, 4) - 0.5) * 2;
    return shade("#4a3a2c", 0.45 + ridge * 1.2 + noise(u, v, 64, 2) * 0.3, ridge);
  });
}

/** Alpha-cut foliage cards: a spray of leaves, or a drooping needle branch. */
export function foliage(kind: "leaf" | "needle") {
  const size = 512;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const random = rng(kind === "leaf" ? 31 : 37);
  const color = (l: number) => `hsl(${(kind === "leaf" ? 82 : 128) + random() * 26} ${28 + random() * 18}% ${l}%)`;
  if (kind === "leaf") {
    for (let i = 0; i < 520; i++) {
      const a = random() * Math.PI * 2;
      const r = Math.sqrt(random()) * size * 0.43;
      g.save();
      g.translate(size / 2 + Math.cos(a) * r, size / 2 + Math.sin(a) * r);
      g.rotate(random() * Math.PI * 2);
      g.fillStyle = color(12 + random() * 20 + (i / 520) * 8);
      g.beginPath();
      const long = 16 + random() * 18;
      g.moveTo(-long, 0);
      g.quadraticCurveTo(0, -long * 0.55, long, 0);
      g.quadraticCurveTo(0, long * 0.55, -long, 0);
      g.fill();
      g.restore();
    }
  } else {
    g.lineCap = "round";
    for (let i = 0; i < 46; i++) {
      // Twigs leave a centre spine that runs from the left edge to the tip.
      const along = i / 46;
      const x = 20 + along * 450;
      const side = i % 2 ? 1 : -1;
      const long = (1 - along * 0.85) * 190 + 30;
      const tip = [x + long * 0.55, size / 2 + side * long * (0.7 + random() * 0.25)];
      for (let n = 0; n < 34; n++) {
        const k = n / 34;
        const px = x + (tip[0] - x) * k;
        const py = size / 2 + (tip[1] - size / 2) * k;
        g.strokeStyle = color(9 + random() * 17);
        g.lineWidth = 2.6;
        for (const turn of [-1, 1]) {
          g.beginPath();
          g.moveTo(px, py);
          g.lineTo(px + 14 + random() * 8, py + turn * (10 + random() * 12));
          g.stroke();
        }
      }
    }
    g.strokeStyle = "#2c2118";
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(8, size / 2);
    g.lineTo(480, size / 2);
    g.stroke();
  }
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
