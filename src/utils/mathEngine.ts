interface ScaledDecimal {
  coeff: bigint;
  scale: number;
}

const SUPERSCRIPT_MAP: Record<string, string> = {
  '0': '⁰',
  '1': '¹',
  '2': '²',
  '3': '³',
  '4': '⁴',
  '5': '⁵',
  '6': '⁶',
  '7': '⁷',
  '8': '⁸',
  '9': '⁹',
  '+': '⁺',
  '-': '⁻',
  '=': '⁼',
  '(': '⁽',
  ')': '⁾',
  '.': '·',
  a: 'ᵃ',
  b: 'ᵇ',
  c: 'ᶜ',
  d: 'ᵈ',
  e: 'ᵉ',
  f: 'ᶠ',
  g: 'ᵍ',
  h: 'ʰ',
  i: 'ⁱ',
  j: 'ʲ',
  k: 'ᵏ',
  l: 'ˡ',
  m: 'ᵐ',
  n: 'ⁿ',
  o: 'ᵒ',
  p: 'ᵖ',
  r: 'ʳ',
  s: 'ˢ',
  t: 'ᵗ',
  u: 'ᵘ',
  v: 'ᵛ',
  w: 'ʷ',
  x: 'ˣ',
  y: 'ʸ',
  z: 'ᶻ',
  A: 'ᴬ',
  B: 'ᴮ',
  D: 'ᴰ',
  E: 'ᴱ',
  G: 'ᴳ',
  H: 'ᴴ',
  I: 'ᴵ',
  J: 'ᴶ',
  K: 'ᴷ',
  L: 'ᴸ',
  M: 'ᴹ',
  N: 'ᴺ',
  O: 'ᴼ',
  P: 'ᴾ',
  R: 'ᴿ',
  T: 'ᵀ',
  U: 'ᵁ',
  V: 'ⱽ',
  W: 'ᵂ',
};

const REVERSE_SUPERSCRIPT_MAP: Record<string, string> = {
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '⁺': '+',
  '⁻': '-',
};

export function toUnicodeSuperscript(exponentText: string): string | null {
  const clean = exponentText.trim();
  if (!clean) return null;
  let out = '';
  for (const ch of clean) {
    if (ch === ' ') continue;
    const mapped = SUPERSCRIPT_MAP[ch];
    if (!mapped) return null;
    out += mapped;
  }
  return out || null;
}

function normalizeDecimal(val: ScaledDecimal): ScaledDecimal {
  let { coeff, scale } = val;
  if (coeff === 0n) return { coeff: 0n, scale: 0 };
  while (scale > 0 && coeff % 10n === 0n) {
    coeff /= 10n;
    scale -= 1;
  }
  return { coeff, scale };
}

function parseDecimalLiteral(raw: string): ScaledDecimal {
  const clean = raw.trim();
  const dotIdx = clean.indexOf('.');
  if (dotIdx === -1) {
    return normalizeDecimal({ coeff: BigInt(clean), scale: 0 });
  }
  const intPart = clean.slice(0, dotIdx) || '0';
  const fracPart = clean.slice(dotIdx + 1);
  const scale = fracPart.length;
  const coeff = BigInt(`${intPart}${fracPart}`);
  return normalizeDecimal({ coeff, scale });
}

function addDecimals(a: ScaledDecimal, b: ScaledDecimal): ScaledDecimal {
  const targetScale = Math.max(a.scale, b.scale);
  const ac = a.coeff * 10n ** BigInt(targetScale - a.scale);
  const bc = b.coeff * 10n ** BigInt(targetScale - b.scale);
  return normalizeDecimal({ coeff: ac + bc, scale: targetScale });
}

function subDecimals(a: ScaledDecimal, b: ScaledDecimal): ScaledDecimal {
  return addDecimals(a, { coeff: -b.coeff, scale: b.scale });
}

function mulDecimals(a: ScaledDecimal, b: ScaledDecimal): ScaledDecimal {
  return normalizeDecimal({
    coeff: a.coeff * b.coeff,
    scale: a.scale + b.scale,
  });
}

