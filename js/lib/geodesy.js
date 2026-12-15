// geodesy.js – Koordinaten für die Laserscan-Daten: ECEF (3D-Tiles), Web-Mercator (Kacheln) und die
// Übernommen aus dem Generator 3D-Shop (Stadtkarte, github.com/fbw159/Generator_3D-Shop, Stand 12.12.2026); nur Importe angepasst.
// Landeskoordinaten der Geländedienste (UTM, RD, LV95, Lambert 93, Belgischer Lambert 2008).
// (Belgischer Lambert 72 fehlt bewusst: ohne Datumsübergang wäre er mehrere Meter ungenau.)
//
// Genauigkeit: Die Datenquellen beziehen sich auf ETRS89 bzw. WGS84; der Unterschied (wenige
// Dezimeter) ist bei Kartenmaßstäben ab 1:1.000 unsichtbar. RD und LV95 nutzen die amtlichen
// Näherungsformeln (Genauigkeit unter 1 m), Lambert-Abbildungen auf GRS80 rechnen exakt.

const A = 6378137.0;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);
const B = A * (1 - F);
const EP2 = (A * A - B * B) / (B * B);
const D2R = Math.PI / 180;

/** ECEF (m) -> [lat, lon (Grad), h (m über Ellipsoid)], Bowring mit einer Verbesserung. */
export function ecefToGeo(x, y, z) {
  const lon = Math.atan2(y, x);
  const p = Math.hypot(x, y);
  let th = Math.atan2(z * A, p * B);
  let lat = Math.atan2(z + EP2 * B * Math.sin(th) ** 3, p - E2 * A * Math.cos(th) ** 3);
  // eine Verbesserung (Restfehler < 1 mm auf der Erdoberfläche)
  let s = Math.sin(lat);
  let N = A / Math.sqrt(1 - E2 * s * s);
  let h = p / Math.cos(lat) - N;
  lat = Math.atan2(z, p * (1 - (E2 * N) / (N + h)));
  s = Math.sin(lat);
  N = A / Math.sqrt(1 - E2 * s * s);
  h = Math.abs(lat) < 1.5 ? p / Math.cos(lat) - N : z / s - N * (1 - E2);
  return [lat / D2R, lon / D2R, h];
}

/** [lat, lon (Grad), h] -> ECEF (m). */
export function geoToEcef(lat, lon, h = 0) {
  const la = lat * D2R, lo = lon * D2R;
  const s = Math.sin(la), c = Math.cos(la);
  const N = A / Math.sqrt(1 - E2 * s * s);
  return [(N + h) * c * Math.cos(lo), (N + h) * c * Math.sin(lo), (N * (1 - E2) + h) * s];
}

// ---------------------------------------------------------------------------
// Transversale Mercator (UTM) nach Krüger, Reihe 6. Ordnung (Fehler < 1 mm)
// ---------------------------------------------------------------------------
const nTM = F / (2 - F);
const A_TM = (A / (1 + nTM)) * (1 + nTM ** 2 / 4 + nTM ** 4 / 64 + nTM ** 6 / 256);
const ALPHA = [
  nTM / 2 - (2 / 3) * nTM ** 2 + (5 / 16) * nTM ** 3 + (41 / 180) * nTM ** 4 - (127 / 288) * nTM ** 5 + (7891 / 37800) * nTM ** 6,
  (13 / 48) * nTM ** 2 - (3 / 5) * nTM ** 3 + (557 / 1440) * nTM ** 4 + (281 / 630) * nTM ** 5 - (1983433 / 1935360) * nTM ** 6,
  (61 / 240) * nTM ** 3 - (103 / 140) * nTM ** 4 + (15061 / 26880) * nTM ** 5 + (167603 / 181440) * nTM ** 6,
  (49561 / 161280) * nTM ** 4 - (179 / 168) * nTM ** 5 + (6601661 / 7257600) * nTM ** 6,
  (34729 / 80640) * nTM ** 5 - (3418889 / 1995840) * nTM ** 6,
  (212378941 / 319334400) * nTM ** 6,
];

