import { pageTypeFromUrl, sendToTab, type StartSelectionResponse } from '../lib/messaging';

// Clicking the toolbar icon opens the Side Panel directly.
chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);
  injectIntoOpenFacebookTabs();
});

/**
 * After an install, update or reload, Facebook tabs that were already open still
 * run the old (now disconnected) page script, so layout, dimming and scanning stop
 * working until the tab is refreshed. Inject the new script into them right away.
 */
async function injectIntoOpenFacebookTabs() {
  const tabs = await chrome.tabs.query({ url: 'https://www.facebook.com/*' });
  for (const tab of tabs) {
    if (tab.id === undefined || tab.discarded) continue;
    chrome.scripting
      .executeScript({ target: { tabId: tab.id }, files: ['content.js'] })
      .catch(() => undefined);
  }
}
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(console.error);

// Alt+S: open the side panel (so it can receive results) and start selection mode.
chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== 'start-selection' || tab?.id === undefined) return;
  const tabId = tab.id;
  // Must be called synchronously inside the user-gesture handler.
  chrome.sidePanel.open({ tabId }).catch(() => undefined);

  const pageType = pageTypeFromUrl(tab.url);
  if (pageType === 'other') return;
  sendToTab<StartSelectionResponse>(tabId, {
    type: 'START_SELECTION',
    mode: pageType === 'detail' ? 'detail' : 'grid',
  }).catch((err) => console.warn('MarketplaceHelper: could not start selection', err));
});
