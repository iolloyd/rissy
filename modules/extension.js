/**
 * Extension Communication Module
 * Handles detection and messaging with the Rissy browser extension
 */

// ============================================
// State
// ============================================

let extensionId = null;
let extensionAvailable = false;
let extensionVersion = null;

// Known extension IDs (can be updated after publishing)
const KNOWN_EXTENSION_IDS = [
  'acfmlkbkmhpdhdedbjdenlcajdlnhhgn'  // Local development ID
];

// ============================================
// Extension Detection
// ============================================

/**
 * Check if extension is available
 * @returns {Promise<boolean>}
 */
export async function detectExtension() {
  // Check if Chrome runtime is available
  if (typeof chrome === 'undefined' || !chrome.runtime) {
    console.log('Extension: Chrome runtime not available');
    return false;
  }

  // Try known extension IDs first
  for (const id of KNOWN_EXTENSION_IDS) {
    if (await pingExtension(id)) {
      extensionId = id;
      extensionAvailable = true;
      return true;
    }
  }

  // Try to find extension by querying all installed extensions
  // This works because our manifest has externally_connectable for localhost
  const testIds = await findExtensionId();
  if (testIds) {
    extensionId = testIds;
    extensionAvailable = true;
    return true;
  }

  console.log('Extension: Not detected');
  return false;
}

/**
 * Ping extension to check if it's available
 * @param {string} id - Extension ID to ping
 * @returns {Promise<boolean>}
 */
async function pingExtension(id) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(id, { type: 'PING' }, (response) => {
        if (chrome.runtime.lastError) {
          resolve(false);
          return;
        }
        if (response?.success) {
          extensionVersion = response.version;
          console.log(`Extension: Found v${extensionVersion}`);
          resolve(true);
        } else {
          resolve(false);
        }
      });
    } catch (e) {
      resolve(false);
    }
  });
}

/**
 * Try to find extension ID from DOM or localStorage
 * @returns {Promise<string|null>}
 */
async function findExtensionId() {
  // Check if extension ID was stored previously
  const storedId = localStorage.getItem('rissy_extension_id');
  if (storedId && await pingExtension(storedId)) {
    return storedId;
  }

  // Look for extension ID in page (extension might inject it)
  const extensionMeta = document.querySelector('meta[name="rissy-extension-id"]');
  if (extensionMeta) {
    const id = extensionMeta.content;
    if (await pingExtension(id)) {
      localStorage.setItem('rissy_extension_id', id);
      return id;
    }
  }

  return null;
}

/**
 * Check if extension is currently available
 * @returns {boolean}
 */
export function isExtensionAvailable() {
  return extensionAvailable;
}

/**
 * Get extension version
 * @returns {string|null}
 */
export function getExtensionVersion() {
  return extensionVersion;
}

// ============================================
// Article Fetching
// ============================================

/**
 * Fetch full article content via extension
 * @param {string} url - Article URL
 * @returns {Promise<{ success: boolean, content?: string, title?: string, author?: string, error?: string }>}
 */
export async function fetchFullArticle(url) {
  if (!extensionAvailable || !extensionId) {
    return { success: false, error: 'Extension not available' };
  }

  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(
        extensionId,
        { type: 'FETCH_ARTICLE', url },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({
              success: false,
              error: chrome.runtime.lastError.message
            });
            return;
          }
          resolve(response || { success: false, error: 'No response' });
        }
      );
    } catch (e) {
      resolve({ success: false, error: e.message });
    }
  });
}

/**
 * Fetch RSS feed via extension (CORS bypass)
 * @param {string} url - Feed URL
 * @param {object} options - Fetch options (etag, lastModified)
 * @returns {Promise<{ success: boolean, content?: string, notModified?: boolean, error?: string }>}
 */
export async function fetchFeedViaExtension(url, options = {}) {
  if (!extensionAvailable || !extensionId) {
    return { success: false, error: 'Extension not available' };
  }

  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(
        extensionId,
        { type: 'FETCH_FEED', url, options },
        (response) => {
          if (chrome.runtime.lastError) {
            resolve({
              success: false,
              error: chrome.runtime.lastError.message
            });
            return;
          }
          resolve(response || { success: false, error: 'No response' });
        }
      );
    } catch (e) {
      resolve({ success: false, error: e.message });
    }
  });
}

// ============================================
// Manual Extension ID Setup
// ============================================

/**
 * Set extension ID manually (for development)
 * @param {string} id - Extension ID
 */
export async function setExtensionId(id) {
  if (await pingExtension(id)) {
    extensionId = id;
    extensionAvailable = true;
    localStorage.setItem('rissy_extension_id', id);
    return true;
  }
  return false;
}

/**
 * Clear stored extension ID
 */
export function clearExtensionId() {
  localStorage.removeItem('rissy_extension_id');
  extensionId = null;
  extensionAvailable = false;
  extensionVersion = null;
}

// ============================================
// Initialization
// ============================================

/**
 * Initialize extension module
 * @returns {Promise<boolean>} - Whether extension is available
 */
export async function initExtension() {
  const available = await detectExtension();

  if (available) {
    console.log(`Extension: Initialized (v${extensionVersion})`);
  } else {
    console.log('Extension: Running without extension');
  }

  return available;
}