function divDecimals(a: ScaledDecimal, b: ScaledDecimal, maxFracDigits = 12): ScaledDecimal {
  if (b.coeff === 0n) {
    throw new Error('Division by zero');
  }
  const negative = (a.coeff < 0n) !== (b.coeff < 0n);
  let num = a.coeff < 0n ? -a.coeff : a.coeff;
  let den = b.coeff < 0n ? -b.coeff : b.coeff;

  if (b.scale > a.scale) {
    num *= 10n ** BigInt(b.scale - a.scale);
  } else if (a.scale > b.scale) {
    den *= 10n ** BigInt(a.scale - b.scale);
  }

  const intPart = num / den;
  let rem = num % den;
  if (rem === 0n) {
    return normalizeDecimal({ coeff: negative ? -intPart : intPart, scale: 0 });
  }

  // Exact or high-precision fractional digits (round half up at maxFracDigits)
  let fracCoeff = intPart;
  let actualScale = 0;
  for (let i = 0; i < maxFracDigits && rem !== 0n; i++) {
    rem *= 10n;
    const digit = rem / den;
    rem = rem % den;
    fracCoeff = fracCoeff * 10n + digit;
    actualScale += 1;
  }

  if (rem !== 0n && rem * 2n >= den) {
    fracCoeff += 1n;
  }

  return normalizeDecimal({
    coeff: negative ? -fracCoeff : fracCoeff,
    scale: actualScale,
  });
}

function decimalToNumber(val: ScaledDecimal): number {
  if (val.scale <= 0) {
    return Number(val.coeff) * Math.pow(10, -val.scale);
  }
  const s = formatDecimal(val);
  return Number(s);
}

function numberToDecimal(n: number): ScaledDecimal {
  if (!Number.isFinite(n)) {
    throw new Error('Non-finite result');
  }
  if (Object.is(n, -0) || n === 0) {
    return { coeff: 0n, scale: 0 };
  }
  // Round IEEE floating artifacts cleanly to 12 significant digits
  const roundedStr = Number(n.toPrecision(12)).toString();
  if (roundedStr.includes('e') || roundedStr.includes('E')) {
    const fixed = n.toFixed(12);
    return parseDecimalLiteral(fixed);
  }
  return parseDecimalLiteral(roundedStr);
}

function powDecimals(base: ScaledDecimal, exp: ScaledDecimal): ScaledDecimal {
  const normExp = normalizeDecimal(exp);
  if (normExp.scale === 0) {
    const expNum = Number(normExp.coeff);
    if (!Number.isSafeInteger(expNum) || Math.abs(expNum) > 1000) {
      return numberToDecimal(Math.pow(decimalToNumber(base), decimalToNumber(normExp)));
    }
    if (expNum === 0) {
      return { coeff: 1n, scale: 0 };
    }
    if (expNum > 0) {
      return normalizeDecimal({
        coeff: base.coeff ** BigInt(expNum),
        scale: base.scale * expNum,
      });
    }
    const absExp = BigInt(-expNum);
    const denom = normalizeDecimal({
      coeff: base.coeff ** absExp,
      scale: base.scale * -expNum,
    });
    return divDecimals({ coeff: 1n, scale: 0 }, denom, 14);
  }

  const baseNum = decimalToNumber(base);
  const expFloat = decimalToNumber(normExp);
  const result = Math.pow(baseNum, expFloat);
  return numberToDecimal(result);
}

export function formatDecimal(val: ScaledDecimal): string {
  const norm = normalizeDecimal(val);
  if (norm.coeff === 0n) return '0';
  const neg = norm.coeff < 0n;
  const absStr = (neg ? -norm.coeff : norm.coeff).toString();
  if (norm.scale === 0) {
    return `${neg ? '-' : ''}${absStr}`;
  }
  const padded = absStr.padStart(norm.scale + 1, '0');
  const splitIdx = padded.length - norm.scale;
  const intPart = padded.slice(0, splitIdx);
  const fracPart = padded.slice(splitIdx).replace(/0+$/, '');
  if (!fracPart) {
    return `${neg ? '-' : ''}${intPart}`;
  }
  return `${neg ? '-' : ''}${intPart}.${fracPart}`;
}

type Token =
  | { type: 'num'; raw: string }
  | { type: 'op'; value: '+' | '-' | '*' | '/' | '^' }
  | { type: 'percent' }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'func'; name: 'sqrt' };

function tokenizeMath(rawExpr: string): Token[] | null {
  const expr = rawExpr
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/[−–—]/g, '-')
    .replace(/\*\*/g, '^')
    .replace(/√\s*\(/g, 'sqrt(')
    .replace(/√\s*(\d+(?:\.\d+)?)/g, 'sqrt($1)')
    .replace(/([⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]+)/g, (sup) => {
      const converted = [...sup].map((c) => REVERSE_SUPERSCRIPT_MAP[c] || '').join('');
      return converted ? `^(${converted})` : sup;
    })
    .replace(/,/g, '')
    .trim();

  if (!expr) return null;
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      const match = /^(?:\d+\.\d+|\d+|\.\d+)/.exec(expr.slice(i));
      if (!match) return null;
      const numStr = match[0].startsWith('.') ? `0${match[0]}` : match[0];
      tokens.push({ type: 'num', raw: numStr });
      i += match[0].length;
      continue;
    }
    if (expr.slice(i).toLowerCase().startsWith('sqrt')) {
      tokens.push({ type: 'func', name: 'sqrt' });
      i += 4;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    if (ch === '%') {
      tokens.push({ type: 'percent' });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }
    return null;
  }

  return tokens.length > 0 ? tokens : null;
}

