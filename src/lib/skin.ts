export interface SkinPalette {
  hoodie: string;
  hoodieDark: string;
  hoodieLight: string;
  pocket: string;
  accent: string;
  string: string;
  pants: string;
  pantsDark: string;
  boots: string;
  sole: string;
  skin: string;
  skinShade: string;
  hair: string;
  hairLight: string;
  eye: string;
  eyeWhite: string;
  mouth: string;
}

export const BRITON_PALETTE: SkinPalette = {
  hoodie: '#e33a45',
  hoodieDark: '#a81d31',
  hoodieLight: '#ff6258',
  pocket: '#c22a3b',
  accent: '#ffd27d',
  string: '#fff1d9',
  pants: '#272834',
  pantsDark: '#191a24',
  boots: '#422e2a',
  sole: '#241a19',
  skin: '#f0c29f',
  skinShade: '#d39a79',
  hair: '#2a1c1c',
  hairLight: '#402c27',
  eye: '#27495a',
  eyeWhite: '#fbf7f1',
  mouth: '#b57864',
};

const EXTRA_PALETTES: SkinPalette[] = [
  BRITON_PALETTE,
  {
    ...BRITON_PALETTE,
    hoodie: '#2f6fe4',
    hoodieDark: '#1b469e',
    hoodieLight: '#5e98ff',
    pocket: '#255cc7',
  },
  {
    ...BRITON_PALETTE,
    hoodie: '#1f9d6b',
    hoodieDark: '#106d4a',
    hoodieLight: '#46cb90',
    pocket: '#178257',
  },
  {
    ...BRITON_PALETTE,
    hoodie: '#7b4de0',
    hoodieDark: '#502fa0',
    hoodieLight: '#a680ff',
    pocket: '#673dc6',
  },
  {
    ...BRITON_PALETTE,
    hoodie: '#d98a2a',
    hoodieDark: '#9e5f12',
    hoodieLight: '#ffb653',
    pocket: '#bc741d',
    accent: '#7be7ea',
  },
];

type Face = [number, number, number, number];
type FaceMap = Record<string, Face>;

const HEAD: FaceMap = {
  top: [8, 0, 8, 8],
  bottom: [16, 0, 8, 8],
  right: [0, 8, 8, 8],
  front: [8, 8, 8, 8],
  left: [16, 8, 8, 8],
  back: [24, 8, 8, 8],
};
const HEAD_OVERLAY: FaceMap = shiftFaces(HEAD, 32, 0);

const BODY: FaceMap = {
  top: [20, 16, 8, 4],
  bottom: [28, 16, 8, 4],
  right: [16, 20, 4, 12],
  front: [20, 20, 8, 12],
  left: [28, 20, 4, 12],
  back: [32, 20, 8, 12],
};
const BODY_OVERLAY: FaceMap = shiftFaces(BODY, 0, 16);

const ARM_R: FaceMap = {
  top: [44, 16, 4, 4],
  bottom: [48, 16, 4, 4],
  right: [40, 20, 4, 12],
  front: [44, 20, 4, 12],
  left: [48, 20, 4, 12],
  back: [52, 20, 4, 12],
};
const ARM_R_OVERLAY: FaceMap = shiftFaces(ARM_R, 0, 16);

const ARM_L: FaceMap = {
  top: [36, 48, 4, 4],
  bottom: [40, 48, 4, 4],
  right: [32, 52, 4, 12],
  front: [36, 52, 4, 12],
  left: [40, 52, 4, 12],
  back: [44, 52, 4, 12],
};
const ARM_L_OVERLAY: FaceMap = shiftFaces(ARM_L, 16, 0);

const LEG_R: FaceMap = {
  top: [4, 16, 4, 4],
  bottom: [8, 16, 4, 4],
  right: [0, 20, 4, 12],
  front: [4, 20, 4, 12],
  left: [8, 20, 4, 12],
  back: [12, 20, 4, 12],
};
const LEG_R_OVERLAY: FaceMap = shiftFaces(LEG_R, 0, 16);

const LEG_L: FaceMap = {
  top: [20, 48, 4, 4],
  bottom: [24, 48, 4, 4],
  right: [16, 52, 4, 12],
  front: [20, 52, 4, 12],
  left: [24, 52, 4, 12],
  back: [28, 52, 4, 12],
};
const LEG_L_OVERLAY: FaceMap = {
  top: [4, 48, 4, 4],
  bottom: [8, 48, 4, 4],
  right: [0, 52, 4, 12],
  front: [4, 52, 4, 12],
  left: [8, 52, 4, 12],
  back: [12, 52, 4, 12],
};

