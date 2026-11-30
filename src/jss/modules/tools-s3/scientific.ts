// @ts-nocheck
/**
 * Tools §AG Stream 3 — scientific calculator parser (#28).
 *
 * A real recursive-descent parser. NEVER eval() — arbitrary code can
 * never execute here: the tokenizer only accepts numbers, operators,
 * parentheses, named functions and the constants pi / e. Anything else
 * is a parse error, reported honestly.
 *
 * Operators: + - * / % ^ (right-associative), unary minus, postfix !
 * (factorial, integers 0..170). Functions: sqrt, sin, cos, tan, asin,
 * acos, atan, log (base 10), ln, abs, exp. Trigonometry is in DEGREES
 * (what a pocket calculator shows) — documented in the panel + doc.
 * Constants: pi, e.
 */

export class ScientificParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ScientificParseError';
  }
}

type Token =
  | { type: 'number'; value: number }
  | { type: 'op'; value: string }
  | { type: 'lparen' }
  | { type: 'rparen' }
  | { type: 'name'; value: string };

function tokenize(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  const s = input.trim();
  if (!s) throw new ScientificParseError('Empty expression.');
  if (s.length > 500) throw new ScientificParseError('Expression is too long (max 500 characters).');
  while (i < s.length) {
    const ch = s[i];
    if (ch === ' ' || ch === '\t') {
      i += 1;
      continue;
    }
    if ((ch >= '0' && ch <= '9') || ch === '.') {
      let num = '';
      let dots = 0;
      while (i < s.length && ((s[i] >= '0' && s[i] <= '9') || s[i] === '.')) {
        if (s[i] === '.') dots += 1;
        num += s[i];
        i += 1;
      }
      if (dots > 1 || num === '.' || num === '') {
        throw new ScientificParseError(`Invalid number "${num}".`);
      }
      const value = Number(num);
      if (!Number.isFinite(value)) throw new ScientificParseError(`Invalid number "${num}".`);
      tokens.push({ type: 'number', value });
      continue;
    }
    if ((ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z')) {
      let name = '';
      while (i < s.length && /[a-zA-Z]/.test(s[i])) {
        name += s[i];
        i += 1;
      }
      tokens.push({ type: 'name', value: name.toLowerCase() });
      continue;
    }
    if ('+-*/%^!'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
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
    throw new ScientificParseError(`Unexpected character "${ch}".`);
  }
  return tokens;
}

const FUNCTIONS: Record<string, (x: number) => number> = {
  sqrt: (x) => {
    if (x < 0) throw new ScientificParseError('sqrt of a negative number.');
    return Math.sqrt(x);
  },
  sin: (x) => Math.sin((x * Math.PI) / 180),
  cos: (x) => Math.cos((x * Math.PI) / 180),
  tan: (x) => Math.tan((x * Math.PI) / 180),
  asin: (x) => {
    if (x < -1 || x > 1) throw new ScientificParseError('asin needs a value between -1 and 1.');
    return (Math.asin(x) * 180) / Math.PI;
  },
  acos: (x) => {
    if (x < -1 || x > 1) throw new ScientificParseError('acos needs a value between -1 and 1.');
    return (Math.acos(x) * 180) / Math.PI;
  },
  atan: (x) => (Math.atan(x) * 180) / Math.PI,
  log: (x) => {
    if (x <= 0) throw new ScientificParseError('log needs a positive number.');
    return Math.log10(x);
  },
  ln: (x) => {
    if (x <= 0) throw new ScientificParseError('ln needs a positive number.');
    return Math.log(x);
  },
  abs: (x) => Math.abs(x),
  exp: (x) => Math.exp(x),
};

const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

function factorial(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > 170) {
    throw new ScientificParseError('Factorial needs a whole number from 0 to 170.');
  }
  let out = 1;
  for (let i = 2; i <= n; i += 1) out *= i;
  return out;
}

class Parser {
  private pos = 0;
  constructor(private readonly tokens: Token[]) {}

  parse(): number {
    const value = this.parseAddSub();
    if (this.pos < this.tokens.length) {
      throw new ScientificParseError('Unexpected input after the expression.');
    }
    if (!Number.isFinite(value)) throw new ScientificParseError('Result is not a finite number.');
    return value;
  }

  private peek(): Token | undefined {
    return this.tokens[this.pos];
  }

  private next(): Token | undefined {
    return this.tokens[this.pos++];
  }

  private parseAddSub(): number {
    let left = this.parseMulDiv();
    for (;;) {
      const t = this.peek();
      if (t?.type === 'op' && (t.value === '+' || t.value === '-')) {
        this.next();
        const right = this.parseMulDiv();
        left = t.value === '+' ? left + right : left - right;
      } else return left;
    }
  }

  private parseMulDiv(): number {
    let left = this.parseUnary();
    for (;;) {
      const t = this.peek();
      if (t?.type === 'op' && (t.value === '*' || t.value === '/' || t.value === '%')) {
        this.next();
        const right = this.parseUnary();
        if (t.value === '*') left *= right;
        else if (t.value === '/') {
          if (right === 0) throw new ScientificParseError('Division by zero.');
          left /= right;
        } else {
          if (right === 0) throw new ScientificParseError('Modulo by zero.');
          left %= right;
        }
      } else return left;
    }
  }

  private parseUnary(): number {
    const t = this.peek();
    if (t?.type === 'op' && t.value === '-') {
      this.next();
      return -this.parseUnary();
    }
    if (t?.type === 'op' && t.value === '+') {
      this.next();
      return this.parseUnary();
    }
    return this.parsePower();
  }

  private parsePower(): number {
    const base = this.parsePostfix();
    const t = this.peek();
    if (t?.type === 'op' && t.value === '^') {
      this.next();
      // Right-associative: 2^3^2 = 2^(3^2).
      const exponent = this.parseUnary();
      const value = base ** exponent;
      if (!Number.isFinite(value)) throw new ScientificParseError('Result is not a finite number.');
      return value;
    }
    return base;
  }

  private parsePostfix(): number {
    let value = this.parsePrimary();
    for (;;) {
      const t = this.peek();
      if (t?.type === 'op' && t.value === '!') {
        this.next();
        value = factorial(value);
      } else return value;
    }
  }

  private parsePrimary(): number {
    const t = this.next();
    if (!t) throw new ScientificParseError('Unexpected end of expression.');
    if (t.type === 'number') return t.value;
    if (t.type === 'lparen') {
      const value = this.parseAddSub();
      const close = this.next();
      if (!close || close.type !== 'rparen') throw new ScientificParseError('Missing closing parenthesis.');
      return value;
    }
    if (t.type === 'name') {
      const name = t.value;
      if (Object.prototype.hasOwnProperty.call(CONSTANTS, name)) return CONSTANTS[name];
      const fn = FUNCTIONS[name];
      if (!fn) throw new ScientificParseError(`Unknown function or constant "${name}".`);
      const open = this.next();
      if (!open || open.type !== 'lparen') {
        throw new ScientificParseError(`Function "${name}" needs parentheses, e.g. ${name}(30).`);
      }
      const arg = this.parseAddSub();
      const close = this.next();
      if (!close || close.type !== 'rparen') throw new ScientificParseError('Missing closing parenthesis.');
      return fn(arg);
    }
    throw new ScientificParseError('Unexpected token in expression.');
  }
}

/** Evaluate a maths expression. Throws ScientificParseError on bad input. Never eval(). */
export function evaluateScientific(expression: string): number {
  if (typeof expression !== 'string') throw new ScientificParseError('Expression must be text.');
  const value = new Parser(tokenize(expression)).parse();
  // Trim float noise the way a pocket calculator does (12 significant digits).
  return Number(value.toPrecision(12));
}

export const SCIENTIFIC_HELP =
  'Supports + - * / % ^ ( ) ! sqrt sin cos tan asin acos atan log ln abs exp pi e. Trigonometry in degrees.';
