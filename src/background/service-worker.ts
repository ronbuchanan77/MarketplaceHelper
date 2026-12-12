import {
  isToWorkerMessage,
  pageTypeFromUrl,
  sendToTab,
  SIDE_PANEL_PORT,
  type StartSelectionResponse,
  type WorkerActionResponse,
} from '../lib/messaging';
import { getSettings, putListing, removeListing, updateSettings } from '../lib/storage';

// Discard / Restore from a card on the page: written here, under the storage lock
// the side panel also uses (the page script can't share that lock).
chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!isToWorkerMessage(message)) return false;
  const done =
    message.action === 'discard'
      ? putListing(message.profileId, message.record)
      : removeListing(message.profileId, message.listingId);
  done.then(
    () => sendResponse({ ok: true } satisfies WorkerActionResponse),
    (err: unknown) => sendResponse({ ok: false, error: String(err) } satisfies WorkerActionResponse),
  );
  return true; // respond asynchronously
});

// When the last open side panel closes, put the Marketplace page back to
// Facebook's own layout. Each panel holds a port open; it disconnects on close.
const openPanels = new Set<chrome.runtime.Port>();
let resetTimer: ReturnType<typeof setTimeout> | undefined;

chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== SIDE_PANEL_PORT) return;
  openPanels.add(port);
  clearTimeout(resetTimer);
  port.onDisconnect.addListener(() => {
    openPanels.delete(port);
    if (openPanels.size) return;
    // Short grace period so a panel reload (disconnect + reconnect) doesn't reset.
    resetTimer = setTimeout(() => {
      if (!openPanels.size) resetLayoutToNormal().catch(console.error);
    }, 500);
  });
});

async function resetLayoutToNormal() {
  if ((await getSettings()).pageLayout !== 'normal') await updateSettings({ pageLayout: 'normal' });
}

// No panel is open when the browser starts, so don't keep a dense layout from last time.
chrome.runtime.onStartup.addListener(() => {
  resetLayoutToNormal().catch(console.error);
});

chrome.runtime.onInstalled.addListener(() => {
  configurePanel();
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

// ---------- Tab-specific side panel ----------
// The panel belongs to the tab it was opened in: switching to another tab hides it,
// and switching back shows it again. There is no window-wide panel (the manifest
// sets no default_path), so we open it ourselves for the clicked tab.

const PANEL_PATH = 'sidepanel.html';

function configurePanel() {
  // Earlier versions turned on "open on icon click" (a stored setting), which would
  // bypass action.onClicked and open the window-wide panel. Turn it off.
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(console.error);
  chrome.sidePanel.setOptions({ enabled: false }).catch(console.error);
}
configurePanel();

/** Opens the panel in one tab only. Must run synchronously in a user-gesture handler. */
function openPanelInTab(tabId: number) {
  // Not awaited: open() must be called inside the gesture, and Chrome applies the
  // two calls in order.
  chrome.sidePanel.setOptions({ tabId, path: PANEL_PATH, enabled: true }).catch(console.error);
  chrome.sidePanel.open({ tabId }).catch(console.error);
}

chrome.action.onClicked.addListener((tab) => {
  if (tab.id !== undefined) openPanelInTab(tab.id);
});

// Alt+S: open the side panel (so it can receive results) and start selection mode.
chrome.commands.onCommand.addListener((command, tab) => {
  if (command !== 'start-selection' || tab?.id === undefined) return;
  const tabId = tab.id;
  // Must be called synchronously inside the user-gesture handler.
  openPanelInTab(tabId);

  const pageType = pageTypeFromUrl(tab.url);
  if (pageType === 'other') return;
  sendToTab<StartSelectionResponse>(tabId, {
    type: 'START_SELECTION',
    mode: pageType === 'detail' ? 'detail' : 'grid',
  }).catch((err) => console.warn('MarketplaceHelper: could not start selection', err));
});