function parseAndEvaluateTokens(tokens: Token[]): ScaledDecimal {
  let pos = 0;

  function peek(): Token | undefined {
    return tokens[pos];
  }

  function consume(): Token {
    const tok = tokens[pos];
    pos += 1;
    return tok;
  }

  function parseExpression(): ScaledDecimal {
    let left = parseTerm();
    while (true) {
      const next = peek();
      if (next?.type === 'op' && (next.value === '+' || next.value === '-')) {
        consume();
        const right = parseTerm();
        left = next.value === '+' ? addDecimals(left, right) : subDecimals(left, right);
      } else {
        break;
      }
    }
    return left;
  }

  function parseTerm(): ScaledDecimal {
    let left = parseUnary();
    while (true) {
      const next = peek();
      if (next?.type === 'op' && (next.value === '*' || next.value === '/')) {
        consume();
        const right = parseUnary();
        left = next.value === '*' ? mulDecimals(left, right) : divDecimals(left, right);
      } else {
        break;
      }
    }
    return left;
  }

  function parseUnary(): ScaledDecimal {
    const next = peek();
    if (next?.type === 'op' && next.value === '+') {
      consume();
      return parseUnary();
    }
    if (next?.type === 'op' && next.value === '-') {
      consume();
      const val = parseUnary();
      return { coeff: -val.coeff, scale: val.scale };
    }
    return parsePower();
  }

  function parsePower(): ScaledDecimal {
    const base = parsePostfix();
    const next = peek();
    if (next?.type === 'op' && next.value === '^') {
      consume();
      const exp = parseUnary();
      return powDecimals(base, exp);
    }
    return base;
  }

  function parsePostfix(): ScaledDecimal {
    let val = parsePrimary();
    while (peek()?.type === 'percent') {
      consume();
      val = divDecimals(val, { coeff: 100n, scale: 0 }, 12);
    }
    return val;
  }

  function parsePrimary(): ScaledDecimal {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of math expression');
    if (tok.type === 'num') {
      consume();
      return parseDecimalLiteral(tok.raw);
    }
    if (tok.type === 'func' && tok.name === 'sqrt') {
      consume();
      const lp = peek();
      if (lp?.type !== 'lparen') {
        throw new Error('Expected "(" after sqrt');
      }
      consume();
      const inner = parseExpression();
      const rp = peek();
      if (rp?.type !== 'rparen') {
        throw new Error('Missing closing ")"');
      }
      consume();
      const num = decimalToNumber(inner);
      if (num < 0) throw new Error('Negative sqrt');
      return numberToDecimal(Math.sqrt(num));
    }
    if (tok.type === 'lparen') {
      consume();
      const inner = parseExpression();
      const rp = peek();
      if (rp?.type !== 'rparen') {
        throw new Error('Missing closing ")"');
      }
      consume();
      return inner;
    }
    throw new Error('Invalid token in expression');
  }

  const result = parseExpression();
  if (pos !== tokens.length) {
    throw new Error('Unexpected trailing tokens');
  }
  return result;
}

export interface ExactMathEvaluation {
  expression: string;
  formattedExpression: string;
  result: string;
}

