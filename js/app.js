// app.js – Oberfläche: Gebiet wählen, Einstellungen, Daten laden, Rechenprozess, Vorschau, Downloads.
import { planGeometry, makeProjection, withDefaults, fmtInt, fmtCoord, VERSION, OSM_MAX_M, OFFICIAL_MAX_M, autoFactor, chosenFactor, fmtFactor, FACTOR_CHIPS, AUTO_REAL_KM, autoSnowLine, autoTreeLine, snowLines, peakSnowLine } from './proj.js';
import { searchPlaces, parseCoords, fetchDem, chooseZoom, buildQuery, fetchOverpass, parseWater, fetchNaturalEarth, minPerimeter, fetchPois, PEAKS_OSM_MAX_M, PLACES_OSM_MAX_M, fetchLifts, LIFTS_MAX_M } from './data.js';
import { candidates as officialCandidates, loadTerrain, makeSampler } from './lib/amtlich.js';
import { Preview } from './preview.js';
import { parseGpx, trackStats, trackBbox, statLines, fmtDate } from './gpx.js';

const $ = (id) => document.getElementById(id);
const fmt = (v, d = 0) => Number(v).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });

// Farbvorlagen aus der Standardpalette (Wissensspeicher Dokument 08), alle Bambu PLA Matte:
// Ivory White, Marine Blue, Charcoal, Grass Green, Scarlet Red, Ash Gray, Desert Tan, Caramel
const C = {
  weiss: ['#FFFFFF', 'Ivory White', 'PLA-Matte'], blau: ['#0078BF', 'Marine Blue', 'PLA-Matte'], schwarz: ['#000000', 'Charcoal', 'PLA-Matte'],
  gruen: ['#61C680', 'Grass Green', 'PLA-Matte'], rot: ['#DE4343', 'Scarlet Red', 'PLA-Matte'], grau: ['#9B9EA0', 'Ash Gray', 'PLA-Matte'],
  beige: ['#E8DBB7', 'Desert Tan', 'PLA-Matte'], braun: ['#AE835B', 'Caramel', 'PLA-Matte'],
};
const PRESETS = {
  standard: { label: 'Standard – Grün, Blau, weiße Gipfel', filaments: [C.gruen, C.blau, C.weiss], slots: { land: 1, water: 2, frame: 1, text: 3, snow: 3, rock: 3, track: 1, mark: 1, poi: 1, lift: 1 }, snow: true, rock: false },
  alpin: { label: 'Alpin – Grün, Blau, Fels grau, weiße Gipfel', filaments: [C.gruen, C.blau, C.grau, C.weiss], slots: { land: 1, water: 2, frame: 1, text: 4, snow: 4, rock: 3, track: 4, mark: 4, poi: 4, lift: 2 }, snow: true, rock: true },
  zweifarbig: { label: 'Zweifarbig – Weiß, Wasser blau', filaments: [C.weiss, C.blau], slots: { land: 1, water: 2, frame: 1, text: 2, snow: 1, rock: 1, track: 1, mark: 1, poi: 1, lift: 1 }, snow: false, rock: false },
  klassisch: { label: 'Klassisch – Weiß, Blau, schwarzer Rahmen', filaments: [C.weiss, C.blau, C.schwarz], slots: { land: 1, water: 2, frame: 3, text: 1, snow: 1, rock: 1, track: 3, mark: 3, poi: 3, lift: 3 }, snow: false, rock: false },
  sand: { label: 'Sand – Beige, Blau, braune Höhen', filaments: [C.beige, C.blau, C.braun, C.weiss], slots: { land: 1, water: 2, frame: 1, text: 2, snow: 4, rock: 3, track: 3, mark: 3, poi: 3, lift: 3 }, snow: true, rock: true },
  nacht: { label: 'Nacht – Schwarz, Blau, Weiß', filaments: [C.schwarz, C.blau, C.weiss], slots: { land: 1, water: 2, frame: 1, text: 3, snow: 3, rock: 3, track: 3, mark: 3, poi: 3, lift: 3 }, snow: true, rock: false },
  einfarbig: { label: 'Einfarbig – nur Relief', filaments: [C.weiss], slots: { land: 1, water: 1, frame: 1, text: 1, snow: 1, rock: 1, track: 1, mark: 1, poi: 1, lift: 1 }, snow: false, rock: false },
};
const KINDS = [['PLA-Matte', 'PLA Matte'], ['PLA', 'PLA Basic'], ['PETG-HF', 'PETG HF']];
// Zuordnung Teil → Filament; when: nur zeigen, wenn die Funktion eingeschaltet ist
const SLOT_ROWS = [
  ['land', 'Gelände'], ['water', 'Gewässer'],
  ['rock', 'Fels', (p) => p.rock.enabled], ['snow', 'Schnee', (p) => p.snow.enabled],
  ['track', 'GPX-Strecke', (p) => p.gpx.enabled], ['poi', 'Gipfel und Orte', (p) => p.poi.peaks || p.poi.places], ['lift', 'Skilifte', (p) => p.lifts.enabled], ['mark', 'Markierung', (p) => p.mark.enabled],
  ['frame', 'Rahmen und Füße'], ['text', 'Schrift'],
];
const ROLE_COLOR = { snow: C.weiss, rock: C.grau, track: C.rot, mark: C.rot, poi: C.schwarz, lift: C.schwarz };
const PV = 4; // Stand der gespeicherten Einstellungen
const isPhone = () => window.matchMedia('(max-width: 760px)').matches || (window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 820);
/** Detailgrad für die Rechnung: automatisch = auf Handys und schwachen Geräten „mittel“. */
const effectiveDetail = (p) => p.detail !== 'auto' ? p.detail : (isPhone() || (navigator.deviceMemory && navigator.deviceMemory <= 4) ? 'mid' : 'high');

