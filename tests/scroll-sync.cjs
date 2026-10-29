const { _electron: electron } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

async function run() {
  const root = path.resolve(__dirname, '..');
  const output = path.join(root, 'test-output');
  await fs.mkdir(output, { recursive: true });
  const profile = await fs.mkdtemp(path.join(output, 'scroll-profile-'));
  const fixture = path.join(output, '双向滚动验证.md');
  await fs.writeFile(path.join(output, 'scroll-image.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="360" height="420"><rect width="360" height="420" fill="#579a7b"/></svg>');
  const blocks = Array.from({ length: 36 }, (_, i) => `## 对应位置 ${i + 1}\n\n${'这是一段会自动换行的正文，用来验证编辑区与预览区的高度差。'.repeat(3 + i % 5)}\n\n> 引用内容\n> 第二行引用。\n\n| 名称 | 数值 |\n| --- | --- |\n| 项目 | ${i} |\n\n\`\`\`text\n${Array.from({ length: 3 + i % 7 }, (_, row) => `代码 ${row + 1}`).join('\n')}\n\`\`\`\n\n`);
  blocks[7] += '![高图片](scroll-image.svg)\n\n$$\nx^2 + y^2 = z^2\n$$\n\n```mermaid\nflowchart TB\n A[开始] --> B[结束]\n```\n\n';
  await fs.writeFile(fixture, '# 分屏同步验证\n\n' + blocks.join(''));
  const executablePath = process.argv[2] ? path.resolve(process.argv[2]) : require('electron');
  const app = await electron.launch({ executablePath, args: [...(process.argv[2] ? [] : [root]), fixture, `--user-data-dir=${profile}`], env: { ...process.env, INKSTONE_TEST_DATA: profile } });
  const checks = [];
  try {
    const page = await app.firstWindow();
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    const preview = page.frameLocator('iframe[title="Markdown 预览"]');
    await preview.locator('h2').first().waitFor();
    await preview.locator('.diagram svg').waitFor();
    await page.getByRole('button', { name: '分屏编辑', exact: true }).click();
    await page.locator('.cm-scroller').waitFor();
    await page.waitForTimeout(350);

    async function positions() {
      return page.evaluate(() => {
        const source = document.querySelector('.cm-scroller');
        const frame = document.querySelector('iframe').contentDocument;
        return { editor: source.scrollTop, preview: frame.scrollingElement.scrollTop, editorMax: source.scrollHeight - source.clientHeight, previewMax: frame.scrollingElement.scrollHeight - frame.scrollingElement.clientHeight };
      });
    }
    async function headingFromPreview(n) {
      await preview.locator('body').dispatchEvent('wheel');
      await preview.locator('h2').nth(n - 1).evaluate(node => node.ownerDocument.defaultView.scrollTo(0, node.getBoundingClientRect().top + node.ownerDocument.defaultView.scrollY - 24));
      await page.waitForTimeout(450);
      const offset = await page.locator('.cm-line').filter({ hasText: `## 对应位置 ${n}` }).evaluateAll((nodes, text) => {
        const node = nodes.find(n => n.textContent === text);
        return node ? node.getBoundingClientRect().top - document.querySelector('.cm-scroller').getBoundingClientRect().top : null;
      }, `## 对应位置 ${n}`);
      assert.ok(offset !== null && Math.abs(offset - 24) < 7, `preview heading ${n} -> editor offset ${offset}, preview offset ${await preview.locator('h2').nth(n - 1).evaluate(node => node.getBoundingClientRect().top)}, positions ${JSON.stringify(await positions())}`);
      const before = await positions(); await page.waitForTimeout(350); const after = await positions();
      assert.ok(Math.abs(before.editor - after.editor) < 2 && Math.abs(before.preview - after.preview) < 2, 'scroll must settle without feedback');
    }
    for (const n of [5, 14, 26, 10]) await headingFromPreview(n);
    checks.push('preview to source: paragraphs, tables, quotes, code, reverse direction without feedback');

    // Start near a known block then move only the editor, including a position
    // between anchors. The preview must move continuously rather than jump lines.
    await headingFromPreview(14);
    const initial = await positions();
    const samples = [];
    await page.locator('.cm-scroller').dispatchEvent('wheel');
    for (let i = 1; i <= 8; i++) {
      await page.locator('.cm-scroller').evaluate((node, top) => { node.scrollTop = top; }, initial.editor + i * 4);
      await page.waitForTimeout(70);
      samples.push(await positions());
    }
    assert.ok(samples.every((p, i) => p.preview > (i ? samples[i - 1].preview : initial.preview) + 0.1), 'small editor movements must continuously move preview');
    assert.ok(Math.abs((samples.at(-1).preview - initial.preview) - 32) > 3, 'different content heights require different scroll speeds');
    checks.push('editor to preview: sub-line interpolation and different scrolling speeds');

    for (const side of ['editor', 'preview']) {
      for (const end of [true, false]) {
        if (side === 'editor') await page.locator('.cm-scroller').dispatchEvent('wheel');
        else await preview.locator('body').dispatchEvent('wheel');
        await page.evaluate(({ side, end }) => {
          const node = side === 'editor' ? document.querySelector('.cm-scroller') : document.querySelector('iframe').contentDocument.scrollingElement;
          node.scrollTop = end ? node.scrollHeight : 0;
        }, { side, end });
        await page.waitForTimeout(400);
        const p = await positions();
        assert.ok(end ? Math.abs(p.editor - p.editorMax) < 3 && Math.abs(p.preview - p.previewMax) < 3 : p.editor < 3 && p.preview < 3, `${side} ${end ? 'bottom' : 'top'}: ${JSON.stringify(p)}`);
      }
    }
    checks.push('both sides reach the top and bottom together');
    await page.setViewportSize({ width: 950, height: 620 });
    await headingFromPreview(18);
    await page.getByRole('button', { name: '文档目录', exact: true }).click();
    await page.waitForTimeout(300);
    await headingFromPreview(9);
    checks.push('remeasure after resizing and outline width changes');

    const editorBox = await page.locator('.cm-scroller').boundingBox();
    await page.mouse.move(editorBox.x + editorBox.width / 2, editorBox.y + editorBox.height / 2);
    const wheelBefore = await positions();
    await page.mouse.wheel(0, 240); await page.waitForTimeout(450);
    const wheelAfter = await positions();
    assert.ok(wheelAfter.editor > wheelBefore.editor && wheelAfter.preview > wheelBefore.preview);
    await page.locator('.cm-content').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText('\n\n## 新增内容\n\n实时编辑后重新建立同步位置。');
    await preview.getByRole('heading', { name: '新增内容', exact: true }).waitFor();
    await headingFromPreview(20);
    await page.getByRole('button', { name: '切换浅色 / 深色', exact: true }).click();
    await page.waitForTimeout(400);
    await headingFromPreview(12);
    checks.push('real wheel input, live edits, theme reload, tall image, formula and Mermaid');

    await app.evaluate(({ Menu, BrowserWindow }) => { const item = Menu.getApplicationMenu().getMenuItemById('sync'); item.click(item, BrowserWindow.getAllWindows()[0]); });
    const paused = await positions();
    await page.locator('.cm-scroller').evaluate(node => { node.scrollTop += 140; });
    await page.waitForTimeout(300);
    assert.equal((await positions()).preview, paused.preview);
    checks.push('native menu can disable synchronization');
    assert.deepEqual(errors, []);
    await fs.writeFile(path.join(output, 'scroll-sync-result.json'), JSON.stringify({ passed: true, executablePath, checks }, null, 2));
    await page.screenshot({ path: path.join(output, 'scroll-sync.png') });
    console.log('PASS:', checks);
  } finally { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {}); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
