import { useEffect, useRef } from 'react';
import * as THREE from 'three';

/* ------------------------------------------------------------------ *
 *  Deterministic helpers
 * ------------------------------------------------------------------ */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T,>(arr: T[], r: () => number): T => arr[Math.floor(r() * arr.length) % arr.length];

function softDotTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.22, 'rgba(255,255,255,0.85)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.25)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

interface BlockDef {
  x: number;
  y: number;
  z: number;
  color: string;
  sx?: number;
  sy?: number;
  sz?: number;
  shade?: number;
}

const GRASS = ['#7cb157', '#71a84c', '#88b95e', '#68a048', '#93be60'];
const DIRT = ['#8b5a3c', '#7c4e34', '#966647', '#84543a'];
const STONE = ['#716e7e', '#646172', '#7e7b8c', '#6b6879'];
const BRICK = ['#8f8b9b', '#848094', '#9a96a6', '#898596'];
const BRICK_DARK = ['#6c6879', '#625e70', '#757183'];
const PATH = ['#b9ae9c', '#aba190', '#c4baa8'];
const TRUNK = ['#6d4a33', '#7b553b', '#5b3d2b'];
const LEAF_ORANGE = ['#f08a3c', '#e6762f', '#f7a046', '#ffb35c', '#d9622a'];
const LEAF_CRIMSON = ['#e5484d', '#c93845', '#f2645a', '#b82e3e', '#ff7a66'];
const LEAF_GOLD = ['#f7c14b', '#ffd166', '#e9a93a', '#ffdf8a', '#d99a2b'];

const TOWER = { x0: -2, x1: 0, z0: -3, z1: -1, cx: -1, cz: -2, height: 6 };
const PATH_CELLS = [
  [-1, 0],
  [-1, 1],
  [0, 1],
  [0, 2],
  [1, 2],
  [1, 3],
  [2, 3],
  [2, 4],
  [3, 4],
  [3, 5],
];
const PATH_SET = new Set(PATH_CELLS.map(([x, z]) => `${x},${z}`));
const POND_SET = new Set(['-3,3', '-2,3', '-3,4', '-4,4']);

const TREES: Array<{ x: number; z: number; h: number; leaves: string[] }> = [
  { x: 4, z: -1, h: 4, leaves: LEAF_ORANGE },
  { x: -4, z: 2, h: 4, leaves: LEAF_CRIMSON },
  { x: 4, z: 4, h: 3, leaves: LEAF_GOLD },
  { x: -3, z: 5, h: 3, leaves: LEAF_ORANGE },
  { x: -5, z: -1, h: 3, leaves: LEAF_CRIMSON },
];

function islandRadius(angle: number) {
  return 6.25 + Math.sin(angle * 3 + 0.6) * 0.7 + Math.sin(angle * 5 + 1.3) * 0.35;
}

