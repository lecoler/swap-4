import fs from 'node:fs';
import path from 'node:path';
import { gzipSync, brotliCompressSync } from 'node:zlib';
function measure(dir) {
  const stats = {
    totalBytes: 0,
    jsBytes: 0,
    jsGzipBytes: 0,
    jsBrotliBytes: 0,
    jsChunks: 0,
    cssBytes: 0,
    cssGzipBytes: 0,
    cssBrotliBytes: 0,
    localeBytes: 0,
    localeGzipBytes: 0,
    imageBytes: 0,
  };
  for (const file of fs.readdirSync(dir, { recursive: true })) {
    const full = path.join(dir, file);
    if (path.basename(file).toLowerCase().includes('.env') || !fs.lstatSync(full).isFile()) continue;
    const data = fs.readFileSync(full);
    stats.totalBytes += data.length;
    if (file.endsWith('.js')) {
      stats.jsBytes += data.length;
      stats.jsChunks++;
      stats.jsGzipBytes += gzipSync(data).length;
      stats.jsBrotliBytes += brotliCompressSync(data).length;
      if (/(?:zh-CN|zh-TW|ko-KR|ja-JP)-/.test(file)) {
        stats.localeBytes += data.length;
        stats.localeGzipBytes += gzipSync(data).length;
      }
    }
    if (file.endsWith('.css')) {
      stats.cssBytes += data.length;
      stats.cssGzipBytes += gzipSync(data).length;
      stats.cssBrotliBytes += brotliCompressSync(data).length;
    }
    if (/\.(png|svg|webp|ico|jpe?g)$/.test(file)) stats.imageBytes += data.length;
  }
  return stats;
}
// 从既有临时测量工具整理；参数分别为基线目录、当前目录、报告路径。
const [beforeDir, afterDir = 'dist', output = '.tmp/build-size-comparison.json'] = process.argv.slice(2);
if (!beforeDir) throw new Error('Usage: node scripts/measure-build-size.mjs <baseline-dist> [current-dist] [report.json]');
const before = measure(beforeDir), after = measure(afterDir);
const delta = Object.fromEntries(Object.keys(before).map((k) => [k, after[k] - before[k]]));
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, JSON.stringify({ before, after, delta }, null, 2));
console.log(JSON.stringify({ before, after, delta }, null, 2));
