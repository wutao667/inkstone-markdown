const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

function decode(buffer, requested) {
  let encoding = requested || 'utf-8';
  let bom = false;
  if (!requested && buffer[0] === 255 && buffer[1] === 254) encoding = 'utf-16le';
  if (!requested && buffer[0] === 254 && buffer[1] === 255) encoding = 'utf-16be';
  if (buffer[0] === 239 && buffer[1] === 187 && buffer[2] === 191) bom = true;
  if (buffer[0] === 255 && buffer[1] === 254 || buffer[0] === 254 && buffer[1] === 255) bom = true;
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(buffer);
    return { text, encoding, bom, newline: text.includes('\r\n') ? 'CRLF' : 'LF' };
  } catch { throw new Error('无法按当前编码读取。请在“文件 → 以其他编码重新打开”中选择 GB18030 或 UTF-16。'); }
}
function encode(text, meta) {
  const normalized = text.replace(/\r\n|\r/g, '\n');
  text = meta.newline === 'CRLF' ? normalized.replace(/\n/g, '\r\n') : normalized;
  // Legacy input is deliberately converted explicitly, never silently corrupted.
  if (!['utf-8', 'utf-16le', 'utf-16be'].includes(meta.encoding)) throw new Error('该编码仅支持读取。请选择“另存为 UTF-8”以无损保存。');
  let data = Buffer.from(text, meta.encoding === 'utf-8' ? 'utf8' : 'utf16le');
  if (meta.encoding === 'utf-16be') data.swap16();
  if (meta.bom) data = Buffer.concat([Buffer.from(meta.encoding === 'utf-8' ? [239,187,191] : meta.encoding === 'utf-16le' ? [255,254] : [254,255]), data]);
  return data;
}
function hash(data) { return crypto.createHash('sha256').update(data).digest('hex'); }
async function atomicWrite(filename, data) {
  const tmp = path.join(path.dirname(filename), `.${path.basename(filename)}.${crypto.randomUUID()}.tmp`);
  try {
    const handle = await fs.open(tmp, 'wx');
    try { await handle.writeFile(data); await handle.sync(); } finally { await handle.close(); }
    await fs.rename(tmp, filename);
  } finally { await fs.unlink(tmp).catch(() => {}); }
}
module.exports = { decode, encode, hash, atomicWrite };
