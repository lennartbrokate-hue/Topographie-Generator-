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
import { swapEstimate, towerEstimate, flushMatrix, BED, EXCLUDE } from './lib/checks.js';
import { planGeometry, fmtCoord, fmtInt, VERSION, chosenFactor, fmtFactor } from './proj.js';

export { VERSION };
const ZU = G.ZU;
const LIFT = 0.4; // tiefstes Land über dem Meeresspiegel (mm)
const DW = 0.4; // Wasserflächen liegen so viel tiefer als das Land daneben (mm)
const TW = 0.6; // Dicke der farbigen Wasserschicht (mm)
const TEXT_T = 0.6; // Schrift auf dem Rahmen (mm)
const BACK_T = 0.6; // Rückseitenschrift eingeprägt (mm)
const D2R = Math.PI / 180;

export const TERRAIN_BACK = ['Höhen: Terrain Tiles (Mapzen) – EU-DEM (Copernicus),', 'SRTM, GMTED2010 (USGS), ETOPO1 (NOAA) u. a.'];
export const SOURCE_BACK = { osm: 'Gewässer © OpenStreetMap-Mitwirkende (ODbL)', ne10: 'Gewässer: Natural Earth (gemeinfrei)', ne50: 'Gewässer: Natural Earth (gemeinfrei)' };

// ---------------------------------------------------------------------------
// Höhendaten
// ---------------------------------------------------------------------------
/** Abtaster für ein Mercator-Raster { z, px0, py0, w, h, data } (Pixelmitten). */
export function makeDemSampler(dem) {
  const n = 256 * 2 ** dem.z;
  const { w, h, data } = dem;
  return (lat, lon) => {
    const s = Math.sin(Math.max(-85.05, Math.min(85.05, lat)) * D2R);
    const fx = ((lon + 180) / 360) * n - dem.px0 - 0.5;
    const fy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - dem.py0 - 0.5;
    const x = Math.min(w - 1.0001, Math.max(0, fx)), y = Math.min(h - 1.0001, Math.max(0, fy));
    const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, q = j * w + i;
    const a = data[q], b = data[q + 1], c = data[q + w], d = data[q + w + 1];
    if (Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c) && Number.isFinite(d)) return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
    let sw = 0, sv = 0;
    for (const [val, wt] of [[a, (1 - u) * (1 - v)], [b, u * (1 - v)], [c, (1 - u) * v], [d, u * v]]) if (Number.isFinite(val)) { sv += val * wt; sw += wt; }
    return sw > 0 ? sv / sw : NaN;
  };
}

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

