// model.js – baut aus Höhendaten, Gewässern und Einstellungen die druckfertigen Teile.
//
// Aufbau (Z nach oben, Rückseite liegt auf dem Druckbett):
//   0 … base              Sockel (Rückseite mit eingeprägtem Quellenhinweis)
//   base                  Meeresspiegel (Meer eben)
//   base + LIFT …         Gelände als durchgehendes Relief (Höhe × Überhöhung)
//   Seen eben, Flüsse folgen dem Gelände; beide liegen DW tiefer als das Ufer.
//   Gewässer in eigener Farbe: die obersten TW Millimeter über den Wasserflächen.
//   0 … Zf                Rahmen, Schrift obenauf
// Gelände ist ein Höhenraster (Netz aus Dreiecken), Formen und Farben entstehen mit
// Manifold-Booleschen Operationen. Z intern in Schichteinheiten (geo.js, 1 = 0,2 mm).

import * as G from './lib/geo.js';
import { textStraight, textArc, hasFont } from './lib/text.js';
import { coastWater } from './lib/coast.js';
import { makeSampler } from './lib/amtlich.js';
import { swapEstimate, towerEstimate, flushMatrix, primeVolume, BED, EXCLUDE, TOWER } from './lib/checks.js';
import { placeOne } from './lib/platz.js';
import { planGeometry, fmtCoord, fmtInt, VERSION, chosenFactor, fmtFactor, snowLines } from './proj.js';
import { KEYHOLE, keyholeProfile, footProfile, FOOT, markerShape } from './lib/halter.js';
import { trackStats, statLines } from './gpx.js';

export { VERSION };
const ZU = G.ZU;
const LIFT = 0.4; // tiefstes Land über dem Meeresspiegel (mm)
const DW = 0.4; // Wasserflächen liegen so viel tiefer als das Land daneben (mm)
const TW = 0.6; // Dicke der farbigen Wasserschicht (mm)
const TEXT_T = 0.6; // Schrift auf dem Rahmen (mm)
const BACK_T = 0.6; // Rückseitenschrift eingeprägt (mm)
const RIB = 0.6; // GPX-Strecke, Gipfel und Orte erhaben bzw. Strecke eingetieft (mm)
const MARK_H = 1.0; // Markierung erhaben (mm)
const KEY_MIN_FRAME = 7.0; // Rahmenhöhe für Schlüssellöcher (Kanal 4,8 mm + 1,6 mm Decke + Rand)
const D2R = Math.PI / 180;

export const TERRAIN_BACK = ['Höhen: Terrain Tiles (Mapzen) – EU-DEM (Copernicus),', 'SRTM, GMTED2010 (USGS), ETOPO1 (NOAA) u. a.'];
export const SOURCE_BACK = { osm: 'Gewässer © OpenStreetMap-Mitwirkende (ODbL)', ne10: 'Gewässer: Natural Earth (gemeinfrei)', ne50: 'Gewässer: Natural Earth (gemeinfrei)' };

// ---------------------------------------------------------------------------
// Höhendaten
// ---------------------------------------------------------------------------
function fillGaps(v, nx, ny) {
  let missing = 0;
  for (let i = 0; i < v.length; i++) if (!Number.isFinite(v[i])) missing++;
  if (!missing) return 0;
  if (missing === v.length) { v.fill(0); return missing; }
  const total = missing;
  for (let pass = 0; pass < 4000 && missing; pass++) {
    const next = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const q = j * nx + i;
      if (Number.isFinite(v[q])) continue;
      let s = 0, n = 0;
      if (i > 0 && Number.isFinite(v[q - 1])) { s += v[q - 1]; n++; }
      if (i < nx - 1 && Number.isFinite(v[q + 1])) { s += v[q + 1]; n++; }
      if (j > 0 && Number.isFinite(v[q - nx])) { s += v[q - nx]; n++; }
      if (j < ny - 1 && Number.isFinite(v[q + nx])) { s += v[q + nx]; n++; }
      if (n) next.push([q, s / n]);
    }
    for (const [q, val] of next) v[q] = val;
    missing -= next.length;
    if (!next.length) break;
  }
  return total;
}

function gaussBlur(v, nx, ny, sigma) {
  if (!(sigma > 0.05)) return v;
  const r = Math.ceil(sigma * 3);
  const k = [];
  let ks = 0;
  for (let i = -r; i <= r; i++) { const w = Math.exp(-(i * i) / (2 * sigma * sigma)); k.push(w); ks += w; }
  for (let i = 0; i < k.length; i++) k[i] /= ks;
  const tmp = new Float64Array(v.length), out = new Float64Array(v.length);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let s = 0;
    for (let t = -r; t <= r; t++) s += k[t + r] * v[j * nx + Math.min(nx - 1, Math.max(0, i + t))];
    tmp[j * nx + i] = s;
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let s = 0;
    for (let t = -r; t <= r; t++) s += k[t + r] * tmp[Math.min(ny - 1, Math.max(0, j + t)) * nx + i];
    out[j * nx + i] = s;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Flächen und Linien
// ---------------------------------------------------------------------------
function signedArea(r) {
  let a = 0;
  for (let i = 0, n = r.length; i < n; i++) { const p = r[i], q = r[(i + 1) % n]; a += p[0] * q[1] - q[0] * p[1]; }
  return a / 2;
}

/** Douglas-Peucker (Punkte in mm). Fallen Anfang und Ende zusammen (Rundtour), wird am
 *  entferntesten Punkt geteilt – sonst bliebe nur die Strecke zwischen zwei gleichen Punkten. */
function simplifyLine(pts, tol) {
  if (pts.length <= 2) return pts;
  const f = pts[0], l = pts[pts.length - 1];
  if (Math.hypot(l[0] - f[0], l[1] - f[1]) < Math.max(tol, 1e-6) && pts.length > 3) {
    let k = 1, bd = -1;
    for (let i = 1; i < pts.length - 1; i++) { const d = (pts[i][0] - f[0]) ** 2 + (pts[i][1] - f[1]) ** 2; if (d > bd) { bd = d; k = i; } }
    const a = simplifyLine(pts.slice(0, k + 1), tol), b = simplifyLine(pts.slice(k), tol);
    return a.concat(b.slice(1));
  }
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy) || 1e-12;
    let best = -1, bd = tol;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((pts[i][0] - ax) * dy - (pts[i][1] - ay) * dx) / L;
      if (d > bd) { bd = d; best = i; }
    }
    if (best >= 0) { keep[best] = 1; stack.push([a, best], [best, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Douglas-Peucker für geschlossene Ringe: am weitesten entfernten Punkt teilen (sonst fällt ein
 *  Ring, dessen Anfang und Ende zusammenfallen, auf zwei Punkte zusammen). */
function simplifyRing(pts, tol) {
  const r = [];
  for (const p of pts) { const q = r[r.length - 1]; if (!q || Math.abs(q[0] - p[0]) > 1e-9 || Math.abs(q[1] - p[1]) > 1e-9) r.push(p); }
  while (r.length > 1 && Math.abs(r[0][0] - r[r.length - 1][0]) < 1e-9 && Math.abs(r[0][1] - r[r.length - 1][1]) < 1e-9) r.pop();
  if (r.length <= 4) return r;
  let k = 0, bd = -1;
  for (let i = 1; i < r.length; i++) { const d = (r[i][0] - r[0][0]) ** 2 + (r[i][1] - r[0][1]) ** 2; if (d > bd) { bd = d; k = i; } }
  const a = simplifyLine(r.slice(0, k + 1), tol), b = simplifyLine(r.slice(k).concat([r[0]]), tol);
  return a.concat(b.slice(1, -1));
}

/** Ring (Grad) am Rechteck [w, s, e, n] abschneiden (Sutherland-Hodgman). */
function clipRingLL(ring, b) {
  let out = ring;
  const edges = [
    (p) => p[0] >= b[0], (p) => p[0] <= b[2], (p) => p[1] >= b[1], (p) => p[1] <= b[3],
  ];
  const cut = [
    (p, q) => { const t = (b[0] - p[0]) / (q[0] - p[0]); return [b[0], p[1] + t * (q[1] - p[1])]; },
    (p, q) => { const t = (b[2] - p[0]) / (q[0] - p[0]); return [b[2], p[1] + t * (q[1] - p[1])]; },
    (p, q) => { const t = (b[1] - p[1]) / (q[1] - p[1]); return [p[0] + t * (q[0] - p[0]), b[1]]; },
    (p, q) => { const t = (b[3] - p[1]) / (q[1] - p[1]); return [p[0] + t * (q[0] - p[0]), b[3]]; },
  ];
  for (let e = 0; e < 4 && out.length; e++) {
    const inp = out;
    out = [];
    for (let i = 0; i < inp.length; i++) {
      const p = inp[i], q = inp[(i + 1) % inp.length];
      const pin = edges[e](p), qin = edges[e](q);
      if (pin) out.push(p);
      if (pin !== qin) out.push(cut[e](p, q));
    }
  }
  return out.length >= 3 ? out : null;
}

function ringBoxLL(r) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const p of r) { if (p[0] < a) a = p[0]; if (p[0] > c) c = p[0]; if (p[1] < b) b = p[1]; if (p[1] > d) d = p[1]; }
  return [a, b, c, d];
}

const hits = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/** Linien als Fläche: Vierecke je Abschnitt und Kreise an Enden und Knicken (wie Stadtkarte). */
function strokeContours(lines, out = []) {
  for (const { pts, w } of lines) {
    const r = w / 2, n = pts.length;
    for (let i = 0; i + 1 < n; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      const dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
      if (L < 1e-9) continue;
      const nx = (-dy / L) * r, ny = (dx / L) * r;
      out.push([[ax - nx, ay - ny], [bx - nx, by - ny], [bx + nx, by + ny], [ax + nx, ay + ny]]);
    }
    for (let i = 0; i < n; i++) {
      let need = i === 0 || i === n - 1;
      if (!need) {
        const a = pts[i - 1], b = pts[i], c = pts[i + 1];
        const u1 = [b[0] - a[0], b[1] - a[1]], u2 = [c[0] - b[0], c[1] - b[1]];
        const l1 = Math.hypot(...u1), l2 = Math.hypot(...u2);
        need = l1 > 1e-9 && l2 > 1e-9 && (u1[0] * u2[0] + u1[1] * u2[1]) / (l1 * l2) < Math.cos((8 * Math.PI) / 180);
      }
      if (need) {
        const k = r < 0.6 ? 8 : 12, c = [];
        for (let t = 0; t < k; t++) c.push([pts[i][0] + r * Math.cos((2 * Math.PI * t) / k), pts[i][1] + r * Math.sin((2 * Math.PI * t) / k)]);
        out.push(c);
      }
    }
  }
  return out;
}

/** Knotenmaske aus Flächen (Gerade-Ungerade-Regel, Konturen in mm). */
function rasterize(contours, g, mask, val) {
  const rows = Array.from({ length: g.ny }, () => null);
  for (const c of contours) {
    for (let k = 0, n = c.length; k < n; k++) {
      const p = c[k], q = c[(k + 1) % n];
      if (p[1] === q[1]) continue;
      const ylo = Math.min(p[1], q[1]), yhi = Math.max(p[1], q[1]);
      const j0 = Math.max(0, Math.ceil((ylo - g.y0) / g.c)), j1 = Math.min(g.ny - 1, Math.ceil((yhi - g.y0) / g.c) - 1);
      for (let j = j0; j <= j1; j++) {
        const y = g.y0 + j * g.c;
        const x = p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0]);
        (rows[j] || (rows[j] = [])).push(x);
      }
    }
  }
  let count = 0;
  for (let j = 0; j < g.ny; j++) {
    const xs = rows[j];
    if (!xs || xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - g.x0) / g.c)), i1 = Math.min(g.nx - 1, Math.floor((xs[k + 1] - g.x0) / g.c));
      for (let i = i0; i <= i1; i++) { mask[j * g.nx + i] = val; count++; }
    }
  }
  return count;
}

