// Safe arithmetic expressions for dimensions and user parameters. No eval().
// Supports: numbers, + - * / ^ %, parentheses, unary ±, parameter names, constants (pi),
// functions (sqrt abs min max round floor ceil sin cos tan asin acos atan — angles in degrees),
// and unit suffixes (mm, cm, m, in or ", ft) which convert to millimetres.

const FUNCS = {
  sqrt: Math.sqrt, abs: Math.abs, min: Math.min, max: Math.max, round: Math.round, floor: Math.floor, ceil: Math.ceil,
  sin: (d) => Math.sin((d * Math.PI) / 180), cos: (d) => Math.cos((d * Math.PI) / 180), tan: (d) => Math.tan((d * Math.PI) / 180),
  asin: (x) => (Math.asin(x) * 180) / Math.PI, acos: (x) => (Math.acos(x) * 180) / Math.PI, atan: (x) => (Math.atan(x) * 180) / Math.PI,
};
const CONSTS = { pi: Math.PI, PI: Math.PI };
const UNITS = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 };

export const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const isReservedName = (n) => n in FUNCS || n in CONSTS || n in UNITS;

export class ExprError extends Error {}

// Evaluate `src` with variables from `scope` (name → number). Throws ExprError.
export function evaluate(src, scope = {}) {
  if (typeof src === 'number') { if (!Number.isFinite(src)) throw new ExprError('Not a number'); return src; }
  const s = String(src).trim().replace(/(\d),(\d)/g, '$1.$2');
  if (!s) throw new ExprError('Empty value');
  let i = 0;
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const peek = () => (ws(), s[i]);
  const ident = () => { const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i)); if (m) i += m[0].length; return m && m[0]; };
  function unit(v) {
    ws();
    if (s[i] === '"') { i++; return v * 25.4; }
    const m = /^(mm|cm|m|in|ft)\b/.exec(s.slice(i));
    if (m && !(m[1] in scope)) { i += m[1].length; return v * UNITS[m[1]]; }
    return v;
  }
  function primary() {
    const c = peek();
    if (c === '(') { i++; const v = sum(); if (peek() !== ')') throw new ExprError('Missing )'); i++; return unit(v); }
    if (c === '-') { i++; return -power(); }
    if (c === '+') { i++; return power(); }
    const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));
    if (m) { i += m[0].length; return unit(parseFloat(m[0])); }
    const name = ident();
    if (!name) throw new ExprError(i < s.length ? `Unexpected "${s[i]}"` : 'Incomplete expression');
    if (peek() === '(' && FUNCS[name]) {
      i++;
      const args = [];
      if (peek() !== ')') { args.push(sum()); while (peek() === ',') { i++; args.push(sum()); } }
      if (peek() !== ')') throw new ExprError('Missing )');
      i++;
      return unit(FUNCS[name](...args));
    }
    if (Object.prototype.hasOwnProperty.call(scope, name)) return unit(scope[name]);
    if (name in CONSTS) return unit(CONSTS[name]);
    throw new ExprError(`Unknown parameter "${name}"`);
  }
  function power() { let v = primary(); if (peek() === '^') { i++; v = Math.pow(v, power()); } return v; }
  function product() {
    let v = power();
    for (;;) {
      const c = peek();
      if (c === '*') { i++; v *= power(); } else if (c === '/') { i++; v /= power(); } else if (c === '%') { i++; v %= power(); } else return v;
    }
  }
  function sum() {
    let v = product();
    for (;;) { const c = peek(); if (c === '+') { i++; v += product(); } else if (c === '-') { i++; v -= product(); } else return v; }
  }
  const v = sum();
  ws();
  if (i !== s.length) throw new ExprError(`Unexpected "${s[i]}"`);
  if (!Number.isFinite(v)) throw new ExprError('Result is not a finite number');
  return v;
}

// true when the expression is a plain number (no names, no maths) — such values are stored as numbers
export const isPlainNumber = (src) => /^\s*[-+]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i.test(String(src));

export function tryEvaluate(src, scope) {
  try { return { value: evaluate(src, scope) }; } catch (e) { return { error: e.message }; }
}

// Resolve user parameters in order; each may use the ones above it.
// params: [{name, expr, comment}] → {scope, errors: {name: message}}
export function resolveParams(params) {
  const scope = {}, errors = {};
  for (const p of params || []) {
    if (!p || !p.name) continue;
    if (!NAME_RE.test(p.name)) { errors[p.name] = 'Names use letters, digits and _ and start with a letter'; continue; }
    if (isReservedName(p.name)) { errors[p.name] = `"${p.name}" is reserved`; continue; }
    try { scope[p.name] = evaluate(p.expr, scope); } catch (e) { errors[p.name] = e.message; }
  }
  return { scope, errors };
}
