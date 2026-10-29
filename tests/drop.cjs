const { _electron: electron } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

async function run() {
  const root = path.resolve(__dirname, '..');
  const output = path.join(root, 'test-output'); await fs.mkdir(output, { recursive: true });
  const profile = await fs.mkdtemp(path.join(output, 'drop-profile-'));
  const original = path.join(profile, '原文.md'); await fs.writeFile(original, '# 当前文档\n\n原有内容。');
  const files = [];
  for (const [index, ext] of ['md', 'MD', 'markdown', 'md'].entries()) {
    const file = path.join(profile, `中文 拖放 ${index}.${ext}`);
    await fs.writeFile(file, `# 拖放文件 ${index}\n\n拖放成功。`); files.push(file);
  }
  const app = await electron.launch({ executablePath: require('electron'), args: [root, original], env: { ...process.env, INKSTONE_TEST_DATA: profile } });
  try {
    const page = await app.firstWindow();
    const preview = page.frameLocator('iframe[title="Markdown 预览"]');
    await preview.getByRole('heading', { name: '当前文档', exact: true }).waitFor();
    const cdp = await page.context().newCDPSession(page);
    const errors = []; page.on('pageerror', error => errors.push(error.message));
    async function drop(selector, paths) {
      await page.bringToFront();
      const box = await page.locator(selector).boundingBox(); assert.ok(box);
      const point = { x: box.x + Math.min(box.width / 2, 120), y: box.y + Math.min(box.height / 2, 100) };
      const data = { items: [], files: paths, dragOperationsMask: 1 };
      for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, ...point, data });
    }
    async function openByDrop(selector, index) {
      const opened = app.waitForEvent('window', { timeout: 10000 });
      await drop(selector, [files[index]]);
      const target = await opened;
      await target.frameLocator('iframe[title="Markdown 预览"]').getByRole('heading', { name: `拖放文件 ${index}`, exact: true }).waitFor();
      return target;
    }
    // An actual disk-backed file enters the isolated preview, rather than calling IPC.
    await openByDrop('iframe[title="Markdown 预览"]', 0);
    await page.bringToFront(); await page.getByRole('button', { name: '分屏编辑', exact: true }).click();
    const content = page.locator('.cm-content'); await content.click();
    await page.keyboard.press('Control+End'); await page.keyboard.insertText('\n\n未保存内容必须保留');
    await preview.getByText('未保存内容必须保留', { exact: true }).waitFor();
    const before = await content.innerText();
    await openByDrop('.cm-content', 1);
    assert.equal(await content.innerText(), before, 'file drop must not insert a path or replace unsaved text');
    // Re-render replaced the iframe document; it must still accept files.
    await openByDrop('iframe[title="Markdown 预览"]', 2);
    await openByDrop('.toolbar', 3);
    const count = app.windows().length;
    await drop('iframe[title="Markdown 预览"]', [files[0]]);
    await page.waitForTimeout(300); assert.equal(app.windows().length, count, 'same file should activate existing window');
    const ignored = path.join(profile, '图片.png'); await fs.writeFile(ignored, 'not markdown');
    await drop('.cm-content', [ignored]);
    await page.getByRole('alert').filter({ hasText: '请拖入 .md 或 .markdown 文件。' }).waitFor();
    assert.equal(await content.innerText(), before);
    assert.equal(await fs.readFile(original, 'utf8'), '# 当前文档\n\n原有内容。');
    assert.equal(errors.length, 0, errors.join('\n'));
    await fs.writeFile(path.join(output, 'drop-result.json'), JSON.stringify({ passed: true, checks: ['native disk-backed drop into preview', 'drop into editor without inserting path', 'preview drop after rerender', 'toolbar drop', 'Chinese and space paths', 'uppercase MD and markdown extensions', 'duplicate file activates existing window', 'non-Markdown rejection', 'unsaved text preserved', 'source file unchanged'], pageErrors: errors }, null, 2));
    console.log('PASS: disk-backed drag and drop in preview, editor and toolbar; unsaved text preserved');
  } catch (error) {
    for (const [index, target] of app.windows().entries()) {
      console.error('Window', index, target.url(), await target.locator('body').innerText().catch(() => 'no body'));
      await target.screenshot({ path: path.join(output, `drop-window-${index}.png`) }).catch(() => {});
    }
    const page = app.windows()[0];
    if (page) { console.error('Drop error banner:', await page.locator('.banner').allTextContents()); await page.screenshot({ path: path.join(output, 'drop-failure.png') }); }
    throw error;
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(win => win.removeAllListeners('close'))).catch(() => {});
    await app.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