/** Gespeicherte Einstellungen älterer Versionen übernehmen. */
function migrate(saved) {
  if (!saved) return saved;
  // 1.0: Relief auf die automatische Überhöhung umstellen
  if (!saved.pv) saved.relief = { ...(saved.relief || {}), mode: 'auto' };
  // 2.0: Hangneigung entfällt (jetzt Höhenstufen)
  if (!saved.pv || saved.pv < 3) {
    delete saved.slope;
    if (saved.slots) { delete saved.slots.rock; }
  }
  // 4.0: Höhenstufen in Prozent → Schnee und Fels in Metern; neue Standardfarben (Grün, Blau, Weiß, PLA Matte)
  if (!saved.pv || saved.pv < 4) {
    delete saved.zones;
    delete saved.filaments;
    delete saved.slots;
  }
  return { ...saved, pv: PV };
}

const S = { params: withDefaults({ pv: PV }), track: null, dem: null, water: null, pois: null, worker: null, built: null, abort: null, busy: false, lands: null };
S.params.pv = PV;
try {
  const saved = JSON.parse(localStorage.getItem('topografie.params') || 'null');
  if (saved) S.params = withDefaults(migrate(saved));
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
const landLayer = L.layerGroup().addTo(map);
const MK_SYM = { heart: '♥', star: '★', pin: '📍', dot: '●' };
const markIcon = (shape) => L.divIcon({ className: 'mkIcon', html: MK_SYM[shape] || '♥', iconSize: [30, 30], iconAnchor: shape === 'pin' ? [15, 28] : [15, 15] });
const markMarker = L.marker([0, 0], { draggable: true, autoPan: true, icon: markIcon('heart'), title: 'Markierung – ziehen zum Verschieben', zIndexOffset: 1000 });
markMarker.on('dragend', () => {
  const ll = markMarker.getLatLng();
  S.params.mark.lat = +ll.lat.toFixed(6);
  S.params.mark.lon = +(((ll.lng + 540) % 360) - 180).toFixed(6);
  changed();
});
let programmatic = false;

/** Markierung auf der Karte zeigen bzw. verstecken. */
function updateMarkMarker() {
  const m = S.params.mark;
  if (!m.enabled) { markMarker.remove(); return; }
  if (!Number.isFinite(m.lat)) { m.lat = S.params.center.lat; m.lon = S.params.center.lon; }
  markMarker.setLatLng([m.lat, m.lon]);
  if (markMarker._shape !== m.shape) { markMarker.setIcon(markIcon(m.shape)); markMarker._shape = m.shape; }
  if (!map.hasLayer(markMarker)) markMarker.addTo(map);
}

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
  $('detail').value = p.detail || 'auto';
  $('snowOn').checked = !!p.snow.enabled;
  $('snowPeaks').checked = !!p.snow.peaks;
  $('rockOn').checked = !!p.rock.enabled;
  $('liftOn').checked = !!p.lifts.enabled;
  $('liftDrag').checked = !!p.lifts.drag;
  $('pkOn').checked = !!p.poi.peaks;
  $('pkCount').value = p.poi.peakCount;
  $('pkNames').checked = !!p.poi.peakNames;
  $('plOn').checked = !!p.poi.places;
  $('plCount').value = p.poi.placeCount;
  $('plNames').checked = !!p.poi.placeNames;
  $('mkOn').checked = !!p.mark.enabled;
  segSet('mkShape', p.mark.shape);
  $('mkSize').value = p.mark.size;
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
  landInfo();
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
  p.detail = $('detail').value;
  p.snow.enabled = $('snowOn').checked;
  p.snow.peaks = $('snowPeaks').checked;
  p.rock.enabled = $('rockOn').checked;
  p.lifts.enabled = $('liftOn').checked;
  p.lifts.drag = $('liftDrag').checked;
  p.poi.peaks = $('pkOn').checked;
  p.poi.peakCount = Math.round(num('pkCount', 1, 15, 5));
  p.poi.peakNames = $('pkNames').checked;
  p.poi.places = $('plOn').checked;
  p.poi.placeCount = Math.round(num('plCount', 1, 15, 6));
  p.poi.placeNames = $('plNames').checked;
  p.mark.enabled = $('mkOn').checked;
  p.mark.size = num('mkSize', 5, 25, 10);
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
  if (S.lands && !sameArea(S.lands.key, 0.25)) clearLands('Ausschnitt geändert – zum Ausblenden die Landmassen neu zeigen lassen. Die bisherige Auswahl bleibt bestehen.');
  renderSlotsIfNeeded();
  if (S.built) $('stale').hidden = JSON.stringify(S.built.params) === JSON.stringify(S.params);
}