// ---------------------------------------------------------------------------
// Umrisse einer Fläche f >= 0 auf dem Knotenraster (Marching Squares, geschlossene Ringe in mm).
// Randknoten müssen negativ sein, dann schließen sich alle Ringe.
// ---------------------------------------------------------------------------
const MS = [[], [[3, 0]], [[0, 1]], [[3, 1]], [[1, 2]], null, [[0, 2]], [[3, 2]], [[2, 3]], [[0, 2]], null, [[1, 2]], [[1, 3]], [[0, 1]], [[3, 0]], []];

export function contours(F, g) {
  const { nx, ny, c, x0, y0 } = g;
  const pts = new Map(); // Kanten-Id -> Punkt
  const adj = new Map(); // Kanten-Id -> [Nachbar-Ids]
  const edgePt = (id) => {
    let p = pts.get(id);
    if (p) return p;
    const q = id >> 1, i = q % nx, j = (q - i) / nx;
    const a = F[q], b = (id & 1) ? F[q + nx] : F[q + 1];
    const t = a / (a - b);
    p = (id & 1) ? [x0 + i * c, y0 + (j + t) * c] : [x0 + (i + t) * c, y0 + j * c];
    pts.set(id, p);
    return p;
  };
  const link = (a, b) => {
    (adj.get(a) || adj.set(a, []).get(a)).push(b);
    (adj.get(b) || adj.set(b, []).get(b)).push(a);
  };
  for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const q = j * nx + i;
    const v0 = F[q], v1 = F[q + 1], v2 = F[q + nx + 1], v3 = F[q + nx];
    const idx = (v0 >= 0 ? 1 : 0) | (v1 >= 0 ? 2 : 0) | (v2 >= 0 ? 4 : 0) | (v3 >= 0 ? 8 : 0);
    if (idx === 0 || idx === 15) continue;
    const E = [q * 2, (q + 1) * 2 + 1, (q + nx) * 2, q * 2 + 1]; // unten, rechts, oben, links
    let segs = MS[idx];
    if (!segs) {
      const mid = (v0 + v1 + v2 + v3) / 4 >= 0;
      segs = idx === 5 ? (mid ? [[0, 1], [2, 3]] : [[3, 0], [1, 2]]) : (mid ? [[3, 0], [1, 2]] : [[0, 1], [2, 3]]);
    }
    for (const [a, b] of segs) link(E[a], E[b]);
  }
  const rings = [], used = new Set();
  for (const start of adj.keys()) {
    if (used.has(start)) continue;
    const ring = [];
    let prev = -1, cur = start;
    for (let guard = 0; guard < 1e7; guard++) {
      used.add(cur);
      ring.push(edgePt(cur));
      const nb = adj.get(cur) || [];
      const next = nb[0] !== prev ? nb[0] : nb[1];
      if (next === undefined || next === start) break;
      if (used.has(next)) break;
      prev = cur; cur = next;
    }
    if (ring.length >= 3) rings.push(ring);
  }
  return rings;
}

// ---------------------------------------------------------------------------
// Höhenraster als geschlossener Körper
// ---------------------------------------------------------------------------
/**
 * Körper aus dem Raster Z (mm) über den Knoten [i0..i1] × [j0..j1]: Oberseite = Z + dz,
 * senkrechte Wände, Boden bei zBot (mm). Rückgabe: Manifold (Z in Schichteinheiten).
 */
export function heightSolid(Z, g, i0, j0, i1, j1, dz, zBot) {
  const W = i1 - i0 + 1, H = j1 - j0 + 1;
  const loop = [];
  for (let i = i0; i < i1; i++) loop.push([i, j0]);
  for (let j = j0; j < j1; j++) loop.push([i1, j]);
  for (let i = i1; i > i0; i--) loop.push([i, j1]);
  for (let j = j1; j > j0; j--) loop.push([i0, j]);
  const nTop = W * H, nB = loop.length;
  const V = new Float32Array((nTop + nB + 1) * 3);
  const top = (i, j) => (j - j0) * W + (i - i0);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const q = top(i, j) * 3;
    V[q] = g.x0 + i * g.c; V[q + 1] = g.y0 + j * g.c; V[q + 2] = (Z[j * g.nx + i] + dz) / ZU;
  }
  loop.forEach(([i, j], k) => {
    const q = (nTop + k) * 3;
    V[q] = g.x0 + i * g.c; V[q + 1] = g.y0 + j * g.c; V[q + 2] = zBot / ZU;
  });
  const cq = (nTop + nB) * 3;
  V[cq] = g.x0 + ((i0 + i1) / 2) * g.c; V[cq + 1] = g.y0 + ((j0 + j1) / 2) * g.c; V[cq + 2] = zBot / ZU;
  const T = new Uint32Array(((W - 1) * (H - 1) * 2 + nB * 3) * 3);
  let t = 0;
  for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
    const a = top(i, j), b = top(i + 1, j), c = top(i + 1, j + 1), d = top(i, j + 1);
    const za = Z[j * g.nx + i], zb = Z[j * g.nx + i + 1], zc = Z[(j + 1) * g.nx + i + 1], zd = Z[(j + 1) * g.nx + i];
    if (Math.abs(za - zc) <= Math.abs(zb - zd)) { T[t++] = a; T[t++] = b; T[t++] = c; T[t++] = a; T[t++] = c; T[t++] = d; }
    else { T[t++] = a; T[t++] = b; T[t++] = d; T[t++] = b; T[t++] = c; T[t++] = d; }
  }
  const C = nTop + nB;
  for (let k = 0; k < nB; k++) {
    const A = loop[k], B = loop[(k + 1) % nB];
    const tA = top(A[0], A[1]), tB = top(B[0], B[1]), bA = nTop + k, bB = nTop + ((k + 1) % nB);
    T[t++] = tA; T[t++] = bA; T[t++] = bB;
    T[t++] = tA; T[t++] = bB; T[t++] = tB;
    T[t++] = C; T[t++] = bB; T[t++] = bA;
  }
  const Wm = G.wasm();
  const mesh = new Wm.Mesh({ numProp: 3, vertProperties: V, triVerts: T });
  const m = G.track(new Wm.Manifold(mesh));
  const st = m.status();
  if (st !== 'NoError') throw new Error('Geländenetz ungültig: ' + st);
  return m;
}

// ---------------------------------------------------------------------------
// Umriss, Rahmen und Schrift
// ---------------------------------------------------------------------------
function outline(shape, w, h, corner) {
  if (shape === 'circle') return G.circle2(w / 2, 360);
  if (shape === 'square') h = w;
  let cs;
  if (shape === 'hex') {
    const R = w / 2;
    cs = G.poly2([Array.from({ length: 6 }, (_, i) => [R * Math.cos((Math.PI / 3) * i), R * Math.sin((Math.PI / 3) * i)])]);
  } else cs = G.rect2(w, h);
  if (corner > 0.05) {
    const r = Math.min(corner, Math.min(w, h) / 4);
    cs = G.offset2(G.offset2(cs, -r, 'Miter'), r, 'Round', 64);
  }
  return cs;
}

