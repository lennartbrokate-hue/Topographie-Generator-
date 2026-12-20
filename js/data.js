// data.js – Datenabruf im Browser: Höhendaten (Terrain Tiles), Gewässer aus OpenStreetMap
// (Overpass) bis 60 km Kartenbreite, darüber aus Natural Earth; Gipfel und Orte aus OpenStreetMap
// bzw. Natural Earth. Alle Punkte als [lon, lat].

const D2R = Math.PI / 180;
export const TERRAIN_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const NE_URLS = [
  'https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@v5.1.2/geojson/{name}.geojson',
  'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/{name}.geojson',
];
export const OVERPASS_SERVERS = [
  { url: 'https://overpass-api.de/api/interpreter', name: 'overpass-api.de' },
  { url: 'https://overpass.kumi.systems/api/interpreter', name: 'kumi.systems' },
  { url: 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', name: 'mail.ru' },
];

const noop = () => {};

export function sleep(ms, signal) {
  return new Promise((res, rej) => {
    const t = setTimeout(res, ms);
    if (signal) signal.addEventListener('abort', () => { clearTimeout(t); rej(new DOMException('Abgebrochen', 'AbortError')); }, { once: true });
  });
}

// ---------------------------------------------------------------------------
// Suche (Nominatim, ersatzweise Photon)
// ---------------------------------------------------------------------------
export function parseCoords(q) {
  const m = String(q).match(/^\s*(-?\d+(?:[.,]\d+)?)\s*[,; ]\s*(-?\d+(?:[.,]\d+)?)\s*$/);
  if (!m) return null;
  const lat = parseFloat(m[1].replace(',', '.')), lon = parseFloat(m[2].replace(',', '.'));
  return Math.abs(lat) <= 85 && Math.abs(lon) <= 180 ? { lat, lon } : null;
}

/** Ergebnis: [{ lat, lon, name, short, bbox: [s, w, n, e] | null }] */
export async function searchPlaces(q) {
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&accept-language=de&q=${encodeURIComponent(q)}`, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    return j.map((x) => ({ lat: +x.lat, lon: +x.lon, name: x.display_name, short: x.name || x.display_name.split(',')[0], bbox: x.boundingbox ? [+x.boundingbox[0], +x.boundingbox[2], +x.boundingbox[1], +x.boundingbox[3]] : null }));
  } catch (e) {
    const r = await fetch(`https://photon.komoot.io/api/?limit=8&lang=de&q=${encodeURIComponent(q)}`);
    const j = await r.json();
    return (j.features || []).map((f) => {
      const pr = f.properties || {};
      const ext = pr.extent; // [w, n, e, s]
      return { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], name: [pr.name, pr.state, pr.country].filter(Boolean).join(', '), short: pr.name || '', bbox: ext ? [ext[3], ext[0], ext[1], ext[2]] : null };
    });
  }
}

// ---------------------------------------------------------------------------
// Höhendaten: Terrain Tiles (Terrarium-PNG, AWS Open Data)
// ---------------------------------------------------------------------------
const lonPx = (lon, z) => ((lon + 180) / 360) * 256 * 2 ** z;
const latPx = (lat, z) => {
  const s = Math.sin(Math.max(-85.05, Math.min(85.05, lat)) * D2R);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 256 * 2 ** z;
};

/** Zoomstufe: Pixel höchstens so groß wie eine Rasterzelle im Gelände, höchstens maxTiles Kacheln. */
export function chooseZoom(bbox, cellM, maxTiles = 64) {
  const lat = (bbox[0] + bbox[2]) / 2;
  let z = Math.ceil(Math.log2((2 * Math.PI * 6378137 * Math.cos(lat * D2R)) / (256 * Math.max(1, cellM))));
  z = Math.max(1, Math.min(14, z));
  while (z > 1 && tileCount(bbox, z) > maxTiles) z--;
  return z;
}

