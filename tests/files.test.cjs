const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { decode, encode, atomicWrite } = require('../electron/files.cjs');
test('Chinese and Unicode survive UTF-8 / UTF-16 BOM and newline round trips', () => {
  for (const encoding of ['utf-8', 'utf-16le', 'utf-16be']) {
    for (const newline of ['LF', 'CRLF']) {
      const meta = { encoding, bom: true, newline };
      const source = '# 中文 👋\n第二行 $x^2$';
      const bytes = encode(source, meta); const read = decode(bytes);
      assert.equal(read.text.replace(/\r\n/g, '\n'), source); assert.equal(read.encoding, encoding); assert.equal(read.newline, newline); assert.equal(read.bom, true);
    }
  }
});
test('Invalid UTF-8 is rejected; explicit GB18030 read is lossless and save requires conversion', () => {
  const bytes = Buffer.from([0xd6,0xd0,0xce,0xc4]);
  assert.throws(() => decode(bytes), /编码/); assert.equal(decode(bytes, 'gb18030').text, '中文');
  assert.throws(() => encode('中文', { encoding: 'gb18030' }), /UTF-8/);
});
test('Atomic save replaces document and removes staging files on success and failure', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'inkstone-test-'));
  try {
    const target = path.join(dir, '中文 空格.md'); await fs.writeFile(target, 'old');
    await atomicWrite(target, Buffer.from('new 中文')); assert.equal(await fs.readFile(target, 'utf8'), 'new 中文');
    const blocked = path.join(dir, 'directory.md'); await fs.mkdir(blocked);
    await assert.rejects(atomicWrite(blocked, Buffer.from('failed')));
    assert.deepEqual((await fs.readdir(dir)).sort(), ['directory.md', '中文 空格.md'].sort());
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
