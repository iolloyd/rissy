/**
 * UI Module
 * Handles rendering and state management
 */

import { getAllFeeds, getAllTags, getUnreadCount, getTotalUnreadCount, getUnreadCountByTag, getAllUnreadCounts, removeFeed, refreshFeed } from './feeds.js';
import { getAllArticles, getArticlesByFeed, markRead, toggleRead, searchArticles, markAllRead, updateArticle } from './articles.js';
import { scheduleSave } from './storage.js';
import { isExtensionAvailable, fetchFullArticle } from './extension.js';

// ============================================
// State
// ============================================

const state = {
  feeds: [],
  articles: [],
  tags: [],
  unreadCounts: new Map(),
  currentView: 'all',           // 'all' | 'unread' | tag name
  currentFeedId: null,          // Selected feed ID or null for all
  selectedIndex: -1,            // Currently selected article index
  expandedArticleId: null,      // Currently expanded article ID
  searchQuery: '',
  isLoading: false
};

// DOM element cache
let elements = {};

// ============================================
// Initialization
// ============================================

/**
 * Initialize UI module
 * @param {object} domElements - Cached DOM elements from app.js
 */
export async function initUI(domElements) {
  elements = domElements;

  // Initial render
  await refreshUI();

  console.log('UI: Initialized');
}

/**
 * Refresh all UI data and render
 */
export async function refreshUI() {
  state.isLoading = true;

  try {
    // Load data
    const [feeds, tags, unreadCounts] = await Promise.all([
      getAllFeeds(),
      getAllTags(),
      getAllUnreadCounts()
    ]);

    state.feeds = feeds;
    state.tags = tags;
    state.unreadCounts = unreadCounts;

    // Load articles based on current view
    await loadArticles();

    // Render everything
    renderTagBar();
    renderFeedList();
    renderArticleList();
    updateCounts();

  } finally {
    state.isLoading = false;
  }
}

/**
 * Load articles based on current view/filter
 */
async function loadArticles() {
  let articles;

  if (state.searchQuery) {
    articles = await searchArticles(state.searchQuery, {
      feedId: state.currentFeedId,
      feedIds: state.currentView !== 'all' && state.currentView !== 'unread'
        ? state.feeds.filter(f => f.tags?.includes(state.currentView)).map(f => f.id)
        : null,
      unreadOnly: state.currentView === 'unread'
    });
  } else if (state.currentFeedId) {
    articles = await getArticlesByFeed(state.currentFeedId, {
      unreadOnly: state.currentView === 'unread'
    });
  } else if (state.currentView !== 'all' && state.currentView !== 'unread') {
    // Filter by tag
    const tagFeeds = state.feeds.filter(f => f.tags?.includes(state.currentView));
    const feedIds = tagFeeds.map(f => f.id);
    articles = await getAllArticles({ feedIds });
  } else {
    articles = await getAllArticles({
      unreadOnly: state.currentView === 'unread'
    });
  }

  state.articles = articles;

  // Reset selection if out of bounds
  if (state.selectedIndex >= articles.length) {
    state.selectedIndex = articles.length - 1;
  }

  // Clear expansion if article no longer in view
  if (state.expandedArticleId && !articles.find(a => a.id === state.expandedArticleId)) {
    state.expandedArticleId = null;
  }
}

// ============================================
// Rendering
// ============================================

/**
 * Render the tag bar
 */
function renderTagBar() {
  const tagBar = elements.tagBar;
  if (!tagBar) return;

  // Clear existing tags (except All)
  const allButton = tagBar.querySelector('[data-tag="all"]');
  tagBar.innerHTML = '';

  // Add "All" tag
  if (allButton) {
    tagBar.appendChild(allButton);
  } else {
    const allBtn = createTagButton('all', 'All');
    tagBar.appendChild(allBtn);
  }

  // Add "Unread" tag
  const unreadBtn = createTagButton('unread', 'Unread');
  tagBar.appendChild(unreadBtn);

  // Add user tags
  state.tags.forEach(tag => {
    const btn = createTagButton(tag, tag);
    tagBar.appendChild(btn);
  });

  // Update active state
  updateTagBarActive();
}

/**
 * Create a tag button element
 */
