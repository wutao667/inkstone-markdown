import katex from 'katex';
import katexCSS from 'katex/dist/katex.css?raw';
const fonts = import.meta.glob('/node_modules/katex/dist/fonts/*.woff2', { eager: true, query: '?inline', import: 'default' }) as Record<string, string>;
export const mathCSS = katexCSS.replace(/src:\s*[^;]+;/g, source => {
  const filename = source.match(/fonts\/([^)'"\s]+\.woff2)/)?.[1];
  const data = filename && Object.entries(fonts).find(([key]) => key.endsWith('/' + filename))?.[1];
  return data ? `src:url("${data}") format("woff2");` : source;
});
export function renderMath(source: string, displayMode: boolean) {
  try { return katex.renderToString(source, { displayMode, throwOnError: false, trust: false, strict: 'ignore', maxExpand: 1000, maxSize: 20, output: 'html' }); }
  catch { return '<code class="render-error">公式无法渲染</code>'; }
}
