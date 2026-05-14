async function getTabColor(tabId) {
  try {
    return await browser.tabs.sendMessage(tabId, { type: 'GET_COLOR' });
  } catch (e) {
    return null;
  }
}

function buildTheme(dark, c) {
  const color = c || { r: 255, g: 255, b: 255 };
  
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

async function applyTheme(windowId, tabId) {
  const data = await getTabColor(tabId);
  if (!data) return;
  const theme = buildTheme(data.dark, data.color);
  
  try {
    // Ключевая фишка: per-window theme! Каждое окно живёт своей жизнью
    await browser.theme.update(windowId, theme);
  } catch (e) {
    console.error('Theme update failed:', e);
  }
}

// Смена таба
browser.tabs.onActivated.addListener(async (activeInfo) => {
  const tab = await browser.tabs.get(activeInfo.tabId);
  await applyTheme(tab.windowId, activeInfo.tabId);
});

// Загрузка страницы в активном табе
browser.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (tab.active && changeInfo.status === 'complete') {
    await applyTheme(tab.windowId, tabId);
  }
});

// Смена фокуса между окнами
browser.windows.onFocusChanged.addListener(async (windowId) => {
  if (windowId === browser.windows.WINDOW_ID_NONE) return;
  const tabs = await browser.tabs.query({ windowId, active: true });
  if (tabs[0]) await applyTheme(windowId, tabs[0].id);
});

// Content script сам шлёт цвет при загрузке
browser.runtime.onMessage.addListener(async (msg, sender) => {
  if (msg.type === 'PAGE_LOADED' && sender.tab) {
    const active = await browser.tabs.query({ windowId: sender.tab.windowId, active: true });
    if (active[0] && active[0].id === sender.tab.id) {
      const theme = buildTheme(msg.dark, msg.color);
      await browser.theme.update(sender.tab.windowId, theme);
    }
  }
});