function tileRange(bbox, z) {
  const n = 2 ** z;
  const x0 = Math.floor(lonPx(bbox[1], z) / 256), x1 = Math.floor(lonPx(bbox[3], z) / 256);
  const y0 = Math.max(0, Math.floor(latPx(bbox[2], z) / 256)), y1 = Math.min(n - 1, Math.floor(latPx(bbox[0], z) / 256));
  return { x0, x1, y0, y1, n };
}

function tileCount(bbox, z) {
  const t = tileRange(bbox, z);
  return (t.x1 - t.x0 + 1) * (t.y1 - t.y0 + 1);
}

async function loadTile(url, signal) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const r = await fetch(url, { signal, mode: 'cors' });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const bmp = await createImageBitmap(await r.blob());
      const cv = new OffscreenCanvas(bmp.width, bmp.height);
      const cx = cv.getContext('2d', { willReadFrequently: true });
      cx.drawImage(bmp, 0, 0);
      return cx.getImageData(0, 0, bmp.width, bmp.height).data;
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      if (attempt === 2) throw e;
      await sleep(800 * (attempt + 1), signal);
    }
  }
  return null;
}

/** Höhenraster laden: { kind: 'tiles', z, tx0, ty0, w, h, data: Float32Array (m, NaN = keine Daten), … } */
export async function fetchDem(bbox, cellM, { signal, onProgress = noop } = {}) {
  const z = chooseZoom(bbox, cellM);
  const t = tileRange(bbox, z);
  const nxT = t.x1 - t.x0 + 1, nyT = t.y1 - t.y0 + 1;
  const w = nxT * 256, h = nyT * 256;
  const data = new Float32Array(w * h).fill(NaN);
  const jobs = [];
  for (let ty = t.y0; ty <= t.y1; ty++) for (let tx = t.x0; tx <= t.x1; tx++) jobs.push([tx, ty]);
  let done = 0, failed = 0;
  const worker = async () => {
    while (jobs.length) {
      const [tx, ty] = jobs.shift();
      const xw = ((tx % t.n) + t.n) % t.n;
      let px = null;
      try {
        px = await loadTile(TERRAIN_URL.replace('{z}', z).replace('{x}', xw).replace('{y}', ty), signal);
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        failed++;
      }
      if (px) {
        const ox = (tx - t.x0) * 256, oy = (ty - t.y0) * 256;
        for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
          const q = (j * 256 + i) * 4;
          data[(oy + j) * w + ox + i] = px[q] * 256 + px[q + 1] + px[q + 2] / 256 - 32768;
        }
      }
      done++;
      onProgress(done / (nxT * nyT));
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  if (failed === nxT * nyT) throw new Error('Höhendaten nicht erreichbar (Terrain Tiles). Bitte Internetverbindung prüfen und später erneut versuchen.');
  return { kind: 'tiles', z, tx0: t.x0, ty0: t.y0, w, h, data, tiles: nxT * nyT, failed, bbox, source: 'terrain-tiles', credits: [null] };
}

// ---------------------------------------------------------------------------
// Gewässer aus OpenStreetMap (Overpass)
// ---------------------------------------------------------------------------
/** Abfrage: Seen ab einem Mindestumfang, breite Flüsse als Fläche, Flüsse, Kanäle, Küste. */
export function buildQuery(bbox, minPerimM, opt = {}) {
  const b = `${bbox[0].toFixed(5)},${bbox[1].toFixed(5)},${bbox[2].toFixed(5)},${bbox[3].toFixed(5)}`;
  const L = Math.round(minPerimM);
  const lines = [
    `way["natural"="water"](if: length() > ${L})(${b});`,
    `relation["natural"="water"](${b});`,
    `way["waterway"="riverbank"](if: length() > ${L})(${b});`,
    `relation["waterway"="riverbank"](${b});`,
    `way["waterway"~"^(river|canal)$"](${b});`,
    `way["natural"="coastline"](${b});`,
  ];
  if (opt.streams) lines.push(`way["waterway"="stream"](if: length() > ${Math.round(minPerimM * 2)})(${b});`);
  return `[out:json][timeout:120][maxsize:400000000];\n(\n  ${lines.join('\n  ')}\n);\nout geom qt;`;
}

function overpassError(text) {
  const plain = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const m = plain.match(/Error\s*:\s*(.{0,140})/i);
  return m ? m[1].trim() : 'Antwort ist kein JSON';
}

export async function fetchOverpass(query, { signal, busy = noop, what = 'Gewässer' } = {}) {
  let errors = [];
  for (let round = 0; round < 3; round++) {
    if (round > 0) {
      for (let sec = 8 * round; sec > 0; sec--) {
        busy(`Die Kartenserver sind ausgelastet – neuer Versuch in ${sec} s …`);
        await sleep(1000, signal);
      }
    }
    errors = [];
    for (const srv of OVERPASS_SERVERS) {
      try {
        busy(`${what} laden (${srv.name}) …`);
        const r = await fetch(srv.url, { method: 'POST', body: 'data=' + encodeURIComponent(query), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal });
        if (!r.ok) throw new Error(`antwortet mit ${r.status}${r.status === 429 ? ' (zu viele Anfragen)' : r.status >= 502 ? ' (ausgelastet)' : ''}`);
        const text = await r.text();
        if (!text.trim().startsWith('{')) throw new Error(overpassError(text));
        const j = JSON.parse(text);
        if (j.remark && /error|timed out|out of memory/i.test(j.remark)) throw new Error(j.remark);
        return { json: j, server: srv.name, bytes: text.length };
      } catch (e) {
        if (e.name === 'AbortError') throw e;
        errors.push(`${srv.name}: ${e.message}`);
      }
    }
  }
  throw new Error(`${what} konnten nicht geladen werden (${errors.join('; ')}). Bitte in ein paar Minuten noch einmal versuchen.`);
}

const keyOf = (p) => p[0].toFixed(7) + ',' + p[1].toFixed(7);

/** Wegstücke (je [lon, lat]-Liste) zu geschlossenen Ringen verbinden. */
export function assembleRings(segs) {
  const rings = [];
  const open = [];
  for (const s of segs) {
    if (s.length < 2) continue;
    if (keyOf(s[0]) === keyOf(s[s.length - 1])) { if (s.length >= 4) rings.push(s.slice(0, -1)); }
    else open.push(s.slice());
  }
  let guard = 0;
  while (open.length && guard++ < 100000) {
    let cur = open.shift();
    let changed = true;
    while (changed && keyOf(cur[0]) !== keyOf(cur[cur.length - 1])) {
      changed = false;
      const end = keyOf(cur[cur.length - 1]), start = keyOf(cur[0]);
      for (let i = 0; i < open.length; i++) {
        const o = open[i], a = keyOf(o[0]), b = keyOf(o[o.length - 1]);
        if (a === end) cur = cur.concat(o.slice(1));
        else if (b === end) cur = cur.concat(o.slice(0, -1).reverse());
        else if (b === start) cur = o.concat(cur.slice(1));
        else if (a === start) cur = o.slice().reverse().concat(cur.slice(1));
        else continue;
        open.splice(i, 1);
        changed = true;
        break;
      }
    }
    if (keyOf(cur[0]) === keyOf(cur[cur.length - 1]) && cur.length >= 4) rings.push(cur.slice(0, -1));
  }
  return rings;
}

const geomPts = (g) => (g || []).filter(Boolean).map((p) => [p.lon, p.lat]);

/** Overpass-JSON -> Gewässer { lakes: [{ rings, river, name }], rivers: [{ pts, w }], coast: [{ nodes, pts }] } */
export function parseWater(j) {
  const lakes = [], rivers = [], coast = [];
  for (const el of j.elements || []) {
    const t = el.tags || {};
    if (el.type === 'way') {
      const pts = geomPts(el.geometry);
      if (pts.length < 2) continue;
      if (t.natural === 'coastline') { coast.push({ nodes: el.nodes || null, pts }); continue; }
      if (t.natural === 'water' || t.waterway === 'riverbank') {
        if (keyOf(pts[0]) !== keyOf(pts[pts.length - 1]) || pts.length < 4) continue;
        const isRiver = t.waterway === 'riverbank' || ['river', 'canal', 'stream', 'oxbow'].includes(t.water);
        if (['wastewater', 'basin', 'pond', 'reflecting_pool', 'swimming_pool', 'fountain'].includes(t.water) && !t.name) continue;
        lakes.push({ rings: [pts.slice(0, -1)], river: isRiver, name: t.name || '' });
        continue;
      }
      if (t.waterway === 'river') rivers.push({ pts, w: 1.0, name: t.name || '' });
      else if (t.waterway === 'canal') rivers.push({ pts, w: 0.8, name: t.name || '' });
      else if (t.waterway === 'stream') rivers.push({ pts, w: 0.6, name: t.name || '' });
    } else if (el.type === 'relation') {
      const outer = [], inner = [];
      for (const m of el.members || []) {
        if (m.type !== 'way' || !m.geometry) continue;
        (m.role === 'inner' ? inner : outer).push(geomPts(m.geometry));
      }
      const ro = assembleRings(outer), ri = assembleRings(inner);
      if (!ro.length) continue;
      const isRiver = t.waterway === 'riverbank' || ['river', 'canal', 'stream', 'oxbow'].includes(t.water);
      lakes.push({ rings: [...ro, ...ri], river: isRiver, name: t.name || '' });
    }
  }
  return { lakes, rivers, coast };
}

// ---------------------------------------------------------------------------
// Gewässer aus Natural Earth (gemeinfrei) für große Karten
// ---------------------------------------------------------------------------
const neCache = new Map();

async function loadNE(name, { signal, busy = noop } = {}) {
  if (neCache.has(name)) return neCache.get(name);
  let lastErr = null;
  for (const tpl of NE_URLS) {
    try {
      busy(`Natural Earth laden (${name}) …`);
      const r = await fetch(tpl.replace('{name}', name), { signal });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      neCache.set(name, j);
      return j;
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      lastErr = e;
    }
  }
  throw new Error(`Natural Earth (${name}) nicht erreichbar: ${lastErr && lastErr.message}`);
}

function featBox(geom) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  const walk = (x) => {
    if (typeof x[0] === 'number') { if (x[0] < a) a = x[0]; if (x[0] > c) c = x[0]; if (x[1] < b) b = x[1]; if (x[1] > d) d = x[1]; return; }
    for (const y of x) walk(y);
  };
  walk(geom.coordinates);
  return [a, b, c, d];
}

