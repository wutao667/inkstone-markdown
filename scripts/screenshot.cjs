const { _electron: electron } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');

async function run() {
  const root = path.resolve(__dirname, '..');
  await fs.mkdir(path.join(root, 'test-output'), { recursive: true });
  const output = path.join(root, 'docs/screenshots'); await fs.mkdir(output, { recursive: true });
  const profile = await fs.mkdtemp(path.join(root, 'test-output/screenshot-profile-'));
  const app = await electron.launch({ executablePath: require('electron'), args: [root, path.join(root, 'examples/快速体验.md'), `--user-data-dir=${profile}`], env: { ...process.env, INKSTONE_TEST_DATA: profile }, timeout: 30000 });
  try {
    const page = await app.firstWindow(); page.setDefaultTimeout(30000);
    await page.setViewportSize({ width: 1440, height: 960 });
    const preview = page.frameLocator('iframe[title="Markdown 预览"]');
    await preview.locator('.diagram svg').waitFor();
    await page.getByRole('button', { name: '分屏编辑', exact: true }).click();
    await page.locator('.cm-editor').waitFor();
    await page.getByRole('button', { name: '文档目录', exact: true }).click();
    const handle = await page.getByRole('separator', { name: '调整目录宽度，向左拖动可隐藏', exact: true }).boundingBox();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + 100);
    await page.mouse.down(); await page.mouse.move(handle.x + 53, handle.y + 100, { steps: 6 }); await page.mouse.up();
    await page.mouse.move(1400, 940);
    await page.locator('iframe').evaluate(frame => frame.contentDocument.fonts.ready);
    await page.screenshot({ path: path.join(output, 'split-light.png') });
    await page.getByRole('button', { name: '切换浅色 / 深色', exact: true }).click();
    await preview.locator('html.dark').waitFor();
    await page.locator('iframe').evaluate(frame => frame.contentDocument.fonts.ready);
    await page.mouse.move(1400, 940);
    await page.screenshot({ path: path.join(output, 'split-dark.png') });
    console.log('Saved real application screenshots to docs/screenshots/');
  } finally { app.process().kill(); await app.close().catch(() => {}); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
