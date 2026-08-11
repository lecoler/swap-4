import type { Locale } from './types';

export const LOCALE_OPTIONS: ReadonlyArray<{ value: Locale; label: string; shortLabel: string }> = [
  { value: 'zh-CN', label: '简体中文', shortLabel: '简' },
  { value: 'zh-TW', label: '繁體中文', shortLabel: '繁' },
  { value: 'en-US', label: 'English', shortLabel: 'EN' },
  { value: 'ko-KR', label: '한국어', shortLabel: '한' },
  { value: 'ja-JP', label: '日本語', shortLabel: '日' },
];
