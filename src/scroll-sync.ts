import type { EditorHandle } from './editor';

type Side = 'preview' | 'editor';
type Point = { preview: number; editor: number };

// A shared piecewise-linear map works in both directions. Unlike a document-wide
// percentage, it preserves the correspondence around tall images and code blocks.
export function interpolate(points: Point[], side: Side, position: number): number {
  const other = side === 'preview' ? 'editor' : 'preview';
  if (position <= 0 || points.length < 2) return 0;
  let low = 0, high = points.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (points[mid][side] <= position) low = mid; else high = mid;
  }
  const a = points[low], b = points[high];
  const fraction = Math.max(0, Math.min(1, (position - a[side]) / (b[side] - a[side] || 1)));
  return a[other] + (b[other] - a[other]) * fraction;
}

export function createScrollSync(frame: Document, editor: EditorHandle, enabled: () => boolean) {
  const win = frame.defaultView!;
  const preview = frame.scrollingElement as HTMLElement;
  const source = editor.scrollElement;
  let owner: Side = 'preview';
  let animation = 0, disposed = false;
  let expected: Partial<Record<Side, number>> = {};
  let nodes: { node: HTMLElement; line: number }[] = [];
  let points: Point[] = [];
  let invalid = true, sizeKey = '';
  const cleanups: (() => void)[] = [];

  function measure() {
    const key = [preview.scrollHeight, preview.clientHeight, source.scrollHeight, source.clientHeight, source.clientWidth].join(':');
    if (!invalid && key === sizeKey) return;
    invalid = false; sizeKey = key;
    // Keep the first visible block for each source line; list/container tokens
    // often share a line with their first child. Hidden/folded blocks have no box.
    const used = new Set<number>();
    nodes = Array.from(frame.querySelectorAll<HTMLElement>('[data-line]'))
      .map(node => ({ node, line: Number(node.dataset.line) }))
      .filter(({ node, line }) => Number.isFinite(line) && node.getClientRects().length > 0)
      .sort((a, b) => a.line - b.line)
      .filter(({ line }) => { if (used.has(line)) return false; used.add(line); return true; });
    const tops = editor.lineTops(nodes.map(item => item.line));
    const maxPreview = Math.max(0, preview.scrollHeight - preview.clientHeight);
    const maxEditor = Math.max(0, source.scrollHeight - source.clientHeight);
    points = [{ preview: 0, editor: 0 }];
    for (let i = 0; i < nodes.length; i++) {
      const point = { preview: nodes[i].node.getBoundingClientRect().top + win.scrollY - 24, editor: tops[i] - 24 };
      const last = points[points.length - 1];
      // Endpoints explicitly map the two scrollable ranges. Exclude knots that
      // would clamp early, otherwise one side stalls before reaching the end.
      if (point.preview > last.preview && point.editor > last.editor && point.preview < maxPreview && point.editor < maxEditor) points.push(point);
    }
    points.push({ preview: maxPreview, editor: maxEditor });
  }
  function update() {
    animation = 0;
    if (disposed || !enabled()) return;
    measure();
    const other: Side = owner === 'preview' ? 'editor' : 'preview';
    const target = other === 'preview' ? preview : source;
    const value = interpolate(points, owner, owner === 'preview' ? preview.scrollTop : source.scrollTop);
    if (Math.abs(target.scrollTop - value) < 0.5) return;
    target.scrollTop = value;
    // Keep ownership until input on the other pane. CodeMirror may adjust its
    // scroll again after measuring wrapped lines; those are still echoes, even
    // when their value differs from our original target.
    expected[other] = target.scrollTop;
  }
  function schedule(side = owner) {
    owner = side;
    if (!animation && !disposed) animation = requestAnimationFrame(update);
  }
  function listen(target: EventTarget, type: string, fn: EventListener) {
    target.addEventListener(type, fn, { passive: true });
    cleanups.push(() => target.removeEventListener(type, fn));
  }
  for (const side of ['preview', 'editor'] as const) {
    const element = side === 'preview' ? preview : source;
    const events = side === 'preview' ? win : source;
    listen(events, 'scroll', () => {
      if (expected[side] !== undefined) return;
      expected[side] = undefined;
      schedule(side);
    });
    for (const type of ['wheel', 'pointerdown', 'keydown', 'touchstart']) {
      listen(events, type, () => { expected[side] = undefined; owner = side; });
    }
  }
  const observer = new ResizeObserver(() => { invalid = true; schedule(); });
  observer.observe(frame.querySelector('article')!);
  observer.observe(source);
  listen(frame, 'load', () => { invalid = true; schedule(); });
  listen(frame, 'toggle', () => { invalid = true; schedule(); });
  frame.fonts.ready.then(() => { if (!disposed) { invalid = true; schedule(); } });
  return {
    refresh(side?: Side) { if (side) expected[side] = undefined; invalid = true; schedule(side); },
    destroy() { disposed = true; cancelAnimationFrame(animation); observer.disconnect(); cleanups.forEach(fn => fn()); }
  };
}
