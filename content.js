(function() {
  'use strict';
  
  let lastSent = null;
  let debounceTimer = null;
  let intervalId = null;

  function rgbToObj(rgb) {
    if (!rgb) return null;
    const m = rgb.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    return m ? { r: parseInt(m[1]), g: parseInt(m[2]), b: parseInt(m[3]) } : null;
  }

  function isTransparent(rgb) {
    return !rgb || rgb === 'rgba(0, 0, 0, 0)' || rgb === 'transparent';
  }

  function isDeadObject(obj) {
    try {
      if (!obj) return true;
      obj.nodeName;
      return false;
    } catch (e) {
      return true;
    }
  }

  function isLikelyBackground(c) {
    if (!c) return false;
    const avg = (c.r + c.g + c.b) / 3;
    const max = Math.max(c.r, c.g, c.b);
    const min = Math.min(c.r, c.g, c.b);
    
    if (avg < 40 || avg > 240) return true;
    if (max - min < 50) return true;
    if (avg < 80 && max - min < 60) return true;
    
    return false;
  }

  function getColorFromElement(el) {
    if (isDeadObject(el)) return null;
    try {
      const bg = window.getComputedStyle(el).backgroundColor;
      if (isTransparent(bg)) return null;
      const color = rgbToObj(bg);
      return isLikelyBackground(color) ? color : null;
    } catch (e) {
      return null;
    }
  }

  function findPageColor() {
    try {
      if (isDeadObject(document.body)) return null;
      
      let color = getColorFromElement(document.body);
      if (color) return { color, source: 'body' };

      color = getColorFromElement(document.documentElement);
      if (color) return { color, source: 'html' };

      const roots = document.querySelectorAll('#app, #root, #__next, #__layout');
      for (const r of roots) {
        color = getColorFromElement(r);
        if (color) return { color, source: 'root' };
      }

      const candidates = document.querySelectorAll(
        'main, article, section, div, header, aside, [class*="bg"], [class*="background"]'
      );
      for (const c of candidates) {
        if (isDeadObject(c)) continue;
        const rect = c.getBoundingClientRect();
        if (rect.width > window.innerWidth * 0.4 && rect.height > window.innerHeight * 0.25) {
          color = getColorFromElement(c);
          if (color) return { color, source: 'block' };
        }
      }
      
      return null;
    } catch (e) {
      return null;
    }
  }

  function detectDarkModeFromAttributes() {
    try {
      const root = document.documentElement;
      const body = document.body;
      if (isDeadObject(root) || isDeadObject(body)) return null;
      
      const indicators = [
        root.classList.contains('dark'),
        root.classList.contains('theme-dark'),
        root.getAttribute('data-theme') === 'dark',
        root.getAttribute('data-color-scheme') === 'dark',
        root.getAttribute('data-bs-theme') === 'dark',
        body.classList.contains('dark'),
        body.classList.contains('theme-dark'),
        body.getAttribute('data-theme') === 'dark',
        body.getAttribute('data-bs-theme') === 'dark',
      ];
      
      if (indicators.some(Boolean)) return true;
      
      const scheme = window.getComputedStyle(root).colorScheme;
      if (scheme === 'dark') return true;
      
      return null;
    } catch (e) {
      return null;
    }
  }

  function isDark(c) {
    if (!c) return false;
    const yiq = ((c.r * 299) + (c.g * 587) + (c.b * 114)) / 1000;
    return yiq < 128;
  }

  function colorsEqual(a, b, tolerance = 15) {
    if (!a || !b) return false;
    return Math.abs(a.r - b.r) < tolerance &&
           Math.abs(a.g - b.g) < tolerance &&
           Math.abs(a.b - b.b) < tolerance;
  }

  function sendColor() {
    try {
      if (document.hidden || isDeadObject(document.body)) return;
      
      const result = findPageColor();
      let color = result ? result.color : null;
      let forcedDark = detectDarkModeFromAttributes();
      let dark = false;
      
      if (color) {
        dark = isDark(color);
        if (forcedDark !== null && dark !== forcedDark) {
          console.log('[AdaptiveTheme] Color contradicts forcedDark, discarding');
          color = null;
          dark = forcedDark;
        }
      } else if (forcedDark !== null) {
        dark = forcedDark;
      }
      
      const payload = { r: color?.r, g: color?.g, b: color?.b, dark };
      if (lastSent && colorsEqual(payload, lastSent) && payload.dark === lastSent.dark) return;
      lastSent = payload;
      
      console.log('[AdaptiveTheme] Detected:', color, 'Dark:', dark, 'Forced:', forcedDark);
      browser.runtime.sendMessage({ type: 'PAGE_COLOR_CHANGED', color, dark });
    } catch (e) {}
  }

  function debouncedSend() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(sendColor, 200);
  }

  function init() {
    try {
      if (document.readyState === 'complete') {
        debouncedSend();
      } else {
        window.addEventListener('load', () => {
          debouncedSend();
          setTimeout(debouncedSend, 1000);
        });
      }
    } catch (e) {}
  }

  // === КЛЮЧЕВОЙ ФИКС: childList: true ловит React/Vue перерендер ===
  try {
    const observer = new MutationObserver(() => debouncedSend());
    observer.observe(document.documentElement, { 
      attributes: true, 
      attributeFilter: ['style', 'class', 'data-theme', 'data-color-scheme', 'data-bs-theme'],
      childList: true,      // ← НОВОЕ: ловим замену элементов
      subtree: true         // ← во всём дереве
    });
  } catch (e) {}

  // === Fallback polling: чаще, чтобы быстрее подхватывать ===
  intervalId = setInterval(() => {
    try {
      if (!document.hidden && !isDeadObject(document.body)) {
        debouncedSend();
      }
    } catch (e) {
      clearInterval(intervalId);
    }
  }, 500);  // ← было 3000, стало 500

  window.addEventListener('beforeunload', () => {
    if (debounceTimer) clearTimeout(debounceTimer);
    if (intervalId) clearInterval(intervalId);
  });

  browser.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.type === 'GET_COLOR') {
      try {
        const result = findPageColor();
        let color = result ? result.color : null;
        let dark = false;
        let forcedDark = detectDarkModeFromAttributes();
        
        if (color) {
          dark = isDark(color);
          if (forcedDark !== null && dark !== forcedDark) {
            color = null;
            dark = forcedDark;
          }
        } else if (forcedDark !== null) {
          dark = forcedDark;
        }
        
        sendResponse({ color, dark });
      } catch (e) {
        sendResponse({ color: null, dark: false });
      }
    }
  });

  init();
})();