/** Gleichwertige Web-Kartenzoomstufe einer Karte (für die Auswahl der Natural-Earth-Flüsse). */
export function equivZoom(lat, groundWidth) {
  return Math.log2((40075016 * Math.cos(lat * D2R)) / groundWidth) + 1;
}

/** Natural-Earth-Gewässer im Bereich bbox [s, w, n, e]. res: 'ne10' | 'ne50'. */
export async function fetchNaturalEarth(bbox, res, lat, groundWidth, opt = {}) {
  const sfx = res === 'ne10' ? '10m' : '50m';
  const padLon = (bbox[3] - bbox[1]) * 0.1, padLat = (bbox[2] - bbox[0]) * 0.1;
  const B = [bbox[1] - padLon, bbox[0] - padLat, bbox[3] + padLon, bbox[2] + padLat]; // [w, s, e, n]
  const inB = (fb) => fb[0] <= B[2] && B[0] <= fb[2] && fb[1] <= B[3] && B[1] <= fb[3];
  const zEq = equivZoom(lat, groundWidth);
  const names = { land: `ne_${sfx}_land`, lakes: [`ne_${sfx}_lakes`], rivers: [`ne_${sfx}_rivers_lake_centerlines`] };
  const europe = B[0] < 45 && B[2] > -25 && B[1] < 72 && B[3] > 34;
  if (res === 'ne10' && europe) { names.lakes.push('ne_10m_lakes_europe'); names.rivers.push('ne_10m_rivers_europe'); }
  const out = { sea: null, lakes: [], rivers: [] };
  if (opt.sea !== false) {
    const land = await loadNE(names.land, opt);
    const polys = [];
    for (const f of land.features) {
      const g = f.geometry;
      if (!g || !inB(featBox(g))) continue;
      const list = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      for (const poly of list) if (inB(featBox({ coordinates: poly }))) polys.push(poly.map((r) => r.slice(0, -1)));
    }
    out.sea = { land: polys };
  }
  if (opt.lakes !== false) {
    for (const nm of names.lakes) {
      const j = await loadNE(nm, opt);
      for (const f of j.features) {
        const g = f.geometry, pr = f.properties || {};
        if (!g || !inB(featBox(g))) continue;
        if (pr.min_zoom != null && pr.min_zoom > zEq + 1.5) continue;
        const list = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
        for (const poly of list) out.lakes.push({ rings: poly.map((r) => r.slice(0, -1)), river: false, name: pr.name_de || pr.name || '' });
      }
    }
  }
  if (opt.rivers !== false) {
    for (const nm of names.rivers) {
      const j = await loadNE(nm, opt);
      for (const f of j.features) {
        const g = f.geometry, pr = f.properties || {};
        if (!g || !inB(featBox(g))) continue;
        const mz = pr.min_zoom != null ? pr.min_zoom : 6;
        if (mz > zEq + 0.5) continue;
        if (/Intermittent/i.test(pr.featurecla || '')) continue;
        const w = 1 + 0.15 * Math.max(0, Math.min(4, zEq - mz));
        const list = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
        for (const line of list) if (line.length >= 2) out.rivers.push({ pts: line, w, name: pr.name_de || pr.name || '' });
      }
    }
  }
  return out;
}

