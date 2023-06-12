/**
 * Nunjucks view engine configuration.
 *
 * Nunjucks is Jinja2-compatible, so the original Flask templates render with
 * minimal change. We re-create the two Flask helpers the templates rely on
 * (`url_for`, `static_v`) as globals, and add the couple of Python string
 * operations print.html uses (`rsplit`, `endswith`) as filters.
 */
import fs from 'node:fs';
import path from 'node:path';
import nunjucks from 'nunjucks';
import { config } from './index.js';

// Memoised cache-busting suffix per static file (mtime is stable per process).
const staticVersions = new Map();
const staticVersion = (filename) => {
  if (staticVersions.has(filename)) return staticVersions.get(filename);
  let suffix = '';
  try {
    const mtime = fs.statSync(path.join(config.paths.public, filename)).mtimeMs;
    suffix = `?v=${Math.floor(mtime / 1000)}`;
  } catch {
    suffix = '';
  }
  staticVersions.set(filename, suffix);
  return suffix;
};

// Minimal Flask url_for shim — only the endpoints the templates actually use.
const urlFor = (endpoint, params = {}) => {
  switch (endpoint) {
    case 'static':
      return `/static/${params.filename}`;
    case 'auth.login':
      return params.next ? `/login?next=${encodeURIComponent(params.next)}` : '/login';
    case 'auth.signup':
      return '/signup';
    case 'index':
    default:
      return '/';
  }
};

export function configureViews(app) {
  const env = nunjucks.configure(config.paths.views, {
    autoescape: true,
    express: app,
    noCache: !config.isProd,
  });

  env.addGlobal('url_for', urlFor);
  env.addGlobal('static_v', staticVersion);

  // Python str.rsplit(sep, maxsplit) — split from the right, at most maxsplit times.
  env.addFilter('rsplit', (str, sep, maxsplit = -1) => {
    const s = String(str ?? '');
    if (maxsplit < 0) return s.split(sep);
    const parts = s.split(sep);
    if (parts.length <= maxsplit + 1) return parts;
    const head = parts.slice(0, parts.length - maxsplit).join(sep);
    return [head, ...parts.slice(parts.length - maxsplit)];
  });

  env.addFilter('endswith', (str, suffix) => String(str ?? '').endsWith(suffix));

  app.set('view engine', 'html');
  return env;
}
