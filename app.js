/**
 * Rissy - RSS Reader
 * Main application entry point
 */

// Module imports
import {
  initStorage,
  hasFileSystemAccess,
  requestFileHandle,
  loadFromFile,
  getAllData,
  importData,
  hasFileHandle,
  persistFileHandle,
  requestFilePermission,
  loadAndImportFromFile,
  scheduleSave
} from './modules/storage.js';
import { addFeed, removeFeed, refreshAllFeeds, initFeeds, getAllFeeds } from './modules/feeds.js';
import { initArticles } from './modules/articles.js';
import { importOPML, exportOPML, readOPMLFile } from './modules/opml.js';
import { initExtension, isExtensionAvailable, setExtensionId } from './modules/extension.js';
import {
  initUI,
  refreshUI,
  selectNext,
  selectPrevious,
  selectNextUnread,
  toggleExpand,
  openOriginal,
  toggleSelectedRead,
  showAll,
  showUnread,
  focusTagBar,
  focusFeedList,
  setSearchQuery,
  clearSearch
} from './modules/ui.js';

// Expose extension helper for console debugging
window.setExtensionId = setExtensionId;

/**
 * Application state
 */
const state = {
  isOnline: navigator.onLine,
  isLoading: false,
  lastSync: null,
  pendingGKey: false,  // For 'g' + letter shortcuts
  refreshTimerId: null,  // Foreground refresh timer
  usePeriodicSync: false  // Whether periodic sync is available
};

// Refresh interval (15 minutes)
const REFRESH_INTERVAL = 15 * 60 * 1000;

/**
 * DOM element references
 */
const elements = {};

/**
 * Initialize the application
 */
async function init() {
  console.log('Rissy: Initializing...');

  // Cache DOM elements
  cacheElements();

  // Set up event listeners
  setupEventListeners();

  // Check online status
  updateOnlineStatus();

  // Register service worker
  await registerServiceWorker();

  // Initialize storage (restores file handle if available)
  const { hasData, hasFile } = await initStorage();

  // Try to load from file if we have a handle but no data
  await loadInitialData(hasData, hasFile);

  // Initialize other modules
  await initFeeds();
  await initArticles();

  // Initialize extension detection
  const extensionAvailable = await initExtension();
  if (extensionAvailable) {
    console.log('Rissy: Extension detected');
  }

  // Initialize UI with cached elements
  await initUI(elements);

  console.log('Rissy: Ready');
  setStatus(extensionAvailable ? 'Ready (Extension active)' : 'Ready');
}

/**
 * Load initial data from file if available
 * @param {boolean} hasData - Whether IndexedDB has data
 * @param {boolean} hasFile - Whether we have a file handle
 */
async function loadInitialData(hasData, hasFile) {
  // If we have a file handle but no data, try to load from file
  if (hasFile && !hasData) {
    setStatus('Loading from file...');

    // Request permission (user gesture may be needed)
    const hasPermission = await requestFilePermission();

    if (hasPermission) {
      const result = await loadAndImportFromFile();
      if (result.success) {
        setStatus(`Loaded ${result.feedCount} feeds from file`);
        return;
      }
    } else {
      setStatus('Click to grant file access');
      // Set up one-time click handler to request permission
      const handler = async () => {
        document.removeEventListener('click', handler);
        const granted = await requestFilePermission();
        if (granted) {
          const result = await loadAndImportFromFile();
          if (result.success) {
            setStatus(`Loaded ${result.feedCount} feeds from file`);
            await refreshUI();
          }
        }
      };
      document.addEventListener('click', handler, { once: true });
      return;
    }
  }

  // Check current feed count
  const feeds = await getAllFeeds();

  if (feeds.length === 0) {
    setStatus('Add a feed to get started');
  } else {
    setStatus(`Loaded ${feeds.length} feeds`);
  }
}

/**
 * Cache frequently used DOM elements
 */
