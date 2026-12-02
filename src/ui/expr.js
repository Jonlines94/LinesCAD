// Tiny safe arithmetic evaluator for dimension fields: numbers, + - * / ^, parentheses,
// unary minus, and "in" suffix (inches → mm). No eval(). Returns NaN when invalid.
export function evalExpr(src) {
  if (typeof src === 'number') return src;
  const s = String(src).trim().replace(/,/g, '.').replace(/mm\b/gi, '');
  if (!s) return NaN;
  let i = 0;
  const peek = () => s[i];
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  function primary() {
    ws();
    if (peek() === '(') { i++; const v = sum(); ws(); if (peek() !== ')') throw 0; i++; return v; }
    if (peek() === '-') { i++; return -primary(); }
    if (peek() === '+') { i++; return primary(); }
    const m = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/i.exec(s.slice(i));
    if (!m) throw 0;
    i += m[0].length;
    let v = parseFloat(m[0]);
    ws();
    if (/^in\b/i.test(s.slice(i))) { i += 2; v *= 25.4; }
    else if (s[i] === '"') { i++; v *= 25.4; }
    return v;
  }
  function power() { let v = primary(); ws(); if (peek() === '^') { i++; v = Math.pow(v, power()); } return v; }
  function product() {
    let v = power();
    for (;;) { ws(); const c = peek(); if (c === '*') { i++; v *= power(); } else if (c === '/') { i++; v /= power(); } else return v; }
  }
  function sum() {
    let v = product();
    for (;;) { ws(); const c = peek(); if (c === '+') { i++; v += product(); } else if (c === '-') { i++; v -= product(); } else return v; }
  }
  try {
    const v = sum(); ws();
    return i === s.length && Number.isFinite(v) ? v : NaN;
  } catch { return NaN; }
}

export const fmt = (v, d = 2) => {
  if (!Number.isFinite(v)) return '';
  const r = Math.round(v * 10 ** d) / 10 ** d;
  return String(Object.is(r, -0) ? 0 : r);
};
