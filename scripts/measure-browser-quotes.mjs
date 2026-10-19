import { readFile, writeFile } from 'node:fs/promises';

const index = new URL('../index.html', import.meta.url);
const tag = '    <script type="module" src="/scripts/performance/browser-quote-audit.mjs"></script>';
const entry = '    <script type="module" src="/src/main.tsx"></script>';
const action = process.argv.slice(2).find(arg => arg !== '--');
if (!['enable', 'disable', 'status'].includes(action)) {
  console.info('用法：node scripts/measure-browser-quotes.mjs enable|disable|status');
  console.info('仅安装/卸载本地浏览器计量入口，不打开页面、不发送报价请求。测试后必须 disable。');
  process.exitCode = 1;
} else {
  const html = await readFile(index, 'utf8'), enabled = html.includes(tag);
  if (action === 'status') console.info(enabled ? '浏览器报价计量已启用' : '浏览器报价计量未启用');
  else if (action === 'enable' && !enabled) {
    if (!html.includes(entry)) throw Error('未找到应用入口，未修改文件');
    await writeFile(index, html.replace(entry, `${tag}${html.includes('\r\n') ? '\r\n' : '\n'}${entry}`));
    console.info('已安装本地计量入口。连接 Chrome 后正常选币、输入金额；测试前先确认后端可用。');
  } else if (action === 'disable' && enabled) {
    await writeFile(index, html.replace(`${tag}\r\n`, '').replace(`${tag}\n`, ''));
    console.info('已移除本地计量入口；页面下次加载不再计量。');
  } else console.info(action === 'enable' ? '计量入口已存在，未重复安装' : '计量入口未启用，未修改文件');
}