function containedIn(cs, region, tol = 1e-3) {
  if (cs.isEmpty()) return true;
  return G.diff2(cs, region).area() <= tol * Math.max(1, cs.area());
}

function frameText(txt, top, p, O, I, dims, fw, warnings, opt = {}) {
  if (!txt || !txt.trim()) return null;
  txt = txt.trim();
  const font = p.text.font;
  if (!hasFont(font)) { warnings.push('Schrift nicht geladen – Text entfällt'); return null; }
  const marg = 1.1;
  const flat = G.diff2(G.offset2(O, -marg, 'Round', 48), G.offset2(I, marg, 'Round', 48));
  const bandW = fw - 2 * marg;
  if (bandW < 3) { warnings.push('Rahmen zu schmal für Text'); return null; }
  let cap = Math.min(p.text.cap > 0 ? p.text.cap : 99, bandW * 0.62);
  let cs = null, missing = [];
  for (let iter = 0; iter < 14; iter++) {
    if (p.shape === 'circle') {
      const rMid = (dims.outerW / 2 + dims.innerW / 2) / 2;
      const t = textArc(txt, font, cap, rMid, top ? 90 : 270, !top, 0.3);
      missing = t.missing;
      if (t.angle > 150) { cap *= Math.max(0.5, 150 / t.angle) * 0.98; continue; }
      cs = t.cs;
    } else {
      const maxLen = Math.min(opt.maxLen || Infinity, p.shape === 'hex' ? dims.innerW / 2 + fw * 0.35 : dims.innerW * 0.94);
      const cy = (dims.outerH / 2 + dims.innerH / 2) / 2;
      const t = textStraight(txt, font, cap, 0, 0, 0.3);
      missing = t.missing;
      if (t.cs.isEmpty()) return null;
      const b = G.bounds2(t.cs);
      if (b[2] - b[0] > maxLen) { cap *= Math.max(0.5, maxLen / (b[2] - b[0])) * 0.98; continue; }
      cs = G.translate2(t.cs, 0, (top ? cy : -cy) - (b[1] + b[3]) / 2);
    }
    if (!cs || cs.isEmpty()) return null;
    if (containedIn(cs, flat, 0.002)) break;
    cap *= 0.92;
    cs = null;
  }
  if (missing.length) warnings.push(`Zeichen fehlen in der Schrift und werden weggelassen: ${missing.join(' ')}`);
  if (!cs) { warnings.push(`Text „${txt}“ passt nicht auf den Rahmen`); return null; }
  if (cap < 3.5) warnings.push(`Text „${txt}“ ist sehr klein (Versalhöhe ${cap.toFixed(1).replace('.', ',')} mm) – kürzer fassen oder Rahmen breiter machen`);
  return { cs: G.inter2(cs, flat), cap };
}

/** Zwei Schlüssellöcher im Rahmenband (links und rechts, möglichst weit oben) – wie Stadtkarte. */
function findKeyholes(O, I, shape, dims, fw) {
  const band = G.offset2(G.diff2(O, I), -1.6, 'Round', 24);
  const res = [];
  const H = dims.outerH, Wd = dims.outerW;
  for (const side of [-1, 1]) {
    let found = null;
    const xs = [];
    for (let dx = fw * 0.5; dx <= fw * 2.5; dx += 0.5) xs.push(side * (Wd / 2 - dx));
    const yTop = H / 2 - 4, yMin = shape === 'circle' || shape === 'hex' ? -2 : H * 0.05;
    for (let y = yTop; y >= yMin && !found; y -= 1) {
      for (const x of xs) {
        const ch = keyholeProfile('channel', x, y - KEYHOLE.travel);
        if (containedIn(ch, band, 1e-4)) { found = { x, y: y - KEYHOLE.travel }; break; }
      }
    }
    if (found) res.push(found);
  }
  return res.length === 2 ? res : [];
}

/**
 * Gipfel und Orte auswählen und setzen: höchste Gipfel bzw. größte Orte mit Mindestabstand,
 * Zeichen (▲ Gipfel, ● Ort) und Namen rechts, links, oben oder unten – ohne Überlappung.
 * pois = { source, peaks: [{ lat, lon, name, ele }], places: [{ lat, lon, name, pop }] }
 */
function placePois(p, pois, proj, innerCS, markCS, sample, warnings, landAt) {
  const opt = p.poi;
  const safe = G.offset2(innerCS, -1.2, 'Round', 32);
  const sb = G.bounds2(safe);
  const inBox = (x, y) => x > sb[0] && x < sb[2] && y > sb[1] && y < sb[3];
  const avoid = [];
  if (!markCS.isEmpty()) { const b = G.bounds2(markCS); avoid.push([b[0] - 1, b[1] - 1, b[2] + 1, b[3] + 1]); }
  const hitsAny = (b) => avoid.some((a) => b[0] < a[2] + 0.8 && a[0] < b[2] + 0.8 && b[1] < a[3] + 0.8 && a[1] < b[3] + 0.8);
  const pick = (list, key, count, minD, others) => {
    const out = [];
    for (const it of list.sort((a, b) => b[key] - a[key])) {
      if (out.length >= count) break;
      const [x, y] = it.xy;
      if (!inBox(x, y) || !landAt(x, y)) continue; // nicht im Meer bzw. auf ausgeblendetem Land
      if (out.concat(others).some((o) => Math.hypot(o.xy[0] - x, o.xy[1] - y) < minD)) continue;
      out.push(it);
    }
    return out;
  };
  const toXY = (it) => ({ ...it, xy: proj.toMM(it.lat, it.lon) });
  const peaks = opt.peaks ? pick((pois.peaks || []).map((pk) => {
    let ele = Number.isFinite(pk.ele) ? pk.ele : NaN;
    if (!Number.isFinite(ele) && sample) ele = sample(pk.lat, pk.lon);
    return toXY({ ...pk, ele: Number.isFinite(ele) ? ele : -1 });
  }), 'ele', Math.max(1, opt.peakCount || 5), 18, []) : [];
  const places = opt.places ? pick((pois.places || []).map((pl) => toXY({ ...pl, pop: pl.pop || 0 })), 'pop', Math.max(1, opt.placeCount || 6), 15, peaks) : [];
  const shapes = [];
  const items = [...peaks.map((pk) => ({ ...pk, kind: 'peak' })), ...places.map((pl) => ({ ...pl, kind: 'place' }))];
  for (const it of items) {
    const [x, y] = it.xy;
    let sym;
    if (it.kind === 'peak') { const a = 3.8; sym = G.poly2([[[x, y + a * 0.58], [x - a / 2, y - a * 0.29], [x + a / 2, y - a * 0.29]]]); }
    else sym = G.circle2(1.5, 24, x, y);
    shapes.push(sym);
    avoid.push([x - 2.2, y - 2.2, x + 2.2, y + 2.2]);
  }
  let labels = 0, skipped = 0;
  const font = hasFont('fira-xb') ? 'fira-xb' : 'fira-b';
  for (const it of items) {
    const want = it.kind === 'peak' ? opt.peakNames : opt.placeNames;
    if (!want || !it.name) continue;
    const txt = it.kind === 'peak' && it.ele > 0 ? `${it.name} ${Math.round(it.ele)} m` : it.name;
    const t = textStraight(txt, font, 3.0, 0, 0, 0.2);
    if (t.cs.isEmpty()) continue;
    const b = G.bounds2(t.cs);
    const [x, y] = it.xy, cyb = (b[1] + b[3]) / 2, cxb = (b[0] + b[2]) / 2;
    const tries = [[x + 2.8 - b[0], y - cyb], [x - 2.8 - b[2], y - cyb], [x - cxb, y + 3.0 - b[1]], [x - cxb, y - 3.0 - b[3]]];
    let done = false;
    for (const [tx, ty] of tries) {
      const box = [b[0] + tx, b[1] + ty, b[2] + tx, b[3] + ty];
      if (!inBox(box[0], box[1]) || !inBox(box[2], box[3]) || hitsAny(box)) continue;
      shapes.push(G.translate2(t.cs, tx, ty));
      avoid.push(box);
      labels++; done = true;
      break;
    }
    if (!done) skipped++;
  }
  if (skipped) warnings.push(`${skipped} Name${skipped > 1 ? 'n' : ''} ohne Platz – nur das Zeichen ist gesetzt`);
  if (!items.length) warnings.push('Keine Gipfel oder Orte im Ausschnitt gefunden');
  return {
    cs: shapes.length ? G.inter2(G.union2(shapes), safe) : G.empty2(),
    info: { peaks: peaks.map((pk) => `${pk.name || '?'} ${pk.ele > 0 ? Math.round(pk.ele) + ' m' : ''}`.trim()), places: places.map((pl) => pl.name), labels, source: pois.source },
  };
}

const SPECK = 1.5; // mm²: kleinere Flecken über einer Farbgrenze bleiben in der Farbe darunter

/**
 * Bereiche über der Höhe z (Knoten im Modell, kein Meer), ohne Flecken unter minArea mm².
 * Ergebnis { cs: true (alles behalten) | null (nichts) | CrossSection der behaltenen Flächen, specks }.
 */
