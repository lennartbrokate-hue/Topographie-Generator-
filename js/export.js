// export.js – Prüfbericht, STL-Dateien und Bambu-Studio-Projekt aus dem Bauergebnis.
import { zipSync, strToU8 } from './vendor.js';
import * as G from './lib/geo.js';
import { meshCheck, fixDegenerates, DENSITY, SWAP_SECONDS, START_SECONDS, TOWER } from './lib/checks.js';
import { writeSTL } from './lib/stl.js';
import { writeProject } from './lib/b3mf.js';
import { fmtInt } from './proj.js';

export function safeName(s) {
  s = String(s || '');
  const gross = s.toUpperCase() === s;
  s = s.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, gross ? 'SS' : 'ss')
    .replace(/Ä/g, gross ? 'AE' : 'Ae').replace(/Ö/g, gross ? 'OE' : 'Oe').replace(/Ü/g, gross ? 'UE' : 'Ue');
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'Topografie';
}

function surfaceArea(a) {
  const P = a.positions, I = a.indices;
  let s = 0;
  for (let t = 0; t < I.length; t += 3) {
    const i0 = I[t] * 3, i1 = I[t + 1] * 3, i2 = I[t + 2] * 3;
    const ux = P[i1] - P[i0], uy = P[i1 + 1] - P[i0 + 1], uz = P[i1 + 2] - P[i0 + 2];
    const vx = P[i2] - P[i0], vy = P[i2 + 1] - P[i0 + 1], vz = P[i2 + 2] - P[i0 + 2];
    s += Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) / 2;
  }
  return s;
}

/** Prüfbericht mit Netzprüfung und Richtwerten (Formeln wie Stadtkarten-Generator). */
export function makeReport(res) {
  const p = res.params;
  const issues = [];
  const parts = [];
  let V = 0, SA = 0;
  for (const q of res.parts) {
    if (q.arrays.flipped == null) q.arrays.flipped = fixDegenerates(q.arrays.positions, q.arrays.indices);
    const c = meshCheck(q.arrays.positions, q.arrays.indices);
    const vol = G.vol3(q.mesh);
    V += vol;
    const sa = surfaceArea(q.arrays);
    SA += q.key.startsWith('water') ? sa * 0.15 : sa; // Wasser: Unterseite und Wände liegen am Land an
    parts.push({ name: q.name, filament: q.slot, volume_cm3: Math.round(vol / 10) / 100, triangles: c.triangles, bodies: c.bodies, openEdges: c.openEdges, invertedBodies: c.invertedBodies });
    if (c.openEdges || c.dupEdges) issues.push(`${q.name}: Netz nicht geschlossen`);
    if (c.invertedBodies) issues.push(`${q.name}: Körper mit nach innen zeigenden Flächen`);
    if (vol <= 0) issues.push(`${q.name}: Volumen <= 0`);
  }
  const purge_g = Math.round(res.swaps.purgeMM3 * DENSITY * 1e-3 * 10) / 10;
  const model_g = Math.round(DENSITY * 1e-3 * (0.2362 * V + 0.5535 * SA));
  const tower_g = res.primeTower && res.tower ? res.tower.g : 0;
  const printS = Math.max(0, -0.01443 * V + 0.1434 * SA + 5.27 * res.layers);
  const time_s = Math.round(START_SECONDS + printS + res.swaps.swaps * SWAP_SECONDS + (res.primeTower && res.tower ? res.tower.s : 0));
  return {
    generator: 'Topografie-Generator', version: res.meta.version, created: new Date().toISOString(),
    title: p.name, scale: `1:${fmtInt(res.meta.ratio)}`, meta: res.meta,
    filaments: p.filaments.map((f, i) => ({ slot: i + 1, color: f.color, label: f.label, kind: f.kind || 'PLA' })),
    parts, layers: res.layers, height_mm: Math.round(res.layers * 2) / 10, swaps: res.swaps.swaps,
    model_g, purge_g, tower_g, material_g: Math.round(model_g + purge_g + tower_g), time_s,
    primeTower: res.primeTower, tower: res.tower, towerPos: res.towerPos, warnings: res.warnings, issues,
  };
}

function usedFilaments(res) {
  // nur benutzte Filamente in die Projektdatei, Plätze neu nummeriert
  const used = [...new Set(res.parts.map((q) => q.slot))].sort((a, b) => a - b);
  const map = new Map(used.map((s, i) => [s, i + 1]));
  return { used, map };
}

export function credits(res) {
  const out = [];
  for (const c of (res.meta.demCredits || []).filter(Boolean)) out.push('Höhendaten: ' + c);
  if ((res.meta.demCredits || []).includes(null)) out.push('Höhendaten: Terrain Tiles (Mapzen, AWS Open Data) – EU-DEM: produced using Copernicus data and information funded by the European Union; SRTM, GMTED2010 und 3DEP courtesy of the U.S. Geological Survey; ETOPO1: U.S. National Oceanic and Atmospheric Administration; weitere Quellen siehe DATENQUELLEN.md');
  if (res.meta.source === 'osm') out.push('Gewässer: © OpenStreetMap-Mitwirkende, verfügbar unter der Open Database License (ODbL), openstreetmap.org/copyright');
  else if (res.meta.source) out.push('Gewässer: Natural Earth (naturalearthdata.com), gemeinfrei');
  return out;
}

