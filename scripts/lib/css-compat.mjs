const DYNAMIC_VIEWPORT_UNIT = /(?:^|[^a-z])(?:dvh|svh|lvh)(?![a-z])/i;
const CRITICAL_STATE_SELECTOR = /(?:\.(?:active|selected)\b|\[aria-(?:pressed|checked|selected)\s*=\s*['"]?true|\[aria-current\b|:checked\b)/i;
const BORDER_SHORTHAND_PROPERTY = /^border(?:-(?:top|right|bottom|left|block|inline|block-start|block-end|inline-start|inline-end))?$/i;
const LEGACY_CRITICAL_CONTROL_SELECTOR = /\.(?:brand-mark|theme-mode-control-header|theme-mode-control-icon|switch-row|switch-button)(?![\w-])/i;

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

function createViolation(file, line, rule, message) {
  return { file, line, rule, message };
}

export function checkCssSource(source, file = '<inline.css>') {
  const violations = [];
  const rules = parseLeafCssRules(source);

  for (const rule of rules) {
    const properties = new Set(rule.declarations.map((declaration) => declaration.property));
    const pairedProperties = [
      ['mask', '-webkit-mask'],
      ['mask-image', '-webkit-mask-image'],
      ['backdrop-filter', '-webkit-backdrop-filter'],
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

    rule.declarations.forEach((declaration, index) => {
      if (
        LEGACY_CRITICAL_CONTROL_SELECTOR.test(rule.selector)
        && declaration.value.includes('color-mix(')
      ) {
        violations.push(createViolation(
          file,
          rule.line,
          'critical-control-color',
          `首屏关键控件 "${rule.selector}" 的 "${declaration.property}" 不得依赖 color-mix()；请使用浅色/深色静态主题令牌`,
        ));
      }

      if (BORDER_SHORTHAND_PROPERTY.test(declaration.property) && declaration.value.includes('color-mix(')) {
        violations.push(createViolation(
          file,
          rule.line,
          'border-color-fallback',
          `"${declaration.property}: ${declaration.value}" 不得把 color-mix() 放入边框简写；请先用静态令牌声明边框，再通过 border-color 渐进增强`,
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

    if (rule.selector.includes(':has(')) {
      violations.push(createViolation(
        file,
        rule.line,
        'selector-support',
        '关键布局不得依赖 :has()，请改用显式状态类或 DOM 属性',
      ));
    }

    if (
      CRITICAL_STATE_SELECTOR.test(rule.selector)
      && rule.declarations.some((declaration) => declaration.value.includes('color-mix('))
    ) {
      violations.push(createViolation(
        file,
        rule.line,
        'critical-state-color',
        '关键选中态不得依赖 color-mix()，请直接使用设计令牌或静态颜色',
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
