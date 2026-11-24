import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLoader } from './helpers/ts-loader.mjs';

const load = createLoader();
const { traceCorridors, outlineAt, edgesCrossingUnits, applyTracedCorridors, pointInPolygon } = load('src/utils/planTrace.ts');
const { calculateIndoorRoute } = load('src/utils/pathfinding.ts');

const WALK = [198, 198, 176];
const WHITE = [255, 255, 255];

/** Planta sintética: fundo branco (lojas) com retângulos da cor do corredor. */
function plan(w, h, rects, extra = []) {
  const data = new Uint8ClampedArray(w * h * 4);
  const paint = (x0, y0, x1, y1, c) => {
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const o = (y * w + x) * 4;
        data[o] = c[0];
        data[o + 1] = c[1];
        data[o + 2] = c[2];
        data[o + 3] = 255;
      }
  };
  paint(0, 0, w, h, WHITE);
  for (const [x0, y0, x1, y1] of rects) paint(x0, y0, x1, y1, WALK);
  for (const [x0, y0, x1, y1, c] of extra) paint(x0, y0, x1, y1, c);
  return { w, h, data };
}

// Corredor em cruz: horizontal y 180-220, vertical x 280-320, numa planta 600x400.
const CROSS = [
  [0, 180, 600, 220],
  [280, 0, 320, 400],
];

function onWalkway(px, p) {
  const o = (Math.round(p.y) * px.w + Math.round(p.x)) * 4;
  return px.data[o] === WALK[0] && px.data[o + 1] === WALK[1] && px.data[o + 2] === WALK[2];
}

test('corredores: cruz vira um cruzamento com 4 braços, todos sobre o corredor', () => {
  const px = plan(600, 400, CROSS);
  const g = traceCorridors(px, WALK, { cell: 2 });
  assert.ok(g.edges.length >= 4 && g.edges.length <= 6, `trechos: ${g.edges.length}`);
  const deg = new Map();
  for (const [a, b] of g.edges) for (const n of [a, b]) deg.set(n, (deg.get(n) ?? 0) + 1);
  const center = [...deg.entries()].find(([, d]) => d >= 4);
  assert.ok(center, 'existe um cruzamento de 4 vias');
  const c = g.nodes[center[0]];
  assert.ok(Math.abs(c.x - 300) < 8 && Math.abs(c.y - 200) < 8, `cruzamento em ${c.x},${c.y}`);
  // nenhum trecho sai do corredor: amostra cada segmento
  for (const [a, b] of g.edges) {
    const A = g.nodes[a];
    const B = g.nodes[b];
    for (let t = 0; t <= 1; t += 0.05) assert.ok(onWalkway(px, { x: A.x + (B.x - A.x) * t, y: A.y + (B.y - A.y) * t }), 'trecho fora do corredor');
  }
});

test('corredores: ícone no meio do corredor não abre um "anel" em volta dele', () => {
  const px = plan(600, 400, CROSS, [[440, 192, 456, 208, [104, 179, 100]]]);
  const g = traceCorridors(px, WALK, { cell: 2 });
  const deg = new Map();
  for (const [a, b] of g.edges) for (const n of [a, b]) deg.set(n, (deg.get(n) ?? 0) + 1);
  assert.equal([...deg.values()].filter((d) => d >= 3).length, 1, 'só o cruzamento central');
});

test('corredores: faixa da borda (rua) é ignorada', () => {
  const px = plan(600, 400, [...CROSS, [0, 380, 600, 400]]);
  const g = traceCorridors(px, WALK, { cell: 2, border: 25 });
  assert.ok(g.nodes.every((n) => n.y < 370), 'nenhum ponto na rua de baixo');
});