/** Douglas-Peucker (Punkte in mm). */
function simplifyLine(pts, tol) {
  if (pts.length <= 2) return pts;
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

function frameText(txt, top, p, O, I, dims, fw, warnings) {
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
      const maxLen = p.shape === 'hex' ? dims.innerW / 2 + fw * 0.35 : dims.innerW * 0.94;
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
const inExclude = (r) => r[0] < EXCLUDE[0] && r[1] < EXCLUDE[1];

function placeOne(bw, bh, tower) {
  const cands = [];
  for (let x0 = 2; x0 + bw <= BED - 2; x0 += 2) for (let y0 = 2; y0 + bh <= BED - 2; y0 += 2) cands.push([x0, y0]);
  cands.sort((a, b) => Math.hypot(a[0] + bw / 2 - BED / 2, a[1] + bh / 2 - BED / 2) - Math.hypot(b[0] + bw / 2 - BED / 2, b[1] + bh / 2 - BED / 2));
  for (const [x0, y0] of cands) {
    const r = [x0, y0, x0 + bw, y0 + bh];
    if (inExclude(r)) continue;
    if (!tower) return { obj: r, tower: null };
    const tw = tower.width + 4, td = Math.ceil(tower.depth * 1.4) + 6;
    let best = null;
    for (let tx = 2; tx + tw <= BED - 2; tx += 2) for (let ty = 2; ty + td <= BED - 2; ty += 2) {
      const t = [tx, ty, tx + tw, ty + td];
      if (inExclude(t) || rectsHit(t, r, 3)) continue;
      const d = Math.hypot(tx + tw / 2 - (r[0] + r[2]) / 2, ty + td / 2 - (r[1] + r[3]) / 2);
      if (!best || d < best.d) best = { t, d };
    }
    if (best) return { obj: r, tower: [best.t[0] + 2, best.t[1] + 2, best.t[0] + 2 + tower.width, best.t[1] + 2 + tower.depth] };
  }
  return null;
}

// ---------------------------------------------------------------------------
// Hauptfunktion
// ---------------------------------------------------------------------------
/**
 * pIn: Einstellungen (proj.js DEFAULTS), dem: { z, px0, py0, w, h, data } oder null (flach),
 * water: { source, sea: { coast: [{nodes, pts}] } | { land: [[ring, …], …] } | null,
 *          lakes: [{ rings, river }], rivers: [{ pts, w }] } (alle Punkte [lon, lat]).
 */
export function buildModel(pIn, dem, water, progress = () => {}) {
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
  if (dem) {
    const sample = makeDemSampler(dem);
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

  // Bezugshöhen im Ausschnitt (ohne Meer)
  const innerPolys = innerCS.toPolygons();
  const inside = new Uint8Array(N);
  rasterize(innerPolys, g, inside, 1);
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

  // Körper
  progress('Gelände-Körper', 0.3);
  const T = heightSolid(Z, g, 1, 1, nx - 2, ny - 2, 0, 0);
  const prism = (cs) => G.slab(cs, -1, Math.ceil(zTop + 2));
  const TI = G.track(T.intersect(prism(innerCS)));
  let waterCS = G.empty2();
  const colorWater = p.slots.water !== p.slots.land;
  if (colorWater) {
    const list = [seaCS, ...lakes.map((l) => l.cs)];
    if (p.water.rivers === 'color') list.push(riverCS);
    waterCS = G.inter2(G.union2(list), innerCS);
  }
  let landM = TI, waterM = null;
  if (!waterCS.isEmpty()) {
    progress('Wasserflächen', 0.45);
    // Schneidkörper S: Wassersäulen oberhalb der um TW abgesenkten Oberfläche. Land und Wasser
    // teilen sich S – keine deckungsgleichen Flächen, die Splitterkörper erzeugen könnten.
    const Tdown = heightSolid(Z, g, 0, 0, nx - 1, ny - 1, -TW, -2);
    const S = G.track(prism(waterCS).subtract(Tdown));
    waterM = G.track(TI.intersect(S));
    progress('Land', 0.6);
    landM = G.track(TI.subtract(S));
  }

  // Rahmen und Schrift
  progress('Rahmen und Schrift', 0.7);
  const Zf = Math.max(base + 0.6, Math.round(p.frame.height * 5) / 5);
  let frameM = null, textM = null, textCS = G.empty2();
  if (p.frame.enabled) {
    const ringCS = G.diff2(outerCS, innerCS);
    frameM = G.slab(ringCS, 0, Zf);
    const tt = [frameText(p.text.top, true, p, outerCS, innerCS, dims, fw, warnings), frameText(p.text.bottom, false, p, outerCS, innerCS, dims, fw, warnings)].filter(Boolean);
    if (tt.length) {
      textCS = G.union2(tt.map((t) => t.cs));
      textM = G.slab(textCS, Zf, Zf + TEXT_T);
    }
  } else if ((p.text.top || '').trim() || (p.text.bottom || '').trim()) {
    warnings.push('Text steht auf dem Rahmen – ohne Rahmen entfällt er');
  }

  // Rückseite
  let backCS = null;
  if (p.back.enabled) {
    const lines = [
      p.name ? `${p.name} · ${fmtCoord(p.center.lat, p.center.lon)}` : fmtCoord(p.center.lat, p.center.lon),
      `Maßstab 1:${fmtInt(plan.ratio)} · ${Math.abs(exag - 1) < 0.01 ? 'Höhen maßstabsgetreu' : `Höhen ${fmtFactor(exag)} überhöht`}`,
      ...(dem ? TERRAIN_BACK : []),
      water.source && (seaNote || lakes.length || !riverCS.isEmpty()) ? SOURCE_BACK[water.source] : '',
      p.back.custom || '',
    ];
    const region = G.offset2(innerCS, -4, 'Round', 32);
    backCS = backText(lines, region, warnings);
    if (backCS) {
      const cut = G.slab(backCS, 0, BACK_T);
      landM = G.track(landM.subtract(cut));
    }
  }

  // Netze aufräumen
  progress('Netze vereinfachen', 0.8);
  // simplify() fasst ebene Flächen (Meer, Seen) zusammen; dabei können Splitter ohne Volumen
  // entstehen – die fallen weg.
  const simp = (m) => {
    if (!m) return m;
    const s2 = G.track(m.simplify(0.004));
    const comps = s2.decompose();
    if (comps.length <= 1) { for (const x of comps) x.delete(); return s2; }
    const keep = comps.filter((x) => Math.abs(x.volume()) * ZU > 0.01);
    const out = G.track(G.wasm().Manifold.compose(keep));
    for (const x of comps) x.delete();
    return out;
  };
  landM = simp(landM);
  waterM = waterM && !waterM.isEmpty() ? simp(waterM) : null;

  const parts = [{ key: 'land', name: 'Gelände', slot: p.slots.land, mesh: landM }];
  if (waterM) parts.push({ key: 'water', name: 'Gewässer', slot: p.slots.water, mesh: waterM });
  if (frameM && !frameM.isEmpty()) parts.push({ key: 'frame', name: 'Rahmen', slot: p.slots.frame, mesh: frameM });
  if (textM && !textM.isEmpty()) parts.push({ key: 'text', name: 'Schrift', slot: p.slots.text, mesh: textM });
  // gleiche Farbe: Teile zusammenfassen (weniger Teile in Bambu Studio)
  const bySlot = new Map();
  for (const q of parts) {
    const s = bySlot.get(q.slot);
    if (s) { s.mesh = G.union3([s.mesh, q.mesh]); s.name += ' + ' + q.name; s.key += '+' + q.key; }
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
  const multi = finalParts.length > 1 && sw.swaps > 0;
  const tower = multi ? towerEstimate(sw.perLayer) : null;
  if (sw.swaps > 40) warnings.push(`${sw.swaps} Farbwechsel (je ca. 80 s und etwas Spülmaterial) – Flüsse liegen auf vielen Höhen. Weniger Wechsel: Flüsse „nur eingetieft“ oder einfarbig drucken.`);
  const bw = dims.outerW, bh = dims.outerH;
  let pos = placeOne(bw, bh, tower);
  let primeTower = multi;
  if (!pos && tower) {
    warnings.push(`Kein Platz für den Reinigungsturm (${tower.width} × ${tower.depth} mm) neben dem Modell – kleiner wählen oder einfarbig drucken. Der Turm ist in der Projektdatei ausgeschaltet.`);
    primeTower = false;
    pos = placeOne(bw, bh, null);
  }
  if (!pos) {
    warnings.push(`Das Modell (${bw.toFixed(0)} × ${bh.toFixed(0)} mm) passt nicht auf die Platte des P1S (256 × 256 mm, gesperrte Ecke vorne links) – höchstens etwa 236 mm.`);
    pos = { obj: [(BED - bw) / 2, (BED - bh) / 2, (BED + bw) / 2, (BED + bh) / 2], tower: null };
  }

  const vol = finalParts.reduce((s, q) => s + G.vol3(q.mesh), 0);
  const meta = {
    version: VERSION, ratio: plan.ratio, scale, exaggeration: exag, reliefMode: p.relief.mode, reliefMM, lo, hi, zTop, base, cell: c, nodes: N,
    groundW: plan.groundW, groundH: plan.groundH, source: water.source || null, demZoom: dem ? dem.z : null,
    lakes: lakes.length, flatLakes: lakeInfo.filter((x) => x && x.flat).length, sea: !seaCS.isEmpty(), rivers: !riverCS.isEmpty(),
    waterArea: waterCS.isEmpty() ? 0 : waterCS.area(), seconds: (Date.now() - t0) / 1000,
  };
  return {
    params: p, plan: { bbox: plan.bbox, ratio: plan.ratio }, meta, warnings,
    parts: finalParts, volume: vol, layers: nL, swaps: sw, flush, primeTower, tower, towerPos: pos.tower,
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
