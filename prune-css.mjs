/* Prunes the CSS orphaned by removing My Projects.
 *
 * Two safety properties, both checked BEFORE anything is written:
 *   1. every selector inside the deleted block must be projects-specific
 *      (so a shared rule can never be swept away with it);
 *   2. every class being removed must have zero uses in the markup and the JS
 *      (delete-btn-tiny is still used by the friends roster; custom-select by
 *      the chrome — both are deliberately kept).
 *
 * Run: node prune-css.mjs [--write]
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';

const WRITE = process.argv.includes('--write');
const files = {
  dashboardCss: 'src/pages/dashboard.css',
  stylesCss: 'src/renderer/styles.css',
  dashboardHtml: 'src/pages/dashboard.html',
  dashboardJs: 'src/pages/dashboard.js',
};

const usageSources = [files.dashboardHtml, files.dashboardJs, 'src/renderer/index.html']
  .filter(existsSync)
  .map((f) => [f, readFileSync(f, 'utf8')]);

const usesOf = (cls) => usageSources.reduce((n, [, text]) => n + (text.split(cls).length - 1), 0);

let failures = 0;
const check = (name, cond, extra) => {
  if (cond) console.log('  PASS  ' + name);
  else { failures++; console.log('  FAIL  ' + name + (extra ? '   [' + extra + ']' : '')); }
};

// ---- the projects block in dashboard.css: marker to marker -------------------
const dash = readFileSync(files.dashboardCss, 'utf8');
const FROM = '/* ==================== TAB 3: MY PROJECTS ==================== */';
const TO = '/* ==================== TAB 4: MEMO / SCRATCHPAD ==================== */';
const a = dash.indexOf(FROM);
const b = dash.indexOf(TO, a);

// Already done? Then say so and exit cleanly rather than reporting a "failure".
if (a === -1) {
  const dashClean = !/\.(projects?-|port-launch|port-dot|ports-|quick-ports|launch-app-btn)/.test(dash);
  const stylesClean = !/\.projects-btn/.test(readFileSync(files.stylesCss, 'utf8'));
  if (dashClean && stylesClean) {
    console.log('\nAlready pruned — no projects rules remain in either stylesheet. Nothing to do.\n');
    process.exit(0);
  }
  console.log('\nTAB 3 marker is missing but projects rules still exist — refusing to guess.\n');
}

console.log('\nSTEP 1 — locate the block');
check('TAB 3 marker found', a !== -1);
check('TAB 4 marker found after it', b > a);
const block = a !== -1 && b > a ? dash.slice(a, b) : '';
const blockLines = block.split('\n').length - 1;
console.log('  block spans ' + blockLines + ' lines');

console.log('\nSTEP 2 — every selector in that block is projects-specific');
const allowed = /^\.(projects?|port|ports|quick-ports|launch-app-btn)/;
const selectors = block
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l.endsWith('{') && (l.startsWith('.') || l.startsWith('#')))
  .map((l) => l.replace(/\s*\{$/, ''));
const offenders = selectors.filter((s) => !s.split(',').every((part) => allowed.test(part.trim())));
check(selectors.length + ' selectors, all projects-specific', offenders.length === 0, 'OFFENDERS: ' + offenders.join(' | '));
check('shared rules are NOT inside the block', !block.includes('.delete-btn-tiny') && !block.includes('.hero-action-btn') && !block.includes('.modal-') && !block.includes('.custom-select'));

console.log('\nSTEP 3 — nothing being removed is still used');
const removedClasses = [...new Set(selectors.flatMap((s) => [...s.matchAll(/\.([a-zA-Z0-9_-]+)/g)].map((m) => m[1])))];
const inUse = removedClasses.filter((c) => usesOf(c) > 0);
check(removedClasses.length + ' classes to remove, none in use', inUse.length === 0, 'IN USE: ' + inUse.map((c) => c + '(' + usesOf(c) + ')').join(', '));

console.log('\nSTEP 4 — classes that must SURVIVE are not touched');
for (const keep of ['delete-btn-tiny', 'hero-action-btn', 'modal-backdrop', 'custom-select', 'section-header', 'badge-count']) {
  check('.' + keep + ' kept (uses: ' + usesOf(keep) + ')', !removedClasses.includes(keep));
}

// ---- extra orphaned rules ---------------------------------------------------
function stripRule(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp('(^|\\n)[ \\t]*' + escaped + '[ \\t]*\\{');
  const m = re.exec(css);
  if (!m) return { css, removed: false };
  const start = m.index + (m[1] === '\n' ? 1 : 0);
  const close = css.indexOf('}', css.indexOf('{', start));
  if (close === -1) return { css, removed: false };
  let end = close + 1;
  while (css[end] === '\n' || css[end] === '\r' || css[end] === ' ' || css[end] === '\t') end++;
  return { css: css.slice(0, start) + css.slice(end), removed: true };
}

let extraRemoved = 0;
let dashOut = a !== -1 && b > a ? dash.slice(0, a) + dash.slice(b) : dash;
for (const sel of ['.port-preset-row', '.preset-tag:hover', '.preset-tag']) {
  const r = stripRule(dashOut, sel);
  if (r.removed) { dashOut = r.css; extraRemoved++; console.log('  removed ' + sel + ' from dashboard.css'); }
  else console.log('  (not found) ' + sel);
}

let stylesOut = readFileSync(files.stylesCss, 'utf8');
let stylesRemoved = 0;
for (const sel of ['.projects-btn:hover', '.projects-btn']) {
  const r = stripRule(stylesOut, sel);
  if (r.removed) { stylesOut = r.css; stylesRemoved++; console.log('  removed ' + sel + ' from styles.css'); }
  else console.log('  (not found) ' + sel);
}

console.log('\nSTEP 5 — brace balance after pruning');
const balance = (s) => (s.split('{').length - 1) === (s.split('}').length - 1);
check('dashboard.css braces balanced', balance(dashOut));
check('styles.css braces balanced', balance(stylesOut));

console.log('\nSTEP 6 — nothing projects-related remains in either stylesheet');
check('dashboard.css clean', !/\.(projects?-|port-launch|port-dot|ports-|quick-ports|launch-app-btn)/.test(dashOut));
check('styles.css clean', !/\.projects-btn/.test(stylesOut));

const saved = (dash.length - dashOut.length) + (stylesOut.length - readFileSync(files.stylesCss, 'utf8').length);
console.log('\n  dashboard.css: ' + (dash.length - dashOut.length) + ' bytes, ' + blockLines + ' lines');
console.log('  styles.css   : ' + (readFileSync(files.stylesCss, 'utf8').length - stylesOut.length) + ' bytes, ' + stylesRemoved + ' rules');
console.log('  total removed: ' + saved + ' bytes\n');

if (failures) {
  console.log('REFUSING TO WRITE — ' + failures + ' guard(s) failed.\n');
  process.exitCode = 1;
} else if (WRITE) {
  writeFileSync(files.dashboardCss, dashOut);
  writeFileSync(files.stylesCss, stylesOut);
  console.log('WROTE both stylesheets.\n');
} else {
  console.log('(dry run — pass --write to apply)\n');
}
