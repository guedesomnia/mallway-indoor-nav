// Leitura da planta: a equipe toca num corredor e o app descobre, pela cor, por onde as pessoas andam.
//   cor do corredor → máscara → buracos pequenos (ícones) tapados → linha central → grafo de corredores
// e, tocando dentro de uma loja, o contorno dela. Tudo roda no navegador, sobre a planta já enviada.
// As coordenadas de entrada e saída são as do mapa (a planta é desenhada no tamanho do piso).
import type { BuildingMap, Point, StoreUnit, WayEdge, WayNode } from '../types/map';
import { metersPerPixel } from './mapRules';

export type RGB = readonly [number, number, number];

/** Pixels RGBA (como ImageData). */
export interface Pixels {
  w: number;
  h: number;
  data: Uint8ClampedArray;
}

export interface TraceOptions {
  /** Diferença máxima por canal para a cor contar como corredor. */
  tol?: number;
  /** Lado da célula de análise, em unidades do mapa. */
  cell?: number;
  /** Faixa da borda ignorada (ruas desenhadas em volta do prédio têm a mesma cor). */
  border?: number;
  /** Ramos sem saída mais curtos que isso são descartados (nichos, reentrâncias). */
  minSpur?: number;
  /** Tolerância de simplificação das linhas. */
  simplify?: number;
  /** Pontos mais próximos que isso viram um só. */
  mergeDist?: number;
  /** Áreas "não corredor" menores que isso, cercadas por corredor, são tapadas (ícones, quiosques). */
  maxHoleArea?: number;
}

export interface TracedGraph {
  nodes: Point[];
  edges: Array<[number, number]>;
}

const N8: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];

export function colorAt(px: Pixels, p: Point): RGB | null {
  const x = Math.round(p.x);
  const y = Math.round(p.y);
  if (x < 0 || y < 0 || x >= px.w || y >= px.h) return null;
  const o = (y * px.w + x) * 4;
  return [px.data[o], px.data[o + 1], px.data[o + 2]];
}

/** Cor dominante num raio pequeno: o toque pode cair num risco ou num texto. */
export function dominantColorNear(px: Pixels, p: Point, radius = 6): RGB | null {
  const counts = new Map<number, number>();
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      const c = colorAt(px, { x: p.x + dx, y: p.y + dy });
      if (!c) continue;
      const key = (c[0] << 16) | (c[1] << 8) | c[2];
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  let best = -1;
  let bestN = 0;
  for (const [k, n] of counts) if (n > bestN) [best, bestN] = [k, n];
  return best < 0 ? null : [(best >> 16) & 255, (best >> 8) & 255, best & 255];
}

// ------------------------------------------------------------------ máscara

interface Grid {
  w: number;
  h: number;
  cell: number;
  g: Uint8Array;
}

function colorGrid(px: Pixels, target: RGB, tol: number, cell: number, border: number): Grid {
  const w = Math.floor(px.w / cell);
  const h = Math.floor(px.h / cell);
  const g = new Uint8Array(w * h);
  const b = Math.max(1, Math.ceil(border / cell));
  const half = (cell * cell) / 2;
  for (let gy = b; gy < h - b; gy++)
    for (let gx = b; gx < w - b; gx++) {
      let hit = 0;
      for (let dy = 0; dy < cell; dy++) {
        let o = ((gy * cell + dy) * px.w + gx * cell) * 4;
        for (let dx = 0; dx < cell; dx++, o += 4) {
          if (
            Math.abs(px.data[o] - target[0]) <= tol &&
            Math.abs(px.data[o + 1] - target[1]) <= tol &&
            Math.abs(px.data[o + 2] - target[2]) <= tol
          )
            hit++;
        }
      }
      if (hit >= half) g[gy * w + gx] = 1;
    }
  return { w, h, cell, g };
}

/** Componentes 4-conectados das células com valor `value`. */
function components(grid: Grid, value: 0 | 1) {
  const { w, h, g } = grid;
  const label = new Int32Array(w * h).fill(-1);
  const sizes: number[] = [];
  const border: boolean[] = [];
  const queue = new Int32Array(w * h);
  for (let start = 0; start < w * h; start++) {
    if (g[start] !== value || label[start] !== -1) continue;
    const id = sizes.length;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    label[start] = id;
    let size = 0;
    let touches = false;
    while (head < tail) {
      const i = queue[head++];
      size++;
      const x = i % w;
      const y = (i - x) / w;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touches = true;
      const nb = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1];
      for (const j of nb) {
        if (j >= 0 && g[j] === value && label[j] === -1) {
          label[j] = id;
          queue[tail++] = j;
        }
      }
    }
    sizes.push(size);
    border.push(touches);
  }
  return { label, sizes, border };
}

