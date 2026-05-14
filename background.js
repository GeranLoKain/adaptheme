const INTERNAL_PAGES = [
  'about:home', 'about:newtab', 'about:blank', 'about:floorp',
  'about:hub', 'about:debugging', 'about:addons', 'about:config',
  'about:preferences', 'about:profiles', 'about:support', 'about:mozilla'
];

function isInternalPage(url) {
  if (!url) return true;
  return INTERNAL_PAGES.some(p => url.startsWith(p)) || url.startsWith('floorp://') || url.startsWith('chrome://');
}

function buildTheme(dark, c) {
  const color = c || { r: 240, g: 240, b: 240 };

  if (dark) {
    return {
      colors: {
        frame: [Math.max(0, color.r), Math.max(0, color.g), Math.max(0, color.b)],
        tab_background_text: [255, 255, 255],
        toolbar: [Math.min(255, color.r + 20), Math.min(255, color.g + 20), Math.min(255, color.b + 20)],
        toolbar_text: [255, 255, 255],
        toolbar_field: [30, 30, 30],
        toolbar_field_text: [255, 255, 255],
        popup: [40, 40, 40],
        popup_text: [255, 255, 255],
        tab_selected: [color.r, color.g, color.b],
        tab_line: [Math.min(255, color.r + 60), Math.min(255, color.g + 60), Math.min(255, color.b + 60)],
        toolbar_top_separator: [Math.min(255, color.r + 40), Math.min(255, color.g + 40), Math.min(255, color.b + 40)],
        toolbar_bottom_separator: [Math.max(0, color.r - 20), Math.max(0, color.g - 20), Math.max(0, color.b - 20)]
      }
    };
  } else {
    return {
      colors: {
        frame: [color.r, color.g, color.b],
        tab_background_text: [0, 0, 0],
        toolbar: [Math.max(0, color.r - 10), Math.max(0, color.g - 10), Math.max(0, color.b - 10)],
        toolbar_text: [0, 0, 0],
        toolbar_field: [255, 255, 255],
        toolbar_field_text: [0, 0, 0],
        popup: [255, 255, 255],
        popup_text: [0, 0, 0],
        tab_selected: [Math.max(0, color.r - 20), Math.max(0, color.g - 20), Math.max(0, color.b - 20)],
        tab_line: [Math.max(0, color.r - 40), Math.max(0, color.g - 40), Math.max(0, color.b - 40)],
        toolbar_top_separator: [Math.max(0, color.r - 20), Math.max(0, color.g - 20), Math.max(0, color.b - 20)],
        toolbar_bottom_separator: [Math.min(255, color.r + 20), Math.min(255, color.g + 20), Math.min(255, color.b + 20)]
      }
    };
  }
}

// === НОВОЕ: скриншот + blur в background script ===
async function getColorFromScreenshot(windowId) {
  try {
    // Делаем скриншот активной вкладки в этом окне
    const dataUrl = await browser.tabs.captureVisibleTab(windowId, { format: 'png' });
    
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = dataUrl;
    });
    
    // Уменьшаем canvas для скорости — нам не нужно 1920x1080
    const canvas = document.createElement('canvas');
    const size = 80; // достаточно для blur
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    
    // Сильный блюр усреднит все детали в один тон
    ctx.filter = 'blur(30px)';
    ctx.drawImage(img, 0, 0, size, size);
    
    // Читаем центр + 4 угла, усредняем (на случай если центр — белый попап)
    const samples = [
      ctx.getImageData(40, 40, 1, 1).data,   // центр
      ctx.getImageData(10, 10, 1, 1).data,   // верх-лево
      ctx.getImageData(70, 10, 1, 1).data,   // верх-право
      ctx.getImageData(10, 70, 1, 1).data,   // низ-лево
      ctx.getImageData(70, 70, 1, 1).data,   // низ-право
    ];
    
    let r = 0, g = 0, b = 0;
    for (const s of samples) {
      r += s[0]; g += s[1]; b += s[2];
    }
    r = Math.round(r / 5);
    g = Math.round(g / 5);
    b = Math.round(b / 5);
    
    console.log('[AdaptiveTheme] Screenshot color:', {r,g,b});
    return { r, g, b };
  } catch (e) {
    console.log('[AdaptiveTheme] Screenshot failed:', e.message);
    return null;
  }
}