function cacheElements() {
  elements.searchInput = document.getElementById('search-input');
  elements.tagBar = document.getElementById('tag-bar');
  elements.feedList = document.getElementById('feed-list');
  elements.feedCount = document.getElementById('feed-count');
  elements.articleList = document.getElementById('article-list');
  elements.articleCount = document.getElementById('article-count');
  elements.currentView = document.getElementById('current-view');
  elements.emptyState = document.getElementById('empty-state');
  elements.statusMessage = document.getElementById('status-message');
  elements.statusOnline = document.getElementById('status-online');
  elements.addFeedModal = document.getElementById('add-feed-modal');
  elements.addFeedForm = document.getElementById('add-feed-form');
  elements.helpModal = document.getElementById('help-modal');
  elements.btnAddFeed = document.getElementById('btn-add-feed');
  elements.btnCancelAdd = document.getElementById('btn-cancel-add');
  elements.btnRefresh = document.getElementById('btn-refresh');
  elements.btnHelp = document.getElementById('btn-help');
  elements.btnCloseHelp = document.getElementById('btn-close-help');
  elements.opmlImport = document.getElementById('opml-import');
  elements.btnImportOpml = document.getElementById('btn-import-opml');
  elements.btnExportOpml = document.getElementById('btn-export-opml');
}

/**
 * Set up event listeners
 */
function setupEventListeners() {
  // Online/offline detection
  window.addEventListener('online', updateOnlineStatus);
  window.addEventListener('offline', updateOnlineStatus);

  // Add feed modal
  elements.btnAddFeed.addEventListener('click', showAddFeedModal);
  elements.btnCancelAdd.addEventListener('click', hideAddFeedModal);
  elements.addFeedForm.addEventListener('submit', handleAddFeed);
  elements.addFeedModal.addEventListener('click', (e) => {
    if (e.target === elements.addFeedModal) hideAddFeedModal();
  });

  // Help modal
  elements.btnHelp.addEventListener('click', showHelpModal);
  elements.btnCloseHelp.addEventListener('click', hideHelpModal);
  elements.helpModal.addEventListener('click', (e) => {
    if (e.target === elements.helpModal) hideHelpModal();
  });

  // Refresh
  elements.btnRefresh.addEventListener('click', handleRefresh);

  // Search
  elements.searchInput.addEventListener('input', handleSearch);
  elements.searchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      elements.searchInput.value = '';
      elements.searchInput.blur();
      handleSearch();
    }
  });

  // Keyboard shortcuts
  document.addEventListener('keydown', handleKeyDown);

  // OPML import/export
  if (elements.opmlImport) {
    elements.opmlImport.addEventListener('change', handleOpmlImport);
  }
  if (elements.btnImportOpml) {
    elements.btnImportOpml.addEventListener('click', () => {
      elements.opmlImport.click();
    });
  }
  if (elements.btnExportOpml) {
    elements.btnExportOpml.addEventListener('click', handleOpmlExport);
  }
}

/**
 * Update online/offline status indicator
 */
function updateOnlineStatus() {
  state.isOnline = navigator.onLine;
  elements.statusOnline.textContent = state.isOnline ? 'Online' : 'Offline';
  elements.statusOnline.classList.toggle('online', state.isOnline);
  elements.statusOnline.classList.toggle('offline', !state.isOnline);
}

/**
 * Register service worker for offline support
 */
async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    console.warn('Rissy: Service workers not supported');
    startForegroundRefresh();
    return;
  }

  try {
    const registration = await navigator.serviceWorker.register('/sw.js');
    console.log('Rissy: Service worker registered', registration.scope);

    // Listen for messages from service worker
    navigator.serviceWorker.addEventListener('message', handleServiceWorkerMessage);

    // Wait for the service worker to be ready
    await navigator.serviceWorker.ready;

    // Try to register periodic sync
    await tryRegisterPeriodicSync(registration);

  } catch (error) {
    console.warn('Rissy: Service worker registration failed', error);
    startForegroundRefresh();
  }
}

/**
 * Handle messages from service worker
 */
function handleServiceWorkerMessage(event) {
  const { type, timestamp } = event.data || {};

  switch (type) {
    case 'REFRESH_FEEDS':
      console.log('Rissy: Received refresh request from SW');
      handleBackgroundRefresh();
      break;

    case 'SW_UPDATED':
      console.log('Rissy: Service worker updated');
      setStatus('App updated - refresh for latest version');
      break;

    default:
      console.log('Rissy: Unknown message from SW:', type);
  }
}

/**
 * Handle background refresh triggered by service worker
 */
async function handleBackgroundRefresh() {
  if (state.isLoading) {
    console.log('Rissy: Already refreshing, skipping background refresh');
    return;
  }

  console.log('Rissy: Starting background refresh...');

  try {
    const { success, failed, newArticles } = await refreshAllFeeds();

    state.lastSync = new Date();

    if (newArticles > 0) {
      setStatus(`Background refresh: ${newArticles} new articles`);
    } else {
      setStatus(`Background refresh complete`);
    }

    // Refresh UI
    await refreshUI();

    // Auto-save to file
    scheduleSave();

  } catch (error) {
    console.error('Rissy: Background refresh failed:', error);
  }
}

