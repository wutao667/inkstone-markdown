import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import taskLists from 'markdown-it-task-lists';
import DOMPurify from 'dompurify';
import highlightCSS from 'highlight.js/styles/github.css?raw';
import articleCSS from './preview.css?raw';

let loadedMathCSS = '';
let highlighter: typeof import('highlight.js/lib/common').default | undefined;
const md: MarkdownIt = new MarkdownIt({
  html: true, linkify: true, breaks: false,
  highlight(code, language): string {
    if (language === 'mermaid') return '';
    try { if (highlighter?.getLanguage(language)) return highlighter.highlight(code, { language }).value; } catch {}
    return md.utils.escapeHtml(code);
  }
}).use(footnote).use(taskLists, { enabled: false });

md.inline.ruler.after('escape', 'math_inline', (state, silent) => {
  const start = state.pos;
  if (state.src[start] !== '$' || state.src[start + 1] === '$' || /\s/.test(state.src[start + 1] || ' ')) return false;
  let end = start + 1;
  while ((end = state.src.indexOf('$', end)) !== -1) {
    if (state.src[end - 1] !== '\\' && !/\s/.test(state.src[end - 1])) break;
    end++;
  }
  if (end === -1 || state.src.slice(start, end).includes('\n')) return false;
  if (!silent) { const token = state.push('math_inline', 'math', 0); token.content = state.src.slice(start + 1, end); }
  state.pos = end + 1; return true;
});
md.block.ruler.before('fence', 'math_block', (state, startLine, endLine, silent) => {
  const start = state.bMarks[startLine] + state.tShift[startLine];
  const first = state.src.slice(start, state.eMarks[startLine]).trim();
  if (!first.startsWith('$$')) return false;
  if (silent) return true;
  let end = startLine; let content = '';
  if (first.length > 3 && first.endsWith('$$')) content = first.slice(2, -2);
  else {
    const lines = [first.slice(2)]; let found = false;
    while (++end < endLine) {
      const line = state.src.slice(state.bMarks[end] + state.tShift[end], state.eMarks[end]);
      if (line.trim().endsWith('$$')) { lines.push(line.slice(0, line.lastIndexOf('$$'))); found = true; break; }
      lines.push(line);
    }
    if (!found) return false;
    content = lines.join('\n');
  }
  const token = state.push('math_block', 'math', 0); token.block = true; token.content = content; token.map = [startLine, end + 1]; state.line = end + 1; return true;
});
md.renderer.rules.math_inline = (tokens, idx, _, env) => {
  env.math ||= []; const id = env.math.length; env.math.push({ source: tokens[idx].content, block: false });
  return `<span data-math="${id}"></span>`;
};
md.renderer.rules.math_block = (tokens, idx, _, env) => {
  env.math ||= []; const id = env.math.length; env.math.push({ source: tokens[idx].content, block: true });
  return `<div class="math-block" data-math="${id}" data-line="${tokens[idx].map?.[0] || 0}"></div>`;
};

const baseFence = md.renderer.rules.fence!;
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  if (tokens[idx].info.trim() === 'mermaid') {
    env.diagrams ||= [];
    const id = env.diagrams.length;
    env.diagrams.push(tokens[idx].content);
    return `<div class="diagram" data-diagram="${id}" data-line="${tokens[idx].map?.[0] || 0}"><pre>${md.utils.escapeHtml(tokens[idx].content)}</pre></div>`;
  }
  return `<div class="code-wrap" data-line="${tokens[idx].map?.[0] || 0}"><button class="copy-code" type="button">复制</button>${baseFence(tokens, idx, options, env, self)}</div>`;
};

md.core.ruler.push('source_and_alerts', state => {
  const counts = new Map<string, number>();
  for (let i = 0; i < state.tokens.length; i++) {
    const token = state.tokens[i];
    if (token.map && token.nesting !== -1) token.attrSet('data-line', String(token.map[0]));
    if (token.type === 'heading_open') {
      const title = state.tokens[i + 1].content;
      const base = title.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s+/g, '-') || 'section';
      const count = counts.get(base) || 0; counts.set(base, count + 1);
      token.attrSet('id', count ? `${base}-${count}` : base);
    }
    if (token.type === 'blockquote_open') {
      const inline = state.tokens[i + 2];
      const alert = inline?.content.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:\n|$)/i);
      if (alert && inline.children) {
        token.attrJoin('class', `alert alert-${alert[1].toLowerCase()}`);
        const first = inline.children.find(t => t.type === 'text');
        if (first) first.content = first.content.replace(/^\[!\w+\]/, alert[1]);
      }
    }
  }
});

