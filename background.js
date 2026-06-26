// Service worker: получает и кэширует курсы валют (база USD) с бесплатного API.

const RATES_URL = "https://open.er-api.com/v6/latest/USD";
const CACHE_KEY = "ratesCache";
const MAX_AGE_MS = 12 * 60 * 60 * 1000; // 12 часов

async function fetchRates() {
  const res = await fetch(RATES_URL);
  if (!res.ok) throw new Error("HTTP " + res.status);
  const data = await res.json();
  if (data.result !== "success" || !data.rates) {
    throw new Error("Некорректный ответ API");
  }
  const cache = {
    rates: data.rates, // единиц валюты за 1 USD
    base: "USD",
    fetchedAt: Date.now()
  };
  await chrome.storage.local.set({ [CACHE_KEY]: cache });
  return cache;
}

async function getRates(force = false) {
  const stored = (await chrome.storage.local.get(CACHE_KEY))[CACHE_KEY];
  const fresh =
    stored && Date.now() - stored.fetchedAt < MAX_AGE_MS && stored.rates;
  if (fresh && !force) return stored;
  try {
    return await fetchRates();
  } catch (e) {
    if (stored) return stored; // отдаём устаревший кэш, если сеть недоступна
    throw e;
  }
}

// По умолчанию авто-конвертация включена.
chrome.runtime.onInstalled.addListener(async () => {
  const s = await chrome.storage.local.get("enabled");
  if (s.enabled === undefined) await chrome.storage.local.set({ enabled: true });
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "getRates") {
    getRates(msg.force)
      .then((cache) => sendResponse({ ok: true, ...cache }))
      .catch((err) => sendResponse({ ok: false, error: String(err) }));
    return true; // асинхронный ответ
  }
});
