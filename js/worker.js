// worker.js – rechnet im Hintergrund (Web Worker), damit die Oberfläche flüssig bleibt.
// Nachrichten: build, landmasses, export3mf, exportStl, report. Für jede Berechnung startet die Seite
// einen neuen Worker; so wird der WASM-Speicher vollständig freigegeben.
import { ManifoldModule, FONT_URLS } from './vendor.js';
import { initGeo } from './lib/geo.js';
import { registerFont } from './lib/text.js';
import { buildModel } from './model.js';
import { makeReport, makeProjectFile, makeStlZip, reportText } from './export.js';

let result = null, report = null, ready = null;

const post = (msg, transfer) => self.postMessage(msg, transfer || []);

async function init() {
  if (!ready) {
    ready = (async () => {
      await initGeo(ManifoldModule, null);
      await Promise.all(Object.entries(FONT_URLS).map(async ([id, f]) => {
        const r = await fetch(f.url);
        if (!r.ok) throw new Error('Schrift nicht geladen: ' + f.label);
        registerFont(id, f.label, await r.arrayBuffer());
      }));
    })();
  }
  return ready;
}

self.onmessage = async (ev) => {
  const msg = ev.data;
  try {
    await init();
    if (msg.type === 'build') {
      result = buildModel(msg.params, msg.dem, msg.water, (step, frac) => post({ type: 'progress', step, frac }), msg.track || null, { pois: msg.pois || null, lifts: msg.lifts || null });
      post({ type: 'progress', step: 'Prüfen', frac: 0.95 });
      report = makeReport(result);
      const meshes = [], transfer = [];
      for (const q of result.parts) {
        const positions = q.arrays.positions.slice(), indices = q.arrays.indices.slice();
        transfer.push(positions.buffer, indices.buffer);
        meshes.push({ key: q.key, name: q.name, slot: q.slot, positions, indices });
      }
      let feet = null;
      if (result.feet) feet = { positions: result.feet.arrays.positions.slice(), indices: result.feet.arrays.indices.slice(), slot: result.params.slots.frame };
      post({ type: 'built', meshes, feet, meta: result.meta, report, warnings: result.warnings, place: result.place, towerPos: result.towerPos, primeTower: result.primeTower }, transfer);
    } else if (msg.type === 'landmasses') {
      const r = buildModel(msg.params, null, msg.water, () => {}, null, { analyse: true });
      post({ type: 'landmasses', ...r });
    } else if (msg.type === 'export3mf') {
      const r = makeProjectFile(result, msg.thumbs || null);
      post({ type: 'file', id: msg.id, bytes: r.bytes }, [r.bytes.buffer]);
    } else if (msg.type === 'exportStl') {
      const bytes = makeStlZip(result);
      post({ type: 'file', id: msg.id, bytes }, [bytes.buffer]);
    } else if (msg.type === 'report') {
      post({ type: 'file', id: msg.id, text: reportText(report, result) });
    }
  } catch (e) {
    post({ type: 'error', id: msg.id, message: (e && e.message) || String(e), stack: e && e.stack });
  }
};
