const { _electron: electron } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
async function run() {
  const root = path.resolve(__dirname, '..'); const output = path.join(root, 'test-output');
  const profile = await fs.mkdtemp(path.join(output, 'print-profile-'));
  const fixture = path.join(output, '多页打印样例.md'); const pdf = path.join(output, '多页打印验证.pdf');
  let text = '# 多页打印验证\n\n';
  for (let i = 1; i <= 24; i++) text += `## 第 ${i} 节 · 内容完整性\n\n${'中文段落应当正常分页，文字不应被隐藏或裁切。'.repeat(7)} SECTION-${String(i).padStart(2, '0')}\n\n`;
  text += '## 跨页长代码\n\n```javascript\n' + Array.from({ length: 100 }, (_, i) => `console.log("代码行 ${i + 1}，长代码也需要完整打印 CODE-${i + 1}");`).join('\n') + '\n```\n\n';
  text += '## 宽表格\n\n|第一列|第二列|第三列|第四列|第五列|第六列|\n|---|---|---|---|---|---|\n|长内容自动换行|中文表格应适应纸张|Markdown|PDF|最后一列不能裁切|TABLE-LAST|\n\n';
  text += '## 文档终点\n\nPRINT-LAST-XYZ 这是最后一段。\n';
  await fs.writeFile(fixture, text);
  const app = await electron.launch({ executablePath: require('electron'), args: [root, fixture], env: { ...process.env, INKSTONE_TEST_DATA: profile } });
  try {
    const page = await app.firstWindow(); await page.frameLocator('iframe[title="Markdown 预览"]').locator('h1').waitFor();
    await app.evaluate(({ dialog }, file) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath: file }); }, pdf);
    await app.evaluate(({ Menu, BrowserWindow }) => { const item = Menu.getApplicationMenu().getMenuItemById('pdf'); item.click(item, BrowserWindow.getAllWindows()[0]); });
    await page.getByRole('status').filter({ hasText: 'PDF 已导出' }).waitFor({ timeout: 30000 });
    const result = JSON.parse(execFileSync(process.env.PYTHON_EXE || 'python', [path.join(__dirname, 'check-pdf.py'), pdf], { encoding: 'utf8' }));
    await fs.writeFile(path.join(output, 'print-result.json'), JSON.stringify(result, null, 2));
    console.log(`PASS: ${result.pages} PDF pages; all 24 sections, 100 code lines, table and final marker present`);
  } finally {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(win => win.removeAllListeners('close'))).catch(() => {}); await app.close();
  }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
