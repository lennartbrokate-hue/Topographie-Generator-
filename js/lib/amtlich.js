// amtlich.js – amtliche Geländemodelle aus dem Laserscan für kleine Ausschnitte (läuft im Browser).
// Übernommen aus dem Generator 3D-Shop (Stadtkarte, laserdata.js, Stand 12.12.2026): nur der
// Gelände-Teil (ohne 3D-Gebäude), dazu der Abtaster aus terrain.js mit Lückenbehandlung.
// Alle Quellen erlauben Abrufe aus dem Browser (CORS) und dürfen mit Quellenvermerk kommerziell
// genutzt werden (DATENQUELLEN.md). Lücken (Ausland, Meer) füllen die freien Terrain Tiles.
//
// Höhenmodelle (DEM) für den Rechenprozess:
//   { kind: 'tiles', z, tx0, ty0, w, h, data }   Web-Mercator-Kacheln (auch Terrain Tiles)
//   { kind: 'grid', epsg, x0, y1, dx, dy, nx, ny, data }   Raster im Landeskoordinatensystem
//   { kind: 'stack', layers: [DEM …] }   erste gültige Höhe gewinnt
import { projector } from './geodesy.js';
import { readGeoTiff } from './tiff.js';

const YEAR = new Date().getFullYear();
const D2R = Math.PI / 180;

// Quellenkatalog. area: grobe Umgebung [süd, west, nord, ost]; ob es dort wirklich Daten gibt,
// zeigt erst der Abruf.
export const TERRAIN_SOURCES = [
  {
    id: 'basemap-de-dgm5', kind: 'rgbtiles', country: 'Deutschland', flag: 'DE', res: 5,
    label: 'Digitales Geländemodell DGM5 aus dem Laserscan (basemap.de)',
    area: [47.2, 5.8, 55.1, 15.1],
    url: 'https://sg.geodatenzentrum.de/gdz_basemapde_3d_gelaende/dgm5_rgb_tiles/{z}/{x}/{y}.png',
    encoding: 'mapbox', tileSize: 512, maxZoom: 15,
    zeroNodata: true, // außerhalb Deutschlands liefert der Dienst Kacheln mit 0 m statt „keine Daten“
    credit: `© GeoBasis-DE / BKG ${YEAR} (Daten verändert), CC BY 4.0`,
    license: 'CC BY 4.0 (basemap.de, BKG und Vermessungsverwaltungen der Länder)',
  },
  {
    id: 'ahn', kind: 'wcs2', country: 'Niederlande', flag: 'NL', res: 0.5,
    label: 'AHN Geländemodell 0,5 m (Rijkswaterstaat, PDOK)',
    area: [50.73, 3.3, 53.6, 7.25],
    url: 'https://service.pdok.nl/rws/ahn/wcs/v1_0', coverage: 'dtm_05m', epsg: 28992, axes: ['x', 'y'],
    credit: '© AHN (Rijkswaterstaat), CC0',
    license: 'CC0 (Actueel Hoogtebestand Nederland)',
  },
  {
    id: 'swissalti3d', kind: 'stac-cog', country: 'Schweiz', flag: 'CH', res: 2,
    label: 'swissALTI3D Geländemodell 2 m (swisstopo)',
    area: [45.8, 5.9, 47.85, 10.55],
    url: 'https://data.geo.admin.ch/api/stac/v0.9/collections/ch.swisstopo.swissalti3d/items', epsg: 2056, gsd: 2,
    credit: `© swisstopo ${YEAR} (swissALTI3D)`,
    license: 'freie Geodaten des Bundes (OGD), Quellenangabe Pflicht',
  },
  {
    id: 'rgealti', kind: 'wms-bil', country: 'Frankreich', flag: 'FR', res: 1,
    label: 'RGE ALTI® Geländemodell 1 m (IGN)',
    area: [41.3, -5.2, 51.15, 9.6],
    url: 'https://data.geopf.fr/wms-r', layer: 'ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES',
    credit: `© IGN ${YEAR} (RGE ALTI®), Licence Ouverte 2.0`,
    license: 'Licence Ouverte / Open Licence 2.0 (Etalab)',
  },
  {
    id: 'cnig-mdt05', kind: 'wcs2', country: 'Spanien', flag: 'ES', res: 5,
    label: 'MDT05 Geländemodell aus dem Laserscan (IGN España)',
    area: [35.9, -9.4, 43.8, 4.4], // Festland und Balearen (Kanaren: andere Projektion, dort Terrain Tiles)
    url: 'https://servicios.idee.es/wcs-inspire/mdt', coverage: 'Elevacion25830_5', epsg: 25830, axes: ['x', 'y'],
    credit: 'MDT05 © Instituto Geográfico Nacional (scne.es), CC BY 4.0',
    license: 'CC BY 4.0 (IGN España, CNIG, scne.es)',
  },
  {
    id: 'cuzk-dmr5g', kind: 'arcgis-image', country: 'Tschechien', flag: 'CZ', res: 2,
    label: 'DMR 5G Geländemodell aus dem Laserscan (ČÚZK)',
    area: [48.5, 12.05, 51.06, 18.87],
    url: 'https://ags.cuzk.gov.cz/arcgis2/rest/services/dmr5g/ImageServer/exportImage',
    credit: `© ČÚZK ${YEAR} (DMR 5G), CC BY 4.0`,
    license: 'CC BY 4.0 (Český úřad zeměměřický a katastrální)',
  },
  {
    id: 'usgs-3dep', kind: 'arcgis-image', country: 'USA', flag: 'US', res: 1, slow: true,
    label: '3DEP Geländemodell aus dem Laserscan (USGS)',
    area: [18.5, -179.5, 71.5, -66.5],
    url: 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage',
    credit: 'Höhen: USGS 3DEP (gemeinfrei)',
    license: 'gemeinfrei (U.S. Geological Survey)',
  },
  {
    id: 'gsi-dem5a', kind: 'rgbtiles', country: 'Japan', flag: 'JP', res: 5,
    label: 'Geländemodell 5 m aus dem Laserscan (GSI Japan)',
    area: [24, 122.9, 45.6, 146],
    url: 'https://cyberjapandata.gsi.go.jp/xyz/dem5a_png/{z}/{x}/{y}.png',
    encoding: 'gsi', tileSize: 256, maxZoom: 15,
    credit: 'Höhen: Geospatial Information Authority of Japan (GSI)',
    license: 'GSI-Nutzungsbedingungen (Quellenangabe), kompatibel mit CC BY 4.0',
  },
];