function buildBlocks(): { solid: BlockDef[]; glow: BlockDef[]; water: BlockDef[] } {
  const rand = mulberry32(20261);
  const solid: BlockDef[] = [];
  const glow: BlockDef[] = [];
  const water: BlockDef[] = [];

  const occupancy = new Set<string>();
  const isFree = (x: number, z: number) => !occupancy.has(`${x},${z}`);
  const blockOut = (x: number, z: number) => {
    for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) occupancy.add(`${x + dx},${z + dz}`);
  };
  const blockTree = (x: number, z: number) => {
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) occupancy.add(`${x + dx},${z + dz}`);
  };
  for (let x = TOWER.x0 - 1; x <= TOWER.x1 + 1; x++) for (let z = TOWER.z0 - 1; z <= TOWER.z1 + 1; z++) occupancy.add(`${x},${z}`);
  for (const [x, z] of PATH_CELLS) occupancy.add(`${x},${z}`);
  for (const t of TREES) blockTree(t.x, t.z);

  // ---- Terrain: grass-capped soil, tapering underside ----
  const inTop = new Set<string>();
  for (let x = -8; x <= 8; x++) {
    for (let z = -8; z <= 8; z++) {
      const d = Math.hypot(x, z);
      const r = islandRadius(Math.atan2(z, x));
      if (d > r) continue;
      const key = `${x},${z}`;
      inTop.add(key);

      const isPath = PATH_SET.has(key);
      const isPond = POND_SET.has(key);
      const isTowerFloor = x >= TOWER.x0 && x <= TOWER.x1 && z >= TOWER.z0 && z <= TOWER.z1;

      // Top soil cube
      solid.push({ x, y: 0, z, color: pick(DIRT, rand), shade: 1 });
      if (isPond) {
        water.push({ x, y: 0.46, z, color: '#2e9bd8', sx: 0.98, sy: 0.14, sz: 0.98 });
      } else if (isTowerFloor) {
        solid.push({ x, y: 0.4, z, color: pick(BRICK, rand), sx: 1, sy: 0.22, sz: 1 });
      } else if (isPath) {
        solid.push({ x, y: 0.405, z, color: pick(PATH, rand), sx: 1, sy: 0.23, sz: 1 });
      } else {
        const grass = rand() < 0.08 ? '#a3b455' : pick(GRASS, rand);
        solid.push({ x, y: 0.41, z, color: grass, sx: 1, sy: 0.22, sz: 1 });
      }

      // Depth layers
      const layers: Array<[number, number, string[]]> = [
        [-1, 0.25, DIRT],
        [-2, 0.95, DIRT],
        [-3, 1.75, STONE],
        [-4, 2.65, STONE],
        [-5, 3.55, STONE],
        [-6, 4.4, STONE],
      ];
      for (const [y, inset, palette] of layers) {
        if (d <= r - inset) {
          const c = new THREE.Color(pick(palette, rand));
          c.multiplyScalar(Math.max(0.62, 1 + y * 0.055));
          solid.push({ x, y, z, color: `#${c.getHexString()}` });
        }
      }
    }
  }

  // ---- Watchtower ----
  for (let y = 1; y <= TOWER.height; y++) {
    for (let x = TOWER.x0; x <= TOWER.x1; x++) {
      for (let z = TOWER.z0; z <= TOWER.z1; z++) {
        const edgeX = x === TOWER.x0 || x === TOWER.x1;
        const edgeZ = z === TOWER.z0 || z === TOWER.z1;
        if (!edgeX && !edgeZ) continue; // hollow interior
        const corner = edgeX && edgeZ;
        const front = z === TOWER.z1;
        const midX = x === TOWER.cx;
        const midZ = z === TOWER.cz;
        let color: string;
        if (front && midX && (y === 1 || y === 2)) color = '#2a2130'; // doorway
        else if (front && midX && (y === 4 || y === 5)) color = '#ffd27a'; // tall window
        else if (!front && midX && y === 4) color = '#ffd27a';
        else if (edgeX && !edgeZ && midZ && y === 4) color = '#ffd27a';
        else if (corner) color = pick(BRICK_DARK, rand);
        else color = rand() < 0.14 ? '#718b6d' : pick(BRICK, rand);

        const target = color === '#ffd27a' ? glow : solid;
        target.push({ x, y, z, color });
      }
    }
  }
  // Crenellations & beacon pedestal
  for (const [x, z] of [
    [TOWER.x0, TOWER.z0],
    [TOWER.x0, TOWER.z1],
    [TOWER.x1, TOWER.z0],
    [TOWER.x1, TOWER.z1],
  ]) {
    solid.push({ x, y: TOWER.height + 1, z, color: pick(BRICK_DARK, rand) });
  }
  solid.push({ x: TOWER.cx, y: TOWER.height + 1, z: TOWER.cz, color: '#7c788a' });
  glow.push({ x: TOWER.cx, y: TOWER.height + 1.22, z: TOWER.cz, color: '#ffb85c', sx: 0.62, sy: 0.4, sz: 0.62 });

  // ---- Trees ----
  for (const tree of TREES) {
    for (let i = 1; i <= tree.h; i++) {
      solid.push({ x: tree.x, y: 0.5 + i, z: tree.z, color: pick(TRUNK, rand) });
    }
    const top = 0.5 + tree.h + 0.8;
    const layers: Array<[number, number]> = [
      [0, 2.05],
      [1, 1.75],
      [2, 1.15],
    ];
    for (const [dy, radius] of layers) {
      const R = Math.ceil(radius);
      for (let dx = -R; dx <= R; dx++) {
        for (let dz = -R; dz <= R; dz++) {
          if (dx * dx + dz * dz > radius * radius + 0.3) continue;
          if (rand() < 0.07) continue;
          solid.push({
            x: tree.x + dx,
            y: top + dy,
            z: tree.z + dz,
            color: pick(tree.leaves, rand),
            sx: 1.01,
            sy: 1.01,
            sz: 1.01,
          });
        }
      }
    }
  }

  // ---- Flowers & lanterns on free grass ----
  const freeTop = [...inTop].filter((key) => isFree(...(key.split(',').map(Number) as [number, number])));
  for (let i = 0; i < 14 && freeTop.length > 0; i++) {
    const [x, z] = freeTop.splice(Math.floor(rand() * freeTop.length), 1)[0].split(',').map(Number);
    const dx = (rand() - 0.5) * 0.5;
    const dz = (rand() - 0.5) * 0.5;
    const stem = rand() < 0.35 ? '#4f8a43' : pick(['#ffd166', '#ff6b5e', '#f7f1e3', '#ffa94d'], rand);
    solid.push({ x: x + dx, y: 0.62, z: z + dz, color: stem, sx: 0.16, sy: 0.2, sz: 0.16 });
    if (rand() < 0.6) {
      solid.push({ x: x + dx, y: 0.77, z: z + dz, color: pick(['#ffe08a', '#ff8a70', '#fff6e8'], rand), sx: 0.24, sy: 0.14, sz: 0.24 });
    }
  }
  // Lanterns flanking the path entrance
  for (const [lx, lz] of [
    [0, 0],
    [2, 2],
    [2, 5],
  ]) {
    solid.push({ x: lx, y: 0.95, z: lz, color: '#3c3547', sx: 0.14, sy: 0.9, sz: 0.14 });
    glow.push({ x: lx, y: 1.5, z: lz, color: '#ffc56b', sx: 0.3, sy: 0.34, sz: 0.3 });
  }

  return { solid, glow, water };
}

