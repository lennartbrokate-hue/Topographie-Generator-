// app.js – Oberfläche: Gebiet wählen, Einstellungen, Daten laden, Rechenprozess, Vorschau, Downloads.
import { planGeometry, makeProjection, withDefaults, fmtInt, fmtCoord, VERSION, OSM_MAX_M, OFFICIAL_MAX_M, autoFactor, chosenFactor, fmtFactor, FACTOR_CHIPS, AUTO_REAL_KM } from './proj.js';
import { searchPlaces, parseCoords, fetchDem, chooseZoom, buildQuery, fetchOverpass, parseWater, fetchNaturalEarth, minPerimeter } from './data.js';
import { candidates as officialCandidates, loadTerrain, makeSampler } from './lib/amtlich.js';
import { Preview } from './preview.js';
import { parseGpx, trackStats, trackBbox, statLines, fmtDate } from './gpx.js';

const $ = (id) => document.getElementById(id);
const fmt = (v, d = 0) => Number(v).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });

const PRESETS = {
  zweifarbig: { label: 'Zweifarbig – Weiß, Wasser blau', filaments: [['#FFFFFF', 'Weiß', 'PLA'], ['#0086D6', 'Cyan', 'PLA']], slots: { land: 1, water: 2, frame: 1, text: 2, rock: 1, track: 1 } },
  klassisch: { label: 'Klassisch – Weiß, Blau, Anthrazit-Rahmen', filaments: [['#FFFFFF', 'Weiß', 'PLA'], ['#0086D6', 'Cyan', 'PLA'], ['#545454', 'Dunkelgrau', 'PLA']], slots: { land: 1, water: 2, frame: 3, text: 1, rock: 1, track: 1 } },
  matt: { label: 'Matt – Elfenbein, Eisblau, Anthrazit', filaments: [['#F2EEE4', 'Elfenbein matt', 'PLA-Matte'], ['#A3D8E1', 'Eisblau matt', 'PLA-Matte'], ['#3B3B3B', 'Anthrazit matt', 'PLA-Matte']], slots: { land: 1, water: 2, frame: 3, text: 1, rock: 1, track: 1 } },
  nacht: { label: 'Nacht – Schwarz, Blau, Gold', filaments: [['#000000', 'Schwarz', 'PLA'], ['#0A2989', 'Blau', 'PLA'], ['#E4BD68', 'Gold', 'PLA']], slots: { land: 1, water: 2, frame: 1, text: 3, rock: 1, track: 1 } },
  einfarbig: { label: 'Einfarbig – nur Relief', filaments: [['#F4F4F4', 'Weiß', 'PLA']], slots: { land: 1, water: 1, frame: 1, text: 1, rock: 1, track: 1 } },
};
const KINDS = [['PLA', 'PLA Basic'], ['PLA-Matte', 'PLA Matte'], ['PETG-HF', 'PETG HF']];
const SLOT_ROWS = [['land', 'Gelände'], ['water', 'Gewässer'], ['rock', 'Steile Hänge'], ['track', 'GPX-Strecke'], ['frame', 'Rahmen und Füße'], ['text', 'Schrift']];
const ROLE_COLOR = { rock: ['#8E9089', 'Grau'], track: ['#C12E1F', 'Rot'] };

const S = { params: withDefaults({ pv: 2 }), track: null, dem: null, water: null, worker: null, built: null, abort: null, busy: false };
S.params.pv = 2;
try {
  const saved = JSON.parse(localStorage.getItem('topografie.params') || 'null');
  // Einstellungen aus Version 1.0: Relief auf die neue automatische Überhöhung umstellen
  if (saved && !saved.pv) saved.relief = { ...(saved.relief || {}), mode: 'auto' };
  if (saved) S.params = withDefaults({ ...saved, pv: 2 });
} catch (e) { /* kein Speicher */ }

// ---------------------------------------------------------------------------
// Karte
// ---------------------------------------------------------------------------
const map = L.map('map', { zoomControl: true, worldCopyJump: true }).setView([S.params.center.lat, S.params.center.lon], 7);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende' }).addTo(map);
const outerPoly = L.polygon([], { color: '#2f6b4f', weight: 1.5, dashArray: '5 5', fill: false, interactive: false }).addTo(map);
const innerPoly = L.polygon([], { color: '#2f6b4f', weight: 2.5, fillOpacity: 0.08, interactive: false }).addTo(map);
const cross = L.marker([0, 0], { interactive: false, icon: L.divIcon({ className: '', html: '<div style="width:14px;height:14px;margin:-7px 0 0 -7px;border:2px solid #2f6b4f;border-radius:50%"></div>' }) }).addTo(map);
const trackLine = L.polyline([], { color: '#C12E1F', weight: 3, opacity: 0.9, interactive: false }).addTo(map);
let programmatic = false;

/** GPX-Strecke auf der Karte zeigen (nur neu zeichnen, wenn sich etwas geändert hat). */
function updateTrackLine() {
  const want = S.params.gpx.enabled && S.track ? S.track : null;
  if (S._trackDrawn === want) return;
  S._trackDrawn = want;
  trackLine.setLatLngs(want ? want.segments.map((seg) => seg.map((pt) => [pt[1], pt[0]])) : []);
}

function drawArea(fit) {
  const plan = planGeometry(S.params);
  outerPoly.setLatLngs(plan.outer);
  innerPoly.setLatLngs(plan.inner);
  cross.setLatLng([S.params.center.lat, S.params.center.lon]);
  if (fit) {
    const z = map.getBoundsZoom(L.latLngBounds(plan.outer), false, L.point(60, 60));
    programmatic = true;
    map.setView([S.params.center.lat, S.params.center.lon], Math.min(16, z), { animate: false });
    programmatic = false;
  }
  updateInfo(plan);
}

