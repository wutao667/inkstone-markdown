const { chromium } = require('playwright');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
async function run() {
  const root = path.resolve(__dirname, '..');
  const exe = path.resolve(process.argv[2]); const label = process.argv[3]; const runs = Number(process.argv[4] || 3);
  const output = path.join(root, 'test-output'); await fs.mkdir(output, { recursive: true });
  const fixture = path.join(output, '启动速度测试.md');
  await fs.writeFile(fixture, '# 启动速度测试\n\n' + '普通 Markdown 文档，包含 **粗体** 和 [链接](https://example.com)。\n\n'.repeat(60));
  const results = [];
  for (let index = 0; index < runs; index++) {
    const profile = await fs.mkdtemp(path.join(output, 'benchmark-'));
    const server = net.createServer(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port; await new Promise(resolve => server.close(resolve));
    const started = performance.now();
    const child = spawn(exe, [fixture, `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`], { windowsHide: true, stdio: 'ignore' });
    let browser;
    try {
      const deadline = Date.now() + 45000;
      while (Date.now() < deadline) {
        try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 400 }); break; }
        catch { await new Promise(resolve => setTimeout(resolve, 100)); }
      }
      if (!browser) throw new Error('Benchmark launch timed out');
      const page = browser.contexts()[0].pages()[0];
      await page.frameLocator('iframe[title="Markdown 预览"]').getByRole('heading', { name: '启动速度测试', exact: true }).waitFor({ timeout: 20000 });
      const readyMs = Math.round(performance.now() - started);
      const editorMounted = await page.locator('.cm-editor').count();
      const iframeBytes = await page.locator('iframe').evaluate(frame => frame.srcdoc.length);
      results.push({ readyMs, editorMounted, iframeCharacters: iframeBytes });
      await page.evaluate(() => window.desktop.close());
      console.log(`${label} #${index + 1}: ${readyMs}ms`);
    } finally {
      await browser?.close().catch(() => {});
      if (child.exitCode === null) await Promise.race([new Promise(resolve => child.once('exit', resolve)), new Promise(resolve => setTimeout(resolve, 3000))]);
      if (child.exitCode === null) child.kill();
    }
  }
  const sorted = results.map(row => row.readyMs).sort((a,b) => a-b);
  const result = { label, executable: exe, runs: results, medianMs: sorted[Math.floor(sorted.length / 2)], notes: 'Fresh Chromium profile per launch; OS disk cache not flushed. Time includes CDP connection and heading detection overhead.' };
  await fs.writeFile(path.join(output, `${label}.json`), JSON.stringify(result, null, 2)); console.log(JSON.stringify(result));
}
run().catch(error => { console.error(error); process.exitCode = 1; });
