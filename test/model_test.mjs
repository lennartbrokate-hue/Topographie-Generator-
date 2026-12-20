// Modelltest ohne Netz: künstliches Gelände (Berge, Meer im Norden), ein See, ein Fluss.
// node --import ./test/register.mjs test/model_test.mjs [form] [km] [flüsse]
import fs from 'node:fs';
import { ManifoldModule } from '../js/vendor.js';
import { initGeo } from '../js/lib/geo.js';
import { registerFont } from '../js/lib/text.js';
import { buildModel } from '../js/model.js';
import { planGeometry } from '../js/proj.js';
import { makeProjectFile, makeReport } from '../js/export.js';

const NM = process.env.NODE_MODULES || '/home/claude/topo-dev/node_modules';
const shape = process.argv[2] || 'square';
const km = +(process.argv[3] || 60);
const rivers = process.argv[4] || 'color';

await initGeo(ManifoldModule, null);
for (const [id, f] of [['fira-xb', 'fira-sans-latin-800-normal.woff'], ['fira-b', 'fira-sans-latin-700-normal.woff']]) {
  const b = fs.readFileSync(`${NM}/@fontsource/fira-sans/files/${f}`);
  registerFont(id, id, b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
}

const center = { lat: 51.78, lon: 10.62 };
// Zusätze über Umgebungsvariablen: SNOW=auto|<m>|off, PEAKS=1, ROCK=auto|<m>, LIFTS=1, GPX=color|raise|carve, KEY=1, FEET=1,
// MARK=heart|star|pin|dot, POI=1, DROP=1 (Insel ausblenden), KEEP=1 (nur Festland), ANALYSE=1
const env = process.env;
const params = {
  name: 'Testgebirge', center, groundWidth: km * 1000, shape, width: 200, height: 150, text: { top: 'TESTGEBIRGE', bottom: 'Brocken 1141 m' }, water: { rivers },
  snow: { enabled: env.SNOW !== 'off', auto: !env.SNOW || env.SNOW === 'auto', m: +env.SNOW || 2900, peaks: !!env.PEAKS, share: 15 },
  rock: { enabled: !!env.ROCK, auto: env.ROCK === 'auto', m: +env.ROCK || 2000 },
  lifts: { enabled: !!env.LIFTS, drag: true, width: 0.8 },
  mark: { enabled: !!env.MARK, shape: env.MARK || 'heart', size: 10, lat: center.lat - 0.02, lon: center.lon + 0.05 },
  poi: { peaks: !!env.POI, peakNames: true, peakCount: 5, places: !!env.POI, placeNames: true, placeCount: 6 },
  gpx: { enabled: !!env.GPX, style: env.GPX || 'color', width: 1.2, markers: true, name: 'Testrunde', date: '', backStats: { dist: true, elev: true, time: true, date: true } },
  mount: { keyholes: !!env.KEY, feet: !!env.FEET },
  frame: { enabled: true, width: +(env.FW || 12), height: 4 },
  filaments: [{ color: '#FFFFFF', label: 'Weiß' }, { color: '#0086D6', label: 'Cyan' }, { color: '#8E9089', label: 'Grau' }, { color: '#C12E1F', label: 'Rot' }],
  slots: { land: 1, water: 2, frame: 1, text: 3, snow: 3, rock: 4, track: 4, mark: 4, poi: 4, lift: 4, ...(env.SLOTS ? JSON.parse(env.SLOTS) : {}) },
};
const plan = planGeometry(params);
const [s, w, n, e] = plan.bbox;

// Mercator-Raster
const z = Math.max(4, Math.min(12, Math.round(Math.log2((40075016 * Math.cos(center.lat * Math.PI / 180)) / 256 / (km * 1000 / 520)))));
const N = 256 * 2 ** z;
const lx = (lon) => ((lon + 180) / 360) * N;
const ly = (lat) => { const t = Math.sin(lat * Math.PI / 180); return (0.5 - Math.log((1 + t) / (1 - t)) / (4 * Math.PI)) * N; };
const px0 = Math.floor(lx(w)) - 2, px1 = Math.ceil(lx(e)) + 2, py0 = Math.floor(ly(n)) - 2, py1 = Math.ceil(ly(s)) + 2;
const W = px1 - px0, H = py1 - py0;
const data = new Float32Array(W * H);
const latOf = (py) => Math.atan(Math.sinh(Math.PI * (1 - 2 * py / N))) * 180 / Math.PI;
const lonOf = (px) => px / N * 360 - 180;
const dlat = (s2) => (n - s) * s2, dlon = (s2) => (e - w) * s2;
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const lat = latOf(py0 + j + 0.5), lon = lonOf(px0 + i + 0.5);
  const u = (lon - center.lon) / (e - w), v = (lat - center.lat) / (n - s);
  let h = 200 + 900 * Math.exp(-((u + 0.1) ** 2 + (v + 0.05) ** 2) / 0.02) + 400 * Math.exp(-((u - 0.25) ** 2 + (v + 0.2) ** 2) / 0.01);
  h += 30 * Math.sin(u * 40) * Math.cos(v * 33);
  if (v > 0.3) h = -20; // Meer im Norden
  data[j * W + i] = h;
}
const dem = { kind: 'tiles', z, tx0: px0 / 256, ty0: py0 / 256, w: W, h: H, data, credits: [null] };