const overlaps = (a, b) => !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);

/** Geländequellen, deren Gebiet den Ausschnitt [s, w, n, e] berührt (vor der genauen Prüfung). */
export function candidates(bbox) {
  return TERRAIN_SOURCES.filter((s) => overlaps(s.area, bbox));
}

const memo = new Map(); // URL -> Promise (JSON-Dateien und kleine Abfragen)

function abortable(signal) {
  if (signal && signal.aborted) throw new DOMException('Abgebrochen', 'AbortError');
}

async function fetchOk(url, { signal, timeout = 60000, init } = {}) {
  abortable(signal);
  const ctl = new AbortController();
  const onAbort = () => ctl.abort();
  if (signal) signal.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => ctl.abort(), timeout);
  try {
    const r = await fetch(url, { ...(init || {}), signal: ctl.signal, mode: 'cors' });
    if (!r.ok) {
      const err = new Error(`${new URL(url).host} antwortet mit ${r.status}`);
      err.status = r.status;
      throw err;
    }
    return r;
  } catch (e) {
    if (signal && signal.aborted) throw new DOMException('Abgebrochen', 'AbortError');
    if (e.name === 'AbortError') throw new Error(`${new URL(url).host} antwortet nicht (Zeitüberschreitung)`);
    throw e;
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

export function getJson(url, ctx = {}) {
  if (!memo.has(url)) {
    const p = (async () => {
      const r = await fetchOk(url, ctx);
      const j = JSON.parse(await r.text()); // manche Server melden binary/octet-stream
      return j;
    })();
    p.catch(() => memo.delete(url));
    memo.set(url, p);
  }
  return memo.get(url);
}

async function getBuffer(url, ctx = {}) {
  const r = await fetchOk(url, ctx);
  const len = +r.headers.get('content-length') || 0;
  if (!r.body || !ctx.onBytes) {
    const b = await r.arrayBuffer();
    if (ctx.onBytes) ctx.onBytes(b.byteLength, len);
    return b;
  }
  const reader = r.body.getReader();
  const chunks = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    got += value.length;
    ctx.onBytes(value.length, len);
  }
  const out = new Uint8Array(got);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out.buffer;
}

