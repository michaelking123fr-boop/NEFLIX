import type {
  CameraKeyframe,
  CameraRect,
  ElementoItem,
  Escena,
  EstiloMapa,
  Guion,
  PlannedScene,
  RGB,
  ValidationResult,
} from '../types/documentary';

// Exact constants from motor.py
export const W = 1920;
export const H = 1080;
export const FPS = 30;
export const SR = 48000;
export const BW = 2880;
export const BH = 1620;
export const MW = 5760;
export const MH = 3240;
export const ESC = 1920 / BW; // 2/3

export const COLORES: Record<string, RGB> = {
  rojo: [224, 52, 52],
  azul: [46, 130, 240],
  naranja: [240, 138, 32],
  verde: [44, 190, 120],
  violeta: [150, 90, 240],
};

export const COLOR_ORDER: RGB[] = [
  COLORES.rojo,
  COLORES.azul,
  COLORES.naranja,
  COLORES.verde,
  COLORES.violeta,
];

export const CREMA: RGB = [238, 231, 213];
export const TINTA: RGB = [34, 30, 27];
export const ROJO: RGB = [214, 40, 38];
export const BLANCO: RGB = [255, 255, 255];

export const TINTES: Record<string, [RGB, RGB, RGB]> = {
  rojo: [
    [44, 8, 8],
    [146, 42, 30],
    [232, 164, 112],
  ],
  azul: [
    [4, 14, 34],
    [24, 78, 136],
    [134, 200, 228],
  ],
  naranja: [
    [40, 18, 4],
    [150, 86, 34],
    [236, 196, 132],
  ],
  verde: [
    [2, 22, 16],
    [18, 94, 68],
    [144, 216, 166],
  ],
  violeta: [
    [20, 6, 38],
    [86, 48, 134],
    [200, 168, 232],
  ],
};

// Exact HUECOS layout slots from motor.py: [hx, hy, maxW, maxH, rotDeg]
export const HUECOS: Record<number, Array<[number, number, number, number, number]>> = {
  1: [[1440, 880, 1640, 1100, -2]],
  2: [
    [790, 860, 1240, 1020, -3.5],
    [2090, 880, 1240, 1020, 3],
  ],
  3: [
    [610, 830, 900, 920, -4],
    [1440, 910, 900, 920, 2.5],
    [2270, 830, 900, 920, -2],
  ],
  4: [
    [760, 575, 960, 545, -3],
    [2120, 580, 960, 545, 2.5],
    [840, 1130, 960, 545, 2],
    [2040, 1125, 960, 545, -3],
  ],
};

export const MUNDO: Array<[number, number]> = [
  [55.0, -110.0],
  [-20.0, 100.0],
];

// SITIOS grid matching motor.py: range(540, MH-539, 180) x range(960, MW-959, 240)
export const SITIOS: Array<[number, number]> = (() => {
  const list: Array<[number, number]> = [];
  for (let y = 540; y < MH - 539; y += 180) {
    for (let x = 960; x < MW - 959; x += 240) {
      list.push([x, y]);
    }
  }
  return list;
})();

export function rgbCss(c: RGB, alpha = 1): string {
  return alpha >= 1 ? `rgb(${c[0]}, ${c[1]}, ${c[2]})` : `rgba(${c[0]}, ${c[1]}, ${c[2]}, ${alpha})`;
}

export function suave(x: number): number {
  const c = Math.min(1, Math.max(0, x));
  return c * c * (3 - 2 * c);
}

export function rebote(x: number, s = 1.7): number {
  const c = Math.min(1, Math.max(0, x)) - 1;
  return 1 + (s + 1) * c ** 3 + s * c ** 2;
}

export function dist(a: [number, number], b: [number, number]): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

export function normalizeStyle(style?: string): EstiloMapa {
  const s = String(style || 'antiguo').toLowerCase();
  if (s === 'natural' || s === 'azul' || s === 'verde' || s === 'violeta' || s === 'naranja') {
    return s;
  }
  return 'antiguo';
}

