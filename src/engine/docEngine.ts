import type {
  CameraKeyframe,
  ElementoItem,
  Escena,
  Guion,
  PhotoAsset,
  PlannedCard,
  PlannedScene,
  RGB,
} from '../types/documentary';
import { MAP_DRAW_SCALE } from './mapaRenderer';
import {
  BH,
  BLANCO,
  BW,
  camara,
  clavesCamara,
  CREMA,
  createRng,
  ESC,
  FPS,
  H,
  HUECOS,
  inicioFotos,
  planificarMeta,
  rgbCss,
  ROJO,
  suave,
  tiemposEscena,
  TINTA,
  W,
} from './math';

const FONT_TITULO = '"Archivo", "Liberation Sans", "DejaVu Sans", Arial, sans-serif';
const FONT_SERIF = '"Libre Baskerville", Georgia, "Liberation Serif", "DejaVu Serif", serif';
const FONT_MONO = '"IBM Plex Mono", "Courier New", "Liberation Mono", monospace';

function fontSpec(tipo: 'titulo' | 'serif' | 'mono', tam: number): string {
  const px = Math.max(10, Math.round(tam));
  if (tipo === 'serif') return `700 ${px}px ${FONT_SERIF}`;
  if (tipo === 'mono') return `700 ${px}px ${FONT_MONO}`;
  return `800 ${px}px ${FONT_TITULO}`;
}

function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  tipo: 'titulo' | 'serif' | 'mono',
  startSize: number,
  maxW: number,
  maxLines = 1
): { size: number; font: string; lines: string[] } {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return { size: startSize, font: fontSpec(tipo, startSize), lines: [''] };
  }
  let size = Math.round(startSize);
  while (true) {
    const f = fontSpec(tipo, size);
    ctx.font = f;
    const lines: string[] = [];
    let cur = '';
    for (const word of words) {
      const test = cur ? `${cur} ${word}` : word;
      if (ctx.measureText(test).width <= maxW || !cur) {
        cur = test;
      } else {
        lines.push(cur);
        cur = word;
      }
    }
    if (cur || lines.length === 0) lines.push(cur);
    const fits = lines.length <= maxLines && lines.every((l) => ctx.measureText(l).width <= maxW);
    if (fits || size <= 18) {
      return { size, font: f, lines: lines.slice(0, maxLines) };
    }
    size = Math.max(18, Math.floor(size * 0.92));
  }
}