/** Aufgaben mit begrenzter Parallelität abarbeiten. */
async function pool(items, n, fn) {
  const out = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, run));
  return out;
}

const yieldUi = () => new Promise((r) => setTimeout(r, 0));

function expand(b, m) {
  const dLat = m / 111000, dLon = m / (111000 * Math.cos(((b[0] + b[2]) / 2) * D2R));
  return [b[0] - dLat, b[1] - dLon, b[2] + dLat, b[3] + dLon];
}

const lon2tile = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const lat2tile = (lat, z) => { const r = lat * D2R; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z; };

/** Bild (PNG) zu RGBA-Pixeln (Browser: createImageBitmap + Canvas; Tests: ctx.decodePng). */
async function rgba(buf, ctx) {
  if (ctx.decodePng) return ctx.decodePng(buf);
  const bmp = await createImageBitmap(new Blob([buf]), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const cv = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(bmp.width, bmp.height) : Object.assign(document.createElement('canvas'), { width: bmp.width, height: bmp.height });
  const c2 = cv.getContext('2d', { willReadFrequently: true });
  c2.drawImage(bmp, 0, 0);
  return { w: bmp.width, h: bmp.height, data: c2.getImageData(0, 0, bmp.width, bmp.height).data };
}

function decodePixel(enc, R, G, B, A) {
  if (enc === 'mapbox') {
    if (A === 0) return NaN;
    const v = -10000 + (R * 65536 + G * 256 + B) * 0.1;
    return v <= -9999 ? NaN : v;
  }
  if (enc === 'terrarium') return R * 256 + G + B / 256 - 32768;
  if (enc === 'gsi') {
    if (A === 0) return NaN;
    const x = R * 65536 + G * 256 + B;
    if (x === 8388608) return NaN;
    return x < 8388608 ? x * 0.01 : (x - 16777216) * 0.01;
  }
  return NaN;
}

/** Zoomstufe so, dass ein Pixel etwa so groß ist wie die Rasterweite des Geländes im Modell. */
function pickZoom(src, bbox, cellM) {
  const lat = (bbox[0] + bbox[2]) / 2;
  const target = Math.max(src.res || 1, cellM / 1.5);
  const scale = src.tileSize / 256;
  let z = Math.round(Math.log2((156543.03 * Math.cos(lat * D2R)) / scale / target));
  z = Math.max(8, Math.min(src.maxZoom, z));
  // höchstens 36 Kacheln
  for (; z > 8; z--) {
    const nx = Math.floor(lon2tile(bbox[3], z)) - Math.floor(lon2tile(bbox[1], z)) + 1;
    const ny = Math.floor(lat2tile(bbox[0], z)) - Math.floor(lat2tile(bbox[2], z)) + 1;
    if (nx * ny <= 36) break;
  }
  return z;
}

async function loadRgbTiles(src, bbox, cellM, ctx) {
  const z = pickZoom(src, bbox, cellM);
  const tx0 = Math.floor(lon2tile(bbox[1], z)), tx1 = Math.floor(lon2tile(bbox[3], z));
  const ty0 = Math.floor(lat2tile(bbox[2], z)), ty1 = Math.floor(lat2tile(bbox[0], z));
  const TS = src.tileSize, nx = tx1 - tx0 + 1, ny = ty1 - ty0 + 1;
  const w = nx * TS, h = ny * TS;
  const data = new Float32Array(w * h).fill(NaN);
  const jobs = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) jobs.push([tx, ty]);
  let done = 0, missing = 0;
  await pool(jobs, 6, async ([tx, ty]) => {
    let buf;
    try {
      buf = await getBuffer(src.url.replace('{z}', z).replace('{x}', tx).replace('{y}', ty), ctx);
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      if (e.status === 404 || e.status === 204) { missing++; return; } // keine Daten (z. B. Ausland)
      throw e;
    }
    const img = await rgba(buf, ctx);
    if (img.w !== TS || img.h !== TS) { missing++; return; } // unerwartetes Bild (z. B. Platzhalter): wie fehlend
    const ox = (tx - tx0) * TS, oy = (ty - ty0) * TS;
    for (let y = 0; y < img.h && y < TS; y++) for (let x = 0; x < img.w && x < TS; x++) {
      const i = (y * img.w + x) * 4;
      const R = img.data[i], Gc = img.data[i + 1], B = img.data[i + 2];
      data[(oy + y) * w + ox + x] = src.zeroNodata && R * 65536 + Gc * 256 + B === 100000 ? NaN : decodePixel(src.encoding, R, Gc, B, img.data[i + 3]);
    }
    done++;
    if (ctx.onProgress) ctx.onProgress(`Gelände (${src.country}) laden … ${Math.round((done / jobs.length) * 100)} %`, 0.2 + 0.1 * (done / jobs.length));
  });
  // Am Rand der Daten mischt der Dienst echte Höhen mit der 0-m-Füllung: zwei Pixel daneben verwerfen
  if (src.zeroNodata) erodeData(data, w, h, 2);
  // Kacheln mit 512 Pixeln entsprechen 256er-Kacheln eine Zoomstufe tiefer (Format von fetchDem)
  const f = TS / 256;
  return { kind: 'tiles', z: z + Math.log2(f), tx0: tx0 * f, ty0: ty0 * f, w, h, data, bbox, missingTiles: missing };
}