test('contorno: toque dentro da loja devolve o retângulo dela', () => {
  const px = plan(600, 400, CROSS);
  const poly = outlineAt(px, { x: 150, y: 100 }, { maxAreaFraction: 0.5 });
  assert.ok(poly && poly.length >= 4 && poly.length <= 8, `pontos: ${poly?.length}`);
  const xs = poly.map((p) => p.x);
  const ys = poly.map((p) => p.y);
  assert.ok(Math.min(...xs) <= 2 && Math.max(...xs) >= 277, `x ${Math.min(...xs)}..${Math.max(...xs)}`);
  assert.ok(Math.min(...ys) <= 2 && Math.max(...ys) >= 177, `y ${Math.min(...ys)}..${Math.max(...ys)}`);
  assert.ok(pointInPolygon({ x: 150, y: 100 }, poly));
  assert.ok(!pointInPolygon({ x: 300, y: 200 }, poly));
});

test('contorno: toque no corredor (área enorme ou não branca) não inventa loja', () => {
  const px = plan(600, 400, CROSS);
  assert.equal(outlineAt(px, { x: 300, y: 200 }, { maxAreaFraction: 0.2 }), null);
});

function mapFromTrace() {
  const px = plan(600, 400, CROSS);
  const g = traceCorridors(px, WALK, { cell: 2 });
  const base = {
    id: 'm',
    name: 'M',
    floors: [{ id: 'f', name: 'T', shortName: 'T', elevation: 0, width: 600, height: 400, metersPerPixel: 0.1, scaleCalibrated: true }],
    nodes: [
      { id: 'ent', floorId: 'f', x: 20, y: 200, type: 'entrance', label: 'Entrada Oeste' },
      { id: 'old', floorId: 'f', x: 150, y: 100, type: 'corridor' },
    ],
    edges: [{ id: 'bad', floorId: 'f', nodeA: 'ent', nodeB: 'old', distance: 1 }],
    units: [
      // loja do quadrante superior esquerdo, com a porta "errada" no canto de cima
      { id: 'u1', floorId: 'f', name: 'Loja A', category: 'food', polygon: [{ x: 0, y: 0 }, { x: 279, y: 0 }, { x: 279, y: 179 }, { x: 0, y: 179 }], door: { x: 0, y: 0 } },
    ],
    verticalConnectors: [],
  };
  return applyTracedCorridors(base, 'f', g);
}

test('aplicar: troca corredores, religa a entrada e põe a porta da loja de frente para o corredor', () => {
  const res = mapFromTrace();
  assert.deepEqual(res.unattached, []);
  assert.ok(!res.map.nodes.some((n) => n.id === 'old'), 'corredor antigo removido');
  assert.ok(!res.map.edges.some((e) => e.id === 'bad'), 'trecho antigo removido');
  assert.ok(res.map.nodes.some((n) => n.id === 'ent'), 'entrada mantida');
  const u = res.map.units[0];
  assert.ok(u.doorNodeId, 'porta ligada');
  assert.ok(u.door.y >= 170 || u.door.x >= 270, `porta na frente do corredor: ${u.door.x},${u.door.y}`);
  const route = calculateIndoorRoute(res.map, 'ent', u.doorNodeId, 'customer');
  assert.ok(route && route.totalDistanceMeters > 0, 'existe rota da entrada até a loja');
  assert.deepEqual(edgesCrossingUnits(res.map), [], 'nenhum corredor atravessa a loja');
});

test('conferência: trecho que corta a loja é apontado', () => {
  const res = mapFromTrace();
  const cut = {
    ...res.map,
    nodes: [...res.map.nodes, { id: 'x1', floorId: 'f', x: 20, y: 20, type: 'corridor' }, { id: 'x2', floorId: 'f', x: 250, y: 150, type: 'corridor' }],
    edges: [...res.map.edges, { id: 'atalho', floorId: 'f', nodeA: 'x1', nodeB: 'x2', distance: 5 }],
  };
  const hits = edgesCrossingUnits(cut);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].edge.id, 'atalho');
  assert.equal(hits[0].unit.name, 'Loja A');
});