/**
 * Try to register periodic background sync
 */
async function tryRegisterPeriodicSync(registration) {
  try {
    // Check if periodic sync is supported
    if (!('periodicSync' in registration)) {
      console.log('Rissy: Periodic sync not supported');
      startForegroundRefresh();
      return;
    }

    // Check permission
    const status = await navigator.permissions.query({
      name: 'periodic-background-sync'
    });

    if (status.state !== 'granted') {
      console.log('Rissy: Periodic sync permission not granted');
      startForegroundRefresh();
      return;
    }

    // Register periodic sync
    await registration.periodicSync.register('refresh-feeds', {
      minInterval: REFRESH_INTERVAL
    });

    state.usePeriodicSync = true;
    console.log('Rissy: Periodic sync registered (15 min interval)');

    // Listen for permission changes
    status.addEventListener('change', () => {
      if (status.state !== 'granted') {
        state.usePeriodicSync = false;
        startForegroundRefresh();
      }
    });

  } catch (error) {
    console.warn('Rissy: Failed to register periodic sync:', error);
    startForegroundRefresh();
  }
}

/**
 * Start foreground refresh timer (fallback for browsers without periodic sync)
 */
function startForegroundRefresh() {
  // Don't start if already running or using periodic sync
  if (state.refreshTimerId || state.usePeriodicSync) {
    return;
  }

  console.log('Rissy: Starting foreground refresh timer (15 min interval)');

  state.refreshTimerId = setInterval(async () => {
    if (state.isOnline && !state.isLoading) {
      console.log('Rissy: Foreground timer triggered refresh');
      await handleBackgroundRefresh();
    }
  }, REFRESH_INTERVAL);
}

/**
 * Stop foreground refresh timer
 */
function stopForegroundRefresh() {
  if (state.refreshTimerId) {
    clearInterval(state.refreshTimerId);
    state.refreshTimerId = null;
    console.log('Rissy: Stopped foreground refresh timer');
  }
}

/**
 * Show add feed modal
 */
function showAddFeedModal() {
  elements.addFeedModal.showModal();
  document.getElementById('feed-url').focus();
}

/**
 * Hide add feed modal
 */
function hideAddFeedModal() {
  elements.addFeedModal.close();
  elements.addFeedForm.reset();
}

/**
 * Handle add feed form submission
 */
async function handleAddFeed(e) {
  e.preventDefault();

  const urlInput = document.getElementById('feed-url');
  const tagsInput = document.getElementById('feed-tags');
  const submitBtn = elements.addFeedForm.querySelector('button[type="submit"]');

  const url = urlInput.value.trim();
  const tags = tagsInput.value.trim()
    ? tagsInput.value.split(',').map(t => t.trim()).filter(Boolean)
    : [];

  if (!url) return;

  // Disable form while adding
  urlInput.disabled = true;
  tagsInput.disabled = true;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Adding...';

  setStatus('Adding feed...');

  try {
    const { feed, articles } = await addFeed(url, tags);

    hideAddFeedModal();
    setStatus(`Added "${feed.title}" with ${articles.length} articles`);

    // Refresh UI
    await refreshUI();

    // Auto-save to file
    scheduleSave();

  } catch (error) {
    console.error('Failed to add feed:', error);
    setStatus(`Error: ${error.message}`);

    // Show error in form
    urlInput.setCustomValidity(error.message);
    urlInput.reportValidity();
  } finally {
    // Re-enable form
    urlInput.disabled = false;
    tagsInput.disabled = false;
    submitBtn.disabled = false;
    submitBtn.textContent = 'Add Feed';
    urlInput.setCustomValidity('');
  }
}

/**
 * Handle refresh button click
 */
async function handleRefresh() {
  if (state.isLoading) return;

  setStatus('Refreshing feeds...');
  state.isLoading = true;
  elements.btnRefresh.disabled = true;

  try {
    const { success, failed, newArticles } = await refreshAllFeeds((progress) => {
      setStatus(`Refreshing ${progress.current}/${progress.total}: ${progress.feed}`);
    });

    state.lastSync = new Date();

    if (failed > 0) {
      setStatus(`Refreshed: ${success} OK, ${failed} failed, ${newArticles} new`);
    } else {
      setStatus(`Refreshed ${success} feeds, ${newArticles} new articles`);
    }

    // Refresh UI
    await refreshUI();

    // Auto-save to file
    scheduleSave();

  } catch (error) {
    console.error('Refresh failed:', error);
    setStatus(`Refresh failed: ${error.message}`);
  } finally {
    state.isLoading = false;
    elements.btnRefresh.disabled = false;
  }
}

