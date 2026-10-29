import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { EditorHandle } from './editor';
import { createScrollSync } from './scroll-sync';
import { renderMarkdown, previewDocument, welcome, example, type Outline } from './markdown';
import './style.css';

const api = window.desktop;
const empty: DocumentData = { path: null, text: '', encoding: 'utf-8', newline: 'LF', bom: false };
const nameOf = (path: string | null) => path?.split(/[\\/]/).pop() || '未命名.md';
const preference = <T,>(key: string, fallback: T): T => { try { return JSON.parse(localStorage.getItem(key) || 'null') ?? fallback; } catch { return fallback; } };
const outlineMin = 140;
const outlineCollapse = 96;
function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const paths: Record<string, React.ReactNode> = {
    book: <><path d="M3 4h7c1.2 0 2 1 2 2v15c0-1.2-1-2-2-2H3zM21 4h-7c-1.2 0-2 1-2 2v15c0-1.2 1-2 2-2h7z" /></>,
    save: <><path d="M4 3h13l3 3v15H4zM7 3v6h9V3M7 21v-8h10v8" /></>,
    split: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M12 4v16M16 9h2M16 13h2" /></>,
    list: <path d="M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1" />,
    search: <><circle cx="10" cy="10" r="6" /><path d="m15 15 6 6" /></>,
    moon: <path d="M20.5 14A9 9 0 0 1 10 3.5 9 9 0 1 0 20.5 14z" />,
    check: <path d="m5 12 4 4L19 6" />,
    close: <path d="m6 6 12 12M18 6 6 18" />,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name] || paths.book}</svg>;
}
function Button({ icon, children, onClick, active, title, disabled, className = '' }: { icon?: string; children?: React.ReactNode; onClick?: () => void; active?: boolean; title?: string; disabled?: boolean; className?: string }) {
  return <button className={`button ${active ? 'active' : ''} ${className}`} onClick={onClick} title={title} aria-label={title || (typeof children === 'string' ? children : undefined)} disabled={disabled}>{icon && <Icon name={icon} />}{children && <span>{children}</span>}</button>;
}