function createTagButton(value, label) {
  const btn = document.createElement('button');
  btn.className = 'tag';
  btn.dataset.tag = value;

  const labelSpan = document.createElement('span');
  labelSpan.textContent = label;
  btn.appendChild(labelSpan);

  const badge = document.createElement('span');
  badge.className = 'badge';
  badge.id = `badge-${value}`;
  badge.textContent = '0';
  btn.appendChild(badge);

  btn.addEventListener('click', () => handleTagClick(value));

  return btn;
}

/**
 * Update tag bar active states
 */
function updateTagBarActive() {
  const buttons = elements.tagBar?.querySelectorAll('.tag') || [];
  buttons.forEach(btn => {
    const isActive = btn.dataset.tag === state.currentView;
    btn.classList.toggle('active', isActive);
  });
}

/**
 * Render the feed list in sidebar
 */
function renderFeedList() {
  const feedList = elements.feedList;
  if (!feedList) return;

  feedList.innerHTML = '';

  if (state.feeds.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'feed-item';
    empty.style.color = 'var(--text-muted)';
    empty.textContent = 'No feeds yet';
    feedList.appendChild(empty);
    return;
  }

  state.feeds.forEach(feed => {
    const item = createFeedItem(feed);
    feedList.appendChild(item);
  });

  // Update feed count
  if (elements.feedCount) {
    elements.feedCount.textContent = state.feeds.length.toString();
  }
}

/**
 * Create a feed list item element
 */
function createFeedItem(feed) {
  const li = document.createElement('li');
  li.className = 'feed-item';
  li.dataset.feedId = feed.id;

  if (feed.lastError) {
    li.classList.add('has-error');
  }
  if (feed.id === state.currentFeedId) {
    li.classList.add('active');
  }

  const title = document.createElement('span');
  title.className = 'feed-title';
  title.textContent = feed.title;
  title.title = feed.lastError
    ? `${feed.title}\nError: ${feed.lastError}`
    : feed.title;
  li.appendChild(title);

  // Error indicator with retry button
  if (feed.lastError) {
    const errorBtn = document.createElement('button');
    errorBtn.className = 'feed-error-btn';
    errorBtn.textContent = '!';
    errorBtn.title = `Error: ${feed.lastError}\nClick to retry`;
    errorBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      handleRetryFeed(feed.id, feed.title);
    });
    li.appendChild(errorBtn);
  }

  const unreadCount = state.unreadCounts.get(feed.id) || 0;
  if (unreadCount > 0) {
    const badge = document.createElement('span');
    badge.className = 'feed-badge';
    badge.textContent = unreadCount.toString();
    li.appendChild(badge);
  }

  // Delete button (shows on hover)
  const deleteBtn = document.createElement('button');
  deleteBtn.className = 'feed-delete';
  deleteBtn.textContent = 'x';
  deleteBtn.title = 'Delete feed';
  deleteBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    handleDeleteFeed(feed.id, feed.title);
  });
  li.appendChild(deleteBtn);

  li.addEventListener('click', () => handleFeedClick(feed.id));

  return li;
}

/**
 * Handle retry for errored feed
 */
async function handleRetryFeed(feedId, feedTitle) {
  // Find the feed item and show loading state
  const feedItem = document.querySelector(`[data-feed-id="${feedId}"]`);
  const errorBtn = feedItem?.querySelector('.feed-error-btn');

  if (errorBtn) {
    errorBtn.textContent = '...';
    errorBtn.disabled = true;
  }

  try {
    const { newArticles } = await refreshFeed(feedId);
    console.log(`UI: Retried feed "${feedTitle}" - ${newArticles} new articles`);

    // Refresh UI to update state
    await refreshUI();
  } catch (error) {
    console.error(`Failed to retry feed "${feedTitle}":`, error);

    // Update error button
    if (errorBtn) {
      errorBtn.textContent = '!';
      errorBtn.disabled = false;
      errorBtn.title = `Error: ${error.message}\nClick to retry`;
    }
  }
}

/**
 * Handle feed deletion
 */
async function handleDeleteFeed(feedId, feedTitle) {
  const confirmed = confirm(`Delete "${feedTitle}" and all its articles?`);
  if (!confirmed) return;

  try {
    await removeFeed(feedId);

    // If we were viewing this feed, switch to all
    if (state.currentFeedId === feedId) {
      state.currentFeedId = null;
    }

    // Refresh UI
    await refreshUI();

    // Auto-save to file
    scheduleSave();

    console.log(`UI: Deleted feed ${feedId}`);
  } catch (error) {
    console.error('Failed to delete feed:', error);
    alert(`Failed to delete feed: ${error.message}`);
  }
}

