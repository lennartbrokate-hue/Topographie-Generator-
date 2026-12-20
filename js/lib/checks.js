// Übernommen aus dem Generator 3D-Shop (Stadtkarte, github.com/fbw159/Generator_3D-Shop, Stand 18.12.2026, Version 2.9.3); nur Importe angepasst.
// checks.js – Prüfungen und Richtwerte: Netzprüfung (wie verify3mf.py), Filamente je
// Schicht, Filamentwechsel, Reinigungsturm (wie chk.py), Spülmengen (wie b3mf.py).

export const BED = 256.0;
export const EXCLUDE = [18.0, 28.0]; // P1S: gesperrte Ecke vorne links
export const DENSITY = 1.26; // g/cm³ PLA
export const SWAP_SECONDS = 80;
export const START_SECONDS = 7 * 60;

// ---------------------------------------------------------------------------
// Spülvolumen (klassische Bambu-Formel, FlushVolCalc.cpp; Port aus b3mf.py)
// ---------------------------------------------------------------------------
function hexRgb(c) {
  c = c.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
}

function rgbToHsv(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d > 0) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
    if (h < 0) h += 1;
  }
  return [h, mx === 0 ? 0 : d / mx, mx];
}

export function flushVolume(src, dst, extra = 107, vmax = 900) {
  const [sr, sg, sb] = hexRgb(src), [dr, dg, db] = hexRgb(dst);
  const [h1, s1, v1] = rgbToHsv(sr, sg, sb), [h2, s2, v2] = rgbToHsv(dr, dg, db);
  const a1 = 2 * Math.PI * h1, a2 = 2 * Math.PI * h2;
  const dx = Math.cos(a1) * s1 * v1 - Math.cos(a2) * s2 * v2;
  const dy = Math.sin(a1) * s1 * v1 - Math.sin(a2) * s2 * v2;
  let hs = Math.min(1.2, Math.hypot(dx, dy));
  const lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b;
  const l1 = lum(sr, sg, sb), l2 = lum(dr, dg, db);
  let lumi;
  if (l2 >= l1) lumi = (l2 - l1) ** 0.7 * 560.0;
  else {
    lumi = (l1 - l2) * 80.0;
    hs = Math.min(0.67 * v2 + 0.33 * v1, hs);
  }
  const hsf = 230.0 * hs;
  let vol = Math.sqrt(hsf * hsf + lumi * lumi - 2 * hsf * lumi * Math.cos((120 * Math.PI) / 180));
  vol = Math.max(vol, 60.0) + extra;
  return Math.trunc(Math.min(vol, vmax));
}

export function flushMatrix(colors) {
  const n = colors.length, out = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) out.push(i === j ? 0 : flushVolume(colors[i], colors[j]));
  return out;
}

// ---------------------------------------------------------------------------
// Filamentwechsel und Reinigungsturm (Port aus chk.py)
// ---------------------------------------------------------------------------
export function swapEstimate(layers, flush = null, nFil = 0, start = null) {
  let cur = start, swaps = 0, purge = 0, perLayerMax = 0;
  const perLayer = [];
  for (let li = 0; li < layers.length; li++) {
    perLayer.push(0);
    const used = layers[li];
    if (!used.size) continue;
    let nxt = new Set();
    for (let j = li + 1; j < layers.length; j++) if (layers[j].size) { nxt = layers[j]; break; }
    const order = [];
    const rest = new Set(used);
    if (cur != null && rest.has(cur)) { order.push(cur); rest.delete(cur); }
    const restArr = [...rest].sort((a, b) => a - b); // wie Python: kleine Ganzzahlen aufsteigend
    const lastPref = restArr.filter((f) => nxt.has(f));
    const tail = lastPref.slice(0, 1);
    const mid = restArr.filter((f) => !tail.includes(f));
    order.push(...mid, ...tail);
    perLayerMax = Math.max(perLayerMax, order.length);
    for (const f of order) {
      if (cur == null) { cur = f; continue; }
      if (f !== cur) {
        swaps++;
        perLayer[perLayer.length - 1]++;
        if (flush && nFil) purge += flush[(cur - 1) * nFil + (f - 1)];
        cur = f;
      }
    }
  }
  let last = -1;
  perLayer.forEach((n, i) => { if (n) last = i; });
  return { swaps, purgeMM3: purge, maxColorsInLayer: perLayerMax, perLayer, lastSwapLayer: last };
}

