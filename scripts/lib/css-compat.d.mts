export interface CompatibilityViolation {
  file: string;
  line: number;
  rule: string;
  message: string;
}

export interface ParsedCssDeclaration {
  property: string;
  value: string;
}

export interface ParsedCssRule {
  selector: string;
  declarations: ParsedCssDeclaration[];
  line: number;
}

export interface FlexGapRequirement {
  selector: string;
  layout: 'row' | 'column' | 'wrap' | 'mixed';
}

export function parseLeafCssRules(source: string): ParsedCssRule[];
export function findFlexGapSelectors(source: string): string[];
export function findFlexGapRequirements(source: string): FlexGapRequirement[];
export function checkCssSource(source: string, file?: string): CompatibilityViolation[];
export function checkTsxSource(source: string, file?: string): CompatibilityViolation[];