function keptAbove(Z, g, inside, label, z, minArea) {
  const { nx, ny, c } = g, N = nx * ny;
  const on = new Uint8Array(N);
  for (let q = 0; q < N; q++) on[q] = inside[q] && label[q] !== 1 && Z[q] >= z ? 1 : 0;
  const comp = new Int32Array(N).fill(-1), stack = new Int32Array(N);
  const minN = Math.max(1, Math.ceil(minArea / (c * c)));
  const small = [];
  let nComp = 0;
  for (let q0 = 0; q0 < N; q0++) {
    if (!on[q0] || comp[q0] >= 0) continue;
    let top = 0, n = 0;
    const members = [];
    stack[top++] = q0; comp[q0] = nComp;
    while (top) {
      const q = stack[--top], i = q % nx, j = (q - i) / nx;
      n++; members.push(q);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
        const r = jj * nx + ii;
        if (on[r] && comp[r] < 0) { comp[r] = nComp; stack[top++] = r; }
      }
    }
    if (n < minN) small.push(members);
    nComp++;
  }
  if (!nComp || small.length === nComp) return { cs: null, specks: small.length };
  if (!small.length) return { cs: true, specks: 0 };
  for (const mem of small) for (const q of mem) on[q] = 0;
  const F = new Float64Array(N);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const q = j * nx + i;
    F[q] = i === 0 || j === 0 || i === nx - 1 || j === ny - 1 ? -1 : on[q] ? 1 : -1;
  }
  const rings = contours(F, g).filter((r) => r.length >= 3);
  if (!rings.length) return { cs: null, specks: small.length };
  // etwas größer, damit der Rand der Fläche (zwischen den Knoten) sicher drin liegt
  return { cs: G.offset2(G.poly2(rings, 'EvenOdd'), 1.0 * c, 'Round', 16), specks: small.length };
}

function backText(lines, region, warnings) {
  const L = lines.filter((s) => s && s.trim());
  if (!L.length || !hasFont('fira-b')) return null;
  const b = G.bounds2(region);
  const maxW = (b[2] - b[0]) * 0.8;
  let cap = 3.0;
  for (let iter = 0; iter < 12; iter++) {
    const parts = [];
    let widest = 0;
    const lh = cap * 1.75;
    L.forEach((s, i) => {
      const t = textStraight(s, 'fira-b', cap, 0, ((L.length - 1) / 2 - i) * lh, 0.15);
      if (!t.cs.isEmpty()) { parts.push(t.cs); widest = Math.max(widest, t.width); }
    });
    if (widest > maxW && cap > 1.6) { cap *= Math.max(0.6, maxW / widest) * 0.97; continue; }
    let cs = G.mirrorX2(G.union2(parts));
    const cb = G.bounds2(cs);
    cs = G.translate2(cs, (b[0] + b[2]) / 2 - (cb[0] + cb[2]) / 2, (b[1] + b[3]) / 2 - (cb[1] + cb[3]) / 2);
    if (!containedIn(cs, region, 0.001)) { cap *= 0.85; continue; }
    return cs;
  }
  warnings.push('Rückseitentext passt nicht und entfällt');
  return null;
}

// ---------------------------------------------------------------------------
// Platte (P1S: 256 × 256 mm, gesperrte Ecke vorne links, Reinigungsturm) – wie Stadtkarte
// ---------------------------------------------------------------------------
const rectsHit = (a, b, gap = 0) => a[0] < b[2] + gap && b[0] < a[2] + gap && a[1] < b[3] + gap && b[1] < a[3] + gap;


// ---------------------------------------------------------------------------
// Hauptfunktion
// ---------------------------------------------------------------------------
/**
 * pIn: Einstellungen (proj.js DEFAULTS), dem: { z, px0, py0, w, h, data } oder null (flach),
 * water: { source, sea: { coast: [{nodes, pts}] } | { land: [[ring, …], …] } | null,
 *          lakes: [{ rings, river }], rivers: [{ pts, w }] } (alle Punkte [lon, lat]).
 */