/** Gültige Werte im Abstand r (Pixel) von einer Lücke ebenfalls verwerfen. */
function erodeData(data, w, h, r) {
  const gap = new Uint8Array(w * h);
  for (let i = 0; i < gap.length; i++) if (!Number.isFinite(data[i])) gap[i] = 1;
  // waagerecht und senkrecht ausdehnen (Quadrat 2r+1)
  const tmp = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let g = 0;
    for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r) && !g; k++) g = gap[y * w + k];
    tmp[y * w + x] = g;
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!Number.isFinite(data[y * w + x])) continue;
    let g = 0;
    for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r) && !g; k++) g = tmp[k * w + x];
    if (g) data[y * w + x] = NaN;
  }
}

function projBox(epsg, bbox) {
  const fwd = projector(epsg);
  const pts = [];
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) pts.push(fwd(bbox[0] + ((bbox[2] - bbox[0]) * i) / 4, bbox[1] + ((bbox[3] - bbox[1]) * j) / 4));
  return [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))];
}

function gridFromTiff(t, epsg) {
  return { kind: 'grid', epsg: t.epsg || epsg, x0: t.x0, y1: t.y1, dx: t.dx, dy: t.dy, nx: t.width, ny: t.height, data: t.data };
}

/** WCS 2.0 GetCoverage (GeoTIFF) im Landeskoordinatensystem. */
async function loadWcs2(src, bbox, cellM, ctx) {
  const [x0, y0, x1, y1] = projBox(src.epsg, bbox);
  const res = Math.max(src.res, cellM / 1.5);
  let sx = Math.ceil((x1 - x0) / res), sy = Math.ceil((y1 - y0) / res);
  const k = Math.max(1, Math.max(sx, sy) / 2500);
  sx = Math.max(16, Math.round(sx / k)); sy = Math.max(16, Math.round(sy / k));
  const [ax, ay] = src.axes || ['x', 'y'];
  const url = `${src.url}?SERVICE=WCS&VERSION=2.0.1&REQUEST=GetCoverage&COVERAGEID=${src.coverage}&FORMAT=image/tiff`
    + `&SUBSET=${ax}(${x0.toFixed(2)},${x1.toFixed(2)})&SUBSET=${ay}(${y0.toFixed(2)},${y1.toFixed(2)})&SCALESIZE=${ax}(${sx}),${ay}(${sy})`;
  if (ctx.onProgress) ctx.onProgress(`Gelände (${src.country}) laden …`, 0.22);
  const buf = await getBuffer(url, { ...ctx, timeout: 90000 });
  return gridFromTiff(readGeoTiff(buf, { epsg: src.epsg }), src.epsg);
}