map.on('move', () => {
  if (programmatic) return;
  const c = map.getCenter();
  S.params.center = { lat: +c.lat.toFixed(5), lon: +(((c.lng + 540) % 360) - 180).toFixed(5) };
  drawArea(false);
});
map.on('moveend', () => { if (!programmatic) changed(); });

// ---------------------------------------------------------------------------
// Bedienelemente
// ---------------------------------------------------------------------------
const kmToRange = (km) => Math.round((Math.log(Math.max(1, km)) / Math.log(6000)) * 1000);
const rangeToKm = (v) => { const km = 6000 ** (v / 1000); return km < 10 ? +km.toFixed(1) : km < 100 ? Math.round(km) : Math.round(km / 10) * 10; };

function segSet(id, v) {
  for (const b of $(id).querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === v);
}

function toUI() {
  const p = S.params;
  $('ver').textContent = 'Version ' + VERSION;
  $('name').value = p.name;
  $('km').value = +(p.groundWidth / 1000).toFixed(2);
  $('kmRange').value = kmToRange(p.groundWidth / 1000);
  segSet('shape', p.shape);
  $('width').value = p.width;
  $('height').value = p.height;
  $('lblHeight').hidden = p.shape !== 'rect';
  $('reliefH').value = p.relief.height;
  $('reliefHn').value = p.relief.height;
  $('reliefF').value = p.relief.factor;
  reliefUI();
  $('base').value = p.relief.base;
  $('smooth').value = String(p.relief.smooth);
  $('official').checked = p.relief.official !== false;
  $('slopeOn').checked = !!p.slope.enabled;
  $('slopeShare').value = p.slope.share;
  $('gpxOn').checked = !!p.gpx.enabled;
  $('gpxStyle').value = p.gpx.style;
  $('gpxWidth').value = p.gpx.width;
  $('gpxMarkers').checked = !!p.gpx.markers;
  $('gpxName').value = p.gpx.name || '';
  $('gpxDate').value = p.gpx.date || '';
  $('gsDist').checked = !!p.gpx.backStats.dist;
  $('gsElev').checked = !!p.gpx.backStats.elev;
  $('gsTime').checked = !!p.gpx.backStats.time;
  $('gsDate').checked = !!p.gpx.backStats.date;
  $('keyOn').checked = !!p.mount.keyholes;
  $('feetOn').checked = !!p.mount.feet;
  $('wSea').checked = p.water.sea;
  $('wLakes').checked = p.water.lakes;
  $('wRivers').value = p.water.rivers;
  $('wRiverW').value = p.water.riverWidth;
  $('wStreams').checked = !!p.water.streams;
  $('lblStreams').hidden = p.groundWidth > OSM_MAX_M;
  $('frameOn').checked = p.frame.enabled;
  $('frameW').value = p.frame.width;
  $('frameH').value = p.frame.height;
  $('textTop').value = p.text.top;
  $('textTop').dataset.auto = p.text.top === (p.name || '').toUpperCase() ? '1' : '0';
  $('textBottom').value = p.text.bottom;
  $('font').value = p.text.font;
  $('backOn').checked = p.back.enabled;
  $('backCustom').value = p.back.custom;
  extrasUI();
  renderFilaments();
  summaries();
}

function num(id, lo, hi, def) {
  const v = parseFloat(String($(id).value).replace(',', '.'));
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : def;
}

function fromUI() {
  const p = S.params;
  p.name = $('name').value.trim();
  p.groundWidth = num('km', 1, 6000, 60) * 1000;
  p.width = num('width', 80, 236, 200);
  p.height = num('height', 60, 236, 150);
  p.relief.height = num('reliefHn', 1, 60, 14);
  p.relief.factor = num('reliefF', 0.5, 2000, 1);
  p.relief.base = num('base', 1.2, 6, 2);
  p.relief.smooth = +$('smooth').value;
  p.relief.official = $('official').checked;
  p.slope.enabled = $('slopeOn').checked;
  p.slope.share = num('slopeShare', 5, 60, 30);
  p.gpx.enabled = $('gpxOn').checked;
  p.gpx.style = $('gpxStyle').value;
  p.gpx.width = num('gpxWidth', 0.8, 3, 1.2);
  p.gpx.markers = $('gpxMarkers').checked;
  p.gpx.name = $('gpxName').value.trim();
  p.gpx.date = $('gpxDate').value.trim();
  p.gpx.backStats = { dist: $('gsDist').checked, elev: $('gsElev').checked, time: $('gsTime').checked, date: $('gsDate').checked };
  p.mount.keyholes = $('keyOn').checked;
  p.mount.feet = $('feetOn').checked;
  p.water.sea = $('wSea').checked;
  p.water.lakes = $('wLakes').checked;
  p.water.rivers = $('wRivers').value;
  p.water.riverWidth = num('wRiverW', 0.6, 3, 1);
  p.water.streams = $('wStreams').checked;
  p.frame.enabled = $('frameOn').checked;
  p.frame.width = num('frameW', 6, 24, 12);
  p.frame.height = num('frameH', 2, 40, 4);
  p.text.top = $('textTop').value;
  p.text.bottom = $('textBottom').value;
  p.text.font = $('font').value;
  p.back.enabled = $('backOn').checked;
  p.back.custom = $('backCustom').value;
}

function changed() {
  fromUI();
  try { localStorage.setItem('topografie.params', JSON.stringify(S.params)); } catch (e) { /* egal */ }
  $('lblHeight').hidden = S.params.shape !== 'rect';
  reliefUI();
  extrasUI();
  $('lblStreams').hidden = S.params.groundWidth > OSM_MAX_M;
  drawArea(false);
  summaries();
  if (S.built) $('stale').hidden = JSON.stringify(S.built.params) === JSON.stringify(S.params);
}