// Gewässer
const coastLat = center.lat + dlat(0.3);
const coast = [{ nodes: null, pts: [[e + 1, coastLat], [center.lon, coastLat + dlat(0.02)], [w - 1, coastLat]] }];
const lake = [];
for (let k = 0; k < 40; k++) { const a = 2 * Math.PI * k / 40; lake.push([center.lon + dlon(0.2) + dlon(0.05) * Math.cos(a), center.lat + dlat(0.1) + dlat(0.03) * Math.sin(a)]); }
const river = [];
for (let k = 0; k <= 60; k++) { const t = k / 60; river.push([center.lon + dlon(-0.45 + 0.9 * t), center.lat + dlat(-0.35 + 0.6 * t) + dlat(0.04) * Math.sin(t * 12)]); }
// Insel im Meer (geschlossene Küstenlinie, Land links = gegen den Uhrzeigersinn)
const islandAt = { lat: center.lat + dlat(0.4), lon: center.lon + dlon(0.25) };
const isle = [];
for (let k = 0; k <= 32; k++) { const a = (2 * Math.PI * k) / 32; isle.push([islandAt.lon + dlon(0.06) * Math.cos(a), islandAt.lat + dlat(0.05) * Math.sin(a)]); }
coast.push({ nodes: null, pts: isle });
for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
  const lat = latOf(py0 + j + 0.5), lon = lonOf(px0 + i + 0.5);
  const d = ((lon - islandAt.lon) / dlon(0.06)) ** 2 + ((lat - islandAt.lat) / dlat(0.05)) ** 2;
  if (d < 1.3) data[j * W + i] = 300 * Math.max(0, 1 - d);
}
if (env.DROP) params.land = { drop: [islandAt], keepOnly: null, keep: [] };
if (env.KEEP) params.land = { drop: [], keepOnly: { lat: center.lat - dlat(0.1), lon: center.lon }, keep: [] };
const pt = (u, v) => ({ lat: center.lat + dlat(v), lon: center.lon + dlon(u) });
const pois = { source: 'osm',
  peaks: [{ ...pt(-0.1, -0.05), name: 'Testberg', ele: NaN }, { ...pt(0.25, -0.2), name: 'Nebengipfel', ele: 600 }, { ...pt(-0.12, -0.04), name: 'Vorgipfel', ele: 1000 }],
  places: [{ ...pt(0.1, 0.0), name: 'Teststadt', pop: 50000 }, { ...pt(-0.3, 0.12), name: 'Dorf', pop: 2000 }, { ...pt(0.47, -0.4), name: 'Randort', pop: 9000 }] };
