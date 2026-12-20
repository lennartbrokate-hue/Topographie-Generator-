// platz.js – Modell und Reinigungsturm auf die Platte des P1S stellen.
// Übernommen aus dem Generator 3D-Shop (Stadtkarte, github.com/fbw159/Generator_3D-Shop, Stand 18.12.2026, Version 2.9.3); nur Importe angepasst.
import { BED, EXCLUDE, TOWER } from './checks.js';
import { shapePoints } from '../proj.js';

// ---------------------------------------------------------------------------
// Plattenbelegung (P1S: 256 × 256 mm, gesperrte Ecke vorne links, Reinigungsturm)
// ---------------------------------------------------------------------------
// Abstände in mm: Objekt bzw. Turm (mit Rand) zum Plattenrand, zur gesperrten Ecke und zwischen Turm und
// Objekt. Bambu Studio verlangt nur, dass sich Turm und Objekt nicht überschneiden; 2 mm sind Reserve
// (z. B. falls Bambu Studio etwas anders sortiert), 5 mm nehmen wir, wenn Platz ist. Den Turm selbst lässt
// Bambu nur 15 mm und mehr vom Plattenrand stehen (towerRange, checks.js); bis 2.9 stand er näher am Rand
// und sprang beim Verschieben in die Karte.
export const PLACE = { edge: 1, exclude: 1, gap: 2, good: 5 };
// Reinigungslinie, die der P1S vor jedem Druck zieht (Start-G-Code „nozzle load line“): zwei Linien bei
// y = 1 und 1,5 mm von x = 18 bis 240 mm, dazu ein Stück bei x = 240 mm bis y = 11 mm. Dort steht nichts.
export const PURGE = [[0, 0, BED, 3], [236, 0, 244, 13]];
// Für das Objekt gesperrt: Ecke vorne links (mit Abstand) und Reinigungslinie
const ZONES = [[0, 0, EXCLUDE[0] + PLACE.exclude, EXCLUDE[1] + PLACE.exclude], ...PURGE];

const hit = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];
/** Liegt r (ganz oder teilweise) in der gesperrten Ecke (mit Abstand) oder auf der Reinigungslinie? */
function blocked(r) {
  return ZONES.some((q) => hit(r, q));
}
const onBed = (r) => r[0] >= PLACE.edge - 1e-9 && r[1] >= PLACE.edge - 1e-9 && r[2] <= BED - PLACE.edge + 1e-9 && r[3] <= BED - PLACE.edge + 1e-9;

