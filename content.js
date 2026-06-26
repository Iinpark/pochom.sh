// Находит цены в тексте страницы и заменяет их на эквивалент в тенге.

(() => {
  const KZT = "KZT";

  // Символ -> код валюты. Для неоднозначных ($, ¥) берём самый частый вариант.
  const SYMBOL_TO_CODE = {
    "$": "USD",
    "US$": "USD",
    "€": "EUR",
    "£": "GBP",
    "₽": "RUB",
    "¥": "JPY",
    "₩": "KRW",
    "₴": "UAH",
    "₹": "INR",
    "₺": "TRY",
    "﷼": "SAR",
    "₸": "KZT"
  };

  // Текстовые коды/обозначения валют.
  const WORD_TO_CODE = {
    USD: "USD", EUR: "EUR", GBP: "GBP", RUB: "RUB", JPY: "JPY",
    KRW: "KRW", UAH: "UAH", INR: "INR", TRY: "TRY", CNY: "CNY",
    AED: "AED", PLN: "PLN", KZT: "KZT", CHF: "CHF", CAD: "CAD",
    AUD: "AUD", SEK: "SEK", NOK: "NOK", CZK: "CZK", GEL: "GEL",
    "руб": "RUB", "руб.": "RUB", "грн": "UAH",
    "тг": "KZT", "тнг": "KZT", "тенге": "KZT", "zł": "PLN"
  };

  // Все символы для класса в регулярке (без флага u — экранировать не нужно).
  const SYMBOLS = Object.keys(SYMBOL_TO_CODE)
    .filter((s) => s.length === 1)
    .join("");

  const WORDS = Object.keys(WORD_TO_CODE)
    .sort((a, b) => b.length - a.length) // длинные сначала
    .map((w) => w.replace(/[.\\]/g, "\\$&"))
    .join("|");

  // Число вида 1 234,56 / 1,234.56 / 1234.5 / 99
  const NUM = "\\d[\\d.,\\u00A0\\u202F\\s]*\\d|\\d";

  // Множители масштаба: $2.5 Million, 3 млн ₽, $50K. Только рядом с валютой.
  const MULTIPLIERS = {
    k: 1e3, к: 1e3, thousand: 1e3, тыс: 1e3, тысяч: 1e3,
    m: 1e6, mln: 1e6, mio: 1e6, million: 1e6, millions: 1e6,
    млн: 1e6, миллион: 1e6, миллиона: 1e6, миллионов: 1e6,
    b: 1e9, bn: 1e9, bln: 1e9, billion: 1e9, billions: 1e9,
    млрд: 1e9, миллиард: 1e9, миллиарда: 1e9, миллиардов: 1e9,
    t: 1e12, trln: 1e12, trillion: 1e12, трлн: 1e12, триллион: 1e12
  };
  const MULT = Object.keys(MULTIPLIERS)
    .sort((a, b) => b.length - a.length)
    .join("|");

  // Буквы (лат. + кириллица) для границ слова — обычный \b кириллицу не ловит.
  const L = "A-Za-zА-Яа-яЁё";

  // символ ДО числа: $1 234.50  |  число ДО символа/слова: 1 234 ₽ / 1234 USD
  // Опционально захватываем множитель (Million/млн/K) сразу за числом.
  // Границы слева/справа, чтобы не цеплять валюту внутри слов («апр.», «стр.»).
  const RE = new RegExp(
    "(?<![" + L + "])(?:(?<sym1>[" + SYMBOLS + "]|" + WORDS +
      ")\\s*(?<num1>" + NUM + ")\\s*(?<mult1>" + MULT + ")?\\.?(?![" + L + "]))" +
      "|(?:(?<num2>" + NUM + ")\\s*(?<mult2>" + MULT +
      ")?\\.?\\s*(?<sym2>[" + SYMBOLS + "]|" + WORDS + ")(?![" + L + "]))",
    "gi"
  );

  function resolveMult(token) {
    return token ? MULTIPLIERS[token.toLowerCase()] || 1 : 1;
  }

  let rates = null; // единиц валюты за 1 USD
  let processed = false;

  function parseAmount(raw) {
    let s = raw.replace(/[\s  ]/g, "");
    const comma = s.lastIndexOf(",");
    const dot = s.lastIndexOf(".");
    // Определяем, что является десятичным разделителем.
    if (comma > -1 && dot > -1) {
      if (comma > dot) {
        // 1.234,56 -> точка тысячи, запятая дробь
        s = s.replace(/\./g, "").replace(",", ".");
      } else {
        // 1,234.56 -> запятая тысячи
        s = s.replace(/,/g, "");
      }
    } else if (comma > -1) {
      const after = s.length - comma - 1;
      s = after === 3 ? s.replace(/,/g, "") : s.replace(",", ".");
    } else if (dot > -1) {
      const after = s.length - dot - 1;
      if (after === 3 && (s.match(/\./g) || []).length === 1 && s.length > 4) {
        s = s.replace(/\./g, ""); // 1.234 -> тысячи
      }
    }
    const n = parseFloat(s);
    return isNaN(n) ? null : n;
  }

  function resolveCode(token) {
    if (!token) return null;
    if (SYMBOL_TO_CODE[token]) return SYMBOL_TO_CODE[token];
    const key = Object.keys(WORD_TO_CODE).find(
      (w) => w.toLowerCase() === token.toLowerCase()
    );
    return key ? WORD_TO_CODE[key] : null;
  }

  const fmt = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });

  // Короткая запись большого числа: 1,22 млрд ₸ вместо 1 219 875 000 ₸.
  function trimNum(x) {
    let s = x.toFixed(2);
    if (s.includes(".")) s = s.replace(/0+$/, "").replace(/\.$/, "");
    return s.replace(".", ",");
  }

  function toTenge(amount, code) {
    if (code === KZT) return null;
    const from = rates[code];
    const kzt = rates[KZT];
    if (!from || !kzt) return null;
    const value = (amount / from) * kzt;
    const abs = Math.abs(value);
    if (abs >= 1e12) return trimNum(value / 1e12) + " трлн ₸";
    if (abs >= 1e9) return trimNum(value / 1e9) + " млрд ₸";
    if (abs >= 1e6) return trimNum(value / 1e6) + " млн ₸";
    return fmt.format(Math.round(value)) + " ₸";
  }

  function convertText(text) {
    const originals = [];
    const out = text.replace(RE, function (match) {
      const g = arguments[arguments.length - 1]; // именованные группы
      const token = g.sym1 || g.sym2;
      const numRaw = g.num1 || g.num2;
      const code = resolveCode(token);
      if (!code || code === KZT) return match;
      const amount = parseAmount(numRaw);
      if (amount === null) return match;
      const factor = resolveMult(g.mult1 || g.mult2);
      const converted = toTenge(amount * factor, code);
      if (!converted) return match;
      originals.push(match.trim());
      return converted; // только тенге, без раздувания строки
    });
    return originals.length ? { text: out, originals } : null;
  }

  const SKIP_TAGS = new Set([
    "SCRIPT", "STYLE", "NOSCRIPT", "TEXTAREA", "INPUT",
    "SELECT", "OPTION", "CODE", "PRE"
  ]);

  // Конвертирует один текстовый узел. Всегда читает текущее значение узла,
  // поэтому не зависит от того, что React туда записал. Идемпотентно:
  // повторный вызов на уже сконвертированном (тенге) тексте — no-op.
  function convertNode(node) {
    if (!node.nodeValue || node.nodeValue.length > 2000) return;
    const p = node.parentNode;
    if (!p || SKIP_TAGS.has(p.nodeName) || p.isContentEditable) return;
    const res = convertText(node.nodeValue);
    if (res === null) return;
    node.nodeValue = res.text;
    if (node.parentElement)
      node.parentElement.title = "Было: " + res.originals.join(", ");
  }

  function walk(root) {
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const p = node.parentNode;
        if (!p || SKIP_TAGS.has(p.nodeName)) return NodeFilter.FILTER_REJECT;
        if (p.isContentEditable) return NodeFilter.FILTER_REJECT;
        if (!node.nodeValue || node.nodeValue.length > 2000)
          return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = [];
    let n;
    while ((n = tw.nextNode())) nodes.push(n);
    for (const node of nodes) convertNode(node);
  }

  let observer = null;
  function observe() {
    if (observer) return;
    observer = new MutationObserver((muts) => {
      for (const m of muts) {
        if (m.type === "characterData") {
          // React часто меняет цену заменой текста на месте — ловим это.
          if (m.target.nodeType === 3) convertNode(m.target);
          continue;
        }
        for (const node of m.addedNodes) {
          if (node.nodeType === 1) walk(node);
          else if (node.nodeType === 3) convertNode(node);
        }
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });
  }

  async function run() {
    const resp = await chrome.runtime.sendMessage({ type: "getRates" });
    if (!resp || !resp.ok) {
      console.warn("[Цены в тенге] не удалось получить курсы:", resp && resp.error);
      return;
    }
    rates = resp.rates;
    walk(document.body);
    observe();
    processed = true;
  }

  // Авто-запуск (можно отключить в попапе через storage).
  chrome.storage.local.get("enabled", (s) => {
    if (s.enabled === false) return;
    run();
  });

  // Ручной запуск из попапа.
  chrome.runtime.onMessage.addListener((msg, _s, send) => {
    if (msg.type === "convertNow") {
      if (!processed) run().then(() => send({ ok: true }));
      else send({ ok: true });
      return true;
    }
  });
})();
