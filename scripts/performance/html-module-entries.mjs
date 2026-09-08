/** 从构建 HTML 确定真实入口；懒加载模式也可能生成 index-*.js，不能按文件名排序猜测。 */
export function htmlModuleEntries(html) {
  return [...html.matchAll(/<script\b[^>]*>/gi)].flatMap(([tag]) => {
    if (!/\btype\s*=\s*['"]module['"]/i.test(tag)) return [];
    const source = tag.match(/\bsrc\s*=\s*['"]([^'"]+)['"]/i)?.[1];
    return source ? [source] : [];
  });
}
