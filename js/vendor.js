// vendor.js – fremde Bibliotheken, geladen über das CDN jsDelivr (feste Versionen).
// Alle Module des Rechenprozesses holen ihre Bibliotheken nur von hier, damit die
// Versionen an einer Stelle stehen. Lizenzen: LIZENZEN.txt.
export { zipSync, strToU8, unzlibSync, inflateSync } from 'https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js';
export { default as opentype } from 'https://cdn.jsdelivr.net/npm/opentype.js@1.3.4/dist/opentype.module.js';
export { default as ManifoldModule } from 'https://cdn.jsdelivr.net/npm/manifold-3d@3.5.5/manifold.js';

export const FONT_URLS = {
  'fira-xb': { label: 'Fira Sans ExtraBold', url: 'https://cdn.jsdelivr.net/npm/@fontsource/fira-sans@5.3.1/files/fira-sans-latin-800-normal.woff' },
  'fira-b': { label: 'Fira Sans Bold', url: 'https://cdn.jsdelivr.net/npm/@fontsource/fira-sans@5.3.1/files/fira-sans-latin-700-normal.woff' },
};