/** Hangneigung, GPX und Halterung: Sichtbarkeit und Hinweise */
function extrasUI() {
  const p = S.params;
  $('lblSlope').hidden = !p.slope.enabled;
  $('slopeShareV').textContent = `${p.slope.share} % der Landfläche`;
  for (const id of ['gpxStyle', 'gpxWidth', 'gpxMarkers', 'gpxName', 'gpxDate', 'gsDist', 'gsElev', 'gsTime', 'gsDate', 'gpxFit']) $(id).disabled = !p.gpx.enabled;
  $('gpxFit').disabled = !S.track;
  gpxInfo();
  updateTrackLine();
  const mi = [];
  if (p.mount.feet && p.shape === 'circle') mi.push('Standfüße gibt es nur für eckige Formen – beim Kreis bitte die Schlüssellöcher nehmen.');
  if ((p.mount.feet || p.mount.keyholes) && !p.frame.enabled) mi.push('Schlüssellöcher und Standfüße brauchen den Rahmen.');
  if (p.mount.keyholes && (p.shape === 'circle' || p.shape === 'hex') && p.frame.width < 14) mi.push(`Beim ${p.shape === 'circle' ? 'Kreis' : 'Sechseck'} passen Schlüssellöcher erst ab etwa 14 mm Rahmenbreite (jetzt ${fmt(p.frame.width, 1)} mm).`);
  $('mountInfo').textContent = mi.join(' ') || 'Schlüssellöcher: zwei oben links und rechts im Rahmen, Schraubenkopf bis 8 mm. Standfüße: Karte steht 12° nach hinten geneigt; neben dem unteren Text bleibt Platz für die Füße.';
}

function gpxInfo() {
  const t = S.track;
  if (!t) { $('gpxInfo').textContent = 'Noch keine Datei geladen. Die Datei bleibt im Browser.'; return; }
  const st = trackStats(t);
  const p = S.params;
  const lines = statLines(st, { dist: true, elev: true, time: true, date: true }, { name: p.gpx.name || t.name, date: p.gpx.date });
  const extra = [];
  if (!t.hasTime) extra.push('ohne Uhrzeiten – Dauer und Tempo entfallen');
  if (!t.hasEle) extra.push('ohne Höhen – Höhenmeter kommen aus dem Geländemodell');
  $('gpxInfo').textContent = `${t.name || 'Strecke'}: ${fmtInt(t.points)} Punkte. ${lines.join(' · ')}${extra.length ? ` (${extra.join('; ')})` : ''}`;
}

/** Eigene Farbe für eine Rolle (steile Hänge, Strecke): fehlt sie, ein Filament ergänzen. */
function ensureRoleColor(role) {
  const p = S.params;
  const taken = new Set([p.slots.land, ...(role === 'track' ? [p.slots.water] : [])]);
  if (!taken.has(p.slots[role]) && p.slots[role] <= p.filaments.length) return;
  if (p.filaments.length < 4) {
    const [color, label] = ROLE_COLOR[role];
    p.filaments.push({ color, label, kind: p.filaments[0].kind || 'PLA' });
    p.slots[role] = p.filaments.length;
  } else {
    const free = p.filaments.map((_, i) => i + 1).find((i) => !taken.has(i));
    if (free) p.slots[role] = free;
  }
  $('preset').value = '';
  renderFilaments();
}

async function loadGpx(file) {
  try {
    const t = parseGpx(await file.text());
    S.track = t;
    const p = S.params;
    p.gpx.enabled = true;
    if (!p.gpx.name || p.gpx.name === (S.trackName || '')) p.gpx.name = t.name || file.name.replace(/\.gpx$/i, '');
    S.trackName = p.gpx.name;
    if (t.start && !p.gpx.date) p.gpx.date = fmtDate(t.start);
    if (p.gpx.style === 'color') ensureRoleColor('track');
    toUI();
    fitToTrack();
  } catch (e) {
    $('gpxInfo').textContent = 'GPX-Datei nicht lesbar: ' + e.message;
  }
  $('gpxFile').value = '';
}

/** Ausschnitt so legen, dass die Strecke mit etwas Rand ganz hineinpasst. */
function fitToTrack() {
  if (!S.track) return;
  const [s0, w0, n0, e0] = trackBbox(S.track);
  const pr = makeProjection((s0 + n0) / 2, (w0 + e0) / 2, 1);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const seg of S.track.segments) for (const pt of seg) {
    const [x, y] = pr.toM(pt[1], pt[0]);
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
  }
  const [lat, lon] = pr.fromM((x0 + x1) / 2, (y0 + y1) / 2);
  S.params.center = { lat: +lat.toFixed(5), lon: +lon.toFixed(5) };
  const plan = planGeometry(S.params);
  const ratio = plan.dims.innerH / plan.dims.innerW;
  let km = (Math.max(x1 - x0, (y1 - y0) / ratio) * 1.18) / 1000;
  if (S.params.shape === 'circle' || S.params.shape === 'hex') km *= 1.15;
  km = Math.max(1, km < 10 ? +km.toFixed(1) : km < 100 ? Math.round(km) : Math.round(km / 10) * 10);
  $('km').value = km;
  $('kmRange').value = kmToRange(km);
  changed();
  drawArea(true);
}

