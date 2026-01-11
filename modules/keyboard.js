/**
 * Keyboard Module
 * Handles all keyboard shortcuts and navigation
 */

// ============================================
// State
// ============================================

const state = {
  pendingGKey: false,  // For 'g' + letter sequences
  gKeyTimeout: null,
  handlers: {}         // Registered action handlers
};

// ============================================
// Shortcut Definitions
// ============================================

const shortcuts = {
  // Navigation
  'j': 'selectNext',
  'k': 'selectPrevious',
  'n': 'selectNextUnread',
  'o': 'toggleExpand',
  'Enter': 'toggleExpand',
  'v': 'openOriginal',
  'm': 'toggleRead',

  // Actions
  'r': 'refresh',
  '/': 'focusSearch',
  '?': 'showHelp',
  'Escape': 'escape',

  // 'g' prefix commands
  'g': 'startGSequence'
};

const gShortcuts = {
  'a': 'showAll',
  'u': 'showUnread',
  't': 'focusTagBar',
  'f': 'focusFeedList'
};

// ============================================
// Initialization
// ============================================

/**
 * Initialize keyboard module
 * @param {object} handlers - Object mapping action names to handler functions
 */
export function initKeyboard(handlers) {
  state.handlers = handlers;

  // Set up event listener
  document.addEventListener('keydown', handleKeyDown);

  console.log('Keyboard: Initialized');
}

/**
 * Cleanup keyboard module
 */
export function destroyKeyboard() {
  document.removeEventListener('keydown', handleKeyDown);
  clearGKeyTimeout();
}

// ============================================
// Event Handling
// ============================================

/**
 * Handle keydown events
 * @param {KeyboardEvent} e
 */
function handleKeyDown(e) {
  // Don't capture when typing in inputs (except Escape)
  if (isInputFocused() && e.key !== 'Escape') {
    return;
  }

  // Handle 'g' + letter combinations
  if (state.pendingGKey) {
    handleGKeyCombo(e);
    return;
  }

  const action = shortcuts[e.key];

  if (!action) return;

  // Check for modifier keys that should pass through
  if ((e.key === 'r' && (e.ctrlKey || e.metaKey))) {
    return; // Let browser refresh through
  }

  e.preventDefault();

  if (action === 'startGSequence') {
    startGSequence();
  } else {
    executeAction(action);
  }
}

/**
 * Handle 'g' + letter key combinations
 * @param {KeyboardEvent} e
 */
function handleGKeyCombo(e) {
  clearGKeyTimeout();
  state.pendingGKey = false;

  const action = gShortcuts[e.key];

  if (action) {
    e.preventDefault();
    executeAction(action);
  }
}

/**
 * Start 'g' key sequence
 */
function startGSequence() {
  state.pendingGKey = true;

  // Cancel pending if no second key within 1 second
  state.gKeyTimeout = setTimeout(() => {
    state.pendingGKey = false;
  }, 1000);
}

/**
 * Clear 'g' key timeout
 */
function clearGKeyTimeout() {
  if (state.gKeyTimeout) {
    clearTimeout(state.gKeyTimeout);
    state.gKeyTimeout = null;
  }
}

/**
 * Execute an action by name
 * @param {string} action
 */
function executeAction(action) {
  const handler = state.handlers[action];
  if (handler && typeof handler === 'function') {
    handler();
  } else {
    console.warn(`Keyboard: No handler for action "${action}"`);
  }
}

// ============================================
// Utilities
// ============================================

/**
 * Check if focus is on an input element
 * @returns {boolean}
 */
function isInputFocused() {
  const active = document.activeElement;
  return active && (
    active.tagName === 'INPUT' ||
    active.tagName === 'TEXTAREA' ||
    active.isContentEditable
  );
}

/**
 * Get all registered shortcuts for help display
 * @returns {object[]}
 */
export function getShortcuts() {
  return [
    {
      category: 'Navigation',
      shortcuts: [
        { key: 'j', description: 'Next article' },
        { key: 'k', description: 'Previous article' },
        { key: 'n', description: 'Next unread article' },
        { key: 'o / Enter', description: 'Expand/collapse article' },
        { key: 'v', description: 'Open original in new tab' }
      ]
    },
    {
      category: 'Actions',
      shortcuts: [
        { key: 'm', description: 'Toggle read/unread' },
        { key: 'r', description: 'Refresh all feeds' },
        { key: '/', description: 'Focus search' },
        { key: 'Esc', description: 'Close/clear' },
        { key: '?', description: 'Show this help' }
      ]
    },
    {
      category: 'Views',
      shortcuts: [
        { key: 'g a', description: 'Show all articles' },
        { key: 'g u', description: 'Show unread only' },
        { key: 'g t', description: 'Focus tag bar' },
        { key: 'g f', description: 'Focus feed list' }
      ]
    }
  ];
}

/**
 * Check if keyboard module is active
 * @returns {boolean}
 */
export function isKeyboardActive() {
  return !isInputFocused();
}
