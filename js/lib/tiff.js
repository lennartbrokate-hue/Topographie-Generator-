// tiff.js – kleiner GeoTIFF-Leser für Höhenraster (Geländemodelle der Vermessungsämter, WCS-Antworten).
// Übernommen aus dem Generator 3D-Shop (Stadtkarte, github.com/fbw159/Generator_3D-Shop, Stand 12.12.2026); nur Importe angepasst.
//
// Liest das erste Bild einer TIFF-Datei (klassisch oder BigTIFF) als Float32-Raster, ein Kanal:
// Streifen oder Kacheln, unkomprimiert, LZW, Deflate oder PackBits, Prädiktor 2 (ganzzahlig) und 3
// (Gleitkomma), Ganzzahlen 8/16/32 Bit mit und ohne Vorzeichen, Gleitkomma 32/64 Bit.
// Georeferenz aus ModelTiepoint/ModelPixelScale bzw. ModelTransformation, EPSG aus den GeoKeys,
// NoData aus dem GDAL-Tag. NoData und unsinnige Werte werden zu NaN.
import { unzlibSync, inflateSync } from '../vendor.js';

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8, 17: 8, 18: 8 };

function readIfd(dv, le, off, big) {
  const tags = {};
  const n = big ? Number(dv.getBigUint64(off, le)) : dv.getUint16(off, le);
  const entry = big ? 20 : 12;
  const first = off + (big ? 8 : 2);
  for (let i = 0; i < n; i++) {
    const e = first + i * entry;
    const tag = dv.getUint16(e, le), type = dv.getUint16(e + 2, le);
    const cnt = big ? Number(dv.getBigUint64(e + 4, le)) : dv.getUint32(e + 4, le);
    const sz = (TYPE_SIZE[type] || 1) * cnt;
    const inline = big ? 8 : 4;
    const vo = sz <= inline ? e + (big ? 12 : 8) : big ? Number(dv.getBigUint64(e + 12, le)) : dv.getUint32(e + 8, le);
    tags[tag] = readValues(dv, le, vo, type, cnt);
  }
  return tags;
}

function readValues(dv, le, o, type, cnt) {
  if (type === 2) {
    let s = '';
    for (let i = 0; i < cnt; i++) { const c = dv.getUint8(o + i); if (c) s += String.fromCharCode(c); }
    return s;
  }
  const out = new Array(cnt);
  for (let i = 0; i < cnt; i++) {
    switch (type) {
      case 1: case 7: out[i] = dv.getUint8(o + i); break;
      case 6: out[i] = dv.getInt8(o + i); break;
      case 3: out[i] = dv.getUint16(o + 2 * i, le); break;
      case 8: out[i] = dv.getInt16(o + 2 * i, le); break;
      case 4: out[i] = dv.getUint32(o + 4 * i, le); break;
      case 9: out[i] = dv.getInt32(o + 4 * i, le); break;
      case 5: out[i] = dv.getUint32(o + 8 * i, le) / dv.getUint32(o + 8 * i + 4, le); break;
      case 10: out[i] = dv.getInt32(o + 8 * i, le) / dv.getInt32(o + 8 * i + 4, le); break;
      case 11: out[i] = dv.getFloat32(o + 4 * i, le); break;
      case 12: out[i] = dv.getFloat64(o + 8 * i, le); break;
      case 16: out[i] = Number(dv.getBigUint64(o + 8 * i, le)); break;
      case 17: out[i] = Number(dv.getBigInt64(o + 8 * i, le)); break;
      case 18: out[i] = Number(dv.getBigUint64(o + 8 * i, le)); break;
      default: out[i] = 0;
    }
  }
  return out;
}