// ---------------------------------------------------------------------------
// Reinigungsturm wie Bambu Studio 2.9 (Quellcode v02.09.02.65, nachgesehen am 16.12.2026; Prozess
// „0.20mm Standard“ am P1S: Rippenwand an, Breite 35 mm, Rand 3 mm, Rippen 8 mm, Füllabstand 150 %,
// Linienbreite 0,5 mm). Bambu prüft den Turm zweimal gegen die Objekte und die gesperrte Ecke
// (Print.cpp, Meldung „Reinigungsturm ist zu nah an anderen …“):
//  - vor dem Slicen ein Quadrat ab (wipe_tower_x, wipe_tower_y) ohne Rand (Print::wipe_tower_data,
//    PartPlate::estimate_wipe_tower_size): Seite = 8 mm/√2 + √(Spülvolumen × (Filamente − 1) / 0,2 mm × 1,5),
//  - nach dem Slicen den echten Turm (WipeTower::plan_tower_new, rib_section): Kern W × D, an den Ecken die
//    Rippen über die Diagonalen, dazu der Rand. rib_offset schiebt den Rippen-Umriss so, dass er bei
//    (wipe_tower_x, wipe_tower_y) beginnt; der Rand liegt 3 mm davor.
// Vor dem Slicen hält Bambu den Kasten mindestens 15 mm vom Plattenrand (WIPE_TOWER_MARGIN, libslic3r.h):
// Beim Verschieben, beim Anordnen und sobald sich die geschätzte Turmgröße ändert, zieht es ihn dorthin
// zurück (Selection.cpp, WipeTowerPlacement.cpp). Nur beim Öffnen des Projekts bleibt er, wo er steht.
// Neben einem 21-cm-Quadrat fehlen damit rund 9 mm. Dort nehmen wir den schmalen Turm ohne Rippen
// (Rippenwand aus, Breite 22 mm, Entscheidung vom 16.12.2026): Kern 22 mm × Tiefe aus den Wechseln, vor dem
// Slicen 22 mm × Spülvolumen × (Filamente − 1) / (0,2 mm × 22 mm) × 1,5 (Print::wipe_tower_data). Rippenwand
// und Breite gelten in Bambu für das ganze Projekt.
// ---------------------------------------------------------------------------
export const TOWER = { width: 35, brim: 3, rib: 8, spacing: 1.5, lw: 0.5, layer: 0.2, margin: 15, narrow: 22 };
// Spülvolumen je Farbwechsel auf dem Turm (filament_prime_volume der Bambu-Profile): PLA Basic und
// PETG HF 30 mm³, sonst Bambus Grundwert 45 mm³. Bambu rechnet mit dem größten Wert aller Filamente.
export const PRIME_VOLUME = { PLA: 30, 'PLA-Matte': 45, 'PLA-Translucent': 45, 'PETG-HF': 30, PETG: 45 };
export const primeVolume = (filaments) => Math.max(...(filaments || [{}]).map((f) => PRIME_VOLUME[(f && f.kind) || 'PLA'] || 45));

/** WipeTower::get_limit_depth_by_height: Mindesttiefe hoher Türme (Standsicherheit). */
function minTowerDepth(h) {
  const t = [[5, 5], [100, 20], [250, 40], [350, 60]];
  if (h <= t[0][0]) return t[0][1];
  for (let i = 1; i < t.length; i++) if (h < t[i][0]) return t[i - 1][1] + ((h - t[i - 1][0]) / (t[i][0] - t[i - 1][0])) * (t[i][1] - t[i - 1][1]);
  return t[t.length - 1][1];
}

const alignCeil = (v, step) => Math.ceil(v / step - 1e-9) * step;
/** Bahnlänge für ein Volumen (WipeTower::volume_to_length). */
const volToLen = (vol, lw, h) => vol / (h * (lw - h * (1 - Math.PI / 4)));

