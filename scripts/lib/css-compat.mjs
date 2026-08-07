const DYNAMIC_VIEWPORT_UNIT = /(?:^|[^a-z])(?:dvh|dvw|svh|svw|lvh|lvw)(?![a-z])/i;
const MODERN_COLOR_FUNCTION = /\b(?:color-mix|oklch|oklab|lab|lch|hwb|color|light-dark)\s*\(/i;
const MODERN_MATH_FUNCTION = /\b(?:abs|acos|asin|atan|atan2|calc-size|cos|exp|hypot|log|mod|pow|rem|round|sign|sin|sqrt|tan)\s*\(/i;
const RELATIVE_COLOR_FUNCTION = /\b(?:rgb|rgba|hsl|hsla)\s*\(\s*from\b/i;
const UNSUPPORTED_UNIT = /(?:^|[\s(,*/+-])(?:\d*\.?\d+)\s*(?:cap|ic|lh|rcap|rch|rex|ric|rlh|cqw|cqh|cqi|cqb|cqmin|cqmax|vi|vb)\b/i;
const UNSUPPORTED_AT_RULE = /@(container|layer|property|scope|starting-style)\b/gi;
const UNSUPPORTED_SELECTOR = /:(has|is|where)\s*\(|:(user-valid|user-invalid|popover-open)\b/i;
const UNSUPPORTED_PROPERTY = /^(?:accent-color|anchor-name|animation-timeline|aspect-ratio|block-size|color-scheme|contain(?:-intrinsic-(?:block-size|height|inline-size|size|width))?|container(?:-name|-type)?|content-visibility|field-sizing|font-synthesis|inline-size|inset(?:-(?:block|inline)(?:-(?:start|end))?)?|interpolate-size|margin-(?:block|inline)(?:-(?:start|end))?|masonry-auto-flow|max-(?:block|inline)-size|min-(?:block|inline)-size|object-view-box|overflow-(?:block|inline)|overscroll-behavior(?:-(?:block|inline|x|y))?|padding-(?:block|inline)(?:-(?:start|end))?|position-anchor|rotate|scale|scroll-behavior|scroll-margin-(?:block|inline)(?:-(?:start|end))?|scroll-padding-(?:block|inline)(?:-(?:start|end))?|scroll-timeline(?:-axis|-name)?|scrollbar-(?:color|gutter|width)|text-decoration-thickness|text-underline-offset|text-wrap|timeline-scope|translate|view-timeline(?:-axis|-inset|-name)?|view-transition-name)$/i;
const UNSUPPORTED_LOGICAL_BORDER_PROPERTY = /^border-(?:(?:block|inline)(?:-(?:start|end))?(?:-(?:color|style|width))?|(?:start|end)-(?:start|end)-radius)$/i;

function lineAt(source, index) {
  return source.slice(0, index).split('\n').length;
}

function stripCommentsPreservingLines(source) {
  return source.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '));
}

function splitDeclarations(body) {
  const declarations = [];
  let quote = '';
  let parenthesisDepth = 0;
  let segmentStart = 0;

  const pushSegment = (end) => {
    const segment = body.slice(segmentStart, end);
    let colonIndex = -1;
    let localQuote = '';
    let localParenthesisDepth = 0;

    for (let index = 0; index < segment.length; index += 1) {
      const character = segment[index];
      if (localQuote) {
        if (character === localQuote && segment[index - 1] !== '\\') localQuote = '';
        continue;
      }
      if (character === '"' || character === "'") {
        localQuote = character;
        continue;
      }
      if (character === '(') localParenthesisDepth += 1;
      if (character === ')') localParenthesisDepth = Math.max(0, localParenthesisDepth - 1);
      if (character === ':' && localParenthesisDepth === 0) {
        colonIndex = index;
        break;
      }
    }

    if (colonIndex >= 0) {
      const property = segment.slice(0, colonIndex).trim().toLowerCase();
      const value = segment.slice(colonIndex + 1).trim();
      if (property && value) declarations.push({ property, value });
    }
  };

  for (let index = 0; index < body.length; index += 1) {
    const character = body[index];
    if (quote) {
      if (character === quote && body[index - 1] !== '\\') quote = '';
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (character === '(') parenthesisDepth += 1;
    if (character === ')') parenthesisDepth = Math.max(0, parenthesisDepth - 1);
    if (character === ';' && parenthesisDepth === 0) {
      pushSegment(index);
      segmentStart = index + 1;
    }
  }
  pushSegment(body.length);
  return declarations;
}

export function parseLeafCssRules(source) {
  const normalizedSource = stripCommentsPreservingLines(source);
  const rules = [];
  const leafRulePattern = /([^{}]+)\{([^{}]*)\}/g;
  let match;

  while ((match = leafRulePattern.exec(normalizedSource))) {
    const selector = match[1].trim();
    if (!selector || selector.startsWith('@')) continue;
    rules.push({
      selector,
      declarations: splitDeclarations(match[2]),
      line: lineAt(normalizedSource, match.index),
    });
  }
  return rules;
}

function selectorBranches(selector) {
  return selector.split(',').map((branch) => branch.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

function collectFlexGapSelectorsFromRules(rules) {
  const flexSelectors = new Set();

  for (const rule of rules) {
    const hasFlexDisplay = rule.declarations.some(
      (declaration) => declaration.property === 'display' && /^(?:inline-)?flex$/i.test(declaration.value),
    );
    if (hasFlexDisplay) selectorBranches(rule.selector).forEach((selector) => flexSelectors.add(selector));
  }

  const selectors = new Set();
  for (const rule of rules) {
    const properties = new Set(rule.declarations.map((declaration) => declaration.property));
    const hasGridDisplay = rule.declarations.some(
      (declaration) => declaration.property === 'display' && /^(?:inline-)?grid$/i.test(declaration.value),
    );
    if (![...properties].some((property) => /^(?:gap|row-gap|column-gap)$/.test(property)) || hasGridDisplay) continue;
    for (const selector of selectorBranches(rule.selector)) {
      if (flexSelectors.has(selector)) selectors.add(selector);
    }
  }
  return selectors;
}

export function findFlexGapSelectors(source) {
  return findFlexGapRequirements(source).map((requirement) => requirement.selector);
}

export function findFlexGapRequirements(source) {
  const rules = parseLeafCssRules(source);
  const selectors = collectFlexGapSelectorsFromRules(rules);

  return [...selectors].sort().map((selector) => {
    const directions = new Set();
    const wraps = new Set();
    for (const rule of rules) {
      if (!selectorBranches(rule.selector).includes(selector)) continue;
      for (const declaration of rule.declarations) {
        if (declaration.property === 'flex-direction') directions.add(declaration.value);
        if (declaration.property === 'flex-wrap') wraps.add(declaration.value);
      }
    }

    const isWrapped = [...wraps].some((value) => value !== 'nowrap');
    const hasColumn = [...directions].some((value) => value.startsWith('column'));
    const hasRow = directions.size === 0 || [...directions].some((value) => value.startsWith('row'));
    return {
      selector,
      layout: isWrapped ? 'wrap' : hasColumn && hasRow ? 'mixed' : hasColumn ? 'column' : 'row',
    };
  });
}

function createViolation(file, line, rule, message) {
  return { file, line, rule, message };
}

export function checkCssSource(source, file = '<inline.css>') {
  const violations = [];
  const rules = parseLeafCssRules(source);
  const flexGapSelectors = collectFlexGapSelectorsFromRules(rules);

  for (const match of source.matchAll(UNSUPPORTED_AT_RULE)) {
    violations.push(createViolation(
      file,
      lineAt(source, match.index),
      'at-rule-support',
      `"@${match[1]}" 超出 Chrome/WebView 80 与 Safari 14 的兼容基线`,
    ));
  }

  for (const rule of rules) {
    const properties = new Set(rule.declarations.map((declaration) => declaration.property));
    const pairedProperties = [
      ['mask', '-webkit-mask'],
      ['mask-image', '-webkit-mask-image'],
      ['backdrop-filter', '-webkit-backdrop-filter'],
      ['appearance', '-webkit-appearance'],
      ['user-select', '-webkit-user-select'],
    ];

    for (const [standardProperty, prefixedProperty] of pairedProperties) {
      if (properties.has(standardProperty) && !properties.has(prefixedProperty)) {
        violations.push(createViolation(
          file,
          rule.line,
          'vendor-pair',
          `"${standardProperty}" 必须在同一规则内提供 "${prefixedProperty}"`,
        ));
      }
      if (properties.has(prefixedProperty) && !properties.has(standardProperty)) {
        violations.push(createViolation(
          file,
          rule.line,
          'vendor-pair',
          `"${prefixedProperty}" 必须在同一规则内提供 "${standardProperty}"`,
        ));
      }
    }

    const requiresFlexGapFallback = [...properties].some(
      (property) => /^(?:gap|row-gap|column-gap)$/.test(property),
    )
      && selectorBranches(rule.selector).some((selector) => flexGapSelectors.has(selector))
      && !rule.declarations.some(
        (declaration) => declaration.property === 'display' && /^(?:inline-)?grid$/i.test(declaration.value),
      );
    if (requiresFlexGapFallback) {
      if (!properties.has('--legacy-flex-row-gap') || !properties.has('--legacy-flex-column-gap')) {
        violations.push(createViolation(
          file,
          rule.line,
          'flex-gap-fallback',
          `flex 容器 "${rule.selector}" 使用 gap 时必须同步声明 --legacy-flex-row-gap 与 --legacy-flex-column-gap`,
        ));
      }
    }

    rule.declarations.forEach((declaration, index) => {
      if (MODERN_COLOR_FUNCTION.test(declaration.value) || RELATIVE_COLOR_FUNCTION.test(declaration.value)) {
        violations.push(createViolation(
          file,
          rule.line,
          'color-function-support',
          `"${declaration.property}: ${declaration.value}" 使用了超出兼容基线的颜色函数；请改用静态主题令牌、hex 或 rgba()`,
        ));
      }

      if (MODERN_MATH_FUNCTION.test(declaration.value) || UNSUPPORTED_UNIT.test(declaration.value)) {
        violations.push(createViolation(
          file,
          rule.line,
          'value-support',
          `"${declaration.property}: ${declaration.value}" 使用了超出兼容基线的数学函数或长度单位`,
        ));
      }

      if (UNSUPPORTED_PROPERTY.test(declaration.property)
        || UNSUPPORTED_LOGICAL_BORDER_PROPERTY.test(declaration.property)) {
        violations.push(createViolation(
          file,
          rule.line,
          'property-support',
          `"${declaration.property}" 超出 Chrome/WebView 80 与 Safari 14 的兼容基线；请改用物理方向长属性或旧语法`,
        ));
      }

      if (declaration.property === 'overflow-wrap' && /\banywhere\b/i.test(declaration.value)) {
        violations.push(createViolation(
          file,
          rule.line,
          'value-support',
          '"overflow-wrap: anywhere" 必须改用 break-word，并配套 word-break 回退',
        ));
      }

      if (/\bsubgrid\b/i.test(declaration.value)) {
        violations.push(createViolation(
          file,
          rule.line,
          'value-support',
          `"${declaration.property}: ${declaration.value}" 使用了超出兼容基线的 subgrid`,
        ));
      }

      if (DYNAMIC_VIEWPORT_UNIT.test(declaration.value)) {
        const hasFallback = rule.declarations
          .slice(0, index)
          .some((candidate) => candidate.property === declaration.property
            && !DYNAMIC_VIEWPORT_UNIT.test(candidate.value));
        if (!hasFallback) {
          violations.push(createViolation(
            file,
            rule.line,
            'viewport-fallback',
            `"${declaration.property}: ${declaration.value}" 前必须声明不含动态视口单位的回退值`,
          ));
        }
      }

      if (/\bclip\b/i.test(declaration.value) && declaration.property.startsWith('overflow')) {
        const hasFallback = rule.declarations
          .slice(0, index)
          .some((candidate) => candidate.property === declaration.property && !/\bclip\b/i.test(candidate.value));
        if (!hasFallback) {
          violations.push(createViolation(
            file,
            rule.line,
            'overflow-clip-fallback',
            `"${declaration.property}: ${declaration.value}" 前必须声明兼容旧引擎的回退值`,
          ));
        }
      }
    });

    const unsupportedSelectorMatch = rule.selector.match(UNSUPPORTED_SELECTOR);
    if (unsupportedSelectorMatch) {
      violations.push(createViolation(
        file,
        rule.line,
        'selector-support',
        `选择器 :${unsupportedSelectorMatch[1] || unsupportedSelectorMatch[2]} 超出兼容基线，请改用显式状态类或基础选择器`,
      ));
    }

    const branches = selectorBranches(rule.selector);
    const hasFocusVisibleBranch = branches.some((branch) => branch.includes(':focus-visible'));
    const hasBaselineBranch = branches.some((branch) => !branch.includes(':focus-visible'));
    if (hasFocusVisibleBranch && hasBaselineBranch) {
      violations.push(createViolation(
        file,
        rule.line,
        'selector-list-fallback',
        '不得把 :focus-visible 与基础 hover/状态选择器放在同一列表；旧浏览器会丢弃整条规则',
      ));
    }

    const resetsButtonFocus = /(?:^|,)\s*button:focus(?!-visible)/i.test(rule.selector)
      && !rule.selector.includes(':not(:focus-visible)')
      && rule.declarations.some(
        (declaration) => declaration.property === 'outline' && /^(?:0|none)$/i.test(declaration.value),
      );
    if (resetsButtonFocus) {
      violations.push(createViolation(
        file,
        rule.line,
        'focus-fallback',
        '不得直接清除 button:focus；请先提供基础焦点描边，再用 :not(:focus-visible) 对现代浏览器收窄',
      ));
    }
  }

  return violations;
}

function openingTags(source, tagName) {
  const pattern = new RegExp(`<${tagName}\\b[\\s\\S]*?>`, 'g');
  const matches = [];
  let match;
  while ((match = pattern.exec(source))) {
    matches.push({ value: match[0], line: lineAt(source, match.index) });
  }
  return matches;
}

function hasStateClass(openingTag) {
  const classAttribute = openingTag.match(/\bclass(?:Name)?\s*=\s*(?:"[^"]*"|'[^']*'|`[^`]*`|\{[\s\S]*?\})/);
  return classAttribute ? /\b(?:active|selected)\b/.test(classAttribute[0]) : false;
}

function hasSemanticState(openingTag) {
  return /\baria-(?:pressed|selected|current|checked)\s*=/.test(openingTag);
}

export function checkTsxSource(source, file = '<inline.tsx>') {
  const violations = [];

  for (const openingTag of openingTags(source, 'button')) {
    if (hasStateClass(openingTag.value) && !hasSemanticState(openingTag.value)) {
      violations.push(createViolation(
        file,
        openingTag.line,
        'semantic-state',
        '带 active/selected 状态的按钮必须声明 aria-pressed、aria-selected 或 aria-current',
      ));
    }
    if (/\brole\s*=\s*["']switch["']/.test(openingTag.value) && !/\baria-checked\s*=/.test(openingTag.value)) {
      violations.push(createViolation(
        file,
        openingTag.line,
        'semantic-switch',
        'role="switch" 必须声明 aria-checked',
      ));
    }
  }

  return violations;
}