async function applyFallbackTheme(windowId, preferDark) {
  const dark = preferDark !== undefined ? preferDark : false;
  const color = dark ? { r: 40, g: 40, b: 40 } : { r: 245, g: 245, b: 245 };
  try {
    await browser.theme.update(windowId, buildTheme(dark, color));
  } catch (e) {
    console.error('[AdaptiveTheme] Fallback failed:', e);
  }
}

async function getTabColor(tabId) {
  try {
    return await browser.tabs.sendMessage(tabId, { type: 'GET_COLOR' });
  } catch (e) {
    return null;
  }
}

async function applyTheme(windowId, tabId, url) {
  // Внутренние страницы: content script не работает, сразу скриншот
  if (isInternalPage(url)) {
    console.log('[AdaptiveTheme] Internal page, using screenshot');
    const color = await getColorFromScreenshot(windowId);
    if (color) {
      const dark = ((color.r * 299) + (color.g * 587) + (color.b * 114)) / 1000 < 128;
      await browser.theme.update(windowId, buildTheme(dark, color));
    } else {
      await applyFallbackTheme(windowId, false);
    }
    return;
  }

  // Пробуем быстрый DOM-метод
  const data = await getTabColor(tabId);
  
  // Если DOM дал результат — используем его
  if (data && data.color) {
    // Но если цвет слишком белый, а сайт говорит что тёмный — доверяем скриншоту
    const yiq = ((data.color.r * 299) + (data.color.g * 587) + (data.color.b * 114)) / 1000;
    const isVeryLight = yiq > 240; // почти белый
    
    if (isVeryLight && data.dark === true) {
      console.log('[AdaptiveTheme] DOM says white but dark=true, verifying with screenshot');
      const screenshotColor = await getColorFromScreenshot(windowId);
      if (screenshotColor) {
        const screenshotDark = ((screenshotColor.r * 299) + (screenshotColor.g * 587) + (screenshotColor.b * 114)) / 1000 < 128;
        await browser.theme.update(windowId, buildTheme(screenshotDark, screenshotColor));
        return;
      }
    }
    
    await browser.theme.update(windowId, buildTheme(data.dark, data.color));
    return;
  }
  
  // DOM не дал цвета — fallback на скриншот
  console.log('[AdaptiveTheme] No DOM color, using screenshot');
  const screenshotColor = await getColorFromScreenshot(windowId);
  if (screenshotColor) {
    const dark = ((screenshotColor.r * 299) + (screenshotColor.g * 587) + (screenshotColor.b * 114)) / 1000 < 128;
    await browser.theme.update(windowId, buildTheme(dark, screenshotColor));
  } else {
    await applyFallbackTheme(windowId, data ? data.dark : false);
  }
}

browser.tabs.onActivated.addListener(async (activeInfo) => {
  const tab = await browser.tabs.get(activeInfo.tabId);
  await applyTheme(tab.windowId, activeInfo.tabId, tab.url);
});

browser.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (tab.active && (changeInfo.status === 'complete' || changeInfo.url)) {
    await applyTheme(tab.windowId, tabId, tab.url);
  }
});

browser.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === browser.windows.WINDOW_ID_NONE) return;
  const tabs = await browser.tabs.query({ windowId, active: true });
  if (tabs[0]) await applyTheme(windowId, tabs[0].id, tabs[0].url);
});

browser.runtime.onMessage.addListener(async (msg, sender) => {
  if (msg.type === 'PAGE_COLOR_CHANGED' && sender.tab) {
    const active = await browser.tabs.query({ windowId: sender.tab.windowId, active: true });
    if (active[0] && active[0].id === sender.tab.id) {
      // Для сообщений от content script делаем то же самое: проверяем, не слишком ли белый цвет
      const yiq = ((msg.color.r * 299) + (msg.color.g * 587) + (msg.color.b * 114)) / 1000;
      if (yiq > 240 && msg.dark === true) {
        const screenshotColor = await getColorFromScreenshot(sender.tab.windowId);
        if (screenshotColor) {
          const dark = ((screenshotColor.r * 299) + (screenshotColor.g * 587) + (screenshotColor.b * 114)) / 1000 < 128;
          await browser.theme.update(sender.tab.windowId, buildTheme(dark, screenshotColor));
          return;
        }
      }
      await browser.theme.update(sender.tab.windowId, buildTheme(msg.dark, msg.color));
    }
  }
});