/** Bambu-Studio-Projekt (eine Platte, ein Objekt aus Teilen). thumbs: [png512, png128] oder null. */
export function makeProjectFile(res, thumbs = null) {
  const p = res.params;
  const { used, map } = usedFilaments(res);
  const title = `Topografie ${p.name || ''}`.trim();
  const plates = [{
    name: p.name || 'Topografie',
    tower: res.towerPos ? [res.towerPos[0], res.towerPos[1]] : null,
    objects: [{
      name: title, x: res.place.x, y: res.place.y,
      parts: res.parts.map((q) => ({ name: q.name, slot: map.get(q.slot), positions: q.arrays.positions, indices: q.arrays.indices })),
    }],
  }];
  if (res.feet) {
    // Standfüße auf eigener Platte, liegend (Profil in der Ebene, 16 mm hoch), in Rahmenfarbe
    const a = res.feet.arrays;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < a.positions.length; i += 3) { x0 = Math.min(x0, a.positions[i]); x1 = Math.max(x1, a.positions[i]); y0 = Math.min(y0, a.positions[i + 1]); y1 = Math.max(y1, a.positions[i + 1]); }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, P = new Float32Array(a.positions);
    for (let i = 0; i < P.length; i += 3) { P[i] -= cx; P[i + 1] -= cy; }
    const dy = (y1 - y0) + 12;
    plates.push({
      name: 'Standfüße', tower: null,
      objects: [1, 2].map((n, k) => ({ name: `Standfuß ${n}`, x: 128, y: 128 + (k ? -dy / 2 : dy / 2), parts: [{ name: `Standfuß ${n}`, slot: map.get(p.slots.frame) || 1, positions: P, indices: a.indices }] })),
    });
  }
  return writeProject({
    title, plates, thumbs: thumbs ? [thumbs] : null,
    description: `${title} – Maßstab 1:${fmtInt(res.meta.ratio)}, Überhöhung ${Math.round(res.meta.exaggeration)}-fach. ${credits(res).join(' · ')}`,
    filaments: used.map((s) => { const f = p.filaments[s - 1]; return { color: f.color, label: f.label, kind: f.kind || 'PLA' }; }),
    // schmaler Turm ohne Rippen (wie Stadtkarte 2.9.1): Rippenwand aus und Breite gelten fürs ganze Projekt
    process: { enable_prime_tower: res.primeTower ? '1' : '0', ...(res.primeTower && res.tower && res.tower.narrow ? { prime_tower_rib_wall: '0', prime_tower_width: String(TOWER.narrow) } : {}) },
  });
}

/** STL je Teil und eine einfarbige Gesamtdatei, als ZIP. */
export function makeStlZip(res) {
  const p = res.params;
  const files = {};
  const name = safeName(p.name);
  for (const q of res.parts) {
    const f = p.filaments[q.slot - 1];
    files[`${name}__${safeName(q.name)}__F${q.slot}-${safeName(f ? f.label : '')}.stl`] = writeSTL([{ ...q.arrays, offset: [0, 0, 0] }]);
  }
  if (res.feet) files[`${name}__Standfuss_2x_drucken.stl`] = writeSTL([{ ...res.feet.arrays, offset: [0, 0, 0] }]);
  if (res.parts.length > 1) {
    const u = G.union3(res.parts.map((q) => q.mesh));
    files[`${name}__komplett_einfarbig.stl`] = writeSTL([{ ...G.meshArrays(u), offset: [0, 0, 0] }]);
  }
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new Uint8Array(v instanceof ArrayBuffer ? v : v.buffer || v)])), { level: 6 });
}

export function reportText(rep, res) {
  const L = [];
  L.push(`Topografie-Generator ${rep.version} – Prüfbericht`, `Erstellt: ${rep.created}`, '');
  L.push(`Karte: ${rep.title}`, `Maßstab: ${rep.scale}`, `Überhöhung: ${Math.round(rep.meta.exaggeration)}-fach`);
  L.push(`Gelände: ${fmtInt(rep.meta.lo)}–${fmtInt(rep.meta.hi)} m, Modellhöhe ${String(rep.height_mm).replace('.', ',')} mm, ${rep.layers} Schichten`);
  L.push('', 'Teile:');
  for (const q of rep.parts) L.push(`  ${q.name}: Filament ${q.filament}, ${String(q.volume_cm3).replace('.', ',')} cm³, ${fmtInt(q.triangles)} Dreiecke, ${q.bodies} Körper${q.openEdges ? `, ${q.openEdges} offene Kanten` : ''}`);
  L.push('', `Farbwechsel: ${rep.swaps}`, `Material (Richtwert): ca. ${rep.material_g} g (Modell ${rep.model_g} g, Spülen ${rep.purge_g} g, Turm ${rep.tower_g} g)`);
  L.push(`Druckzeit (Richtwert): ca. ${Math.floor(rep.time_s / 3600)} h ${Math.round((rep.time_s % 3600) / 60)} min`);
  L.push('', 'Hinweise:', ...(rep.warnings.length ? rep.warnings.map((w) => '  - ' + w) : ['  keine']));
  L.push('', 'Prüfung:', ...(rep.issues.length ? rep.issues.map((w) => '  - ' + w) : ['  ohne Fehler']));
  L.push('', 'Quellen (auch ins Angebot und auf den Beileger):', ...credits(res).map((c) => '  ' + c));
  return L.join('\n');
}