/** Schritt Relief: Modus, Schnellwahl, Hinweis (mm je 1.000 m Höhenunterschied) */
function reliefUI() {
  const p = S.params, mode = p.relief.mode;
  segSet('reliefMode', mode);
  $('lblRF').hidden = mode !== 'factor';
  $('lblRH').hidden = mode !== 'height';
  const box = $('factorChips');
  if (!box.children.length) {
    for (const f of FACTOR_CHIPS) {
      const b = document.createElement('button');
      b.dataset.f = String(f);
      b.textContent = f === 1 ? 'Real' : `${String(f).replace('.', ',')}×`;
      b.title = f === 1 ? 'maßstabsgetreu, nicht überhöht' : `${String(f).replace('.', ',')}-fach überhöht`;
      b.onclick = () => { p.relief.mode = 'factor'; p.relief.factor = f; $('reliefF').value = f; changed(); };
      box.appendChild(b);
    }
  }
  const f = chosenFactor(p);
  for (const b of box.children) b.classList.toggle('on', mode === 'factor' && Math.abs(+b.dataset.f - p.relief.factor) < 1e-6);
  const plan = planGeometry(p);
  const per1000 = (fx) => fmt(1000 * plan.scale * fx, 1000 * plan.scale * fx < 10 ? 1 : 0);
  const km = fmt(p.groundWidth / 1000, p.groundWidth < 1e4 ? 1 : 0);
  if (mode === 'auto') {
    $('factorInfo').textContent = `Automatisch ${fmtFactor(f)} bei ${km} km Kartenbreite: bis ${AUTO_REAL_KM} km real, darüber wächst der Faktor mit der Breite. Das ergibt etwa ${per1000(f)} mm Relief je 1.000 m Höhenunterschied. Mit „Real“ jederzeit maßstabsgetreu.`;
  } else if (mode === 'factor') {
    $('factorInfo').textContent = `${fmtFactor(f)}: etwa ${per1000(f)} mm Relief je 1.000 m Höhenunterschied${Math.abs(f - 1) > 1e-6 ? ` (real wären es ${per1000(1)} mm)` : ''}. Automatisch wäre hier ${fmtFactor(autoFactor(p.groundWidth))}.`;
  } else {
    $('factorInfo').textContent = 'Die Überhöhung ergibt sich aus der Reliefhöhe und dem höchsten und tiefsten Punkt im Ausschnitt – sie steht nach dem Erzeugen im Ergebnis.';
  }
}

function officialInfo(plan) {
  const p = S.params;
  const all = officialCandidates(plan.bbox);
  let t;
  if (!p.relief.official) t = 'Aus: Höhen aus den Terrain Tiles.';
  else if (p.groundWidth > OFFICIAL_MAX_M) t = `Erst bis ${OFFICIAL_MAX_M / 1000} km Kartenbreite – darüber sind die Terrain Tiles fein genug.`;
  else if (!all.length) t = 'Für diesen Ort gibt es keine angebundenen amtlichen Daten – Höhen aus den Terrain Tiles.';
  else t = `Wird genutzt: ${all.map((s) => `${s.country} (${s.res} m)`).join(', ')}. Lücken füllen die Terrain Tiles.`;
  $('officialInfo').textContent = t;
}

function updateInfo(plan) {
  const p = S.params;
  officialInfo(plan);
  const src = plan.source === 'osm' ? 'OpenStreetMap' : plan.source === 'ne10' ? 'Natural Earth (1:10 Mio.)' : 'Natural Earth (1:50 Mio.)';
  const cellM = plan.cell / plan.scale;
  const z = chooseZoom(plan.bbox, cellM);
  $('areaInfo').textContent = `Maßstab 1:${fmtInt(plan.ratio)} · Gelände ${fmt(plan.groundW / 1000, plan.groundW < 1e4 ? 1 : 0)} × ${fmt(plan.groundH / 1000, plan.groundH < 1e4 ? 1 : 0)} km · Mitte ${fmtCoord(p.center.lat, p.center.lon)}`;
  $('waterInfo').textContent = `Gewässer aus ${src}${plan.source === 'osm' ? ' (bis 60 km Kartenbreite)' : ' (ab 60 km Kartenbreite; nur größere Seen und Flüsse)'}. Höhendaten: Terrain Tiles, Zoomstufe ${z} (ca. ${fmt(Math.max(1, (2 * Math.PI * 6378137 * Math.cos(p.center.lat * Math.PI / 180)) / (256 * 2 ** z)))} m je Punkt).`;
}

function summaries() {
  const p = S.params;
  const set = (n, t) => { const el = document.querySelector(`[data-sum="${n}"]`); if (el) el.textContent = t; };
  set(1, `${p.name || 'ohne Name'} · ${fmt(p.groundWidth / 1000, p.groundWidth < 1e4 ? 1 : 0)} km`);
  set(2, `${{ square: 'Quadrat', rect: 'Rechteck', circle: 'Kreis', hex: 'Sechseck' }[p.shape]} ${p.shape === 'rect' ? `${p.width} × ${p.height}` : p.width} mm`);
  set(3, p.relief.mode === 'height' ? `${fmt(p.relief.height, 1)} mm Relief` : p.relief.mode === 'auto' ? `automatisch, ${fmtFactor(autoFactor(p.groundWidth))}` : fmtFactor(chosenFactor(p)));
  set(4, [p.water.sea && 'Meer', p.water.lakes && 'Seen', p.water.rivers !== 'off' && (p.water.rivers === 'color' ? 'Flüsse' : 'Flüsse eingetieft')].filter(Boolean).join(', ') || 'keine');
  set(5, p.frame.enabled ? [p.text.top, p.text.bottom].filter((s) => s && s.trim()).join(' / ') || 'Rahmen ohne Text' : 'ohne Rahmen');
  set(6, p.filaments.map((f) => f.label).join(', '));
  set(7, p.gpx.enabled ? (S.track ? `${p.gpx.name || 'Strecke'} · ${{ color: 'farbig', raise: 'erhaben', carve: 'eingetieft' }[p.gpx.style]}` : 'keine Datei') : 'aus');
}