function cleanMask(grid: Grid, maxHoleCells: number): void {
  // tapa buracos pequenos cercados de corredor (ícones de banheiro, escada rolante, quiosques)
  const holes = components(grid, 0);
  for (let i = 0; i < grid.g.length; i++) {
    const id = holes.label[i];
    if (id >= 0 && !holes.border[id] && holes.sizes[id] <= maxHoleCells) grid.g[i] = 1;
  }
  // fica só a maior área de corredor (o resto são manchas soltas da mesma cor)
  const walk = components(grid, 1);
  let best = -1;
  for (let id = 0; id < walk.sizes.length; id++) if (best < 0 || walk.sizes[id] > walk.sizes[best]) best = id;
  for (let i = 0; i < grid.g.length; i++) grid.g[i] = grid.g[i] && walk.label[i] === best ? 1 : 0;
}

// ------------------------------------------------------------------ linha central

/** Afinamento Zhang-Suen seguido da remoção de "degraus", deixando linhas de 1 célula. */
function thin(grid: Grid): Uint8Array {
  const { w, h } = grid;
  const img = grid.g.slice();
  const del: number[] = [];
  let changed = true;
  while (changed) {
    changed = false;
    for (let pass = 0; pass < 2; pass++) {
      del.length = 0;
      for (let y = 1; y < h - 1; y++)
        for (let x = 1; x < w - 1; x++) {
          const i = y * w + x;
          if (!img[i]) continue;
          const p2 = img[i - w], p3 = img[i - w + 1], p4 = img[i + 1], p5 = img[i + w + 1];
          const p6 = img[i + w], p7 = img[i + w - 1], p8 = img[i - 1], p9 = img[i - w - 1];
          const b = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (b < 2 || b > 6) continue;
          const seq = [p2, p3, p4, p5, p6, p7, p8, p9, p2];
          let a = 0;
          for (let k = 0; k < 8; k++) if (!seq[k] && seq[k + 1]) a++;
          if (a !== 1) continue;
          if (pass === 0 ? p2 * p4 * p6 || p4 * p6 * p8 : p2 * p4 * p8 || p2 * p6 * p8) continue;
          del.push(i);
        }
      for (const i of del) img[i] = 0;
      if (del.length) changed = true;
    }
  }
  // degraus: um pixel cujos vizinhos já se tocam entre si é redundante
  const adjacentInRing = (a: number, b: number) => {
    const [ax, ay] = N8[a];
    const [bx, by] = N8[b];
    return Math.abs(ax - bx) <= 1 && Math.abs(ay - by) <= 1;
  };
  let removed = true;
  while (removed) {
    removed = false;
    for (let y = 1; y < h - 1; y++)
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        if (!img[i]) continue;
        const on: number[] = [];
        for (let k = 0; k < 8; k++) if (img[(y + N8[k][1]) * w + x + N8[k][0]]) on.push(k);
        if (on.length < 2) continue;
        // os vizinhos formam um só grupo conectado sem passar por este pixel?
        const seen = new Set([on[0]]);
        const stack = [on[0]];
        while (stack.length) {
          const a = stack.pop() as number;
          for (const b of on) if (!seen.has(b) && adjacentInRing(a, b)) {
            seen.add(b);
            stack.push(b);
          }
        }
        if (seen.size === on.length) {
          img[i] = 0;
          removed = true;
        }
      }
  }
  return img;
}

interface RawEdge {
  a: number;
  b: number;
  path: Point[]; // pontos intermediários, em unidades do mapa
}