export interface Outline { id: string; title: string; level: number }
export interface Rendered { body: string; outline: Outline[]; warnings: string[] }
let mermaidPromise: Promise<typeof import('mermaid')> | undefined;
const purify = (html: string) => DOMPurify.sanitize(html, {
  ADD_TAGS: ['details', 'summary'], ADD_ATTR: ['data-line', 'data-diagram', 'class', 'id', 'target'],
  FORBID_TAGS: ['style', 'iframe', 'object', 'embed', 'form', 'input', 'textarea', 'script', 'base', 'link', 'meta'],
  FORBID_ATTR: ['style', 'srcset', 'autofocus']
});
function cleanSVG(svg: string) {
  const clean = DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true }, FORBID_TAGS: ['foreignObject', 'script', 'image', 'use', 'a'], FORBID_ATTR: ['href', 'xlink:href'] });
  return clean;
}
export async function renderMarkdown(source: string, remote: boolean, isStale: () => boolean): Promise<Rendered> {
  const env: { diagrams?: string[]; math?: { source: string; block: boolean }[] } = {};
  let front = '';
  const match = source.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n(?:---|\.\.\.)\s*(?:\r?\n|$)/);
  if (match) {
    front = `<details class="frontmatter" data-line="0"><summary>文档元信息</summary><pre>${md.utils.escapeHtml(match[1])}</pre></details>`;
    // Preserve source line mapping after hiding metadata.
    source = '\n'.repeat((match[0].match(/\n/g) || []).length) + source.slice(match[0].length);
  }
  const fragment = document.createElement('div');
  const tokens = md.parse(source, env);
  if (tokens.some(token => token.type === 'fence' && token.info.trim() && token.info.trim() !== 'mermaid')) {
    highlighter ||= (await import('highlight.js/lib/common')).default;
  }
  if (isStale()) return { body: '', outline: [], warnings: [] };
  fragment.innerHTML = purify(front + md.renderer.render(tokens, md.options, env).replace(/<input[^>]*type="checkbox"[^>]*>/g, tag => `<span class="task-check">${/\bchecked\b/.test(tag) ? '☑' : '☐'}</span>`));
  // Only trusted KaTeX output receives inline layout styles, after authored HTML
  // has been cleaned. Removing these styles would break fractions and exponents.
  if (env.math?.length) {
    const { renderMath, mathCSS } = await import('./math'); loadedMathCSS = mathCSS;
    if (isStale()) return { body: '', outline: [], warnings: [] };
    fragment.querySelectorAll<HTMLElement>('[data-math]').forEach(node => {
      const item = env.math?.[Number(node.dataset.math)];
      if (item) node.innerHTML = DOMPurify.sanitize(renderMath(item.source, item.block));
    });
  }
  const warnings: string[] = [];
  // Enforce resource policy after HTML cleaning. Remote URLs are opt-in.
  await Promise.all(Array.from(fragment.querySelectorAll('img')).map(async img => {
    const src = img.getAttribute('src') || ''; img.removeAttribute('src'); img.referrerPolicy = 'no-referrer';
    try {
      if (/^https?:\/\//i.test(src)) {
        if (!remote) throw new Error('远程图片未加载，从“视图”菜单开启远程图片后重试');
        img.src = src;
      } else if (/^data:image\/(png|jpeg|gif|webp|bmp);base64,/i.test(src)) img.src = src;
      else {
        const result = await window.desktop.image(src);
        if (!result.ok) throw new Error(result.error);
        if (result.value.svg) img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(cleanSVG(result.value.svg));
        else if (result.value.url) img.src = result.value.url;
      }
    } catch (error) {
      const label = document.createElement('span'); label.className = 'image-error';
      label.textContent = `▧ ${img.alt || '图片'} · ${(error as Error).message}`; label.title = src; img.replaceWith(label);
    }
  }));
  if (isStale()) return { body: '', outline: [], warnings: [] };
  if (env.diagrams?.length) {
    mermaidPromise ||= import('mermaid');
    const { default: mermaid } = await mermaidPromise;
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', htmlLabels: false, theme: 'neutral', maxTextSize: 30000, suppressErrorRendering: true, sequence: { useMaxWidth: true } });
    for (let idx = 0; idx < env.diagrams.length; idx++) {
      if (isStale()) break;
      const node = fragment.querySelector(`[data-diagram="${idx}"]`)!;
      try {
        if (idx >= 20) throw new Error('每篇最多自动渲染 20 个图表');
        if (env.diagrams[idx].length > 30000) throw new Error('图表内容过长');
        const { svg } = await mermaid.render(`diagram-${crypto.randomUUID()}`, env.diagrams[idx]);
        node.innerHTML = cleanSVG(svg);
      } catch (error) {
        node.classList.add('render-error');
        const message = document.createElement('p'); message.textContent = `图表未渲染：${String((error as Error).message).slice(0, 180)}`; node.prepend(message); warnings.push('部分图表未能渲染');
      }
    }
  }
  const outline = Array.from(fragment.querySelectorAll('h1,h2,h3,h4,h5,h6')).map(node => ({ id: node.id, title: node.textContent || '', level: Number(node.tagName[1]) }));
  return { body: fragment.innerHTML, outline, warnings };
}

