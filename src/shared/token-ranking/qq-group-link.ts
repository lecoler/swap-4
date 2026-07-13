const MOBILE_QQ_USER_AGENT = /Android|iPhone|iPad|iPod|Mobile/i;
const QQ_GROUP_TIMESTAMP = '15064033744';

export function buildMobileQQGroupLink(group: string): string {
  return `mqqapi://card/show_pslcard?src_type=internal&version=1&card_type=group&source=qrcode&uin=${encodeURIComponent(group)}`;
}

export function buildDesktopQQGroupLink(group: string): string {
  const payload = `{"groupUin":${group},"timeStamp":${QQ_GROUP_TIMESTAMP}}\n`;
  const hexParam = Array.from(payload)
    .map((character) => character.charCodeAt(0).toString(16).padStart(2, '0').toUpperCase())
    .join('');
  return `tencent://groupwpa/?subcmd=all&param=${hexParam}`;
}

export function buildQQGroupLink(
  group: string,
  userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent,
): string {
  return MOBILE_QQ_USER_AGENT.test(userAgent)
    ? buildMobileQQGroupLink(group)
    : buildDesktopQQGroupLink(group);
}