function skeletonToGraph(sk: Uint8Array, grid: Grid): { nodes: Point[]; edges: RawEdge[] } {
  const { w, h, cell } = grid;
  const at = (i: number): Point => {
    const x = i % w;
    return { x: x * cell + cell / 2, y: ((i - x) / w) * cell + cell / 2 };
  };
  const nbrs = (i: number): number[] => {
    const x = i % w;
    const y = (i - x) / w;
    const out: number[] = [];
    for (const [dx, dy] of N8) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < w && ny < h && sk[ny * w + nx]) out.push(ny * w + nx);
    }
    return out;
  };
  const isNode = (i: number) => nbrs(i).length !== 2;

  // pixels de cruzamento vizinhos viram um único ponto
  const cluster = new Int32Array(w * h).fill(-1);
  const nodes: Point[] = [];
  for (let i = 0; i < sk.length; i++) {
    if (!sk[i] || cluster[i] >= 0 || !isNode(i)) continue;
    const id = nodes.length;
    const stack = [i];
    cluster[i] = id;
    let sx = 0;
    let sy = 0;
    let n = 0;
    while (stack.length) {
      const j = stack.pop() as number;
      const p = at(j);
      sx += p.x;
      sy += p.y;
      n++;
      for (const k of nbrs(j)) if (cluster[k] < 0 && isNode(k)) {
        cluster[k] = id;
        stack.push(k);
      }
    }
    nodes.push({ x: sx / n, y: sy / n });
  }

  const visited = new Uint8Array(w * h);
  const edges: RawEdge[] = [];
  for (let i = 0; i < sk.length; i++) {
    if (!sk[i] || cluster[i] < 0) continue;
    for (const q of nbrs(i)) {
      if (cluster[q] >= 0 || visited[q]) continue;
      let prev = i;
      let cur = q;
      const path: Point[] = [at(q)];
      visited[q] = 1;
      let end = -1;
      for (let guard = 0; guard < sk.length; guard++) {
        const next = nbrs(cur).filter((k) => k !== prev);
        const nodeHit = next.find((k) => cluster[k] >= 0);
        if (nodeHit !== undefined) {
          end = cluster[nodeHit];
          break;
        }
        const step = next.find((k) => !visited[k]);
        if (step === undefined) break;
        visited[step] = 1;
        path.push(at(step));
        prev = cur;
        cur = step;
      }
      if (end >= 0 && !(end === cluster[i] && path.length < 4)) edges.push({ a: cluster[i], b: end, path });
    }
  }
  return { nodes, edges };
}

const pathLen = (pts: Point[]) => pts.slice(1).reduce((s, p, k) => s + Math.hypot(p.x - pts[k].x, p.y - pts[k].y), 0);

function pruneSpurs(nodes: Point[], edges: RawEdge[], minSpur: number): RawEdge[] {
  let list = edges.slice();
  for (let round = 0; round < 6; round++) {
    const deg = new Map<number, number>();
    for (const e of list) {
      deg.set(e.a, (deg.get(e.a) ?? 0) + 1);
      deg.set(e.b, (deg.get(e.b) ?? 0) + 1);
    }
    const before = list.length;
    list = list.filter((e) => {
      const full = [nodes[e.a], ...e.path, nodes[e.b]];
      const leafA = deg.get(e.a) === 1 && (deg.get(e.b) ?? 0) >= 3;
      const leafB = deg.get(e.b) === 1 && (deg.get(e.a) ?? 0) >= 3;
      return !((leafA || leafB) && pathLen(full) < minSpur);
    });
    // pontos que sobraram com 2 ligações viram passagem: junta as duas
    const deg2 = new Map<number, RawEdge[]>();
    for (const e of list) for (const n of [e.a, e.b]) deg2.set(n, [...(deg2.get(n) ?? []), e]);
    for (const [n, es] of deg2) {
      if (es.length !== 2 || es[0] === es[1]) continue;
      const [e1, e2] = es;
      if (!list.includes(e1) || !list.includes(e2)) continue;
      const p1 = e1.b === n ? e1.path : e1.path.slice().reverse();
      const s1 = e1.b === n ? e1.a : e1.b;
      const p2 = e2.a === n ? e2.path : e2.path.slice().reverse();
      const s2 = e2.a === n ? e2.b : e2.a;
      if (s1 === n || s2 === n) continue;
      const merged: RawEdge = { a: s1, b: s2, path: [...p1, nodes[n], ...p2] };
      list = list.filter((e) => e !== e1 && e !== e2);
      list.push(merged);
      deg2.set(s1, (deg2.get(s1) ?? []).map((e) => (e === e1 ? merged : e)));
      deg2.set(s2, (deg2.get(s2) ?? []).map((e) => (e === e2 ? merged : e)));
    }
    if (list.length === before) break;
  }
  return list;
}

