(function() {
  function getDominantColor() {
    // Пробуем body
    let el = document.body;
    let style = window.getComputedStyle(el);
    let bg = style.backgroundColor;

    // Если прозрачный — идём вверх по дереву
    if (!bg || bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent') {
      const candidates = document.querySelectorAll('html, body, main, article, section, div, header, [class*="background"]');
      for (const c of candidates) {
        const s = window.getComputedStyle(c);
        const b = s.backgroundColor;
        if (b && b !== 'rgba(0, 0, 0, 0)' && b !== 'transparent') {
          bg = b;
          break;
        }
      }
    }

    // Парсим rgb(...)
    const m = bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    if (m) {
      return { r: parseInt(m[1]), g: parseInt(m[2]), b: parseInt(m[3]) };
    }
    return { r: 255, g: 255, b: 255 }; // fallback
  }

  function isDark(c) {
    // YIQ формула восприятия яркости
    const yiq = ((c.r * 299) + (c.g * 587) + (c.b * 114)) / 1000;
    return yiq < 128;
  }

  // Отвечаем на запросы от background
  browser.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.type === 'GET_COLOR') {
      const color = getDominantColor();
      sendResponse({ color, dark: isDark(color) });
    }
  });

  // Сообщаем background при полной загрузке
  function notify() {
    const color = getDominantColor();
    browser.runtime.sendMessage({ type: 'PAGE_LOADED', color, dark: isDark(color) });
  }

  if (document.readyState === 'complete') notify();
  else window.addEventListener('load', notify);
})();