function lookupPhoto(photos: Map<string, PhotoAsset>, nombre?: string): PhotoAsset | null {
  if (!nombre) return null;
  const lower = nombre.trim().toLowerCase();
  if (photos.has(lower)) return photos.get(lower)!;
  const stem = lower.replace(/\.[^.]+$/, '');
  if (photos.has(stem)) return photos.get(stem)!;
  return null;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function createPinSprite(): HTMLCanvasElement {
  const s = document.createElement('canvas');
  s.width = 256;
  s.height = 256;
  const ctx = s.getContext('2d')!;
  // Shadow
  ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
  ctx.beginPath();
  ctx.ellipse(136, 158, 96, 96, 0, 0, Math.PI * 2);
  ctx.fill();
  // Base darker crimson
  ctx.fillStyle = 'rgb(150, 20, 22)';
  ctx.beginPath();
  ctx.ellipse(128, 128, 100, 100, 0, 0, Math.PI * 2);
  ctx.fill();
  // Main red dome
  const grad = ctx.createRadialGradient(102, 92, 12, 123, 117, 90);
  grad.addColorStop(0, '#ff5c59');
  grad.addColorStop(0.55, rgbCss(ROJO));
  grad.addColorStop(1, 'rgb(158, 22, 24)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(123, 117, 77, 77, 0, 0, Math.PI * 2);
  ctx.fill();
  // Specular highlight
  ctx.fillStyle = 'rgb(255, 195, 190)';
  ctx.beginPath();
  ctx.ellipse(101, 91, 22, 22, 0, 0, Math.PI * 2);
  ctx.fill();
  return s;
}

function createStampCanvas(texto: string): HTMLCanvasElement {
  const measure = document.createElement('canvas').getContext('2d')!;
  const f = fontSpec('titulo', 104);
  measure.font = f;
  const tw = measure.measureText(texto).width;
  const w = Math.ceil(tw + 90);
  const h = 180;

  const raw = document.createElement('canvas');
  raw.width = w;
  raw.height = h;
  const ctx = raw.getContext('2d')!;

  ctx.fillStyle = 'rgba(245, 238, 222, 0.90)';
  ctx.fillRect(4, 4, w - 8, h - 8);
  ctx.strokeStyle = rgbCss(ROJO);
  ctx.lineWidth = 12;
  ctx.strokeRect(4, 4, w - 8, h - 8);
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  ctx.font = f;
  ctx.fillStyle = rgbCss(ROJO);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(texto, w / 2, h / 2 + 2);

  // Distressed speckle noise matching motor.py rng(5) < 0.10
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  const rng = createRng(5);
  for (let i = 3; i < d.length; i += 4) {
    if (d[i] > 0 && rng() < 0.1) {
      d[i] = Math.floor(d[i] / 3);
    }
  }
  ctx.putImageData(imgData, 0, 0);

  // Rotate -11 degrees with expanded bounds
  const rad = (-11 * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const rw = Math.ceil(w * cos + h * sin);
  const rh = Math.ceil(w * sin + h * cos);
  const out = document.createElement('canvas');
  out.width = rw;
  out.height = rh;
  const octx = out.getContext('2d')!;
  octx.translate(rw / 2, rh / 2);
  octx.rotate(rad);
  octx.drawImage(raw, -w / 2, -h / 2);
  return out;
}

function drawClassifiedSilhouette(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: RGB
) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // Slate background
  ctx.fillStyle = 'rgb(26, 28, 34)';
  ctx.fillRect(x, y, w, h);

  // Diagonal hatch stripes matching motor.py sin_foto
  ctx.strokeStyle = 'rgb(40, 43, 52)';
  ctx.lineWidth = 10;
  for (let dx = -h; dx < w + h; dx += 46) {
    ctx.beginPath();
    ctx.moveTo(x + dx, y + h);
    ctx.lineTo(x + dx + h, y);
    ctx.stroke();
  }

  // Clean dossier silhouette
  const cx = x + w / 2;
  const cy = y + h * 0.4;
  const r = h * 0.17;
  ctx.fillStyle = 'rgb(78, 82, 94)';
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.arc(cx, y + h * 0.92, r * 2.1, Math.PI, 0, false);
  ctx.closePath();
  ctx.fill();

  // Label
  const fit = fitText(ctx, 'ARCHIVO CLASIFICADO', 'mono', h * 0.088, w * 0.88);
  ctx.font = fit.font;
  ctx.fillStyle = rgbCss(color);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(fit.lines[0], cx, y + h * 0.87);

  ctx.restore();
}

function createPhotoPaper(
  photo: PhotoAsset | null,
  pie: string,
  maxW: number,
  maxH: number,
  color: RGB
): HTMLCanvasElement {
  const borde = 22;
  const altoPie = pie ? 86 : 22;
  const iwMax = maxW - 2 * borde;
  const ihMax = maxH - borde - altoPie;

  let iw: number;
  let ih: number;
  if (!photo) {
    iw = iwMax;
    ih = Math.min(ihMax, Math.round(iwMax * 0.72));
  } else {
    const asp = Math.min(1.65, Math.max(0.78, photo.width / photo.height));
    iw = Math.round(Math.min(iwMax, ihMax * asp));
    ih = Math.round(iw / asp);
  }
  const cw = iw + 2 * borde;
  const ch = ih + borde + altoPie;

  const papel = document.createElement('canvas');
  papel.width = cw;
  papel.height = ch;
  const ctx = papel.getContext('2d')!;

  ctx.fillStyle = rgbCss(CREMA);
  ctx.fillRect(0, 0, cw, ch);

  if (!photo) {
    drawClassifiedSilhouette(ctx, borde, borde, iw, ih, color);
  } else {
    // Crop-fit matching PIL ImageOps.fit with centering=(0.5, 0.38)
    const srcW = photo.width;
    const srcH = photo.height;
    const srcAsp = srcW / srcH;
    const dstAsp = iw / ih;
    let sx = 0, sy = 0, sw = srcW, sh = srcH;
    if (srcAsp > dstAsp) {
      sw = srcH * dstAsp;
      sx = (srcW - sw) * 0.5;
    } else {
      sh = srcW / dstAsp;
      sy = (srcH - sh) * 0.38;
    }
    ctx.save();
    ctx.filter = 'contrast(1.08) saturate(1.08)';
    ctx.drawImage(photo.image, sx, sy, sw, sh, borde, borde, iw, ih);
    ctx.restore();
  }

  if (pie) {
    const fit = fitText(ctx, pie.toUpperCase(), 'mono', 46, cw - 2 * borde);
    ctx.font = fit.font;
    ctx.fillStyle = rgbCss(TINTA);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(fit.lines[0], cw / 2, ih + borde + altoPie / 2 - 2);
  }
  return papel;
}

function createNotePaper(
  nota: ElementoItem,
  maxW: number,
  maxH: number,
  letras: number,
  subrayado: number
): HTMLCanvasElement {
  const cw = Math.min(maxW, 900);
  const ch = Math.min(maxH, 700);
  const papel = document.createElement('canvas');
  papel.width = cw;
  papel.height = ch;
  const ctx = papel.getContext('2d')!;

  // Aged ruled paper matching motor.py papel_nota
  ctx.fillStyle = 'rgb(230, 220, 196)';
  ctx.fillRect(0, 0, cw, ch);

  ctx.strokeStyle = 'rgb(203, 192, 168)';
  ctx.lineWidth = 3;
  for (let y = 150; y < ch; y += 56) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(cw, y);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgb(190, 90, 80)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(64, 0);
  ctx.lineTo(64, ch);
  ctx.stroke();

  const titulo = nota._tipo === 'nota' ? String(nota.titulo || 'REGISTRO').toUpperCase() : 'REGISTRO';
  const fTit = fitText(ctx, titulo, 'mono', 62, cw - 130);
  ctx.font = fTit.font;
  ctx.fillStyle = rgbCss(TINTA);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillText(fTit.lines[0], 88, 56);

  const lineas = nota._tipo === 'nota' ? (nota.lineas || []).slice(0, 6) : [];
  let y = 180;
  let quedan = letras;
  for (let i = 0; i < lineas.length; i++) {
    const raw = String(lineas[i]).toUpperCase();
    const fl = fitText(ctx, raw, 'mono', 46, cw - 140);
    const fullLine = fl.lines[0];
    const vis = fullLine.slice(0, Math.max(0, quedan));
    quedan -= fullLine.length;

    ctx.font = fl.font;
    ctx.fillStyle = rgbCss(TINTA);
    ctx.fillText(vis, 88, y);

    if (i === 0 && subrayado > 0) {
      const fullW = ctx.measureText(fullLine).width;
      const wLine = fullW * subrayado;
      ctx.strokeStyle = rgbCss(ROJO);
      ctx.lineWidth = 9;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(84, y + fl.size + 14);
      ctx.lineTo(88 + wLine, y + fl.size + 8);
      ctx.stroke();
    }
    y += 84;
  }

  return papel;
}

function mountPaper(
  papel: HTMLCanvasElement,
  rotDeg: number
): { canvas: HTMLCanvasElement; pinDx: number; pinDy: number } {
  const cw = papel.width;
  const ch = papel.height;
  // Convert PIL CCW rotate(rotDeg) to canvas CW angle = -rotDeg
  const rad = (-rotDeg * Math.PI) / 180;
  const m = 60;
  const boxW = cw + 2 * m;
  const boxH = ch + 2 * m;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const outW = Math.ceil(boxW * cos + boxH * sin);
  const outH = Math.ceil(boxW * sin + boxH * cos);

  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d')!;
  ctx.translate(outW / 2, outH / 2);
  ctx.rotate(rad);

  // Drop shadow matching motor.py GaussianBlur(24) offset (+6, +26)
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.62)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetX = 6;
  ctx.shadowOffsetY = 24;
  ctx.fillStyle = '#000000';
  ctx.fillRect(-cw / 2, -ch / 2, cw, ch);
  ctx.restore();

  ctx.drawImage(papel, -cw / 2, -ch / 2);

  // Pin offset matching motor.py: ay = -(ch/2 - 14), a = radians(rot)
  const ay = -(ch / 2 - 14);
  const a = (rotDeg * Math.PI) / 180;
  return {
    canvas: out,
    pinDx: ay * Math.sin(a),
    pinDy: ay * Math.cos(a),
  };
}

function measureCallout(
  ctx: CanvasRenderingContext2D,
  dato: ElementoItem,
  k: number
): {
  nombre: string;
  extra: string;
  fNom: { size: number; font: string; lines: string[] };
  fExt: { size: number; font: string; lines: string[] };
  w: number;
  alto: number;
} {
  const nombre = dato._tipo === 'lugar' ? String(dato.nombre || '').toUpperCase() : '';
  const extra = dato._tipo === 'lugar' ? String(dato.dato || '') : '';
  const fNom = fitText(ctx, nombre, 'titulo', 58 * k, 640 * k);
  const fExt = fitText(ctx, extra, 'mono', 34 * k, 640 * k);
  ctx.font = fNom.font;
  const wNom = ctx.measureText(fNom.lines[0]).width;
  ctx.font = fExt.font;
  const wExt = extra ? ctx.measureText(fExt.lines[0]).width : 0;
  const w = Math.max(wNom, wExt) + 52 * k;
  const alto = (extra ? 142 : 92) * k;
  return { nombre: fNom.lines[0], extra: fExt.lines[0], fNom, fExt, w, alto };
}

function calloutPositions(x: number, y: number, w: number, alto: number, k: number): Array<[number, number]> {
  const a = 122 * k;
  const b = 90 * k;
  const c = 80 * k;
  return [
    [x + a, y - alto / 2],
    [x - a - w, y - alto / 2],
    [x - w / 2, y + 96 * k],
    [x - w / 2, y - 96 * k - alto],
    [x + b, y + c],
    [x - b - w, y + c],
    [x + b, y - c - alto],
    [x - b - w, y - c - alto],
  ];
}

function pickCalloutSlot(
  x: number,
  y: number,
  w: number,
  alto: number,
  k: number,
  ocupadas: Array<[number, number, number, number]>
): number {
  const sites = calloutPositions(x, y, w, alto, k);
  let bestIdx = 0;
  let bestScore = Infinity;
  for (let n = 0; n < sites.length; n++) {
    const [x0, y0] = sites[n];
    let area = 0;
    for (const [a, b, cc, dd] of ocupadas) {
      const ox = Math.max(0, Math.min(x0 + w, cc) - Math.max(x0, a));
      const oy = Math.max(0, Math.min(y0 + alto, dd) - Math.max(y0, b));
      area += ox * oy;
    }
    const fuera =
      Math.max(0, 30 - x0) +
      Math.max(0, x0 + w - (W - 30)) +
      Math.max(0, 190 - y0) +
      Math.max(0, y0 + alto - (H - 180));
    const score = area + fuera * 400 + n;
    if (score < bestScore) {
      bestScore = score;
      bestIdx = n;
    }
  }
  const [bx, by] = sites[bestIdx];
  ocupadas.push([bx, by, bx + w, by + alto]);
  return bestIdx;
}

export class DocumentaryEngine {
  readonly guion: Guion;
  readonly mapCanvas: HTMLCanvasElement;
  readonly total: number;
  readonly marcas: number[];
  readonly escenas: PlannedScene[];
  readonly keys: CameraKeyframe[];
  private readonly pinSprite: HTMLCanvasElement;
  private readonly glitchCanvas: HTMLCanvasElement;
  private readonly sitio = new Map<string, number>();
  private readonly sitioFinal = new Map<string, number>();
  private readonly scratchCtx: CanvasRenderingContext2D;
  private readonly vignetteGradient: CanvasGradient;

  constructor(
    guion: Guion,
    mapCanvas: HTMLCanvasElement,
    marcas: number[],
    photos: Map<string, PhotoAsset>
  ) {
    this.guion = guion;
    this.mapCanvas = mapCanvas;
    this.marcas = marcas;
    this.total = marcas[marcas.length - 1];
    this.pinSprite = createPinSprite();

    const scratch = document.createElement('canvas');
    scratch.width = 16;
    scratch.height = 16;
    this.scratchCtx = scratch.getContext('2d')!;

    this.glitchCanvas = document.createElement('canvas');
    this.glitchCanvas.width = W;
    this.glitchCanvas.height = H;

    // Vignette radial gradient matching Pantalla in motor.py
    const g = this.scratchCtx.createRadialGradient(W / 2, H / 2, W * 0.34, W / 2, H / 2, W * 0.72);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.28)');
    this.vignetteGradient = g;

    // Build planned scenes + card sprites
    const metaScenes = planificarMeta(guion, marcas);
    this.escenas = metaScenes.map((ms) => {
      const stampText = ms.escena.sello ? String(ms.escena.sello).toUpperCase() : '';
      const selloCanvas = stampText ? createStampCanvas(stampText) : null;
      const cartas: PlannedCard[] = [];

      if (!ms.mapa) {
        const slots = HUECOS[ms.cosas.length] || HUECOS[1];
        ms.cosas.forEach((dato, idx) => {
          const [hx, hy, mw, mh, rot] = slots[idx] || slots[0];
          const pos: [number, number] = [
            ms.centro[0] + (hx - BW / 2) * ESC,
            ms.centro[1] + (hy - BH / 2) * ESC,
          ];
          const papel =
            dato._tipo === 'foto'
              ? createPhotoPaper(lookupPhoto(photos, dato.archivo), String(dato.pie || ''), mw, mh, ms.color)
              : createNotePaper(dato, mw, mh, 0, 0);
          const mounted = mountPaper(papel, rot);
          cartas.push({
            pos,
            pin: [pos[0] + mounted.pinDx * ESC, pos[1] + mounted.pinDy * ESC],
            rot,
            box: [mw, mh],
            dato,
            width: papel.width,
            height: papel.height,
            canvas: mounted.canvas,
          });
        });
      }

      return {
        ...ms,
        cartas,
        selloCanvas,
      };
    });

    this.keys = clavesCamara(guion, this.escenas, this.total);

    // Precompute collision-avoiding callout positions for map scenes
    const mapScenes = this.escenas.filter((x) => x.mapa);
    for (const x of mapScenes) {
      const res = this.computeCalloutSites(x.T + x.d * 0.93, [x], 1.0);
      res.forEach((val, key) => this.sitio.set(key, val));
    }
    if (mapScenes.length > 0) {
      const resF = this.computeCalloutSites(this.total, mapScenes, 0.7);
      resF.forEach((val, key) => this.sitioFinal.set(key, val));
    }
  }

  private photosInView(
    t: number,
    pant: (p: [number, number]) => [number, number],
    s: number
  ): Array<[number, number, number, number]> {
    const cajas: Array<[number, number, number, number]> = [];
    for (const x of this.escenas) {
      if (x.mapa || x.cartas.length === 0 || t < x.entradas[0] || t >= x.vence) continue;
      for (const c of x.cartas) {
        const [cx, cy] = pant(c.pos);
        const w2 = (c.width * ESC * s) / 2;
        const h2 = (c.height * ESC * s) / 2;
        cajas.push([cx - w2, cy - h2, cx + w2, cy + h2]);
      }
    }
    return cajas;
  }

  private computeCalloutSites(
    momento: number,
    scenes: PlannedScene[],
    k: number
  ): Map<string, number> {
    const cam = camara(this.keys, momento);
    const s = W / cam.vw;
    const pant = (p: [number, number]): [number, number] => [
      (p[0] - cam.x0) * s,
      (p[1] - cam.y0) * s,
    ];
    const ocupadas = this.photosInView(momento, pant, s);
    for (const x of scenes) {
      for (const p of x.puntos) {
        const [qx, qy] = pant(p);
        ocupadas.push([qx - 60, qy - 48, qx + 60, qy + 48]);
      }
    }
    const out = new Map<string, number>();
    for (const x of scenes) {
      x.puntos.forEach((pt, j) => {
        const [px, py] = pant(pt);
        const m = measureCallout(this.scratchCtx, x.cosas[j], k);
        out.set(`${x.i}:${j}`, pickCalloutSlot(px, py, m.w, m.alto, k, ocupadas));
      });
    }
    return out;
  }

  private getCardSprite(c: PlannedCard, t: number, te: number): HTMLCanvasElement {
    if (c.dato._tipo !== 'nota') return c.canvas;
    const lineas = (c.dato.lineas || []).slice(0, 6);
    const totalChars = lineas.reduce((acc, s) => acc + String(s).length, 0);
    const letras = Math.floor(Math.min(totalChars, Math.max(0, t - te - 0.5) * 28));
    const sub = Math.round(suave((t - te - 1.8) / 0.6) * 100) / 100;
    const key = `${letras}:${sub}`;
    if (c.memoKey !== key || !c.memoCanvas) {
      const papel = createNotePaper(c.dato, c.box[0], c.box[1], letras, sub);
      c.memoCanvas = mountPaper(papel, c.rot).canvas;
      c.memoKey = key;
    }
    return c.memoCanvas;
  }

  private drawSprite(
    ctx: CanvasRenderingContext2D,
    sprite: HTMLCanvasElement,
    cx: number,
    cy: number,
    scale: number,
    alpha = 1.0
  ) {
    if (alpha <= 0.01) return;
    const dw = sprite.width * scale;
    const dh = sprite.height * scale;
    if (dw < 2 || dh < 2) return;
    if (cx + dw / 2 < 0 || cx - dw / 2 > W || cy + dh / 2 < 0 || cy - dh / 2 > H) return;
    ctx.save();
    if (alpha < 0.999) ctx.globalAlpha = alpha;
    ctx.drawImage(sprite, cx - dw / 2, cy - dh / 2, dw, dh);
    ctx.restore();
  }

  private drawString(
    ctx: CanvasRenderingContext2D,
    a: [number, number],
    b: [number, number],
    u: number,
    grosor: number,
    comba: number
  ) {
    if (u <= 0.005) return;
    const pts: Array<[number, number]> = [];
    for (let k = 0; k <= 32; k++) {
      const s = (u * k) / 32;
      pts.push([
        a[0] + (b[0] - a[0]) * s,
        a[1] + (b[1] - a[1]) * s + Math.sin(Math.PI * s) * comba,
      ]);
    }
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = grosor;

    // Shadow
    ctx.strokeStyle = 'rgb(14, 5, 4)';
    ctx.beginPath();
    ctx.moveTo(pts[0][0] + grosor * 0.6, pts[0][1] + grosor);
    for (let k = 1; k < pts.length; k++) {
      ctx.lineTo(pts[k][0] + grosor * 0.6, pts[k][1] + grosor);
    }
    ctx.stroke();

    // Red cord
    ctx.strokeStyle = rgbCss(ROJO);
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
    ctx.stroke();
    ctx.restore();
  }

  private drawOval(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    u: number,
    semilla: number,
    grosor: number
  ) {
    if (u <= 0.01) return;
    const n = Math.max(2, Math.floor(90 * u));
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    const trace = () => {
      ctx.beginPath();
      for (let k = 0; k < n; k++) {
        const th = -2.3 + (2 * Math.PI * 1.08 * k) / 89;
        const j = 1 + 0.035 * Math.sin(k * 0.55 + semilla);
        const x = cx + rx * j * Math.cos(th);
        const y = cy + ry * j * Math.sin(th);
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
    };

    trace();
    ctx.strokeStyle = 'rgb(255, 240, 214)';
    ctx.lineWidth = grosor + 5;
    ctx.stroke();

    trace();
    ctx.strokeStyle = rgbCss(ROJO);
    ctx.lineWidth = grosor;
    ctx.stroke();
    ctx.restore();
  }

  private drawDashedRoute(
    ctx: CanvasRenderingContext2D,
    a: [number, number],
    b: [number, number],
    u: number,
    grosor: number
  ) {
    if (u <= 0.01) return;
    const largo = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const pasos = Math.max(8, Math.min(220, Math.floor(largo / 22)));
    const p = (s: number): [number, number] => [
      a[0] + (b[0] - a[0]) * s,
      a[1] + (b[1] - a[1]) * s - Math.sin(Math.PI * s) * largo * 0.12,
    ];

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const [border, color] of [
      [grosor + 5, 'rgb(255, 240, 214)'],
      [grosor, rgbCss(ROJO)],
    ] as Array<[number, string]>) {
      ctx.strokeStyle = color;
      ctx.lineWidth = border;
      ctx.beginPath();
      for (let k = 0; k < Math.floor(pasos * u); k += 2) {
        const p0 = p(k / pasos);
        const p1 = p((k + 0.6) / pasos);
        const p2 = p(Math.min(1.0, (k + 1.2) / pasos));
        ctx.moveTo(p0[0], p0[1]);
        ctx.lineTo(p1[0], p1[1]);
        ctx.lineTo(p2[0], p2[1]);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawLocationCallout(
    ctx: CanvasRenderingContext2D,
    dato: ElementoItem,
    x: number,
    y: number,
    letras: number,
    slotIdx: number,
    k: number
  ) {
    if (letras <= 0) return;
    const m = measureCallout(ctx, dato, k);
    if (!m.nombre) return;
    const [x0, y0] = calloutPositions(x, y, m.w, m.alto, k)[slotIdx] || [x + 90 * k, y];
    const visName = m.nombre.slice(0, letras);
    const visExtra = m.extra.slice(0, Math.max(0, letras - m.nombre.length));

    ctx.font = m.fNom.font;
    const wVisNom = ctx.measureText(visName).width;
    ctx.font = m.fExt.font;
    const wVisExt = visExtra ? ctx.measureText(visExtra).width : 0;
    const anchoVis = Math.max(wVisNom, wVisExt) + 52 * k;

    ctx.save();
    drawRoundedRect(ctx, x0, y0, anchoVis, m.alto, 14 * k);
    ctx.fillStyle = 'rgba(14, 12, 12, 0.93)';
    ctx.fill();

    // Red bottom bar clipped nicely
    ctx.save();
    drawRoundedRect(ctx, x0, y0, anchoVis, m.alto, 14 * k);
    ctx.clip();
    ctx.fillStyle = rgbCss(ROJO);
    ctx.fillRect(x0, y0 + m.alto - 10 * k, anchoVis, 10 * k);
    ctx.restore();

    ctx.font = m.fNom.font;
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(visName, x0 + 26 * k, y0 + 14 * k);

    if (visExtra) {
      ctx.font = m.fExt.font;
      ctx.fillStyle = 'rgb(236, 214, 160)';
      ctx.fillText(visExtra, x0 + 26 * k, y0 + 84 * k);
    }
    ctx.restore();
  }

  private drawMapScene(
    ctx: CanvasRenderingContext2D,
    e: PlannedScene,
    t: number,
    pant: (p: [number, number]) => [number, number],
    s: number
  ) {
    const pos = e.puntos.map(pant);
    const entradas = e.entradas;
    const k = Math.min(1.0, Math.max(0.35, s / 1.2));

    for (let i = 1; i < pos.length; i++) {
      const ti = Math.max(entradas[i - 1] + 0.8, entradas[i] - 1.6);
      if (t >= ti) {
        const u = suave((t - ti) / Math.max(0.5, entradas[i] - ti));
        this.drawDashedRoute(ctx, pos[i - 1], pos[i], u, Math.max(3, 11 * k));
      }
    }

    for (let i = 0; i < pos.length; i++) {
      if (t >= entradas[i] - 0.2) {
        const [x, y] = pos[i];
        if (-200 < x && x < W + 200 && -200 < y && y < H + 200) {
          this.drawOval(ctx, x, y, 96 * k, 70 * k, suave((t - entradas[i] + 0.2) / 1.0), i * 1.7, Math.max(3, 9 * k));
          this.drawSprite(ctx, this.pinSprite, x, y, Math.max(16, 40 * k) / 200);
        }
      }
    }

    if (e.selloCanvas && t >= e.t_sello && t < e.T + e.d) {
      const u = suave((t - e.t_sello) / 0.45);
      this.drawSprite(ctx, e.selloCanvas, W - 330, H - 300, 0.66 * (1.4 - 0.4 * u), u);
    }
  }

  private drawPhotoScene(
    ctx: CanvasRenderingContext2D,
    e: PlannedScene,
    t: number,
    pant: (p: [number, number]) => [number, number],
    s: number
  ) {
    const [cx, cy] = pant(e.centro);
    if (cx < -1300 * s || cx > W + 1300 * s || cy < -800 * s || cy > H + 800 * s) return;
    const k = ESC * s;
    const { cartas, entradas } = e;

    // 1. Cards
    cartas.forEach((c, idx) => {
      const te = entradas[idx];
      if (t >= te) {
        const u = suave((t - te) / 0.9);
        const [x, y] = pant(c.pos);
        const sprite = this.getCardSprite(c, t, te);
        this.drawSprite(ctx, sprite, x, y - 34 * k * (1 - u), k * (1.07 - 0.07 * u), u);
      }
    });

    // 2. Red curved strings between pins
    for (let i = 1; i < cartas.length; i++) {
      const u = suave((t - entradas[i] - 0.6) / 1.0);
      this.drawString(
        ctx,
        pant(cartas[i - 1].pin),
        pant(cartas[i].pin),
        u,
        Math.max(2, 8 * k),
        34 * k
      );
    }

    // 3. Red pins & optional hand-drawn circles
    cartas.forEach((c, i) => {
      const te = entradas[i];
      if (t >= te + 0.6) {
        const [x, y] = pant(c.pin);
        this.drawSprite(ctx, this.pinSprite, x, y, Math.max(14, 50 * k) / 200);
      }
      if (c.dato._tipo === 'foto' && c.dato.circulo && t >= te + 1.2) {
        const [x, y] = pant(c.pos);
        this.drawOval(
          ctx,
          x,
          y - c.height * 0.1 * k,
          c.width * 0.27 * k,
          c.height * 0.29 * k,
          suave((t - te - 1.2) / 0.9),
          i * 1.7,
          Math.max(3, 12 * k)
        );
      }
    });

    // 4. Red tilted rubber stamp
    if (e.selloCanvas && t >= e.t_sello) {
      const u = suave((t - e.t_sello) / 0.45);
      let px: number;
      let py: number;
      let escala = 1.0;
      if (cartas.length === 0 || cartas.length === 4) {
        px = e.centro[0];
        py = e.centro[1] + 45 * ESC;
        escala = 0.82;
      } else {
        const c = cartas[cartas.length - 1];
        px = c.pos[0] + c.width * 0.12 * ESC;
        py = c.pos[1] + (c.height / 2 - 180) * ESC;
      }
      const [x, y] = pant([px, py]);
      this.drawSprite(ctx, e.selloCanvas, x, y, k * escala * (1.4 - 0.4 * u), u);
    }
  }

  private drawCallouts(
    ctx: CanvasRenderingContext2D,
    t: number,
    pant: (p: [number, number]) => [number, number],
    abreFinal: number | null
  ) {
    const mapScenes = this.escenas.filter((x) => x.mapa);
    if (abreFinal !== null && t >= abreFinal) {
      for (const x of mapScenes) {
        x.puntos.forEach((pt, j) => {
          const [px, py] = pant(pt);
          const slot = this.sitioFinal.get(`${x.i}:${j}`) ?? 0;
          this.drawLocationCallout(
            ctx,
            x.cosas[j],
            px,
            py,
            Math.floor((t - abreFinal - 0.5) * 22),
            slot,
            0.7
          );
        });
      }
      return;
    }

    for (const x of mapScenes) {
      if (t >= x.T + x.d + 1.0) continue;
      x.puntos.forEach((pt, j) => {
        if (t >= x.entradas[j] - 0.2) {
          const [px, py] = pant(pt);
          if (-100 < px && px < W + 100 && -100 < py && py < H + 100) {
            const slot = this.sitio.get(`${x.i}:${j}`) ?? 0;
            this.drawLocationCallout(
              ctx,
              x.cosas[j],
              px,
              py,
              Math.floor((t - x.entradas[j] - 0.3) * 18),
              slot,
              1.0
            );
          }
        }
      });
    }
  }

  private drawHeader(
    ctx: CanvasRenderingContext2D,
    escena: Escena,
    color: RGB,
    letras: number,
    sale: number
  ) {
    if (sale <= 0.01 || letras <= 0) return;
    // Scale from BWxBH (2880x1620) to WxH (1920x1080)
    const sc = ESC;
    ctx.save();
    ctx.globalAlpha = sale;
    ctx.scale(sc, sc);

    const tit = String(escena.etiqueta || '').toUpperCase();
    const fecha = String(escena.fecha || '').toUpperCase();

    if (tit) {
      const fit = fitText(ctx, tit, 'titulo', 112, 1750);
      const vis = fit.lines[0].slice(0, letras);
      ctx.font = fit.font;
      const w = ctx.measureText(vis).width;
      const boxW = w + 84;
      drawRoundedRect(ctx, 108, 96, boxW, 154, 24);
      ctx.fillStyle = 'rgba(12, 12, 14, 0.92)';
      ctx.fill();

      // Colored bottom stripe
      ctx.save();
      drawRoundedRect(ctx, 108, 96, boxW, 154, 24);
      ctx.clip();
      ctx.fillStyle = rgbCss(color);
      ctx.fillRect(108, 232, boxW, 18);
      ctx.restore();

      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(vis, 150, 166);
    }

    if (fecha) {
      const fit = fitText(ctx, fecha, 'serif', 96, 800);
      ctx.font = fit.font;
      const w = ctx.measureText(fit.lines[0]).width;
      const x = BW - 150 - w;
      drawRoundedRect(ctx, x - 40, 100, w + 80, 144, 20);
      ctx.fillStyle = 'rgba(238, 231, 213, 0.96)';
      ctx.fill();

      ctx.fillStyle = rgbCss(TINTA);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(fit.lines[0], x, 174);
    }

    ctx.restore();
  }

  private drawCenteredLine(
    ctx: CanvasRenderingContext2D,
    y: number,
    text: string,
    font: string,
    color: RGB,
    alpha: number,
    strokeW = 0
  ) {
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (strokeW > 0) {
      ctx.lineJoin = 'round';
      ctx.lineWidth = strokeW * 2;
      ctx.strokeStyle = `rgba(0,0,0,${alpha})`;
      ctx.strokeText(text, W / 2, y);
    }
    ctx.fillStyle = rgbCss(color, alpha);
    ctx.fillText(text, W / 2, y);
  }

  private drawOverlays(
    ctx: CanvasRenderingContext2D,
    tl: number,
    e: PlannedScene,
    sale: number
  ) {
    const { i, escena: esc, color, d: dur } = e;
    const ultima = i === this.escenas.length - 1;
    const inicio = inicioFotos(this.guion, i);
    const durCierre = ultima && this.guion.cierre ? Math.min(2.8, dur * 0.3) : 0;
    const fin = durCierre > 0 && tl > dur - durCierre;

    // 1. Opening title card (scene 0)
    if (i === 0 && this.guion.titulo && tl < inicio) {
      const a = suave(tl / 0.25) * (1 - suave((tl - inicio + 0.6) / 0.6));
      if (a > 0.005) {
        ctx.fillStyle = `rgba(0, 0, 0, ${0.6 * a})`;
        ctx.fillRect(0, 0, W, H);

        const fit = fitText(ctx, this.guion.titulo.toUpperCase(), 'serif', 112, W - 260, 3);
        const paso = fit.size * 1.25;
        let y = (H - fit.lines.length * paso) / 2 + paso * 0.4;
        for (const line of fit.lines) {
          this.drawCenteredLine(ctx, y, line, fit.font, BLANCO, a, 3);
          y += paso;
        }
        const barY = y - paso * 0.35 + 24;
        ctx.fillStyle = rgbCss(color, a);
        ctx.fillRect(W / 2 - 220, barY, 440 * suave(tl / 0.7), 10);

        if (this.guion.subtitulo) {
          const fs = fitText(ctx, this.guion.subtitulo.toUpperCase(), 'mono', 44, W - 300);
          this.drawCenteredLine(ctx, barY + 60, fs.lines[0], fs.font, BLANCO, a, 2);
        }
      }
    }

    // 2. Scene transition year + place card
    if (i > 0 && esc.lugar && esc.fecha && tl > 1.3 && tl < 3.5) {
      const a = suave((tl - 1.3) / 0.5) * (1 - suave((tl - 2.9) / 0.6));
      if (a > 0.005) {
        ctx.fillStyle = `rgba(0, 0, 0, ${0.46 * a})`;
        ctx.fillRect(0, 0, W, H);

        const fL = fitText(ctx, String(esc.lugar).toUpperCase(), 'mono', 48, W - 300);
        this.drawCenteredLine(ctx, 375, fL.lines[0], fL.font, BLANCO, a, 2);

        const fF = fitText(ctx, String(esc.fecha).toUpperCase(), 'serif', 196, W - 500);
        this.drawCenteredLine(ctx, 540, fF.lines[0], fF.font, BLANCO, a, 3);

        ctx.font = fF.font;
        const medio = ctx.measureText(fF.lines[0]).width / 2 + 60;
        const largo = 300 * suave((tl - 1.5) / 0.8);
        ctx.strokeStyle = rgbCss(color, a);
        ctx.lineWidth = 6;
        for (const lado of [-1, 1]) {
          const x = W / 2 + lado * medio;
          ctx.beginPath();
          ctx.moveTo(x, 545);
          ctx.lineTo(x + lado * largo, 545);
          ctx.stroke();
        }
      }
    }

    // 3. Tesis: crossed-out idea + serif response
    const tesis = esc.tesis;
    const tTesis = Math.max(inicio + 1.0, dur - 3.8 - (ultima ? durCierre + 3.6 : 0.6));
    const enTesis =
      Boolean(tesis?.tachado && tesis?.respuesta) &&
      tl >= tTesis &&
      tl < tTesis + 3.4 &&
      !fin;

    if (enTesis && tesis) {
      const u = tl - tTesis;
      const a = suave(u / 0.4) * (1 - suave((u - 2.9) / 0.5));
      if (a > 0.005) {
        ctx.fillStyle = `rgba(0, 0, 0, ${0.68 * a})`;
        ctx.fillRect(0, 0, W, H);

        const f1 = fitText(ctx, String(tesis.tachado).toUpperCase(), 'mono', 66, W - 320);
        ctx.font = f1.font;
        const fullW1 = ctx.measureText(f1.lines[0]).width;
        const x1 = (W - fullW1) / 2;
        const vis1 = f1.lines[0].slice(0, Math.floor(u * 30));
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = rgbCss(BLANCO, a);
        ctx.fillText(vis1, x1, 398);

        if (u > 1.0) {
          ctx.strokeStyle = rgbCss(ROJO, a);
          ctx.lineWidth = 11;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x1 - 14, 400);
          ctx.lineTo(x1 - 14 + (fullW1 + 28) * suave((u - 1.0) / 0.4), 396);
          ctx.stroke();
        }

        if (u > 1.45) {
          const f2 = fitText(ctx, String(tesis.respuesta).toUpperCase(), 'serif', 164, W - 280);
          ctx.font = f2.font;
          const baseW = ctx.measureText(f2.lines[0]).width;
          const fullW2 = ctx.measureText(f2.lines[0] + '.').width;
          const x2 = (W - fullW2) / 2;
          const vis2 = f2.lines[0].slice(0, Math.floor((u - 1.45) * 18));
          ctx.fillStyle = rgbCss(BLANCO, a);
          ctx.fillText(vis2, x2, 575);
          if (vis2.length === f2.lines[0].length) {
            ctx.fillStyle = rgbCss(ROJO, a);
            ctx.fillText('.', x2 + baseW, 575);
          }
        }
      }
    }

    // 4. Bottom caption (frase)
    const frase = String(esc.frase || '').toUpperCase();
    const { tFrase } = tiemposEscena(dur, e.cosas.length, inicio, e.mapa);
    if (frase && tl >= tFrase && !enTesis && !fin && sale > 0.01) {
      const a = suave((tl - tFrase) / 0.4) * sale;
      const fit = fitText(ctx, frase, 'titulo', 64, W - 260);
      ctx.font = fit.font;
      const w = ctx.measureText(fit.lines[0]).width;
      const boxW = w + 72;
      const x0 = (W - boxW) / 2;
      const y0 = H - 150 + 30 * (1 - a);

      ctx.save();
      drawRoundedRect(ctx, x0, y0, boxW, 104, 16);
      ctx.fillStyle = `rgba(10, 10, 12, ${0.91 * a})`;
      ctx.fill();

      ctx.save();
      drawRoundedRect(ctx, x0, y0, boxW, 104, 16);
      ctx.clip();
      ctx.fillStyle = rgbCss(color, a);
      ctx.fillRect(x0, y0 + 92, boxW * suave((tl - tFrase) / 0.9), 12);
      ctx.restore();

      ctx.fillStyle = `rgba(255, 255, 255, ${a})`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(fit.lines[0], W / 2, y0 + 46);
      ctx.restore();
    }

    // 5. Closing title with glitch / interference
    if (fin && this.guion.cierre) {
      const u = tl - (dur - durCierre);
      const a = suave(u / 0.5);
      ctx.fillStyle = `rgba(0, 0, 0, ${0.80 * a})`;
      ctx.fillRect(0, 0, W, H);

      const gctx = this.glitchCanvas.getContext('2d')!;
      gctx.clearRect(0, 0, W, H);
      const fit = fitText(gctx, this.guion.cierre.toUpperCase(), 'serif', 118, W - 260, 3);
      const paso = fit.size * 1.25;
      let y = (H - fit.lines.length * paso) / 2 + paso * 0.5;
      for (const line of fit.lines) {
        this.drawCenteredLine(gctx, y, line, fit.font, BLANCO, a, 3);
        y += paso;
      }

      if (u < 0.5 || (u > 1.55 && u < 1.7)) {
        const rng = createRng(Math.floor(u * FPS) + 11);
        const temp = document.createElement('canvas');
        temp.width = W;
        temp.height = H;
        const tctx = temp.getContext('2d')!;
        tctx.drawImage(this.glitchCanvas, 0, 0);
        for (let k = 0; k < 10; k++) {
          const y0 = Math.floor(H * 0.3 + rng() * H * 0.36);
          const alto = Math.floor(8 + rng() * 32);
          const dx = Math.floor(-60 + rng() * 120);
          tctx.clearRect(0, y0, W, alto);
          tctx.drawImage(this.glitchCanvas, 0, y0, W, alto, dx, y0, W, alto);
        }
        ctx.drawImage(temp, 0, 0);
      } else {
        ctx.drawImage(this.glitchCanvas, 0, 0);
      }
    }
  }

  getActiveScene(t: number): PlannedScene {
    for (let i = this.escenas.length - 1; i >= 0; i--) {
      if (t >= this.escenas[i].T - 1e-6) return this.escenas[i];
    }
    return this.escenas[0];
  }

  renderFrame(ctx: CanvasRenderingContext2D, tRaw: number) {
    const t = Math.min(this.total, Math.max(0, tRaw));
    const cam = camara(this.keys, t);
    const s = W / cam.vw;

    // 1. Draw zoomed map viewport from high-res offscreen map canvas
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      this.mapCanvas,
      cam.x0 * MAP_DRAW_SCALE,
      cam.y0 * MAP_DRAW_SCALE,
      cam.vw * MAP_DRAW_SCALE,
      cam.vh * MAP_DRAW_SCALE,
      0,
      0,
      W,
      H
    );

    const pant = (p: [number, number]): [number, number] => [
      (p[0] - cam.x0) * s,
      (p[1] - cam.y0) * s,
    ];

    const e = this.getActiveScene(t);
    const tl = t - e.T;
    const ultima = e.i === this.escenas.length - 1;
    const durCierre = ultima && this.guion.cierre ? Math.min(2.8, e.d * 0.3) : 0;
    const abre = ultima ? e.d - durCierre - 3.6 : 1e9;

    // 2. Map routes first, then photo boards on top (exact motor.py z-order)
    for (const x of this.escenas) {
      if (x.mapa && x.entradas.length > 0 && t >= x.entradas[0] - 0.2) {
        this.drawMapScene(ctx, x, t, pant, s);
      }
    }
    for (const x of this.escenas) {
      const startAt = x.entradas.length > 0 ? x.entradas[0] : x.T + 1.0;
      if (!x.mapa && t >= startAt && t < x.vence) {
        this.drawPhotoScene(ctx, x, t, pant, s);
      }
    }

    // 3. Location callouts on top of photos & routes
    this.drawCallouts(ctx, t, pant, ultima ? e.T + abre : null);

    // 4. Final pull-back red threads uniting the entire story
    if (ultima && tl > abre + 0.6) {
      const centros = this.escenas
        .filter((x) => !x.mapa && x.cartas.length > 0 && t < x.vence)
        .map((x) => pant(x.cartas[0].pin));
      for (let i = 1; i < centros.length; i++) {
        this.drawString(
          ctx,
          centros[i - 1],
          centros[i],
          suave((tl - abre - 0.6 - i * 0.15) / 0.8),
          4.0,
          30
        );
      }
      const pinAlpha = suave((tl - abre - 0.6) / 0.4);
      for (const p of centros) {
        this.drawSprite(ctx, this.pinSprite, p[0], p[1], 0.14, pinAlpha);
      }
    }

    // 5. Soft cinematic vignette
    ctx.fillStyle = this.vignetteGradient;
    ctx.fillRect(0, 0, W, H);

    // 6. Top header bar (etiqueta + fecha)
    const sale = !ultima ? 1 - suave((tl - (e.d - 0.7)) / 0.5) : 1 - suave((tl - abre) / 0.6);
    const letras = Math.min(80, Math.floor(Math.max(0, tl - (e.i === 0 ? 0.35 : 0.8)) * 20));
    if (sale > 0.01) {
      this.drawHeader(ctx, e.escena, e.color, letras, sale);
    }

    // 7. Narrative overlays (title, year card, thesis, caption, closing glitch)
    this.drawOverlays(ctx, tl, e, sale);

    // 8. Fade in / out to black
    if (t > this.total - 0.6) {
      const fadeOut = suave((t - this.total + 0.6) / 0.55);
      ctx.fillStyle = `rgba(0, 0, 0, ${fadeOut})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (t < 0.3) {
      const fadeIn = 1 - (0.35 + (0.65 * t) / 0.3);
      ctx.fillStyle = `rgba(0, 0, 0, ${fadeIn})`;
      ctx.fillRect(0, 0, W, H);
    }
  }

  // Contact sheet matching `motor.py --vistas`
  renderContactSheet(): { canvas: HTMLCanvasElement; timestamps: number[] } {
    const n = this.escenas.length;
    const cols = n < 5 ? 2 : 3;
    const rows = Math.ceil(n / cols);
    const tw = 640;
    const th = 360;

    const sheet = document.createElement('canvas');
    sheet.width = cols * tw;
    sheet.height = rows * th;
    const sctx = sheet.getContext('2d')!;
    sctx.fillStyle = '#0e0f11';
    sctx.fillRect(0, 0, sheet.width, sheet.height);

    const frame = document.createElement('canvas');
    frame.width = W;
    frame.height = H;
    const fctx = frame.getContext('2d')!;

    const timestamps: number[] = [];
    this.escenas.forEach((e, i) => {
      const parte = i === n - 1 ? 0.45 : 0.82;
      const ts = e.T + e.d * parte;
      timestamps.push(ts);
      this.renderFrame(fctx, ts);
      const dx = (i % cols) * tw;
      const dy = Math.floor(i / cols) * th;
      sctx.drawImage(frame, dx, dy, tw, th);
    });

    return { canvas: sheet, timestamps };
  }
}
