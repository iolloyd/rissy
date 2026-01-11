/**
 * Search Module
 * Handles article searching with highlighting and result tracking
 */

import { searchArticles as searchInArticles } from './articles.js';
import { getAllFeeds } from './feeds.js';

// ============================================
// State
// ============================================

const state = {
  query: '',
  results: [],
  resultCount: 0,
  isSearching: false
};

// ============================================
// Core Search
// ============================================

/**
 * Perform search across articles
 * @param {string} query - Search query
 * @param {object} options - Search options
 * @returns {Promise<{ results: Article[], count: number }>}
 */
export async function search(query, options = {}) {
  state.query = query.trim();
  state.isSearching = true;

  try {
    if (!state.query) {
      state.results = [];
      state.resultCount = 0;
      return { results: [], count: 0 };
    }

    // Use the article search function
    const results = await searchInArticles(state.query, options);

    state.results = results;
    state.resultCount = results.length;

    return {
      results,
      count: results.length
    };

  } finally {
    state.isSearching = false;
  }
}

/**
 * Clear search state
 */
export function clearSearch() {
  state.query = '';
  state.results = [];
  state.resultCount = 0;
  state.isSearching = false;
}

// ============================================
// Search Matching
// ============================================

/**
 * Check if text matches query
 * @param {string} text - Text to search in
 * @param {string} query - Search query
 * @returns {boolean}
 */
export function matchesQuery(text, query) {
  if (!text || !query) return false;
  return text.toLowerCase().includes(query.toLowerCase());
}

/**
 * Get match positions in text
 * @param {string} text - Text to search in
 * @param {string} query - Search query
 * @returns {Array<{ start: number, end: number }>}
 */
export function getMatchPositions(text, query) {
  if (!text || !query) return [];

  const positions = [];
  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  let pos = 0;

  while ((pos = lowerText.indexOf(lowerQuery, pos)) !== -1) {
    positions.push({
      start: pos,
      end: pos + query.length
    });
    pos += query.length;
  }

  return positions;
}

// ============================================
// Highlighting
// ============================================

/**
 * Highlight matches in text
 * @param {string} text - Text to highlight
 * @param {string} query - Search query
 * @param {string} highlightClass - CSS class for highlight
 * @returns {string} HTML with highlighted matches
 */
export function highlightMatches(text, query, highlightClass = 'search-highlight') {
  if (!text || !query) return escapeHtml(text || '');

  const positions = getMatchPositions(text, query);
  if (positions.length === 0) return escapeHtml(text);

  let result = '';
  let lastEnd = 0;

  for (const pos of positions) {
    // Add text before match
    result += escapeHtml(text.slice(lastEnd, pos.start));
    // Add highlighted match
    result += `<mark class="${highlightClass}">${escapeHtml(text.slice(pos.start, pos.end))}</mark>`;
    lastEnd = pos.end;
  }

  // Add remaining text
  result += escapeHtml(text.slice(lastEnd));

  return result;
}

/**
 * Highlight matches in article fields
 * @param {object} article - Article object
 * @param {string} query - Search query
 * @returns {object} Article with highlighted fields
 */
export function highlightArticle(article, query) {
  if (!query) return article;

  return {
    ...article,
    titleHighlighted: highlightMatches(article.title, query),
    snippetHighlighted: highlightMatches(article.snippet, query)
  };
}

// ============================================
// Search Suggestions (Future Enhancement)
// ============================================

/**
 * Get search suggestions based on recent searches
 * @param {string} partial - Partial query
 * @returns {string[]}
 */
export function getSuggestions(partial) {
  // Placeholder for future implementation
  return [];
}

// ============================================
// State Access
// ============================================

/**
 * Get current search state
 * @returns {object}
 */
export function getSearchState() {
  return { ...state };
}

/**
 * Get current query
 * @returns {string}
 */
export function getCurrentQuery() {
  return state.query;
}

/**
 * Get result count
 * @returns {number}
 */
export function getResultCount() {
  return state.resultCount;
}

/**
 * Check if currently searching
 * @returns {boolean}
 */
export function isSearching() {
  return state.isSearching;
}

// ============================================
// Utilities
// ============================================

/**
 * Escape HTML entities
 * @param {string} str
 * @returns {string}
 */
function escapeHtml(str) {
  if (!str) return '';
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

/**
 * Debounce function for search input
 * @param {Function} fn - Function to debounce
 * @param {number} delay - Delay in ms
 * @returns {Function}
 */
export function debounceSearch(fn, delay = 150) {
  let timeoutId;
  return (...args) => {
    clearTimeout(timeoutId);
    timeoutId = setTimeout(() => fn(...args), delay);
  };
}