export function evaluateExactMathExpression(rawInput: string): ExactMathEvaluation | null {
  const input = (rawInput || '').trim();
  if (!input || input.length > 220) return null;

  // Handle common natural-language wrappers like "what is 2^2?" or "15% of 240"
  let candidate = input
    .replace(/^(?:what\s+is|whats|what's|calculate|compute|evaluate|solve|find|simplify|answer\s+for|answer)\s+/i, '')
    .replace(/\s*(?:equals?|=|\?|\.)+\s*$/i, '')
    .replace(/(\d+(?:\.\d+)?)\s*%\s+of\s+/gi, '$1% * ')
    .replace(/\bto the power of\b/gi, '^')
    .replace(/\braised to\b/gi, '^')
    .replace(/\bsquared\b/gi, '^2')
    .replace(/\bcubed\b/gi, '^3')
    .trim();

  // Only trigger if the cleaned expression contains at least one math operator or function
  if (!/[+\-*/^%√²³⁴⁵⁶⁷⁸⁹]|sqrt/i.test(candidate)) {
    return null;
  }

  // Must not contain trailing English prose words
  if (/[a-zA-Z]/.test(candidate.replace(/sqrt/gi, ''))) {
    return null;
  }

  // Normalize comma thousands separators like 1,000 -> 1000 only when digits match 3-digit grouping
  candidate = candidate.replace(/(\d),(?=\d{3}(?!\d))/g, '$1');

  const tokens = tokenizeMath(candidate);
  if (!tokens) return null;

  try {
    const value = parseAndEvaluateTokens(tokens);
    const result = formatDecimal(value);
    return {
      expression: candidate,
      formattedExpression: formatReadableMathMarkdown(candidate),
      result,
    };
  } catch {
    return null;
  }
}

const SUBSCRIPT_MAP: Record<string, string> = {
  '0': '₀',
  '1': '₁',
  '2': '₂',
  '3': '₃',
  '4': '₄',
  '5': '₅',
  '6': '₆',
  '7': '₇',
  '8': '₈',
  '9': '₉',
  '+': '₊',
  '-': '₋',
  '=': '₌',
  '(': '₍',
  ')': '₎',
  a: 'ₐ',
  e: 'ₑ',
  h: 'ₕ',
  i: 'ᵢ',
  j: 'ⱼ',
  k: 'ₖ',
  l: 'ₗ',
  m: 'ₘ',
  n: 'ₙ',
  o: 'ₒ',
  p: 'ₚ',
  r: 'ᵣ',
  s: 'ₛ',
  t: 'ₜ',
  u: 'ᵤ',
  v: 'ᵥ',
  x: 'ₓ',
};

const EXTENDED_SUPERSCRIPT_MAP: Record<string, string> = {
  ...SUPERSCRIPT_MAP,
  '/': '⁄',
  '*': '⁎',
};

export function toUnicodeSubscript(subscriptText: string): string | null {
  const clean = subscriptText.trim();
  if (!clean) return null;
  let out = '';
  for (const ch of clean) {
    if (ch === ' ') continue;
    const mapped = SUBSCRIPT_MAP[ch];
    if (!mapped) return null;
    out += mapped;
  }
  return out || null;
}

function toExpandedSuperscript(exponentText: string): string | null {
  const clean = exponentText.trim();
  if (!clean) return null;
  let out = '';
  for (const ch of clean) {
    if (ch === ' ') continue;
    const mapped = EXTENDED_SUPERSCRIPT_MAP[ch];
    if (!mapped) return null;
    out += mapped;
  }
  return out || null;
}

const ALLOWED_INLINE_MATH_WORDS = new Set([
  'sqrt',
  'sin',
  'cos',
  'tan',
  'cot',
  'sec',
  'csc',
  'arcsin',
  'arccos',
  'arctan',
  'sinh',
  'cosh',
  'tanh',
  'log',
  'ln',
  'lg',
  'exp',
  'lim',
  'max',
  'min',
  'sup',
  'inf',
  'det',
  'gcd',
  'lcm',
  'mod',
  'bmod',
  'pmod',
  'arg',
  'deg',
  'rad',
  'pi',
  'theta',
  'alpha',
  'beta',
  'gamma',
  'delta',
  'epsilon',
  'lambda',
  'mu',
  'sigma',
  'phi',
  'omega',
  'km',
  'cm',
  'mm',
  'kg',
  'mg',
  'ms',
  'hz',
  'khz',
  'mhz',
  'ghz',
  'mol',
  'atm',
  'dx',
  'dy',
  'dz',
  'dt',
  'fx',
  'gx',
  'nan',
  'if',
  'else',
]);

function isEscapedAt(str: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && str[i] === '\\'; i--) {
    backslashes += 1;
  }
  return backslashes % 2 === 1;
}

function isValidInlineMathDollarContent(rawInner: string, nextCharAfterClosingDollar: string): boolean {
  if (!rawInner || rawInner.includes('\n')) return false;
  // Currency pairs like "$10-$20" or "$10 to $20" have a digit immediately after the 2nd '$'
  if (/\d/.test(nextCharAfterClosingDollar)) return false;

  const trimmed = rawInner.trim();
  if (!trimmed) return false;

  const hasMathSyntax = /[\\^_{}=+*×÷·≈≤≥≠√π°∞<>/-]/.test(trimmed);
  if (rawInner !== trimmed && !hasMathSyntax) {
    return false;
  }

  // Strip explicit LaTeX \text{...}/\mathrm{...}/commands before checking for English prose words
  const probe = trimmed
    .replace(/\\(?:text|textbf|textit|textrm|mathrm|mathbf|operatorname)\{[^{}]*\}/g, ' ')
    .replace(/\\[A-Za-z]+/g, ' ')
    .replace(/[{}]/g, ' ');

  const words = probe.match(/\b[A-Za-z]{2,}\b/g) || [];
  for (const w of words) {
    if (!ALLOWED_INLINE_MATH_WORDS.has(w.toLowerCase())) {
      return false;
    }
  }

  return true;
}

function replaceInlineMathDollarSpans(input: string): string {
  if (!input.includes('$')) return input;
  let out = '';
  let i = 0;

  while (i < input.length) {
    if (input[i] === '$' && !isEscapedAt(input, i)) {
      const lineBreakIdx = input.indexOf('\n', i + 1);
      const searchEnd = lineBreakIdx === -1 ? input.length : lineBreakIdx;

      let closingIdx = -1;
      for (let j = i + 1; j < searchEnd; j++) {
        if (input[j] === '$' && !isEscapedAt(input, j)) {
          closingIdx = j;
          break;
        }
      }

      if (closingIdx !== -1) {
        const rawInner = input.slice(i + 1, closingIdx);
        const nextChar = input[closingIdx + 1] || '';
        if (isValidInlineMathDollarContent(rawInner, nextChar)) {
          out += cleanMathInner(rawInner);
          i = closingIdx + 1;
          continue;
        }
      }
    }

    out += input[i];
    i += 1;
  }

  return out;
}

function findMatchingBrace(str: string, openBraceIdx: number): number {
  let depth = 0;
  for (let i = openBraceIdx; i < str.length; i++) {
    const ch = str[i];
    if (ch === '\\') {
      i += 1;
      continue;
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function replaceTwoArgLatexCommand(
  input: string,
  commands: string[],
  formatter: (arg1: string, arg2: string) => string
): string {
  const pattern = new RegExp(`\\\\(?:${commands.join('|')})\\s*\\{`);
  let current = input;

  for (let pass = 0; pass < 8; pass++) {
    const match = pattern.exec(current);
    if (!match) break;

    const firstOpen = match.index + match[0].length - 1;
    const firstClose = findMatchingBrace(current, firstOpen);
    if (firstClose === -1) break;

    let secondOpen = firstClose + 1;
    while (secondOpen < current.length && /\s/.test(current[secondOpen])) {
      secondOpen += 1;
    }
    if (current[secondOpen] !== '{') break;

    const secondClose = findMatchingBrace(current, secondOpen);
    if (secondClose === -1) break;

    const arg1 = current.slice(firstOpen + 1, firstClose).trim();
    const arg2 = current.slice(secondOpen + 1, secondClose).trim();
    const replacement = formatter(arg1, arg2);
    current = `${current.slice(0, match.index)}${replacement}${current.slice(secondClose + 1)}`;
  }

  return current;
}

function replaceOneArgLatexCommand(
  input: string,
  commands: string[],
  formatter: (arg: string, optionalBracket?: string) => string
): string {
  const pattern = new RegExp(`\\\\(?:${commands.join('|')})(?:\\s*\\[([^\\]\\n]*)\\])?\\s*\\{`);
  let current = input;

  for (let pass = 0; pass < 10; pass++) {
    const match = pattern.exec(current);
    if (!match) break;

    const openBrace = match.index + match[0].length - 1;
    const closeBrace = findMatchingBrace(current, openBrace);
    if (closeBrace === -1) break;

    const arg = current.slice(openBrace + 1, closeBrace);
    const replacement = formatter(arg, match[1]);
    current = `${current.slice(0, match.index)}${replacement}${current.slice(closeBrace + 1)}`;
  }

  return current;
}

function isSimpleMathAtom(expr: string): boolean {
  return /^[A-Za-z0-9.π√₀₁₂₃₄₅₆₇₈₉⁰¹²³⁴⁵⁶⁷⁸⁹]+$/.test(expr.trim());
}

function cleanLatexCommands(text: string, inMathMode = false): string {
  const ESC_LBRACE = '\uE001';
  const ESC_RBRACE = '\uE002';

  let out = text
    // Preserve escaped set braces temporarily when inside math mode
    .replace(/\\\{/g, inMathMode ? ESC_LBRACE : '{')
    .replace(/\\\}/g, inMathMode ? ESC_RBRACE : '}')
    // Remove alignment/environment wrappers
    .replace(/\\begin\{(?:aligned|align\*?|equation\*?|gather\*?|split|cases|bmatrix|pmatrix|vmatrix|matrix|array)\}(?:\{[^{}]*\}|\[[^\[\]]*\])?/g, '')
    .replace(/\\end\{(?:aligned|align\*?|equation\*?|gather\*?|split|cases|bmatrix|pmatrix|vmatrix|matrix|array)\}/g, '');

  // LaTeX line breaks and alignment ampersands (before single-character backslash-space escapes)
  if (inMathMode) {
    out = out
      .replace(/\s*&\s*/g, ' ')
      .replace(/\\\\\s*/g, '\n');
  } else {
    out = out.replace(/\\\\(?=\s|$)/g, '\n');
  }

  out = out
    // Spacing and sizing directives
    .replace(/\\(?:left|right|big|Big|bigg|Bigg|bigl|bigr|Bigl|Bigr|biggl|biggr|displaystyle|textstyle|scriptstyle)\b/g, '')
    .replace(/\\(?:quad|qquad|,|;|:|!)\b/g, ' ')
    .replace(/\\[,;:! ]/g, ' ')
    // Escaped punctuation
    .replace(/\\%/g, '%')
    .replace(/\\\$/g, '$')
    .replace(/\\&/g, '&')
    .replace(/\\_/g, '_')
    // Degrees before superscript conversion
    .replace(/\^\s*\{\s*\\circ\s*\}/g, '°')
    .replace(/\^\s*\\circ\b/g, '°')
    .replace(/\\degree\b/g, '°');

  // Wrapper commands (handles nested braces cleanly)
  out = replaceOneArgLatexCommand(
    out,
    [
      'boxed',
      'text',
      'textbf',
      'textit',
      'textrm',
      'mathrm',
      'mathbf',
      'mathit',
      'mathcal',
      'mathsf',
      'mathtt',
      'operatorname',
      'boldsymbol',
      'underline',
      'cancel',
      'vec',
    ],
    (arg) => arg
  );

  out = replaceOneArgLatexCommand(out, ['overline', 'bar'], (arg) => {
    const clean = arg.trim();
    return /^[A-Za-z]$/.test(clean) ? `${clean}\u0304` : clean;
  });

  out = replaceOneArgLatexCommand(out, ['hat'], (arg) => {
    const clean = arg.trim();
    return /^[A-Za-z]$/.test(clean) ? `${clean}\u0302` : clean;
  });

  out = replaceOneArgLatexCommand(out, ['pmod'], (arg) => `(mod ${arg.trim()})`);

  out = replaceOneArgLatexCommand(out, ['mathbb'], (arg) => {
    const map: Record<string, string> = { R: 'ℝ', N: 'ℕ', Z: 'ℤ', Q: 'ℚ', C: 'ℂ' };
    return map[arg.trim()] || arg.trim();
  });

  out = replaceOneArgLatexCommand(out, ['sqrt'], (arg, rootDegree) => {
    const inner = arg.trim();
    const body = isSimpleMathAtom(inner) ? inner : `(${inner})`;
    if (rootDegree && rootDegree.trim()) {
      const sup = toExpandedSuperscript(rootDegree.trim()) || rootDegree.trim();
      return `${sup}√${body}`;
    }
    return `√${body}`;
  });

  out = replaceTwoArgLatexCommand(out, ['frac', 'dfrac', 'tfrac', 'cfrac'], (num, den) => {
    const cleanNum = isSimpleMathAtom(num) ? num : `(${num})`;
    const cleanDen = isSimpleMathAtom(den) ? den : `(${den})`;
    return `${cleanNum}/${cleanDen}`;
  });

  out = replaceTwoArgLatexCommand(out, ['binom'], (n, k) => `C(${n}, ${k})`);

  // Symbol replacements
  out = out
    .replace(/\\times\b/g, '×')
    .replace(/\\div\b/g, '÷')
    .replace(/\\cdot\b/g, '·')
    .replace(/\\ast\b/g, '×')
    .replace(/\\pm\b/g, '±')
    .replace(/\\mp\b/g, '∓')
    .replace(/\\approx\b/g, '≈')
    .replace(/\\simeq\b/g, '≃')
    .replace(/\\cong\b/g, '≅')
    .replace(/\\equiv\b/g, '≡')
    .replace(/\\propto\b/g, '∝')
    .replace(/\\sim\b/g, '~')
    .replace(/\\leq\b|\\le\b/g, '≤')
    .replace(/\\geq\b|\\ge\b/g, '≥')
    .replace(/\\neq\b|\\ne\b/g, '≠')
    .replace(/\\ll\b/g, '≪')
    .replace(/\\gg\b/g, '≫')
    .replace(/\\infty\b/g, '∞')
    .replace(/\\implies\b|\\Rightarrow\b/g, '⇒')
    .replace(/\\Leftarrow\b/g, '⇐')
    .replace(/\\iff\b|\\Leftrightarrow\b/g, '⇔')
    .replace(/\\longrightarrow\b|\\rightarrow\b|\\to\b/g, '→')
    .replace(/\\longleftarrow\b|\\leftarrow\b/g, '←')
    .replace(/\\leftrightarrow\b/g, '↔')
    .replace(/\\sum\b/g, '∑')
    .replace(/\\prod\b/g, '∏')
    .replace(/\\int\b/g, '∫')
    .replace(/\\partial\b/g, '∂')
    .replace(/\\nabla\b/g, '∇')
    .replace(/\\forall\b/g, '∀')
    .replace(/\\exists\b/g, '∃')
    .replace(/\\notin\b/g, '∉')
    .replace(/\\in\b/g, '∈')
    .replace(/\\subseteq\b/g, '⊆')
    .replace(/\\subset\b/g, '⊂')
    .replace(/\\supseteq\b/g, '⊇')
    .replace(/\\supset\b/g, '⊃')
    .replace(/\\cup\b/g, '∪')
    .replace(/\\cap\b/g, '∩')
    .replace(/\\(?:emptyset|varnothing)\b/g, '∅')
    .replace(/\\therefore\b/g, '∴')
    .replace(/\\because\b/g, '∵')
    .replace(/\\angle\b/g, '∠')
    .replace(/\\perp\b/g, '⊥')
    .replace(/\\parallel\b/g, '∥')
    .replace(/\\triangle\b/g, '△')
    .replace(/\\(?:dots|ldots|cdots)\b/g, '...')
    .replace(/\\langle\b/g, '⟨')
    .replace(/\\rangle\b/g, '⟩')
    .replace(/\\(?:lvert|rvert|mid)\b/g, '|')
    .replace(/\\circ\b/g, '°')
    // Greek letters
    .replace(/\\alpha\b/g, 'α')
    .replace(/\\beta\b/g, 'β')
    .replace(/\\gamma\b/g, 'γ')
    .replace(/\\delta\b/g, 'δ')
    .replace(/\\(?:varepsilon|epsilon)\b/g, 'ε')
    .replace(/\\zeta\b/g, 'ζ')
    .replace(/\\eta\b/g, 'η')
    .replace(/\\(?:vartheta|theta)\b/g, 'θ')
    .replace(/\\iota\b/g, 'ι')
    .replace(/\\kappa\b/g, 'κ')
    .replace(/\\lambda\b/g, 'λ')
    .replace(/\\mu\b/g, 'μ')
    .replace(/\\nu\b/g, 'ν')
    .replace(/\\xi\b/g, 'ξ')
    .replace(/\\(?:varpi|pi)\b/g, 'π')
    .replace(/\\rho\b/g, 'ρ')
    .replace(/\\(?:varsigma|sigma)\b/g, 'σ')
    .replace(/\\tau\b/g, 'τ')
    .replace(/\\upsilon\b/g, 'υ')
    .replace(/\\(?:varphi|phi)\b/g, 'φ')
    .replace(/\\chi\b/g, 'χ')
    .replace(/\\psi\b/g, 'ψ')
    .replace(/\\omega\b/g, 'ω')
    .replace(/\\Gamma\b/g, 'Γ')
    .replace(/\\Delta\b/g, 'Δ')
    .replace(/\\Theta\b/g, 'Θ')
    .replace(/\\Lambda\b/g, 'Λ')
    .replace(/\\Xi\b/g, 'Ξ')
    .replace(/\\Pi\b/g, 'Π')
    .replace(/\\Sigma\b/g, 'Σ')
    .replace(/\\Phi\b/g, 'Φ')
    .replace(/\\Psi\b/g, 'Ψ')
    .replace(/\\Omega\b/g, 'Ω')
    // Math function names (remove backslash)
    .replace(
      /\\(arcsin|arccos|arctan|sinh|cosh|tanh|sin|cos|tan|cot|sec|csc|log|ln|lg|exp|lim|max|min|sup|inf|det|gcd|lcm|pmod|bmod|mod|arg)\b/g,
      '$1'
    );

  // Convert exponents and subscripts before stripping remaining LaTeX grouping braces
  out = convertExponentsAndSubscripts(out, inMathMode);

  if (inMathMode) {
    out = out
      .replace(/[{}]/g, '')
      .replace(new RegExp(ESC_LBRACE, 'g'), '{')
      .replace(new RegExp(ESC_RBRACE, 'g'), '}');
  }

  return out;
}

function convertExponentsAndSubscripts(segment: string, inMathMode = false): string {
  let out = segment;

  // Subscripts: x_{12}, x_{n+1}
  out = out.replace(
    /([A-Za-z0-9)π])_\{([^{}\n]+)\}/g,
    (_full, base: string, sub: string) => {
      const converted = toUnicodeSubscript(sub);
      return converted ? `${base}${converted}` : `${base}_${sub}`;
    }
  );

  // Digit or single-char math subscripts (inside math mode allow single letters too; outside math only trailing digits so _italic_ stays intact)
  if (inMathMode) {
    out = out.replace(
      /([A-Za-z0-9)π])_([A-Za-z0-9]+)\b/g,
      (_full, base: string, sub: string) => {
        const converted = toUnicodeSubscript(sub);
        return converted ? `${base}${converted}` : `${base}_${sub}`;
      }
    );
  } else {
    out = out.replace(
      /([A-Za-z0-9)])_([0-9]+)(?![A-Za-z0-9_])/g,
      (_full, base: string, sub: string) => {
        const converted = toUnicodeSubscript(sub);
        return converted ? `${base}${converted}` : `${base}_${sub}`;
      }
    );
  }

  // Exponents: base^{exp}, base^(exp), base^exp (with optional spaces around ^ for clear math)
  out = out.replace(
    /([A-Za-z0-9)\]%π.])\s*\^\s*\{([^{}\n]+)\}/g,
    (_full, base: string, exp: string) => {
      const sup = toExpandedSuperscript(exp);
      return sup ? `${base}${sup}` : `${base}^${exp}`;
    }
  );

  out = out.replace(
    /([A-Za-z0-9)\]%π.])\s*\^\s*\(([^()\n]+)\)/g,
    (full, base: string, exp: string) => {
      const sup = toExpandedSuperscript(exp);
      if (sup) return `${base}${sup}`;
      return full;
    }
  );

  out = out.replace(
    /([A-Za-z0-9)\]%π.])\s*\^\s*([+-]?(?:\d+(?:\.\d+)?|[a-zA-Z]{1,3}))/g,
    (full, base: string, exp: string) => {
      const sup = toExpandedSuperscript(exp);
      return sup ? `${base}${sup}` : full;
    }
  );

  return out;
}