function shiftFaces(faces: FaceMap, dx: number, dy: number): FaceMap {
  const out: FaceMap = {};
  for (const [key, [x, y, w, h]] of Object.entries(faces)) out[key] = [x + dx, y + dy, w, h];
  return out;
}

function paintTexture(p: SkinPalette): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.imageSmoothingEnabled = false;

  const R = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  const fill = (F: FaceMap, name: string, color: string) => {
    const [x, y, w, h] = F[name];
    R(x, y, w, h, color);
  };
  const P = (F: FaceMap, name: string, dx: number, dy: number, w: number, h: number, color: string) => {
    const [x, y] = F[name];
    R(x + dx, y + dy, w, h, color);
  };

  // ───────────────────────── Head (base) ─────────────────────────
  for (const name of Object.keys(HEAD)) fill(HEAD, name, p.skin);
  fill(HEAD, 'bottom', p.skinShade);

  // Hair on top.
  fill(HEAD, 'top', p.hair);
  P(HEAD, 'top', 1, 1, 2, 1, p.hairLight);
  P(HEAD, 'top', 4, 2, 2, 1, p.hairLight);
  P(HEAD, 'top', 5, 5, 2, 1, p.hairLight);
  P(HEAD, 'top', 2, 6, 1, 1, p.hairLight);

  // Back of the head: hair + neck.
  fill(HEAD, 'back', p.hair);
  P(HEAD, 'back', 1, 2, 1, 3, p.hairLight);
  P(HEAD, 'back', 5, 1, 1, 2, p.hairLight);
  P(HEAD, 'back', 2, 7, 4, 1, p.skinShade);

  // Sides: hair cap + sideburns + ears shading.
  for (const side of ['right', 'left'] as const) {
    fill(HEAD, side, p.skin);
    P(HEAD, side, 0, 0, 8, 3, p.hair);
    const edge = side === 'right' ? 6 : 0;
    P(HEAD, side, edge, 3, 2, 3, p.hair);
    P(HEAD, side, 0, 7, 8, 1, p.skinShade);
    P(HEAD, side, side === 'right' ? 2 : 5, 4, 1, 2, p.skinShade);
  }

  // Front face.
  fill(HEAD, 'front', p.skin);
  P(HEAD, 'front', 0, 0, 8, 1, p.hair);
  P(HEAD, 'front', 0, 1, 3, 1, p.hair);
  P(HEAD, 'front', 5, 1, 3, 1, p.hair);
  P(HEAD, 'front', 1, 1, 1, 1, p.hairLight);
  P(HEAD, 'front', 0, 2, 1, 2, p.hair);
  P(HEAD, 'front', 7, 2, 1, 3, p.hair);
  // Brows.
  P(HEAD, 'front', 1, 2, 2, 1, p.hairLight);
  P(HEAD, 'front', 5, 2, 2, 1, p.hairLight);
  // Eyes.
  P(HEAD, 'front', 1, 3, 1, 1, p.eyeWhite);
  P(HEAD, 'front', 2, 3, 1, 1, p.eye);
  P(HEAD, 'front', 5, 3, 1, 1, p.eye);
  P(HEAD, 'front', 6, 3, 1, 1, p.eyeWhite);
  P(HEAD, 'front', 2, 4, 1, 1, p.eye);
  P(HEAD, 'front', 5, 4, 1, 1, p.eye);
  // Nose & mouth.
  P(HEAD, 'front', 4, 4, 1, 1, p.skinShade);
  P(HEAD, 'front', 3, 5, 2, 1, p.mouth);
  P(HEAD, 'front', 2, 5, 1, 1, p.skinShade);
  P(HEAD, 'front', 5, 5, 1, 1, p.skinShade);
  P(HEAD, 'front', 2, 6, 4, 1, p.skinShade);

  // Hood (hat overlay).
  fill(HEAD_OVERLAY, 'top', p.hoodieDark);
  P(HEAD_OVERLAY, 'top', 1, 1, 2, 1, p.hoodie);
  P(HEAD_OVERLAY, 'top', 4, 2, 2, 1, p.hoodie);
  P(HEAD_OVERLAY, 'top', 5, 5, 2, 1, p.hoodie);
  fill(HEAD_OVERLAY, 'back', p.hoodieDark);
  P(HEAD_OVERLAY, 'back', 0, 0, 8, 1, p.hoodie);
  P(HEAD_OVERLAY, 'back', 3, 4, 2, 2, p.accent);
  P(HEAD_OVERLAY, 'back', 4, 3, 1, 4, p.accent);
  P(HEAD_OVERLAY, 'back', 3, 6, 2, 1, p.hoodie);
  for (const side of ['right', 'left'] as const) {
    P(HEAD_OVERLAY, side, 0, 0, 8, 6, p.hoodieDark);
    P(HEAD_OVERLAY, side, 0, 6, 8, 1, p.hoodieDark);
    P(HEAD_OVERLAY, side, 1, 1, 1, 3, p.hoodie);
    P(HEAD_OVERLAY, side, side === 'right' ? 4 : 5, 1, 1, 2, p.hoodieLight);
    P(HEAD_OVERLAY, side, 0, 5, 8, 1, p.hoodie);
  }
  // Front hood rim.
  P(HEAD_OVERLAY, 'front', 0, 0, 8, 1, p.hoodieDark);
  P(HEAD_OVERLAY, 'front', 0, 1, 2, 1, p.hoodieDark);
  P(HEAD_OVERLAY, 'front', 6, 1, 2, 1, p.hoodieDark);
  P(HEAD_OVERLAY, 'front', 0, 2, 1, 6, p.hoodieDark);
  P(HEAD_OVERLAY, 'front', 7, 2, 1, 6, p.hoodieDark);
  P(HEAD_OVERLAY, 'front', 1, 1, 1, 1, p.hoodieLight);
  P(HEAD_OVERLAY, 'front', 0, 1, 1, 5, p.hoodie);
  P(HEAD_OVERLAY, 'front', 7, 2, 1, 4, p.hoodie);

  // ───────────────────────── Body ─────────────────────────
  for (const name of Object.keys(BODY)) fill(BODY, name, p.hoodie);
  fill(BODY, 'top', p.hoodieDark);
  fill(BODY, 'bottom', p.hoodieDark);

  // Front torso.
  P(BODY, 'front', 0, 0, 8, 1, p.hoodieDark);
  P(BODY, 'front', 2, 1, 1, 4, p.string);
  P(BODY, 'front', 5, 1, 1, 4, p.string);
  P(BODY, 'front', 2, 4, 1, 1, p.accent);
  P(BODY, 'front', 5, 4, 1, 1, p.accent);
  P(BODY, 'front', 4, 4, 1, 8, p.hoodieDark);
  // Kangaroo pocket.
  P(BODY, 'front', 1, 8, 6, 1, p.pocket);
  P(BODY, 'front', 1, 9, 1, 3, p.pocket);
  P(BODY, 'front', 6, 9, 1, 3, p.pocket);
  P(BODY, 'front', 0, 1, 1, 11, p.hoodieDark);
  P(BODY, 'front', 7, 1, 1, 7, p.hoodieLight);

  // Sides.
  for (const side of ['right', 'left'] as const) {
    P(BODY, side, 0, 0, 4, 1, p.hoodieDark);
    P(BODY, side, 3, 1, 1, 10, p.hoodieDark);
    P(BODY, side, 0, 10, 4, 2, p.hoodieDark);
    P(BODY, side, 1, 2, 1, 5, p.hoodieLight);
  }

  // Back: hood + gold crest.
  P(BODY, 'back', 0, 0, 8, 1, p.hoodieDark);
  P(BODY, 'back', 0, 1, 8, 2, p.hoodieDark);
  P(BODY, 'back', 1, 3, 6, 1, p.hoodieDark);
  P(BODY, 'back', 2, 4, 4, 1, p.hoodie);
  P(BODY, 'back', 3, 4, 2, 2, p.accent);
  P(BODY, 'back', 4, 3, 1, 4, p.accent);
  P(BODY, 'back', 0, 8, 8, 4, p.pocket);
  P(BODY, 'back', 0, 1, 1, 7, p.hoodieDark);
  P(BODY, 'back', 7, 5, 1, 7, p.hoodieDark);

  // Hoodie overlay (collar / raised hood).
  P(BODY_OVERLAY, 'front', 1, 0, 6, 1, p.hoodieDark);
  P(BODY_OVERLAY, 'front', 0, 1, 1, 2, p.hoodieDark);
  P(BODY_OVERLAY, 'front', 7, 1, 1, 2, p.hoodieDark);
  P(BODY_OVERLAY, 'back', 1, 0, 6, 1, p.hoodieDark);
  P(BODY_OVERLAY, 'back', 0, 1, 8, 1, p.hoodieDark);
  P(BODY_OVERLAY, 'back', 0, 2, 2, 2, p.hoodieDark);
  P(BODY_OVERLAY, 'back', 6, 2, 2, 2, p.hoodieDark);
  P(BODY_OVERLAY, 'back', 2, 4, 4, 1, p.hoodieDark);

  // ───────────────────────── Arms ─────────────────────────
  const paintArm = (F: FaceMap, FO: FaceMap, outer: string, inner: string) => {
    for (const name of ['top', 'right', 'front', 'left', 'back']) fill(F, name, p.hoodie);
    fill(F, 'top', p.hoodieDark);
    fill(F, 'bottom', p.skinShade);
    for (const name of ['right', 'front', 'left', 'back']) {
      P(F, name, 0, 8, 4, 1, p.accent);
      P(F, name, 0, 9, 4, 3, p.skin);
      P(F, name, 0, 11, 4, 1, p.skinShade);
    }
    P(F, outer, 0, 0, 1, 8, p.hoodieLight);
    P(F, outer, 1, 1, 1, 4, p.hoodieLight);
    P(F, inner, 3, 0, 1, 8, p.hoodieDark);
    P(F, 'front', 3, 0, 1, 8, p.hoodieDark);
    P(F, 'back', 0, 0, 4, 1, p.hoodieDark);
    P(F, 'back', 0, 7, 4, 1, p.hoodieDark);
    // Cuff overlay adds a bit of depth.
    for (const name of ['right', 'front', 'left', 'back']) P(FO, name, 0, 8, 4, 1, p.accent);
  };
  paintArm(ARM_R, ARM_R_OVERLAY, 'right', 'left');
  paintArm(ARM_L, ARM_L_OVERLAY, 'left', 'right');

  // ───────────────────────── Legs ─────────────────────────
  const paintLeg = (F: FaceMap, FO: FaceMap, outer: string, inner: string) => {
    for (const name of ['top', 'right', 'front', 'left', 'back']) fill(F, name, p.pants);
    fill(F, 'top', p.pantsDark);
    fill(F, 'bottom', p.sole);
    for (const name of ['right', 'front', 'left', 'back']) {
      P(F, name, 0, 9, 4, 2, p.boots);
      P(F, name, 0, 11, 4, 1, p.sole);
      P(F, name, 0, 8, 4, 1, p.pantsDark);
    }
    P(F, inner, 0, 0, 4, 8, p.pantsDark);
    P(F, outer, 0, 0, 1, 8, p.pantsDark);
    P(F, outer, 1, 0, 1, 8, p.pants);
    P(F, 'front', 3, 0, 1, 8, p.pantsDark);
    P(F, 'front', 1, 1, 1, 5, p.pants);
    P(F, 'back', 1, 1, 2, 2, p.pantsDark);
    P(F, 'back', 0, 0, 4, 1, p.pantsDark);
    // Trousers hem overlay.
    P(FO, outer, 0, 7, 4, 1, p.pantsDark);
    P(FO, 'front', 0, 7, 4, 1, p.pants);
    P(FO, 'back', 0, 7, 4, 1, p.pantsDark);
  };
  paintLeg(LEG_R, LEG_R_OVERLAY, 'right', 'left');
  paintLeg(LEG_L, LEG_L_OVERLAY, 'left', 'right');

  return canvas;
}