/* ------------------------------------------------------------------ *
 *  Component
 * ------------------------------------------------------------------ */

export function VoxelScene({ className = '' }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    } catch {
      canvas.style.display = 'none';
      return;
    }

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pixelRatio = Math.min(window.devicePixelRatio || 1, 1.75);
    renderer.setPixelRatio(pixelRatio);
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x0a0a12, 0.0105);

    const camera = new THREE.PerspectiveCamera(25, 1, 0.1, 220);
    camera.position.set(22, 18, 26);
    camera.lookAt(0, 2.6, 0);

    // ---- Lights ----
    const hemi = new THREE.HemisphereLight(0xffe0bd, 0x241b3a, 1.05);
    scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffb377, 2.6);
    sun.position.set(-15, 23, 11);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 2;
    sun.shadow.camera.far = 70;
    sun.shadow.camera.left = -14;
    sun.shadow.camera.right = 14;
    sun.shadow.camera.top = 16;
    sun.shadow.camera.bottom = -14;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 3;
    scene.add(sun);

    const rim = new THREE.DirectionalLight(0x8094ff, 0.9);
    rim.position.set(16, 8, -16);
    scene.add(rim);

    const beaconPos = new THREE.Vector3(TOWER.cx, TOWER.height + 3.1, TOWER.cz);

    // ---- World group ----
    const world = new THREE.Group();
    scene.add(world);

    const { solid, glow, water } = buildBlocks();
    const geometry = new THREE.BoxGeometry(1, 1, 1);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();

    const makeInstanced = (items: BlockDef[], material: THREE.Material) => {
      const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, items.length));
      items.forEach((b, i) => {
        dummy.position.set(b.x, b.y, b.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.set(b.sx ?? 1, b.sy ?? 1, b.sz ?? 1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        color.set(b.color);
        mesh.setColorAt(i, color);
      });
      mesh.count = items.length;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.frustumCulled = false;
      return mesh;
    };

    const solidMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0.02 });
    const solidMesh = makeInstanced(solid, solidMat);
    solidMesh.castShadow = true;
    solidMesh.receiveShadow = true;
    world.add(solidMesh);

    const glowMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const glowMesh = makeInstanced(glow, glowMat);
    world.add(glowMesh);

    const waterMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.12,
      metalness: 0.25,
      transparent: true,
      opacity: 0.94,
      emissive: new THREE.Color('#17608f'),
      emissiveIntensity: 0.35,
    });
    const waterMesh = makeInstanced(water, waterMat);
    waterMesh.receiveShadow = true;
    world.add(waterMesh);

    // ---- Beacon crystal ----
    const dotTex = softDotTexture();

    const crystalMat = new THREE.MeshStandardMaterial({
      color: 0xffd27a,
      emissive: new THREE.Color(0xff8a3d),
      emissiveIntensity: 2.6,
      roughness: 0.2,
      metalness: 0.1,
    });
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), crystalMat);
    crystal.position.copy(beaconPos);
    crystal.castShadow = true;
    world.add(crystal);

    const haloMat = new THREE.SpriteMaterial({
      map: dotTex,
      color: 0xff9a4d,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const halo = new THREE.Sprite(haloMat);
    halo.position.copy(beaconPos);
    halo.scale.set(4.6, 4.6, 1);
    world.add(halo);

    const beaconLight = new THREE.PointLight(0xff9a4d, 42, 17, 2);
    beaconLight.position.set(TOWER.cx, TOWER.height + 2.6, TOWER.cz);
    world.add(beaconLight);

    const doorLight = new THREE.PointLight(0xffb066, 9, 7, 2);
    doorLight.position.set(TOWER.cx, 2.2, TOWER.z1 + 1.2);
    world.add(doorLight);

    // ---- Floating cubes ----
    interface Floater {
      mesh: THREE.Mesh;
      base: THREE.Vector3;
      phase: number;
      speed: number;
      amp: number;
      spin: number;
    }
    const floaterSpecs: Array<[number, number, number, number, string]> = [
      [7.6, 6.0, 2.2, 0.62, '#7cb157'],
      [-7.6, 8.2, -3.2, 0.55, '#8b5a3c'],
      [0.6, 8.6, -3.6, 0.44, '#ffd166'],
      [-9.4, 3.4, 2.2, 0.62, '#716e7e'],
      [3.6, -3.4, 7.8, 0.5, '#8b5a3c'],
      [-4.2, -2.6, 7.4, 0.42, '#7cb157'],
      [9.6, 1.2, -1.8, 0.36, '#ff8a4c'],
      [-2.2, 11.6, 4.6, 0.52, '#716e7e'],
      [1.8, 4.6, 9.6, 0.44, '#c8f24a'],
      [-6.8, -1.4, -6.6, 0.6, '#84b95c'],
    ];
    const floaters: Floater[] = floaterSpecs.map(([x, y, z, s, c], i) => {
      const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color(c), roughness: 0.85, metalness: 0.02 });
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.scale.setScalar(s);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      return { mesh, base: new THREE.Vector3(x, y, z), phase: i * 1.7, speed: 0.42 + i * 0.03, amp: 0.55, spin: 0.12 };
    });
    for (const f of floaters) world.add(f.mesh);

    // ---- Embers ----
    const EMBER_COUNT = 150;
    const emberGeo = new THREE.BufferGeometry();
    const emberPos = new Float32Array(EMBER_COUNT * 3);
    const emberBase: Array<{ x: number; z: number; off: number; speed: number; phase: number; sway: number }> = [];
    const emberRand = mulberry32(777);
    for (let i = 0; i < EMBER_COUNT; i++) {
      const angle = emberRand() * Math.PI * 2;
      const radius = 2 + emberRand() * 9;
      emberBase.push({
        x: Math.cos(angle) * radius,
        z: Math.sin(angle) * radius,
        off: emberRand() * 13,
        speed: 0.55 + emberRand() * 1.15,
        phase: emberRand() * Math.PI * 2,
        sway: 0.4 + emberRand() * 0.9,
      });
      emberPos[i * 3 + 1] = -4;
    }
    emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    const emberMat = new THREE.PointsMaterial({
      map: dotTex,
      color: new THREE.Color(0xffb066),
      size: 0.46,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });
    const embers = new THREE.Points(emberGeo, emberMat);
    embers.frustumCulled = false;
    scene.add(embers);

    // ---- Resize ----
    const baseDir = new THREE.Vector3(22, 16.4, 26).normalize();
    const resize = () => {
      const parent = canvas.parentElement;
      if (!parent) return;
      const w = Math.max(1, parent.clientWidth);
      const h = Math.max(1, parent.clientHeight);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // Pull the camera back on narrower layouts so the island always fits.
      const dist = w / h < 1.05 ? 41 : 38;
      camera.position.copy(baseDir).multiplyScalar(dist);
      camera.lookAt(0, 2.2, 0);
      // Compose the island slightly to the right, behind the account card.
      camera.setViewOffset(w, h, -Math.round(w * 0.13), -Math.round(h * 0.015), w, h);
      camera.updateProjectionMatrix();
    };
    const ro = new ResizeObserver(resize);
    if (canvas.parentElement) ro.observe(canvas.parentElement);
    resize();

    // ---- Animation ----
    let raf = 0;
    let running = true;
    let last = performance.now();
    let elapsed = 0;

    const update = (dt: number, t: number) => {
      world.position.y = Math.sin(t * 0.45) * 0.18;
      world.rotation.y = Math.sin(t * 0.11) * 0.1;

      crystal.rotation.y = t * 0.7;
      crystal.rotation.x = Math.sin(t * 0.5) * 0.18;
      crystal.position.y = beaconPos.y + Math.sin(t * 1.3) * 0.22;
      halo.position.y = crystal.position.y;
      const pulse = 0.78 + Math.sin(t * 1.6) * 0.12;
      halo.scale.set(4.4 * pulse, 4.4 * pulse, 1);
      haloMat.opacity = 0.62 + Math.sin(t * 1.6) * 0.12;
      beaconLight.intensity = 40 + Math.sin(t * 1.6) * 10;
      waterMat.emissiveIntensity = 0.32 + Math.sin(t * 0.9) * 0.1;

      for (const f of floaters) {
        f.mesh.position.y = f.base.y + Math.sin(t * f.speed + f.phase) * f.amp;
        f.mesh.rotation.x += dt * f.spin;
        f.mesh.rotation.y += dt * f.spin * 1.3;
      }

      for (let i = 0; i < EMBER_COUNT; i++) {
        const e = emberBase[i];
        const y = ((e.off + t * e.speed) % 13) - 2.5;
        emberPos[i * 3] = e.x + Math.sin(t * 0.55 + e.phase) * e.sway;
        emberPos[i * 3 + 1] = y;
        emberPos[i * 3 + 2] = e.z + Math.cos(t * 0.48 + e.phase) * e.sway;
      }
      emberGeo.attributes.position.needsUpdate = true;
    };

    const frame = (now: number) => {
      if (!running) return;
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      elapsed += dt;
      update(dt, elapsed + 4);
      renderer.render(scene, camera);
      raf = requestAnimationFrame(frame);
    };

    if (reducedMotion) {
      update(0, 4);
      renderer.render(scene, camera);
    } else {
      raf = requestAnimationFrame(frame);
    }

    const onVisibility = () => {
      if (reducedMotion) return;
      if (document.hidden) {
        running = false;
        cancelAnimationFrame(raf);
      } else if (!running) {
        running = true;
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      running = false;
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisibility);
      ro.disconnect();
      geometry.dispose();
      solidMat.dispose();
      glowMat.dispose();
      waterMat.dispose();
      crystalMat.dispose();
      crystal.geometry.dispose();
      haloMat.dispose();
      dotTex.dispose();
      emberGeo.dispose();
      emberMat.dispose();
      for (const f of floaters) (f.mesh.material as THREE.Material).dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    };
  }, []);

  return <canvas ref={canvasRef} className={`voxel-canvas ${className}`} aria-hidden="true" />;
}