/**
 * Handle search input
 */
async function handleSearch() {
  const query = elements.searchInput.value.trim();
  await setSearchQuery(query);

  if (query) {
    setStatus(`Searching: "${query}"`);
  } else {
    setStatus('Ready');
  }
}

/**
 * Handle keyboard shortcuts
 */
function handleKeyDown(e) {
  // Don't capture when typing in inputs (except Escape)
  if (e.target.matches('input, textarea') && e.key !== 'Escape') {
    return;
  }

  // Handle 'g' + letter combinations
  if (state.pendingGKey) {
    state.pendingGKey = false;
    handleGKeyCombo(e);
    return;
  }

  switch (e.key) {
    // Navigation
    case 'j':
      e.preventDefault();
      selectNext();
      break;
    case 'k':
      e.preventDefault();
      selectPrevious();
      break;
    case 'n':
      e.preventDefault();
      selectNextUnread();
      break;
    case 'o':
    case 'Enter':
      if (!e.target.matches('input, textarea, button')) {
        e.preventDefault();
        toggleExpand();
      }
      break;

    // Actions
    case 'v':
      e.preventDefault();
      openOriginal();
      break;
    case 'm':
      e.preventDefault();
      toggleSelectedRead();
      break;
    case 'r':
      if (!e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        handleRefresh();
      }
      break;

    // Views (start 'g' sequence)
    case 'g':
      e.preventDefault();
      state.pendingGKey = true;
      // Cancel pending if no second key within 1 second
      setTimeout(() => { state.pendingGKey = false; }, 1000);
      break;

    // Utility
    case '/':
      e.preventDefault();
      elements.searchInput.focus();
      break;
    case '?':
      e.preventDefault();
      showHelpModal();
      break;
    case 'Escape':
      hideHelpModal();
      hideAddFeedModal();
      if (elements.searchInput.value) {
        elements.searchInput.value = '';
        clearSearch();
      }
      break;
  }
}

/**
 * Handle 'g' + letter key combinations
 */
function handleGKeyCombo(e) {
  e.preventDefault();

  switch (e.key) {
    case 'a':
      showAll();
      break;
    case 'u':
      showUnread();
      break;
    case 't':
      focusTagBar();
      break;
    case 'f':
      focusFeedList();
      break;
  }
}

/**
 * Show help modal
 */
function showHelpModal() {
  elements.helpModal.showModal();
}

/**
 * Hide help modal
 */
function hideHelpModal() {
  elements.helpModal.close();
}

/**
 * Handle OPML file import
 */
async function handleOpmlImport(e) {
  const file = e.target.files?.[0];
  if (!file) return;

  setStatus('Importing OPML...');

  try {
    // Read file content
    const content = await readOPMLFile(file);

    // Import feeds
    const { imported, failed, errors } = await importOPML(content, (progress) => {
      setStatus(`Importing ${progress.current}/${progress.total}: ${progress.feed}`);
    });

    // Show result
    if (failed > 0) {
      setStatus(`Imported ${imported} feeds, ${failed} failed`);
      if (errors.length > 0) {
        console.warn('OPML import errors:', errors);
      }
    } else {
      setStatus(`Imported ${imported} feeds successfully`);
    }

    // Refresh UI
    await refreshUI();

    // Auto-save to file
    scheduleSave();

  } catch (error) {
    console.error('OPML import failed:', error);
    setStatus(`Import failed: ${error.message}`);
  }

  // Reset input
  e.target.value = '';
}

/**
 * Handle OPML export
 */
async function handleOpmlExport() {
  setStatus('Exporting OPML...');

  try {
    await exportOPML();
    setStatus('OPML exported successfully');
  } catch (error) {
    console.error('OPML export failed:', error);
    setStatus(`Export failed: ${error.message}`);
  }
}

/**
 * Set status bar message
 */
function setStatus(message) {
  if (elements.statusMessage) {
    elements.statusMessage.textContent = message;
  }
}

/**
 * Format time for display
 */
function formatTime(date) {
  const now = new Date();
  const diff = now - date;

  if (diff < 60000) return 'just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;

  return date.toLocaleDateString();
}

/**
 * Export utilities for modules
 */
export { setStatus, formatTime };

// Initialize on DOM ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
