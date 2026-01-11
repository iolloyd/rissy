/**
 * Storage Module
 * Handles IndexedDB for caching and File System Access API for persistence
 */

const DB_NAME = 'rissy';
const DB_VERSION = 1;
const STORES = {
  feeds: 'feeds',
  articles: 'articles',
  settings: 'settings'
};

let db = null;
let fileHandle = null;

// ============================================
// IndexedDB Operations
// ============================================

/**
 * Open IndexedDB database
 * @returns {Promise<IDBDatabase>}
 */
export async function openDB() {
  if (db) return db;

  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onerror = () => {
      console.error('Storage: Failed to open IndexedDB', request.error);
      reject(request.error);
    };

    request.onsuccess = () => {
      db = request.result;
      console.log('Storage: IndexedDB opened');
      resolve(db);
    };

    request.onupgradeneeded = (event) => {
      const database = event.target.result;
      console.log('Storage: Upgrading IndexedDB schema');

      // Feeds store
      if (!database.objectStoreNames.contains(STORES.feeds)) {
        const feedStore = database.createObjectStore(STORES.feeds, { keyPath: 'id' });
        feedStore.createIndex('url', 'url', { unique: true });
        feedStore.createIndex('tags', 'tags', { multiEntry: true });
      }

      // Articles store
      if (!database.objectStoreNames.contains(STORES.articles)) {
        const articleStore = database.createObjectStore(STORES.articles, { keyPath: 'id' });
        articleStore.createIndex('feedId', 'feedId', { unique: false });
        articleStore.createIndex('published', 'published', { unique: false });
        articleStore.createIndex('read', 'read', { unique: false });
        articleStore.createIndex('url', 'url', { unique: true });
      }

      // Settings store
      if (!database.objectStoreNames.contains(STORES.settings)) {
        database.createObjectStore(STORES.settings, { keyPath: 'key' });
      }
    };
  });
}

/**
 * Get all items from a store
 * @param {string} storeName
 * @returns {Promise<Array>}
 */
