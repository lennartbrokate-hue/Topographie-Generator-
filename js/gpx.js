// gpx.js – GPX-Dateien lesen und Kennzahlen der Strecke berechnen (Oberfläche und Rechenprozess).
// Die Datei bleibt im Browser; ins Modell gehen nur die Punkte und die gewählten Kennzahlen.
// Punkte: [lon, lat, ele | null, zeit (ms) | null]

const D2R = Math.PI / 180;

/** GPX-Text -> { name, segments: [[punkt …] …], points, hasEle, hasTime, start (ms) | null } */
export function parseGpx(text, DOMParserImpl = globalThis.DOMParser) {
  const doc = new DOMParserImpl().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Die Datei ist kein gültiges GPX (XML-Fehler).');
  const byTag = (el, tag) => Array.from(el.getElementsByTagNameNS ? el.getElementsByTagNameNS('*', tag) : el.getElementsByTagName(tag));
  const first = (el, tag) => byTag(el, tag)[0];
  const readPt = (p) => {
    const lat = parseFloat(p.getAttribute('lat')), lon = parseFloat(p.getAttribute('lon'));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const e = first(p, 'ele'), t = first(p, 'time');
    const ele = e ? parseFloat(e.textContent) : NaN;
    const tm = t ? Date.parse(t.textContent.trim()) : NaN;
    return [lon, lat, Number.isFinite(ele) ? ele : null, Number.isFinite(tm) ? tm : null];
  };
  const segments = [];
  for (const seg of byTag(doc, 'trkseg')) {
    const pts = byTag(seg, 'trkpt').map(readPt).filter(Boolean);
    if (pts.length >= 2) segments.push(pts);
  }
  if (!segments.length) {
    for (const rte of byTag(doc, 'rte')) {
      const pts = byTag(rte, 'rtept').map(readPt).filter(Boolean);
      if (pts.length >= 2) segments.push(pts);
    }
  }
  if (!segments.length) throw new Error('In der GPX-Datei ist keine Strecke (trk oder rte) mit mindestens zwei Punkten.');
  const nameEl = first(doc, 'trk') ? first(first(doc, 'trk'), 'name') : first(doc, 'name');
  const all = segments.flat();
  const times = all.map((p) => p[3]).filter((t) => t != null);
  return {
    name: nameEl ? nameEl.textContent.trim().slice(0, 60) : '',
    segments,
    points: all.length,
    hasEle: all.filter((p) => p[2] != null).length > all.length * 0.8,
    hasTime: times.length > all.length * 0.8,
    start: times.length ? Math.min(...times) : null,
  };
}

export function haversine(a, b) {
  const p1 = a[1] * D2R, p2 = b[1] * D2R, dp = p2 - p1, dl = (b[0] - a[0]) * D2R;
  const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Umriss der Strecke [s, w, n, e] */
export function trackBbox(track) {
  let s = 90, w = 180, n = -90, e = -180;
  for (const seg of track.segments) for (const p of seg) {
    if (p[1] < s) s = p[1]; if (p[1] > n) n = p[1];
    if (p[0] < w) w = p[0]; if (p[0] > e) e = p[0];
  }
  return [s, w, n, e];
}

/**
 * Kennzahlen. eleAt(lat, lon): Ersatz für fehlende Höhen (Geländemodell), optional.
 * Höhenmeter mit 5 m Schwelle (GPS-Rauschen), Höchstgeschwindigkeit über mindestens 30 s.
 */
export function trackStats(track, eleAt = null) {
  let dist = 0, up = 0, down = 0, maxEle = -Infinity, minEle = Infinity, eleFrom = 'datei';
  let tMin = Infinity, tMax = -Infinity, vmax = 0;
  const useDem = !track.hasEle && typeof eleAt === 'function';
  if (useDem) eleFrom = 'gelaende';
  for (const seg of track.segments) {
    let ref = null;
    const cum = [0];
    for (let i = 0; i < seg.length; i++) {
      const p = seg[i];
      if (i > 0) { const d = haversine(seg[i - 1], p); dist += d; cum.push(cum[i - 1] + d); }
      let ele = p[2];
      if (useDem) { const v = eleAt(p[1], p[0]); ele = Number.isFinite(v) ? v : null; }
      if (ele != null) {
        if (ele > maxEle) maxEle = ele;
        if (ele < minEle) minEle = ele;
        if (ref == null) ref = ele;
        else if (ele - ref >= 5) { up += ele - ref; ref = ele; }
        else if (ref - ele >= 5) { down += ref - ele; ref = ele; }
      }
      if (p[3] != null) { if (p[3] < tMin) tMin = p[3]; if (p[3] > tMax) tMax = p[3]; }
    }
    // Höchstgeschwindigkeit: gleitendes Fenster von mindestens 30 s
    if (track.hasTime) {
      let j = 0;
      for (let i = 0; i < seg.length; i++) {
        if (seg[i][3] == null) continue;
        if (j < i) j = i;
        while (j < seg.length - 1 && (seg[j][3] == null || seg[j][3] - seg[i][3] < 30000)) j++;
        if (seg[j][3] == null || seg[j][3] - seg[i][3] < 30000) break;
        const v = (cum[j] - cum[i]) / ((seg[j][3] - seg[i][3]) / 1000);
        if (v > vmax && v < 120) vmax = v; // über 430 km/h: Messfehler
      }
    }
  }
  const hasEle = Number.isFinite(maxEle);
  const dur = track.hasTime && tMax > tMin ? (tMax - tMin) / 1000 : null;
  return {
    distKm: dist / 1000,
    up: hasEle ? up : null, down: hasEle ? down : null,
    maxEle: hasEle ? maxEle : null, minEle: hasEle ? minEle : null, eleFrom: hasEle ? eleFrom : null,
    durationS: dur, avgKmh: dur ? dist / 1000 / (dur / 3600) : null, maxKmh: dur && vmax > 0 ? vmax * 3.6 : null,
    start: track.start,
  };
}

const n0 = (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const n1 = (v) => (Math.round(v * 10) / 10).toFixed(1).replace('.', ',');

export function fmtDuration(s) {
  const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60);
  return h ? `${h}:${String(m === 60 ? 0 : m).padStart(2, '0')} h` : `${m} min`;
}

export function fmtDate(ms) {
  const d = new Date(ms);
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}

/**
 * Zeilen für die Rückseite nach Auswahl show = { dist, elev, time, date } und
 * Angaben info = { name, date } (Tourname und Datum, selbst eingetragen oder aus der Datei).
 */
export function statLines(st, show, info = {}) {
  const L = [];
  const title = [show.date && info.name, show.date && (info.date || (st.start ? fmtDate(st.start) : ''))].filter(Boolean).join(' · ');
  if (title) L.push(title);
  const a = [];
  if (show.dist) a.push(`Strecke ${st.distKm < 100 ? n1(st.distKm) : n0(st.distKm)} km`);
  if (show.time && st.durationS) a.push(`Dauer ${fmtDuration(st.durationS)}`);
  if (a.length) L.push(a.join(' · '));
  const b = [];
  if (show.elev && st.up != null) b.push(`bergauf ${n0(st.up)} m`, `bergab ${n0(st.down)} m`, `höchster Punkt ${n0(st.maxEle)} m`);
  if (b.length) L.push(b.join(' · '));
  const c = [];
  if (show.time && st.avgKmh) c.push(`Ø ${n1(st.avgKmh)} km/h`);
  if (show.time && st.maxKmh) c.push(`max. ${n1(st.maxKmh)} km/h`);
  if (c.length) L.push(c.join(' · '));
  return L;
}