/** TIFF-LZW (MSB zuerst, 9–12 Bit, „early change“). */
export function lzwDecode(input, expected) {
  const out = new Uint8Array(expected);
  let op = 0;
  const prefix = new Int32Array(4096), suffix = new Uint8Array(4096), len = new Uint16Array(4096);
  for (let i = 0; i < 256; i++) { prefix[i] = -1; suffix[i] = i; len[i] = 1; }
  let next = 258, width = 9, prev = -1, bitPos = 0;
  const nbits = input.length * 8;
  const stack = new Uint8Array(4096);
  const readCode = () => {
    if (bitPos + width > nbits) return 257;
    let c = 0;
    for (let i = 0; i < width; i++) {
      const bp = bitPos + i;
      c = (c << 1) | ((input[bp >> 3] >> (7 - (bp & 7))) & 1);
    }
    bitPos += width;
    return c;
  };
  const emit = (code) => {
    let n = 0, c = code;
    while (c >= 0 && n < 4096) { stack[n++] = suffix[c]; c = prefix[c]; }
    for (let i = n - 1; i >= 0 && op < expected; i--) out[op++] = stack[i];
    return stack[n - 1]; // erstes Byte
  };
  for (;;) {
    const code = readCode();
    if (code === 257) break;
    if (code === 256) { next = 258; width = 9; prev = -1; continue; }
    if (prev < 0) { emit(code); prev = code; continue; }
    let first;
    if (code < next) {
      first = emit(code);
      if (next < 4096) { prefix[next] = prev; suffix[next] = first; len[next] = len[prev] + 1; next++; }
    } else {
      // KwKwK: Code ist der gerade entstehende Eintrag
      let c = prev;
      while (prefix[c] >= 0) c = prefix[c];
      first = suffix[c];
      if (next >= 4096) break;
      prefix[next] = prev; suffix[next] = first; len[next] = len[prev] + 1; next++;
      emit(next - 1);
    }
    prev = code;
    if (next + 1 >= (1 << width) && width < 12) width++;
    if (op >= expected) break;
  }
  return out;
}

function packBits(input, expected) {
  const out = new Uint8Array(expected);
  let ip = 0, op = 0;
  while (ip < input.length && op < expected) {
    const n = (input[ip++] << 24) >> 24;
    if (n >= 0) { for (let i = 0; i <= n && op < expected; i++) out[op++] = input[ip++]; }
    else if (n !== -128) { const b = input[ip++]; for (let i = 0; i < 1 - n && op < expected; i++) out[op++] = b; }
  }
  return out;
}

function inflate(bytes) {
  try { return unzlibSync(bytes); } catch (e) { return inflateSync(bytes); }
}

/** Prädiktor rückgängig machen; buf = Bytes eines Blocks (w × h Pixel, bps Bytes je Pixel). */
function unpredict(buf, w, h, bps, pred, le, fmt) {
  if (pred === 2) {
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    for (let y = 0; y < h; y++) {
      const row = y * w * bps;
      for (let x = 1; x < w; x++) {
        const o = row + x * bps, p = o - bps;
        if (bps === 1) buf[o] = (buf[o] + buf[p]) & 255;
        else if (bps === 2) dv.setUint16(o, (dv.getUint16(o, le) + dv.getUint16(p, le)) & 0xffff, le);
        else if (bps === 4) dv.setUint32(o, (dv.getUint32(o, le) + dv.getUint32(p, le)) >>> 0, le);
      }
    }
  } else if (pred === 3 && fmt === 3) {
    // Gleitkomma-Prädiktor: Bytes je Zeile differenziert und nach Stelle umsortiert (höchstwertiges zuerst)
    const rowLen = w * bps, tmp = new Uint8Array(rowLen);
    for (let y = 0; y < h; y++) {
      const row = buf.subarray(y * rowLen, (y + 1) * rowLen);
      for (let i = 1; i < rowLen; i++) row[i] = (row[i] + row[i - 1]) & 255;
      for (let x = 0; x < w; x++) {
        for (let b = 0; b < bps; b++) {
          const src = row[b * w + x];
          tmp[x * bps + (le ? bps - 1 - b : b)] = src;
        }
      }
      row.set(tmp);
    }
  }
}

/**
 * GeoTIFF lesen. Rückgabe { width, height, data: Float32Array (Zeilen von oben), nodata,
 *   x0, y1 (linke obere Ecke des Rasters), dx, dy (Pixelgröße, positiv), epsg }.
 */
