/* Verifies the Mother Terminal panel end to end, across the four files it spans.
   Run: node verify-dashboard.mjs

   The checks that matter are the CROSS-FILE ones: a page calling a bridge method
   the preload never exposed, a preload invoking an IPC channel main.js never
   registered, or a top-level name colliding with one already in dashboard.js. */
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(p, 'utf8');
const html = read('src/pages/dashboard.html');
const js = read('src/pages/dashboard.js');
const css = read('src/pages/dashboard.css');
const dashboardPreload = read('src/preload/dashboard-preload.js');
const mainJs = read('src/main/main.js');
const browserJs = read('src/renderer/browser.js');
const indexHtml = read('src/renderer/index.html');
const stylesCss = read('src/renderer/styles.css');

let pass = 0, fail = 0;
const check = (name, cond, extra) => {
  if (cond) { pass++; console.log('  PASS  ' + name); }
  else { fail++; console.log('  FAIL  ' + name + (extra ? '   [' + extra + ']' : '')); }
};

const mtStart = js.indexOf('// ==================== MOTHER TERMINAL');
const mt = mtStart === -1 ? '' : js.slice(mtStart);

console.log('\nTEST 1 — the panel exists and follows the tab convention');
check('Mother Terminal section found in dashboard.js', mt.length > 0);
check('nav button added', /data-tab="mother-terminal"/.test(html));
check('pane id matches the pane-<data-tab> convention', /id="pane-mother-terminal"/.test(html));
check('pane starts hidden', /<div class="tab-pane hidden" id="pane-mother-terminal">/.test(html));
check('the tab switcher can actually hide panes', /\.tab-pane\.hidden\s*\{|\.hidden\s*\{/.test(css));

console.log('\nTEST 2 — every element the panel reaches for exists');
const htmlIds = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
const jsIds = [...mt.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map((m) => m[1]);
const missing = jsIds.filter((id) => !htmlIds.has(id));
check(jsIds.length + ' ids referenced, all present', missing.length === 0, 'missing: ' + missing.join(', '));
check('the tab button it binds to exists', html.includes('data-tab="mother-terminal"'));

console.log('\nTEST 3 — CONTRACT: panel calls only what the preload exposes');
const exposed = new Set([...dashboardPreload.matchAll(/^\s{2}([A-Za-z][\w]*):\s*\(/gm)].map((m) => m[1]));
const called = [...new Set([...mt.matchAll(/mtBridge\.([A-Za-z][\w]*)\(/g)].map((m) => m[1]))];
const notExposed = called.filter((c) => !exposed.has(c));
check('preload exposes a surface', exposed.size > 0, [...exposed].join(', '));
check(called.length + ' bridge methods called: ' + called.join(', '), notExposed.length === 0, 'NOT EXPOSED: ' + notExposed.join(', '));

console.log('\nTEST 4 — CONTRACT: preload channels are registered in main.js');
const channels = [...new Set([...dashboardPreload.matchAll(/invoke\(['"]([^'"]+)['"]/g)].map((m) => m[1]))];
const unregistered = channels.filter((ch) => !mainJs.includes("ipcMain.handle('" + ch + "'"));
check(channels.length + ' channels used: ' + channels.join(', '), unregistered.length === 0, 'UNREGISTERED: ' + unregistered.join(', '));

console.log('\nTEST 5 — CONTRACT: the bridge is actually attached to dashboard tabs');
check('main.js provides dashboardPreload in shellConfig', /dashboardPreload:\s*DASHBOARD_PRELOAD/.test(mainJs));
check('the preload file path is defined in main.js', /DASHBOARD_PRELOAD\s*=\s*path\.join/.test(mainJs));
check('browser.js stores it from the shell config', /dashboardPreloadPath\s*=\s*shell\.dashboardPreload/.test(browserJs));
check('browser.js detects dashboard tabs', /isDashboardTab/.test(browserJs));
check('browser.js attaches it as a preload', /isDashboardTab && dashboardPreloadPath.*setAttribute\('preload'/.test(browserJs));

console.log('\nTEST 6 — no top-level name collisions in dashboard.js');
const decls = [...js.matchAll(/^(?:const|let|var|function|async function)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
const dupes = [...new Set(decls.filter((n, i) => decls.indexOf(n) !== i))];
check(decls.length + ' top-level declarations, all unique', dupes.length === 0, 'collisions: ' + dupes.join(', '));
const mtDecls = [...mt.matchAll(/^(?:const|let|var|function|async function)\s+([A-Za-z_$][\w$]*)/gm)].map((m) => m[1]);
check('panel names are namespaced (mt*)', mtDecls.every((n) => /^mt|^MT/.test(n)), mtDecls.filter((n) => !/^mt|^MT/.test(n)).join(', '));

console.log('\nTEST 7 — safety details');
check('no innerHTML in the panel', !/innerHTML/.test(mt.replace(/\/\/.*$/gm, '')));
check('polls only while the tab is visible', /classList\.contains\('hidden'\)/.test(mt));
check('buttons are type=button (no accidental submit)', /b\.type = 'button'/.test(mt));
check('Stop is disabled when the app is down', /if \(!app\.up\) stopBtn\.disabled = true/.test(mt));

console.log('\nTEST 8 — My Projects is fully removed (no orphaned references)');
const forbidden = [
  'projectsGrid', 'projectsBadgeCount', 'projectsListCount', 'projects-hero-card',
  'addProjectModal', 'projectNameInput', 'projectUrlInput', 'projectCategoryInput', 'projectDescInput',
  'btnOpenAddProjectModal', 'btnCloseProjectModal', 'btnCancelAddProject', 'btnSaveProject',
  'btnToolbarProjects', 'my-projects-section', 'port-launch-pill', 'preset-tag',
  'renderProjects', 'loadProjects', 'saveProjects', 'PROJECTS_KEY', 'projects-btn',
];
const leaks = [];
for (const [name, text] of Object.entries({ 'dashboard.html': html, 'dashboard.js': js, 'browser.js': browserJs, 'index.html': indexHtml })) {
  for (const token of forbidden) {
    if (text.includes(token)) leaks.push(name + ':' + token);
  }
}
check('no project identifiers survive in the 4 files', leaks.length === 0, leaks.join(', '));
check('the unrelated Tor dial is untouched', /torproject\.org/.test(html));
check('the remaining tabs still exist', ['sanctuary-home', 'mispace4frends-section', 'sanctuary-memo', 'mother-terminal'].every((t) => html.includes('data-tab="' + t + '"')));
check('no orphaned pane left behind', !/id="pane-my-projects-section"/.test(html));

console.log('\nTEST 9 — toolbar buttons ensure their app before opening a tab');
const preloadJs = read('src/preload/preload.js');
check('openAppTab helper exists', /async function openAppTab\(/.test(browserJs));
const ensured = [...browserJs.matchAll(/openAppTab\('([a-z]+)'/g)].map((m) => m[1]);
check('all four toolbar apps go through it: ' + ensured.join(', '), ensured.length === 4 && ['notebook', 'beehive', 'harness', 'trust'].every((a) => ensured.includes(a)));
check('it calls the registry bridge, not a cached URL', /window\.spaceAPI\.ensureApp\(appId\)/.test(browserJs));
check("preload exposes ensureApp", /ensureApp:\s*\(id\)\s*=>\s*ipcRenderer\.invoke\('ensure-app'/.test(preloadJs));
check("main.js registers 'ensure-app'", mainJs.includes("ipcMain.handle('ensure-app'"));
check('repeat clicks are ignored while starting', /startingApps\.has\(appId\)/.test(browserJs));
check('the button reports progress', /textContent = 'starting…'/.test(browserJs));
check('label is restored afterwards', /labelEl\.textContent = originalLabel/.test(browserJs));
const staleOpens = [...browserJs.matchAll(/createTab\((notebookUrl|beehiveUrl|trustUrl|harnessUrl)/g)].map((m) => m[1]);
check('no handler opens a cached URL without ensuring', staleOpens.length === 0, staleOpens.join(', '));

console.log('\nTEST 10 — orphaned CSS pruned, shared rules intact');
check('dashboard.css has no projects rules left', !/\.(projects?-|port-launch|port-dot|ports-|quick-ports|launch-app-btn)/.test(css));
check('styles.css has no .projects-btn left', !/\.projects-btn/.test(stylesCss));
check('.delete-btn-tiny KEPT (friends roster uses it)', /\.delete-btn-tiny/.test(css));
check('.hero-action-btn KEPT (friends hero uses it)', /\.hero-action-btn/.test(css));
check('.modal-backdrop KEPT (friend modal uses it)', /\.modal-backdrop/.test(css));
check('.custom-select KEPT (chrome setting uses it)', /\.custom-select/.test(stylesCss));
check('dashboard.css braces balanced', (css.split('{').length - 1) === (css.split('}').length - 1));
check('styles.css braces balanced', (stylesCss.split('{').length - 1) === (stylesCss.split('}').length - 1));

console.log('\n' + pass + ' passed, ' + fail + ' failed\n');
process.exitCode = fail ? 1 : 0;