// Filamente und Zuordnung
function renderFilaments() {
  const p = S.params;
  const sel = $('preset');
  if (!sel.options.length) {
    sel.add(new Option('– eigene Farben –', ''));
    for (const [k, v] of Object.entries(PRESETS)) sel.add(new Option(v.label, k));
  }
  const t = $('fils');
  t.innerHTML = '';
  p.filaments.forEach((f, i) => {
    const tr = t.insertRow();
    tr.insertCell().textContent = `F${i + 1}`;
    const c1 = tr.insertCell();
    const col = document.createElement('input');
    col.type = 'color'; col.value = f.color;
    col.oninput = () => { f.color = col.value.toUpperCase(); $('preset').value = ''; recolor(); };
    c1.appendChild(col);
    const c2 = tr.insertCell();
    const lab = document.createElement('input');
    lab.type = 'text'; lab.value = f.label;
    lab.oninput = () => { f.label = lab.value; summaries(); };
    c2.appendChild(lab);
    const c3 = tr.insertCell();
    const kind = document.createElement('select');
    for (const [k, l] of KINDS) kind.add(new Option(l, k));
    kind.value = f.kind || 'PLA';
    kind.onchange = () => { f.kind = kind.value; };
    c3.appendChild(kind);
    const c4 = tr.insertCell();
    if (p.filaments.length > 1) {
      const rm = document.createElement('button');
      rm.textContent = '×'; rm.title = 'Filament entfernen';
      rm.onclick = () => {
        p.filaments.splice(i, 1);
        for (const k of Object.keys(p.slots)) { if (p.slots[k] === i + 1) p.slots[k] = 1; else if (p.slots[k] > i + 1) p.slots[k]--; }
        $('preset').value = '';
        renderFilaments(); changed();
      };
      c4.appendChild(rm);
    }
  });
  $('btnAddFil').hidden = p.filaments.length >= 4;
  const st = $('slots');
  st.innerHTML = '';
  for (const [k, l] of SLOT_ROWS) {
    const tr = st.insertRow();
    tr.insertCell().textContent = l;
    const s = document.createElement('select');
    p.filaments.forEach((f, i) => s.add(new Option(`F${i + 1} – ${f.label}`, String(i + 1))));
    s.value = String(Math.min(p.slots[k], p.filaments.length));
    s.onchange = () => { p.slots[k] = +s.value; $('preset').value = ''; recolor(); changed(); };
    tr.insertCell().appendChild(s);
  }
}

function applyPreset(key) {
  const pr = PRESETS[key];
  if (!pr) return;
  S.params.filaments = pr.filaments.map(([color, label, kind]) => ({ color, label, kind }));
  S.params.slots = { ...pr.slots };
  renderFilaments();
  recolor();
  changed();
}

function recolor() {
  if (S.built) S.preview.setColors(S.params.filaments.map((f) => f.color), S.built.meshes.map((m) => m.slot));
  summaries();
}

// ---------------------------------------------------------------------------
// Suche
// ---------------------------------------------------------------------------
async function doSearch() {
  const q = $('q').value.trim();
  const ul = $('results');
  ul.innerHTML = '';
  if (!q) return;
  const c = parseCoords(q);
  if (c) { goTo({ lat: c.lat, lon: c.lon, short: '', bbox: null }); return; }
  ul.innerHTML = '<li>Suche …</li>';
  try {
    const res = await searchPlaces(q);
    ul.innerHTML = '';
    if (!res.length) ul.innerHTML = '<li>Nichts gefunden.</li>';
    for (const r of res) {
      const li = document.createElement('li');
      li.textContent = r.name;
      li.onclick = () => { goTo(r); ul.innerHTML = ''; };
      ul.appendChild(li);
    }
  } catch (e) {
    ul.innerHTML = `<li>Suche nicht erreichbar: ${e.message}</li>`;
  }
}

function goTo(r) {
  S.params.center = { lat: +r.lat.toFixed(5), lon: +r.lon.toFixed(5) };
  if (r.short) {
    S.params.name = r.short;
    $('name').value = r.short;
    if (!$('textTop').value.trim() || $('textTop').dataset.auto === '1') { $('textTop').value = r.short.toUpperCase(); $('textTop').dataset.auto = '1'; }
  }
  if (r.bbox) {
    // Breite aus dem Umriss des Suchtreffers (Gebirge, Land …), etwas Rand dazu
    const [s, w, n, e] = r.bbox;
    const kmW = Math.abs(e - w) * 111.32 * Math.cos(((s + n) / 2) * Math.PI / 180), kmH = Math.abs(n - s) * 111.32;
    const plan = planGeometry(S.params);
    const ratio = plan.dims.innerH / plan.dims.innerW;
    let km = Math.max(kmW, kmH / ratio) * 1.12;
    if (km > 3) {
      km = km < 10 ? +km.toFixed(1) : km < 100 ? Math.round(km) : Math.round(km / 10) * 10;
      $('km').value = Math.min(6000, km);
      $('kmRange').value = kmToRange(km);
    }
  }
  changed();
  drawArea(true);
}

// ---------------------------------------------------------------------------
// Daten laden und rechnen
// ---------------------------------------------------------------------------
function busy(text, frac) {
  $('busy').hidden = false;
  $('busyText').textContent = text;
  if (frac != null) $('busy').querySelector('i').style.width = `${Math.round(Math.min(1, frac) * 100)}%`;
}

