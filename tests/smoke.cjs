const { _electron: electron } = require('playwright');
const path = require('node:path');
const fs = require('node:fs/promises');
const assert = require('node:assert/strict');
async function run() {
  const root = path.resolve(__dirname, '..');
  const output = path.join(root, 'test-output'); await fs.mkdir(output, { recursive: true });
  const profile = await fs.mkdtemp(path.join(output, 'profile-'));
  const fixture = path.join(output, '中文 空格.md');
  const image = path.join(output, 'pixel.png');
  await fs.writeFile(image, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6EpUAAAAASUVORK5CYII=', 'base64'));
  const initial = '# 测试文档\n\n中文正文 **加粗**。\n\n- [x] 已完成\n- [ ] 待办\n\n|名称|内容|\n|---|---|\n|中文|表格|\n\n公式 $E=mc^2$。\n\n```mermaid\nflowchart LR\n A[开始] --> B[结束]\n```\n\n![像素](pixel.png)\n\n<script>window.pwned=true</script><img src="bad" onerror="window.pwned=true">\n\n[危险](javascript:alert(1))\n';
  await fs.writeFile(fixture, initial);
  const app = await electron.launch({ executablePath: require('electron'), args: [root, fixture], env: { ...process.env, INKSTONE_TEST_DATA: profile } });
  const logs = [];
  const menu = id => app.evaluate(({ Menu, BrowserWindow }, id) => {
    const item = Menu.getApplicationMenu().getMenuItemById(id);
    if (!item) throw new Error(`Menu item missing: ${id}`);
    item.click(item, BrowserWindow.getAllWindows()[0]);
  }, id);
  app.process().stdout.on('data', chunk => process.stdout.write(chunk));
  app.process().stderr.on('data', chunk => process.stdout.write(chunk));
  try {
    const page = await app.firstWindow(); page.on('pageerror', error => logs.push(error.message));
    page.on('console', message => { if (message.type() === 'error') console.log('Renderer console:', message.text().slice(0, 400)); });
    page.on('requestfailed', request => console.log('Failed resource:', request.url(), request.failure()));
    const preview = page.frameLocator('iframe[title="Markdown 预览"]');
    await preview.locator('h1').waitFor({ timeout: 30000 });
    assert.equal(await preview.locator('h1').innerText(), '测试文档');
    await preview.locator('.diagram svg').waitFor({ timeout: 30000 });
    assert.equal(await preview.locator('.katex').count(), 1);
    assert.equal(await preview.locator('table').count(), 1);
    assert.equal(await preview.locator('.task-check').first().innerText(), '☑');
    assert.equal(await preview.locator('script,[onerror]').count(), 0);
    assert.equal(await preview.locator('a[href^="javascript:"]').count(), 0);
    assert.equal(await page.locator('iframe').evaluate(el => typeof el.contentWindow.desktop), 'undefined');
    assert.match(await preview.locator('img').first().getAttribute('src'), /^data:image\/png/);
    await page.getByRole('button', { name: '分屏编辑', exact: true }).click();
    const content = page.locator('.cm-content'); await content.click();
    await page.keyboard.press('Control+End'); await page.keyboard.insertText('\n\n## 即时更新\n\n这里是新增内容。');
    await preview.getByRole('heading', { name: '即时更新' }).waitFor();
    await menu('save');
    await page.waitForFunction(() => document.querySelector('.statusbar').textContent.includes('已保存到本地'));
    assert.match(await fs.readFile(fixture, 'utf8'), /这里是新增内容/);
    await page.getByRole('button', { name: '文档目录', exact: true }).click();
    await page.screenshot({ path: path.join(output, 'split-light.png') });
    await page.getByRole('button', { name: '切换浅色 / 深色', exact: true }).click();
    await page.screenshot({ path: path.join(output, 'split-dark.png') });
    // Replace save/print dialogs only in this test process to exercise real PDF generation.
    const pdf = path.join(output, '打印验证.pdf');
    await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, pdf);
    await menu('pdf');
    await page.getByRole('status').filter({ hasText: 'PDF 已导出' }).waitFor({ timeout: 30000 });
    assert.match((await fs.readFile(pdf)).subarray(0, 8).toString(), /%PDF/);
    // External update is automatically reflected only while editor is clean.
    await fs.writeFile(fixture, '# 外部更新\n\n从磁盘重新加载。');
    await preview.getByRole('heading', { name: '外部更新', exact: true }).waitFor({ timeout: 10000 });
    await content.click(); await page.keyboard.press('Control+End'); await page.keyboard.insertText('\n本地未保存');
    await fs.writeFile(fixture, '# 外部冲突');
    await page.getByText('磁盘文件已变化。当前修改已保留。').waitFor({ timeout: 10000 });
    await page.getByRole('button', { name: '保留当前版本', exact: true }).click();
    await page.waitForTimeout(1100);
    const drafts = await fs.readdir(path.join(profile, 'drafts')); assert.ok(drafts.length);
    const savedDraft = JSON.parse(await fs.readFile(path.join(profile, 'drafts', drafts[0]), 'utf8')); assert.match(savedDraft.text, /本地未保存/);
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
    await page.getByRole('heading', { name: '保存对文档的修改？' }).waitFor();
    await page.getByRole('button', { name: '取消', exact: true }).click();
    // Canceling a conflicting save must preserve the external version.
    await app.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 0, checkboxChecked: false }); });
    await menu('save');
    await page.waitForTimeout(350);
    assert.equal(await fs.readFile(fixture, 'utf8'), '# 外部冲突');
    const savedAs = path.join(output, '另存为 UTF8.md');
    await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, savedAs);
    await menu('saveAs');
    await page.waitForFunction(() => document.querySelector('.statusbar').textContent.includes('已保存到本地'));
    assert.match(await fs.readFile(savedAs, 'utf8'), /本地未保存/);
    await content.click(); await page.keyboard.press('Control+End'); await page.keyboard.insertText('\n恢复标记 RECOVER-123');
    await page.waitForTimeout(1100);
    assert.ok((await fs.readdir(path.join(profile, 'drafts'))).length);
    await page.keyboard.press('Control+z'); assert.doesNotMatch(await content.innerText(), /RECOVER-123/);
    await page.waitForTimeout(300);
    assert.equal((await fs.readdir(path.join(profile, 'drafts'))).length, 0, 'undo back to saved state must remove stale draft');
    await page.keyboard.press('Control+y'); assert.match(await content.innerText(), /RECOVER-123/);
    await page.waitForTimeout(1200);
    assert.equal(logs.length, 0, logs.join('\n'));
    await fs.writeFile(path.join(output, 'smoke-result.json'), JSON.stringify({ passed: true, checks: ['opening Chinese paths', 'GFM tasks and tables', 'KaTeX', 'Mermaid', 'local images', 'HTML sanitization', 'iframe bridge isolation', 'live editing', 'save and save as', 'cancel close', 'cancel conflicting save', 'undo and redo', 'light and dark screenshots', 'PDF export', 'external reload and conflict', 'draft recovery file'], pageErrors: logs }, null, 2));
    console.log('PASS: desktop smoke checks, screenshots and PDF:', output);
  } catch (error) {
    const page = app.windows()[0];
    if (page) { console.log('Failed page:', page.url(), 'Body:', (await page.locator('body').innerText({ timeout: 1000 }).catch(() => '')).slice(0, 1800), 'Page errors:', logs); await page.screenshot({ path: path.join(output, 'failure.png') }).catch(() => {}); }
    throw error;
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(win => win.removeAllListeners('close'))).catch(() => {});
    await app.close();
  }
  // Relaunch with the same isolated profile: recover an actual persisted draft.
  const restoredApp = await electron.launch({ executablePath: require('electron'), args: [root], env: { ...process.env, INKSTONE_TEST_DATA: profile } });
  try {
    const start = await restoredApp.firstWindow();
    await start.getByText('发现未保存的草稿').waitFor();
    const opened = restoredApp.waitForEvent('window');
    await start.getByRole('button', { name: '恢复到新窗口', exact: true }).first().click();
    const recoveredPage = await opened;
    await recoveredPage.waitForFunction(() => document.querySelector('.cm-content')?.textContent.includes('RECOVER-123'));
    assert.match(await recoveredPage.locator('.statusbar').innerText(), /尚未保存/);
    const result = JSON.parse(await fs.readFile(path.join(output, 'smoke-result.json'), 'utf8')); result.checks.push('recovery after process restart');
    await fs.writeFile(path.join(output, 'smoke-result.json'), JSON.stringify(result, null, 2));
    console.log('PASS: recovered draft after restart');
  } finally {
    await restoredApp.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(win => win.removeAllListeners('close'))).catch(() => {});
    await restoredApp.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
