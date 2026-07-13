import { describe, expect, it } from 'vitest';
import {
  buildDesktopQQGroupLink,
  buildMobileQQGroupLink,
  buildQQGroupLink,
} from '../../src/shared/token-ranking/qq-group-link';

const GROUP = '1041887629';

describe('QQ group links', () => {
  it('builds the mobile QQ group card protocol', () => {
    expect(buildMobileQQGroupLink(GROUP)).toBe(
      'mqqapi://card/show_pslcard?src_type=internal&version=1&card_type=group&source=qrcode&uin=1041887629',
    );
  });

  it('builds the desktop QQ protocol with a complete uppercase hex payload', () => {
    const link = buildDesktopQQGroupLink(GROUP);
    const param = link.split('param=')[1];

    expect(link).toMatch(/^tencent:\/\/groupwpa\/\?subcmd=all&param=/);
    expect(param).toMatch(/^(?:[0-9A-F]{2})+$/);
    expect(Buffer.from(param, 'hex').toString('utf8')).toBe(
      `{"groupUin":${GROUP},"timeStamp":15064033744}\n`,
    );
  });

  it('selects a mobile or desktop protocol from the browser user agent', () => {
    expect(buildQQGroupLink(GROUP, 'Mozilla/5.0 (Linux; Android 15; Mobile)')).toBe(
      buildMobileQQGroupLink(GROUP),
    );
    expect(buildQQGroupLink(GROUP, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe(
      buildDesktopQQGroupLink(GROUP),
    );
  });
});
