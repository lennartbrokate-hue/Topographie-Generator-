// proj.js – Projektion und Maße ohne WASM (für Kartenanzeige, Datenabruf und Rechenprozess).
//
// Projektion: flächentreue Azimutalprojektion nach Lambert (Kugel), Mitte = Kartenmitte.
// Sie bleibt von 2 km bis zu ganzen Kontinenten unverzerrt genug: Bei einer 4.000-km-Karte
// von Europa weichen Maßstab und Winkel am Rand nur wenige Prozent ab (Web-Mercator: über 50 %).
// Modellkoordinaten in mm, (0, 0) = Kartenmitte, y zeigt nach Norden.

export const VERSION = '4.0';
export const R_EARTH = 6371008.8;
const D2R = Math.PI / 180;
const SQ3 = Math.sqrt(3);

export function makeProjection(lat0, lon0, scale) {
  const p1 = lat0 * D2R, s1 = Math.sin(p1), c1 = Math.cos(p1);
  return {
    lat0, lon0, scale,
    /** Grad -> Meter (Bodenmaß) */
    toM(lat, lon) {
      const p = lat * D2R, dl = (lon - lon0) * D2R;
      const sp = Math.sin(p), cp = Math.cos(p), cl = Math.cos(dl);
      const k = Math.sqrt(2 / Math.max(1e-12, 1 + s1 * sp + c1 * cp * cl));
      return [R_EARTH * k * cp * Math.sin(dl), R_EARTH * k * (c1 * sp - s1 * cp * cl)];
    },
    toMM(lat, lon) {
      const [x, y] = this.toM(lat, lon);
      return [x * scale, y * scale];
    },
    /** Meter -> Grad */
    fromM(x, y) {
      const rho = Math.hypot(x, y);
      if (rho < 1e-9) return [lat0, lon0];
      const c = 2 * Math.asin(Math.min(1, rho / (2 * R_EARTH)));
      const sc = Math.sin(c), cc = Math.cos(c);
      const lat = Math.asin(Math.max(-1, Math.min(1, cc * s1 + (y * sc * c1) / rho))) / D2R;
      let lon = lon0 + Math.atan2(x * sc, rho * c1 * cc - y * s1 * sc) / D2R;
      if (lon > 180) lon -= 360;
      if (lon < -180) lon += 360;
      return [lat, lon];
    },
    toLatLon(u, v) {
      return this.fromM(u / scale, v / scale);
    },
  };
}

/** Überhöhung: Auswahlstufen und automatischer Faktor nach Kartenbreite. */
export const FACTOR_STEPS = [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 15, 20, 25, 30, 40, 50, 60, 80, 100, 120, 150, 200];
export const FACTOR_CHIPS = [1, 1.5, 2, 3, 5, 10, 20, 50, 100];
export const AUTO_REAL_KM = 35; // bis zu dieser Kartenbreite maßstabsgetreu (real)
export const AUTO_EXP = 0.9;

/** nächstgelegene „runde“ Stufe (logarithmisch), damit Karten einer Serie gleiche Faktoren haben */
export function niceFactor(f) {
  if (!(f > 0)) return 1;
  let best = FACTOR_STEPS[0];
  for (const s of FACTOR_STEPS) if (Math.abs(Math.log(s / f)) < Math.abs(Math.log(best / f))) best = s;
  return f > FACTOR_STEPS[FACTOR_STEPS.length - 1] ? Math.round(f) : best;
}

/**
 * Automatische Überhöhung: bis 35 km Kartenbreite real (1-fach), darüber mit (km / 35)^0,9.
 * Damit hängt die Reliefhöhe fast nur noch vom Höhenunterschied ab (bei 200 mm etwa 4–5 mm
 * je 1.000 m): Harz 60 km 1,5-fach, Alpen 300 km 6-fach, Deutschland 900 km 20-fach, Europa 80-fach.
 */
export function autoFactor(groundWidth) {
  const km = groundWidth / 1000;
  if (km <= AUTO_REAL_KM) return 1;
  return niceFactor((km / AUTO_REAL_KM) ** AUTO_EXP);
}

/** Überhöhung, die für die Einstellungen gilt (null = aus Reliefhöhe, erst nach dem Laden bekannt) */
export function chosenFactor(p) {
  if (p.relief.mode === 'auto') return autoFactor(p.groundWidth);
  if (p.relief.mode === 'factor') return Math.max(0.5, +p.relief.factor || 1);
  return null;
}

export function fmtFactor(f) {
  if (Math.abs(f - 1) < 1e-6) return 'real (1-fach)';
  const s = f < 10 ? String(Math.round(f * 10) / 10).replace('.', ',') : String(Math.round(f));
  return `${s}-fach`;
}

