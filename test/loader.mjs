// Node-Testhilfe: leitet CDN-Adressen (jsDelivr) auf lokale Kopien in node_modules um.
// Aufruf: node --import ./test/register.mjs test/xyz.mjs   (NODE_MODULES=… setzen)
import { pathToFileURL } from 'node:url';
import path from 'node:path';

const NM = process.env.NODE_MODULES || '/home/claude/topo-dev/node_modules';

export async function resolve(specifier, context, next) {
  const m = specifier.match(/^https:\/\/cdn\.jsdelivr\.net\/npm\/(@[^/]+\/[^@/]+|[^@/]+)@[^/]+\/(.*)$/);
  if (m) return { url: pathToFileURL(path.join(NM, m[1], m[2])).href, shortCircuit: true };
  return next(specifier, context);
}