/** Schweiz: 1-km-Kacheln (Cloud-Optimized GeoTIFF) über die STAC-Suche, zu einem Raster zusammengesetzt. */
async function loadStacCog(src, bbox, cellM, ctx) {
  const url = `${src.url}?bbox=${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]}&limit=100`;
  const j = await getJson(url, ctx);
  const items = j.features || [];
  if (!items.length) return null;
  if (items.length > 64) throw new Error('Ausschnitt für swissALTI3D zu groß');
  // neueste Ausgabe je Kachel (gleiche Kachelnummer, verschiedene Jahre)
  const byTile = new Map();
  for (const it of items) {
    const m = it.id.match(/_(\d{4})_(\d+-\d+)$/);
    const key = m ? m[2] : it.id, yr = m ? +m[1] : 0;
    if (!byTile.has(key) || byTile.get(key).yr < yr) byTile.set(key, { it, yr });
  }
  const tiles = [];
  let done = 0;
  const list = [...byTile.values()];
  await pool(list, 4, async ({ it }) => {
    const a = Object.values(it.assets).find((x) => x['eo:gsd'] === src.gsd && /tiff/.test(x.type || '')) || Object.values(it.assets).find((x) => /\.tif$/.test(x.href));
    if (!a) return;
    const buf = await getBuffer(a.href, ctx);
    tiles.push(readGeoTiff(buf, { epsg: src.epsg }));
    done++;
    if (ctx.onProgress) ctx.onProgress(`Gelände (${src.country}) laden … ${done}/${list.length}`, 0.2 + 0.1 * (done / list.length));
  });
  if (!tiles.length) return null;
  const dx = tiles[0].dx, dy = tiles[0].dy;
  const X0 = Math.min(...tiles.map((t) => t.x0)), Y1 = Math.max(...tiles.map((t) => t.y1));
  const X1 = Math.max(...tiles.map((t) => t.x0 + t.width * t.dx)), Y0 = Math.min(...tiles.map((t) => t.y1 - t.height * t.dy));
  const nx = Math.round((X1 - X0) / dx), ny = Math.round((Y1 - Y0) / dy);
  const data = new Float32Array(nx * ny).fill(NaN);
  for (const t of tiles) {
    const ox = Math.round((t.x0 - X0) / dx), oy = Math.round((Y1 - t.y1) / dy);
    for (let y = 0; y < t.height; y++) data.set(t.data.subarray(y * t.width, (y + 1) * t.width), (oy + y) * nx + ox);
  }
  return { kind: 'grid', epsg: src.epsg, x0: X0, y1: Y1, dx, dy, nx, ny, data };
}

/** ArcGIS ImageServer exportImage in WGS84 (Tschechien, USA). */
async function loadArcgis(src, bbox, cellM, ctx) {
  const lat = (bbox[0] + bbox[2]) / 2;
  const wM = (bbox[3] - bbox[1]) * 111320 * Math.cos(lat * D2R), hM = (bbox[2] - bbox[0]) * 110574;
  const res = Math.max(src.res, cellM / 1.5);
  const k = Math.max(1, Math.max(wM, hM) / res / 2000);
  const sx = Math.max(16, Math.round(wM / res / k)), sy = Math.max(16, Math.round(hM / res / k));
  const url = `${src.url}?bbox=${bbox[1]},${bbox[0]},${bbox[3]},${bbox[2]}&bboxSR=4326&imageSR=4326&size=${sx},${sy}`
    + '&format=tiff&pixelType=F32&noDataInterpretation=esriNoDataMatchAny&interpolation=RSP_BilinearInterpolation&compression=None&f=image';
  if (ctx.onProgress) ctx.onProgress(`Gelände (${src.country}) laden …${src.slow ? ' (der Dienst braucht etwas)' : ''}`, 0.22);
  const buf = await getBuffer(url, { ...ctx, timeout: 120000 });
  const t = readGeoTiff(buf, { epsg: 4326 });
  // Die Antwort ist auf den angefragten Ausschnitt bezogen; Georeferenz sicherheitshalber aus der Anfrage
  return { kind: 'grid', epsg: 4326, x0: bbox[1], y1: bbox[2], dx: (bbox[3] - bbox[1]) / t.width, dy: (bbox[2] - bbox[0]) / t.height, nx: t.width, ny: t.height, data: t.data };
}

