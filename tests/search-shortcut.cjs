const { _electron: electron } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');

async function run() {
  const root = path.resolve(__dirname, '..');
  const output = path.join(root, 'test-output'); await fs.mkdir(output, { recursive: true });
  const profile = await fs.mkdtemp(path.join(output, 'search-profile-'));
  const fixture = path.join(output, '搜索快捷键验证.md');
  const initial = '# 搜索测试\n\n目标文字出现一次。\n\n再一次目标文字。';
  await fs.writeFile(fixture, initial);
  const executablePath = process.argv[2] ? path.resolve(process.argv[2]) : require('electron');
  const app = await electron.launch({ executablePath, args: [...(process.argv[2] ? [] : [root]), fixture, `--user-data-dir=${profile}`], env: { ...process.env, INKSTONE_TEST_DATA: profile } });
  const checks = [];
  try {
    const page = await app.firstWindow(); page.setDefaultTimeout(6000);
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    const preview = page.frameLocator('iframe[title="Markdown 预览"]');
    await preview.locator('h1').waitFor();
    const readSearch = page.getByRole('textbox', { name: '查找预览内容' });
    const focused = locator => locator.evaluate(node => node.ownerDocument.activeElement === node);
    await page.getByRole('button', { name: '阅读', exact: true }).focus();
    await page.keyboard.press('Control+f');
    await readSearch.waitFor(); assert.ok(await focused(readSearch), 'reading search must receive focus');
    await page.keyboard.type('目标文字');
    assert.equal(await preview.locator('mark.search-hit').count(), 2);
    checks.push('toolbar focus: Ctrl+F opens reading search, focuses input and finds matches');

    await preview.locator('p').first().click();
    await page.keyboard.press('Control+f');
    assert.ok(await focused(readSearch), 'Ctrl+F must refocus an already open reading search');
    assert.equal(await readSearch.evaluate(node => node.selectionEnd - node.selectionStart), 4);
    await page.keyboard.press('Escape'); await readSearch.waitFor({ state: 'hidden' });
    await preview.locator('h1').click(); await page.keyboard.press('Control+f');
    await readSearch.waitFor(); assert.ok(await focused(readSearch));
    checks.push('preview iframe focus: open and refocus existing search; Escape closes it');
    await page.keyboard.press('Escape');

    await page.getByRole('button', { name: '分屏编辑', exact: true }).click();
    await page.locator('.cm-content').waitFor();
    const editorSearch = page.locator('.cm-search input[name="search"]');
    for (const origin of ['toolbar', 'preview', 'editor']) {
      if (origin === 'toolbar') await page.getByRole('button', { name: '分屏编辑', exact: true }).focus();
      else if (origin === 'preview') await preview.locator('h1').click();
      else await page.locator('.cm-content').click();
      await page.keyboard.press('Control+f'); await editorSearch.waitFor();
      assert.ok(await focused(editorSearch), `${origin}: source search must receive focus`);
      await editorSearch.fill('目标文字');
      // CodeMirror commits its search query on keyup/change, whereas fill()
      // emits only input. Complete a real key cycle before navigating matches.
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('Enter');
      await page.locator('.cm-searchMatch-selected').first().waitFor();
      assert.equal(await page.locator('.cm-searchMatch-selected').first().innerText(), '目标文字');
      await page.locator('.cm-content').click(); await page.keyboard.press('Control+f');
      assert.ok(await focused(editorSearch), `${origin}: repeated search must regain focus`);
      await page.keyboard.press('Escape'); await editorSearch.waitFor({ state: 'hidden' });
    }
    checks.push('split toolbar, preview and source: Ctrl+F focuses source search, Enter selects a match, repeated Ctrl+F and Escape work');
    await page.getByRole('button', { name: '阅读', exact: true }).click();
    await page.getByRole('button', { name: '切换浅色 / 深色', exact: true }).click();
    await preview.locator('h1').click(); await page.keyboard.press('Control+f');
    await readSearch.waitFor(); assert.ok(await focused(readSearch));
    assert.deepEqual(errors, []);
    assert.equal(await fs.readFile(fixture, 'utf8'), initial);
    assert.ok(!(await page.locator('.statusbar').innerText()).includes('尚未保存'));
    checks.push('mode and theme switches retain shortcut; typing a query never edits the document');
    await page.keyboard.press('Escape');
    // CDP key injection bypasses Electron's before-input-event. Verify that
    // handler separately, in addition to the real renderer key events above.
    const prevented = await app.evaluate(({ BrowserWindow }) => {
      let prevented = false;
      BrowserWindow.getAllWindows()[0].webContents.emit('before-input-event', { preventDefault() { prevented = true; } }, { type: 'keyDown', control: true, meta: false, alt: false, shift: false, key: 'f' });
      return prevented;
    });
    await readSearch.waitFor(); assert.ok(await focused(readSearch));
    assert.ok(prevented, 'native handler must cancel default accelerator dispatch');
    checks.push('native input handler separately verified: search command sent and duplicate accelerator prevented');
    await fs.writeFile(path.join(output, 'search-shortcut-result.json'), JSON.stringify({ passed: true, executablePath, checks }, null, 2));
    console.log('PASS:', checks);
  } finally { await app.evaluate(({ app }) => app.exit(0)).catch(() => {}); await app.close().catch(() => {}); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