export function tmForward(lat, lon, lon0, k0 = 0.9996, fe = 500000, fn = 0) {
  const phi = lat * D2R, lam = (lon - lon0) * D2R;
  const e = Math.sqrt(E2);
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - e * Math.atanh(e * Math.sin(phi)));
  const xi = Math.atan2(t, Math.cos(lam));
  const eta = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
  let x = eta, y = xi;
  for (let j = 1; j <= 6; j++) {
    x += ALPHA[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
    y += ALPHA[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
  }
  return [fe + k0 * A_TM * x, fn + k0 * A_TM * y];
}

export function utmForward(lat, lon, zone) {
  return tmForward(lat, lon, zone * 6 - 183, 0.9996, 500000, lat < 0 ? 10000000 : 0);
}

// ---------------------------------------------------------------------------
// Lambert konform-konisch mit zwei Breitenkreisen (GRS80)
// ---------------------------------------------------------------------------
function lccFactory({ lat1, lat2, lat0, lon0, fe, fn }) {
  const e = Math.sqrt(E2);
  const m = (p) => Math.cos(p) / Math.sqrt(1 - E2 * Math.sin(p) ** 2);
  const t = (p) => Math.tan(Math.PI / 4 - p / 2) / ((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))) ** (e / 2);
  const p1 = lat1 * D2R, p2 = lat2 * D2R, p0 = lat0 * D2R;
  const n = (Math.log(m(p1)) - Math.log(m(p2))) / (Math.log(t(p1)) - Math.log(t(p2)));
  const Fc = m(p1) / (n * t(p1) ** n);
  const r0 = A * Fc * t(p0) ** n;
  return (lat, lon) => {
    const r = A * Fc * t(lat * D2R) ** n;
    const th = n * (lon - lon0) * D2R;
    return [fe + r * Math.sin(th), fn + r0 - r * Math.cos(th)];
  };
}
const LAMBERT93 = lccFactory({ lat1: 49, lat2: 44, lat0: 46.5, lon0: 3, fe: 700000, fn: 6600000 });
const LAMBERT2008 = lccFactory({ lat1: 49.8333333333, lat2: 51.1666666667, lat0: 50.797815, lon0: 4.359215833, fe: 649328, fn: 665262 });

// ---------------------------------------------------------------------------
// Niederlande: RD New (EPSG:28992), Näherungsformeln von Schreutelkamp/Strang van Hees (< 1 m)
// ---------------------------------------------------------------------------
const RD_X = [[0, 1, 190094.945], [1, 1, -11832.228], [2, 1, -114.221], [0, 3, -32.391], [1, 0, -0.705], [3, 1, -2.34], [1, 3, -0.608], [0, 2, -0.008], [2, 3, 0.148]];
const RD_Y = [[1, 0, 309056.544], [0, 2, 3638.893], [2, 0, 73.077], [1, 2, -157.984], [3, 0, 59.788], [0, 1, 0.433], [2, 2, -6.439], [1, 1, -0.032], [0, 4, 0.092], [1, 4, -0.054]];
export function rdForward(lat, lon) {
  const dphi = 0.36 * (lat - 52.1551744), dlam = 0.36 * (lon - 5.38720621);
  let x = 155000, y = 463000;
  for (const [p, q, c] of RD_X) x += c * dphi ** p * dlam ** q;
  for (const [p, q, c] of RD_Y) y += c * dphi ** p * dlam ** q;
  return [x, y];
}

// ---------------------------------------------------------------------------
// Schweiz: LV95 (EPSG:2056), Näherungsformeln von swisstopo (Genauigkeit ~1 m)
// ---------------------------------------------------------------------------
export function lv95Forward(lat, lon) {
  const p = (lat * 3600 - 169028.66) / 10000, l = (lon * 3600 - 26782.5) / 10000;
  const E = 2600072.37 + 211455.93 * l - 10938.51 * l * p - 0.36 * l * p * p - 44.54 * l ** 3;
  const N = 1200147.07 + 308807.95 * p + 3745.25 * l * l + 76.63 * p * p - 194.56 * l * l * p + 119.79 * p ** 3;
  return [E, N];
}

// ---------------------------------------------------------------------------
// Web-Mercator (EPSG:3857)
// ---------------------------------------------------------------------------
export function mercForward(lat, lon) {
  const r = 6378137;
  return [r * lon * D2R, r * Math.log(Math.tan(Math.PI / 4 + (lat * D2R) / 2))];
}

/** Vorwärtsabbildung (lat, lon) -> [x, y] für einen EPSG-Code; null, wenn unbekannt. */
export function projector(epsg) {
  const c = typeof epsg === 'string' ? parseInt(epsg.replace(/^EPSG:/i, ''), 10) : epsg;
  if (c === 4326 || c === 4258 || c === 4269 || c === 4979) return (lat, lon) => [lon, lat];
  if (c === 3857 || c === 900913) return mercForward;
  if (c === 28992 || c === 7415) return rdForward;
  if (c === 2056) return lv95Forward;
  if (c === 2154) return LAMBERT93;
  if (c === 3812) return LAMBERT2008;
  // ETRS89 / UTM (258xx), WGS84 / UTM Nord (326xx) und Süd (327xx)
  if (c >= 25828 && c <= 25838) return (lat, lon) => utmForward(lat, lon, c - 25800);
  if (c >= 32601 && c <= 32660) return (lat, lon) => utmForward(lat, lon, c - 32600);
  if (c >= 32701 && c <= 32760) return (lat, lon) => tmForward(lat, lon, (c - 32700) * 6 - 183, 0.9996, 500000, 10000000);
  return null;
}

/** Ost-Nord-Hoch-Basis an (lat, lon): [e, n, u] als Einheitsvektoren in ECEF. */
export function enuBasis(lat, lon) {
  const la = lat * D2R, lo = lon * D2R;
  const sl = Math.sin(la), cl = Math.cos(la), so = Math.sin(lo), co = Math.cos(lo);
  return { e: [-so, co, 0], n: [-sl * co, -sl * so, cl], u: [cl * co, cl * so, sl] };
}