function rdp(pts: Point[], tol: number): Point[] {
  if (pts.length < 3) return pts.slice();
  const a = pts[0];
  const b = pts[pts.length - 1];
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  let worst = -1;
  let worstD = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((b.y - a.y) * pts[i].x - (b.x - a.x) * pts[i].y + b.x * a.y - b.y * a.x) / len;
    if (d > worstD) [worst, worstD] = [i, d];
  }
  if (worstD <= tol) return [a, b];
  return [...rdp(pts.slice(0, worst + 1), tol).slice(0, -1), ...rdp(pts.slice(worst), tol)];
}

/** Lê a planta e devolve o grafo dos corredores (linha central da área com a cor `target`). */
export function traceCorridors(px: Pixels, target: RGB, opts: TraceOptions = {}): TracedGraph {
  const long = Math.max(px.w, px.h);
  const cell = opts.cell ?? Math.max(1, Math.round(long / 500));
  const grid = colorGrid(px, target, opts.tol ?? 14, cell, opts.border ?? 0);
  const maxHoleArea = opts.maxHoleArea ?? (long * 0.035) ** 2;
  cleanMask(grid, Math.round(maxHoleArea / (cell * cell)));
  const sk = thin(grid);
  const raw = skeletonToGraph(sk, grid);
  const edges = pruneSpurs(raw.nodes, raw.edges, opts.minSpur ?? long * 0.03);

  // linhas simplificadas: cada curva vira um ponto
  const pts: Point[] = [];
  const index = new Map<number, number>();
  const nodeOf = (rawId: number) => {
    if (!index.has(rawId)) {
      index.set(rawId, pts.length);
      pts.push(raw.nodes[rawId]);
    }
    return index.get(rawId) as number;
  };
  const out: Array<[number, number]> = [];
  const tol = opts.simplify ?? long * 0.006;
  for (const e of edges) {
    const line = rdp([raw.nodes[e.a], ...e.path, raw.nodes[e.b]], tol);
    let prev = nodeOf(e.a);
    for (let k = 1; k < line.length - 1; k++) {
      pts.push(line[k]);
      out.push([prev, pts.length - 1]);
      prev = pts.length - 1;
    }
    out.push([prev, nodeOf(e.b)]);
  }
  return mergeClose({ nodes: pts, edges: out }, opts.mergeDist ?? long * 0.012);
}

function mergeClose(g: TracedGraph, dist: number): TracedGraph {
  const parent = g.nodes.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (const [a, b] of g.edges) {
    const pa = g.nodes[a];
    const pb = g.nodes[b];
    if (Math.hypot(pa.x - pb.x, pa.y - pb.y) < dist) parent[find(a)] = find(b);
  }
  const groups = new Map<number, number[]>();
  g.nodes.forEach((_, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), i]));
  const nodes: Point[] = [];
  const remap = new Map<number, number>();
  for (const members of groups.values()) {
    const id = nodes.length;
    nodes.push({
      x: Math.round(members.reduce((s, i) => s + g.nodes[i].x, 0) / members.length),
      y: Math.round(members.reduce((s, i) => s + g.nodes[i].y, 0) / members.length),
    });
    for (const m of members) remap.set(m, id);
  }
  const seen = new Set<string>();
  const edges: Array<[number, number]> = [];
  for (const [a, b] of g.edges) {
    const ra = remap.get(a) as number;
    const rb = remap.get(b) as number;
    const key = ra < rb ? `${ra}-${rb}` : `${rb}-${ra}`;
    if (ra === rb || seen.has(key)) continue;
    seen.add(key);
    edges.push([ra, rb]);
  }
  // pontos que ficaram sem ligação somem
  const used = new Set(edges.flat());
  const keep = nodes.map((_, i) => i).filter((i) => used.has(i));
  const re = new Map(keep.map((old, i) => [old, i]));
  return { nodes: keep.map((i) => nodes[i]), edges: edges.map(([a, b]) => [re.get(a) as number, re.get(b) as number]) };
}

// ------------------------------------------------------------------ contorno de loja