/** WMS mit Rohdaten (BIL, Float32) in WGS84 (Frankreich). */
async function loadWmsBil(src, bbox, cellM, ctx) {
  const lat = (bbox[0] + bbox[2]) / 2;
  const wM = (bbox[3] - bbox[1]) * 111320 * Math.cos(lat * D2R), hM = (bbox[2] - bbox[0]) * 110574;
  const res = Math.max(src.res, cellM / 1.5);
  const k = Math.max(1, Math.max(wM, hM) / res / 2000);
  const W = Math.max(16, Math.round(wM / res / k)), H = Math.max(16, Math.round(hM / res / k));
  const url = `${src.url}?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${src.layer}&STYLES=&CRS=EPSG:4326`
    + `&BBOX=${bbox[0]},${bbox[1]},${bbox[2]},${bbox[3]}&WIDTH=${W}&HEIGHT=${H}&FORMAT=image/x-bil;bits=32`;
  if (ctx.onProgress) ctx.onProgress(`Gelände (${src.country}) laden …`, 0.22);
  const buf = await getBuffer(url, { ...ctx, timeout: 90000 });
  if (buf.byteLength !== W * H * 4) throw new Error('unerwartete Antwort des Geländedienstes');
  const f = new Float32Array(buf.slice(0));
  for (let i = 0; i < f.length; i++) if (!(f[i] > -1000 && f[i] < 1e5)) f[i] = NaN;
  return { kind: 'grid', epsg: 4326, x0: bbox[1], y1: bbox[2], dx: (bbox[3] - bbox[1]) / W, dy: (bbox[2] - bbox[0]) / H, nx: W, ny: H, data: f };
}

const TERRAIN_LOADERS = { rgbtiles: loadRgbTiles, wcs2: loadWcs2, 'stac-cog': loadStacCog, 'arcgis-image': loadArcgis, 'wms-bil': loadWmsBil };

/**
 * Anteil gültiger Höhen eines Rasters im Ausschnitt (Stichprobe). Ein Raster mit überall genau
 * derselben Höhe gilt als leer: so liefern manche Dienste „keine Daten“ (z. B. 0 m außerhalb des Landes).
 */
export function coverage(dem, bbox, sampler) {
  let ok = 0, n = 0, lo = Infinity, hi = -Infinity;
  for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) {
    const v = sampler(bbox[0] + ((bbox[2] - bbox[0]) * i) / 20, bbox[1] + ((bbox[3] - bbox[1]) * j) / 20);
    n++;
    if (Number.isFinite(v)) { ok++; if (v < lo) lo = v; if (v > hi) hi = v; }
  }
  if (ok > 20 && hi - lo < 0.01) return 0;
  return ok / n;
}

/** Rasterweite eines geladenen Höhenmodells in m (ungefähr). */
function demCellM(dem, lat) {
  const c = Math.cos(lat * D2R);
  if (dem.kind === 'tiles') return (156543.03 * c) / 2 ** dem.z;
  if (dem.kind === 'grid') {
    if (dem.epsg === 4326 || dem.epsg === 4258 || dem.epsg === 4269) return Math.abs(dem.dx) * 111320 * c;
    if (dem.epsg === 3857) return Math.abs(dem.dx) * c;
    return Math.abs(dem.dx);
  }
  return 1;
}

/**
 * Lücken innerhalb einer Quelle füllen (Gebäude und Wasser im Geländemodell ohne Höhe, einzelne
 * fehlende Kacheln): von den Rändern her mit dem Mittel der Nachbarn, höchstens maxM weit.
 * Was weiter weg liegt (Ausland, offenes Meer), bleibt leer und kommt aus der nächsten Quelle.
 */