/** Turm vor dem Slicen: Seite des Quadrats (0 bei einem Filament). nUsed: Filamente auf der Platte. */
export function towerPreSlice(nUsed, prime = 30, height = 10) {
  if (nUsed < 2) return 0;
  let depth = Math.sqrt(((prime * (nUsed - 1)) / TOWER.layer) * TOWER.spacing);
  const volumeDepth = depth;
  depth = Math.max(minTowerDepth(height), depth);
  const rib = Math.min(TOWER.rib, depth / 2);
  return rib / Math.SQRT2 + Math.max(depth, volumeDepth);
}

/**
 * Kasten vor dem Slicen [Breite, Tiefe]: mit Rippen das Quadrat (towerPreSlice), beim schmalen Turm ohne
 * Rippen (narrow = Breite in mm) Breite × Tiefe aus dem Spülvolumen.
 */
export function towerPreBox(nUsed, prime = 30, height = 10, narrow = 0) {
  if (!narrow) { const s = towerPreSlice(nUsed, prime, height); return [s, s]; }
  if (nUsed < 2) return [0, 0];
  const depth = ((prime * (nUsed - 1)) / (TOWER.layer * narrow)) * TOWER.spacing;
  return [narrow, Math.max(minTowerDepth(height), depth)];
}

/**
 * Turm nach dem Slicen: Kern W × D (k = höchste Zahl an Wechseln in einer Schicht), Rippen-Umriss
 * ribW × ribD und Fußabdruck mit Rand relativ zum Ursprung (wipe_tower_x, wipe_tower_y).
 * narrow: schmaler Turm ohne Rippen mit dieser Breite (Kern = Umriss, beginnt am Ursprung).
 * preW × preD: Kasten vor dem Slicen (towerPreBox).
 */
export function towerShape(k, prime = 30, nUsed = k + 1, height = 10, narrow = 0) {
  const { lw, layer, width, spacing, brim } = TOWER;
  const gapW = lw * spacing;                         // Linienabstand im Turm (WipeTower::calc_block_infill_gap)
  const len = volToLen(prime, lw, layer);           // Bahnlänge je Wechsel
  let W, D, ribW, ribD;
  if (narrow) {
    W = narrow;
    D = Math.max(minTowerDepth(height), k * Math.ceil(len / (W - 2 * lw)) * gapW + lw);
    ribW = W;
    ribD = D;
  } else {
    const d1 = k * Math.ceil(len / (width - 2 * lw)) * gapW + lw;
    W = alignCeil(Math.sqrt(d1 * width), lw);         // „square_width“
    D = k * Math.ceil(len / (W - 2 * lw)) * gapW + lw;
    const w = Math.min(TOWER.rib, Math.min(W, D) / 2) / 2, diag = Math.hypot(W, D);
    ribW = W + (2 * w * D) / diag;
    ribD = D + (2 * w * W) / diag;
  }
  const [preW, preD] = towerPreBox(nUsed, prime, height, narrow);
  // Fußabdruck: Kasten vor dem Slicen und Umriss mit Rand nach dem Slicen zusammen
  const foot = [-brim, -brim, Math.max(preW, ribW + brim), Math.max(preD, ribD + brim)];
  return { narrow: !!narrow, W, D, ribW, ribD, pre: Math.max(preW, preD), preW, preD, foot, len };
}

/**
 * Richtwert für den Reinigungsturm einer Platte: Größe (towerShape), Höhe, Material und Zeit.
 * perLayer: Wechsel je Schicht (swapEstimate). opts: prime (mm³ je Wechsel), nUsed (Filamente auf der Platte),
 * height (Objekthöhe in mm), maxColors (höchstens so viele Filamente in einer Schicht),
 * narrow (schmaler Turm ohne Rippen mit dieser Breite, sonst Bambus Turm mit Rippen).
 */