/** Höhenstufen, GPX, Gipfel und Orte, Markierung, Halterung: Sichtbarkeit und Hinweise */
function extrasUI() {
  const p = S.params;
  zonesUI();
  $('pkRow').hidden = !p.poi.peaks;
  $('plRow').hidden = !p.poi.places;
  const src = (osmMax) => (p.groundWidth <= osmMax ? 'OpenStreetMap' : 'Natural Earth');
  $('poiInfo').textContent = p.poi.peaks || p.poi.places
    ? `Es kommen die höchsten Gipfel bzw. größten Orte mit genug Abstand zueinander aufs Modell; Namen nur, wo Platz ist. Daten: ${[p.poi.peaks && `Gipfel aus ${src(PEAKS_OSM_MAX_M)}`, p.poi.places && `Orte aus ${src(PLACES_OSM_MAX_M)}`].filter(Boolean).join(', ')}.`
    : 'Gipfel als kleines Dreieck, Orte als Punkt – jeweils mit Namen, erhaben auf dem Gelände.';
  $('liftBox').hidden = !p.lifts.enabled;
  $('liftInfo').textContent = p.groundWidth > LIFTS_MAX_M
    ? `Skilifte nur bis ${fmtInt(LIFTS_MAX_M / 1000)} km Kartenbreite – darüber wären sie nur ein paar Millimeter lang.`
    : 'Lifte und Seilbahnen aus OpenStreetMap, 0,6 mm erhaben, Linie 0,8 mm, Stationen als kleine Quadrate. In eigener Farbe kosten sie am Hang einen Farbwechsel je Schicht, in Landfarbe keinen.';
  const det = effectiveDetail(p);
  $('detailInfo').textContent = p.detail === 'auto'
    ? `Jetzt: ${{ high: 'hoch', mid: 'mittel' }[det]}${det === 'mid' ? ' – auf diesem Gerät rechnet das etwa doppelt so schnell; für den Druck reicht es meist' : ''}.`
    : det === 'high' ? 'Feinste Stufe – auf dem Handy dauert das länger und braucht mehr Speicher.' : det === 'mid' ? 'Etwa doppelt so schnell wie „hoch“, kaum sichtbarer Unterschied im Druck.' : 'Gröber, aber schnell – wenn das Gerät sonst abbricht.';
  $('mkBox').hidden = !p.mark.enabled;
  $('mkSizeV').textContent = `${fmt(p.mark.size)} mm breit`;
  updateMarkMarker();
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

/** Schnee und Fels: Grenzen in Metern (automatisch nach Breitengrad), Anteil weiß bzw. grau, wenn Höhen bekannt sind. */
function zonesUI() {
  const p = S.params, L = snowLines(p);
  $('snowBox').hidden = !p.snow.enabled;
  $('rockBox').hidden = !p.rock.enabled;
  segSet('snowMode', p.snow.auto ? 'auto' : 'm');
  segSet('rockMode', p.rock.auto ? 'auto' : 'm');
  for (const [id, v] of [['snowM', L.snow], ['snowMn', L.snow], ['rockM', L.rock], ['rockMn', L.rock]]) if (document.activeElement !== $(id)) $(id).value = v;
  const H = S.heights && sameArea(S.heights.key, 0.05) ? S.heights : null;
  const lat = fmt(Math.abs(p.center.lat), 1) + (p.center.lat >= 0 ? '° N' : '° S');
  const share = (m) => (H ? H.elev.filter((e) => e >= m).length / Math.max(1, H.elev.length) : null);
  const pct = (x) => (x < 0.001 ? '0 %' : x < 0.01 ? 'unter 1 %' : `${fmt(x * 100)} %`);
  let t = p.snow.auto ? `Automatisch für ${lat}: ${fmtInt(L.snow)} m (Schneegrenze; Alpen knapp unter 3.000 m, Norwegen 900–1.600 m).` : `Eigene Höhe: ${fmtInt(L.snow)} m – automatisch wären es ${fmtInt(autoSnowLine(p.center.lat))} m.`;
  if (H) {
    const sh = share(L.snow);
    if (sh > 0.002) t += ` Weiß wird etwa ${pct(sh)} des Landes.`;
    else if (p.snow.peaks) { const pm = peakSnowLine(H.elev, p.snow.share || 15); t += ` Nichts reicht so hoch (höchster Punkt ${fmtInt(H.hi)} m) – weiß werden die Gipfel ab etwa ${fmtInt(pm)} m (${pct(share(pm))} des Landes).`; }
    else t += ` Nichts reicht so hoch (höchster Punkt ${fmtInt(H.hi)} m) – keine weißen Gipfel.`;
  }
  $('snowInfo').textContent = t;
  let r = p.rock.auto ? `Automatisch für ${lat}: ${fmtInt(L.rock)} m (Baumgrenze; Alpen etwa 1.700–2.200 m).` : `Eigene Höhe: ${fmtInt(L.rock)} m – automatisch wären es ${fmtInt(autoTreeLine(p.center.lat))} m.`;
  if (H) r += ` Grau wird etwa ${pct(Math.max(0, share(L.rock) - (p.snow.enabled ? share(L.snow) : 0)))} des Landes.`;
  $('rockInfo').textContent = r;
  $('heightInfo').textContent = H ? `Gelände im Ausschnitt: ${fmtInt(H.lo)} bis ${fmtInt(H.hi)} m (geprüft${H.fromModel ? ' beim letzten Erzeugen' : ''}).` : 'Lädt die Höhendaten und zeigt vorab, wie viel weiß bzw. grau wird – auch beim Schieben der Regler.';
  $('btnHeights').hidden = !(p.snow.enabled || p.rock.enabled);
}

/** Höhen im Ausschnitt (Stichprobe aus den geladenen Höhendaten) für die Vorab-Anzeige von Schnee und Fels. */
function sampleHeights(plan, dem, fromModel = false) {
  const sample = makeSampler(dem);
  const { innerW, innerH } = plan.dims, n = 90, elev = [];
  const inShape = (x, y) => (S.params.shape === 'circle' ? Math.hypot(x / (innerW / 2), y / (innerW / 2)) <= 1 : true);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i / (n - 1) - 0.5) * innerW, y = (j / (n - 1) - 0.5) * innerH;
    if (!inShape(x, y)) continue;
    const [lat, lon] = plan.proj.toLatLon(x, y);
    const e = sample(lat, lon);
    if (Number.isFinite(e) && e > 0.5) elev.push(e); // Meer grob ausgenommen
  }
  if (!elev.length) return null;
  let lo = Infinity, hi = -Infinity;
  for (const e of elev) { if (e < lo) lo = e; if (e > hi) hi = e; }
  return { elev, lo, hi, key: areaKey(), fromModel };
}