function setBusy(on) {
  S.busy = on;
  $('btnBuild').disabled = on;
  $('btnCancel').hidden = !on;
  if (!on) $('busy').hidden = true;
  for (const b of ['dl3mf', 'dlStl', 'dlRep']) $(b).disabled = on;
}

const covers = (have, need) => have && have[0] <= need[0] && have[1] <= need[1] && have[2] >= need[2] && have[3] >= need[3];
const expand = (b, f) => { const dl = (b[3] - b[1]) * f, dn = (b[2] - b[0]) * f; return [Math.max(-85, b[0] - dn), b[1] - dl, Math.min(85, b[2] + dn), b[3] + dl]; };

/** Amtliche Geländemodelle, die für den Ausschnitt in Frage kommen (leer = Terrain Tiles). */
function officialFor(plan) {
  const p = S.params;
  if (!p.relief.official || p.groundWidth > OFFICIAL_MAX_M) return [];
  return officialCandidates(plan.bbox);
}

async function ensureDem(plan, signal) {
  const cellM = plan.cell / plan.scale;
  const off = officialFor(plan);
  const key = off.length ? 'amtlich:' + off.map((s) => s.id).join('+') : 'tiles';
  const z = chooseZoom(plan.bbox, cellM);
  if (S.dem && S.demKey === key && covers(S.dem.bbox, plan.bbox) && (off.length ? S.demCellM <= cellM * 1.01 : S.dem.z >= z)) return S.dem;
  busy('Höhendaten laden …', 0.02);
  const tiles = () => fetchDem(expand(plan.bbox, 0.03), cellM, { signal, onProgress: (f) => busy(`Höhendaten laden … ${Math.round(f * 100)} %`, 0.02 + f * 0.2) });
  let dem = null;
  S.demWarnings = [];
  if (off.length) {
    dem = await loadTerrain(expand(plan.bbox, 0.03), cellM, {
      signal, makeSampler, fallback: tiles,
      onProgress: (t, f) => busy(t, Math.min(0.22, f || 0.1)),
      onWarn: (t) => S.demWarnings.push(t),
    });
  }
  if (!dem) dem = await tiles();
  dem.bbox = expand(plan.bbox, 0.03);
  S.dem = dem; S.demKey = key; S.demCellM = cellM;
  return S.dem;
}

async function ensureWater(plan, signal) {
  const p = S.params;
  if (!p.water.sea && !p.water.lakes && p.water.rivers === 'off') return { source: null, sea: null, lakes: [], rivers: [] };
  const W = S.water;
  const same = W && W.source === plan.source && covers(W.bbox, plan.bbox) && (plan.source === 'osm' ? W.streams === !!p.water.streams && W.minPerim <= minPerimeter(plan.scale) * 1.01 : Math.abs(Math.log(W.groundW / p.groundWidth)) < 0.15);
  if (same) return W;
  const bbox = expand(plan.bbox, 0.12);
  let w;
  if (plan.source === 'osm') {
    const minPerim = minPerimeter(plan.scale);
    const res = await fetchOverpass(buildQuery(bbox, minPerim, { streams: p.water.streams }), { signal, busy: (t) => busy(t, 0.25) });
    const pw = parseWater(res.json);
    w = { source: 'osm', bbox, minPerim, streams: !!p.water.streams, sea: pw.coast.length ? { coast: pw.coast } : null, lakes: pw.lakes, rivers: pw.rivers, server: res.server };
  } else {
    const ne = await fetchNaturalEarth(bbox, plan.source, p.center.lat, p.groundWidth, { signal, busy: (t) => busy(t, 0.25) });
    w = { source: plan.source, bbox, groundW: p.groundWidth, sea: ne.sea, lakes: ne.lakes, rivers: ne.rivers };
  }
  S.water = w;
  return w;
}

function runWorker(msg, transfer, onProgress) {
  return new Promise((resolve, reject) => {
    const w = S.worker;
    const id = Math.random().toString(36).slice(2);
    const onMsg = (ev) => {
      const m = ev.data;
      if (m.type === 'progress') { onProgress && onProgress(m); return; }
      if (m.id && m.id !== id && m.type !== 'built') return;
      w.removeEventListener('message', onMsg);
      w.removeEventListener('error', onErr);
      if (m.type === 'error') reject(new Error(m.message));
      else resolve(m);
    };
    const onErr = (ev) => { w.removeEventListener('message', onMsg); reject(new Error(ev.message || 'Rechenprozess abgebrochen')); };
    w.addEventListener('message', onMsg);
    w.addEventListener('error', onErr);
    w.postMessage({ ...msg, id }, transfer || []);
  });
}

async function build() {
  if (S.busy) return;
  fromUI();
  $('err').hidden = true;
  setBusy(true);
  const abort = new AbortController();
  S.abort = abort;
  try {
    const plan = planGeometry(S.params);
    const dem = await ensureDem(plan, abort.signal);
    const water = await ensureWater(plan, abort.signal);
    busy('Modell rechnen …', 0.3);
    if (S.worker) S.worker.terminate();
    S.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    const t0 = performance.now();
    if (S.params.gpx.enabled && !S.track) throw new Error('Strecke (GPX) ist eingeschaltet, aber es ist keine GPX-Datei geladen.');
    const track = S.params.gpx.enabled ? S.track : null;
    const res = await runWorker({ type: 'build', params: JSON.parse(JSON.stringify(S.params)), dem, water, track }, [], (m) => busy(`${m.step} …`, 0.3 + m.frac * 0.68));
    res.warnings = [...(S.demWarnings || []).map((w) => 'Amtliches Gelände nicht genutzt – ' + w), ...res.warnings];
    S.built = { ...res, params: JSON.parse(JSON.stringify(S.params)), ms: performance.now() - t0 };
    showResult();
    S.preview.show(res.meshes, S.params.filaments.map((f) => f.color));
    showTab('3d');
  } catch (e) {
    if (e.name !== 'AbortError') {
      $('err').textContent = e.message || String(e);
      $('err').hidden = false;
      console.error(e);
    }
  } finally {
    setBusy(false);
    S.abort = null;
  }
}