/** Maße: Innenbreite (Gelände) nach Abzug des Rahmens. Sechseck mit waagerechten Kanten oben und unten. */
export function shapeDims(shape, w, h, frame = 0) {
  if (shape === 'square' || shape === 'circle') h = w;
  if (shape === 'hex') {
    const innerW = w - (frame * 4) / SQ3;
    return { outerW: w, outerH: (w * SQ3) / 2, innerW, innerH: (innerW * SQ3) / 2 };
  }
  return { outerW: w, outerH: h, innerW: w - 2 * frame, innerH: h - 2 * frame };
}

/** Umrisspunkte gegen den Uhrzeigersinn, zentriert um (0, 0). */
export function shapePoints(shape, w, h, n = 96) {
  if (shape === 'circle') {
    const r = w / 2;
    return Array.from({ length: n }, (_, i) => [r * Math.cos((2 * Math.PI * i) / n), r * Math.sin((2 * Math.PI * i) / n)]);
  }
  if (shape === 'hex') {
    const R = w / 2;
    return Array.from({ length: 6 }, (_, i) => [R * Math.cos((Math.PI / 3) * i), R * Math.sin((Math.PI / 3) * i)]);
  }
  if (shape === 'square') h = w;
  return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
}

/** Punkte eines Umrisses verdichten (für die Umrechnung in Grad, damit Kanten gebogen erscheinen). */
export function densify(pts, n = 24) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length];
    for (let k = 0; k < n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

export const DEFAULTS = {
  name: 'Harz',
  center: { lat: 51.78, lon: 10.62 },
  groundWidth: 60000, // m, Breite des Geländes (Innenmaß) in der Natur
  shape: 'square',
  width: 200,
  height: 150,
  relief: { mode: 'auto', height: 14, factor: 1, base: 2.0, smooth: 1, official: true },
  water: { sea: true, lakes: true, rivers: 'color', riverWidth: 1.0, streams: false },
  frame: { enabled: true, width: 12, height: 4.0 },
  text: { top: 'HARZ', bottom: '', font: 'fira-xb', cap: 0 },
  back: { enabled: true, custom: '' },
  // Schnee (weiße Gipfel) und Felsband: Grenze in Metern, automatisch nach Breitengrad oder eingestellt
  snow: { enabled: true, auto: true, m: 2900, peaks: false, share: 15 },
  rock: { enabled: false, auto: true, m: 2000 },
  lifts: { enabled: false, drag: true, width: 0.8 },
  land: { drop: [], keepOnly: null, keep: [] },
  mark: { enabled: false, shape: 'heart', size: 10, lat: null, lon: null },
  poi: { peaks: false, peakNames: true, peakCount: 5, places: false, placeNames: true, placeCount: 6 },
  detail: 'auto',
  gpx: { enabled: false, style: 'color', width: 1.2, markers: true, name: '', date: '', backStats: { dist: true, elev: true, time: true, date: true } },
  mount: { keyholes: false, feet: false },
  // Standardpalette (Wissensspeicher Dokument 08): Bambu PLA Matte
  filaments: [
    { color: '#61C680', label: 'Grass Green', kind: 'PLA-Matte' },
    { color: '#0078BF', label: 'Marine Blue', kind: 'PLA-Matte' },
    { color: '#FFFFFF', label: 'Ivory White', kind: 'PLA-Matte' },
  ],
  // Strecke, Markierung, Gipfel und Orte, Skilifte: zunächst Landfarbe – beim Einschalten kommt eine eigene Farbe dazu
  slots: { land: 1, water: 2, frame: 1, text: 3, snow: 3, rock: 3, track: 1, mark: 1, poi: 1, lift: 1 },
};

function deepMerge(base, over) {
  const out = Array.isArray(base) ? base.slice() : { ...base };
  if (!over) return out;
  for (const k of Object.keys(over)) {
    const v = over[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && base && typeof base[k] === 'object' && !Array.isArray(base[k])) out[k] = deepMerge(base[k], v);
    else if (v !== undefined) out[k] = v;
  }
  return out;
}

export function withDefaults(p) {
  // Kopie der Vorgaben, damit spätere Änderungen an Listen und Unterobjekten sie nicht verändern
  return deepMerge(JSON.parse(JSON.stringify(DEFAULTS)), p || {});
}

/** Detailgrad: Punkte über die Breite. „auto“ wählt die Oberfläche je nach Gerät (Handy weniger). */
export const DETAIL_POINTS = { high: 520, mid: 400, low: 300 };

/**
 * Klimatische Schneegrenze (m) nach Breitengrad, auf 100 m gerundet: Alpen (46°) etwa 2.900 m (Gletscher-
 * Gleichgewichtslinie knapp unter 3.000 m), nach Norden 85 m je Grad tiefer (Südnorwegen etwa 1.600 m,
 * Nordnorwegen etwa 900 m), nach Süden 60 m je Grad höher; 400–5.000 m.
 */
export function autoSnowLine(lat) {
  const a = Math.abs(lat);
  const h = a >= 46 ? 2900 - 85 * (a - 46) : 2900 + 60 * (46 - a);
  return Math.round(Math.min(5000, Math.max(400, h)) / 100) * 100;
}

/** Baumgrenze (m) als Beginn des Felsbands: Alpen etwa 2.000 m, im Norden näher an der Schneegrenze
 * (Südnorwegen etwa 1.100 m, Nordnorwegen etwa 600 m). */
export function autoTreeLine(lat) {
  const a = Math.abs(lat);
  const gap = a >= 46 ? Math.max(300, 900 - 25 * (a - 46)) : 900;
  return Math.round(Math.max(100, autoSnowLine(lat) - gap) / 100) * 100;
}

/** „Gipfel trotzdem weiß“: oberste share % der Höhe, aber höchstens ein Zehntel der Landfläche (elev: Landhöhen). */
export function peakSnowLine(elev, share = 15) {
  if (!elev.length) return 0;
  const el = elev.slice().sort((a, b) => a - b), lo = el[0], hi = el[el.length - 1];
  const q90 = el[Math.min(el.length - 1, Math.floor(el.length * 0.9))];
  return Math.round(Math.max(hi - (share / 100) * (hi - lo), q90) / 10) * 10;
}

/** Grenzen in Metern für die Einstellungen p: { snow, rock } (automatisch nach der Kartenmitte oder eingestellt). */
export function snowLines(p) {
  const lat = p.center ? p.center.lat : 47;
  return {
    snow: p.snow && !p.snow.auto && Number.isFinite(+p.snow.m) ? +p.snow.m : autoSnowLine(lat),
    rock: p.rock && !p.rock.auto && Number.isFinite(+p.rock.m) ? +p.rock.m : autoTreeLine(lat),
  };
}

/** Rasterweite des Geländes im Modell (mm): standardmäßig etwa 520 Punkte über die Breite. */
export function cellSize(innerW, points = 520) {
  return Math.min(0.8, Math.max(0.3, innerW / points));
}

/** Amtliche Geländemodelle (Laserscan) nur für kleine Ausschnitte – darüber sind die Terrain Tiles fein genug. */
export const OFFICIAL_MAX_M = 25000;

/** Gewässerquelle nach Kartenbreite: OpenStreetMap bis 60 km, darüber Natural Earth. */
export const OSM_MAX_M = 60000;
export function waterSource(groundWidth) {
  if (groundWidth <= OSM_MAX_M) return 'osm';
  return groundWidth <= 900000 ? 'ne10' : 'ne50';
}

/** Planung: Maße, Maßstab, Projektion, Umrisse in Grad und Abrufbereich (Grad). */
export function planGeometry(pIn) {
  const p = withDefaults(pIn);
  const fw = p.frame.enabled ? p.frame.width : 0;
  const d = shapeDims(p.shape, p.width, p.height, fw);
  const scale = d.innerW / p.groundWidth; // mm je m
  const proj = makeProjection(p.center.lat, p.center.lon, scale);
  const toLL = (pts) => pts.map(([x, y]) => proj.toLatLon(x, y));
  const innerPts = shapePoints(p.shape, d.innerW, d.innerH);
  const outerPts = shapePoints(p.shape, d.outerW, d.outerH);
  const m = Math.max(4, 0.04 * d.innerW);
  const box = densify([[-d.innerW / 2 - m, -d.innerH / 2 - m], [d.innerW / 2 + m, -d.innerH / 2 - m], [d.innerW / 2 + m, d.innerH / 2 + m], [-d.innerW / 2 - m, d.innerH / 2 + m]], 32);
  const ll = toLL(box);
  const lats = ll.map((c) => c[0]), lons = ll.map((c) => c[1]);
  const bbox = [Math.max(-85, Math.min(...lats)), Math.min(...lons), Math.min(85, Math.max(...lats)), Math.max(...lons)];
  return {
    params: p, dims: d, scale, ratio: Math.round(1000 / scale), proj, cell: cellSize(d.innerW, DETAIL_POINTS[p.detail] || DETAIL_POINTS.high),
    groundW: p.groundWidth, groundH: d.innerH / scale, source: waterSource(p.groundWidth),
    inner: toLL(p.shape === 'circle' ? innerPts : densify(innerPts, 16)),
    outer: toLL(p.shape === 'circle' ? outerPts : densify(outerPts, 16)),
    bbox,
  };
}

export function fmtCoord(lat, lon) {
  const f = (v, pos, neg) => {
    const a = Math.abs(v);
    let dd = Math.floor(a), mm = Math.floor((a - dd) * 60), ss = Math.round(((a - dd) * 60 - mm) * 60);
    if (ss === 60) { ss = 0; mm += 1; }
    if (mm === 60) { mm = 0; dd += 1; }
    return `${dd}°${String(mm).padStart(2, '0')}'${String(ss).padStart(2, '0')}"${v >= 0 ? pos : neg}`;
  };
  return `${f(lat, 'N', 'S')} ${f(lon, 'O', 'W')}`;
}

export function fmtInt(n) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}
