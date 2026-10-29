const { _electron: electron } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

async function run() {
  const root = path.resolve(__dirname, '..');
  const output = path.join(root, 'test-output'); await fs.mkdir(output, { recursive: true });
  const profile = await fs.mkdtemp(path.join(output, 'outline-profile-'));
  const fixture = path.join(output, '目录拖动验证.md');
  await fs.writeFile(fixture, '# 可调整目录\n\n正文。\n\n' + Array.from({ length: 20 }, (_, i) => `## ${i + 1} 很长的目录标题用来检查拖动后文字与正文的布局\n\n${'内容段落。'.repeat(30)}\n\n`).join(''));
  const executablePath = process.argv[2] ? path.resolve(process.argv[2]) : require('electron');
  console.log('Launching resize test');
  const app = await electron.launch({ executablePath, args: [...(process.argv[2] ? [] : [root]), fixture, `--user-data-dir=${profile}`], env: { ...process.env, INKSTONE_TEST_DATA: profile }, timeout: 30000 });
  console.log('Resize test app ready');
  const checks = [];
  try {
    const page = await app.firstWindow(); page.setDefaultTimeout(8000);
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    const preview = page.frameLocator('iframe[title="Markdown 预览"]');
    await preview.locator('h1').waitFor();
    console.log('Resize test document ready');
    const toggle = page.getByRole('button', { name: '文档目录', exact: true });
    const sidebar = page.locator('.outline');
    const handle = page.getByRole('separator', { name: '调整目录宽度，向左拖动可隐藏', exact: true });
    const width = async () => (await sidebar.boundingBox()).width;
    async function dragTo(target, release = true) {
      const box = await handle.boundingBox(); const fromWidth = await width();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x, y); await page.mouse.down();
      await page.mouse.move(x + target - fromWidth, y, { steps: 10 });
      if (release) await page.mouse.up();
    }
    await toggle.click(); await handle.waitFor();
    assert.ok(Math.abs(await width() - 210) < 2);
    await dragTo(330);
    assert.ok(Math.abs(await width() - 330) < 2);
    assert.equal(await page.evaluate(() => Number(localStorage.getItem('outlineWidth'))), 330);
    checks.push('reading mode: drag to widen and persist normal width');
    await dragTo(110, false);
    assert.ok(Math.abs(await width() - 110) < 2);
    assert.equal(await page.locator('iframe').evaluate(node => getComputedStyle(node).pointerEvents), 'none');
    await page.mouse.move((await sidebar.boundingBox()).x + 60, (await handle.boundingBox()).y + 100);
    await page.mouse.up(); await sidebar.waitFor({ state: 'hidden' });
    assert.equal(await handle.count(), 0);
    assert.ok(!(await toggle.getAttribute('class')).includes('active'));
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('outline'))), false);
    assert.equal(await page.locator('.resizing-outline').count(), 0);
    await toggle.click(); assert.ok(Math.abs(await width() - 330) < 2);
    checks.push('drag below collapse threshold hides sidebar and handle; button reopens at last normal width');

    await dragTo(190, false);
    await page.keyboard.press('Escape'); await page.mouse.up();
    assert.ok(Math.abs(await width() - 330) < 2);
    assert.equal(await page.locator('.resizing-outline').count(), 0);
    checks.push('Escape cancels resize without changing saved width or leaving drag state');
    await dragTo(600); assert.ok(Math.abs(await width() - 480) < 2);
    await page.setViewportSize({ width: 800, height: 620 });
    assert.ok(await width() < 350);
    assert.ok((await page.locator('.split-area').boundingBox()).width > 390);
    await page.setViewportSize({ width: 1280, height: 800 });
    assert.ok(Math.abs(await width() - 480) < 2);
    checks.push('maximum width protects content area; smaller windows clamp visually and retain preferred width');

    await page.getByRole('button', { name: '分屏编辑', exact: true }).click();
    await page.locator('.cm-content').waitFor();
    await dragTo(285); assert.ok(Math.abs(await width() - 285) < 2);
    await sidebar.getByRole('button').nth(8).click();
    const selectedTop = await preview.locator('h2').nth(7).evaluate(node => node.getBoundingClientRect().top);
    assert.ok(Math.abs(selectedTop - 24) < 5);
    await dragTo(70); await sidebar.waitFor({ state: 'hidden' });
    await toggle.click(); assert.ok(Math.abs(await width() - 285) < 2);
    assert.ok((await page.locator('.preview-pane').boundingBox()).width > 300);
    assert.ok((await page.locator('.editor-pane').boundingBox()).width > 300);
    checks.push('split mode: resize, heading navigation, collapse and reopen preserve both panes');

    await page.reload(); await preview.locator('h1').waitFor();
    await sidebar.waitFor(); assert.ok(Math.abs(await width() - 285) < 2);
    await toggle.click(); await toggle.click(); assert.ok(Math.abs(await width() - 285) < 2);
    await handle.focus(); await page.keyboard.press('ArrowRight');
    assert.ok(Math.abs(await width() - 305) < 2);
    assert.deepEqual(errors, []);
    checks.push('saved width survives page reload and hide/show; keyboard resizing works');
    await page.screenshot({ path: path.join(output, 'outline-resize.png') });
    await fs.writeFile(path.join(output, 'outline-resize-result.json'), JSON.stringify({ passed: true, executablePath, checks }, null, 2));
    console.log('PASS:', checks);
  } catch (error) { console.error('Resize check failed:', error); throw error;
  } finally { app.process().kill(); await app.close().catch(() => {}); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
