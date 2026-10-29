const { contextBridge, ipcRenderer } = require('electron');
const invoke = (name) => (...args) => ipcRenderer.invoke(name, ...args);
const dropErrors = new Set();
contextBridge.exposeInMainWorld('desktop', {
  init: invoke('doc:init'), open: invoke('doc:open'), newDocument: invoke('doc:new'),
  save: invoke('doc:save'), recent: invoke('doc:recent'), clearRecent: invoke('doc:clearRecent'),
  reopen: invoke('doc:reopen'), image: invoke('doc:image'), link: invoke('doc:link'),
  print: invoke('doc:print'), resolveExternal: invoke('doc:resolveExternal'),
  recovery: invoke('doc:recovery'),
  state: (state) => ipcRenderer.send('doc:state', state),
  draft: (text) => ipcRenderer.send('doc:draft', text),
  close: () => ipcRenderer.send('doc:close'),
  on: (name, fn) => {
    if (name === 'drop-error') { dropErrors.add(fn); return () => dropErrors.delete(fn); }
    if (!['command', 'external-change', 'close-request'].includes(name)) return () => {};
    const handler = (_, value) => fn(value);
    ipcRenderer.on(name, handler); return () => ipcRenderer.removeListener(name, handler);
  }
});
// Resolve OS-backed File objects in the isolated preload world. Capture before
// CodeMirror's handlers, and bind the separate preview document after every load.
// The iframe keeps its script prohibition and never receives the desktop bridge.
const { webUtils } = require('electron');
const boundDocuments = new WeakSet();
const boundFrames = new WeakSet();
function isFileDrag(event) {
  const transfer = event.dataTransfer;
  return !!transfer && (Array.from(transfer.types).includes('Files') || transfer.files.length > 0);
}
function rejectFileDrop(error) {
  for (const notify of dropErrors) notify(error.message || String(error));
}
function bindWindow(target) {
  if (!target || boundDocuments.has(target.document)) return;
  boundDocuments.add(target.document);
  const accept = event => {
    if (!isFileDrag(event)) return; // Preserve ordinary text/selection dragging.
    event.preventDefault();
    event.stopImmediatePropagation();
    event.dataTransfer.dropEffect = 'copy';
  };
  target.addEventListener('dragenter', accept, true);
  target.addEventListener('dragover', accept, true);
  target.addEventListener('drop', event => {
    if (!isFileDrag(event)) return;
    accept(event);
    try {
      // Read synchronously while DataTransfer still permits access to the files.
      const paths = Array.from(event.dataTransfer.files).map(file => webUtils.getPathForFile(file)).filter(Boolean);
      if (!paths.length) throw new Error('无法取得拖入文件的路径，请从资源管理器拖入本地 Markdown 文件。');
      ipcRenderer.invoke('doc:drop', paths).then(result => {
        if (!result.ok) rejectFileDrop(new Error(result.error));
      }).catch(rejectFileDrop);
    } catch (error) { rejectFileDrop(error); }
  }, true);
}
function bindPreviews() {
  for (const frame of document.querySelectorAll('iframe')) {
    const attach = () => { try { bindWindow(frame.contentWindow); } catch {} };
    if (!boundFrames.has(frame)) { boundFrames.add(frame); frame.addEventListener('load', attach); }
    attach();
  }
}
bindWindow(window);
new MutationObserver(bindPreviews).observe(document, { childList: true, subtree: true });
document.addEventListener('DOMContentLoaded', bindPreviews, { once: true });