/**
 * Render the article list
 */
function renderArticleList() {
  const articleList = elements.articleList;
  if (!articleList) return;

  articleList.innerHTML = '';

  if (state.articles.length === 0) {
    if (elements.emptyState) {
      elements.emptyState.hidden = false;
    }
    return;
  }

  if (elements.emptyState) {
    elements.emptyState.hidden = true;
  }

  state.articles.forEach((article, index) => {
    const item = createArticleItem(article, index);
    articleList.appendChild(item);
  });

  // Update selection visual
  updateArticleSelection();
}

/**
 * Create an article list item element
 */
function createArticleItem(article, index) {
  const li = document.createElement('li');
  li.className = 'article-item';
  li.dataset.articleId = article.id;
  li.dataset.index = index.toString();

  if (article.read) {
    li.classList.add('read');
  }
  if (article.id === state.expandedArticleId) {
    li.classList.add('expanded');
  }

  // Header row (always visible)
  const header = document.createElement('div');
  header.className = 'article-header-row';
  header.addEventListener('click', () => handleArticleClick(article.id, index));

  // Unread indicator
  const indicator = document.createElement('div');
  indicator.className = 'article-indicator';
  header.appendChild(indicator);

  // Content preview
  const preview = document.createElement('div');
  preview.className = 'article-content-preview';

  const title = document.createElement('div');
  title.className = 'article-title';
  title.textContent = article.title;
  preview.appendChild(title);

  const meta = document.createElement('div');
  meta.className = 'article-meta';

  // Find feed title
  const feed = state.feeds.find(f => f.id === article.feedId);
  const feedTitle = feed?.title || 'Unknown';

  meta.innerHTML = `
    <span class="article-feed">${escapeHtml(feedTitle)}</span>
    <span class="article-date">${formatRelativeTime(article.published)}</span>
  `;
  preview.appendChild(meta);

  if (article.snippet && !article.id === state.expandedArticleId) {
    const snippet = document.createElement('div');
    snippet.className = 'article-snippet';
    snippet.textContent = article.snippet;
    preview.appendChild(snippet);
  }

  header.appendChild(preview);
  li.appendChild(header);

  // Expanded content (hidden by default)
  const expanded = document.createElement('div');
  expanded.className = 'article-expanded';

  const content = document.createElement('div');
  content.className = 'article-full-content';
  content.innerHTML = article.fullContent || article.content || article.snippet || '';
  expanded.appendChild(content);

  const actions = document.createElement('div');
  actions.className = 'article-actions';

  const openBtn = document.createElement('button');
  openBtn.className = 'btn btn-secondary';
  openBtn.textContent = 'Open Original';
  openBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    window.open(article.url, '_blank');
  });
  actions.appendChild(openBtn);

  // Fetch Full Article button (only if extension available and article has URL)
  if (isExtensionAvailable() && article.url && !article.fullContent) {
    const fetchBtn = document.createElement('button');
    fetchBtn.className = 'btn btn-secondary btn-fetch-full';
    fetchBtn.textContent = 'Fetch Full Article';
    fetchBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      await handleFetchFullArticle(article.id, article.url, fetchBtn, content);
    });
    actions.appendChild(fetchBtn);
  }

  const toggleBtn = document.createElement('button');
  toggleBtn.className = 'btn btn-secondary';
  toggleBtn.textContent = article.read ? 'Mark Unread' : 'Mark Read';
  toggleBtn.addEventListener('click', async (e) => {
    e.stopPropagation();
    await handleToggleRead(article.id);
  });
  actions.appendChild(toggleBtn);

  expanded.appendChild(actions);
  li.appendChild(expanded);

  return li;
}

/**
 * Update counts in UI
 */
