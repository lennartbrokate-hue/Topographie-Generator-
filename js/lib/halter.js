// halter.js – Schlüssellöcher, Standfüße und Markierungen (Herz, Stern, Punkt, Pin).
// Übernommen aus dem Generator 3D-Shop (Stadtkarte, shapes.js, Stand 12.12.2026), unverändert
// bis auf die Auswahl: ohne Kartenformen und Kreis-Ständer.
import { poly2, rect2, circle2, union2, diff2, offset2, translate2, rotate2, wasm, track, clean2 } from './geo.js';


// ---------------------------------------------------------------------------
// Schlüssellöcher (Rückseite liegt auf dem Druckbett, Schlitz zeigt zur Oberkante)
// ---------------------------------------------------------------------------
export const KEYHOLE = { head: 8.6, slot: 4.4, travel: 9, entry: 1.8, channel: 4.8, ceiling: 1.6 };

function stadium(width, length) {
  // Langloch von (0,0) bis (0,length), Breite width
  const r = width / 2;
  return union2([circle2(r, 48, 0, 0), circle2(r, 48, 0, length), rect2(width, length, 0, length / 2)]);
}

/** Profil der Eintrittsebene (Kopfloch + schmaler Schlitz) bzw. des Kanals dahinter. */
export function keyholeProfile(kind, cx, cy, rotDeg = 0) {
  const K = KEYHOLE;
  let cs = kind === 'entry'
    ? union2([circle2(K.head / 2, 48), stadium(K.slot, K.travel)])
    : stadium(K.head, K.travel);
  if (rotDeg) cs = rotate2(cs, rotDeg);
  return translate2(cs, cx, cy);
}

// ---------------------------------------------------------------------------
// Standfuß: Seitenprofil (x = Tiefe von vorn nach hinten, y = Höhe)
// ---------------------------------------------------------------------------
/**
 * Maße von Standfüßen und Ständer (mm). Die Nut sitzt 26 mm hinter der Vorderkante, der Fuß reicht
 * 50 mm dahinter: Eine 200-mm-Karte hat bei 12° Neigung ihren Schwerpunkt etwa 21 mm hinter der
 * Nut, es bleiben also fast 30 mm Reserve gegen Umkippen nach hinten (Version 1.0/1.1: 30 mm Fuß
 * hinter der Nut, nur 9 mm Reserve – ein quadratisches Modell ist im Probedruck umgefallen).
 * Die Nutwände sind 14 mm hoch (vorher 10 mm). CRADLE_FRONT: vordere Kante des Kreis-Ständers, wenn
 * unten Text steht – der Text sitzt dann kleiner darüber.
 */
// Seit Stadtkarte 2.9.3 (Probedruck 18.12.2026): play = Spiel der Nut gesamt (0,3 mm war Presspassung),
// gap = vordere Nutwand so viel unter der Rahmeninnenkante.
export const FOOT = { length: 76, slotAt: 26, floor: 3, base: 4.5, wall: 3.2, depth: 14, clr: 0.3, play: 0.6, gap: 1 };
export const CRADLE_FRONT = 6;

export function footProfile({ slotW, tilt = 12, depth = FOOT.depth, front = depth, floor = FOOT.floor, wall = FOOT.wall, length = FOOT.length, base = FOOT.base, slotAt = FOOT.slotAt }) {
  const b = (tilt * Math.PI) / 180;
  const u = [Math.sin(b), Math.cos(b)]; // Schlitzachse (nach hinten geneigt)
  const n = [Math.cos(b), -Math.sin(b)]; // quer zum Schlitz
  const xs = slotAt, ys = floor;
  const P = (s, t) => [xs + n[0] * s + u[0] * t, ys + n[1] * s + u[1] * t];
  const half = slotW / 2 + wall;
  const block = poly2([[P(-half, -floor), P(half, -floor), P(half, depth), P(-half, depth)]]);
  const foot = rect2(length, base, length / 2, base / 2);
  let body = track(wasm().CrossSection.hull([block, foot]));
  // Vordere Nutwand wahlweise niedriger als die hintere (Standard: gleich hoch)
  if (front < depth) body = diff2(body, poly2([[P(-length - 20, front), P(-slotW / 2, front), P(-slotW / 2, depth + 40), P(-length - 20, depth + 40)]]));
  // Ecken runden
  body = offset2(offset2(body, -1.6, 'Round', 32), 1.6, 'Round', 32);
  // Unterseite wieder gerade abschneiden (Rundung darf nicht unter y = 0 reichen)
  body = diff2(body, rect2(length * 3, 10, length / 2, -5));
  const slot = poly2([[P(-slotW / 2, 0), P(slotW / 2, 0), P(slotW / 2, depth + 40), P(-slotW / 2, depth + 40)]]);
  // winzige Reststücke aus den Schnitten entfernen
  const prof = clean2(diff2(body, slot), 0.05);
  return { prof, slotBase: [xs, ys], axis: u, across: n };
}

/** Markierungsform mit Breite `size`, Mittelpunkt (bzw. Spitze beim Pin) im Ursprung. */
export function markerShape(kind, size) {
  if (kind === 'star') {
    const pts = [];
    const ro = size / 2, ri = ro * 0.46;
    for (let i = 0; i < 10; i++) {
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      const r = i % 2 ? ri : ro;
      pts.push([r * Math.cos(a), r * Math.sin(a)]);
    }
    return poly2([pts]);
  }
  if (kind === 'dot') return circle2(size / 2, 64);
  if (kind === 'pin') {
    const r = size / 2;
    const head = circle2(r, 64, 0, r * 1.9);
    const tip = circle2(0.25, 12, 0, 0.25);
    const body = track(wasm().CrossSection.hull([head, tip]));
    return diff2(body, circle2(r * 0.42, 48, 0, r * 1.9));
  }
  // Herz (klassische Parameterkurve), Mittelpunkt = Mitte des Umrechtecks
  const pts = [];
  const n = 96;
  for (let i = 0; i < n; i++) {
    const t = (2 * Math.PI * i) / n;
    const x = 16 * Math.sin(t) ** 3;
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    pts.push([x, y]);
  }
  const k = size / 32;
  const ys = pts.map((p) => p[1]);
  const cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  return poly2([pts.map(([x, y]) => [x * k, (y - cy) * k])]);
}