export function inpaint(data, nx, ny, rounds, blocked = null) {
  const N = nx * ny;
  const has = new Uint8Array(N), queued = new Uint8Array(N);
  let missing = 0;
  for (let q = 0; q < N; q++) { if (Number.isFinite(data[q])) has[q] = 1; else missing++; }
  if (blocked) for (let q = 0; q < N; q++) if (blocked[q]) queued[q] = 1; // nie füllen
  if (!missing || missing === N) return 0;
  let front = [];
  const near = (q) => {
    const i = q % nx;
    return (i > 0 && has[q - 1]) || (i < nx - 1 && has[q + 1]) || (q >= nx && has[q - nx]) || (q < N - nx && has[q + nx]);
  };
  for (let q = 0; q < N; q++) if (!has[q] && !queued[q] && near(q)) { front.push(q); queued[q] = 1; }
  let filled = 0;
  for (let r = 0; r < rounds && front.length; r++) {
    const vals = new Float64Array(front.length);
    for (let k = 0; k < front.length; k++) {
      const q = front[k], i = q % nx;
      let s = 0, n = 0;
      if (i > 0 && has[q - 1]) { s += data[q - 1]; n++; }
      if (i < nx - 1 && has[q + 1]) { s += data[q + 1]; n++; }
      if (q >= nx && has[q - nx]) { s += data[q - nx]; n++; }
      if (q < N - nx && has[q + nx]) { s += data[q + nx]; n++; }
      vals[k] = s / n;
    }
    const next = [];
    for (let k = 0; k < front.length; k++) { data[front[k]] = vals[k]; has[front[k]] = 1; }
    filled += front.length;
    for (const q of front) {
      const i = q % nx;
      for (const p of [i > 0 ? q - 1 : -1, i < nx - 1 ? q + 1 : -1, q >= nx ? q - nx : -1, q < N - nx ? q + nx : -1]) {
        if (p >= 0 && !has[p] && !queued[p]) { queued[p] = 1; next.push(p); }
      }
    }
    front = next;
  }
  return filled;
}

/**
 * Lücken einer Quelle füllen: Löcher mitten in den Daten (Gebäude und Gewässer im Geländemodell)
 * ganz, Lücken am Rand des Rasters (Ausland, offenes Meer) nur edgeRounds Zellen weit – dort folgt
 * die nächste Quelle. Rückgabe: Zahl der gefüllten Zellen.
 */
export function fillHoles(data, nx, ny, edgeRounds) {
  const N = nx * ny;
  // Lücken, die den Rand berühren (4er-Nachbarschaft, Flutfüllung vom Rand aus)
  const outside = new Uint8Array(N);
  const stack = [];
  const seed = (q) => { if (!outside[q] && !Number.isFinite(data[q])) { outside[q] = 1; stack.push(q); } };
  for (let x = 0; x < nx; x++) { seed(x); seed((ny - 1) * nx + x); }
  for (let y = 0; y < ny; y++) { seed(y * nx); seed(y * nx + nx - 1); }
  while (stack.length) {
    const q = stack.pop(), i = q % nx;
    if (i > 0) seed(q - 1);
    if (i < nx - 1) seed(q + 1);
    if (q >= nx) seed(q - nx);
    if (q < N - nx) seed(q + nx);
  }
  const inner = inpaint(data, nx, ny, nx + ny, outside);
  return inner + inpaint(data, nx, ny, edgeRounds);
}

const EDGE_M = 30; // so weit wird eine Quelle über ihren Rand hinaus fortgesetzt

/**
 * Laserscan-Gelände für den Ausschnitt. cellM: Rasterweite des Geländes im Modell (m).
 * makeSampler: aus terrain.js (für die Abdeckungsprüfung). fallback: async () => DEM der Terrain Tiles.
 * Rückgabe: DEM (ein Raster oder ein Stapel mit Terrain Tiles als Lückenfüller) oder null.
 */
