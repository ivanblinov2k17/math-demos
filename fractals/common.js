// Общие помощники раздела «Фракталы»: навигация между страницами, размер холста, палитры.
(function () {
  const PAGES = [
    { slug: "mandelbrot", title: "Множество Мандельброта" },
    { slug: "julia", title: "Множество Жюлиа" },
    { slug: "koch", title: "Снежинка Коха" },
    { slug: "sierpinski", title: "Треугольник Серпинского" },
    { slug: "barnsley-fern", title: "Папоротник Барнсли" },
    { slug: "pythagoras-tree", title: "Дерево Пифагора" },
    { slug: "dragon", title: "Кривая дракона" },
    { slug: "newton", title: "Фрактал Ньютона" },
    { slug: "hilbert", title: "Кривая Гильберта" },
    { slug: "menger", title: "Губка Менгера" },
  ];

  // Ссылки на соседние фракталы внизу страницы: <nav class="more" data-current="koch"></nav>
  function renderNav() {
    document.querySelectorAll("nav.more").forEach(nav => {
      const cur = nav.dataset.current;
      nav.innerHTML = PAGES.map(p =>
        `<a href="../${p.slug}/"${p.slug === cur ? ' aria-current="page"' : ""}>${p.title}</a>`).join("");
    });
  }

  // Подгоняет буфер холста под CSS-размер и плотность пикселей; вызывает onResize(w, h, dpr).
  function fitCanvas(canvas, onResize, maxDpr = 2) {
    const apply = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h) return;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      onResize(w, h, dpr);
    };
    new ResizeObserver(apply).observe(canvas);
    apply();
  }

  // Косинусные палитры: цвет(t) = a + b·cos(2π(c·t + d)), t ∈ [0, 1]
  const PALETTES = {
    "Океан":   { a: [0.50, 0.50, 0.55], b: [0.50, 0.45, 0.45], c: [1.0, 1.0, 1.0], d: [0.00, 0.10, 0.20] },
    "Пламя":   { a: [0.55, 0.35, 0.20], b: [0.45, 0.40, 0.25], c: [1.0, 1.0, 1.0], d: [0.00, 0.08, 0.15] },
    "Радуга":  { a: [0.50, 0.50, 0.50], b: [0.50, 0.50, 0.50], c: [1.0, 1.0, 1.0], d: [0.00, 0.33, 0.67] },
    "Лёд":     { a: [0.60, 0.70, 0.80], b: [0.40, 0.30, 0.25], c: [1.0, 1.0, 1.0], d: [0.50, 0.55, 0.60] },
    "Графит":  { a: [0.50, 0.50, 0.50], b: [0.50, 0.50, 0.50], c: [1.0, 1.0, 1.0], d: [0.00, 0.00, 0.00] },
  };

  const fmt = (x, d = 3) => Number(x.toFixed(d)).toLocaleString("ru-RU", { maximumFractionDigits: d });

  // Число без хвостов плавающей точки и лишних нулей: 0.30000000000000004 → 0.3.
  const plain = v => String(Number(v.toPrecision(12)));

  // Понимает и «0,35», и «0.35», и пробелы-разделители тысяч, и типографский минус.
  function parseNumber(text) {
    const t = String(text).trim().replace(/[\s\u00a0]/g, "").replace(/[−–—]/g, "-").replace(",", ".");
    return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(t) ? Number(t) : NaN;
  }

  // Слайдер и (необязательное) поле ввода правят одно и то же число.
  // Разметка: <input type="range" id="x">, <input class="num" id="xNum">, <output id="xOut">.
  // Слайдер удобен для «на глаз», поле — для точного значения; хватает и одного из них.
  // Возвращает { el, num, out, set, sync, value }: set() меняет значение и зовёт onInput,
  // sync() только обновляет элементы управления (когда число изменили откуда-то ещё).
  function bindSlider(id, onInput, format = v => v) {
    const el = document.getElementById(id);
    const num = document.getElementById(id + "Num");
    const out = document.getElementById(id + "Out");
    const min = el.min === "" ? -Infinity : Number(el.min);
    const max = el.max === "" ? Infinity : Number(el.max);
    const step = Number(el.step) || 1;
    const integer = Number.isInteger(step);   // счётчики (итерации, вершины) — только целые
    const clamp = v => Math.min(max, Math.max(min, integer ? Math.round(v) : v));
    let value = clamp(Number(el.value));
    let typing = 0;   // > 0, пока значение пришло из поля ввода: тогда поле не переписываем

    function show(v, force) {
      if (out) out.textContent = format(v);
      if (num && (force || document.activeElement !== num)) {
        const t = plain(v);
        if (num.value !== t) num.value = t;
      }
    }
    // source: "range" | "num" | "set". Поле не перезаписываем, пока в нём набирают текст.
    function apply(v, source) {
      value = clamp(v);
      if (Number(el.value) !== value) el.value = value;   // слайдер встаёт на ближайшее деление
      show(value, source !== "num");
      if (source === "num") typing++;
      try { onInput(value); } finally { if (source === "num") typing--; }
    }
    function commit() {
      const v = parseNumber(num.value);
      if (Number.isFinite(v)) apply(v, "commit"); else show(value, true);
    }

    el.addEventListener("input", () => apply(Number(el.value), "range"));
    if (num) {
      num.value = plain(value);
      num.addEventListener("input", () => {
        const v = parseNumber(num.value);
        if (Number.isFinite(v)) apply(v, "num");
      });
      num.addEventListener("change", commit);
      num.addEventListener("blur", commit);
      num.addEventListener("keydown", e => {
        if (e.key === "Enter") { e.preventDefault(); commit(); num.select(); return; }
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        const d = step * (e.shiftKey ? 10 : 1);
        apply(value + (e.key === "ArrowUp" ? d : -d), "step");
        show(value, true);
      });
    }
    show(value, true);

    return {
      el, num, out,
      value: () => value,
      set(v) { apply(v, "set"); },
      sync(v) {
        value = clamp(v);
        if (Number(el.value) !== value) el.value = value;
        show(value, !typing);
      },
    };
  }

  window.Fractal = { PAGES, renderNav, fitCanvas, PALETTES, fmt, bindSlider };
  document.addEventListener("DOMContentLoaded", renderNav);
})();