function App() {
  const [doc, setDoc] = useState<DocumentData>(empty);
  const [text, setText] = useState('');
  const [baseline, setBaseline] = useState('');
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<'read' | 'edit'>('read');
  const [dark, setDark] = useState(preference('dark', false));
  const [outlineOpen, setOutlineOpen] = useState(preference('outline', false));
  const [outlineWidth, setOutlineWidth] = useState(() => {
    const width = preference('outlineWidth', 210);
    return Number.isFinite(width) ? Math.max(outlineMin, Math.min(480, width)) : 210;
  });
  const [outlineDragWidth, setOutlineDragWidth] = useState<number | null>(null);
  const [ratio, setRatio] = useState(preference('ratio', 50));
  const [sync, setSync] = useState(preference('sync', true));
  const [remote, setRemote] = useState(false);
  const [zoom, setZoom] = useState(preference('zoom', 16));
  const [rendered, setRendered] = useState('');
  const [outline, setOutline] = useState<Outline[]>([]);
  const [rendering, setRendering] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [recovery, setRecovery] = useState<Recovery[]>([]);
  const [conflict, setConflict] = useState(false);
  const [closeModal, setCloseModal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState({ line: 1, col: 1 });
  const [findOpen, setFindOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState(0);
  const [matchIndex, setMatchIndex] = useState(0);
  const editorHost = useRef<HTMLDivElement>(null);
  const previewSearch = useRef<HTMLInputElement>(null);
  const editor = useRef<EditorHandle | null>(null);
  const iframe = useRef<HTMLIFrameElement>(null);
  const splitArea = useRef<HTMLDivElement>(null);
  const workspace = useRef<HTMLElement>(null);
  const outlineDrag = useRef<{ pointer: number; x: number; width: number; current: number; collapsed: boolean } | null>(null);
  const frameScroll = useRef(0);
  const scrollSync = useRef<ReturnType<typeof createScrollSync> | null>(null);
  const renderVersion = useRef(0);
  const latest = useRef({ text, doc, dirty: false, mode, sync, dark });
  latest.current = { text, doc, dirty: text !== baseline, mode, sync, dark };
  const dirty = text !== baseline;
  const isWelcome = !doc.path && text === '' && mode === 'read';
  const pendingEditorSearch = useRef(false);
  const firstRender = useRef(true);
  const executeRef = useRef<(name: string) => void>(() => {});

  const unwrap = useCallback(async <T,>(promise: Promise<Result<T>>): Promise<T> => {
    const result = await promise;
    if (!result.ok) throw new Error(result.error);
    return result.value;
  }, []);
  const notify = (text: string) => { setMessage(text); };
  const replaceDocument = useCallback((next: DocumentData, recovered = false) => {
    setDoc(next); setText(next.text); setBaseline(recovered ? '\u0000' : next.text);
    if (editor.current) {
      editor.current.setText(next.text);
    }
  }, []);
  function connectScrollSync(side: 'preview' | 'editor') {
    scrollSync.current?.destroy(); scrollSync.current = null;
    const frame = iframe.current?.contentDocument;
    if (!frame?.querySelector('article') || !editor.current) return;
    scrollSync.current = createScrollSync(frame, editor.current, () => latest.current.sync && latest.current.mode === 'edit');
    scrollSync.current.refresh(side);
  }

  useEffect(() => {
    if (!api) { setError('请通过桌面程序打开此应用。'); return; }
    unwrap(api.init()).then(data => {
      replaceDocument(data.document, data.document.recovered || data.document.unsaved); setRecovery(data.recovery);
      if (data.document.recovered || (data.document as any).editing) setMode('edit');
      setReady(true);
    }).catch(e => setError(e.message));
  }, []);
  useEffect(() => {
    if (!ready || mode !== 'edit' || !editorHost.current) return;
    if (editor.current) {
      if (pendingEditorSearch.current) { pendingEditorSearch.current = false; editor.current.find(); }
      return;
    }
    let cancelled = false;
    import('./editor').then(({ createEditor }) => {
      if (cancelled || !editorHost.current) return;
      editor.current = createEditor(editorHost.current, {
        text: latest.current.text, dark: latest.current.dark,
        onChange: setText,
        onLayout: () => scrollSync.current?.refresh(),
        onSelection: (line, col) => {
          setLine({ line, col });
        }
      });
      connectScrollSync('preview');
      if (pendingEditorSearch.current) { pendingEditorSearch.current = false; editor.current.find(); }
    }).catch(error => setError('编辑器加载失败：' + error.message));
    return () => { cancelled = true; };
  }, [ready, mode]);
  useEffect(() => () => { scrollSync.current?.destroy(); editor.current?.destroy(); editor.current = null; }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'; localStorage.setItem('dark', JSON.stringify(dark));
    editor.current?.setTheme(dark);
  }, [dark, ready]);
  useEffect(() => { localStorage.setItem('ratio', JSON.stringify(ratio)); }, [ratio]);
  useEffect(() => { localStorage.setItem('outline', JSON.stringify(outlineOpen)); }, [outlineOpen]);
  useEffect(() => { localStorage.setItem('outlineWidth', JSON.stringify(outlineWidth)); }, [outlineWidth]);
  useEffect(() => { if (!outlineOpen && !outlineDrag.current?.collapsed) { outlineDrag.current = null; setOutlineDragWidth(null); } }, [outlineOpen]);
  useEffect(() => { localStorage.setItem('zoom', JSON.stringify(zoom)); }, [zoom]);
  useEffect(() => { localStorage.setItem('sync', JSON.stringify(sync)); scrollSync.current?.refresh('preview'); }, [sync, mode]);
  useEffect(() => { if (!ready) return; api.state({ dirty }); }, [dirty, ready]);
  useEffect(() => {
    if (!ready || !dirty) return;
    const timer = setTimeout(() => api.draft(text), 850); return () => clearTimeout(timer);
  }, [text, dirty, ready]);
  useEffect(() => {
    if (!message) return; const timer = setTimeout(() => setMessage(''), 4500); return () => clearTimeout(timer);
  }, [message]);
  useEffect(() => {
    if (!ready) return;
    const version = ++renderVersion.current; setRendering(true);
    const timer = setTimeout(() => {
      renderMarkdown(isWelcome ? welcome : text, remote, () => version !== renderVersion.current).then(result => {
        if (version !== renderVersion.current) return;
        frameScroll.current = iframe.current?.contentWindow?.scrollY || 0;
        setRendered(result.body); setOutline(result.outline); setRendering(false); firstRender.current = false;
        if (result.warnings.length) notify(result.warnings[0]);
      }).catch(e => { if (version === renderVersion.current) { setRendering(false); setError(`预览失败：${e.message}`); } });
    }, firstRender.current ? 0 : 180);
    return () => { clearTimeout(timer); renderVersion.current++; };
  }, [text, remote, ready, isWelcome, doc.path]);

  async function save(saveAs = false) {
    if (busy) return false;
    setBusy(true);
    try {
      const content = latest.current.text;
      const result = await unwrap(api.save(content, saveAs));
      if (!result) return false;
      setDoc(result); setBaseline(content); setConflict(false);
      // Edits made while a save dialog is open remain dirty.
      api.state({ dirty: latest.current.text !== content });
      if (latest.current.text !== content) api.draft(latest.current.text);
      notify(result.moved ? '已另存为。相对图片将按新目录解析，请检查路径。' : '已保存');
      return latest.current.text === content;
    } catch (e) { setError((e as Error).message); return false; } finally { setBusy(false); }
  }
  async function print(pdf: boolean) {
    setBusy(true); setError('');
    try {
      // Render exactly the current text; never print an outdated debounced preview.
      const result = await renderMarkdown(isWelcome ? welcome : latest.current.text, remote, () => false);
      const frame = document.createElement('iframe'); frame.hidden = true; frame.sandbox.add('allow-same-origin'); document.body.append(frame);
      try {
        const loaded = new Promise<void>(resolve => frame.onload = () => resolve());
        frame.srcdoc = previewDocument(result.body, false, 16, remote); await loaded;
        const content = frame.contentDocument!;
        await Promise.race([Promise.all(Array.from(content.images).map(image => image.decode().catch(() => {}))), new Promise(resolve => setTimeout(resolve, 7000))]);
        // Embed remote images when enabled; warn rather than silently omit them.
        const remoteImages = Array.from(content.images).filter(img => /^https?:/i.test(img.src));
        if (remoteImages.length) throw new Error('打印前请将远程图片保存到本地并使用相对路径，或关闭“远程图片”以打印占位提示。');
        const success = await unwrap(api.print(previewDocument(content.querySelector('article')!.innerHTML, false, 16, false), pdf));
        if (success) notify(pdf ? 'PDF 已导出' : '已提交打印');
      } finally { frame.remove(); }
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  function find(replace = false) {
    if (mode === 'edit' || replace) {
      if (mode === 'edit' && editor.current) editor.current.find();
      else { pendingEditorSearch.current = true; setMode('edit'); }
    } else {
      setFindOpen(true);
      requestAnimationFrame(() => { previewSearch.current?.focus(); previewSearch.current?.select(); });
    }
  }
  useEffect(() => {
    const searchShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f') {
        event.preventDefault(); event.stopImmediatePropagation(); executeRef.current('find');
      }
    };
    window.addEventListener('keydown', searchShortcut, true);
    return () => window.removeEventListener('keydown', searchShortcut, true);
  }, []);
  executeRef.current = async command => {
    try {
      if (command === 'open') await unwrap(api.open());
      else if (command === 'new') await unwrap(api.newDocument());
      else if (command === 'save') await save();
      else if (command === 'saveAs') await save(true);
      else if (command === 'print' || command === 'pdf') await print(command === 'pdf');
      else if (command === 'mode') setMode(mode === 'read' ? 'edit' : 'read');
      else if (command === 'outline') setOutlineOpen(!outlineOpen);
      else if (command === 'theme') setDark(!dark);
      else if (command === 'remote') { setRemote(!remote); notify(remote ? '远程图片已关闭' : '远程图片已开启'); }
      else if (command === 'sync') { setSync(!sync); notify(sync ? '同步滚动已关闭' : '同步滚动已开启'); }
      else if (command === 'zoomIn') setZoom(v => Math.min(26, v + 1));
      else if (command === 'zoomOut') setZoom(v => Math.max(12, v - 1));
      else if (command === 'zoomReset') setZoom(16);
      else if (command === 'find' || command === 'replace') find(command === 'replace');
      else if (command === 'example') await unwrap(api.newDocument(example));
      else if (command.startsWith('encoding:')) replaceDocument(await unwrap(api.reopen(command.slice(9))));
    } catch (e) { setError((e as Error).message); }
  };
  useEffect(() => {
    if (!api) return;
    const unsub = [api.on('command', name => executeRef.current(name)), api.on('drop-error', message => setError(message)), api.on('close-request', () => setCloseModal(true)), api.on('external-change', data => {
      if (data.document && !latest.current.dirty) { replaceDocument(data.document); notify('文件已从磁盘更新'); }
      else { setConflict(true); notify(data.missing ? '文件在磁盘上已被移走或无法访问' : '检测到外部修改，请选择处理方式'); }
    })];
    return () => unsub.forEach(fn => fn());
  }, []);
  function bindFrame() {
    const frame = iframe.current?.contentDocument; if (!frame) return;
    const win = frame.defaultView!;
    win.scrollTo(0, frameScroll.current);
    frame.addEventListener('click', event => {
      const target = event.target as Element;
      const copy = target.closest<HTMLButtonElement>('.copy-code');
      if (copy) { const code = copy.parentElement?.querySelector('code')?.textContent || ''; navigator.clipboard.writeText(code).then(() => notify('代码已复制')).catch(() => setError('复制失败')); return; }
      const anchor = target.closest('a'); if (!anchor) return;
      event.preventDefault(); const href = anchor.getAttribute('href') || '';
      if (href.startsWith('#')) {
        let id = href.slice(1); try { id = decodeURIComponent(id); } catch {}
        frame.getElementById(id)?.scrollIntoView({ block: 'start' });
        scrollSync.current?.refresh('preview');
      } else unwrap(api.link(href)).catch(e => setError(e.message));
    });
    frame.addEventListener('keydown', event => {
      if ((event.ctrlKey || event.metaKey) && ['f', 'e', 's', 'p', 'o', 'n', 'h'].includes(event.key.toLowerCase())) {
        event.preventDefault(); const cmd: Record<string, string> = { f: 'find', e: 'mode', s: event.shiftKey ? 'saveAs' : 'save', p: 'print', o: 'open', n: 'new', h: 'replace' }; executeRef.current(cmd[event.key.toLowerCase()]);
      }
    });
    win.addEventListener('scroll', () => {
      frameScroll.current = win.scrollY;
    }, { passive: true });
    connectScrollSync('editor');
    highlightFind();
  }
  function highlightFind() {
    const frame = iframe.current?.contentDocument; if (!frame?.body) return;
    frame.querySelectorAll('mark.search-hit').forEach(mark => mark.replaceWith(frame.createTextNode(mark.textContent || ''))); frame.body.normalize();
    if (!query || !findOpen) { setMatches(0); return; }
    const walker = frame.createTreeWalker(frame.querySelector('article')!, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = []; let current;
    while ((current = walker.nextNode())) if (current.parentElement?.tagName !== 'STYLE') nodes.push(current as Text);
    let count = 0;
    for (const node of nodes) {
      const value = node.textContent || ''; const lower = value.toLowerCase(); const needle = query.toLowerCase();
      let index = lower.indexOf(needle); if (index < 0) continue;
      const part = frame.createDocumentFragment(); let offset = 0;
      while (index >= 0 && count < 1000) {
        part.append(value.slice(offset, index)); const mark = frame.createElement('mark'); mark.className = 'search-hit'; mark.textContent = value.slice(index, index + query.length); part.append(mark); count++; offset = index + query.length; index = lower.indexOf(needle, offset);
      }
      part.append(value.slice(offset)); node.replaceWith(part);
    }
    setMatches(count); setMatchIndex(0); frame.querySelector('mark.search-hit')?.scrollIntoView({ block: 'center' });
    if (count) scrollSync.current?.refresh('preview');
  }
  useEffect(() => { highlightFind(); }, [query, findOpen]);
  function nextMatch() {
    const marks = iframe.current?.contentDocument?.querySelectorAll('mark.search-hit'); if (!marks?.length) return;
    const next = (matchIndex + 1) % marks.length; setMatchIndex(next); marks[next].scrollIntoView({ block: 'center' });
    scrollSync.current?.refresh('preview');
  }
  function startDrag(event: React.PointerEvent) {
    event.preventDefault(); const element = event.currentTarget; element.setPointerCapture(event.pointerId);
    const move = (e: Event) => { const rect = splitArea.current!.getBoundingClientRect(); setRatio(Math.max(25, Math.min(75, ((e as PointerEvent).clientX - rect.left) / rect.width * 100))); };
    const end = () => { element.removeEventListener('pointermove', move); element.removeEventListener('pointerup', end); element.removeEventListener('pointercancel', end); };
    element.addEventListener('pointermove', move); element.addEventListener('pointerup', end); element.addEventListener('pointercancel', end);
  }
  function maxOutlineWidth() { return Math.min(480, (workspace.current?.clientWidth || 1000) * .45); }
  function finishOutlineDrag(cancel = false) {
    const drag = outlineDrag.current; if (!drag) return;
    outlineDrag.current = null; setOutlineDragWidth(null);
    if (drag.collapsed) setOutlineOpen(false);
    else if (!cancel) setOutlineWidth(Math.max(outlineMin, Math.min(maxOutlineWidth(), drag.current)));
    if (workspace.current?.hasPointerCapture(drag.pointer)) workspace.current.releasePointerCapture(drag.pointer);
  }
  function startOutlineDrag(event: React.PointerEvent<HTMLElement>) {
    if (event.button !== 0) return;
    event.preventDefault(); event.currentTarget.focus();
    const width = workspace.current?.querySelector('.outline')?.getBoundingClientRect().width || outlineWidth;
    outlineDrag.current = { pointer: event.pointerId, x: event.clientX, width, current: width, collapsed: false };
    // Capture on the stable workspace, which survives when the sidebar hides.
    // Keep capture until release so crossing the preview iframe cannot lose it.
    setOutlineDragWidth(width); workspace.current?.setPointerCapture(event.pointerId);
  }
  function moveOutlineDrag(event: React.PointerEvent<HTMLElement>) {
    const drag = outlineDrag.current; if (!drag || drag.pointer !== event.pointerId || drag.collapsed) return;
    const width = Math.min(maxOutlineWidth(), drag.width + event.clientX - drag.x);
    drag.current = width;
    if (width < outlineCollapse) { drag.collapsed = true; setOutlineOpen(false); setOutlineDragWidth(0); }
    else setOutlineDragWidth(width);
  }
  function outlineResizeKey(event: React.KeyboardEvent<HTMLElement>) {
    if (event.key === 'Escape' && outlineDrag.current) { event.preventDefault(); finishOutlineDrag(true); return; }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const width = (workspace.current?.querySelector('.outline')?.getBoundingClientRect().width || outlineWidth) + (event.key === 'ArrowLeft' ? -20 : 20);
    if (width < outlineMin) setOutlineOpen(false);
    else setOutlineWidth(Math.min(maxOutlineWidth(), width));
  }
  const srcdoc = React.useMemo(() => previewDocument(rendered, dark, zoom, remote), [rendered, dark, zoom, remote]);
  return <div className={`app${outlineDragWidth !== null ? ' resizing-outline' : ''}`}>
    <div className="toolbar" role="toolbar" aria-label="文档工具栏">
      <div className="toolbar-group"><Button icon="list" active={outlineOpen} title="文档目录" onClick={() => setOutlineOpen(!outlineOpen)} /></div>
      <div className="mode-switch" aria-label="显示模式"><Button icon="book" active={mode === 'read'} onClick={() => setMode('read')}>阅读</Button><Button icon="split" active={mode === 'edit'} onClick={() => setMode('edit')}>分屏编辑</Button></div>
      <div className="toolbar-group right"><Button icon="search" title="搜索 · Ctrl+F" onClick={() => find()} /><Button icon="moon" title="切换浅色 / 深色" onClick={() => setDark(!dark)} /></div>
    </div>
    {error && <div className="banner error" role="alert"><span>{error}</span><Button icon="close" title="关闭提示" onClick={() => setError('')} /></div>}
    {conflict && <div className="banner conflict"><span>磁盘文件已变化。当前修改已保留。</span><button onClick={async () => { try { const result = await unwrap(api.resolveExternal('reload')); if (result) replaceDocument(result); setConflict(false); } catch (e) { setError((e as Error).message); } }}>放弃当前修改并重新加载</button><button onClick={() => setConflict(false)}>保留当前版本</button><button onClick={() => save(true)}>另存为</button></div>}
    {recovery.length > 0 && <div className="recovery-bar"><strong>发现未保存的草稿</strong>{recovery.map(item => <div key={item.id}><span title={item.path || ''}>{nameOf(item.path)}</span><button onClick={async () => { await unwrap(api.recovery(item.id, 'restore')); setRecovery(v => v.filter(d => d.id !== item.id)); }}>恢复到新窗口</button><button onClick={async () => { await unwrap(api.recovery(item.id, 'discard')); setRecovery(v => v.filter(d => d.id !== item.id)); }}>丢弃</button></div>)}</div>}
    <main className="workspace" ref={workspace} onPointerMove={moveOutlineDrag} onPointerUp={e => { if (outlineDrag.current?.pointer === e.pointerId) finishOutlineDrag(); }} onPointerCancel={() => finishOutlineDrag(true)} onLostPointerCapture={() => finishOutlineDrag(true)}>
      {outlineOpen && <><aside id="document-outline" className="outline" style={{ width: outlineDragWidth ?? outlineWidth, maxWidth: 'min(480px, 45%)' }}><div className="outline-title">文档目录<span>{outline.length}</span></div>{outline.length ? outline.map((heading, idx) => <button key={`${heading.id}-${idx}`} style={{ paddingLeft: 18 + (heading.level - 1) * 12 }} onClick={() => { iframe.current?.contentDocument?.getElementById(heading.id)?.scrollIntoView({ block: 'start' }); scrollSync.current?.refresh('preview'); }}>{heading.title}</button>) : <p>标题会显示在这里</p>}</aside><div className="outline-resizer" role="separator" aria-label="调整目录宽度，向左拖动可隐藏" aria-controls="document-outline" aria-orientation="vertical" aria-valuemin={outlineCollapse} aria-valuemax={480} aria-valuenow={Math.round(outlineDragWidth ?? outlineWidth)} tabIndex={0} onPointerDown={startOutlineDrag} onKeyDown={outlineResizeKey} /></>}
      <div className={`split-area ${mode}`} ref={splitArea}>
        <section className="preview-pane" aria-label="文档预览" aria-busy={rendering} style={{ width: mode === 'edit' ? `${ratio}%` : '100%' }}>
          {findOpen && <div className="preview-find"><Icon name="search" size={15} /><input ref={previewSearch} aria-label="查找预览内容" placeholder="在文档中查找…" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') nextMatch(); if (e.key === 'Escape') setFindOpen(false); }} autoFocus /><span>{matches ? `${matchIndex + 1} / ${matches}` : '0 处'}</span><button onClick={nextMatch}>下一处</button><Button icon="close" title="关闭查找" onClick={() => setFindOpen(false)} /></div>}
          <iframe title="Markdown 预览" ref={iframe} sandbox="allow-same-origin" srcDoc={srcdoc} onLoad={bindFrame} />
        </section>
        <div className="splitter" role="separator" aria-label="调整预览与编辑宽度" aria-orientation="vertical" aria-valuemin={25} aria-valuemax={75} aria-valuenow={ratio} tabIndex={0} onPointerDown={startDrag} onKeyDown={e => { if (e.key === 'ArrowLeft') setRatio(v => Math.max(25, v - 2)); if (e.key === 'ArrowRight') setRatio(v => Math.min(75, v + 2)); }}><span /></div>
        <section className="editor-pane" aria-label="Markdown 源码"><div className="editor-host" ref={editorHost} /></section>
      </div>
    </main>
    <footer className="statusbar"><div><span className={`status-dot ${dirty ? 'unsaved' : ''}`} />{busy ? '正在处理…' : dirty ? '尚未保存' : doc.path ? '已保存到本地' : '就绪'}<span className="status-separator" />{text.length.toLocaleString()} 字符</div><div>{mode === 'edit' && <span>行 {line.line}，列 {line.col}</span>}<span>{doc.encoding.toUpperCase()}{doc.bom ? ' BOM' : ''}</span><span>{doc.newline}</span></div></footer>
    {message && <div className="toast" role="status"><Icon name="check" />{message}</div>}
    {closeModal && <div className="modal-backdrop"><div className="modal" role="dialog" aria-modal="true" aria-labelledby="close-title"><div className="modal-icon"><Icon name="save" size={26} /></div><h2 id="close-title">保存对文档的修改？</h2><p>{nameOf(doc.path)} 有尚未保存的内容。</p><div className="modal-actions"><Button onClick={() => setCloseModal(false)}>取消</Button><Button onClick={() => api.close()} disabled={busy}>不保存</Button><Button className="primary" disabled={busy} onClick={async () => { if (await save()) api.close(); }}>保存并关闭</Button></div></div></div>}
  </div>;
}

createRoot(document.getElementById('root')!).render(<App />);