const skinCache = new Map<string, string>();

export function getFallbackSkin(nickname: string): string {
  const key = (nickname || 'player').trim().toLowerCase() || 'player';
  const cached = skinCache.get(key);
  if (cached) return cached;

  let palette = EXTRA_PALETTES[0];
  if (key !== 'briton') {
    let h = 0;
    for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
    palette = EXTRA_PALETTES[1 + (h % (EXTRA_PALETTES.length - 1))];
  }
  const dataUrl = paintTexture(palette).toDataURL('image/png');
  skinCache.set(key, dataUrl);
  return dataUrl;
}

export function renderHeadToCanvas(canvas: HTMLCanvasElement, skinDataUrl: string, onDone?: () => void): () => void {
  let cancelled = false;
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  ctx.imageSmoothingEnabled = false;
  ctx.clearRect(0, 0, 8, 8);
  const img = new Image();
  img.onload = () => {
    if (cancelled) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, 8, 8);
    const sw = img.width >= 64 ? 8 : 8;
    ctx.drawImage(img, 8, 8, sw, 8, 0, 0, 8, 8);
    // Hat layer.
    if (img.width >= 64) {
      ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 8, 8);
    }
    onDone?.();
  };
  img.onerror = () => {
    if (!cancelled) onDone?.();
  };
  img.src = skinDataUrl;
  return () => {
    cancelled = true;
  };
}
