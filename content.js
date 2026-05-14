(function() {
  'use strict';

  let lastSent = null;

  function rgbToObj(rgb) {
    const m = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    return m ? { r: parseInt(m[1]), g: parseInt(m[2]), b: parseInt(m[3]) } : null;
  }

  function isTransparent(rgb) {
    return !rgb || rgb === 'rgba(0, 0, 0, 0)' || rgb === 'transparent';
  }

  function getColorFromElement(el) {
    if (!el) return null;
    const bg = window.getComputedStyle(el).backgroundColor;
    return isTransparent(bg) ? null : rgbToObj(bg);
  }

  function findPageColor() {
    // 1. body
    let color = getColorFromElement(document.body);
    if (color) return { color, source: 'body' };

    // 2. html
    color = getColorFromElement(document.documentElement);
    if (color) return { color, source: 'html' };

    // 3. Крупные блоки с фоном (SPA часто фонят внутренний div)
    const candidates = document.querySelectorAll(
      'main, article, section, div, header, [class*="bg"], [class*="background"], [style*="background-color"]'
    );
    for (const c of candidates) {
      const rect = c.getBoundingClientRect();
      if (rect.width > window.innerWidth * 0.5 && rect.height > window.innerHeight * 0.3) {
        color = getColorFromElement(c);
        if (color) return { color, source: 'block' };
      }
    }
    return null;
  }

  // Сайты вроде GitHub, 3x-ui, Reddit явно маркируют тему через классы/атрибуты
  function detectDarkModeFromAttributes() {
    const root = document.documentElement;
    const body = document.body;
    
    const indicators = [
      root.classList.contains('dark'),
      root.classList.contains('theme-dark'),
      root.getAttribute('data-theme') === 'dark',
      root.getAttribute('data-color-scheme') === 'dark',
      root.getAttribute('data-bs-theme') === 'dark',
      body.classList.contains('dark'),
      body.classList.contains('theme-dark'),
      body.getAttribute('data-theme') === 'dark',
    ];
    
    if (indicators.some(Boolean)) return true;
    
    // Проверяем CSS color-scheme
    const scheme = window.getComputedStyle(root).colorScheme;
    if (scheme === 'dark') return true;
    
    return null; // неизвестно
  }

  function isDark(c) {
    if (!c) return false;
    const yiq = ((c.r * 299) + (c.g * 587) + (c.b * 114)) / 1000;
    return yiq < 128;
  }

  function sendColor() {
    const result = findPageColor();
    let color = result ? result.color : null;
    let dark = isDark(color);
    let forcedDark = detectDarkModeFromAttributes();
    
    // Если фон прозрачный (например, canvas-сайт), но сайт явно в dark mode
    if (!color && forcedDark !== null) {
      dark = forcedDark;
      // Даём фиктивный цвет, чтобы background.js построил тему
      color = dark ? { r: 30, g: 30, b: 30 } : { r: 250, g: 250, b: 250 };
    }
    
    // Throttle: шлём только если изменилось
    const payload = JSON.stringify({ r: color?.r, g: color?.g, b: color?.b, dark });
    if (payload === lastSent) return;
    lastSent = payload;
    
    console.log('[AdaptiveTheme] Detected:', color, 'Dark:', dark, 'Forced:', forcedDark);
    browser.runtime.sendMessage({ type: 'PAGE_COLOR_CHANGED', color, dark });
  }

  // Первичная отправка
  if (document.readyState === 'complete') {
    sendColor();
  } else {
    window.addEventListener('load', () => {
      sendColor();
      setTimeout(sendColor, 1000); // safety net для SPA
    });
  }

  // Следим за ВСЕМ деревом, не только body/html
  const observer = new MutationObserver(() => sendColor());
  observer.observe(document.documentElement, { 
    attributes: true, 
    attributeFilter: ['style', 'class', 'data-theme', 'data-color-scheme', 'data-bs-theme'],
    subtree: true 
  });

  // Polling как fallback для SPA
  setInterval(sendColor, 3000);

  // Ответ на запросы от background
  browser.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.type === 'GET_COLOR') {
      const result = findPageColor();
      let color = result ? result.color : null;
      let dark = isDark(color);
      let forcedDark = detectDarkModeFromAttributes();
      if (!color && forcedDark !== null) {
        dark = forcedDark;
        color = dark ? { r: 30, g: 30, b: 30 } : { r: 250, g: 250, b: 250 };
      }
      sendResponse({ color, dark });
    }
  });
})();