async function updateCounts() {
  // Total unread
  const totalUnread = await getTotalUnreadCount();

  // Update "All" badge
  const allBadge = document.getElementById('badge-all');
  if (allBadge) {
    allBadge.textContent = totalUnread.toString();
  }

  // Update "Unread" badge
  const unreadBadge = document.getElementById('badge-unread');
  if (unreadBadge) {
    unreadBadge.textContent = totalUnread.toString();
  }

  // Update tag badges
  for (const tag of state.tags) {
    const count = await getUnreadCountByTag(tag);
    const badge = document.getElementById(`badge-${tag}`);
    if (badge) {
      badge.textContent = count.toString();
    }
  }

  // Update article count in header
  if (elements.articleCount) {
    if (state.searchQuery) {
      // Show search result count
      const resultCount = state.articles.length;
      elements.articleCount.textContent = `${resultCount} result${resultCount !== 1 ? 's' : ''}`;
      elements.articleCount.classList.add('search-active');
    } else {
      const unreadInView = state.articles.filter(a => !a.read).length;
      elements.articleCount.textContent = `${unreadInView} unread`;
      elements.articleCount.classList.remove('search-active');
    }
  }

  // Update current view label
  if (elements.currentView) {
    let viewLabel = 'All Articles';
    if (state.searchQuery) {
      viewLabel = `Search: "${state.searchQuery}"`;
    } else if (state.currentFeedId) {
      const feed = state.feeds.find(f => f.id === state.currentFeedId);
      viewLabel = feed?.title || 'Unknown Feed';
    } else if (state.currentView === 'unread') {
      viewLabel = 'Unread Articles';
    } else if (state.currentView !== 'all') {
      viewLabel = `Tag: ${state.currentView}`;
    }
    elements.currentView.textContent = viewLabel;
  }
}

/**
 * Update article selection visual
 */
function updateArticleSelection() {
  const items = elements.articleList?.querySelectorAll('.article-item') || [];

  items.forEach((item, index) => {
    item.classList.toggle('selected', index === state.selectedIndex);
  });

  // Scroll selected into view
  if (state.selectedIndex >= 0 && items[state.selectedIndex]) {
    items[state.selectedIndex].scrollIntoView({ block: 'nearest' });
  }
}

// ============================================
// Event Handlers
// ============================================

/**
 * Handle tag bar click
 */
async function handleTagClick(tag) {
  state.currentView = tag;
  state.currentFeedId = null;
  state.selectedIndex = -1;
  state.expandedArticleId = null;

  await loadArticles();

  updateTagBarActive();
  renderFeedList();
  renderArticleList();
  await updateCounts();
}

/**
 * Handle feed sidebar click
 */
async function handleFeedClick(feedId) {
  if (state.currentFeedId === feedId) {
    // Clicking same feed - deselect
    state.currentFeedId = null;
  } else {
    state.currentFeedId = feedId;
  }

  state.selectedIndex = -1;
  state.expandedArticleId = null;

  await loadArticles();

  renderFeedList();
  renderArticleList();
  await updateCounts();
}

/**
 * Handle article click
 */
async function handleArticleClick(articleId, index) {
  // Update selection
  state.selectedIndex = index;

  // Toggle expansion
  if (state.expandedArticleId === articleId) {
    state.expandedArticleId = null;
  } else {
    state.expandedArticleId = articleId;

    // Mark as read
    const article = state.articles.find(a => a.id === articleId);
    if (article && !article.read) {
      await markRead(articleId);
      article.read = true;
      state.unreadCounts.set(article.feedId, (state.unreadCounts.get(article.feedId) || 1) - 1);

      // Auto-save to file
      scheduleSave();
    }
  }

  renderArticleList();
  await updateCounts();
}

/**
 * Handle fetch full article button
 */
async function handleFetchFullArticle(articleId, url, button, contentEl) {
  // Show loading state
  const originalText = button.textContent;
  button.textContent = 'Fetching...';
  button.disabled = true;

  try {
    const result = await fetchFullArticle(url);

    if (result.success && result.content) {
      // Update article in storage
      await updateArticle(articleId, {
        fullContent: result.content,
        fetchedTitle: result.title,
        fetchedAuthor: result.author
      });

      // Update article in state
      const article = state.articles.find(a => a.id === articleId);
      if (article) {
        article.fullContent = result.content;
      }

      // Update content display
      contentEl.innerHTML = result.content;

      // Remove the fetch button (content now loaded)
      button.remove();

      // Auto-save
      scheduleSave();

      console.log(`UI: Fetched full article for ${articleId}`);
    } else {
      throw new Error(result.error || 'Failed to fetch article');
    }
  } catch (error) {
    console.error('Failed to fetch full article:', error);

    // Show error state
    button.textContent = 'Fetch Failed';
    button.classList.add('btn-error');

    // Reset after 2 seconds
    setTimeout(() => {
      button.textContent = originalText;
      button.disabled = false;
      button.classList.remove('btn-error');
    }, 2000);
  }
}