function cleanMathInner(inner: string): string {
  return cleanLatexCommands(inner.trim(), true)
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function replaceCaretsInPlainSegment(segment: string): string {
  // 1. Replace block & explicit LaTeX math delimiters first
  let out = segment
    .replace(/\$\$([\s\S]+?)\$\$/g, (_m, inner: string) => cleanMathInner(inner))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_m, inner: string) => cleanMathInner(inner))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_m, inner: string) => cleanMathInner(inner));

  // 2. Clean inline $...$ LaTeX delimiters while leaving currency ($10 to $20) intact
  out = replaceInlineMathDollarSpans(out);

  // 3. Remove any stray unpaired LaTeX delimiters (e.g. during streaming or malformed output)
  out = out
    .replace(/(?:^|\s)\$\$(?=\s|$|[\\A-Za-z0-9(])/gm, (m) => (m.startsWith(' ') || m.startsWith('\t') ? m[0] : ''))
    .replace(/\\(?:\(|\)|\[|\])/g, '');

  // 4. Clean standalone LaTeX commands, subscripts, and caret exponents in plain text
  out = cleanLatexCommands(out, false);

  return out;
}

/**
 * Formats mathematical expressions cleanly for human-readable Markdown output:
 * strips unwanted LaTeX delimiters ($...$, $$...$$, \(...\), \[...\]) and LaTeX commands,
 * and converts caret exponents (e.g. 2^2, 10^-3, x^{2}) into Unicode superscripts (2², 10⁻³, x²)
 * while keeping fenced code blocks, inline code spans, URLs, and currency prices untouched.
 */
export function formatReadableMathMarkdown(markdown: string): string {
  if (
    !markdown ||
    (!markdown.includes('^') &&
      !markdown.includes('$') &&
      !markdown.includes('\\') &&
      !/_[{0-9]/.test(markdown))
  ) {
    return markdown;
  }

  // Split by fenced code blocks, inline code spans, and http/https URLs so we never alter code or links
  const tokenRegex = /(```[\s\S]*?```|`[^`\n]+`|https?:\/\/[^\s)<>]+)/g;
  const parts = markdown.split(tokenRegex);

  return parts
    .map((part, idx) => {
      if (!part) return part;
      // Odd indices are matched code blocks / inline code / URLs
      if (idx % 2 === 1) return part;
      return replaceCaretsInPlainSegment(part);
    })
    .join('');
}

/**
 * Formats plain-text (non-Markdown) outputs such as live voice transcripts by stripping
 * raw LaTeX/caret signs and raw Markdown emphasis/heading tokens.
 */
export function formatPlainReadableText(text: string): string {
  const mathCleaned = formatReadableMathMarkdown(text);
  if (!mathCleaned) return mathCleaned;
  return mathCleaned
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|$|[.,!?;:])/g, '$1$2')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/`([^`\n]+)`/g, '$1');
}