function cancel() {
  if (S.abort) S.abort.abort();
  if (S.worker) { S.worker.terminate(); S.worker = null; S.built = null; $('out').hidden = true; }
  setBusy(false);
}

function showResult() {
  const b = S.built, r = b.report, m = b.meta, p = b.params;
  const dl = $('stats');
  dl.innerHTML = '';
  const add = (k, v) => { const dt = document.createElement('dt'); dt.textContent = k; const dd = document.createElement('dd'); dd.textContent = v; dl.append(dt, dd); };
  const outerW = p.width, outerH = p.shape === 'rect' ? p.height : p.shape === 'hex' ? p.width * Math.sqrt(3) / 2 : p.width;
  add('Größe', `${fmt(outerW)} × ${fmt(outerH)} × ${fmt(r.height_mm, 1)} mm`);
  add('Maßstab', `1:${fmtInt(m.ratio)}`);
  add('Überhöhung', `${fmtFactor(m.exaggeration)}${m.reliefMode === 'auto' ? ' (automatisch)' : ''} · Relief ${fmt(m.reliefMM, 1)} mm`);
  add('Gelände', `${fmtInt(m.lo)} bis ${fmtInt(m.hi)} m${m.sea ? ' (Meer = 0 m)' : ''}`);
  add('Gewässer', [m.sea && 'Meer', m.lakes && `${m.lakes} Seen (${m.flatLakes} eben)`, m.rivers && 'Flüsse'].filter(Boolean).join(', ') || 'keine');
  if (m.slope) add('Steile Hänge', `${m.slope.share} % der Landfläche, ab ${fmt(m.slope.modelDeg, 1)}° im Modell (${fmt(m.slope.realDeg, 1)}° in der Natur)`);
  if (m.gpx) add('Strecke', `${fmt(m.gpx.distKm, m.gpx.distKm < 100 ? 1 : 0)} km${m.gpx.up != null ? `, ${fmtInt(m.gpx.up)} m bergauf` : ''}${m.gpx.durationS ? `, ${fmt(m.gpx.durationS / 3600, 1)} h` : ''} · ${{ color: 'farbig', raise: 'erhaben', carve: 'eingetieft' }[m.gpxStyle]}`);
  if (m.keyholes || m.feet) add('Halterung', [m.keyholes && `${m.keyholes} Schlüssellöcher (Rahmen ${fmt(m.frameZ, 1)} mm)`, m.feet && '2 Standfüße auf Platte 2'].filter(Boolean).join(', '));
  add('Material', `ca. ${fmt(r.material_g)} g${r.tower_g ? ` (davon Turm ${fmt(r.tower_g)} g, Spülen ${fmt(r.purge_g)} g)` : ''}`);
  add('Druckzeit', `ca. ${Math.floor(r.time_s / 3600)} h ${Math.round((r.time_s % 3600) / 60)} min`);
  add('Farbwechsel', fmt(r.swaps));
  add('Teile', r.parts.map((q) => `${q.name} (F${q.filament})`).join(', '));
  add('Rechenzeit', `${fmt(b.ms / 1000, 1)} s`);
  const ul = $('warns');
  ul.innerHTML = '';
  for (const w of [...b.warnings, ...r.issues.map((x) => 'Prüfung: ' + x)]) { const li = document.createElement('li'); li.textContent = w; ul.appendChild(li); }
  const cr = [];
  for (const c of (m.demCredits || []).filter(Boolean)) cr.push('Höhendaten: ' + c);
  if ((m.demCredits || [null]).includes(null)) cr.push('Höhendaten: Terrain Tiles (Mapzen, AWS Open Data). Europe terrain data produced using Copernicus data and information funded by the European Union – EU-DEM layers. SRTM, GMTED2010 and 3DEP terrain data courtesy of the U.S. Geological Survey. Global ETOPO1 terrain data: U.S. National Oceanic and Atmospheric Administration. (Weitere Länder: DATENQUELLEN.md)');
  if (m.source === 'osm') cr.push('Gewässer: © OpenStreetMap-Mitwirkende, verfügbar unter der Open Database License (ODbL), openstreetmap.org/copyright');
  else if (m.source) cr.push('Gewässer: Natural Earth (naturalearthdata.com), gemeinfrei');
  $('credits').textContent = cr.join('\n');
  $('out').hidden = false;
  $('stale').hidden = true;
  $('reliefInfo').textContent = `Letztes Modell: ${fmtFactor(m.exaggeration)}, Relief ${fmt(m.reliefMM, 1)} mm, Gelände ${fmtInt(m.lo)}–${fmtInt(m.hi)} m.`;
}

const safeName = (s) => (String(s || 'Topografie').replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/Ä/g, 'Ae').replace(/Ö/g, 'Oe').replace(/Ü/g, 'Ue').replace(/ß/g, 'ss')
  .normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'Topografie');