export async function loadTerrain(bbox, cellM, { makeSampler, fallback, ...ctx } = {}) {
  const box = expand(bbox, Math.max(20, cellM * 4));
  const layers = [], used = [];
  for (const src of candidates(bbox)) {
    try {
      const dem = await TERRAIN_LOADERS[src.kind](src, box, cellM, ctx);
      if (!dem) continue;
      // erst prüfen, ob die Quelle hier überhaupt Daten hat, dann Lücken (Gebäude, Wasser) füllen
      if (coverage(dem, bbox, makeSampler(dem)) < 0.02) continue;
      const nx = dem.kind === 'tiles' ? dem.w : dem.nx, ny = dem.kind === 'tiles' ? dem.h : dem.ny;
      dem.filled = fillHoles(dem.data, nx, ny, Math.min(200, Math.ceil(EDGE_M / Math.max(0.2, demCellM(dem, (bbox[0] + bbox[2]) / 2)))));
      const cov = coverage(dem, bbox, makeSampler(dem));
      if (cov < 0.02) continue;
      dem.source = src.id; dem.label = src.label; dem.coverage = cov;
      layers.push(dem); used.push(src);
      if (cov > 0.999) break;
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      if (ctx.onWarn) ctx.onWarn(`${src.label}: ${e.message}`);
    }
  }
  if (!layers.length) return null;
  const credits = used.map((s) => s.credit);
  const covAll = coverage(null, bbox, (la, lo) => { for (const d of layers) { const v = makeSampler(d)(la, lo); if (Number.isFinite(v)) return v; } return NaN; });
  if (covAll < 0.999 && fallback) {
    // Lücken (Ausland, Meer ohne Laserdaten) mit den freien Terrain Tiles füllen
    try {
      const tt = await fallback();
      if (tt) { layers.push({ ...tt, source: 'terrain-tiles' }); credits.push(null); }
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      if (ctx.onWarn) ctx.onWarn(`Terrain Tiles als Lückenfüller: ${e.message}`);
    }
  }
  const dem = layers.length === 1 ? layers[0] : { kind: 'stack', layers, bbox };
  dem.source = used.map((s) => s.id).join('+');
  dem.label = used.map((s) => s.label).join(' · ');
  dem.credits = credits; // null = Terrain Tiles (Lückenfüller)
  dem.bbox = bbox;
  return dem;
}


// ---------------------------------------------------------------------------
// Abtaster: Höhe (m) an (lat, lon) für alle drei DEM-Arten, NaN = keine Daten
// ---------------------------------------------------------------------------
function bilinear(data, w, h, x, y, strict) {
  if (strict && (x < -0.5 || y < -0.5 || x > w - 0.5 || y > h - 0.5)) return NaN;
  x = Math.min(w - 1.0001, Math.max(0, x));
  y = Math.min(h - 1.0001, Math.max(0, y));
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, q = j * w + i;
  const a = data[q], b = data[q + 1], c = data[q + w], e = data[q + w + 1];
  if (Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c) && Number.isFinite(e)) return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e * fx) * fy;
  let s = 0, ws = 0;
  const add = (v, wt) => { if (Number.isFinite(v) && wt > 0) { s += v * wt; ws += wt; } };
  add(a, (1 - fx) * (1 - fy)); add(b, fx * (1 - fy)); add(c, (1 - fx) * fy); add(e, fx * fy);
  return ws > 0.25 ? s / ws : NaN;
}

export function makeSampler(dem) {
  if (!dem) return () => NaN;
  if (dem.kind === 'stack') {
    const ss = dem.layers.map((d) => makeSampler(d));
    return (lat, lon) => {
      for (const s of ss) { const v = s(lat, lon); if (Number.isFinite(v)) return v; }
      return NaN;
    };
  }
  if (dem.kind === 'grid') {
    const fwd = projector(dem.epsg);
    if (!fwd) throw new Error('Unbekanntes Koordinatensystem EPSG:' + dem.epsg);
    const { x0, y1, dx, dy, nx, ny, data } = dem;
    return (lat, lon) => {
      const [X, Y] = fwd(lat, lon);
      return bilinear(data, nx, ny, (X - x0) / dx - 0.5, (y1 - Y) / dy - 0.5, true);
    };
  }
  // Web-Mercator-Kacheln
  const { z, tx0, ty0, w, h, data } = dem;
  const n = 256 * 2 ** z, ox = tx0 * 256, oy = ty0 * 256;
  return (lat, lon) => {
    const s = Math.sin(Math.max(-85.05, Math.min(85.05, lat)) * D2R);
    const x = ((lon + 180) / 360) * n - ox - 0.5;
    const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - oy - 0.5;
    return bilinear(data, w, h, x, y, false);
  };
}