async function checkHeights() {
  if (S.busy) return;
  fromUI();
  setBusy(true);
  const abort = new AbortController();
  S.abort = abort;
  try {
    const P = { ...S.params, detail: 'low' };
    const plan = planGeometry(P);
    const dem = await ensureDem(plan, abort.signal);
    S.heights = sampleHeights(plan, dem);
    zonesUI();
  } catch (e) {
    if (e.name !== 'AbortError') { $('err').textContent = e.message; $('err').hidden = false; }
  } finally {
    setBusy(false);
    S.abort = null;
  }
}

/** Ausschnitt merken bzw. prüfen, ob ein gemerkter Ausschnitt noch ungefähr passt (Mitte bis tol × Breite verschoben). */
const areaKey = () => { const p = S.params; return { k: [Math.round(p.groundWidth), p.shape, p.width, p.height, p.water.sea].join('|'), lat: p.center.lat, lon: p.center.lon }; };
function sameArea(a, tol) {
  if (!a) return false;
  const p = S.params, b = areaKey();
  if (a.k !== b.k) return false;
  const dx = (a.lon - b.lon) * 111320 * Math.cos((b.lat * Math.PI) / 180), dy = (a.lat - b.lat) * 110540;
  return Math.hypot(dx, dy) <= tol * p.groundWidth;
}

// ---------------------------------------------------------------------------
// Landmassen ausblenden (Inseln, fremde Küsten)
// ---------------------------------------------------------------------------
function landSel() {
  const l = S.params.land;
  return !!(l.keepOnly || (l.drop && l.drop.length));
}

function landInfo(text) {
  const l = S.params.land;
  const st = l.keepOnly ? `Nur die Landmasse in der Mitte${l.keep.length ? ` und ${l.keep.length} weitere` : ''} bleibt.` : l.drop.length ? `${l.drop.length} Landmasse${l.drop.length > 1 ? 'n' : ''} ausgeblendet (wird zu Meer).` : '';
  $('landInfo').textContent = text || [st, 'Zeigt die Landmassen auf der Karte. Antippen blendet eine Landmasse aus – sie wird zu Meer. Nochmal antippen holt sie zurück.'].filter(Boolean).join(' ');
  $('btnLandAll').hidden = !landSel();
}

function clearLands(note) {
  if (!S.lands) return;
  landLayer.clearLayers();
  S.lands = null;
  $('btnLand').textContent = 'Landmassen zeigen';
  landInfo(note);
}

/** Auswahl aus dem Kartenzustand ableiten (Modus „nur Mitte“ bleibt erhalten, solange die Mitte nicht ausgeblendet ist). */
function landFromState() {
  const L0 = S.lands, l = S.params.land;
  const main = L0.comps.find((c) => c.id === L0.mainId);
  if (l.keepOnly && main && !main.dropped) {
    l.keep = L0.comps.filter((c) => !c.dropped && c.id !== L0.mainId).map((c) => c.seed);
    l.drop = [];
  } else {
    l.keepOnly = null; l.keep = [];
    l.drop = L0.comps.filter((c) => c.dropped).map((c) => c.seed);
  }
}