// Umriss des Objekts für die Abstände – Bambu Studio prüft den Turm gegen die konvexe Hülle der Objekte:
// Kreis { c, r }, Sechseck (Spitzen links und rechts, shapePoints) oder Umrisskasten als Vieleck { pts }.
// Abgerundete Ecken liegen innerhalb, der Abstand ist dann eher zu klein gerechnet.
function outlineAt(shape, bw, bh, cx, cy) {
  if (shape === 'circle') return { c: [cx, cy], r: Math.max(bw, bh) / 2 };
  if (shape === 'hex') return { pts: shapePoints('hex', bw, bh).map(([x, y]) => [x + cx, y + cy]) };
  return { pts: [[cx - bw / 2, cy - bh / 2], [cx + bw / 2, cy - bh / 2], [cx + bw / 2, cy + bh / 2], [cx - bw / 2, cy + bh / 2]] };
}
const rectPts = (r) => [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
/** Überschneiden sich Umriss und Rechteck [x0, y0, x1, y1]? Berühren zählt nicht. */
function outlineHits(o, r) {
  if (o.c) {
    const dx = Math.max(r[0] - o.c[0], 0, o.c[0] - r[2]), dy = Math.max(r[1] - o.c[1], 0, o.c[1] - r[3]);
    return Math.hypot(dx, dy) < o.r - 1e-9;
  }
  const Q = rectPts(r);
  for (const S of [o.pts, Q]) {
    for (let i = 0; i < S.length; i++) {
      const a = S[i], b = S[(i + 1) % S.length], nx = b[1] - a[1], ny = a[0] - b[0], tol = 1e-9 * Math.hypot(nx, ny);
      let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
      for (const v of o.pts) { const d = v[0] * nx + v[1] * ny; p0 = Math.min(p0, d); p1 = Math.max(p1, d); }
      for (const v of Q) { const d = v[0] * nx + v[1] * ny; q0 = Math.min(q0, d); q1 = Math.max(q1, d); }
      if (p1 <= q0 + tol || q1 <= p0 + tol) return false;
    }
  }
  return true;
}
function segDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
/** Abstand zwischen Umriss und Rechteck (0, wenn sie sich überschneiden oder berühren). */
function outlineGap(o, r) {
  if (o.c) {
    const dx = Math.max(r[0] - o.c[0], 0, o.c[0] - r[2]), dy = Math.max(r[1] - o.c[1], 0, o.c[1] - r[3]);
    return Math.max(0, Math.hypot(dx, dy) - o.r);
  }
  if (outlineHits(o, r)) return 0;
  const Q = rectPts(r);
  let d = Infinity;
  for (const [A, B] of [[o.pts, Q], [Q, o.pts]]) {
    for (const v of A) for (let i = 0; i < B.length; i++) d = Math.min(d, segDist(v, B[i], B[(i + 1) % B.length]));
  }
  return d;
}

/**
 * Bereich für den Ursprung des Turms (wipe_tower_x/y), in dem Bambu Studio ihn stehen lässt: Der Kasten vor
 * dem Slicen (preW × preD) bleibt 15 mm vom Plattenrand (checks.js). Ergebnis [x0, y0, x1, y1].
 */
export function towerRange(t) {
  const m = TOWER.margin;
  return [m, m, BED - m - t.preW, BED - m - t.preD];
}
/** Fußabdruck des Turms mit Ursprung o (Platte), wenn er dort stehen darf, sonst null. */
function footAt(o, t) {
  const L = towerRange(t);
  if (o[0] < L[0] - 1e-9 || o[1] < L[1] - 1e-9 || o[0] > L[2] + 1e-9 || o[1] > L[3] + 1e-9) return null;
  const f = [o[0] + t.foot[0], o[1] + t.foot[1], o[0] + t.foot[2], o[1] + t.foot[3]];
  if (!onBed(f) || blocked(f)) return null;
  // Bambus Sicherheitsnetz rückt den Kasten samt doppeltem Rand 1 mm von der gesperrten Ecke ab
  // (avoid_wipe_tower_with_brim_footprint); so weit soll es nie kommen.
  const e = 2 * t.brim + 1;
  if (hit([o[0] - e, o[1] - e, o[0] + t.preW + e, o[1] + t.preD + e], [0, 0, EXCLUDE[0], EXCLUDE[1]])) return null;
  return f;
}

/**
 * Mögliche Ursprünge für den Turm am Objekt r (Umrisskasten): vorn, hinten, links und rechts mit Abstand want
 * (quer dazu mittig, sonst schrittweise daneben) und den Rand von Bambus Bereich entlang – dort liegen die
 * freien Ecken neben Kreis und Sechseck. Ergebnis [{ o, side }]; side nur bei den Plätzen neben dem Objekt.
 */
function towerSpots(r, t, want) {
  const L = towerRange(t);
  if (L[2] < L[0] - 1e-9 || L[3] < L[1] - 1e-9) return [];
  const fp = t.foot, cl = (v, a, b) => Math.max(a, Math.min(b, v));
  const midX = cl((r[0] + r[2]) / 2 - (fp[0] + fp[2]) / 2, L[0], L[2]);
  const midY = cl((r[1] + r[3]) / 2 - (fp[1] + fp[3]) / 2, L[1], L[3]);
  const spots = [];
  const slide = (side, fixed, alongX) => {
    const [lo, hi, mid] = alongX ? [L[0], L[2], midX] : [L[1], L[3], midY];
    for (let d = 0; d <= hi - lo + 1e-9; d += 1) {
      for (const v of d ? [mid + d, mid - d] : [mid]) {
        if (v < lo - 1e-9 || v > hi + 1e-9) continue;
        const o = alongX ? [v, fixed] : [fixed, v];
        if (footAt(o, t)) { spots.push({ o, side }); return; }
      }
    }
  };
  slide('front', cl(r[1] - want - fp[3], L[1], L[3]), true);
  slide('back', cl(r[3] + want - fp[1], L[1], L[3]), true);
  slide('left', cl(r[0] - want - fp[2], L[0], L[2]), false);
  slide('right', cl(r[2] + want - fp[0], L[0], L[2]), false);
  for (let v = L[0]; v <= L[2] + 1e-9; v += 2) spots.push({ o: [v, L[1]] }, { o: [v, L[3]] });
  for (let v = L[1]; v <= L[3] + 1e-9; v += 2) spots.push({ o: [L[0], v] }, { o: [L[2], v] });
  spots.push({ o: [L[2], L[3]] }, { o: [L[0], L[3]] }, { o: [L[2], L[1]] });
  return spots;
}

/**
 * Platz für den Turm am Objekt (Kasten r, Umriss ol): neben dem Objekt mit Abstand want, in der Reihenfolge
 * vorn, hinten, links, rechts; sonst der Platz mit dem größten Abstand (mindestens PLACE.gap).
 * Ergebnis { o: Ursprung [x, y], foot, gap } oder null.
 */
function towerNear(r, ol, t, want) {
  let side = null, best = null;
  for (const s of towerSpots(r, t, want)) {
    const f = footAt(s.o, t);
    if (!f) continue;
    const gap = outlineGap(ol, f);
    if (gap < PLACE.gap - 1e-9) continue;
    const c = { o: s.o, foot: f, gap };
    if (s.side && gap >= want - 1e-9 && !side) side = c;
    if (!best || gap > best.gap + 1e-9) best = c;
  }
  return side || best;
}

/**
 * Objekt (bw × bh, Form shape: circle, hex oder Kasten) und Reinigungsturm auf die Platte stellen. Ohne Turm:
 * Objekt in die Mitte. Mit Turm (towerEstimate): erst so nah an der Mitte wie möglich mit 5 mm Abstand zum
 * Turm; reicht das nicht, dann mit dem größten Abstand, der geht (mindestens 2 mm) – Karte an den Rand, Turm
 * daneben oder in eine freie Ecke. Der Turm bleibt in Bambus Bereich (towerRange).
 * Ergebnis: { obj: [x0, y0, x1, y1], tower: [x, y] (wipe_tower_x/y) | null, foot, gap } oder null.
 */
export function placeOne(bw, bh, tower, shape = 'rect') {
  const E = PLACE.edge;
  const xs = [], ys = [];
  for (let v = E; v + bw <= BED - E + 1e-9; v += 1) xs.push(v);
  for (let v = E; v + bh <= BED - E + 1e-9; v += 1) ys.push(v);
  if (!xs.length || !ys.length) return null;
  xs.push(BED - E - bw, (BED - bw) / 2);
  ys.push(BED - E - bh, (BED - bh) / 2);
  const cands = [];
  for (const x0 of new Set(xs)) for (const y0 of new Set(ys)) {
    const r = [x0, y0, x0 + bw, y0 + bh];
    if (!onBed(r)) continue;
    const ol = outlineAt(shape, bw, bh, x0 + bw / 2, y0 + bh / 2);
    if (ZONES.some((z) => outlineHits(ol, z))) continue;
    cands.push({ r, ol, d: Math.hypot(x0 + bw / 2 - BED / 2, y0 + bh / 2 - BED / 2) });
  }
  cands.sort((a, b) => a.d - b.d);
  if (!tower) return cands.length ? { obj: cands[0].r, tower: null } : null;
  for (const c of cands) {
    const t = towerNear(c.r, c.ol, tower, PLACE.good);
    if (t && t.gap >= PLACE.good - 1e-9) return { obj: c.r, tower: t.o, foot: t.foot, gap: t.gap };
  }
  let best = null;
  for (const c of cands) {
    const t = towerNear(c.r, c.ol, tower, Infinity);
    if (!t) continue;
    if (!best || t.gap > best.t.gap + 1e-6 || (Math.abs(t.gap - best.t.gap) <= 1e-6 && c.d < best.c.d)) best = { c, t };
  }
  return best ? { obj: best.c.r, tower: best.t.o, foot: best.t.foot, gap: best.t.gap } : null;
}
