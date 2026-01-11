/**
 * Article Management Module
 * Handles article CRUD, read state, and pruning
 */

import { getAll, get, put, remove, getByIndex, putMany, removeMany, STORES, scheduleSave, getSetting } from './storage.js';

// Default articles per feed limit
const DEFAULT_ARTICLES_PER_FEED = 100;

/**
 * Save articles for a feed (with deduplication)
 * @param {string} feedId
 * @param {Article[]} newArticles
 * @returns {Promise<number>} Number of new articles added
 */
export async function saveArticles(feedId, newArticles) {
  if (!newArticles.length) return 0;

  // Get existing articles for this feed
  const existing = await getByIndex(STORES.articles, 'feedId', feedId);
  const existingUrls = new Set(existing.map(a => a.url));
  const existingGuids = new Set(existing.map(a => a.guid).filter(Boolean));

  // Filter out duplicates
  const articlesToAdd = newArticles.filter(article => {
    // Check by URL first
    if (article.url && existingUrls.has(article.url)) {
      return false;
    }
    // Check by GUID
    if (article.guid && existingGuids.has(article.guid)) {
      return false;
    }
    return true;
  });

  if (articlesToAdd.length === 0) {
    return 0;
  }

  // Save new articles
  await putMany(STORES.articles, articlesToAdd);

  console.log(`Articles: Saved ${articlesToAdd.length} new articles for feed ${feedId}`);

  return articlesToAdd.length;
}

/**
 * Get a single article by ID
 * @param {string} articleId
 * @returns {Promise<Article|undefined>}
 */
export async function getArticle(articleId) {
  return get(STORES.articles, articleId);
}

/**
 * Get all articles for a feed
 * @param {string} feedId
 * @param {object} [options]
 * @param {boolean} [options.unreadOnly]
 * @returns {Promise<Article[]>}
 */
export async function getArticlesByFeed(feedId, options = {}) {
  const articles = await getByIndex(STORES.articles, 'feedId', feedId);

  let result = articles;

  if (options.unreadOnly) {
    result = result.filter(a => !a.read);
  }

  // Sort by published date, newest first
  return result.sort((a, b) => b.published - a.published);
}

/**
 * Get all articles
 * @param {object} [options]
 * @param {boolean} [options.unreadOnly]
 * @param {string} [options.feedId]
 * @param {string[]} [options.feedIds]
 * @returns {Promise<Article[]>}
 */
export async function getAllArticles(options = {}) {
  let articles = await getAll(STORES.articles);

  // Filter by feed
  if (options.feedId) {
    articles = articles.filter(a => a.feedId === options.feedId);
  } else if (options.feedIds) {
    const feedIdSet = new Set(options.feedIds);
    articles = articles.filter(a => feedIdSet.has(a.feedId));
  }

  // Filter by read state
  if (options.unreadOnly) {
    articles = articles.filter(a => !a.read);
  }

  // Sort by published date, newest first
  return articles.sort((a, b) => b.published - a.published);
}

/**
 * Get unread articles
 * @returns {Promise<Article[]>}
 */
export async function getUnreadArticles() {
  return getAllArticles({ unreadOnly: true });
}

/**
 * Mark an article as read
 * @param {string} articleId
 * @returns {Promise<void>}
 */
export async function markRead(articleId) {
  const article = await getArticle(articleId);
  if (article && !article.read) {
    article.read = true;
    await put(STORES.articles, article);
    scheduleSave();
  }
}

/**
 * Mark an article as unread
 * @param {string} articleId
 * @returns {Promise<void>}
 */
export async function markUnread(articleId) {
  const article = await getArticle(articleId);
  if (article && article.read) {
    article.read = false;
    await put(STORES.articles, article);
    scheduleSave();
  }
}

/**
 * Toggle read state
 * @param {string} articleId
 * @returns {Promise<boolean>} New read state
 */
export async function toggleRead(articleId) {
  const article = await getArticle(articleId);
  if (article) {
    article.read = !article.read;
    await put(STORES.articles, article);
    scheduleSave();
    return article.read;
  }
  return false;
}

/**
 * Mark all articles as read
 * @param {string} [feedId] - If provided, only mark articles from this feed
 * @returns {Promise<number>} Number of articles marked
 */
export async function markAllRead(feedId) {
  let articles;

  if (feedId) {
    articles = await getByIndex(STORES.articles, 'feedId', feedId);
  } else {
    articles = await getAll(STORES.articles);
  }

  const unread = articles.filter(a => !a.read);

  if (unread.length === 0) {
    return 0;
  }

  const updated = unread.map(a => ({ ...a, read: true }));
  await putMany(STORES.articles, updated);

  scheduleSave();

  console.log(`Articles: Marked ${unread.length} articles as read`);

  return unread.length;
}

