/* Многочлены для фрактала Ньютона: разбор записи, поиск корней и печать формулы.
   Понимает z (или x), мнимую единицу i, + − * / ^, скобки и неявное умножение:
   z^3 - 2z + 2, (z-1)(z+1), 2z^2 + (1+i)z - 3, z^4 + i.
   Степень не выше MAX_DEG — столько корней умеет рисовать шейдер. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.NewtonPoly = factory();
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const MAX_DEG = 8;
  const ZERO = 5e-12;

  function PolyError(message) {
    this.name = "PolyError";
    this.message = message;
    if (Error.captureStackTrace) Error.captureStackTrace(this, PolyError);
  }
  PolyError.prototype = Object.create(Error.prototype);
  PolyError.prototype.constructor = PolyError;

  // ---------- комплексная арифметика ----------
  const cAdd = (a, b) => [a[0] + b[0], a[1] + b[1]];
  const cSub = (a, b) => [a[0] - b[0], a[1] - b[1]];
  const cMul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
  const cDiv = (a, b) => {
    const q = b[0] * b[0] + b[1] * b[1];
    return [(a[0] * b[0] + a[1] * b[1]) / q, (a[1] * b[0] - a[0] * b[1]) / q];
  };
  const cAbs = a => Math.hypot(a[0], a[1]);

  // ---------- запись многочлена ----------
  const SUP_DIGITS = "⁰¹²³⁴⁵⁶⁷⁸⁹";

  // Приводим типографские знаки к обычным и разворачиваем надстрочные цифры: z³ → z^3.
  function normalize(src) {
    return String(src)
      .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, run => "^" + [...run].map(ch => SUP_DIGITS.indexOf(ch)).join(""))
      .replace(/\*\*/g, "^")
      .replace(/[−–—]/g, "-")
      .replace(/[·×⋅]/g, "*")
      .replace(/÷/g, "/")
      .replace(/,/g, ".");
  }

  function tokenize(src) {
    const tokens = [];
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (/\s/.test(ch)) { i++; continue; }
      if (/[0-9.]/.test(ch)) {
        const m = /^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(src.slice(i));
        if (!m) throw new PolyError("Не понимаю число: проверьте запись коэффициента.");
        const value = Number(m[0]);
        if (!Number.isFinite(value)) throw new PolyError("Слишком большое число в записи многочлена.");
        tokens.push({ type: "num", value: value, text: m[0] });
        i += m[0].length;
        continue;
      }
      if (/[a-zа-яё]/i.test(ch)) {
        tokens.push({ type: "id", value: ch.toLowerCase(), text: ch });
        i++;
        continue;
      }
      if ("+-*/^()".includes(ch)) { tokens.push({ type: ch, text: ch }); i++; continue; }
      throw new PolyError(`Непонятный символ «${ch}».`);
    }
    return tokens;
  }

  // Многочлен — массив коэффициентов [c₀, c₁, …, cₙ], каждый коэффициент комплексный [Re, Im].
  function polyAdd(a, b) {
    const n = Math.max(a.length, b.length), out = new Array(n);
    for (let i = 0; i < n; i++) out[i] = cAdd(a[i] || [0, 0], b[i] || [0, 0]);
    return out;
  }
  const polyNeg = a => a.map(c => [-c[0], -c[1]]);
  const polySub = (a, b) => polyAdd(a, polyNeg(b));

  function polyMul(a, b) {
    const deg = a.length + b.length - 2;
    if (deg > MAX_DEG) throw new PolyError(`Степень получилась ${deg}, а максимум — ${MAX_DEG}.`);
    const out = Array.from({ length: a.length + b.length - 1 }, () => [0, 0]);
    for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) {
      const m = cMul(a[i], b[j]);
      out[i + j][0] += m[0]; out[i + j][1] += m[1];
    }
    return out;
  }

  function polyDiv(a, b) {
    if (b.length > 1) throw new PolyError("Делить на выражение с z нельзя: нужен многочлен.");
    const d = b[0], q = d[0] * d[0] + d[1] * d[1];
    if (!(q > 1e-30)) throw new PolyError("Деление на ноль.");
    return a.map(c => cDiv(c, d));
  }

  function polyPow(base, e) {
    if (!Number.isInteger(e) || e < 0) throw new PolyError("Степень должна быть целым неотрицательным числом.");
    const d = base.length - 1;
    if (d > 0 && d * e > MAX_DEG) throw new PolyError(`Степень получилась ${d * e}, а максимум — ${MAX_DEG}.`);
    if (e > 1024) throw new PolyError("Слишком большая степень.");
    let result = [[1, 0]], b = base, k = e;
    while (k > 0) {
      if (k & 1) result = polyMul(result, b);
      k >>= 1;
      if (k) b = polyMul(b, b);
    }
    return result;
  }

  // Убираем нулевые старшие коэффициенты и численный «мусор» вроде 1e-17.
  function trim(p) {
    let max = 0;
    for (const c of p) {
      if (!Number.isFinite(c[0]) || !Number.isFinite(c[1])) throw new PolyError("Коэффициенты получились слишком большими — уменьшите числа.");
      max = Math.max(max, cAbs(c));
    }
    const eps = 1e-12 * Math.max(1, max);
    let n = p.length - 1;
    while (n > 0 && cAbs(p[n]) <= eps) n--;
    const out = [];
    for (let i = 0; i <= n; i++) {
      out.push([Math.abs(p[i][0]) <= eps ? 0 : p[i][0], Math.abs(p[i][1]) <= eps ? 0 : p[i][1]]);
    }
    return out;
  }

  function parse(src) {
    const text = String(src == null ? "" : src).trim();
    if (!text) throw new PolyError("Введите многочлен, например z^3 - 1.");
    let prepared = text.replace(/^\s*p\s*\(\s*z\s*\)\s*=\s*/i, "");
    if (!prepared) throw new PolyError("Введите многочлен, например z^3 - 1.");
    const eq = prepared.indexOf("=");
    if (eq >= 0) {
      if (prepared.slice(eq + 1).trim() !== "0") throw new PolyError("Введите левую часть уравнения p(z) = 0 — без знака «=».");
      prepared = prepared.slice(0, eq).trim();
      if (!prepared) throw new PolyError("Введите многочлен, например z^3 - 1.");
    }
    const tokens = tokenize(normalize(prepared));
    let pos = 0;
    const peek = () => tokens[pos];
    const eat = type => { if (peek() && peek().type === type) { pos++; return true; } return false; };
    const startsValue = t => !!t && (t.type === "num" || t.type === "id" || t.type === "(");

    function parseExpr() {
      let v = parseTerm();
      while (peek() && (peek().type === "+" || peek().type === "-")) {
        const op = peek().type; pos++;
        v = op === "+" ? polyAdd(v, parseTerm()) : polySub(v, parseTerm());
      }
      return v;
    }
    function parseTerm() {
      let v = parseUnary();
      for (;;) {
        const t = peek();
        if (!t) break;
        if (t.type === "*" || t.type === "/") {
          pos++;
          const rhs = parseUnary();
          v = t.type === "*" ? polyMul(v, rhs) : polyDiv(v, rhs);
          continue;
        }
        if (startsValue(t)) { v = polyMul(v, parseUnary()); continue; }
        break;
      }
      return v;
    }
    function parseUnary() {
      if (eat("+")) return parseUnary();
      if (eat("-")) return polyNeg(parseUnary());
      return parsePower();
    }
    function parsePower() {
      let v = parsePrimary();
      if (peek() && peek().type === "^") {
        pos++;
        let negative = false;
        if (eat("+")) { /* явный плюс */ }
        else if (eat("-")) negative = true;
        const t = peek();
        if (!t || t.type !== "num" || !Number.isInteger(t.value)) throw new PolyError("После ^ нужно целое число, например z^3.");
        pos++;
        const e = negative ? -t.value : t.value;
        if (e < 0) throw new PolyError("Степень должна быть неотрицательной.");
        v = polyPow(v, e);
      }
      return v;
    }
    function parsePrimary() {
      if (eat("(")) {
        const v = parseExpr();
        if (!eat(")")) throw new PolyError("Не хватает закрывающей скобки.");
        return v;
      }
      const t = peek();
      if (!t) throw new PolyError("Выражение закончилось слишком рано.");
      if (t.type === "num") { pos++; return [[t.value, 0]]; }
      if (t.type === "id") {
        pos++;
        if (t.value === "z" || t.value === "x") return [[0, 0], [1, 0]];
        if (t.value === "i") return [[0, 1]];
        throw new PolyError(`Неизвестное обозначение «${t.text}». Переменная — z, мнимая единица — i.`);
      }
      throw new PolyError(`Здесь ожидалось число, z или скобка, а встретилось «${t.text}».`);
    }

    let coeffs = parseExpr();
    if (pos < tokens.length) throw new PolyError(`Лишний символ «${tokens[pos].text}».`);
    coeffs = trim(coeffs);
    if (coeffs.length < 2) throw new PolyError("Нужен многочлен степени хотя бы 1: например, z^2 - 1.");
    return { coeffs: coeffs, degree: coeffs.length - 1, text: text };
  }

  // ---------- корни ----------
  function evalPoly(c, z) {
    let p = [0, 0];
    for (let k = c.length - 1; k >= 0; k--) p = cAdd(cMul(p, z), c[k]);
    return p;
  }

  function evalDeriv(c, z) {
    let p = [0, 0], dp = [0, 0];
    for (let k = c.length - 1; k >= 0; k--) {
      dp = cAdd(cMul(dp, z), p);
      p = cAdd(cMul(p, z), c[k]);
    }
    return dp;
  }

  // Корни многочлена методом Дуранда — Кернера (он же Вейерштрасс).
  // Для кратных корней сходимость линейная, поэтому в конце добавляем шаги Ньютона.
  function findRoots(coeffs) {
    const n = coeffs.length - 1;
    if (n < 1) return [];
    const lead = coeffs[n];
    const inv = cDiv([1, 0], lead);
    const monic = coeffs.map(c => cMul(c, inv));

    let bound = 0;
    for (let k = 0; k < n; k++) bound = Math.max(bound, cAbs(monic[k]));
    const R = Math.max(1, 1 + bound);
    const scale = Math.max(1, R);
    const tol = 1e-13 * scale;

    const z = [];
    let seed = [0.4, 0.9], s = [1, 0];
    for (let k = 0; k < n; k++) {
      z.push([s[0] * R * 0.75, s[1] * R * 0.75]);
      s = cMul(s, seed);
    }

    const maxIter = 2500;
    for (let it = 0; it < maxIter; it++) {
      let maxDelta = 0;
      for (let i = 0; i < n; i++) {
        const p = evalPoly(monic, z[i]);
        let den = [1, 0];
        for (let j = 0; j < n; j++) if (j !== i) den = cMul(den, cSub(z[i], z[j]));
        if (cAbs(den) < 1e-30) { z[i][0] += 1e-9 * scale; continue; }
        const d = cDiv(p, den);
        if (!Number.isFinite(d[0]) || !Number.isFinite(d[1])) throw new PolyError("Не удалось найти корни: попробуйте другие коэффициенты.");
        z[i] = cSub(z[i], d);
        maxDelta = Math.max(maxDelta, cAbs(d));
      }
      if (maxDelta <= tol) break;
    }

    // Шаги Ньютона доводят корни до предела точности и «схлопывают» кратные.
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < 40; k++) {
        const p = evalPoly(monic, z[i]), dp = evalDeriv(monic, z[i]);
        if (cAbs(dp) < 1e-30) break;
        const d = cDiv(p, dp);
        if (!Number.isFinite(d[0]) || !Number.isFinite(d[1])) break;
        z[i] = cSub(z[i], d);
        if (cAbs(d) <= tol * 0.01) break;
      }
    }

    // Кратные корни Дуранд — Кернер находит «россыпью» из нескольких близких точек.
    // Стягиваем такую группу в один корень, уточняя его методом Ньютона с кратностью.
    // Порог считаем от самих корней, а не от границы Коши: иначе у многочлена
    // с большими коэффициентами в одну группу попадут разные корни.
    const rootScale = Math.max(1, ...z.map(cAbs));
    const groupTol = 1e-6 * rootScale;
    const used = new Array(n).fill(false);
    for (let i = 0; i < n; i++) {
      if (used[i]) continue;
      const cluster = [i];
      used[i] = true;
      for (let j = i + 1; j < n; j++) {
        if (!used[j] && cAbs(cSub(z[i], z[j])) < groupTol) { cluster.push(j); used[j] = true; }
      }
      if (cluster.length < 2) continue;
      let center = [0, 0];
      for (const k of cluster) center = cAdd(center, z[k]);
      center = [center[0] / cluster.length, center[1] / cluster.length];
      const mult = cluster.length;
      for (let it = 0; it < 60; it++) {
        const p = evalPoly(monic, center), dp = evalDeriv(monic, center);
        if (cAbs(dp) < 1e-30) break;
        const d = cMul([mult, 0], cDiv(p, dp));
        if (!Number.isFinite(d[0]) || !Number.isFinite(d[1])) break;
        center = cSub(center, d);
        if (cAbs(d) <= 1e-15 * rootScale) break;
      }
      // Принимаем уточнение, только если в центре действительно почти ноль:
      // иначе это были просто два разных, но близких корня.
      if (cAbs(evalPoly(monic, center)) <= 1e-8 * Math.pow(rootScale, n)) {
        for (const k of cluster) z[k] = center.slice();
      }
    }

    for (const r of z) {
      if (!Number.isFinite(r[0]) || !Number.isFinite(r[1])) throw new PolyError("Не удалось найти корни: попробуйте другие коэффициенты.");
    }
    return z;
  }

  // Коэффициенты многочлена с заданным старшим коэффициентом и корнями: lead·∏(z − r).
  function fromRoots(rootList, lead) {
    let c = [[1, 0]];
    for (const r of rootList) {
      const next = Array.from({ length: c.length + 1 }, () => [0, 0]);
      for (let i = 0; i < c.length; i++) {
        next[i + 1] = cAdd(next[i + 1], c[i]);
        next[i] = cAdd(next[i], cMul(c[i], [-r[0], -r[1]]));
      }
      c = next;
    }
    const k = lead || [1, 0];
    return trim(c.map(v => cMul(v, k)));
  }

  // ---------- кратные корни ----------
  // Если корни нашлись «кучкой», многочлен, скорее всего, имеет кратный корень.
  // Отделяем квадратную часть через НОД(p, p′) и считаем кратности делением на (z − r).
  function maxAbsCoeff(p) {
    let m = 0;
    for (const c of p) m = Math.max(m, cAbs(c));
    return m;
  }

  function normalizeScale(p) {
    const m = maxAbsCoeff(p);
    return m > 0 ? p.map(c => [c[0] / m, c[1] / m]) : [[0, 0]];
  }

  function trimAbs(p, eps) {
    let n = p.length - 1;
    while (n > 0 && cAbs(p[n]) <= eps) n--;
    const out = [];
    for (let i = 0; i <= n; i++) {
      out.push([Math.abs(p[i][0]) <= eps ? 0 : p[i][0], Math.abs(p[i][1]) <= eps ? 0 : p[i][1]]);
    }
    return out;
  }

  // Деление с остатком; eps — абсолютный порог, ниже которого коэффициент считается нулём.
  function divRem(a, b, eps) {
    const db = b.length - 1;
    if (db < 0) throw new PolyError("Внутренняя ошибка: деление на нулевой многочлен.");
    const r = a.map(c => c.slice());
    const q = Array.from({ length: Math.max(1, a.length - db) }, () => [0, 0]);
    const lead = b[db];
    for (let k = r.length - 1; k >= db; k--) {
      if (cAbs(r[k]) <= eps) { r[k][0] = 0; r[k][1] = 0; continue; }
      const coef = cDiv(r[k], lead);
      q[k - db] = coef;
      for (let j = 0; j <= db; j++) {
        const m = cMul(coef, b[j]);
        r[k - db + j] = [r[k - db + j][0] - m[0], r[k - db + j][1] - m[1]];
      }
    }
    return { q: trimAbs(q, eps), r: trimAbs(r, eps) };
  }

  function derivative(p) {
    const out = [];
    for (let k = 1; k < p.length; k++) out.push([p[k][0] * k, p[k][1] * k]);
    return out.length ? out : [[0, 0]];
  }

  function polyGcd(a, b) {
    let x = normalizeScale(a), y = normalizeScale(b);
    for (let guard = 0; guard < 20 && y.length > 1; guard++) {
      const { r } = divRem(x, y, 1e-10);
      if (maxAbsCoeff(r) <= 1e-9) return y;
      x = y;
      y = normalizeScale(r);
    }
    return y.length > 1 ? y : [[1, 0]];
  }

  function multiplicityAt(p, r, max) {
    let cur = p.slice(), m = 0;
    const factor = [[-r[0], -r[1]], [1, 0]];
    for (let k = 0; k < max; k++) {
      const { q, r: rem } = divRem(cur, factor, 0);
      const residue = rem[0] || [0, 0];
      if (cAbs(residue) > 1e-6 * Math.max(1, maxAbsCoeff(cur))) break;
      cur = q;
      m++;
    }
    return Math.max(1, Math.min(max, m));
  }

  function sortRoots(z) {
    if (z.length < 2) return z;
    let cx = 0, cy = 0;
    for (const r of z) { cx += r[0]; cy += r[1]; }
    cx /= z.length; cy /= z.length;
    const angle = r => {
      let a = Math.atan2(r[1] - cy, r[0] - cx);
      if (a < 0) a += 2 * Math.PI;
      // Центр масс считается приближённо, поэтому корень на положительной
      // вещественной оси может получить угол 2π вместо 0 — возвращаем его в начало.
      if (a > 2 * Math.PI - 1e-9) a = 0;
      return a;
    };
    return z.sort((a, b) => angle(a) - angle(b));
  }

  function roots(coeffs) {
    const n = coeffs.length - 1;
    if (n < 1) return [];
    const approx = findRoots(coeffs);
    if (n > 1) {
      let rootScale = 1, minDist = Infinity;
      for (const r of approx) rootScale = Math.max(rootScale, cAbs(r));
      for (let i = 0; i < approx.length; i++) for (let j = i + 1; j < approx.length; j++) {
        minDist = Math.min(minDist, cAbs(cSub(approx[i], approx[j])));
      }
      // Если корни стоят заметно кучнее общего масштаба — проверяем кратность.
      if (minDist < 0.05 * rootScale) {
        try {
          const g = polyGcd(coeffs, derivative(coeffs));
          if (g.length > 1) {
            const sf = divRem(coeffs, g, 1e-12 * Math.max(1, maxAbsCoeff(coeffs))).q;
            const distinct = findRoots(sf);
            const out = [];
            for (const r of distinct) {
              const m = multiplicityAt(coeffs, r, n);
              for (let k = 0; k < m; k++) out.push(r.slice());
            }
            if (out.length === n) return sortRoots(out);
          }
        } catch (e) { /* если НОД не удался, остаются обычные корни */ }
      }
    }
    return sortRoots(approx);
  }

  // ---------- печать ----------
  function fmtNumber(v, digits) {
    if (!Number.isFinite(v)) return String(v);
    const a = Math.abs(v);
    if (a < ZERO) return "0";
    const d = digits || 6;
    if (a >= 1e7 || a < 1e-5) return String(Number(v.toPrecision(d)));
    const places = Math.max(0, d - 1 - Math.floor(Math.log10(a)));
    return String(Number(v.toFixed(Math.min(12, places))));
  }

  function coefText(c, omitOne, digits) {
    const reZero = Math.abs(c[0]) < ZERO, imZero = Math.abs(c[1]) < ZERO;
    if (imZero) {
      const t = fmtNumber(c[0], digits);
      return omitOne && t === "1" ? "" : t;
    }
    const imAbs = fmtNumber(Math.abs(c[1]), digits);
    const imPart = (imAbs === "1" ? "" : imAbs) + "i";
    if (reZero) return imPart;
    return `(${fmtNumber(c[0], digits)} ${c[1] < 0 ? "−" : "+"} ${imPart})`;
  }

  function buildPolynomial(coeffs, opts) {
    const options = opts || {};
    const digits = options.digits || 6;
    const superscript = options.superscript !== false;
    const parts = [];
    for (let k = coeffs.length - 1; k >= 0; k--) {
      let c = coeffs[k];
      if (Math.abs(c[0]) < ZERO && Math.abs(c[1]) < ZERO) continue;
      const negative = Math.abs(c[0]) >= ZERO ? c[0] < 0 : c[1] < 0;
      if (negative) c = [-c[0], -c[1]];
      const body = coefText(c, k > 0, digits);
      const pw = k === 0 ? "" : k === 1 ? "z" : "z" + (superscript ? SUP_DIGITS[k] : "^" + k);
      parts.push({ negative: negative, body: body + pw });
    }
    if (!parts.length) return "0";
    let s = "";
    parts.forEach((p, i) => {
      s += i === 0 ? (p.negative ? "−" : "") + p.body : (p.negative ? " − " : " + ") + p.body;
    });
    return s;
  }

  function formatPolynomial(coeffs, opts) {
    return "p(z) = " + buildPolynomial(coeffs, opts);
  }

  function formatExpression(coeffs, opts) {
    return buildPolynomial(coeffs, opts);
  }

  function formatComplex(c, digits) {
    const reZero = Math.abs(c[0]) < ZERO, imZero = Math.abs(c[1]) < ZERO;
    if (imZero) return fmtNumber(c[0], digits);
    const imAbs = fmtNumber(Math.abs(c[1]), digits);
    const imPart = (imAbs === "1" ? "" : imAbs) + "i";
    if (reZero) return (c[1] < 0 ? "−" : "") + imPart;
    return `${fmtNumber(c[0], digits)} ${c[1] < 0 ? "−" : "+"} ${imPart}`;
  }

  return {
    MAX_DEG: MAX_DEG,
    PolyError: PolyError,
    parse: parse,
    roots: roots,
    fromRoots: fromRoots,
    formatPolynomial: formatPolynomial,
    formatExpression: formatExpression,
    formatComplex: formatComplex,
    formatNumber: fmtNumber
  };
});
