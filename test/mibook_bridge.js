// test/mibook_bridge.js — verify the adopted mibook notebook contract is live.
// Run: npx electron test/mibook_bridge.js
const { app, BrowserWindow, session } = require('electron');
const path = require('path');
const { startNotebookServer, PORT, HOST } = require('../server/server');
const { registerIpcHandlers } = require('../main/ipc-handlers');

const ROOT = path.join(__dirname, '..');

app.whenReady().then(async () => {
  const url = await startNotebookServer();
  const win = new BrowserWindow({
    width: 1200, height: 800, show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: false, preload: path.join(ROOT, 'preload', 'nb-preload.js') },
  });
  registerIpcHandlers(win);
  try { await win.loadURL(url); } catch (e) { console.log('LOAD_ERR ' + e.message); }

  const out = {};
  // Basic surface
  out.title = await win.webContents.executeJavaScript('document.title');
  out.methods = await win.webContents.executeJavaScript('JSON.stringify(Object.keys(window.nbAPI||{}).sort())');
  // listVoices (edge-tts) — cheap, no AI
  out.voices = await win.webContents.executeJavaScript('window.nbAPI.listVoices("edge-tts").then(function(v){return JSON.stringify(Array.isArray(v)?{n:v.length}:{err:String(v)})}).catch(function(e){return JSON.stringify({err:String(e)})})');
  // buildScriptPrompt -> {system,user,slideCount}
  out.scriptPrompt = await win.webContents.executeJavaScript('window.nbAPI.buildScriptPrompt({topic:"test", targetLengthMinutes:5}).then(function(p){return JSON.stringify({sys:!!p.system, usr:!!p.user, sc:typeof p.slideCount})}).catch(function(e){return JSON.stringify({err:String(e)})})');
  // submitScript valid (mibook expects a bare JSON array of slides)
  out.submitValid = await win.webContents.executeJavaScript('window.nbAPI.submitScript(JSON.stringify([{title:"A",narration:"hi"},{title:"B",narration:"yo"}]), 5).then(function(r){return JSON.stringify({ok:!!r.ok, n:r.script&&r.script.slides?r.script.slides.length:null})}).catch(function(e){return JSON.stringify({err:String(e)})})');
  // submitScript invalid
  out.submitInvalid = await win.webContents.executeJavaScript('window.nbAPI.submitScript("definitely not json",5).then(function(r){return JSON.stringify({ok:!!r.ok,error:r.error})}).catch(function(e){return JSON.stringify({err:String(e)})})');
  // mind map prompt builder
  out.mindmapPrompt = await win.webContents.executeJavaScript('window.nbAPI.buildMindMapPrompt({topic:"test"}).then(function(p){return JSON.stringify({sys:!!p.system,usr:!!p.user})}).catch(function(e){return JSON.stringify({err:String(e)})})');

  console.log('MIBOOK_RESULT ' + JSON.stringify(out));
  stopAndExit();
});

function stopAndExit() {
  try { require('../server/server').stopNotebookServer(); } catch (e) {}
  app.exit(0);
}
app.on('window-all-closed', () => stopAndExit());
setTimeout(() => stopAndExit(), 20000);
