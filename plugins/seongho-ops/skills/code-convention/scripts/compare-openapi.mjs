// Compare a trusted adapter's independent route export with a resolved OpenAPI 3 document.
import { readFileSync } from 'node:fs';

const methods = new Set(['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']);
function read(file) {
  try { return JSON.parse(readFileSync(file, 'utf8')); }
  catch { throw Error('Cannot read JSON input: ' + file); }
}
function compare(routes, spec) {
  if (!Array.isArray(routes) || !routes.length) throw Error('Expected nonempty runtime route list.');
  if (!/^3\./.test(spec?.openapi) || !spec.paths || typeof spec.paths !== 'object' || Array.isArray(spec.paths)) {
    throw Error('Expected an OpenAPI 3 document with paths.');
  }
  const shape = pathname => pathname.replace(/\{[^/{}]+\}/g, '{}');
  const actual = new Map();
  for (const route of routes) {
    if (typeof route?.method !== 'string' || !methods.has(route.method.toLowerCase()) || typeof route.path !== 'string' || !route.path.startsWith('/')) throw Error('Invalid runtime method/path.');
    if (/[-.]:\w/.test(route.path)) throw Error('Expand adapter-specific route patterns before comparison.');
    const pathname = route.path.replace(/\/:([\w-]+)(?=[:/]|$)/g, '/{$1}');
    if (/[*?()]/.test(pathname) || /\/:/.test(pathname)) throw Error('Expand adapter-specific route patterns before comparison.');
    const method = route.method.toUpperCase();
    actual.set(method + ' ' + shape(pathname), method + ' ' + pathname);
  }
  const documented = new Map();
  const pathShapes = new Set();
  for (const [pathname, item] of Object.entries(spec.paths)) {
    if (pathname.startsWith('x-')) continue;
    if (!pathname.startsWith('/') || !item || typeof item !== 'object' || Array.isArray(item) || '$ref' in item) throw Error('Expected resolved OpenAPI path items.');
    const pathShape = shape(pathname);
    if (pathShapes.has(pathShape)) throw Error('Duplicate OpenAPI path template: ' + pathname);
    pathShapes.add(pathShape);
    for (const method of Object.keys(item).filter(key => methods.has(key))) {
      if (!item[method] || typeof item[method] !== 'object' || Array.isArray(item[method])) throw Error('Invalid OpenAPI operation.');
      documented.set(method.toUpperCase() + ' ' + pathShape, method.toUpperCase() + ' ' + pathname);
    }
  }
  const difference = (a, b) => [...a].filter(([key]) => !b.has(key)).map(([, route]) => route).sort();
  const undocumented = difference(actual, documented);
  const stale = difference(documented, actual);
  return { matched: actual.size - undocumented.length, undocumented, stale };
}
try {
  const [routes, spec, ...extra] = process.argv.slice(2);
  if (!routes || !spec || extra.length) throw Error('Usage: node compare-openapi.mjs routes.json resolved-openapi.json');
  const result = compare(read(routes), read(spec));
  console.log(JSON.stringify(result, null, 2));
  if (result.undocumented.length || result.stale.length) process.exitCode = 1;
} catch (err) { console.error(err.message); process.exitCode = 2; }
