const fs = require('node:fs');
const path = require('node:path');
const read = name => JSON.parse(fs.readFileSync(`test-output/${name}.json`, 'utf8'));
const oldSize = read('baseline-size');
const oldPortable = read('baseline-portable'); const oldFolder = read('baseline-folder');
const newPortable = read('optimized-portable'); const newFolder = read('optimized-folder');
function bytes(dir) { return fs.readdirSync(dir, { withFileTypes: true }).reduce((sum, item) => { const file = path.join(dir, item.name); return sum + (item.isDirectory() ? bytes(file) : fs.statSync(file).size); }, 0); }
const version = require('../package.json').version;
const newSize = {
  portableBytes: fs.statSync(`release/Inkstone-Markdown-${version}-x64-Portable.exe`).size,
  setupBytes: fs.statSync(`release/Inkstone-Markdown-${version}-x64-Setup.exe`).size,
  zipBytes: fs.statSync(`release/Inkstone-Markdown-${version}-x64.zip`).size,
  unpackedBytes: bytes('release/win-unpacked'), localesBytes: bytes('release/win-unpacked/locales'),
  entryBytes: fs.readdirSync('dist/assets').filter(name => /^index-.*\.js$/.test(name)).reduce((sum,name) => sum + fs.statSync('dist/assets/'+name).size, 0)
};
const mb = value => (value / 1048576).toFixed(1) + ' MiB';
const secs = value => (value / 1000).toFixed(2) + ' 秒';
const change = (before, after) => ((1 - after / before) * 100).toFixed(1) + '%';
const report = `# 墨阅 1.1.0 体积与启动优化

日期：2026-10-16。对比版本：1.0.3 → 1.1.0。

## 为什么原来比较大、比较慢

应用采用 Electron，自带 Chromium 与 Node.js 运行时。旧版解包后总计 ${mb(oldSize.unpackedBytes)}，其中仅主 exe 就约 223 MiB，自己的页面与代码约 7 MiB。大部分体积由桌面运行时决定。

旧版单文件 Portable.exe 每次启动都会把运行时解压到临时目录，退出后删除。相同版本直接运行解包后的 exe 明显更快，因此单文件封装的重复解包是主要启动开销。

## 实测结果

| 指标 | 1.0.3 | 1.1.0 | 变化 |
| --- | --- | --- | --- |
| 单文件版大小 | ${mb(oldSize.portableBytes)} | ${mb(newSize.portableBytes)} | 减少 ${change(oldSize.portableBytes, newSize.portableBytes)} |
| 安装包大小 | ${mb(oldSize.setupBytes)} | ${mb(newSize.setupBytes)} | 减少 ${change(oldSize.setupBytes, newSize.setupBytes)} |
| 解包后总占用 | ${mb(oldSize.unpackedBytes)} | ${mb(newSize.unpackedBytes)} | 减少 ${change(oldSize.unpackedBytes, newSize.unpackedBytes)} |
| Chromium 语言资源 | ${mb(oldSize.localesBytes)} | ${mb(newSize.localesBytes)} | 保留中英文两种 |
| 初始页面 JS | ${mb(oldSize.entryBytes)} | ${mb(newSize.entryBytes)} | 减少 ${change(oldSize.entryBytes, newSize.entryBytes)} |
| 单文件启动到正文可见 | ${secs(oldPortable.medianMs)} | ${secs(newPortable.medianMs)} | 缩短 ${change(oldPortable.medianMs, newPortable.medianMs)} |
| 直接运行文件夹内 exe | ${secs(oldFolder.medianMs)} | ${secs(newFolder.medianMs)} | 缩短 ${change(oldFolder.medianMs, newFolder.medianMs)} |

新 ZIP 快启版压缩包为 ${mb(newSize.zipBytes)}。ZIP 压缩率比单文件封装低，因此下载包更大；完整解压一次后运行，无需每次重复解包。

## 做了哪些修改

- 删除未使用的 Chromium 界面语言，仅保留简体中文、英文；Markdown 文本的其他语言显示由系统字体和 Unicode 支持，未删减。
- CodeMirror 首次进入分屏时加载，阅读模式不创建隐藏编辑器；切换回阅读后保留编辑器以保存撤销历史。
- KaTeX、数学字体和代码高亮按实际文档内容加载，核心功能不需要联网。
- 普通文档预览不再嵌入整套公式样式，测试文档的 iframe HTML 从 ${oldPortable.runs[0].iframeCharacters.toLocaleString('en-US')} 字符降为 ${newFolder.runs[0].iframeCharacters.toLocaleString('en-US')} 字符。
- 首次正文渲染不再等待输入防抖时间，后续编辑仍保留合并更新。
- 欢迎页不主动启动公式和 Mermaid；完整示例从帮助菜单打开。
- 增加 ZIP 快启包，保留安装版和原单文件分发方式。
- 修复启动提速后搜索初始化先于 iframe body 准备完成的时序问题。

## 如何选择

日常使用优先安装版：安装一次后直接运行，兼顾下载体积与启动速度。

免安装使用选择 ZIP 快启版：先完整解压，再双击其中的 Inkstone Markdown.exe。请保留旁边的 DLL、locales、resources；分享整个 ZIP。

临时分享可选 Portable.exe，一个文件即可分发，但每次启动仍有解包时间。

## 测试口径与边界

同一台 Windows 11 x64，打开同一份 ${fs.statSync('test-output/启动速度测试.md').size} 字节普通 Markdown。每种形式测三次，使用独立 Chromium 配置，取中位数；没有清空系统磁盘缓存，计时包含 CDP 连接与标题检测开销。这是本机对照测试，不是严格的磁盘冷启动基准，也不是所有电脑上的速度保证。

原始结果保存在 test-output/baseline-portable.json、baseline-folder.json、optimized-portable.json、optimized-folder.json。测试脚本为 tests/benchmark-startup.cjs。

当前仍使用 Electron，所以体积缩减有限。若需要数 MB 级的应用分发包，需要进一步迁移到使用系统 WebView2 的架构；它会改变运行时依赖与部署方案，本版没有进行该迁移。
`;
fs.writeFileSync('性能与体积优化说明.md', report);
fs.writeFileSync('release/性能与体积优化说明.md', report);
fs.writeFileSync('test-output/optimization-result.json', JSON.stringify({ oldSize, newSize, oldPortable, oldFolder, newPortable, newFolder }, null, 2));
console.log(JSON.stringify({ oldSize, newSize, oldPortableMs: oldPortable.medianMs, newPortableMs: newPortable.medianMs, oldFolderMs: oldFolder.medianMs, newFolderMs: newFolder.medianMs }, null, 2));
