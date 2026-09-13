// test/web_render_node.js — verify shell.js renders tiles from apps.json (no browser).
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const WEB = path.join(__dirname, '..', 'web');

function el(tag) {
  const e = { tagName: tag, children: [], style: {}, _cls: new Set(), textContent: '', title: '', type: '', className: '', value: '' };
  e.classList = { add: (c) => e._cls.add(c), remove: (c) => e._cls.delete(c), toggle: (c, f) => (f ? e._cls.add(c) : e._cls.delete(c)), contains: (c) => e._cls.has(c) };
  e.appendChild = (c) => { e.children.push(c); return c; };
  e.addEventListener = () => {};
  e.setAttribute = () => {};
  e.removeAttribute = () => {};
  e.focus = () => {};
  return e;
}

const els = {};
const sandbox = {
  console,
  document: { getElementById: (id) => els[id] || (els[id] = el('div')), createElement: (t) => el(t), body: el('body') },
  window: {},          // no speedDialAPI / miownspaceRemote -> standalone path
  localStorage: { getItem: () => null, setItem: () => {} },
  URLSearchParams,
  location: { search: '', href: '' },
  prompt: () => null,
  setTimeout,
  fetch: async () => ({ ok: true, json: async () => JSON.parse(fs.readFileSync(path.join(WEB, 'apps.json'), 'utf8')) }),
};
sandbox.window = sandbox;

const code = fs.readFileSync(path.join(WEB, 'shell.js'), 'utf8');
vm.createContext(sandbox);
vm.runInContext(code, sandbox);

setTimeout(() => {
  const grid = els['dialGrid'];
  const cells = grid ? grid.children : [];
  const labels = cells.map((c) => (c.children[1] && c.children[1].textContent) || '').filter(Boolean);
  const status = els['bridgeText'] ? els['bridgeText'].textContent : '';
  console.log('NODE_RENDER ' + JSON.stringify({ tileCount: cells.length, labels, status }));
}, 800);