const isLight = (px: Pixels, i: number, minWhite: number) =>
  px.data[i * 4] >= minWhite && px.data[i * 4 + 1] >= minWhite && px.data[i * 4 + 2] >= minWhite;

/**
 * Contorno da área clara (loja) em volta de `seed`. Devolve null se a área for grande demais
 * (o toque caiu fora de uma loja) ou pequena demais.
 */
export function outlineAt(px: Pixels, seed: Point, opts: { minWhite?: number; maxAreaFraction?: number; simplify?: number } = {}): Point[] | null {
  const minWhite = opts.minWhite ?? 252; // as divisórias entre lojas costumam ser cinza bem claro (~248)
  const { w, h } = px;
  let start = -1;
  for (let r = 0; r <= 14 && start < 0; r++)
    for (let dy = -r; dy <= r && start < 0; dy++)
      for (let dx = -r; dx <= r && start < 0; dx++) {
        const x = Math.round(seed.x) + dx;
        const y = Math.round(seed.y) + dy;
        if (x > 0 && y > 0 && x < w - 1 && y < h - 1 && isLight(px, y * w + x, minWhite)) start = y * w + x;
      }
  if (start < 0) return null;
  const region = new Uint8Array(w * h);
  const stack = [start];
  region[start] = 1;
  let area = 0;
  const maxArea = (opts.maxAreaFraction ?? 0.2) * w * h;
  while (stack.length) {
    const i = stack.pop() as number;
    if (++area > maxArea) return null;
    const x = i % w;
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (j < 0 || j >= w * h || region[j] || !isLight(px, j, minWhite)) continue;
      region[j] = 1;
      stack.push(j);
    }
  }
  if (area < 60) return null;

  // contorno externo (vizinhança de Moore), começando no primeiro pixel em ordem de leitura
  let first = 0;
  while (!region[first]) first++;
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && region[y * w + x] === 1;
  const dirIndex = (dx: number, dy: number) => N8.findIndex(([a, b]) => a === dx && b === dy);
  let cx = first % w;
  let cy = (first - cx) / w;
  let back = dirIndex(-1, 0); // o vizinho da esquerda está fora
  const sx = cx;
  const sy = cy;
  const sBack = back;
  const boundary: Point[] = [{ x: cx, y: cy }];
  for (let guard = 0; guard < 8 * (w + h) * 4; guard++) {
    let found = false;
    for (let k = 1; k <= 8; k++) {
      const d = (back + k) % 8;
      const nx = cx + N8[d][0];
      const ny = cy + N8[d][1];
      if (inside(nx, ny)) {
        const pd = (back + k - 1) % 8;
        const bx = cx + N8[pd][0];
        const by = cy + N8[pd][1];
        cx = nx;
        cy = ny;
        back = dirIndex(bx - cx, by - cy);
        found = true;
        break;
      }
    }
    if (!found) break;
    if (cx === sx && cy === sy && back === sBack) break;
    boundary.push({ x: cx, y: cy });
    if (cx === sx && cy === sy && boundary.length > 2) break;
  }
  if (boundary.length < 3) return null;
  // anel fechado: simplifica em duas metades, partindo no ponto mais distante do início
  let far = 0;
  let farD = -1;
  boundary.forEach((p, i) => {
    const d = Math.hypot(p.x - boundary[0].x, p.y - boundary[0].y);
    if (d > farD) [far, farD] = [i, d];
  });
  const tol = opts.simplify ?? 2;
  const simple = [...rdp(boundary.slice(0, far + 1), tol).slice(0, -1), ...rdp([...boundary.slice(far), boundary[0]], tol).slice(0, -1)];
  return simple.length >= 3 ? simple : null;
}

// ------------------------------------------------------------------ aplicar no mapa

export function pointInPolygon(p: Point, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

function project(p: Point, a: Point, b: Point): { t: number; q: Point; d: number } {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2));
  const q = { x: a.x + vx * t, y: a.y + vy * t };
  return { t, q, d: Math.hypot(p.x - q.x, p.y - q.y) };
}