function drawLands() {
  landLayer.clearLayers();
  if (!S.lands) return;
  for (const c of S.lands.comps) {
    const poly = L.polygon(c.rings, {
      color: c.dropped ? '#0086D6' : '#2f6b4f', weight: c.dropped ? 1 : 2, dashArray: c.dropped ? '4 4' : null,
      fillColor: c.dropped ? '#0086D6' : '#2f6b4f', fillOpacity: c.dropped ? 0.45 : 0.12,
    });
    poly.bindTooltip(c.dropped ? 'ausgeblendet – antippen zum Einblenden' : 'antippen zum Ausblenden', { sticky: true, className: 'landTip' });
    poly.on('click', (ev) => {
      L.DomEvent.stopPropagation(ev);
      c.dropped = !c.dropped;
      landFromState();
      drawLands();
      landInfo();
      changed();
    });
    poly.addTo(landLayer);
  }
}

/** Landmassen im Ausschnitt bestimmen (aus den Meer-Daten, ohne Höhen) und auf der Karte zeigen. */
async function showLands() {
  if (S.busy) return;
  const p = S.params;
  if (!p.water.sea) { landInfo('Das Meer ist ausgeschaltet (Schritt 4) – ohne Meer ist alles eine Landmasse.'); return; }
  fromUI();
  setBusy(true);
  const abort = new AbortController();
  S.abort = abort;
  try {
    const plan = planGeometry({ ...p, detail: 'low' });
    const water = await ensureWater(plan, abort.signal);
    busy('Landmassen bestimmen …', 0.6);
    if (!S.worker) S.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    const r = await runWorker({ type: 'landmasses', params: JSON.parse(JSON.stringify({ ...p, detail: 'low' })), water }, []);
    S.lands = { comps: r.comps, mainId: r.keepComp >= 0 ? r.keepComp : r.centerComp, key: areaKey() };
    $('btnLand').textContent = 'Anzeige schließen';
    if ($('map').hidden) showTab('map');
    drawLands();
    landInfo(r.comps.length <= 1 ? 'Im Ausschnitt gibt es nur eine Landmasse.' : null);
  } catch (e) {
    if (e.name !== 'AbortError') { $('err').textContent = e.message; $('err').hidden = false; }
  } finally {
    setBusy(false);
    S.abort = null;
  }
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

/** Eigene Farbe für eine Rolle (Schnee, Fels, Strecke, Markierung, Gipfel und Orte, Skilifte): fehlt sie, ein Filament ergänzen. */
function ensureRoleColor(role) {
  const p = S.params;
  // Schnee und Fels nie in Land- oder Wasserfarbe; Linien und Zeichen nur nicht in Landfarbe (Wasserfarbe darf
  // bleiben, wenn eine Vorlage sie so gewählt hat, z. B. Skilifte blau bei „Alpin“)
  const terrain = role === 'snow' || role === 'rock';
  const avoid = terrain ? [p.slots.land, p.slots.water] : [p.slots.land];
  if (role === 'snow' && p.rock.enabled) avoid.push(p.slots.rock);
  if (role === 'rock' && p.snow.enabled) avoid.push(p.slots.snow);
  if (!avoid.includes(p.slots[role]) && p.slots[role] <= p.filaments.length) return;
  const [color, label] = ROLE_COLOR[role];
  const same = p.filaments.findIndex((f, i) => f.color.toUpperCase() === color && !avoid.includes(i + 1) && (terrain || i + 1 !== p.slots.water));
  if (same >= 0) p.slots[role] = same + 1;
  else if (p.filaments.length < 4) {
    p.filaments.push({ color, label, kind: p.filaments[0].kind || 'PLA-Matte' });
    p.slots[role] = p.filaments.length;
  } else {
    const ids = p.filaments.map((_, i) => i + 1);
    const free = ids.find((i) => !avoid.includes(i) && i !== p.slots.water) || ids.find((i) => !avoid.includes(i));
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
  set(1, `${p.name || 'ohne Name'} · ${fmt(p.groundWidth / 1000, p.groundWidth < 1e4 ? 1 : 0)} km${p.land.keepOnly ? ' · nur Mitte' : p.land.drop.length ? ` · ${p.land.drop.length} ausgeblendet` : ''}`);
  set(2, `${{ square: 'Quadrat', rect: 'Rechteck', circle: 'Kreis', hex: 'Sechseck' }[p.shape]} ${p.shape === 'rect' ? `${p.width} × ${p.height}` : p.width} mm`);
  set(3, (p.relief.mode === 'height' ? `${fmt(p.relief.height, 1)} mm Relief` : p.relief.mode === 'auto' ? `automatisch, ${fmtFactor(autoFactor(p.groundWidth))}` : fmtFactor(chosenFactor(p))) + (p.snow.enabled ? ` · Schnee ab ${fmtInt(snowLines(p).snow)} m` : '') + (p.rock.enabled ? ` · Fels ab ${fmtInt(snowLines(p).rock)} m` : ''));
  set(4, [p.water.sea && 'Meer', p.water.lakes && 'Seen', p.water.rivers !== 'off' && (p.water.rivers === 'color' ? 'Flüsse' : 'Flüsse eingetieft')].filter(Boolean).join(', ') || 'keine');
  set(5, p.frame.enabled ? [p.text.top, p.text.bottom].filter((s) => s && s.trim()).join(' / ') || 'Rahmen ohne Text' : 'ohne Rahmen');
  set(6, p.filaments.map((f) => f.label).join(', '));
  set(8, [p.poi.peaks && `${p.poi.peakCount} Gipfel`, p.poi.places && `${p.poi.placeCount} Orte`, p.lifts.enabled && 'Skilifte', p.mark.enabled && { heart: 'Herz', star: 'Stern', pin: 'Pin', dot: 'Punkt' }[p.mark.shape]].filter(Boolean).join(', ') || 'aus');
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
  // Vorlage anzeigen, wenn Farben und Zuordnung (noch) dazu passen
  const match = Object.entries(PRESETS).find(([, v]) => v.filaments.length === p.filaments.length
    && v.filaments.every(([c], i) => c.toUpperCase() === String(p.filaments[i].color).toUpperCase())
    && ['land', 'water', 'frame', 'text'].every((k) => v.slots[k] === p.slots[k]));
  sel.value = match ? match[0] : '';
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
  for (const [k, l, when] of SLOT_ROWS) {
    if (when && !when(p)) continue;
    const tr = st.insertRow();
    tr.insertCell().textContent = l;
    const s = document.createElement('select');
    p.filaments.forEach((f, i) => s.add(new Option(`F${i + 1} – ${f.label}`, String(i + 1))));
    s.value = String(Math.min(p.slots[k], p.filaments.length));
    s.onchange = () => { p.slots[k] = +s.value; $('preset').value = ''; recolor(); changed(); };
    tr.insertCell().appendChild(s);
  }
}

/** Zuordnungstabelle neu zeichnen, wenn sich die sichtbaren Zeilen geändert haben. */
function renderSlotsIfNeeded() {
  const sig = SLOT_ROWS.filter(([, , w]) => !w || w(S.params)).map(([k]) => k).join();
  if (sig !== S._slotSig) { S._slotSig = sig; renderFilaments(); }
}

function applyPreset(key) {
  const pr = PRESETS[key];
  if (!pr) return;
  S.params.filaments = pr.filaments.map(([color, label, kind]) => ({ color, label, kind }));
  S.params.slots = { ...pr.slots };
  S.params.snow.enabled = pr.snow;
  S.params.rock.enabled = pr.rock;
  toUI();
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
  S.params.land = { drop: [], keepOnly: null, keep: [] };
  if (S.params.mark.enabled) { S.params.mark.lat = S.params.center.lat; S.params.mark.lon = S.params.center.lon; }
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

async function ensureLifts(plan, signal) {
  const p = S.params;
  if (!p.lifts.enabled || p.groundWidth > LIFTS_MAX_M) return null;
  if (S.lifts && covers(S.lifts.bbox, plan.bbox)) return S.lifts.list;
  const bbox = expand(plan.bbox, 0.02);
  const list = await fetchLifts(bbox, { signal, busy: (t) => busy(t, 0.28) });
  S.lifts = { bbox, list };
  return list;
}

async function ensurePois(plan, signal) {
  const p = S.params;
  if (!p.poi.peaks && !p.poi.places) return null;
  const want = { peaks: !!p.poi.peaks, places: !!p.poi.places };
  const P = S.pois;
  const osmPk = p.groundWidth <= PEAKS_OSM_MAX_M, osmPl = p.groundWidth <= PLACES_OSM_MAX_M;
  const villages = (gw) => gw <= 25000;
  if (P && covers(P.bbox, plan.bbox) && (!want.peaks || P.peaksOk === osmPk) && (!want.places || (P.placesOk === osmPl && villages(P.groundW) === villages(p.groundWidth)))) return P;
  const bbox = expand(plan.bbox, 0.02);
  const r = await fetchPois(bbox, p.groundWidth, { ...want, signal, busy: (t) => busy(t, 0.27) });
  S.pois = { ...r, bbox, groundW: p.groundWidth, peaksOk: want.peaks ? osmPk : null, placesOk: want.places ? osmPl : null };
  return S.pois;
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
    const P = JSON.parse(JSON.stringify(S.params));
    P.detail = effectiveDetail(P);
    const plan = planGeometry(P);
    const dem = await ensureDem(plan, abort.signal);
    const water = await ensureWater(plan, abort.signal);
    let pois = null;
    let lifts = null;
    try { lifts = await ensureLifts(plan, abort.signal); } catch (e) {
      if (e.name === 'AbortError') throw e;
      S.poiWarning = 'Skilifte nicht geladen – ' + e.message;
    }
    try { pois = await ensurePois(plan, abort.signal); } catch (e) {
      if (e.name === 'AbortError') throw e;
      S.poiWarning = 'Gipfel und Orte nicht geladen – ' + e.message;
    }
    busy('Modell rechnen …', 0.3);
    if (S.worker) S.worker.terminate();
    S.worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    const t0 = performance.now();
    if (S.params.gpx.enabled && !S.track) throw new Error('Strecke (GPX) ist eingeschaltet, aber es ist keine GPX-Datei geladen.');
    const track = S.params.gpx.enabled ? S.track : null;
    const res = await runWorker({ type: 'build', params: P, dem, water, track, pois, lifts }, [], (m) => busy(`${m.step} …`, 0.3 + m.frac * 0.68));
    res.warnings = [...(S.demWarnings || []).map((w) => 'Amtliches Gelände nicht genutzt – ' + w), ...(S.poiWarning ? [S.poiWarning] : []), ...res.warnings];
    S.poiWarning = null;
    S.built = { ...res, params: JSON.parse(JSON.stringify(S.params)), detail: P.detail, ms: performance.now() - t0 };
    if (S.dem) { const h = sampleHeights(plan, S.dem, true); if (h) S.heights = h; }
    showResult();
    zonesUI();
    S.preview.show(res.meshes, S.params.filaments.map((f) => f.color));
    showTab('3d');
    if (isPhone()) { $('btnToOut').hidden = false; $('out').scrollIntoView({ behavior: 'smooth', block: 'start' }); }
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
  if (m.zones && m.zones.length) add('Schnee und Fels', m.zones.map((z) => `${z.key === 'snow' ? 'Schnee' : 'Fels'} ab ${fmtInt(z.m)} m${z.peaks ? ' (Gipfel trotzdem weiß)' : z.auto ? ' (automatisch)' : ''} – ${z.share < 0.1 ? 'kein' : `${fmt(z.share, z.share < 10 ? 1 : 0)} % des`} Landes, F${z.slot}${z.specks ? `, ${z.specks} winzige Flecken weggelassen` : ''}`).join('; '));
  if (m.lifts) add('Skilifte', `${m.lifts.count} eingezeichnet${m.lifts.total > m.lifts.count ? ` (${m.lifts.total - m.lifts.count} zu kurz bzw. Schlepplifte aus)` : ''}`);
  if (m.land && m.land.dropped) add('Landmassen', `${m.land.dropped} von ${m.land.total} ausgeblendet`);
  if (m.poi) add('Gipfel und Orte', [...m.poi.peaks, ...m.poi.places].join(', ') || 'keine im Ausschnitt');
  if (m.mark) add('Markierung', `${{ heart: 'Herz', star: 'Stern', pin: 'Pin', dot: 'Punkt' }[m.mark.shape] || m.mark.shape}, ${fmt(p.mark.size)} mm`);
  if (m.gpx) add('Strecke', `${fmt(m.gpx.distKm, m.gpx.distKm < 100 ? 1 : 0)} km${m.gpx.up != null ? `, ${fmtInt(m.gpx.up)} m bergauf` : ''}${m.gpx.durationS ? `, ${fmt(m.gpx.durationS / 3600, 1)} h` : ''} · ${{ color: 'farbig', raise: 'erhaben', carve: 'eingetieft' }[m.gpxStyle]}`);
  if (m.keyholes || m.feet) add('Halterung', [m.keyholes && `${m.keyholes} Schlüssellöcher (Rahmen ${fmt(m.frameZ, 1)} mm)`, m.feet && '2 Standfüße auf Platte 2'].filter(Boolean).join(', '));
  add('Material', `ca. ${fmt(r.material_g)} g${r.tower_g ? ` (davon Turm ${fmt(r.tower_g)} g, Spülen ${fmt(r.purge_g)} g)` : ''}`);
  add('Druckzeit', `ca. ${Math.floor(r.time_s / 3600)} h ${Math.round((r.time_s % 3600) / 60)} min`);
  add('Farbwechsel', fmt(r.swaps));
  add('Teile', r.parts.map((q) => `${q.name} (F${q.filament})`).join(', '));
  add('Rechenzeit', `${fmt(b.ms / 1000, 1)} s (Detailgrad ${{ high: 'hoch', mid: 'mittel', low: 'niedrig' }[b.detail] || b.detail})`);
  const ul = $('warns');
  ul.innerHTML = '';
  for (const w of [...b.warnings, ...r.issues.map((x) => 'Prüfung: ' + x)]) { const li = document.createElement('li'); li.textContent = w; ul.appendChild(li); }
  const cr = [];
  for (const c of (m.demCredits || []).filter(Boolean)) cr.push('Höhendaten: ' + c);
  if ((m.demCredits || [null]).includes(null)) cr.push('Höhendaten: Terrain Tiles (Mapzen, AWS Open Data). Europe terrain data produced using Copernicus data and information funded by the European Union – EU-DEM layers. SRTM, GMTED2010 and 3DEP terrain data courtesy of the U.S. Geological Survey. Global ETOPO1 terrain data: U.S. National Oceanic and Atmospheric Administration. (Weitere Länder: DATENQUELLEN.md)');
  if (m.source === 'osm') cr.push('Gewässer: © OpenStreetMap-Mitwirkende, verfügbar unter der Open Database License (ODbL), openstreetmap.org/copyright');
  else if (m.source) cr.push('Gewässer: Natural Earth (naturalearthdata.com), gemeinfrei');
  if (m.lifts && m.source !== 'osm') cr.push('Skilifte: © OpenStreetMap-Mitwirkende, verfügbar unter der Open Database License (ODbL), openstreetmap.org/copyright');
  if (m.poi && S.pois) {
    if (S.pois.sources.includes('osm') && m.source !== 'osm') cr.push('Gipfel und Orte: © OpenStreetMap-Mitwirkende, verfügbar unter der Open Database License (ODbL), openstreetmap.org/copyright');
    if (S.pois.sources.includes('ne') && !(m.source && m.source !== 'osm')) cr.push('Gipfel und Orte: Natural Earth (naturalearthdata.com), gemeinfrei');
  }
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

function toggleBig() {
  $('view').classList.toggle('big');
  setTimeout(() => { map.invalidateSize(); S.preview.resize(); }, 50);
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
  for (const id of ['name', 'width', 'height', 'reliefF', 'base', 'smooth', 'official', 'detail', 'snowOn', 'snowPeaks', 'rockOn', 'liftOn', 'liftDrag', 'pkOn', 'pkCount', 'pkNames', 'plOn', 'plCount', 'plNames', 'mkOn', 'gpxOn', 'gpxStyle', 'gpxWidth', 'gpxMarkers', 'gpxName', 'gpxDate', 'gsDist', 'gsElev', 'gsTime', 'gsDate', 'keyOn', 'feetOn', 'wSea', 'wLakes', 'wRivers', 'wRiverW', 'wStreams', 'frameOn', 'frameW', 'frameH', 'textTop', 'textBottom', 'font', 'backOn', 'backCustom']) {
    $(id).addEventListener('change', () => { changed(); if (['width', 'height', 'frameOn', 'frameW'].includes(id)) drawArea(true); });
  }
  $('snowOn').addEventListener('change', () => { if ($('snowOn').checked) { S.params.snow.enabled = true; ensureRoleColor('snow'); } });
  $('rockOn').addEventListener('change', () => { if ($('rockOn').checked) { S.params.rock.enabled = true; ensureRoleColor('rock'); } });
  $('liftOn').addEventListener('change', () => { if ($('liftOn').checked) ensureRoleColor('lift'); });
  for (const key of ['snow', 'rock']) {
    for (const b of $(key + 'Mode').querySelectorAll('button')) b.onclick = () => {
      const o = S.params[key];
      if (b.dataset.v === 'm' && o.auto) o.m = snowLines(S.params)[key];
      o.auto = b.dataset.v === 'auto';
      changed();
    };
    // Regler und Zahl: Anfassen schaltet auf „Eigene Höhe“
    const set = (v) => { const o = S.params[key]; o.auto = false; o.m = Math.max(0, Math.min(8000, Math.round(+v / 10) * 10)); zonesUI(); summaries(); };
    $(key + 'M').oninput = () => set($(key + 'M').value);
    $(key + 'M').onchange = changed;
    $(key + 'Mn').onchange = () => { set($(key + 'Mn').value); changed(); };
  }
  $('btnHeights').onclick = checkHeights;
  $('pkOn').addEventListener('change', () => { if ($('pkOn').checked) ensureRoleColor('poi'); });
  $('plOn').addEventListener('change', () => { if ($('plOn').checked) ensureRoleColor('poi'); });
  $('mkOn').addEventListener('change', () => {
    if (!$('mkOn').checked) return;
    const m = S.params.mark, plan = planGeometry(S.params);
    const inside = Number.isFinite(m.lat) && L.polygon(plan.inner).getBounds().contains([m.lat, m.lon]);
    if (!inside) { m.lat = S.params.center.lat; m.lon = S.params.center.lon; }
    ensureRoleColor('mark');
    updateMarkMarker();
  });
  for (const b of $('mkShape').querySelectorAll('button')) b.onclick = () => { S.params.mark.shape = b.dataset.v; segSet('mkShape', b.dataset.v); changed(); };
  $('mkSize').oninput = () => { S.params.mark.size = +$('mkSize').value; extrasUI(); };
  $('mkSize').onchange = changed;
  $('mkCenter').onclick = () => { S.params.mark.lat = S.params.center.lat; S.params.mark.lon = S.params.center.lon; changed(); };
  $('btnLand').onclick = () => (S.lands ? clearLands() : showLands());
  $('btnLandMid').onclick = () => { S.params.land = { drop: [], keepOnly: { ...S.params.center }, keep: [] }; changed(); showLands(); };
  $('btnLandAll').onclick = () => {
    S.params.land = { drop: [], keepOnly: null, keep: [] };
    if (S.lands) { for (const c of S.lands.comps) c.dropped = false; drawLands(); }
    landInfo(); changed();
  };
  $('btnBig').onclick = toggleBig;
  $('btnToOut').onclick = () => $('out').scrollIntoView({ behavior: 'smooth', block: 'start' });
  // Handy: immer nur ein Schritt offen, geöffneter Schritt rückt unter die Ansicht
  for (const d of document.querySelectorAll('#side > details')) {
    d.addEventListener('toggle', () => {
      if (!d.open || !isPhone()) return;
      for (const o of document.querySelectorAll('#side > details')) if (o !== d && o.open) o.open = false;
      setTimeout(() => d.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30);
    });
  }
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
      S.params = withDefaults(migrate({ ...(j.params || j) }));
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
window.__topoMap = map;