export function colorDe(escena: Escena, i: number): RGB {
  const key = String(escena.color || '').toLowerCase();
  return COLORES[key] ?? COLOR_ORDER[i % COLOR_ORDER.length];
}

// Point-in-polygon matching mapa.py `dentro`
export function dentro(lon: number, lat: number, anillo: Array<[number, number]>): boolean {
  const n = anillo.length;
  if (n < 3) return false;
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = anillo[i][0];
    const yi = anillo[i][1];
    const xj = anillo[j][0];
    const yj = anillo[j][1];
    const intersect = yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

// Projection matching mapa.py `Vista`
export class Vista {
  lat0: number;
  lon0: number;
  k: number;
  w: number;
  h: number;
  s: number;

  constructor(puntos: Array<[number, number]>, w: number, h: number) {
    const lats = puntos.map((p) => p[0]);
    const lons = puntos.map((p) => p[1]);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLon = Math.min(...lons);
    const maxLon = Math.max(...lons);
    this.lat0 = (maxLat + minLat) / 2;
    this.lon0 = (maxLon + minLon) / 2;
    this.k = Math.max(0.25, Math.cos((this.lat0 * Math.PI) / 180));
    const ancho = Math.max(
      (maxLon - minLon) * this.k * 1.7,
      ((maxLat - minLat) * 1.7 * w) / h,
      30.0
    );
    this.w = w;
    this.h = h;
    this.s = w / ancho;
  }

  xy(lat: number, lon: number): [number, number] {
    return [
      (lon - this.lon0) * this.k * this.s + this.w / 2,
      (this.lat0 - lat) * this.s + this.h / 2,
    ];
  }
}

export function puntosHistoria(g: Guion): { puntos: Array<[number, number]>; isWorld: boolean } {
  const seen = new Set<string>();
  const pts: Array<[number, number]> = [];
  const push = (lat: number, lon: number) => {
    const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
    if (!seen.has(key) && Number.isFinite(lat) && Number.isFinite(lon)) {
      seen.add(key);
      pts.push([lat, lon]);
    }
  };
  for (const e of g.escenas || []) {
    for (const l of e.lugares || []) {
      if (typeof l.lat === 'number' && typeof l.lon === 'number') {
        push(l.lat, l.lon);
      }
    }
    const u = e.ubicacion || g.ubicacion;
    if (u && typeof u.lat === 'number' && typeof u.lon === 'number') {
      push(u.lat, u.lon);
    }
  }
  if (pts.length === 0) {
    return { puntos: MUNDO, isWorld: true };
  }
  return { puntos: pts, isWorld: false };
}

export function elementos(escena: Escena): ElementoItem[] {
  if (escena.lugares && escena.lugares.length > 0) {
    return escena.lugares.slice(0, 4).map((l) => ({ ...l, _tipo: 'lugar' as const }));
  }
  const cosas: ElementoItem[] = (escena.fotos || []).map((f) => ({ ...f, _tipo: 'foto' as const }));
  if (escena.nota) {
    cosas.splice(Math.min(1, cosas.length), 0, { ...escena.nota, _tipo: 'nota' as const });
  }
  return cosas.slice(0, 4);
}

export function inicioFotos(g: Guion, i: number): number {
  const e = g.escenas[i];
  if (i === 0) {
    return g.titulo ? 2.8 : 0.5;
  }
  if (!e?.lugares || e.lugares.length === 0) {
    return 0.35;
  }
  return e.lugar && e.fecha ? 2.6 : 1.6;
}

export function tiemposEscena(
  dur: number,
  n: number,
  inicio: number,
  esMapa = false
): { entradas: number[]; tSello: number; tFrase: number } {
  const ini = Math.min(inicio, dur * 0.35);
  const util = Math.max(1.0, dur * (esMapa ? 0.74 : 0.58) - ini);
  const entradas: number[] = [];
  const denom = Math.max(1, n);
  for (let i = 0; i < n; i++) {
    entradas.push(ini + i * (util / denom));
  }
  return {
    entradas,
    tSello: Math.min(dur - 1.2, dur * 0.74),
    tFrase: Math.min(dur - 1.0, dur * 0.64),
  };
}

// Estimate narration duration when no MP3 is uploaded (~140 words/min, floor 9s per scene)
export function estimarDuracion(escenas: Escena[]): number {
  let total = 0;
  for (const e of escenas) {
    const words = String(e.narracion || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean).length;
    const isMap = Boolean(e.lugares && e.lugares.length > 0);
    const est = isMap
      ? Math.max(12, Math.round((words / 138) * 60))
      : Math.max(8.5, Math.round((words / 140) * 60));
    total += est;
  }
  return Math.max(10, total);
}

// Exact cuts algorithm matching motor.py `cortes`
export function cortes(escenas: Escena[], total: number, pausas: number[]): number[] {
  if (escenas.length === 0) return [0, total];
  const pesos = escenas.map((e) => Math.max(1, String(e.narracion || '').length));
  const suma = pesos.reduce((a, b) => a + b, 0);
  let acum = 0;
  const marcas: number[] = [0.0];
  const minimo = Math.min(3.0, (total / escenas.length) * 0.6);

  for (let i = 0; i < pesos.length - 1; i++) {
    acum += pesos[i];
    let t = (total * acum) / suma;
    if (pausas.length > 0) {
      let cerca = pausas[0];
      let bestD = Math.abs(cerca - t);
      for (const p of pausas) {
        const dp = Math.abs(p - t);
        if (dp < bestD) {
          bestD = dp;
          cerca = p;
        }
      }
      if (bestD <= 2.0) {
        t = cerca;
      }
    }
    const resto = pesos.length - 1 - i;
    t = Math.min(Math.max(t, marcas[marcas.length - 1] + minimo), total - minimo * resto);
    marcas.push(t);
  }
  marcas.push(total);
  return marcas;
}

// Pure scene placement planner matching motor.py `planificar`
export function planificarMeta(g: Guion, marcas: number[]): Omit<PlannedScene, 'cartas' | 'selloCanvas'>[] {
  const { puntos } = puntosHistoria(g);
  const v = new Vista(puntos, MW, MH);

  const ciudades: Array<[number, number]> = [];
  const rutas: Array<[number, number]> = [];
  const routeFrames: Array<[number, number, number, number]> = [];
  for (const e of g.escenas) {
    const ps: Array<[number, number]> = [];
    for (const l of e.lugares || []) {
      if (typeof l.lat === 'number' && typeof l.lon === 'number') {
        const xy = v.xy(l.lat, l.lon);
        ciudades.push(xy);
        ps.push(xy);
      }
    }
    if (ps.length > 0) {
      const xs = ps.map((p) => p[0]);
      const ys = ps.map((p) => p[1]);
      const mx = (Math.max(...xs) + Math.min(...xs)) / 2;
      const my = (Math.max(...ys) + Math.min(...ys)) / 2;
      const vw = Math.max(
        2000,
        (Math.max(...xs) - Math.min(...xs)) * 1.45,
        ((Math.max(...ys) - Math.min(...ys)) * 1.45 * 16) / 9
      );
      const vh = (vw * 9) / 16;
      routeFrames.push([mx - vw / 2, my - vh / 2, mx + vw / 2, my + vh / 2]);
    }
    for (let k = 0; k < ps.length - 1; k++) {
      const a = ps[k];
      const b = ps[k + 1];
      for (let s = 0; s <= 12; s++) {
        rutas.push([a[0] + ((b[0] - a[0]) * s) / 12, a[1] + ((b[1] - a[1]) * s) / 12]);
      }
    }
  }

  const usadas: Array<{ pos: [number, number]; info: Omit<PlannedScene, 'cartas' | 'selloCanvas'> }> = [];
  let antes: [number, number] = [MW / 2, MH / 2];
  const result: Omit<PlannedScene, 'cartas' | 'selloCanvas'>[] = [];

  for (let i = 0; i < g.escenas.length; i++) {
    const e = g.escenas[i];
    const T = marcas[i];
    const d = marcas[i + 1] - marcas[i];
    const cosas = elementos(e);
    const esMapa = cosas.length > 0 && cosas[0]._tipo === 'lugar';
    const { entradas, tSello } = tiemposEscena(d, cosas.length, inicioFotos(g, i), esMapa);

    const info: Omit<PlannedScene, 'cartas' | 'selloCanvas'> = {
      i,
      T,
      d,
      mapa: esMapa,
      cosas,
      color: colorDe(e, i),
      entradas: entradas.map((x) => T + x),
      t_sello: T + tSello,
      vence: 1e9,
      escena: e,
      centro: antes,
      puntos: [],
    };

    if (esMapa) {
      info.puntos = cosas.map((l) => {
        if (l._tipo === 'lugar' && typeof l.lat === 'number' && typeof l.lon === 'number') {
          return v.xy(l.lat, l.lon);
        }
        const lx = l._tipo === 'lugar' && typeof l.x === 'number' ? l.x : 0.5;
        const ly = l._tipo === 'lugar' && typeof l.y === 'number' ? l.y : 0.5;
        return [lx * MW, ly * MH];
      });
      antes = info.puntos[info.puntos.length - 1];
    } else {
      const u = e.ubicacion || g.ubicacion;
      const meta: [number, number] = u ? v.xy(u.lat, u.lon) : antes;
      if (cosas.length === 0) {
        info.centro = antes;
        result.push(info);
        continue;
      }
      let libres: Array<[number, number]> = [];
      while (true) {
        libres = SITIOS.filter((c) =>
          usadas.every((q) => Math.abs(c[0] - q.pos[0]) >= 2000 || Math.abs(c[1] - q.pos[1]) >= 1080)
        );
        if (libres.length > 0 || usadas.length === 0) break;
        const evicted = usadas.shift()!;
        evicted.info.vence = T - 0.5;
      }
      if (libres.length === 0) libres = [[MW / 2, MH / 2]];

      let bestC = libres[0];
      let bestCost = Infinity;
      for (const c of libres) {
        let tapa = 0;
        for (const p of ciudades) {
          if (Math.abs(p[0] - c[0]) < 1500 && Math.abs(p[1] - c[1]) < 950) tapa++;
        }
        let cruza = 0;
        for (const p of rutas) {
          if (Math.abs(p[0] - c[0]) < 1350 && Math.abs(p[1] - c[1]) < 850) cruza++;
        }
        let frameOverlap = 0;
        const cx0 = c[0] - 900;
        const cy0 = c[1] - 500;
        const cx1 = c[0] + 900;
        const cy1 = c[1] + 500;
        for (const [rx0, ry0, rx1, ry1] of routeFrames) {
          const ox = Math.max(0, Math.min(cx1, rx1) - Math.max(cx0, rx0));
          const oy = Math.max(0, Math.min(cy1, ry1) - Math.max(cy0, ry0));
          frameOverlap += ox * oy;
        }
        const cost = dist(c, meta) + 3500 * tapa + 900 * cruza + frameOverlap * 0.025;
        if (cost < bestCost) {
          bestCost = cost;
          bestC = c;
        }
      }
      info.centro = bestC;
      usadas.push({ pos: bestC, info });
      antes = bestC;
    }
    result.push(info);
  }
  return result;
}

// Camera keyframe builder matching motor.py `claves_camara`
export function clavesCamara(
  g: Guion,
  escenas: Array<Pick<PlannedScene, 'i' | 'T' | 'd' | 'mapa' | 'puntos' | 'centro' | 'cosas' | 'entradas'>>,
  total: number
): CameraKeyframe[] {
  const K: CameraKeyframe[] = [];

  const poner = (t: number, x: number, y: number, vw: number) => {
    let tt = t;
    if (K.length > 0 && tt < K[K.length - 1].t + 0.35) {
      tt = K[K.length - 1].t + 0.35;
    }
    K.push({ t: tt, x, y, vw: Math.min(MW, vw) });
  };

  if (escenas.length === 0) {
    return [{ t: 0, x: MW / 2, y: MH / 2, vw: MW }];
  }

  const last = escenas[escenas.length - 1];
  const durC = g.cierre ? Math.min(2.8, last.d * 0.3) : 0.0;

  for (const e of escenas) {
    const { i, T, d } = e;
    const viaje = Math.min(2.2, d * 0.32);
    const llega = i === 0 ? 0.0 : T + viaje * 0.55;
    const ultima = i === escenas.length - 1;
    const sale = T + d - viaje * 0.45;
    let fin: [number, number, number];

    if (e.mapa) {
      const n = e.puntos.length;
      for (let j = 0; j < n; j++) {
        const p = e.puntos[j];
        const ta = e.entradas[j];
        poner(Math.max(ta, llega), p[0], p[1], 1640);
        const sig = j + 1 < n ? e.entradas[j + 1] : T + d * 0.78;
        poner(ta + (sig - ta) * 0.34, p[0], p[1], 1540);
      }
      const xs = e.puntos.map((p) => p[0]);
      const ys = e.puntos.map((p) => p[1]);
      const mx = (Math.max(...xs) + Math.min(...xs)) / 2;
      const my = (Math.max(...ys) + Math.min(...ys)) / 2;
      const vtodo = Math.max(
        2000,
        (Math.max(...xs) - Math.min(...xs)) * 1.45,
        ((Math.max(...ys) - Math.min(...ys)) * 1.45 * 16) / 9
      );
      fin = [mx, my, vtodo];
    } else {
      const [cx, cy] = e.centro;
      const varios = e.cosas.length > 1;
      let ix = cx;
      let iy = cy;
      if (varios && HUECOS[e.cosas.length]) {
        const [hx, hy] = HUECOS[e.cosas.length][0];
        ix = cx + (hx - BW / 2) * ESC * 0.5;
        iy = cy + (hy - BH / 2) * ESC * 0.5;
      }
      poner(llega, ix, iy, 1920 / (varios ? 1.18 : 1.0));
      fin = [cx, cy, 1920 / (varios ? 1.0 : 1.13)];
    }

    if (!ultima) {
      if (!e.mapa) {
        poner(Math.max(llega + 0.8, T + d * 0.74), fin[0], fin[1], fin[2]);
        poner(sale, fin[0] + (i % 2 ? 22 : -22), fin[1], fin[2] * 0.975);
      } else {
        poner(sale, fin[0], fin[1], fin[2]);
      }
    } else {
      const abre = T + d - durC - 1.2;
      const lastEnt = e.entradas.length > 0 ? e.entradas[e.entradas.length - 1] + 1.6 : T;
      const quieto = Math.max(abre - 2.8, llega + 0.8, lastEnt);
      poner(quieto, fin[0], fin[1], fin[2]);
      const usados: Array<[number, number]> = [];
      for (const x of escenas) {
        if (x.mapa) usados.push(...x.puntos);
        else usados.push(x.centro);
      }
      const xs = usados.map((p) => p[0]);
      const ys = usados.map((p) => p[1]);
      const todo = Math.max(
        Math.max(...xs) - Math.min(...xs) + 2300,
        ((Math.max(...ys) - Math.min(...ys) + 1350) * 16) / 9
      );
      const midX = (Math.max(...xs) + Math.min(...xs)) / 2;
      const midY = (Math.max(...ys) + Math.min(...ys)) / 2;
      poner(Math.max(abre, quieto + 1.8), midX, midY, todo);
      poner(total, midX, midY, todo * 0.975);
    }
  }
  return K;
}

// Camera interpolation matching motor.py `camara`
export function camara(K: CameraKeyframe[], t: number): CameraRect {
  if (K.length === 0) return { x0: 0, y0: 0, vw: MW, vh: MH };
  let a = K[0];
  let b = K[0];
  let u = 0;

  if (t > K[0].t) {
    a = K[K.length - 1];
    b = K[K.length - 1];
    for (let i = 0; i < K.length - 1; i++) {
      if (K[i].t <= t && t <= K[i + 1].t) {
        a = K[i];
        b = K[i + 1];
        break;
      }
    }
    u = suave((t - a.t) / Math.max(0.001, b.t - a.t));
  }

  let vw = Math.exp(Math.log(a.vw) + (Math.log(b.vw) - Math.log(a.vw)) * u);
  const lejos = Math.hypot(a.x - b.x, a.y - b.y);
  if (lejos > 0.45 * Math.min(a.vw, b.vw)) {
    const medio = Math.min(MW, Math.max(a.vw, b.vw, lejos * 1.25));
    if (medio > vw) {
      vw *= Math.pow(medio / vw, Math.sin(Math.PI * u));
    }
  }
  const x = a.x + (b.x - a.x) * u;
  const y = a.y + (b.y - a.y) * u;
  vw = Math.min(vw, MW);
  const vh = (vw * 9) / 16;
  return {
    x0: Math.min(Math.max(x - vw / 2, 0), MW - vw),
    y0: Math.min(Math.max(y - vh / 2, 0), MH - vh),
    vw,
    vh,
  };
}

// Validation mirroring motor.py `leer_guion` + `--revisar`
export function validarGuion(
  g: Guion,
  marcas?: number[],
  availablePhotos?: Set<string>
): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const missingPhotos: string[] = [];

  if (!g || !Array.isArray(g.escenas) || g.escenas.length === 0) {
    return {
      valid: false,
      errors: ['guion.json necesita la lista «escenas» con al menos una escena.'],
      warnings,
      missingPhotos,
    };
  }

  g.escenas.forEach((e, idx) => {
    const n = idx + 1;
    if (!String(e?.narracion || '').trim()) {
      errors.push(`La escena ${n} no tiene «narracion».`);
    }
    const hasLugares = Boolean(e?.lugares && e.lugares.length > 0);
    const hasFotos = Boolean(e?.fotos && e.fotos.length > 0);
    const hasNota = Boolean(e?.nota);

    if (hasLugares && (hasFotos || hasNota)) {
      errors.push(`La escena ${n} es de mapa: usa «lugares» sin «fotos» ni «nota».`);
    }
    if (hasLugares && !g.mapa) {
      if ((e.lugares || []).some((l) => typeof l.lat !== 'number' || typeof l.lon !== 'number')) {
        errors.push(`Escena ${n}: cada lugar necesita coordenadas numéricas «lat» y «lon».`);
      }
    }
    if ((e.lugares || []).length > 4) {
      errors.push(`La escena ${n} tiene más de 4 lugares.`);
    }
    if ((e.fotos || []).length + (hasNota ? 1 : 0) > 4) {
      errors.push(`La escena ${n} tiene más de 4 elementos (fotos más nota).`);
    }

    if (marcas && marcas.length > idx + 1) {
      const dur = marcas[idx + 1] - marcas[idx];
      if (dur > 20) {
        warnings.push(`Escena ${n} es larga (${dur.toFixed(1)} s); conviene partirla.`);
      }
      if (hasLugares && dur < 3.5 * (e.lugares?.length || 0) + 2) {
        warnings.push(
          `Escena ${n} es de mapa y es corta (${dur.toFixed(1)} s); alarga su narración o usa menos lugares.`
        );
      }
    }

    for (const f of e.fotos || []) {
      const key = String(f.archivo || '').trim();
      const stem = key.replace(/\.[^.]+$/, '').toLowerCase();
      if (
        availablePhotos &&
        !availablePhotos.has(key.toLowerCase()) &&
        !availablePhotos.has(stem)
      ) {
        missingPhotos.push(`Escena ${n}: ${key}`);
      }
    }
  });

  return { valid: errors.length === 0, errors, warnings, missingPhotos };
}

export function formatTime(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  const tenths = Math.floor((s % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}.${tenths}`;
}

export function formatClock(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = Math.floor(s % 60);
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

// Seeded deterministic PRNG (Mulberry32) so stamps, noise, and glitch look identical across preview & export
export function createRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
