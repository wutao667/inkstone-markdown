const { _electron: electron } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

async function run() {
  const root = path.resolve(__dirname, '..');
  const output = path.join(root, 'test-output'); await fs.mkdir(output, { recursive: true });
  const profile = await fs.mkdtemp(path.join(output, 'theme-profile-'));
  const files = ['主题窗口一.md', '主题窗口二.md'].map(name => path.join(output, name));
  await Promise.all(files.map((file, i) => fs.writeFile(file, `# 主题窗口 ${i + 1}\n\n两个窗口的主题应各自保持一致。`)));
  const executablePath = process.argv[2] ? path.resolve(process.argv[2]) : require('electron');
  const app = await electron.launch({ executablePath, args: [...(process.argv[2] ? [] : [root]), ...files, `--user-data-dir=${profile}`], env: { ...process.env, INKSTONE_TEST_DATA: profile }, timeout: 30000 });
  const checks = [];
  try {
    await app.firstWindow();
    for (let i = 0; i < 100 && app.windows().length < 2; i++) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(app.windows().length, 2);
    const [first, second] = app.windows();
    for (const page of [first, second]) { page.setDefaultTimeout(8000); await page.frameLocator('iframe').locator('h1').waitFor(); }
    async function expectTheme(page, dark, editor = false) {
      await page.waitForFunction(({ dark, editor }) => {
        const expected = dark ? 'dark' : 'light';
        const frame = document.querySelector('iframe').contentDocument;
        const source = document.querySelector('.cm-editor');
        return document.documentElement.dataset.theme === expected && frame?.documentElement.classList.contains('dark') === dark && (!editor || (source && getComputedStyle(source).backgroundColor === (dark ? 'rgb(28, 34, 41)' : 'rgb(251, 252, 253)')));
      }, { dark, editor });
    }
    const toggle = page => page.getByRole('button', { name: '切换浅色 / 深色', exact: true }).click();
    const split = async page => { await page.getByRole('button', { name: '分屏编辑', exact: true }).click(); await page.locator('.cm-editor').waitFor(); };
    await expectTheme(first, false); await expectTheme(second, false);
    await toggle(second); await expectTheme(second, true); await expectTheme(first, false);
    await split(first); await expectTheme(first, false, true);
    await split(second); await expectTheme(second, true, true);
    checks.push('two light windows: changing second to dark does not make first window lazy editor dark');
    await toggle(first); await expectTheme(first, true, true);
    await toggle(second); await expectTheme(second, false, true); await expectTheme(first, true, true);
    for (const [page, dark] of [[first, true], [second, false]]) {
      await page.getByRole('button', { name: '阅读', exact: true }).click();
      await split(page); await expectTheme(page, dark, true);
    }
    checks.push('existing editors and previews remain consistent across theme and read/split switches');
    await first.screenshot({ path: path.join(output, 'theme-window-dark.png') });
    await second.screenshot({ path: path.join(output, 'theme-window-light.png') });
    await fs.writeFile(path.join(output, 'multi-window-theme-result.json'), JSON.stringify({ passed: true, executablePath, checks }, null, 2));
    console.log('PASS:', checks);
  } finally { app.process().kill(); await app.close().catch(() => {}); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