function download(bytes, name, type) {
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function exportFile(kind) {
  if (!S.built || !S.worker || S.busy) return;
  const base = `Topografie_${safeName(S.built.params.name)}`;
  try {
    busy('Datei schreiben …', 0.5);
    if (kind === '3mf') {
      const thumbs = await S.preview.thumbnails();
      const m = await runWorker({ type: 'export3mf', thumbs }, []);
      download(m.bytes, base + '.3mf', 'model/3mf');
    } else if (kind === 'stl') {
      const m = await runWorker({ type: 'exportStl' }, []);
      download(m.bytes, base + '_STL.zip', 'application/zip');
    } else {
      const m = await runWorker({ type: 'report' }, []);
      download(new TextEncoder().encode(m.text), base + '_Pruefbericht.txt', 'text/plain');
    }
  } catch (e) {
    $('err').textContent = e.message; $('err').hidden = false;
  } finally {
    $('busy').hidden = true;
  }
}

function showTab(t) {
  for (const b of document.querySelectorAll('.tabs button')) b.classList.toggle('on', b.dataset.tab === t);
  $('map').hidden = t !== 'map';
  $('three').hidden = t !== '3d';
  if (t === 'map') map.invalidateSize();
  else S.preview.resize();
}

// ---------------------------------------------------------------------------
// Ereignisse
// ---------------------------------------------------------------------------
function wire() {
  $('btnSearch').onclick = doSearch;
  $('q').addEventListener('keydown', (e) => { if (e.key === 'Enter') doSearch(); });
  $('kmRange').oninput = () => { $('km').value = rangeToKm(+$('kmRange').value); changed(); };
  $('kmRange').onchange = () => drawArea(true);
  $('km').onchange = () => { $('kmRange').value = kmToRange(num('km', 1, 6000, 60)); changed(); drawArea(true); };
  for (const b of $('kmPresets').querySelectorAll('button')) b.onclick = () => { $('km').value = b.dataset.km; $('kmRange').value = kmToRange(+b.dataset.km); changed(); drawArea(true); };
  for (const b of $('shape').querySelectorAll('button')) b.onclick = () => { S.params.shape = b.dataset.v; segSet('shape', b.dataset.v); changed(); drawArea(true); };
  for (const b of $('reliefMode').querySelectorAll('button')) b.onclick = () => { S.params.relief.mode = b.dataset.v; changed(); };
  $('reliefF').addEventListener('change', () => { S.params.relief.mode = 'factor'; });
  $('reliefH').oninput = () => { $('reliefHn').value = $('reliefH').value; changed(); };
  $('reliefHn').onchange = () => { $('reliefH').value = $('reliefHn').value; changed(); };
  $('textTop').addEventListener('input', () => { $('textTop').dataset.auto = '0'; });
  $('btnCoords').onclick = () => { $('textBottom').value = fmtCoord(S.params.center.lat, S.params.center.lon); changed(); };
  $('preset').onchange = () => applyPreset($('preset').value);
  $('btnAddFil').onclick = () => {
    if (S.params.filaments.length >= 4) return;
    S.params.filaments.push({ color: '#8E9089', label: 'Grau', kind: 'PLA' });
    $('preset').value = '';
    renderFilaments(); changed();
  };
  for (const id of ['name', 'width', 'height', 'reliefF', 'base', 'smooth', 'official', 'slopeOn', 'slopeShare', 'gpxOn', 'gpxStyle', 'gpxWidth', 'gpxMarkers', 'gpxName', 'gpxDate', 'gsDist', 'gsElev', 'gsTime', 'gsDate', 'keyOn', 'feetOn', 'wSea', 'wLakes', 'wRivers', 'wRiverW', 'wStreams', 'frameOn', 'frameW', 'frameH', 'textTop', 'textBottom', 'font', 'backOn', 'backCustom']) {
    $(id).addEventListener('change', () => { changed(); if (['width', 'height', 'frameOn', 'frameW'].includes(id)) drawArea(true); });
  }
  $('slopeOn').addEventListener('change', () => { if ($('slopeOn').checked) { S.params.slope.enabled = true; ensureRoleColor('rock'); } });
  $('slopeShare').oninput = () => { S.params.slope.share = +$('slopeShare').value; extrasUI(); };
  $('gpxFile').onchange = () => { const f = $('gpxFile').files[0]; if (f) loadGpx(f); };
  $('gpxFit').onclick = fitToTrack;
  $('gpxOn').addEventListener('change', () => { if ($('gpxOn').checked && $('gpxStyle').value === 'color') { S.params.gpx.enabled = true; ensureRoleColor('track'); } });
  $('gpxStyle').addEventListener('change', () => { if ($('gpxStyle').value === 'color') ensureRoleColor('track'); });
  $('btnBuild').onclick = build;
  $('btnCancel').onclick = cancel;
  $('dl3mf').onclick = () => exportFile('3mf');
  $('dlStl').onclick = () => exportFile('stl');
  $('dlRep').onclick = () => exportFile('rep');
  for (const b of document.querySelectorAll('.tabs button')) b.onclick = () => showTab(b.dataset.tab);
  $('btnSave').onclick = () => {
    fromUI();
    const txt = JSON.stringify({ generator: 'Topografie-Generator', version: VERSION, saved: new Date().toISOString(), params: S.params, track: S.params.gpx.enabled ? S.track : null });
    download(new TextEncoder().encode(txt), `Topografie_${safeName(S.params.name)}_Einstellungen.json`, 'application/json');
  };
  $('fileLoad').onchange = async () => {
    const f = $('fileLoad').files[0];
    if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      S.params = withDefaults({ ...(j.params || j), pv: 2 });
      S.track = j.track || null;
      toUI();
      drawArea(true);
    } catch (e) {
      $('err').textContent = 'Datei nicht lesbar: ' + e.message; $('err').hidden = false;
    }
    $('fileLoad').value = '';
  };
}

S.preview = new Preview($('three'));
toUI();
wire();
drawArea(true);
window.__topo = S; // für Tests