const liftsData = [{ pts: [[pt(-0.1, -0.3).lon, pt(-0.1, -0.3).lat], [pt(-0.1, -0.07).lon, pt(-0.1, -0.07).lat]], kind: 'chair_lift', drag: false },
  { pts: [[pt(0.15, -0.3).lon, pt(0.15, -0.3).lat], [pt(0.2, -0.15).lon, pt(0.2, -0.15).lat]], kind: 't-bar', drag: true },
  { pts: [[pt(0.3, 0).lon, pt(0.3, 0).lat], [pt(0.3005, 0.0005).lon, pt(0.3005, 0.0005).lat]], kind: 'rope_tow', drag: true }];
const water = { source: 'osm', sea: { coast }, lakes: [{ rings: [lake], river: false, name: 'Testsee' }], rivers: [{ pts: river, w: 1 }] };

// Testrunde: Schleife um den Berg, 2 h, mit Höhen aus dem künstlichen Gelände
const trk = [];
const t00 = Date.parse('2026-08-15T09:00:00Z');
for (let k = 0; k <= 240; k++) {
  const a = (2 * Math.PI * k) / 240;
  trk.push([center.lon + dlon(-0.1 + 0.18 * Math.cos(a)), center.lat + dlat(-0.05 + 0.16 * Math.sin(a)), null, t00 + k * 30000]);
}
const track = { name: 'Testrunde', segments: [trk], hasEle: false, hasTime: true, start: t00 };

const t0 = Date.now();
if (env.ANALYSE) {
  const an = buildModel(params, null, water, () => {}, null, { analyse: true });
  console.log('Landmassen', an.total, 'ausgeblendet', an.dropped, 'Mitte', an.centerComp, an.comps.map((cp) => `${cp.id}: ${cp.area.toFixed(0)} mm², ${cp.rings.length} Ringe, ${cp.rings.reduce((a, r) => a + r.length, 0)} Punkte${cp.dropped ? ' (aus)' : ''}`).join(' | '), ((Date.now() - t0) / 1000).toFixed(1), 's');
  process.exit(0);
}
const res = buildModel(params, dem, water, (step, f) => process.stdout.write(`  ${Math.round(f * 100)} % ${step} (${((Date.now() - t0) / 1000).toFixed(1)} s)\n`), env.GPX ? track : null, { pois: env.POI ? pois : null, lifts: env.LIFTS ? liftsData : null });
console.log('Bau', ((Date.now() - t0) / 1000).toFixed(1), 's');
console.log('Teile', res.parts.map((q) => `${q.name}: ${q.arrays.indices.length / 3} Dreiecke, F${q.slot}`).join(' | '));
console.log('Meta', JSON.stringify({ ...res.meta, exaggeration: Math.round(res.meta.exaggeration) }));
console.log('Wechsel', res.swaps.swaps, 'Turm', res.tower && [res.tower.width, res.tower.depth], 'Pos', res.place, res.towerPos);
console.log('Hinweise', res.warnings);
if (env.BODIES) for (const q of res.parts) { const cs = q.mesh.decompose(); console.log('Körper', q.name, cs.map((m) => { const b = m.boundingBox(); return `${m.volume().toFixed(2)} @ ${b.min.map((v) => v.toFixed(1))}..${b.max.map((v) => v.toFixed(1))}`; }).slice(0, 4).join(' | ')); }
console.log('Zusatz', JSON.stringify({ zones: res.meta.zones, lifts: res.meta.lifts, land: res.meta.land, mark: res.meta.mark, poi: res.meta.poi, gpx: res.meta.gpx, keyholes: res.meta.keyholes, frameZ: res.meta.frameZ, feet: res.meta.feet }));
const rep = makeReport(res);
console.log('Bericht', JSON.stringify({ g: rep.material_g, h: (rep.time_s / 3600).toFixed(2), issues: rep.issues, parts: rep.parts }));
const t1 = Date.now();
const f = makeProjectFile(res, null);
console.log('3MF', (f.bytes.length / 1e6).toFixed(1), 'MB in', ((Date.now() - t1) / 1000).toFixed(1), 's');
fs.mkdirSync('/tmp/topo', { recursive: true });
fs.writeFileSync(`/tmp/topo/test_${shape}_${km}.3mf`, f.bytes);