export function towerEstimate(perLayer, opts = {}) {
  const { prime = 30, nUsed = 4, height = 10, maxColors = 0, narrow = 0, layer = TOWER.layer, density = DENSITY } = opts;
  let last = -1;
  perLayer.forEach((n, i) => { if (n) last = i; });
  if (last < 0) return { height: 0, layers: 0, g: 0, s: 0, width: 0, depth: 0 };
  // Bambu sortiert die Filamente je Schicht selbst; mit allen Farben in einer Schicht sind es immer n − 1 Wechsel
  const k = Math.max(...perLayer, Math.min(maxColors - 1, nUsed - 1));
  const lw = TOWER.lw;
  const area = layer * (lw - layer * (1.0 - Math.PI / 4.0));
  const sh = towerShape(k, prime, nUsed, height, narrow);
  const wipeLen = sh.len;
  const Wt = sh.W, D = sh.D;
  const wall = 2 * (Wt + D) + 12.0;
  const inner = 2 * ((Wt - 2 * lw) + (D - 2 * lw));
  const grid = (1 + Math.trunc((Wt - 6 * lw) / 10.0)) * (D - 3 * lw);
  const sparse = wall + inner + grid;
  let total = 0, secs = 0;
  for (let i = 0; i <= last; i++) {
    const n = perLayer[i];
    let ln;
    if (i === 0) ln = ((Wt + 6.0) * (D + 6.0)) / lw;
    else if (n) ln = wall + n * wipeLen + ((k - n) / k) * (inner + grid);
    else ln = sparse;
    total += ln;
    secs += ln / 85.0 + 1.5;
  }
  const r1 = (v) => Math.round(v * 10) / 10;
  return {
    height: r1((last + 1) * layer), layers: last + 1, width: Wt, depth: r1(D), narrow: sh.narrow,
    ribW: r1(sh.ribW), ribD: r1(sh.ribD), pre: r1(sh.pre), preW: sh.preW, preD: sh.preD, brim: TOWER.brim, foot: sh.foot,
    footW: r1(sh.foot[2] - sh.foot[0]), footD: r1(sh.foot[3] - sh.foot[1]), prime, k,
    g: r1((total * area * density) / 1000.0), s: Math.round(secs),
  };
}

/** Filamente je Schicht aus den Höhenbereichen der Teile (exakt, ohne Schneiden). */
export function layerFilaments(parts, layer = 0.2) {
  let top = 0;
  for (const p of parts) for (const [, z1] of p.ranges) top = Math.max(top, z1);
  const n = Math.ceil((top - 1e-6) / layer);
  const layers = [];
  for (let i = 0; i < n; i++) {
    const z = (i + 0.5) * layer;
    const s = new Set();
    for (const p of parts) if (p.ranges.some(([a, b]) => z > a && z < b)) s.add(p.slot);
    layers.push(s);
  }
  return layers;
}

// ---------------------------------------------------------------------------
// Netzprüfung wie verify3mf.py: offene/doppelte Kanten, Volumen, Einzelkörper
// ---------------------------------------------------------------------------
export function meshCheck(positions, indices) {
  const nv = positions.length / 3, nt = indices.length / 3;
  const res = { triangles: nt, vertices: nv, volume: 0, degenerate: 0, openEdges: 0, dupEdges: 0, bodies: 0, invertedBodies: 0, slivers: 0 };
  if (!nt) return res;
  // gerichtete Kanten zählen
  const edges = new Map();
  const ekey = (a, b) => a * nv + b;
  for (let t = 0; t < nt; t++) {
    const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const k = ekey(u, v);
      edges.set(k, (edges.get(k) || 0) + 1);
    }
  }
  for (const [k, cnt] of edges) {
    if (cnt > 1) res.dupEdges++;
    const u = Math.floor(k / nv), v = k - u * nv;
    if (!edges.has(ekey(v, u))) res.openEdges += cnt;
  }
  // Einzelkörper (Union-Find über Punkte)
  const parent = new Int32Array(nv);
  for (let i = 0; i < nv; i++) parent[i] = i;
  const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  for (let t = 0; t < nt; t++) {
    const a = find(indices[t * 3]), b = find(indices[t * 3 + 1]), c = find(indices[t * 3 + 2]);
    if (a !== b) parent[a] = b;
    const b2 = find(b);
    if (c !== b2) parent[c] = b2;
  }
  const vol = new Map();
  const P = positions;
  for (let t = 0; t < nt; t++) {
    const i0 = indices[t * 3] * 3, i1 = indices[t * 3 + 1] * 3, i2 = indices[t * 3 + 2] * 3;
    const ax = P[i0], ay = P[i0 + 1], az = P[i0 + 2];
    const bx = P[i1], by = P[i1 + 1], bz = P[i1 + 2];
    const cx = P[i2], cy = P[i2 + 1], cz = P[i2 + 2];
    const v6 = ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx);
    const ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az;
    const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
    if (Math.hypot(nx, ny, nz) / 2 < 1e-10) res.degenerate++;
    const r = find(indices[t * 3]);
    vol.set(r, (vol.get(r) || 0) + v6 / 6);
    res.volume += v6 / 6;
  }
  res.bodies = vol.size;
  for (const v of vol.values()) {
    if (v < -1e-9) res.invertedBodies++;
    if (Math.abs(v) < 0.02) res.slivers++;
  }
  return res;
}