/** Mindestumfang für Seen aus OSM: Seen unter etwa 1,5 mm im Modell entfallen ohnehin. */
export function minPerimeter(scale) {
  return (4 * 1.5) / scale;
}

// ---------------------------------------------------------------------------
// Gipfel und Orte
// ---------------------------------------------------------------------------
export const PEAKS_OSM_MAX_M = 120000; // darüber Gipfel aus Natural Earth
export const PLACES_OSM_MAX_M = 250000; // darüber Orte aus Natural Earth
const VILLAGES_MAX_M = 25000; // Dörfer nur bei kleinen Ausschnitten
const PLACE_POP = { city: 100000, town: 10000, village: 1000 };

/** Höhe aus einem OSM-ele-Wert („1141“, „1141 m“, „1.141,2“ …). */
export function parseEle(v) {
  if (v == null) return NaN;
  let t = String(v).trim().replace(/\s*m$/i, '');
  if (/^\d{1,2}\.\d{3}(,\d+)?$/.test(t)) t = t.replace('.', '');
  const x = parseFloat(t.replace(',', '.'));
  return Number.isFinite(x) && x > -500 && x < 9000 ? x : NaN;
}

/** Gipfel und Orte im Bereich bbox [s, w, n, e]: { source, peaks:[{lat,lon,name,ele}], places:[{lat,lon,name,pop}] } */
export async function fetchPois(bbox, groundWidth, opt = {}) {
  const out = { source: null, peaks: [], places: [], sources: [] };
  const osmPeaks = opt.peaks && groundWidth <= PEAKS_OSM_MAX_M;
  const osmPlaces = opt.places && groundWidth <= PLACES_OSM_MAX_M;
  if (osmPeaks || osmPlaces) {
    const b = bbox.map((v) => v.toFixed(5)).join(',');
    const lines = [];
    if (osmPeaks) lines.push(`node["natural"~"^(peak|volcano)$"]["name"](${b});`);
    if (osmPlaces) lines.push(`node["place"~"^(city|town${groundWidth <= VILLAGES_MAX_M ? '|village' : ''})$"]["name"](${b});`);
    const q = `[out:json][timeout:60][maxsize:100000000];\n(\n  ${lines.join('\n  ')}\n);\nout qt;`;
    const { json } = await fetchOverpass(q, { ...opt, what: 'Gipfel und Orte' });
    for (const el of json.elements || []) {
      const t = el.tags || {};
      const name = t['name:de'] || t.name;
      if (!name || !Number.isFinite(el.lat)) continue;
      if (t.natural) out.peaks.push({ lat: el.lat, lon: el.lon, name, ele: parseEle(t.ele) });
      else if (t.place) {
        const pop = parseInt(String(t.population || '').replace(/[^0-9]/g, ''), 10);
        out.places.push({ lat: el.lat, lon: el.lon, name, pop: Number.isFinite(pop) && pop > 0 ? pop : PLACE_POP[t.place] || 500, kind: t.place });
      }
    }
    out.sources.push('osm');
  }
  const [s, w, n, e] = bbox;
  const inB = (lat, lon) => lat >= s && lat <= n && lon >= w && lon <= e;
  if (opt.peaks && !osmPeaks) {
    const j = await loadNE('ne_10m_geography_regions_elevation_points', opt);
    for (const f of j.features) {
      const pr = f.properties || {}, c = f.geometry && f.geometry.coordinates;
      if (!c || !inB(c[1], c[0]) || pr.featurecla !== 'mountain') continue;
      const name = pr.name_de || pr.name;
      if (name) out.peaks.push({ lat: c[1], lon: c[0], name, ele: +pr.elevation || NaN });
    }
    out.sources.push('ne');
  }
  if (opt.places && !osmPlaces) {
    const j = await loadNE('ne_50m_populated_places', opt);
    for (const f of j.features) {
      const pr = f.properties || {}, c = f.geometry && f.geometry.coordinates;
      if (!c || !inB(c[1], c[0])) continue;
      const name = pr.NAME_DE || pr.NAME;
      if (name) out.places.push({ lat: c[1], lon: c[0], name, pop: +pr.POP_MAX || 0 });
    }
    out.sources.push('ne');
  }
  out.source = out.sources.includes('osm') ? 'osm' : 'ne';
  return out;
}

