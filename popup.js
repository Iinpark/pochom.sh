const $ = (id) => document.getElementById(id);
const statusEl = $("status");

function setStatus(text) {
  statusEl.textContent = text || "";
}

function fmtDate(ts) {
  try {
    return new Date(ts).toLocaleString("ru-RU", {
      day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"
    });
  } catch {
    return "";
  }
}

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

// Инициализация переключателя.
chrome.storage.local.get("enabled", (s) => {
  $("enabled").checked = s.enabled !== false;
});

$("enabled").addEventListener("change", (e) => {
  chrome.storage.local.set({ enabled: e.target.checked });
});

// Показать дату последнего курса.
chrome.runtime.sendMessage({ type: "getRates" }, (resp) => {
  if (resp && resp.ok) setStatus("Курс от " + fmtDate(resp.fetchedAt));
  else setStatus("Курс не загружен");
});

$("convert").addEventListener("click", async () => {
  setStatus("Конвертирую…");
  const tab = await activeTab();
  try {
    const resp = await chrome.tabs.sendMessage(tab.id, { type: "convertNow" });
    setStatus(resp && resp.ok ? "Готово ✓" : "Не удалось");
  } catch {
    // content script мог не загрузиться — внедряем вручную.
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content.js"]
    });
    setStatus("Готово ✓");
  }
});

$("refresh").addEventListener("click", () => {
  setStatus("Обновляю курс…");
  chrome.runtime.sendMessage({ type: "getRates", force: true }, (resp) => {
    if (resp && resp.ok) setStatus("Курс обновлён: " + fmtDate(resp.fetchedAt));
    else setStatus("Ошибка обновления");
  });
});