/** Trechos de corredor que atravessam lojas (o desenho do grafo não bate com a planta). */
export function edgesCrossingUnits(map: BuildingMap, step = 2, tolerance = 4): Array<{ edge: WayEdge; unit: StoreUnit }> {
  const pos = new Map(map.nodes.map((n) => [n.id, n]));
  const out: Array<{ edge: WayEdge; unit: StoreUnit }> = [];
  for (const edge of map.edges) {
    const a = pos.get(edge.nodeA);
    const b = pos.get(edge.nodeB);
    if (!a || !b) continue;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const st = Math.max(step, len / 400);
    for (const unit of map.units) {
      if (unit.floorId !== edge.floorId || unit.polygon.length < 3) continue;
      if (unit.doorNodeId === edge.nodeA || unit.doorNodeId === edge.nodeB) continue; // ligação da própria porta
      let insideLen = 0;
      for (let s = st; s < len - st; s += st) {
        const p = { x: a.x + ((b.x - a.x) * s) / len, y: a.y + ((b.y - a.y) * s) / len };
        if (pointInPolygon(p, unit.polygon)) insideLen += st;
      }
      if (insideLen > tolerance) out.push({ edge, unit });
    }
  }
  return out;
}

export interface ApplyResult {
  map: BuildingMap;
  corridorNodes: number;
  edges: number;
  /** Pontos (entradas, placas, escadas) e lojas que ficaram longe demais de qualquer corredor. */
  unattached: string[];
}

const KEEP_TYPES: ReadonlySet<WayNode['type']> = new Set(['entrance', 'courier_parking', 'qr_anchor', 'dock', 'vertical_connector']);

let seq = 0;
const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

function edgeBetween(map: BuildingMap, a: WayNode, b: WayNode): WayEdge {
  const mpp = metersPerPixel(map.floors.find((f) => f.id === a.floorId));
  return {
    id: newId('e'),
    floorId: a.floorId,
    nodeA: a.id,
    nodeB: b.id,
    distance: Math.max(0.1, Math.round(Math.hypot(a.x - b.x, a.y - b.y) * mpp * 10) / 10),
    accessible: true,
  };
}

/** Trecho de corredor mais próximo de p no piso (ignorando os que tocam `exclude`). */
function nearestEdge(map: BuildingMap, floorId: string, p: Point, exclude?: string) {
  const pos = new Map(map.nodes.map((n) => [n.id, n]));
  let best: { edge: WayEdge; t: number; q: Point; d: number } | null = null;
  for (const edge of map.edges) {
    if (edge.floorId !== floorId || edge.nodeA === exclude || edge.nodeB === exclude) continue;
    const a = pos.get(edge.nodeA);
    const b = pos.get(edge.nodeB);
    if (!a || !b) continue;
    const r = project(p, a, b);
    if (!best || r.d < best.d) best = { edge, ...r };
  }
  return best;
}

/** Ponto do corredor em q (reaproveita uma ponta próxima ou divide o trecho em dois). */
function splitAt(map: BuildingMap, hit: { edge: WayEdge; q: Point }): { map: BuildingMap; node: WayNode } {
  const a = map.nodes.find((n) => n.id === hit.edge.nodeA) as WayNode;
  const b = map.nodes.find((n) => n.id === hit.edge.nodeB) as WayNode;
  if (Math.hypot(hit.q.x - a.x, hit.q.y - a.y) < 6) return { map, node: a };
  if (Math.hypot(hit.q.x - b.x, hit.q.y - b.y) < 6) return { map, node: b };
  const node: WayNode = { id: newId('c'), floorId: hit.edge.floorId, x: Math.round(hit.q.x), y: Math.round(hit.q.y), type: 'corridor' };
  const next = { ...map, nodes: [...map.nodes, node] };
  next.edges = [
    ...map.edges.filter((e) => e !== hit.edge),
    { ...edgeBetween(next, a, node), courierOnly: hit.edge.courierOnly, accessible: hit.edge.accessible },
    { ...edgeBetween(next, node, b), courierOnly: hit.edge.courierOnly, accessible: hit.edge.accessible },
  ];
  return { map: next, node };
}

/** Liga um ponto já existente (entrada, placa, escada) ao corredor mais próximo. null = longe demais. */
export function connectNode(map: BuildingMap, nodeId: string, maxAttach = 140): BuildingMap | null {
  const node = map.nodes.find((n) => n.id === nodeId);
  if (!node) return null;
  const hit = nearestEdge(map, node.floorId, node, node.id);
  if (!hit || hit.d > maxAttach) return null;
  const { map: split, node: target } = splitAt(map, hit);
  if (target.id === node.id) return split;
  return { ...split, edges: [...split.edges, edgeBetween(split, node, target)] };
}

