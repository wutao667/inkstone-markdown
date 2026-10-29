const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
const assert = require('node:assert/strict');
async function run() {
  const root = path.resolve(__dirname, '..');
  const exe = path.resolve(process.argv[2] || path.join(root, `release/Inkstone-Markdown-${require('../package.json').version}-x64-Portable.exe`));
  const output = path.join(root, 'test-output');
  const profile = await fs.mkdtemp(path.join(output, 'release-profile-'));
  const server = net.createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port; await new Promise(resolve => server.close(resolve));
  const child = spawn(exe, [path.join(root, 'examples/快速体验.md'), `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`], { windowsHide: true, stdio: 'ignore' });
  let browser;
  try {
    const deadline = Date.now() + 45000;
    while (Date.now() < deadline) {
      try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 1000 }); break; }
      catch { await new Promise(resolve => setTimeout(resolve, 700)); }
    }
    if (!browser) throw new Error('发布 exe 未能在 45 秒内启动');
    const page = browser.contexts()[0].pages()[0];
    const preview = page.frameLocator('iframe[title="Markdown 预览"]');
    await preview.getByRole('heading', { name: '把想法，写得更清楚。', exact: true }).waitFor({ timeout: 30000 });
    await preview.locator('.diagram svg text').first().waitFor({ timeout: 30000 });
    assert.match(await preview.locator('.diagram').innerText(), /一个想法/);
    assert.equal(await preview.locator('.katex').count(), 2);
    await page.screenshot({ path: path.join(output, 'release-reading.png') });
    await page.getByRole('button', { name: '分屏编辑', exact: true }).click();
    await page.locator('.cm-content').waitFor();
    await page.getByRole('button', { name: '文档目录', exact: true }).click();
    await page.screenshot({ path: path.join(output, 'release-editing.png') });
    await page.getByRole('button', { name: '切换浅色 / 深色', exact: true }).click();
    await page.screenshot({ path: path.join(output, 'release-dark.png') });
    await page.setViewportSize({ width: 800, height: 510 });
    await page.screenshot({ path: path.join(output, 'release-compact.png') });
    const droppedFile = path.join(output, '发布版 拖放验证.md');
    await fs.writeFile(droppedFile, '# 发布版拖放成功\n\n从磁盘拖入实际 exe。');
    const opened = page.context().waitForEvent('page', { timeout: 10000 });
    const target = await page.locator('iframe[title="Markdown 预览"]').boundingBox();
    const cdp = await page.context().newCDPSession(page);
    const data = { items: [], files: [droppedFile], dragOperationsMask: 1 };
    for (const type of ['dragEnter', 'dragOver', 'drop']) await cdp.send('Input.dispatchDragEvent', { type, x: target.x + 50, y: target.y + 70, data });
    const droppedPage = await opened;
    await droppedPage.frameLocator('iframe[title="Markdown 预览"]').getByRole('heading', { name: '发布版拖放成功', exact: true }).waitFor();
    await droppedPage.evaluate(() => window.desktop.close());
    await fs.writeFile(path.join(output, 'release-result.json'), JSON.stringify({ passed: true, executable: exe, checked: ['portable wrapper launch', 'Chinese file path argument', 'offline rendering', 'KaTeX formula', 'Mermaid labels', 'read and edit modes', 'outline', 'dark mode', 'native disk-backed file drop in preview'] }, null, 2));
    await page.evaluate(() => window.desktop.close());
    console.log('PASS: real release executable:', exe);
  } finally {
    await browser?.close().catch(() => {});
    if (child.exitCode === null) {
      await Promise.race([new Promise(resolve => child.once('exit', resolve)), new Promise(resolve => setTimeout(resolve, 5000))]);
      if (child.exitCode === null) child.kill();
    }
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