// ---------------------------------------------------------------------------
// Skilifte und Seilbahnen (OpenStreetMap, aerialway)
// ---------------------------------------------------------------------------
export const LIFTS_MAX_M = 60000; // darüber sind Lifte kürzer als ein paar Millimeter
const LIFT_KINDS = ['cable_car', 'gondola', 'mixed_lift', 'chair_lift', 'drag_lift', 't-bar', 'j-bar', 'platter', 'rope_tow'];
const DRAG_KINDS = new Set(['drag_lift', 't-bar', 'j-bar', 'platter', 'rope_tow']);

/** Lifte im Bereich bbox [s, w, n, e]: [{ pts: [[lon, lat], …], kind, drag, name }] */
export async function fetchLifts(bbox, opt = {}) {
  const b = bbox.map((v) => v.toFixed(5)).join(',');
  const q = `[out:json][timeout:60];\nway["aerialway"~"^(${LIFT_KINDS.join('|')})$"](${b});\nout geom;`;
  const { json } = await fetchOverpass(q, { ...opt, what: 'Skilifte' });
  const out = [];
  for (const el of json.elements || []) {
    if (el.type !== 'way' || !el.geometry || el.geometry.length < 2) continue;
    const t = el.tags || {};
    out.push({ pts: el.geometry.map((g) => [g.lon, g.lat]), kind: t.aerialway, drag: DRAG_KINDS.has(t.aerialway), name: t.name || '' });
  }
  return out;
}