export function buildModel(pIn, dem, water, progress = () => {}, track = null, opts = {}) {
  const t0 = Date.now();
  const plan = planGeometry(pIn);
  const p = plan.params;
  const { dims, scale, proj } = plan;
  const warnings = [];
  const fw = p.frame.enabled ? p.frame.width : 0;
  const base = Math.max(1.2, Math.round(p.relief.base * 5) / 5);
  water = water || {};

  // Raster
  progress('Höhenraster', 0.05);
  const c = plan.cell;
  const marg = 3;
  const nx = Math.ceil(dims.innerW / c) + 1 + 2 * marg, ny = Math.ceil(dims.innerH / c) + 1 + 2 * marg;
  const g = { c, nx, ny, x0: -((nx - 1) * c) / 2, y0: -((ny - 1) * c) / 2 };
  const N = nx * ny;
  const raw = new Float64Array(N);
  const sample = dem ? makeSampler(dem) : null;
  if (dem) {
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const [lat, lon] = proj.toLatLon(g.x0 + i * c, g.y0 + j * c);
      raw[j * nx + i] = sample(lat, lon);
    }
  }
  const gaps = fillGaps(raw, nx, ny);
  if (gaps > 0.02 * N) warnings.push(`Für ${Math.round((100 * gaps) / N)} % der Fläche fehlen Höhendaten – dort aus der Umgebung ergänzt`);
  for (let q = 0; q < N; q++) raw[q] = Math.max(0, raw[q]);
  const sig = [0, 0.7, 1.6][p.relief.smooth | 0] || 0;
  const elev = sig ? gaussBlur(raw, nx, ny, sig) : Float64Array.from(raw);

  // Gewässer in mm
  progress('Gewässer', 0.12);
  const innerCS = p.frame.enabled ? G.offset2(outline(p.shape, dims.outerW, dims.outerH, 2), -fw, 'Miter') : outline(p.shape, dims.outerW, dims.outerH, 1);
  const outerCS = outline(p.shape, dims.outerW, dims.outerH, p.frame.enabled ? 2 : 1);
  const box = [g.x0, g.y0, g.x0 + (nx - 1) * c, g.y0 + (ny - 1) * c];
  const boxCS = G.rect2(box[2] - box[0], box[3] - box[1]);
  const bbLL = plan.bbox; // [s, w, n, e]
  const padLon = (bbLL[3] - bbLL[1]) * 0.15 + 0.01, padLat = (bbLL[2] - bbLL[0]) * 0.15 + 0.01;
  const clipLL = [bbLL[1] - padLon, bbLL[0] - padLat, bbLL[3] + padLon, Math.min(89.9, bbLL[2] + padLat)]; // [w, s, e, n]
  const tol = Math.max(0.02, c * 0.15);
  const projRing = (r) => {
    const out = [];
    for (const [lon, lat] of r) out.push(proj.toMM(lat, lon));
    return simplifyRing(out, tol);
  };
  const ringsMM = (rings) => {
    const out = [];
    for (const r of rings) {
      if (r.length < 3 || !hits(ringBoxLL(r), clipLL)) continue;
      const cr = clipRingLL(r, clipLL);
      if (!cr) continue;
      const m = projRing(cr);
      if (m.length >= 3 && Math.abs(signedArea(m)) > 1e-4) out.push(m);
    }
    return out;
  };
  const minArea = Math.max(0.8, 6 * c * c);
  let seaCS = G.empty2(), seaNote = '';
  if (p.water.sea && water.sea) {
    if (water.sea.coast) {
      const ways = [];
      for (const w of water.sea.coast) {
        const pts = w.pts.map(([lon, lat]) => proj.toMM(lat, lon));
        if (pts.length >= 2) ways.push({ nodes: w.nodes || null, coords: pts });
      }
      if (ways.length) {
        const cw = coastWater(ways, box);
        for (const pr of cw.problems.slice(0, 2)) warnings.push(pr);
        const isl = cw.islands.length ? G.poly2(cw.islands, 'NonZero') : G.empty2();
        seaCS = cw.fullBox ? G.diff2(boxCS, isl) : G.diff2(G.poly2(cw.water, 'NonZero'), isl);
      }
    } else if (water.sea.land) {
      const parts = [];
      for (const poly of water.sea.land) {
        const rs = ringsMM(poly);
        if (rs.length) parts.push(G.poly2(rs, 'EvenOdd'));
      }
      seaCS = G.diff2(boxCS, G.union2(parts));
    }
    seaCS = G.clean2(G.opened(G.inter2(seaCS, boxCS), Math.min(0.8, 2 * c)), minArea);
    if (!seaCS.isEmpty()) seaNote = 'Meer';
  }
  const lakes = [];
  if (p.water.lakes) {
    for (const lk of water.lakes || []) {
      const rs = ringsMM(lk.rings);
      if (!rs.length) continue;
      let cs = G.inter2(G.poly2(rs, 'EvenOdd'), boxCS);
      if (cs.isEmpty()) continue;
      cs = G.diff2(cs, seaCS);
      cs = G.clean2(G.opened(cs, Math.min(0.8, 2 * c)), minArea);
      if (cs.isEmpty()) continue;
      lakes.push({ cs, river: !!lk.river, name: lk.name || '' });
    }
  }
  let riverCS = G.empty2();
  if (p.water.rivers !== 'off' && (water.rivers || []).length) {
    const lines = [];
    for (const rv of water.rivers) {
      if (!hits(ringBoxLL(rv.pts), clipLL)) continue;
      const pts = simplifyLine(rv.pts.map(([lon, lat]) => proj.toMM(lat, lon)), tol);
      if (pts.length < 2) continue;
      lines.push({ pts, w: Math.max(0.6, p.water.riverWidth * (rv.w || 1)) });
    }
    if (lines.length) riverCS = G.diff2(G.inter2(G.poly2(strokeContours(lines), 'NonZero'), boxCS), seaCS);
  }

  // Knotenmasken: 1 Meer, 2 Fluss, 3+k See k
  progress('Höhen einebnen', 0.2);
  const label = new Int32Array(N);
  const riverMask = new Uint8Array(N);
  if (!seaCS.isEmpty()) rasterize(seaCS.toPolygons(), g, label, 1);
  lakes.forEach((lk, k) => {
    const tmp = new Uint8Array(N);
    rasterize(lk.cs.toPolygons(), g, tmp, 1);
    lk.nodes = [];
    for (let q = 0; q < N; q++) if (tmp[q] && label[q] !== 1) { label[q] = 3 + k; lk.nodes.push(q); }
  });
  if (!riverCS.isEmpty()) rasterize(riverCS.toPolygons(), g, riverMask, 1);

  const inside = new Uint8Array(N);
  rasterize(innerCS.toPolygons(), g, inside, 1);

  // Landmassen: zusammenhängendes Land (Seen und Flüsse zählen dazu), getrennt durch Meer.
  // Angeklickte – bzw. bei „nur diese Landmasse“ alle anderen – werden zu Meer.
  progress('Landmassen', 0.21);
  const comp = new Int32Array(N).fill(-1);
  const comps = [];
  {
    const stack = new Int32Array(N);
    for (let q0 = 0; q0 < N; q0++) {
      if (!inside[q0] || label[q0] === 1 || comp[q0] >= 0) continue;
      const id = comps.length;
      let n = 0, sx = 0, sy = 0, top = 0, i0 = nx, i1 = 0, j0 = ny, j1 = 0;
      stack[top++] = q0; comp[q0] = id;
      while (top) {
        const q = stack[--top], i = q % nx, j = (q - i) / nx;
        n++; sx += i; sy += j;
        if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j;
        const nb = [i > 0 ? q - 1 : -1, i < nx - 1 ? q + 1 : -1, j > 0 ? q - nx : -1, j < ny - 1 ? q + nx : -1];
        for (const r of nb) if (r >= 0 && inside[r] && label[r] !== 1 && comp[r] < 0) { comp[r] = id; stack[top++] = r; }
      }
      comps.push({ id, n, cx: sx / n, cy: sy / n, i0, i1, j0, j1 });
    }
  }
  const compAt = (pt, far = false) => {
    if (!pt || !Number.isFinite(pt.lat)) return -1;
    const [x, y] = proj.toMM(pt.lat, pt.lon);
    const i = Math.round((x - g.x0) / c), j = Math.round((y - g.y0) / c);
    for (let r = 0; r <= 4; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      const ii = i + di, jj = j + dj;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
      const v = comp[jj * nx + ii];
      if (v >= 0) return v;
    }
    if (!far) return -1;
    // weiter weg (z. B. Mitte liegt im Meer): nächstes Land
    let best = -1, bd = Infinity;
    for (let q = 0; q < N; q++) {
      if (comp[q] < 0) continue;
      const ii = q % nx, jj = (q - ii) / nx, d = (ii - i) ** 2 + (jj - j) ** 2;
      if (d < bd) { bd = d; best = comp[q]; }
    }
    return best;
  };
  const landSel = p.land || {};
  const drop = new Set();
  if (landSel.keepOnly) {
    const keepId = compAt(landSel.keepOnly, true);
    const extra = new Set((landSel.keep || []).map(compAt));
    if (keepId >= 0) for (const cp of comps) if (cp.id !== keepId && !extra.has(cp.id)) drop.add(cp.id);
  } else for (const sd of landSel.drop || []) { const id = compAt(sd); if (id >= 0) drop.add(id); }
  if (drop.size) {
    for (let q = 0; q < N; q++) if (comp[q] >= 0 && drop.has(comp[q])) { label[q] = 1; riverMask[q] = 0; }
    for (const lk of lakes) lk.nodes = lk.nodes.filter((q) => label[q] !== 1);
    // Fläche der ausgeblendeten Landmassen (Rasterumriss, etwas größer, damit an der Küste nichts stehen bleibt)
    const F = new Float64Array(N);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const q = j * nx + i;
      F[q] = i === 0 || j === 0 || i === nx - 1 || j === ny - 1 ? -1 : comp[q] >= 0 && drop.has(comp[q]) ? 1 : -1;
    }
    const rings = contours(F, g).map((r) => simplifyRing(r, tol)).filter((r) => r.length >= 3);
    if (rings.length) {
      const dropCS = G.offset2(G.poly2(rings, 'EvenOdd'), 0.6 * c, 'Round', 16);
      seaCS = G.union2([seaCS, G.inter2(dropCS, boxCS)]);
      for (const lk of lakes) lk.cs = G.diff2(lk.cs, dropCS);
      riverCS = G.diff2(riverCS, dropCS);
    }
  }
  if (opts.analyse) {
    // Für die Oberfläche: Umrisse der Landmassen (in Grad) zum Anklicken
    const minN = Math.max(4, Math.round(3 / (c * c)));
    const list = comps.filter((cp) => cp.n >= minN).sort((a, b) => b.n - a.n).slice(0, 150);
    const out = list.map((cp) => {
      let best = -1, bd = Infinity;
      for (let j = cp.j0; j <= cp.j1; j++) for (let i = cp.i0; i <= cp.i1; i++) {
        if (comp[j * nx + i] !== cp.id) continue;
        const d = (i - cp.cx) ** 2 + (j - cp.cy) ** 2;
        if (d < bd) { bd = d; best = j * nx + i; }
      }
      const si = best % nx, sj = (best - si) / nx;
      const [slat, slon] = proj.toLatLon(g.x0 + si * c, g.y0 + sj * c);
      const W = cp.i1 - cp.i0 + 3, H = cp.j1 - cp.j0 + 3;
      const F = new Float64Array(W * H).fill(-1);
      for (let jj = 1; jj < H - 1; jj++) for (let ii = 1; ii < W - 1; ii++) {
        const q = (cp.j0 - 1 + jj) * nx + (cp.i0 - 1 + ii);
        if (comp[q] === cp.id) F[jj * W + ii] = 1;
      }
      const g2 = { nx: W, ny: H, c, x0: g.x0 + (cp.i0 - 1) * c, y0: g.y0 + (cp.j0 - 1) * c };
      const rings = contours(F, g2).map((r) => simplifyRing(r, Math.max(0.35, c))).filter((r) => r.length >= 3)
        .map((r) => r.map(([x, y]) => proj.toLatLon(x, y)));
      return { id: cp.id, area: cp.n * c * c, seed: { lat: slat, lon: slon }, rings, dropped: drop.has(cp.id) };
    });
    return { analysis: true, comps: out, total: comps.length, dropped: drop.size, centerComp: compAt(p.center, true), keepComp: landSel.keepOnly ? compAt(landSel.keepOnly, true) : -1 };
  }

  // Bezugshöhen im Ausschnitt (ohne Meer)
  let lo = Infinity, hi = -Infinity, anySea = false;
  for (let q = 0; q < N; q++) {
    if (!inside[q]) continue;
    if (label[q] === 1) { anySea = true; continue; }
    if (elev[q] < lo) lo = elev[q];
    if (elev[q] > hi) hi = elev[q];
  }
  if (!Number.isFinite(lo)) { lo = 0; hi = 0; }
  if (anySea) lo = 0;
  const range = Math.max(1, hi - lo);
  const factor = chosenFactor(p);
  let k = factor != null ? scale * factor : p.relief.height / range;
  const reliefMax = 60;
  if (range * k > reliefMax) { k = reliefMax / range; warnings.push(`Relief auf ${reliefMax} mm begrenzt (Überhöhung dafür auf ${fmtFactor(k / scale)} gesenkt)`); }
  const exag = k / scale;
  const reliefMM = range * k;
  if (reliefMM < 2 && hi > lo + 1) warnings.push(`Relief nur ${reliefMM.toFixed(1).replace('.', ',')} mm hoch (${fmtFactor(exag)}) – kaum sichtbar. Für mehr Wirkung eine höhere Überhöhung wählen.`);
  if (factor == null && exag > 400) warnings.push(`Sehr starke Überhöhung (${fmtInt(exag)}-fach) – das Gelände ist fast flach; ggf. geringere Reliefhöhe wählen`);

  // Höhen (mm) je Knoten
  const Z = new Float64Array(N);
  for (let q = 0; q < N; q++) Z[q] = base + LIFT + (elev[q] - lo) * k;
  const lakeInfo = [];
  lakes.forEach((lk, kk) => {
    if (!lk.nodes.length) { lakeInfo.push(null); return; }
    const vals = lk.nodes.map((q) => raw[q]).sort((a, b) => a - b);
    const P10 = vals[Math.floor(0.1 * (vals.length - 1))], P80 = vals[Math.floor(0.8 * (vals.length - 1))];
    // Natural-Earth-Seen sind große, echte Seen: immer eben. OSM: eben, wenn die Höhendaten im See
    // kaum schwanken (sonst z. B. Stausee-Kette oder Fluss am Hang).
    const flat = !lk.river && (water.source !== 'osm' || (P80 - P10) * k <= 1.0);
    lk.flat = flat;
    const zl = Math.max(base, base + LIFT + (Math.max(lo, P10) - lo) * k - DW);
    for (const q of lk.nodes) Z[q] = flat ? zl : Math.max(base, Z[q] - DW);
    lakeInfo.push({ flat, level: P10 });
  });
  for (let q = 0; q < N; q++) {
    if (label[q] === 1) Z[q] = base;
    else if (riverMask[q] && label[q] === 0) Z[q] = Math.max(base, Z[q] - DW);
  }
  let zTop = 0;
  for (let q = 0; q < N; q++) if (inside[q] && Z[q] > zTop) zTop = Z[q];

  // Alle Gewässerflächen (auch ohne eigene Farbe) – Hänge und Strecke weichen ihnen aus
  const anyWaterCS = G.union2([seaCS, ...lakes.map((l) => l.cs), riverCS]);

  // GPX-Strecke: Linie (mit Start und Ziel) in mm
  let trackCS = G.empty2(), gpxStats = null;
  const gpxOn = p.gpx && p.gpx.enabled && track && track.segments && track.segments.length;
  if (gpxOn) {
    progress('Strecke', 0.28);
    const w = Math.max(0.8, p.gpx.width || 1.2);
    const lines = [];
    for (const seg of track.segments) {
      const pts = simplifyLine(seg.map(([lon, lat]) => proj.toMM(lat, lon)), Math.min(tol, 0.08));
      if (pts.length >= 2) lines.push({ pts, w });
    }
    const cont = strokeContours(lines);
    if (p.gpx.markers && lines.length) {
      const s0 = lines[0].pts[0], sl = lines[lines.length - 1].pts, s1 = sl[sl.length - 1];
      const m = Math.max(3.2, 2.6 * w);
      cont.push(Array.from({ length: 32 }, (_, t) => [s0[0] + (m / 2) * Math.cos((2 * Math.PI * t) / 32), s0[1] + (m / 2) * Math.sin((2 * Math.PI * t) / 32)]));
      cont.push([[s1[0] - m / 2, s1[1] - m / 2], [s1[0] + m / 2, s1[1] - m / 2], [s1[0] + m / 2, s1[1] + m / 2], [s1[0] - m / 2, s1[1] + m / 2]]);
    }
    trackCS = G.inter2(G.poly2(cont, 'NonZero'), G.offset2(innerCS, -0.4, 'Round', 32));
    const outside = lines.length ? 1 - trackCS.area() / Math.max(1e-6, G.poly2(cont, 'NonZero').area()) : 0;
    if (outside > 0.05) warnings.push(`${Math.round(outside * 100)} % der Strecke liegen außerhalb der Karte – „Ausschnitt an Strecke anpassen“ hilft`);
    gpxStats = trackStats(track, sample);
  }

  // Skilifte und Seilbahnen: gerade Linie mit Stationen (kleine Quadrate) an den Enden
  let liftCS = G.empty2(), liftInfo = null;
  const lifts = opts.lifts;
  if (p.lifts && p.lifts.enabled && lifts && lifts.length) {
    progress('Skilifte', 0.285);
    const w = Math.max(0.8, p.lifts.width || 0.8), st = Math.max(1.8, 2.2 * w);
    const lines = [], cont = [];
    let n = 0;
    for (const lf of lifts) {
      if (!p.lifts.drag && lf.drag) continue;
      const pts = simplifyLine(lf.pts.map(([lon, lat]) => proj.toMM(lat, lon)), Math.min(tol, 0.08));
      if (pts.length < 2) continue;
      const len = pts.reduce((a, q, i) => (i ? a + Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]) : 0), 0);
      if (len < 2 * st) continue; // kürzer als zwei Stationen: weglassen
      lines.push({ pts, w });
      for (const [x, y] of [pts[0], pts[pts.length - 1]]) cont.push([[x - st / 2, y - st / 2], [x + st / 2, y - st / 2], [x + st / 2, y + st / 2], [x - st / 2, y + st / 2]]);
      n++;
    }
    if (n) {
      liftCS = G.inter2(G.poly2(strokeContours(lines).concat(cont), 'NonZero'), G.offset2(innerCS, -0.6, 'Round', 32));
      liftInfo = { count: n, total: lifts.length };
    }
    if (!n) warnings.push('Keine Skilifte im Ausschnitt, die groß genug zum Drucken sind');
  }

  // Markierung (Herz, Stern, Punkt, Pin) – erhaben auf dem Gelände
  let markCS = G.empty2(), markInfo = null;
  if (p.mark && p.mark.enabled) {
    const at = Number.isFinite(p.mark.lat) ? p.mark : p.center;
    const [mx, my] = proj.toMM(at.lat, at.lon);
    const shape = markerShape(p.mark.shape || 'heart', Math.max(4, p.mark.size || 10));
    markCS = G.inter2(G.translate2(shape, mx, my), G.offset2(innerCS, -0.6, 'Round', 32));
    if (markCS.isEmpty()) warnings.push('Die Markierung liegt außerhalb der Karte');
    else markInfo = { shape: p.mark.shape, lat: at.lat, lon: at.lon };
  }

  // Gipfel und Orte: Zeichen und Namen, erhaben auf dem Gelände
  let poiCS = G.empty2(), poiInfo = null;
  const pois = opts.pois;
  if (pois && p.poi && (p.poi.peaks || p.poi.places)) {
    progress('Gipfel und Orte', 0.29);
    const landAt = (x, y) => {
      const i = Math.round((x - g.x0) / c), j = Math.round((y - g.y0) / c);
      if (i < 0 || j < 0 || i >= nx || j >= ny) return false;
      const q = j * nx + i;
      return !!inside[q] && label[q] !== 1;
    };
    const r = placePois(p, pois, proj, innerCS, markCS, sample, warnings, landAt);
    poiCS = r.cs;
    poiInfo = r.info;
  }

  // Körper
  progress('Gelände-Körper', 0.3);
  const T = heightSolid(Z, g, 1, 1, nx - 2, ny - 2, 0, 0);
  const prism = (cs) => G.slab(cs, -1, Math.ceil(zTop + 3));
  const TI = G.track(T.intersect(prism(innerCS)));
  let waterCS = G.empty2();
  const colorWater = p.slots.water !== p.slots.land;
  if (colorWater) {
    const list = [seaCS, ...lakes.map((l) => l.cs)];
    if (p.water.rivers === 'color') list.push(riverCS);
    waterCS = G.inter2(G.union2(list), innerCS);
  }
  // Farbige Deckschichten (oberste TW mm): Gewässer und steile Hänge. Schneidkörper S = Säulen
  // oberhalb der um TW abgesenkten Oberfläche; Land und Deckschicht teilen sich S – keine
  // deckungsgleichen Flächen, die Splitterkörper erzeugen könnten.
  const coats = [];
  if (!waterCS.isEmpty()) coats.push({ key: 'water', name: 'Gewässer', slot: p.slots.water, cs: waterCS });
  const carve = gpxOn && p.gpx.style === 'carve' && !trackCS.isEmpty();
  // Erhabene Auflagen (Vorrang: Markierung > Gipfel und Orte > Strecke). Darunter keine farbige
  // Deckschicht und keine Überlappung untereinander – sonst überlappen Teile.
  const overlays = [];
  if (!markCS.isEmpty()) overlays.push({ key: 'mark', name: 'Markierung', slot: p.slots.mark, cs: markCS, h: MARK_H });
  if (!poiCS.isEmpty()) overlays.push({ key: 'poi', name: 'Gipfel und Orte', slot: p.slots.poi, cs: poiCS, h: RIB });
  if (!liftCS.isEmpty()) overlays.push({ key: 'lift', name: 'Skilifte', slot: p.slots.lift, cs: liftCS, h: RIB });
  if (gpxOn && !carve && !trackCS.isEmpty()) overlays.push({ key: 'track', name: 'Strecke', slot: p.gpx.style === 'color' ? p.slots.track : p.slots.land, cs: trackCS, h: RIB });
  let taken = G.empty2();
  for (const O of overlays) { O.cs = G.diff2(O.cs, taken); taken = G.union2([taken, O.cs]); }
  if (!taken.isEmpty()) for (const L of coats) L.cs = G.diff2(L.cs, taken);
  if (carve && !taken.isEmpty()) trackCS = G.diff2(trackCS, taken); // unter Markierung und Namen keine Rinne
  let landM = TI;
  let Tdown = null;
  if (coats.length || carve) Tdown = heightSolid(Z, g, 0, 0, nx - 1, ny - 1, -TW, -2);
  coats.forEach((L, i) => {
    progress(L.name, 0.4 + 0.1 * i);
    const S = G.track(prism(L.cs).subtract(Tdown));
    L.mesh = G.track(TI.intersect(S));
    landM = G.track(landM.subtract(S));
  });
  // GPX-Strecke eingetieft (Rinne, Boden in Landfarbe)
  if (carve) {
    progress('Strecke eintiefen', 0.56);
    const Sg = G.track(prism(trackCS).subtract(Tdown));
    landM = G.track(landM.subtract(Sg));
    for (const L of coats) L.mesh = G.track(L.mesh.subtract(Sg));
  }
  // Erhabene Auflagen als Band auf dem Gelände; in Landfarbe überlappend vereinigen
  // (nur aufliegende Flächen vereinigen sich unsauber)
  const Tups = new Map();
  for (const O of overlays) {
    if (O.cs.isEmpty()) continue;
    progress(O.name, 0.58);
    let Tu = Tups.get(O.h);
    if (!Tu) { Tu = heightSolid(Z, g, 1, 1, nx - 2, ny - 2, O.h, 0.5); Tups.set(O.h, Tu); }
    const A = G.track(Tu.intersect(prism(O.cs)));
    if (O.slot === p.slots.land) landM = G.union3([landM, A]);
    else O.mesh = G.track(A.subtract(TI));
  }

  // Schnee und Fels: waagerechte Grenzen in Metern (automatisch nach Breitengrad oder eingestellt).
  // Jede Schicht hat nur eine Geländefarbe – ein Farbwechsel je Grenze. Winzige Flecken über der Grenze
  // (unter SPECK mm² Grundfläche) bleiben in der Farbe darunter – sie würden als Krümel drucken.
  const zoneParts = [];
  let zoneInfo = null;
  const snowOn = p.snow && p.snow.enabled, rockOn = p.rock && p.rock.enabled;
  if (snowOn || rockOn) {
    progress('Schnee und Fels', 0.62);
    const landNode = (q) => inside[q] && label[q] !== 1;
    let nLand = 0;
    for (let q = 0; q < N; q++) if (landNode(q)) nLand++;
    const shareAbove = (m) => { let n = 0; for (let q = 0; q < N; q++) if (landNode(q) && elev[q] >= m) n++; return nLand ? n / nLand : 0; };
    const zOf = (m) => Math.max(base + LIFT, Math.round((base + LIFT + (m - lo) * k) * 5) / 5);
    const bounds = [];
    let snowNote = null;
    if (rockOn) bounds.push({ key: 'rock', name: 'Fels', m: snowLines(p).rock, auto: !!p.rock.auto, slot: p.slots.rock });
    if (snowOn) {
      let m = snowLines(p).snow, peaks = false;
      // Reicht nichts (nennenswert) bis zur Schneegrenze: wahlweise trotzdem die obersten Gipfel weiß
      if (hi - lo > 1 && shareAbove(m) * nLand * c * c < 4 * SPECK) {
        if (p.snow.peaks) {
          // oberste 15 % der Höhe, aber höchstens ein Zehntel der Landfläche (flaches Land sonst halb weiß)
          const el = [];
          for (let q = 0; q < N; q++) if (landNode(q)) el.push(elev[q]);
          el.sort((a, b) => a - b);
          const q90 = el.length ? el[Math.min(el.length - 1, Math.floor(el.length * 0.9))] : hi;
          m = Math.round(Math.max(hi - (Math.min(60, Math.max(3, p.snow.share || 15)) / 100) * (hi - lo), q90) / 10) * 10;
          peaks = true;
        }
        else snowNote = `Kein Gelände über ${fmtInt(snowLines(p).snow)} m (höchster Punkt ${fmtInt(hi)} m) – keine weißen Gipfel. Für weiße Gipfel „Gipfel trotzdem weiß“ einschalten oder die Grenze niedriger stellen.`;
      }
      bounds.push({ key: 'snow', name: 'Schnee', m, auto: !!p.snow.auto && !peaks, peaks, slot: p.slots.snow });
    }
    if (snowNote) warnings.push(snowNote);
    bounds.sort((a, b) => a.m - b.m);
    zoneInfo = [];
    const eff = [];
    let below = p.slots.land;
    for (const b of bounds) {
      const z = zOf(b.m);
      const info = { key: b.key, m: Math.round(b.m), auto: b.auto, peaks: !!b.peaks, z, slot: b.slot, share: Math.round(shareAbove(b.m) * 1000) / 10, specks: 0 };
      zoneInfo.push(info);
      if (z >= zTop - 0.2) continue;
      if (b.slot === below || (eff.length && z <= eff[eff.length - 1].z)) continue;
      eff.push({ ...b, z, info });
      below = b.slot;
    }
    // von oben nach unten abtrennen, damit jede Stufe nur bis zur nächsten reicht
    for (let i = eff.length - 1; i >= 0; i--) {
      const b = eff[i];
      if (b.slot === p.slots.land) continue;
      const z1 = i + 1 < eff.length ? eff[i + 1].z : Math.ceil(zTop + 3);
      let cut = G.slab(boxCS, b.z, z1);
      const keep = keptAbove(Z, g, inside, label, b.z, SPECK);
      b.info.specks = keep.specks;
      if (keep.cs === null) { b.info.share = 0; continue; }
      if (keep.cs !== true) cut = G.track(cut.intersect(prism(keep.cs)));
      const part = G.track(landM.intersect(cut));
      landM = G.track(landM.subtract(cut));
      if (!part.isEmpty()) zoneParts.push({ key: b.key, name: `${b.name} ab ${fmtInt(b.m)} m`, slot: b.slot, mesh: part });
    }
  }

  // Rahmen, Schrift, Schlüssellöcher, Standfüße
  progress('Rahmen und Schrift', 0.7);
  const mount = p.mount || {};
  let Zf = Math.max(base + 0.6, Math.round(p.frame.height * 5) / 5);
  let frameM = null, textM = null, textCS = G.empty2(), keyholes = [], feet = null;
  const flatBottom = p.shape === 'hex' ? dims.outerW / 2 - 4 : dims.outerW - 4;
  const feetOn = !!mount.feet && p.frame.enabled && p.shape !== 'circle';
  const footW = 16;
  if (mount.feet && p.shape === 'circle') warnings.push('Standfüße gibt es nur für eckige Formen – Kreis bitte aufhängen (Schlüssellöcher)');
  if ((mount.keyholes || mount.feet) && !p.frame.enabled) warnings.push('Schlüssellöcher und Standfüße brauchen den Rahmen – ohne Rahmen entfallen sie');
  if (p.frame.enabled) {
    if (mount.keyholes) {
      if (Zf < KEY_MIN_FRAME) { Zf = KEY_MIN_FRAME; warnings.push(`Rahmen für die Schlüssellöcher auf ${String(KEY_MIN_FRAME).replace('.', ',')} mm erhöht`); }
      keyholes = findKeyholes(outerCS, innerCS, p.shape, dims, fw);
      if (!keyholes.length) warnings.push('Rahmen zu schmal für Schlüssellöcher (Rahmenbreite ab etwa 13 mm) – Schlüssellöcher entfallen');
    }
    const ringCS = G.diff2(outerCS, innerCS);
    if (keyholes.length) {
      const entry = G.union2(keyholes.map((kh) => keyholeProfile('entry', kh.x, kh.y)));
      const chan = G.union2(keyholes.map((kh) => keyholeProfile('channel', kh.x, kh.y)));
      frameM = G.stack3([[0, KEYHOLE.entry, G.diff2(ringCS, entry)], [KEYHOLE.entry, KEYHOLE.channel, G.diff2(ringCS, chan)], [KEYHOLE.channel, Zf, ringCS]]);
    } else frameM = G.slab(ringCS, 0, Zf);
    const bottomOpt = feetOn ? { maxLen: flatBottom - 2 * (footW + 5) } : {};
    const tt = [frameText(p.text.top, true, p, outerCS, innerCS, dims, fw, warnings), frameText(p.text.bottom, false, p, outerCS, innerCS, dims, fw, warnings, bottomOpt)].filter(Boolean);
    if (tt.length) {
      textCS = G.union2(tt.map((t) => t.cs));
      textM = G.slab(textCS, Zf, Zf + TEXT_T);
    }
    if (feetOn) {
      // Nut nur so tief, dass die vordere Wand im Rahmen bleibt (das Gelände kann höher sein)
      // wie Stadtkarte 2.9.3: Nut = Rahmendicke + 0,6 mm, vordere Wand 1 mm unter der Rahmeninnenkante
      const front = Math.min(FOOT.depth, Math.round((fw - FOOT.gap) * 100) / 100);
      const fp = footProfile({ slotW: Math.round((Zf + FOOT.play) * 100) / 100, tilt: 12, front });
      const fm = G.slab(fp.prof, 0, footW);
      feet = { mesh: fm, arrays: G.meshArrays(fm), front, slotW: Zf + 0.3, width: footW };
    }
  } else if ((p.text.top || '').trim() || (p.text.bottom || '').trim()) {
    warnings.push('Text steht auf dem Rahmen – ohne Rahmen entfällt er');
  }

  // Rückseite
  const demCredits = dem ? (dem.credits || [null]) : [];
  let backCS = null;
  if (p.back.enabled) {
    const gpxLines = gpxStats && p.gpx.backStats ? statLines(gpxStats, p.gpx.backStats, { name: p.gpx.name, date: p.gpx.date }) : [];
    const lines = [
      ...gpxLines,
      p.name ? `${p.name} · ${fmtCoord(p.center.lat, p.center.lon)}` : fmtCoord(p.center.lat, p.center.lon),
      `Maßstab 1:${fmtInt(plan.ratio)} · ${Math.abs(exag - 1) < 0.01 ? 'Höhen maßstabsgetreu' : `Höhen ${fmtFactor(exag)} überhöht`}`,
      ...demCredits.filter(Boolean).map((c) => 'Höhen: ' + c),
      ...(demCredits.includes(null) ? TERRAIN_BACK : []),
      water.source && (seaNote || lakes.length || !riverCS.isEmpty()) ? SOURCE_BACK[water.source] : '',
      (poiInfo && poiInfo.source === 'osm') || liftInfo ? (water.source !== 'osm' ? `${[poiInfo && poiInfo.source === 'osm' && 'Gipfel und Orte', liftInfo && 'Skilifte'].filter(Boolean).join(', ')} © OpenStreetMap-Mitwirkende (ODbL)` : '') : '',
      p.back.custom || '',
    ];
    const region = G.offset2(innerCS, -4, 'Round', 32);
    backCS = backText(lines, region, warnings);
    if (backCS) {
      const cut = G.slab(backCS, 0, BACK_T);
      landM = G.track(landM.subtract(cut));
      if (keyholes.length && frameM) frameM = G.track(frameM.subtract(cut));
    }
  }

  // Netze aufräumen
  progress('Netze vereinfachen', 0.8);
  // simplify() fasst ebene Flächen (Meer, Seen) zusammen; dabei können Splitter ohne Volumen
  // entstehen – die fallen weg.
  const dropSlivers = (m) => {
    const comps = m.decompose();
    if (comps.length <= 1) { for (const x of comps) x.delete(); return m; }
    const keep = comps.filter((x) => Math.abs(x.volume()) * ZU > 0.01);
    const out = G.track(G.wasm().Manifold.compose(keep));
    for (const x of comps) x.delete();
    return out;
  };
  const simp = (m) => (m ? dropSlivers(G.track(m.simplify(0.004))) : m);
  landM = simp(landM);
  for (const L of coats) L.mesh = L.mesh && !L.mesh.isEmpty() ? simp(L.mesh) : null;
  for (const Zp of zoneParts) Zp.mesh = simp(Zp.mesh);

  const parts = [{ key: 'land', name: 'Gelände', slot: p.slots.land, mesh: landM }];
  for (const Zp of zoneParts) if (Zp.mesh && !Zp.mesh.isEmpty()) parts.push(Zp);
  for (const L of coats) if (L.mesh) parts.push({ key: L.key, name: L.name, slot: L.slot, mesh: L.mesh });
  for (const O of overlays) if (O.mesh && !O.mesh.isEmpty()) parts.push({ key: O.key, name: O.name, slot: O.slot, mesh: O.mesh });
  if (frameM && !frameM.isEmpty()) parts.push({ key: 'frame', name: 'Rahmen', slot: p.slots.frame, mesh: frameM });
  if (textM && !textM.isEmpty()) parts.push({ key: 'text', name: 'Schrift', slot: p.slots.text, mesh: textM });
  // gleiche Farbe: Teile zusammenfassen (weniger Teile in Bambu Studio)
  const bySlot = new Map();
  for (const q of parts) {
    const s = bySlot.get(q.slot);
    if (s) { s.mesh = dropSlivers(G.union3([s.mesh, q.mesh])); s.name += ' + ' + q.name; s.key += '+' + q.key; }
    else bySlot.set(q.slot, { ...q });
  }
  const finalParts = [...bySlot.values()];
  for (const q of finalParts) q.arrays = G.meshArrays(q.mesh);

  // Filamente je Schicht, Wechsel, Turm
  progress('Platte belegen', 0.9);
  const zMax = Math.max(...finalParts.map((q) => zMaxOf(q.arrays)));
  const nL = Math.ceil(zMax / 0.2 - 1e-6);
  const layers = Array.from({ length: nL }, () => new Set());
  for (const q of finalParts) markLayers(q.arrays, q.slot, layers);
  const colors = p.filaments.map((f) => f.color);
  const flush = flushMatrix(colors);
  const sw = swapEstimate(layers, flush, colors.length);
  // Turm wie Bambu Studio (Stadtkarte 2.9.1): Größe aus Spülvolumen, Zahl der Filamente und Höhe; erst mit
  // Rippen, passt er nicht, schmal ohne Rippen; nur dort, wo Bambu ihn lässt (15 mm vom Plattenrand)
  const multi = sw.maxColorsInLayer > 1;
  const tOpts = { prime: primeVolume(p.filaments), nUsed: new Set(finalParts.map((q) => q.slot)).size, height: zMax, maxColors: sw.maxColorsInLayer };
  const towerRib = multi ? towerEstimate(sw.perLayer, tOpts) : null;
  const towerNarrow = multi ? towerEstimate(sw.perLayer, { ...tOpts, narrow: TOWER.narrow }) : null;
  if (sw.swaps > 40) {
    const own = (key) => overlays.some((O) => O.key === key && O.mesh);
    const why = [p.water.rivers === 'color' && !riverCS.isEmpty() && colorWater && 'Flüsse', own('track') && 'die Strecke', own('poi') && 'Gipfel und Orte', own('lift') && 'Skilifte'].filter(Boolean);
    const tips = { 'Flüsse': 'Flüsse „nur eingetieft“', 'die Strecke': 'Strecke eingetieft oder in Landfarbe', 'Gipfel und Orte': 'Gipfel und Orte in Landfarbe', 'Skilifte': 'Skilifte in Landfarbe' };
    warnings.push(`${sw.swaps} Farbwechsel (je ca. 80 s und etwas Spülmaterial)${why.length ? ` – ${why.join(', ')} liegen auf vielen Höhen. Weniger Wechsel: ${why.map((w) => tips[w]).join(', ')}` : ''}.`);
  }
  const bw = dims.outerW, bh = dims.outerH;
  const shp = p.shape === 'circle' || p.shape === 'hex' ? p.shape : 'rect';
  let tower = null, pos = null, primeTower = multi;
  if (multi) {
    for (const t of [towerRib, towerNarrow]) {
      pos = placeOne(bw, bh, t, shp);
      if (pos) { tower = t; break; }
    }
    if (!tower) {
      warnings.push(`Kein Platz für den Reinigungsturm – mit Rand braucht er ${fmtInt(towerRib.footW)} × ${fmtInt(towerRib.footD)} mm, schmal ohne Rippen ${fmtInt(towerNarrow.footW)} × ${fmtInt(towerNarrow.footD)} mm, und Bambu Studio lässt ihn mindestens ${TOWER.margin} mm vom Plattenrand. Karte kleiner wählen oder weniger Farben je Schicht. Der Turm ist in der Projektdatei ausgeschaltet.`);
      tower = towerRib;
      primeTower = false;
    }
  }
  if (!pos) pos = placeOne(bw, bh, null, shp);
  if (!pos) {
    warnings.push(`Das Modell (${bw.toFixed(0)} × ${bh.toFixed(0)} mm) passt nicht auf die Platte des P1S (256 × 256 mm, gesperrte Ecke vorne links) – höchstens etwa 236 mm.`);
    pos = { obj: [(BED - bw) / 2, (BED - bh) / 2, (BED + bw) / 2, (BED + bh) / 2], tower: null };
  }

  const vol = finalParts.reduce((s, q) => s + G.vol3(q.mesh), 0);
  const meta = {
    version: VERSION, ratio: plan.ratio, scale, exaggeration: exag, reliefMode: p.relief.mode, reliefMM, lo, hi, zTop, base, cell: c, nodes: N,
    groundW: plan.groundW, groundH: plan.groundH, source: water.source || null, demZoom: dem ? dem.z : null,
    demSource: dem ? dem.source || 'terrain-tiles' : null, demLabel: dem ? dem.label || '' : '', demCredits: dem ? (dem.credits || [null]) : [],
    lakes: lakes.length, flatLakes: lakeInfo.filter((x) => x && x.flat).length, sea: !seaCS.isEmpty(), rivers: !riverCS.isEmpty(),
    waterArea: waterCS.isEmpty() ? 0 : waterCS.area(), seconds: (Date.now() - t0) / 1000,
    zones: zoneInfo, lifts: liftInfo, land: { total: comps.length, dropped: drop.size }, mark: markInfo, poi: poiInfo, gpx: gpxStats, gpxStyle: gpxOn ? p.gpx.style : null, keyholes: keyholes.length, frameZ: p.frame.enabled ? Zf : 0,
    feet: feet ? { front: feet.front, slotW: feet.slotW } : null,
  };
  return {
    params: p, plan: { bbox: plan.bbox, ratio: plan.ratio }, meta, warnings,
    parts: finalParts, volume: vol, layers: nL, swaps: sw, flush, primeTower, tower,
    towerPos: pos.tower && tower ? [pos.tower[0], pos.tower[1], pos.tower[0] + tower.ribW, pos.tower[1] + tower.ribD] : null,
    towerGap: pos.tower ? Math.round(pos.gap * 10) / 10 : null, feet,
    place: { x: (pos.obj[0] + pos.obj[2]) / 2, y: (pos.obj[1] + pos.obj[3]) / 2 },
  };
}

function zMaxOf(a) {
  let z = 0;
  for (let i = 2; i < a.positions.length; i += 3) if (a.positions[i] > z) z = a.positions[i];
  return z;
}

function markLayers(a, slot, layers) {
  const P = a.positions, I = a.indices, n = layers.length;
  const seen = new Uint8Array(n);
  for (let t = 0; t < I.length; t += 3) {
    const z0 = Math.min(P[I[t] * 3 + 2], P[I[t + 1] * 3 + 2], P[I[t + 2] * 3 + 2]);
    const z1 = Math.max(P[I[t] * 3 + 2], P[I[t + 1] * 3 + 2], P[I[t + 2] * 3 + 2]);
    const l0 = Math.max(0, Math.floor(z0 / 0.2 + 1e-6)), l1 = Math.min(n - 1, Math.ceil(z1 / 0.2 - 1e-6) - 1);
    for (let l = l0; l <= l1; l++) seen[l] = 1;
  }
  // Außenwände reichen bei festen Teilen von unten bis oben; Wasser liegt als dünne Schicht
  // auf vielen Höhen – gezählt werden nur Schichten, in denen Dreiecke liegen.
  for (let l = 0; l < n; l++) if (seen[l]) layers[l].add(slot);
}