export function previewDocument(body: string, dark: boolean, zoom: number, remote: boolean) {
  return `<!doctype html><html lang="zh-CN" class="${dark ? 'dark' : ''}"><head><meta charset="utf-8"><title>Markdown 文档 · 墨阅</title><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: ${remote ? 'https: http:' : ''}; style-src 'unsafe-inline'; font-src data:; script-src 'none'; base-uri 'none'; form-action 'none'"><style>${body.includes('class="katex') ? loadedMathCSS : ''}\n${highlightCSS}\n${articleCSS}\n:root{font-size:${zoom}px}</style></head><body><article class="markdown-body">${body}</article></body></html>`;
}
export const example = `# 让文字，清晰呈现。\n\n欢迎使用 **墨阅**。一个安静、专注的 Markdown 阅读与编辑工具。\n\n## 从这里开始\n\n- 通过 **文件 → 打开**，或把 Markdown 文件拖到窗口\n- 按 **Ctrl + E** 切换阅读与分屏编辑\n- 在右侧写作，左侧即时呈现效果\n- 按 **Ctrl + S** 保存，**Ctrl + P** 打印\n\n> [!TIP]\n> 所有文字处理都在本机完成，核心功能无需联网。\n\n## 一点 Markdown\n\n| 想做什么 | 怎么写 |\n| --- | --- |\n| 强调文字 | **粗体** 和 *斜体* |\n| 记录任务 | 任务列表 |\n| 表达公式 | $E = mc^2$ |\n\n- [x] 打开一个好想法\n- [ ] 写下下一段故事\n\n\`\`\`javascript\nconst idea = '从一个简单的想法开始';\nconsole.log(idea);\n\`\`\`\n\n## 图表也很简单\n\n\`\`\`mermaid\nflowchart LR\n  A[打开文档] --> B[阅读与编辑]\n  B --> C[保存或打印]\n\`\`\`\n\n## 数学与注释\n\n$$\n\\int_0^1 x^2\\,dx = \\frac{1}{3}\n$$\n\n好的文字，需要一点留白。[^1]\n\n[^1]: 支持脚注、表格、公式、Mermaid、代码高亮等常用语法。\n`;

export const welcome = `# 让文字，清晰呈现。\n\n通过 **文件 → 打开**，或把 Markdown 文件拖到窗口开始阅读。\n\n- **Ctrl + E** 切换阅读与分屏编辑\n- **Ctrl + S** 保存，**Ctrl + P** 打印\n- 语法示例在 **帮助 → Markdown 语法示例**\n\n核心功能离线可用，文档在本机处理。\n`;