/** Porta da loja = ponto do contorno mais perto de um corredor; a porta passa a ficar sobre o corredor em frente. */
export function connectUnitDoor(map: BuildingMap, unitId: string, maxAttach = 140): BuildingMap | null {
  const unit = map.units.find((u) => u.id === unitId);
  if (!unit || unit.polygon.length < 3) return null;
  // Corredor colado na borda da planta costuma ser calçada/rua: a porta só vai para lá se não houver corredor interno perto.
  const floor = map.floors.find((f) => f.id === unit.floorId);
  const band = floor ? Math.max(floor.width, floor.height) * 0.06 : 0;
  const nearBorder = (q: Point) => !!floor && (q.x < band || q.y < band || q.x > floor.width - band || q.y > floor.height - band);
  let best: { door: Point; hit: NonNullable<ReturnType<typeof nearestEdge>>; score: number } | null = null;
  for (let i = 0; i < unit.polygon.length; i++) {
    const a = unit.polygon[i];
    const b = unit.polygon[(i + 1) % unit.polygon.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    for (let s = 0; s <= len; s += 3) {
      const door = { x: a.x + ((b.x - a.x) * s) / len, y: a.y + ((b.y - a.y) * s) / len };
      const hit = nearestEdge(map, unit.floorId, door);
      if (!hit) continue;
      const score = hit.d + (nearBorder(hit.q) ? band : 0);
      if (!best || score < best.score) best = { door, hit, score };
    }
  }
  if (!best || best.hit.d > maxAttach) return null;
  const { map: split, node } = splitAt(map, best.hit);
  return {
    ...split,
    units: split.units.map((u) => (u.id === unitId ? { ...u, door: { x: Math.round(best.door.x), y: Math.round(best.door.y) }, doorNodeId: node.id } : u)),
  };
}

/**
 * Troca os corredores de um piso pelo grafo detectado: mantém entradas, placas e escadas/elevadores
 * (ligando cada um ao corredor mais próximo) e liga a porta de cada loja ao corredor em frente a ela.
 */
export function applyTracedCorridors(map: BuildingMap, floorId: string, traced: TracedGraph, maxAttach = 140): ApplyResult {
  const referenced = new Set(map.verticalConnectors.flatMap((vc) => vc.connections.map((c) => c.nodeId)));
  const kept = map.nodes.filter((n) => n.floorId === floorId && (KEEP_TYPES.has(n.type) || referenced.has(n.id)));
  const traceNodes: WayNode[] = traced.nodes.map((p) => ({ id: newId('c'), floorId, x: Math.round(p.x), y: Math.round(p.y), type: 'corridor' }));
  let next: BuildingMap = {
    ...map,
    nodes: [...map.nodes.filter((n) => n.floorId !== floorId), ...kept, ...traceNodes],
    edges: map.edges.filter((e) => e.floorId !== floorId),
    units: map.units.map((u) => (u.floorId === floorId ? { ...u, doorNodeId: undefined } : u)),
  };
  next = { ...next, edges: [...next.edges, ...traced.edges.map(([a, b]) => edgeBetween(next, traceNodes[a], traceNodes[b]))] };

  const unattached: string[] = [];
  for (const n of kept) {
    const r = connectNode(next, n.id, maxAttach);
    if (r) next = r;
    else unattached.push(n.label || n.id);
  }
  for (const u of next.units) {
    if (u.floorId !== floorId) continue;
    const r = connectUnitDoor(next, u.id, maxAttach);
    if (r) next = r;
    else unattached.push(u.name);
  }
  return {
    map: next,
    corridorNodes: next.nodes.filter((n) => n.floorId === floorId && n.type === 'corridor').length,
    edges: next.edges.filter((e) => e.floorId === floorId).length,
    unattached,
  };
}

/** Desenha a planta no tamanho do piso e devolve os pixels (só no navegador). */
export async function loadPlanPixels(url: string, w: number, h: number): Promise<Pixels> {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;
  await img.decode();
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Este navegador não consegue ler a planta.');
  ctx.drawImage(img, 0, 0, w, h);
  const data = ctx.getImageData(0, 0, w, h);
  return { w, h, data: data.data };
}
