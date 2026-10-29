const { _electron: electron } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

async function run() {
  const root = path.resolve(__dirname, '..');
  const output = path.join(root, 'test-output'); await fs.mkdir(output, { recursive: true });
  const profile = await fs.mkdtemp(path.join(output, 'context-profile-'));
  const fixture = path.join(output, '右键菜单验证.md');
  const initial = '# 右键菜单验证\n\n可复制的中文正文。\n\n第二段正文。';
  await fs.writeFile(fixture, initial);
  const executablePath = process.argv[2] ? path.resolve(process.argv[2]) : require('electron');
  const app = await electron.launch({ executablePath, args: [...(process.argv[2] ? [] : [root]), fixture, `--user-data-dir=${profile}`], env: { ...process.env, INKSTONE_TEST_DATA: profile } });
  let oldClipboard;
  const checks = [];
  try {
    oldClipboard = await app.evaluate(({ clipboard }) => clipboard.readText());
    await app.evaluate(({ Menu }) => {
      global.contextMenus = [];
      Menu.prototype.popup = function () { global.contextMenus.push(this); };
    });
    const page = await app.firstWindow(); const errors = [];
    page.setDefaultTimeout(10000);
    page.on('pageerror', error => errors.push(error.message));
    const preview = page.frameLocator('iframe[title="Markdown 预览"]');
    await preview.locator('h1').waitFor();
    async function openAt(locator) {
      const count = await app.evaluate(() => global.contextMenus.length);
      await locator.click({ button: 'right' });
      for (let i = 0; i < 30; i++) {
        if (await app.evaluate((_, count) => global.contextMenus.length > count, count)) break;
        await page.waitForTimeout(50);
      }
      assert.ok(await app.evaluate((_, count) => global.contextMenus.length > count, count), 'right click must open menu');
      return app.evaluate(() => global.contextMenus.at(-1).items.map(item => ({ id: item.id, enabled: item.enabled, label: item.label })));
    }
    async function choose(id) {
      await app.evaluate(({ BrowserWindow }, id) => {
        const item = global.contextMenus.at(-1).getMenuItemById(`context-${id}`);
        if (!item?.enabled) throw new Error(`Menu item unavailable: ${id}`);
        const win = BrowserWindow.getAllWindows()[0];
        item.click({}, win, win.webContents);
      }, id);
      await page.waitForTimeout(150);
    }
    const paragraph = preview.locator('p').first();
    await paragraph.evaluate(node => {
      const range = node.ownerDocument.createRange(); range.selectNodeContents(node);
      const selection = node.ownerDocument.getSelection(); selection.removeAllRanges(); selection.addRange(range);
    });
    let items = await openAt(paragraph);
    assert.equal(items.find(item => item.id === 'context-copy').enabled, true);
    assert.ok(!items.some(item => ['context-cut', 'context-paste', 'context-delete'].includes(item.id)));
    await choose('copy');
    assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), '可复制的中文正文。');
    await choose('selectAll');
    assert.match(await preview.locator('body').evaluate(node => node.ownerDocument.getSelection().toString()), /第二段正文/);
    checks.push('read-only preview: selected text copy, select all, no destructive commands');

    await page.getByRole('button', { name: '分屏编辑', exact: true }).click();
    await paragraph.evaluate(node => {
      const range = node.ownerDocument.createRange(); range.selectNodeContents(node);
      const selection = node.ownerDocument.getSelection(); selection.removeAllRanges(); selection.addRange(range);
    });
    await openAt(paragraph); await choose('copy');
    assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), '可复制的中文正文。');
    checks.push('split mode preview also supports selected-text copy');
    const content = page.locator('.cm-content'); await content.click();
    await page.keyboard.press('Control+Home'); await page.keyboard.press('Control+Shift+End');
    items = await openAt(content);
    for (const id of ['cut', 'copy', 'paste', 'delete', 'selectAll', 'undo', 'redo']) assert.ok(items.some(item => item.id === `context-${id}`));
    await choose('copy');
    assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), initial);
    await choose('cut');
    await page.waitForFunction(() => document.querySelector('.cm-content').textContent === '');
    assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), initial);
    await openAt(content); await choose('undo');
    await page.waitForFunction(text => Array.from(document.querySelectorAll('.cm-line')).map(node => node.textContent).join('\n') === text, initial);
    await openAt(content); await choose('redo');
    await page.waitForFunction(() => document.querySelector('.cm-content').textContent === '');
    await app.evaluate(({ clipboard }) => clipboard.writeText('# 粘贴验证\n\n右键粘贴的中文。'));
    await openAt(content); await choose('paste');
    await preview.getByRole('heading', { name: '粘贴验证', exact: true }).waitFor();
    checks.push('editor: copy and cut, CodeMirror undo/redo, clipboard paste and live preview');
    await openAt(content); await choose('selectAll');
    await openAt(content); await choose('delete');
    await page.waitForFunction(() => document.querySelector('.cm-content').textContent === '');
    checks.push('editor: select all and delete');
    await content.click();
    items = await openAt(content);
    assert.equal(items.find(item => item.id === 'context-cut').enabled, false);
    assert.equal(items.find(item => item.id === 'context-copy').enabled, false);
    checks.push('no selection: cut/copy disabled');
    await page.getByRole('button', { name: '阅读', exact: true }).click();
    await page.getByRole('button', { name: '切换浅色 / 深色', exact: true }).click();
    await page.waitForTimeout(250);
    items = await openAt(preview.locator('body'));
    assert.ok(items.some(item => item.id === 'context-selectAll'));
    assert.deepEqual(errors, []);
    assert.equal(await fs.readFile(fixture, 'utf8'), initial);
    checks.push('preview reload and theme switch retain menu; edits do not save automatically');
    await fs.writeFile(path.join(output, 'context-menu-result.json'), JSON.stringify({ passed: true, executablePath, checks }, null, 2));
    console.log('PASS:', checks);
  } finally {
    if (oldClipboard !== undefined) await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), oldClipboard).catch(() => {});
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {});
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