export async function getAll(storeName) {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const tx = database.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const request = store.getAll();

    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Get a single item by key
 * @param {string} storeName
 * @param {string} key
 * @returns {Promise<Object|undefined>}
 */
export async function get(storeName, key) {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const tx = database.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const request = store.get(key);

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Get items by index
 * @param {string} storeName
 * @param {string} indexName
 * @param {IDBKeyRange|any} query
 * @returns {Promise<Array>}
 */
export async function getByIndex(storeName, indexName, query) {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const tx = database.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const index = store.index(indexName);
    const request = index.getAll(query);

    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

/**
 * Put (insert or update) an item
 * @param {string} storeName
 * @param {Object} item
 * @returns {Promise<void>}
 */
export async function put(storeName, item) {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const tx = database.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const request = store.put(item);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

/**
 * Put multiple items in a single transaction
 * @param {string} storeName
 * @param {Array} items
 * @returns {Promise<void>}
 */
export async function putMany(storeName, items) {
  if (!items.length) return;

  const database = await openDB();

  return new Promise((resolve, reject) => {
    const tx = database.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);

    items.forEach(item => store.put(item));

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Delete an item by key
 * @param {string} storeName
 * @param {string} key
 * @returns {Promise<void>}
 */
export async function remove(storeName, key) {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const tx = database.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const request = store.delete(key);

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

/**
 * Delete multiple items by keys
 * @param {string} storeName
 * @param {Array<string>} keys
 * @returns {Promise<void>}
 */
export async function removeMany(storeName, keys) {
  if (!keys.length) return;

  const database = await openDB();

  return new Promise((resolve, reject) => {
    const tx = database.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);

    keys.forEach(key => store.delete(key));

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Clear all items from a store
 * @param {string} storeName
 * @returns {Promise<void>}
 */
export async function clear(storeName) {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const tx = database.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const request = store.clear();

    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

/**
 * Count items in a store
 * @param {string} storeName
 * @param {string} [indexName] - Optional index to count by
 * @param {IDBKeyRange|any} [query] - Optional query for index
 * @returns {Promise<number>}
 */
export async function count(storeName, indexName, query) {
  const database = await openDB();

  return new Promise((resolve, reject) => {
    const tx = database.transaction(storeName, 'readonly');
    const store = tx.objectStore(storeName);
    const target = indexName ? store.index(indexName) : store;
    const request = query ? target.count(query) : target.count();

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// ============================================
// File System Access API
// ============================================

/**
 * Check if File System Access API is supported
 * @returns {boolean}
 */
export function hasFileSystemAccess() {
  return 'showSaveFilePicker' in window && 'showOpenFilePicker' in window;
}

/**
 * Request a file handle from user
 * @param {boolean} [create=false] - If true, create new file; if false, open existing
 * @returns {Promise<FileSystemFileHandle|null>}
 */
export async function requestFileHandle(create = false) {
  if (!hasFileSystemAccess()) {
    console.warn('Storage: File System Access API not supported');
    return null;
  }

  const options = {
    types: [{
      description: 'Rissy Data',
      accept: { 'application/json': ['.json'] }
    }],
    suggestedName: 'rissy-data.json'
  };

  try {
    if (create) {
      fileHandle = await window.showSaveFilePicker(options);
    } else {
      const [handle] = await window.showOpenFilePicker(options);
      fileHandle = handle;
    }
    console.log('Storage: File handle acquired');
    return fileHandle;
  } catch (error) {
    if (error.name === 'AbortError') {
      console.log('Storage: File picker cancelled');
      return null;
    }
    throw error;
  }
}

/**
 * Get the current file handle
 * @returns {FileSystemFileHandle|null}
 */
export function getFileHandle() {
  return fileHandle;
}

/**
 * Set the file handle (e.g., from stored reference)
 * @param {FileSystemFileHandle} handle
 */
export function setFileHandle(handle) {
  fileHandle = handle;
}

/**
 * Check if we have a valid file handle
 * @returns {boolean}
 */
export function hasFileHandle() {
  return fileHandle !== null;
}

/**
 * Save data to file
 * @param {Object} data
 * @returns {Promise<boolean>}
 */
export async function saveToFile(data) {
  if (!fileHandle) {
    console.warn('Storage: No file handle available');
    return false;
  }

  try {
    // Verify we still have permission
    const permission = await fileHandle.queryPermission({ mode: 'readwrite' });
    if (permission !== 'granted') {
      const newPermission = await fileHandle.requestPermission({ mode: 'readwrite' });
      if (newPermission !== 'granted') {
        console.warn('Storage: File permission denied');
        return false;
      }
    }

    const writable = await fileHandle.createWritable();
    const json = JSON.stringify(data, null, 2);
    await writable.write(json);
    await writable.close();

    console.log('Storage: Saved to file');
    return true;
  } catch (error) {
    console.error('Storage: Failed to save to file', error);
    return false;
  }
}

/**
 * Load data from file
 * @returns {Promise<Object|null>}
 */
export async function loadFromFile() {
  if (!fileHandle) {
    console.warn('Storage: No file handle available');
    return null;
  }

  try {
    // Verify we still have permission
    const permission = await fileHandle.queryPermission({ mode: 'read' });
    if (permission !== 'granted') {
      const newPermission = await fileHandle.requestPermission({ mode: 'read' });
      if (newPermission !== 'granted') {
        console.warn('Storage: File permission denied');
        return null;
      }
    }

    const file = await fileHandle.getFile();
    const text = await file.text();
    const data = JSON.parse(text);

    console.log('Storage: Loaded from file');
    return data;
  } catch (error) {
    console.error('Storage: Failed to load from file', error);
    return null;
  }
}

// ============================================
// Fallback: Manual Download/Upload
// ============================================

/**
 * Download data as JSON file (fallback for browsers without File System Access)
 * @param {Object} data
 * @param {string} [filename='rissy-data.json']
 */
export function downloadAsFile(data, filename = 'rissy-data.json') {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();

  URL.revokeObjectURL(url);
  console.log('Storage: Downloaded as file');
}

/**
 * Upload and parse JSON file (fallback)
 * @param {File} file
 * @returns {Promise<Object>}
 */
export async function uploadFromFile(file) {
  const text = await file.text();
  const data = JSON.parse(text);
  console.log('Storage: Uploaded from file');
  return data;
}

// ============================================
// High-Level Data Operations
// ============================================

/**
 * Current data version for migrations
 */
const CURRENT_DATA_VERSION = 2;

/**
 * Default data structure
 */
const DEFAULT_DATA = {
  version: CURRENT_DATA_VERSION,
  settings: {
    refreshInterval: 900000, // 15 minutes
    articlesPerFeed: 100,
    theme: 'dark'
  },
  feeds: [],
  articles: []
};

/**
 * Migrate data from older versions
 * @param {Object} data - Data to migrate
 * @returns {Object} - Migrated data
 */
function migrateData(data) {
  if (!data || !data.version) {
    // No version, assume it's current format
    data.version = CURRENT_DATA_VERSION;
    return data;
  }

  let version = data.version;

  // Migration from v1 to v2
  if (version === 1) {
    console.log('Storage: Migrating data from v1 to v2');
    // v2 adds lastError tracking to feeds
    if (data.feeds) {
      data.feeds = data.feeds.map(feed => ({
        ...feed,
        lastError: feed.lastError || null,
        errorCount: feed.errorCount || 0
      }));
    }
    version = 2;
  }

  // Add future migrations here
  // if (version === 2) { ... version = 3; }

  data.version = version;
  return data;
}

/**
 * Get all data from IndexedDB
 * @returns {Promise<Object>}
 */
export async function getAllData() {
  const [feeds, articles, settingsArray] = await Promise.all([
    getAll(STORES.feeds),
    getAll(STORES.articles),
    getAll(STORES.settings)
  ]);

  // Convert settings array to object
  const settings = { ...DEFAULT_DATA.settings };
  settingsArray.forEach(item => {
    settings[item.key] = item.value;
  });

  return {
    version: 1,
    settings,
    feeds,
    articles
  };
}

/**
 * Import data into IndexedDB
 * @param {Object} data
 * @returns {Promise<void>}
 */
export async function importData(data) {
  // Validate data structure
  if (!data || typeof data !== 'object') {
    throw new Error('Invalid data format');
  }

  const { feeds = [], articles = [], settings = {} } = data;

  // Clear existing data
  await Promise.all([
    clear(STORES.feeds),
    clear(STORES.articles),
    clear(STORES.settings)
  ]);

  // Import feeds and articles
  await Promise.all([
    putMany(STORES.feeds, feeds),
    putMany(STORES.articles, articles)
  ]);

  // Import settings
  const settingsItems = Object.entries(settings).map(([key, value]) => ({
    key,
    value
  }));
  await putMany(STORES.settings, settingsItems);

  console.log(`Storage: Imported ${feeds.length} feeds, ${articles.length} articles`);
}

/**
 * Get a setting value
 * @param {string} key
 * @param {any} [defaultValue]
 * @returns {Promise<any>}
 */
export async function getSetting(key, defaultValue) {
  const item = await get(STORES.settings, key);
  return item ? item.value : defaultValue;
}

/**
 * Set a setting value
 * @param {string} key
 * @param {any} value
 * @returns {Promise<void>}
 */
export async function setSetting(key, value) {
  await put(STORES.settings, { key, value });
}

// ============================================
// File Handle Persistence
// ============================================

const FILE_HANDLE_KEY = 'fileHandle';

/**
 * Store file handle in IndexedDB for persistence across page loads
 * @returns {Promise<void>}
 */
export async function persistFileHandle() {
  if (!fileHandle) return;

  try {
    await put(STORES.settings, {
      key: FILE_HANDLE_KEY,
      value: fileHandle
    });
    console.log('Storage: File handle persisted');
  } catch (error) {
    console.warn('Storage: Failed to persist file handle', error);
  }
}

/**
 * Restore file handle from IndexedDB
 * @returns {Promise<boolean>} - True if handle was restored
 */
export async function restoreFileHandle() {
  try {
    const item = await get(STORES.settings, FILE_HANDLE_KEY);
    if (item && item.value) {
      fileHandle = item.value;

      // Verify we still have permission
      const permission = await fileHandle.queryPermission({ mode: 'readwrite' });
      if (permission === 'granted') {
        console.log('Storage: File handle restored with permission');
        return true;
      } else {
        console.log('Storage: File handle restored but needs permission');
        // Will need to request permission when user interacts
        return true;
      }
    }
    return false;
  } catch (error) {
    console.warn('Storage: Failed to restore file handle', error);
    return false;
  }
}

/**
 * Clear the persisted file handle
 * @returns {Promise<void>}
 */
export async function clearFileHandle() {
  fileHandle = null;
  try {
    await remove(STORES.settings, FILE_HANDLE_KEY);
    console.log('Storage: File handle cleared');
  } catch (error) {
    console.warn('Storage: Failed to clear file handle', error);
  }
}

/**
 * Request file permission (for restored handles)
 * @returns {Promise<boolean>}
 */
export async function requestFilePermission() {
  if (!fileHandle) return false;

  try {
    const permission = await fileHandle.requestPermission({ mode: 'readwrite' });
    return permission === 'granted';
  } catch (error) {
    console.warn('Storage: Failed to request permission', error);
    return false;
  }
}

// ============================================
// Auto-save with debounce
// ============================================

let saveTimeout = null;
const SAVE_DEBOUNCE_MS = 500;
let saveCallbacks = [];

/**
 * Schedule a save to file (debounced)
 * @param {Function} [callback] - Optional callback after save
 */
export function scheduleSave(callback) {
  if (callback) {
    saveCallbacks.push(callback);
  }

  if (saveTimeout) {
    clearTimeout(saveTimeout);
  }

  saveTimeout = setTimeout(async () => {
    if (hasFileHandle()) {
      const data = await getAllData();
      const success = await saveToFile(data);

      // Call all pending callbacks
      const callbacks = saveCallbacks;
      saveCallbacks = [];
      callbacks.forEach(cb => cb(success));
    }
  }, SAVE_DEBOUNCE_MS);
}

/**
 * Force an immediate save (bypasses debounce)
 * @returns {Promise<boolean>}
 */
export async function forceSave() {
  if (saveTimeout) {
    clearTimeout(saveTimeout);
    saveTimeout = null;
  }

  if (!hasFileHandle()) {
    return false;
  }

  const data = await getAllData();
  return await saveToFile(data);
}

// ============================================
// Initialize
// ============================================

/**
 * Initialize storage module
 * @returns {Promise<{ hasData: boolean, hasFile: boolean }>}
 */
export async function initStorage() {
  await openDB();

  // Try to restore file handle
  const hasFile = await restoreFileHandle();

  // Check if we have any data
  const feedCount = await count(STORES.feeds);
  const hasData = feedCount > 0;

  console.log(`Storage: Initialized (hasData: ${hasData}, hasFile: ${hasFile})`);

  return { hasData, hasFile };
}

/**
 * Load data from file and import into IndexedDB
 * @returns {Promise<{ success: boolean, feedCount: number, articleCount: number }>}
 */
export async function loadAndImportFromFile() {
  const data = await loadFromFile();

  if (!data) {
    return { success: false, feedCount: 0, articleCount: 0 };
  }

  // Migrate if needed
  const migrated = migrateData(data);

  // Import into IndexedDB
  await importData(migrated);

  return {
    success: true,
    feedCount: migrated.feeds?.length || 0,
    articleCount: migrated.articles?.length || 0
  };
}

// Export store names for use in other modules
export { STORES };