/**
 * Handle toggle read button
 */
async function handleToggleRead(articleId) {
  const newState = await toggleRead(articleId);

  const article = state.articles.find(a => a.id === articleId);
  if (article) {
    article.read = newState;

    const currentCount = state.unreadCounts.get(article.feedId) || 0;
    state.unreadCounts.set(article.feedId, newState ? currentCount - 1 : currentCount + 1);
  }

  renderArticleList();
  await updateCounts();

  // Auto-save to file
  scheduleSave();
}

// ============================================
// Navigation
// ============================================

/**
 * Select next article
 */
export function selectNext() {
  if (state.articles.length === 0) return;

  if (state.selectedIndex < state.articles.length - 1) {
    state.selectedIndex++;
    updateArticleSelection();
  }
}

/**
 * Select previous article
 */
export function selectPrevious() {
  if (state.articles.length === 0) return;

  if (state.selectedIndex > 0) {
    state.selectedIndex--;
    updateArticleSelection();
  } else if (state.selectedIndex === -1 && state.articles.length > 0) {
    state.selectedIndex = 0;
    updateArticleSelection();
  }
}

/**
 * Select next unread article
 */
export function selectNextUnread() {
  const startIndex = state.selectedIndex + 1;

  for (let i = startIndex; i < state.articles.length; i++) {
    if (!state.articles[i].read) {
      state.selectedIndex = i;
      updateArticleSelection();
      return;
    }
  }

  // Wrap around
  for (let i = 0; i < startIndex; i++) {
    if (!state.articles[i].read) {
      state.selectedIndex = i;
      updateArticleSelection();
      return;
    }
  }
}

/**
 * Toggle expansion of selected article
 */
export async function toggleExpand() {
  if (state.selectedIndex < 0 || state.selectedIndex >= state.articles.length) {
    return;
  }

  const article = state.articles[state.selectedIndex];
  await handleArticleClick(article.id, state.selectedIndex);
}

/**
 * Open selected article in new tab
 */
export function openOriginal() {
  if (state.selectedIndex < 0 || state.selectedIndex >= state.articles.length) {
    return;
  }

  const article = state.articles[state.selectedIndex];
  if (article.url) {
    window.open(article.url, '_blank');
  }
}

/**
 * Toggle read state of selected article
 */
export async function toggleSelectedRead() {
  if (state.selectedIndex < 0 || state.selectedIndex >= state.articles.length) {
    return;
  }

  const article = state.articles[state.selectedIndex];
  await handleToggleRead(article.id);
}

// ============================================
// View Changes
// ============================================

/**
 * Show all articles
 */
export async function showAll() {
  await handleTagClick('all');
}

/**
 * Show unread only
 */
export async function showUnread() {
  await handleTagClick('unread');
}

/**
 * Focus tag bar
 */
export function focusTagBar() {
  const firstTag = elements.tagBar?.querySelector('.tag');
  if (firstTag) {
    firstTag.focus();
  }
}

/**
 * Focus feed list
 */
export function focusFeedList() {
  const firstFeed = elements.feedList?.querySelector('.feed-item');
  if (firstFeed) {
    firstFeed.focus();
  }
}

// ============================================
// Search
// ============================================

/**
 * Set search query and refresh
 */
export async function setSearchQuery(query) {
  state.searchQuery = query;
  await loadArticles();
  renderArticleList();
  await updateCounts();
}

/**
 * Clear search
 */
export async function clearSearch() {
  await setSearchQuery('');
}

// ============================================
// Utilities
// ============================================

/**
 * Escape HTML entities
 */
function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

/**
 * Format relative time
 */
function formatRelativeTime(timestamp) {
  const now = Date.now();
  const diff = now - timestamp;

  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 7) return `${days}d ago`;

  return new Date(timestamp).toLocaleDateString();
}

/**
 * Get current state (for external access)
 */
export function getState() {
  return { ...state };
}

/**
 * Update single article in state
 */
export function updateArticleInState(articleId, updates) {
  const article = state.articles.find(a => a.id === articleId);
  if (article) {
    Object.assign(article, updates);
  }
}