export function readGeoTiff(arrayBuffer, opts = {}) {
  const u8 = new Uint8Array(arrayBuffer);
  const dv = new DataView(arrayBuffer);
  const bo = dv.getUint16(0, false);
  if (bo !== 0x4949 && bo !== 0x4d4d) throw new Error('keine TIFF-Datei');
  const le = bo === 0x4949;
  const ver = dv.getUint16(2, le);
  const big = ver === 43;
  if (ver !== 42 && !big) throw new Error('unbekannte TIFF-Version ' + ver);
  const ifdOff = big ? Number(dv.getBigUint64(8, le)) : dv.getUint32(4, le);
  const t = readIfd(dv, le, ifdOff, big);
  const W = t[256][0], H = t[257][0];
  const bits = (t[258] || [8])[0], spp = (t[277] || [1])[0], fmt = (t[339] || [1])[0];
  const comp = (t[259] || [1])[0], pred = (t[317] || [1])[0], planar = (t[284] || [1])[0];
  if (![1, 5, 8, 32946, 32773].includes(comp)) throw new Error(`TIFF-Kompression ${comp} wird nicht unterstützt`);
  const bps = bits / 8;
  const pixBytes = planar === 1 ? bps * spp : bps;
  const tiled = !!t[322];
  const bw = tiled ? t[322][0] : W, bh = tiled ? t[323][0] : (t[278] ? Math.min(t[278][0], H) : H);
  const offs = tiled ? t[324] : t[273], cnts = tiled ? t[325] : t[279];
  const across = Math.ceil(W / bw), down = Math.ceil(H / bh);
  const data = new Float32Array(W * H).fill(NaN);
  const nodataStr = t[42113];
  const nodata = nodataStr != null && nodataStr !== '' ? parseFloat(nodataStr) : opts.nodata ?? null;
  const read = (bdv, o) => {
    if (fmt === 3) return bps === 4 ? bdv.getFloat32(o, le) : bdv.getFloat64(o, le);
    if (fmt === 2) return bps === 1 ? bdv.getInt8(o) : bps === 2 ? bdv.getInt16(o, le) : bdv.getInt32(o, le);
    return bps === 1 ? bdv.getUint8(o) : bps === 2 ? bdv.getUint16(o, le) : bdv.getUint32(o, le);
  };
  const nBlocks = across * down; // nur Kanal 1 (bei planar 2 sind das die ersten Blöcke)
  for (let bi = 0; bi < nBlocks; bi++) {
    const off = offs[bi], cnt = cnts[bi];
    if (!cnt) continue;
    const bx = (bi % across) * bw, by = Math.floor(bi / across) * bh;
    const rows = tiled ? bh : Math.min(bh, H - by);
    const expected = bw * rows * pixBytes;
    let raw = u8.subarray(off, off + cnt);
    let buf;
    if (comp === 1) buf = raw.slice(0, expected);
    else if (comp === 5) buf = lzwDecode(raw, expected);
    else if (comp === 32773) buf = packBits(raw, expected);
    else buf = inflate(raw);
    if (buf.length < expected) { const b2 = new Uint8Array(expected); b2.set(buf); buf = b2; }
    if (pred > 1) unpredict(buf, bw, rows, pixBytes, pred, le, fmt);
    const bdv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    for (let y = 0; y < rows; y++) {
      const gy = by + y;
      if (gy >= H) break;
      for (let x = 0; x < bw; x++) {
        const gx = bx + x;
        if (gx >= W) continue;
        let v = read(bdv, (y * bw + x) * pixBytes);
        if ((nodata != null && v === nodata) || !Number.isFinite(v) || v < -1000 || v > 1e5) v = NaN;
        data[gy * W + gx] = v;
      }
    }
  }
  // Georeferenz
  let x0 = 0, y1 = 0, dx = 1, dy = 1;
  const keys = t[34735] || [];
  let epsg = null, pixelIsPoint = false;
  for (let i = 4; i + 3 < keys.length; i += 4) {
    const id = keys[i], loc = keys[i + 1], val = keys[i + 3];
    if (loc !== 0) continue;
    if (id === 3072 || (id === 2048 && !epsg)) epsg = val;
    if (id === 1025) pixelIsPoint = val === 2;
  }
  if (t[34264]) {
    const m = t[34264];
    dx = m[0]; dy = -m[5]; x0 = m[3]; y1 = m[7];
  } else if (t[33922] && t[33550]) {
    const tp = t[33922], sc = t[33550];
    dx = sc[0]; dy = sc[1];
    x0 = tp[3] - tp[0] * dx; y1 = tp[4] + tp[1] * dy;
  }
  if (pixelIsPoint && !opts.ignorePixelIsPoint) { x0 -= dx / 2; y1 += dy / 2; }
  return { width: W, height: H, data, nodata, x0, y1, dx, dy, epsg: epsg && epsg !== 32767 ? epsg : (opts.epsg || null) };
}
