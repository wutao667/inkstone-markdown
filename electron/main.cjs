const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');
const fs = require('node:fs/promises');
const watchFs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { fileURLToPath } = require('node:url');
const { decode, encode, hash, atomicWrite } = require('./files.cjs');
const { installContextMenu } = require('./context-menu.cjs');
if (!app.isPackaged && process.env.INKSTONE_TEST_DATA) app.setPath('userData', process.env.INKSTONE_TEST_DATA);

const docs = new Map();
const MAX_BYTES = 20 * 1024 * 1024;
let settings = { recent: [] };
let recovered = [];
const dataFile = () => path.join(app.getPath('userData'), 'settings.json');
const draftDir = () => path.join(app.getPath('userData'), 'drafts');
const canonical = (p) => path.resolve(p).toLowerCase();
function title(doc) { return `${doc.dirty ? '● ' : ''}${doc.path ? path.basename(doc.path) : '未命名'} — 墨阅 Markdown`; }
function publicDoc(doc) { return { path: doc.path, text: doc.text, encoding: doc.encoding, bom: doc.bom, newline: doc.newline, recovered: !!doc.recovered, unsaved: !!doc.dirty, editing: !!doc.editing }; }
function send(doc, event, value) { if (!doc.win.isDestroyed()) doc.win.webContents.send(event, value); }
async function remember(filename) {
  settings.recent = [filename, ...settings.recent.filter(p => canonical(p) !== canonical(filename))].slice(0, 10);
  await atomicWrite(dataFile(), JSON.stringify(settings)).catch(() => {});
  installMenu();
}
async function readDoc(filename, encoding) {
  const stat = await fs.stat(filename);
  if (!stat.isFile()) throw new Error('请选择文本文件。');
  if (stat.size > MAX_BYTES) throw new Error('文件超过 20 MB，请使用更适合大文件的编辑器。');
  const bytes = await fs.readFile(filename);
  return { path: path.resolve(filename), ...decode(bytes, encoding), fingerprint: hash(bytes) };
}
function observe(doc) {
  doc.watcher?.close(); clearTimeout(doc.watchTimer);
  if (!doc.path) return;
  try {
    doc.watcher = watchFs.watch(path.dirname(doc.path), (_, filename) => {
      if (filename && String(filename).toLowerCase() !== path.basename(doc.path).toLowerCase()) return;
      clearTimeout(doc.watchTimer);
      doc.watchTimer = setTimeout(async () => {
        if (doc.saving || doc.win.isDestroyed()) return;
        try {
          const data = await fs.readFile(doc.path);
          if (hash(data) === doc.fingerprint) return;
          if (doc.dirty) { send(doc, 'external-change', { conflict: true }); return; }
          Object.assign(doc, await readDoc(doc.path, doc.encoding));
          send(doc, 'external-change', { document: publicDoc(doc) });
        } catch { send(doc, 'external-change', { missing: true }); }
      }, 450);
    });
  } catch { /* Network shares may not support watch; save still checks fingerprint. */ }
}
async function createDocument(filename, restored, editing = false, initialText = '') {
  if (filename) {
    const existing = [...docs.values()].find(d => d.path && canonical(d.path) === canonical(filename));
    if (existing) { existing.win.restore(); existing.win.focus(); return; }
  }
  let initial = restored || { path: null, text: initialText, encoding: 'utf-8', bom: false, newline: 'LF' };
  if (filename) {
    try { initial = await readDoc(filename); }
    catch (error) {
      const result = await dialog.showMessageBox({ type: 'warning', message: '无法直接打开文件', detail: error.message, buttons: ['取消', '按 GB18030 打开'] });
      if (result.response !== 1) return;
      try { initial = await readDoc(filename, 'gb18030'); } catch (e) { dialog.showErrorBox('打开失败', e.message); return; }
    }
  }
  const win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 800, minHeight: 560, backgroundColor: '#f7f6f2', show: false, icon: path.join(__dirname, 'app.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, spellcheck: false }
  });
  const doc = { ...initial, win, editing, dirty: !!restored || !!initialText, recovered: !!restored, id: restored?.id || crypto.randomUUID(), allowClose: false };
  const contentsId = win.webContents.id;
  docs.set(contentsId, doc); win.setTitle(title(doc));
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', event => event.preventDefault());
  win.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && (input.control || input.meta) && !input.alt && !input.shift && input.key.toLowerCase() === 'f') {
      // Handle search before native accelerators, regardless of whether focus
      // is in the toolbar, the sandboxed preview, or the source editor.
      event.preventDefault();
      send(doc, 'command', 'find');
    }
  });
  installContextMenu(win);
  win.once('ready-to-show', () => win.show());
  win.on('close', event => {
    if (doc.allowClose) return;
    event.preventDefault();
    if (doc.dirty) { send(doc, 'close-request'); return; }
    doc.allowClose = true;
    Promise.resolve(doc.draftQueue).then(() => clearDraft(doc)).finally(() => { if (!win.isDestroyed()) win.close(); });
  });
  win.on('closed', () => { docs.delete(contentsId); doc.watcher?.close(); clearTimeout(doc.watchTimer); });
  await win.loadFile(path.join(__dirname, '../dist/index.html'));
  if (restored) await atomicWrite(path.join(draftDir(), `${doc.id}.json`), JSON.stringify({ id: doc.id, path: doc.path, text: doc.text, encoding: doc.encoding, bom: doc.bom, newline: doc.newline, date: new Date().toISOString() }));
  observe(doc); if (doc.path) remember(doc.path);
}
function documentFor(event) {
  const doc = docs.get(event.sender.id);
  if (!doc || event.senderFrame !== event.sender.mainFrame) throw new Error('不允许的调用来源。');
  return doc;
}
function handle(name, fn) {
  ipcMain.handle(name, async (event, ...args) => {
    try { return { ok: true, value: await fn(documentFor(event), ...args) }; }
    catch (error) { return { ok: false, error: error.message || String(error) }; }
  });
}
const filters = [{ name: 'Markdown 文档', extensions: ['md', 'markdown', 'txt'] }, { name: '所有文件', extensions: ['*'] }];
handle('doc:init', doc => ({ document: publicDoc(doc), recent: settings.recent, recovery: recovered.map(d => ({ id: d.id, path: d.path, date: d.date })) }));
handle('doc:new', (_, initialText = '') => {
  if (typeof initialText !== 'string' || Buffer.byteLength(initialText) > MAX_BYTES) throw new Error('初始文档内容无效。');
  return createDocument(undefined, undefined, true, initialText);
});
handle('doc:open', async (doc, recentPath) => {
  if (recentPath) {
    if (!settings.recent.includes(recentPath)) throw new Error('该文件不在最近列表中。');
    return createDocument(recentPath);
  }
  const result = await dialog.showOpenDialog(doc.win, { filters, properties: ['openFile', 'multiSelections'] });
  if (!result.canceled) for (const filename of result.filePaths) await createDocument(filename);
});
handle('doc:drop', async (_, input) => {
  const paths = Array.isArray(input) ? input : [input];
  const files = [...new Set(paths.filter(filename => typeof filename === 'string' && path.isAbsolute(filename) && /\.(md|markdown)$/i.test(filename)))];
  if (!files.length) throw new Error('请拖入 .md 或 .markdown 文件。');
  for (const filename of files) {
    const stat = await fs.stat(filename);
    if (!stat.isFile()) throw new Error('请拖入 Markdown 文件，而不是文件夹。');
    await createDocument(filename);
  }
});
handle('doc:recent', () => settings.recent);
handle('doc:clearRecent', async () => { settings.recent = []; await atomicWrite(dataFile(), JSON.stringify(settings)); installMenu(); });
handle('doc:reopen', async (doc, encoding) => {
  if (!doc.path) throw new Error('请先打开一个文件。');
  if (doc.dirty) throw new Error('请先保存或撤销修改，再重新选择编码。');
  if (!['utf-8', 'gb18030', 'utf-16le', 'utf-16be'].includes(encoding)) throw new Error('不支持的编码。');
  Object.assign(doc, await readDoc(doc.path, encoding)); observe(doc); return publicDoc(doc);
});
handle('doc:save', async (doc, text, saveAs) => {
  if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_BYTES) throw new Error('文档内容超出大小限制。');
  let target = doc.path;
  if (saveAs || !target) {
    const result = await dialog.showSaveDialog(doc.win, { title: '另存为 UTF-8 Markdown', defaultPath: target || '未命名.md', filters });
    if (result.canceled) return null;
    target = result.filePath;
    const other = [...docs.values()].find(d => d !== doc && d.path && canonical(d.path) === canonical(target));
    if (other) throw new Error('目标文件已在其他窗口打开，请先关闭该窗口。');
  } else {
    let current;
    try { current = hash(await fs.readFile(target)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (current !== doc.fingerprint) {
      const choice = await dialog.showMessageBox(doc.win, { type: 'warning', message: '文件已被外部修改或删除', detail: '覆盖会替换磁盘上的版本，也可以取消后另存为。', buttons: ['取消', '覆盖保存'], defaultId: 0, cancelId: 0 });
      if (choice.response !== 1) return null;
    }
  }
  const meta = saveAs || !doc.path ? { encoding: 'utf-8', bom: false, newline: doc.newline } : doc;
  const data = encode(text, meta);
  const oldPath = doc.path;
  doc.saving = true;
  try {
    await atomicWrite(target, data);
    Object.assign(doc, { path: target, text, encoding: meta.encoding, bom: meta.bom, fingerprint: hash(data), dirty: false, recovered: false });
    await doc.draftQueue; await clearDraft(doc); await remember(target); observe(doc); doc.win.setTitle(title(doc));
    return { ...publicDoc(doc), moved: !!oldPath && canonical(oldPath) !== canonical(target) };
  } finally { doc.saving = false; }
});
handle('doc:resolveExternal', async (doc, action) => {
  if (action === 'reload') {
    const fresh = await readDoc(doc.path, doc.encoding);
    Object.assign(doc, fresh, { dirty: false }); await clearDraft(doc); doc.win.setTitle(title(doc)); return publicDoc(doc);
  }
  // Retaining local content does not clear disk fingerprint, so save still prompts.
  return null;
});
async function clearDraft(doc) { await fs.unlink(path.join(draftDir(), `${doc.id}.json`)).catch(() => {}); }
ipcMain.on('doc:state', (event, state) => {
  try {
    const doc = documentFor(event); doc.dirty = !!state.dirty; doc.win.setTitle(title(doc));
    if (!doc.dirty) doc.draftQueue = (doc.draftQueue || Promise.resolve()).then(async () => { if (!doc.dirty) await clearDraft(doc); }).catch(() => {});
  } catch {}
});
// Serialize writes per document, so cleanup cannot race a delayed draft write.
ipcMain.on('doc:draft', (event, text) => {
  try {
    const doc = documentFor(event);
    if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_BYTES) return;
    doc.draftQueue = (doc.draftQueue || Promise.resolve()).then(async () => {
      if (!doc.dirty || doc.win.isDestroyed()) return;
      await atomicWrite(path.join(draftDir(), `${doc.id}.json`), JSON.stringify({ id: doc.id, path: doc.path, text, encoding: doc.encoding, bom: doc.bom, newline: doc.newline, date: new Date().toISOString() }));
    }).catch(() => {});
  } catch {}
});
ipcMain.on('doc:close', async event => {
  try { const doc = documentFor(event); doc.dirty = false; await doc.draftQueue; await clearDraft(doc); doc.allowClose = true; doc.win.close(); } catch {}
});
handle('doc:recovery', async (_, id, action) => {
  const item = recovered.find(d => d.id === id); if (!item) return;
  if (action === 'restore') {
    // Open as unsaved: prevent overwriting the externally changed original.
    await createDocument(null, { ...item, id: crypto.randomUUID(), path: null });
  }
  await fs.unlink(path.join(draftDir(), `${item.id}.json`)).catch(() => {});
  recovered = recovered.filter(d => d.id !== id);
});
handle('doc:image', async (doc, src) => {
  if (typeof src !== 'string' || src.length > 8192) throw new Error('图片地址无效。');
  let filename;
  if (/^file:/i.test(src)) filename = fileURLToPath(src);
  else {
    if (/^[a-z][a-z\d+.-]*:/i.test(src) && !/^[a-z]:[\\/]/i.test(src)) throw new Error('不支持的图片协议。');
    if (!doc.path && !path.isAbsolute(src)) throw new Error('请先保存文档以确定相对图片目录。');
    let decoded; try { decoded = decodeURIComponent(src); } catch { decoded = src; }
    filename = path.resolve(doc.path ? path.dirname(doc.path) : '.', decoded);
  }
  const ext = path.extname(filename).toLowerCase();
  const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml' }[ext];
  if (!mime) throw new Error('不支持的图片格式。');
  const stat = await fs.stat(filename); if (!stat.isFile() || stat.size > MAX_BYTES) throw new Error('图片过大或无法读取。');
  const data = await fs.readFile(filename);
  return ext === '.svg' ? { svg: data.toString('utf8') } : { url: `data:${mime};base64,${data.toString('base64')}` };
});
handle('doc:link', async (doc, href) => {
  if (typeof href !== 'string' || href.length > 8192) return;
  if (/^https?:\/\//i.test(href)) { await shell.openExternal(new URL(href).href); return; }
  if (/^[a-z][a-z\d+.-]*:/i.test(href) && !/^file:/i.test(href)) throw new Error('出于安全考虑，不打开此协议。');
  let filename = /^file:/i.test(href) ? fileURLToPath(href) : path.resolve(doc.path ? path.dirname(doc.path) : '.', decodeURIComponent(href.split('#')[0]));
  if (!/\.(md|markdown|txt)$/i.test(filename)) throw new Error('仅直接打开 Markdown/文本链接，其他文件请在资源管理器中打开。');
  await createDocument(filename);
});
handle('doc:print', async (doc, html, pdf) => {
  if (typeof html !== 'string' || Buffer.byteLength(html) > 80 * 1024 * 1024) throw new Error('打印内容过大。');
  // Author scripts are prohibited by the document CSP. JavaScript remains enabled
  // so our own asset-ready check can run before Chromium prints the page.
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    if (process.env.INKSTONE_TEST_DATA) console.log('PRINT: load');
    const printDir = await fs.mkdtemp(path.join(app.getPath('temp'), 'inkstone-print-'));
    win.printDir = printDir;
    await fs.writeFile(path.join(printDir, 'document.html'), html, 'utf8');
    await win.loadFile(path.join(printDir, 'document.html'));
    // Local fonts/images are embedded, no network requests or document JavaScript.
    if (process.env.INKSTONE_TEST_DATA) console.log('PRINT: loaded, waiting for assets');
    await Promise.race([
      win.webContents.executeJavaScript('Promise.all([document.fonts.ready,...Array.from(document.images).map(i=>i.decode().catch(()=>{}))]).then(()=>true)'),
      new Promise((_, reject) => setTimeout(() => reject(new Error('打印资源准备超时，请缩小文档后重试。')), 12000))
    ]);
    if (process.env.INKSTONE_TEST_DATA) console.log('PRINT: assets ready');
    if (pdf) {
      const result = await dialog.showSaveDialog(doc.win, { defaultPath: (doc.path || '未命名').replace(/\.[^.\\/]+$/, '') + '.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      if (result.canceled) return false;
      const bytes = await win.webContents.printToPDF({ printBackground: true, pageSize: 'A4', preferCSSPageSize: true });
      await atomicWrite(result.filePath, bytes); return true;
    }
    return await new Promise((resolve, reject) => win.webContents.print({ silent: false, printBackground: true }, (success, reason) => success ? resolve(true) : /cancel/i.test(reason) ? resolve(false) : reject(new Error(reason))));
  } finally {
    const printDir = win.printDir; win.destroy();
    if (printDir) { await fs.unlink(path.join(printDir, 'document.html')).catch(() => {}); await fs.rmdir(printDir).catch(() => {}); }
  }
});

function installMenu() {
  const cmd = name => (_, win) => win?.webContents.send('command', name);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: '文件', submenu: [
      { id: 'new', label: '新建', accelerator: 'CmdOrCtrl+N', click: cmd('new') }, { id: 'open', label: '打开…', accelerator: 'CmdOrCtrl+O', click: cmd('open') },
      { label: '最近打开', submenu: settings.recent.length ? [...settings.recent.map(filename => ({ label: filename.replace(/&/g, '&&'), click: () => createDocument(filename) })), { type: 'separator' }, { label: '清空列表', click: async () => { settings.recent = []; await atomicWrite(dataFile(), JSON.stringify(settings)).catch(() => {}); installMenu(); } }] : [{ label: '暂无最近文件', enabled: false }] },
      { type: 'separator' }, { id: 'save', label: '保存', accelerator: 'CmdOrCtrl+S', click: cmd('save') }, { id: 'saveAs', label: '另存为 UTF-8…', accelerator: 'CmdOrCtrl+Shift+S', click: cmd('saveAs') },
      { label: '以其他编码重新打开', submenu: ['utf-8', 'gb18030', 'utf-16le', 'utf-16be'].map(enc => ({ label: enc.toUpperCase(), click: cmd(`encoding:${enc}`) })) },
      { type: 'separator' }, { id: 'print', label: '打印…', accelerator: 'CmdOrCtrl+P', click: cmd('print') }, { id: 'pdf', label: '导出 PDF…', click: cmd('pdf') }, { type: 'separator' }, { role: 'close', accelerator: 'CmdOrCtrl+W', label: '关闭窗口' }
    ] },
    { label: '编辑', submenu: [{ role: 'undo', label: '撤销' }, { role: 'redo', label: '重做' }, { type: 'separator' }, { role: 'cut', label: '剪切' }, { role: 'copy', label: '复制' }, { role: 'paste', label: '粘贴' }, { role: 'selectAll', label: '全选' }, { type: 'separator' }, { label: '查找', accelerator: 'CmdOrCtrl+F', click: cmd('find') }, { label: '替换', accelerator: 'CmdOrCtrl+H', click: cmd('replace') }] },
    { label: '视图', submenu: [{ label: '阅读 / 分屏', accelerator: 'CmdOrCtrl+E', click: cmd('mode') }, { label: '目录', click: cmd('outline') }, { label: '切换主题', click: cmd('theme') }, { type: 'separator' }, { id: 'remote', label: '切换远程图片加载', click: cmd('remote') }, { id: 'sync', label: '切换同步滚动', click: cmd('sync') }, { type: 'separator' }, { label: '放大预览', accelerator: 'CmdOrCtrl+=', click: cmd('zoomIn') }, { label: '缩小预览', accelerator: 'CmdOrCtrl+-', click: cmd('zoomOut') }, { label: '重置预览缩放', accelerator: 'CmdOrCtrl+0', click: cmd('zoomReset') }, { role: 'togglefullscreen', accelerator: 'F11', label: '全屏' }] },
    { label: '帮助', submenu: [{ id: 'example', label: 'Markdown 语法示例', click: cmd('example') }, { label: '关于墨阅', click: () => dialog.showMessageBox({ message: `墨阅 Inkstone Markdown ${app.getVersion()}`, detail: '本地 Markdown 阅读与编辑工具\n左侧预览 · 右侧编辑\nCtrl+E 切换阅读 / 分屏\n安装后在 Windows 打开方式中选择默认程序。' }) }] }
  ]));
}
function argFiles(argv) { return argv.filter(arg => !arg.startsWith('-') && /\.(md|markdown|txt)$/i.test(arg) && path.isAbsolute(arg)); }
const locked = app.requestSingleInstanceLock();
if (!locked) app.quit();
else {
  app.on('second-instance', async (_, argv) => { for (const filename of argFiles(argv)) await createDocument(filename); });
  app.whenReady().then(async () => {
    await fs.mkdir(draftDir(), { recursive: true });
    try {
      const stored = JSON.parse(await fs.readFile(dataFile(), 'utf8'));
      if (stored && Array.isArray(stored.recent)) settings = { recent: stored.recent.filter(p => typeof p === 'string' && path.isAbsolute(p)).slice(0, 10) };
    } catch {}
    for (const name of await fs.readdir(draftDir())) {
      if (!/^[\w-]+\.json$/.test(name)) continue;
      try { const item = JSON.parse(await fs.readFile(path.join(draftDir(), name), 'utf8')); if (item.id + '.json' === name && typeof item.text === 'string') recovered.push(item); } catch {}
    }
    app.on('web-contents-created', (_, contents) => {
      contents.session.setPermissionRequestHandler((_, __, callback) => callback(false));
      contents.session.setPermissionCheckHandler(() => false);
      contents.on('will-attach-webview', event => event.preventDefault());
    });
    installMenu();
    const files = argFiles(process.argv);
    if (files.length) for (const filename of files) await createDocument(filename);
    else await createDocument();
  }).catch(error => dialog.showErrorBox('启动失败', error.message));
  app.on('window-all-closed', () => app.quit());
}