/**
 * Entartete Dreiecke (Fläche ~ 0, z. B. drei Punkte auf einer Linie) durch Kantenklappen
 * beseitigen. Das Netz bleibt geschlossen und gleich orientiert. Ändert `indices` direkt.
 * Rückgabe: Zahl der geklappten Kanten.
 */
export function fixDegenerates(P, I, eps = 1e-10) {
  const nv = P.length / 3, nt = I.length / 3;
  const area = (a, b, c) => {
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    return Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  };
  const normal = (a, b, c) => {
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
  };
  const len2 = (a, b) => (P[a * 3] - P[b * 3]) ** 2 + (P[a * 3 + 1] - P[b * 3 + 1]) ** 2 + (P[a * 3 + 2] - P[b * 3 + 2]) ** 2;
  const emap = new Map();
  const k = (u, v) => u * nv + v;
  for (let t = 0; t < nt; t++) for (let e = 0; e < 3; e++) emap.set(k(I[t * 3 + e], I[t * 3 + (e + 1) % 3]), t);
  let fixed = 0;
  for (let pass = 0; pass < 12; pass++) {
    let changed = 0;
    for (let t = 0; t < nt; t++) {
      const v = [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]];
      if (area(v[0], v[1], v[2]) >= eps) continue;
      let e = 0, bl = -1;
      for (let j = 0; j < 3; j++) { const l = len2(v[j], v[(j + 1) % 3]); if (l > bl) { bl = l; e = j; } }
      const a = v[e], b = v[(e + 1) % 3], c = v[(e + 2) % 3];
      if (a === c || b === c) continue;
      const t2 = emap.get(k(b, a));
      if (t2 === undefined || t2 === t) continue;
      const w = [I[t2 * 3], I[t2 * 3 + 1], I[t2 * 3 + 2]];
      const d = w.find((x) => x !== a && x !== b);
      if (d === undefined || d === c) continue;
      if (emap.has(k(c, d)) || emap.has(k(d, c))) continue;
      if (area(a, d, c) < eps || area(d, b, c) < eps) continue;
      const n0 = normal(w[0], w[1], w[2]), n1 = normal(a, d, c), n2 = normal(d, b, c);
      if (n0[0] * n1[0] + n0[1] * n1[1] + n0[2] * n1[2] <= 0 || n0[0] * n2[0] + n0[1] * n2[1] + n0[2] * n2[2] <= 0) continue;
      for (const [u, x] of [[a, b], [b, c], [c, a]]) emap.delete(k(u, x));
      for (const [u, x] of [[w[0], w[1]], [w[1], w[2]], [w[2], w[0]]]) emap.delete(k(u, x));
      I[t * 3] = a; I[t * 3 + 1] = d; I[t * 3 + 2] = c;
      I[t2 * 3] = d; I[t2 * 3 + 1] = b; I[t2 * 3 + 2] = c;
      for (const [u, x] of [[a, d], [d, c], [c, a]]) emap.set(k(u, x), t);
      for (const [u, x] of [[d, b], [b, c], [c, d]]) emap.set(k(u, x), t2);
      changed++;
    }
    fixed += changed;
    if (!changed) break;
  }
  return fixed;
}
