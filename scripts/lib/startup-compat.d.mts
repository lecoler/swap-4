export interface StartupCompatibilityViolation {
  file: string;
  line: number;
  rule: string;
  message: string;
}

export function extractClassicInlineScripts(htmlSource: string): string[];

export function checkStartupCompatibility(
  indexSource: string,
  viteConfigSource: string,
): StartupCompatibilityViolation[];