/**
 * Mark articles by tag as read
 * @param {string} tag
 * @param {function} getFeedsByTag - Function to get feeds by tag
 * @returns {Promise<number>}
 */
export async function markAllReadByTag(tag, getFeedsByTag) {
  const feeds = await getFeedsByTag(tag);
  const feedIds = feeds.map(f => f.id);

  let count = 0;
  for (const feedId of feedIds) {
    count += await markAllRead(feedId);
  }

  return count;
}

/**
 * Prune old articles for a feed
 * @param {string} feedId
 * @param {number} [limit] - Max articles to keep (defaults to setting)
 * @returns {Promise<number>} Number of articles removed
 */
export async function pruneArticles(feedId, limit) {
  const maxArticles = limit || await getSetting('articlesPerFeed', DEFAULT_ARTICLES_PER_FEED);

  const articles = await getByIndex(STORES.articles, 'feedId', feedId);

  if (articles.length <= maxArticles) {
    return 0;
  }

  // Sort by published date, newest first
  articles.sort((a, b) => b.published - a.published);

  // Get articles to remove (oldest ones)
  const toRemove = articles.slice(maxArticles);
  const idsToRemove = toRemove.map(a => a.id);

  await removeMany(STORES.articles, idsToRemove);

  console.log(`Articles: Pruned ${idsToRemove.length} old articles from feed ${feedId}`);

  return idsToRemove.length;
}

/**
 * Prune articles for all feeds
 * @returns {Promise<number>} Total number of articles removed
 */
export async function pruneAllArticles() {
  const feeds = await getAll(STORES.feeds);
  let totalRemoved = 0;

  for (const feed of feeds) {
    totalRemoved += await pruneArticles(feed.id);
  }

  if (totalRemoved > 0) {
    scheduleSave();
  }

  return totalRemoved;
}

/**
 * Delete an article
 * @param {string} articleId
 * @returns {Promise<void>}
 */
export async function deleteArticle(articleId) {
  await remove(STORES.articles, articleId);
  scheduleSave();
}

/**
 * Delete all articles for a feed
 * @param {string} feedId
 * @returns {Promise<number>}
 */
export async function deleteArticlesByFeed(feedId) {
  const articles = await getByIndex(STORES.articles, 'feedId', feedId);
  const ids = articles.map(a => a.id);

  await removeMany(STORES.articles, ids);
  scheduleSave();

  return ids.length;
}

/**
 * Store full article content (from extension)
 * @param {string} articleId
 * @param {string} fullContent
 * @returns {Promise<void>}
 */
export async function setFullContent(articleId, fullContent) {
  const article = await getArticle(articleId);
  if (article) {
    article.fullContent = fullContent;
    await put(STORES.articles, article);
    scheduleSave();
  }
}

/**
 * Update article fields
 * @param {string} articleId
 * @param {object} updates - Fields to update
 * @returns {Promise<Article|null>}
 */
export async function updateArticle(articleId, updates) {
  const article = await getArticle(articleId);
  if (article) {
    Object.assign(article, updates);
    await put(STORES.articles, article);
    return article;
  }
  return null;
}

/**
 * Search articles by query
 * @param {string} query
 * @param {object} [options]
 * @param {string} [options.feedId]
 * @param {string[]} [options.feedIds]
 * @param {boolean} [options.unreadOnly]
 * @returns {Promise<Article[]>}
 */
export async function searchArticles(query, options = {}) {
  if (!query.trim()) {
    return getAllArticles(options);
  }

  const normalizedQuery = query.toLowerCase().trim();
  let articles = await getAllArticles(options);

  return articles.filter(article => {
    const title = (article.title || '').toLowerCase();
    const snippet = (article.snippet || '').toLowerCase();
    const content = (article.content || '').toLowerCase();

    return title.includes(normalizedQuery) ||
           snippet.includes(normalizedQuery) ||
           content.includes(normalizedQuery);
  });
}

/**
 * Get article count by feed
 * @returns {Promise<Map<string, { total: number, unread: number }>>}
 */
export async function getArticleCountsByFeed() {
  const articles = await getAll(STORES.articles);
  const counts = new Map();

  articles.forEach(article => {
    const current = counts.get(article.feedId) || { total: 0, unread: 0 };
    current.total++;
    if (!article.read) {
      current.unread++;
    }
    counts.set(article.feedId, current);
  });

  return counts;
}

/**
 * Initialize articles module
 */
export async function initArticles() {
  console.log('Articles: Initialized');
}
