/**
 * Feed Management Module
 * Handles feed CRUD operations and fetching
 */

import { getAll, get, put, remove, getByIndex, STORES, scheduleSave } from './storage.js';
import { parseFeed, isValidFeedUrl, findFeedUrl } from '../lib/rss-parser.js';
import { saveArticles, pruneArticles } from './articles.js';
import { isExtensionAvailable, fetchFeedViaExtension } from './extension.js';

// CORS proxy services (fallback for blocked feeds)
const CORS_PROXIES = [
  'https://api.allorigins.win/raw?url=',
  'https://corsproxy.io/?'
];

/**
 * Generate a feed ID from URL
 * @param {string} url
 * @returns {string}
 */
function generateFeedId(url) {
  let hash = 0;
  for (let i = 0; i < url.length; i++) {
    const char = url.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash;
  }
  return 'feed-' + Math.abs(hash).toString(36);
}

/**
 * Add a new feed
 * @param {string} url - Feed URL
 * @param {string[]} [tags=[]] - Tags to assign
 * @returns {Promise<{ feed: Feed, articles: Article[] }>}
 */
export async function addFeed(url, tags = []) {
  // Validate URL
  if (!isValidFeedUrl(url)) {
    throw new Error('Invalid feed URL');
  }

  // Normalize URL
  url = new URL(url).href;

  // Check if feed already exists
  const existing = await getFeedByUrl(url);
  if (existing) {
    throw new Error('Feed already exists');
  }

  // Fetch and parse the feed
  const { feedData, articles, usedProxy } = await fetchAndParseFeed(url);

  // Create feed object
  const feed = {
    id: generateFeedId(url),
    url,
    title: feedData.title || 'Untitled Feed',
    siteUrl: feedData.siteUrl || '',
    description: feedData.description || '',
    tags: tags.filter(Boolean),
    lastFetch: Date.now(),
    lastError: null,
    etag: null,
    lastModified: null,
    usesProxy: usedProxy
  };

  // Save feed
  await put(STORES.feeds, feed);

  // Save articles with feed ID
  const articlesWithFeedId = articles.map(article => ({
    ...article,
    feedId: feed.id,
    fetched: Date.now(),
    read: false
  }));
  await saveArticles(feed.id, articlesWithFeedId);

  // Schedule file save
  scheduleSave();

  console.log(`Feeds: Added "${feed.title}" with ${articles.length} articles`);

  return { feed, articles: articlesWithFeedId };
}

/**
 * Remove a feed and its articles
 * @param {string} feedId
 * @returns {Promise<void>}
 */
export async function removeFeed(feedId) {
  // Remove feed
  await remove(STORES.feeds, feedId);

  // Remove all articles for this feed
  const articles = await getByIndex(STORES.articles, 'feedId', feedId);
  for (const article of articles) {
    await remove(STORES.articles, article.id);
  }

  scheduleSave();
  console.log(`Feeds: Removed feed ${feedId}`);
}

/**
 * Get a feed by ID
 * @param {string} feedId
 * @returns {Promise<Feed|undefined>}
 */
export async function getFeed(feedId) {
  return get(STORES.feeds, feedId);
}

/**
 * Get a feed by URL
 * @param {string} url
 * @returns {Promise<Feed|undefined>}
 */
export async function getFeedByUrl(url) {
  const feeds = await getByIndex(STORES.feeds, 'url', url);
  return feeds[0];
}

/**
 * Get all feeds
 * @returns {Promise<Feed[]>}
 */
export async function getAllFeeds() {
  return getAll(STORES.feeds);
}

/**
 * Get feeds by tag
 * @param {string} tag
 * @returns {Promise<Feed[]>}
 */
export async function getFeedsByTag(tag) {
  return getByIndex(STORES.feeds, 'tags', tag);
}

/**
 * Get all unique tags
 * @returns {Promise<string[]>}
 */
export async function getAllTags() {
  const feeds = await getAllFeeds();
  const tagSet = new Set();

  feeds.forEach(feed => {
    feed.tags?.forEach(tag => tagSet.add(tag));
  });

  return Array.from(tagSet).sort();
}

/**
 * Update feed tags
 * @param {string} feedId
 * @param {string[]} tags
 * @returns {Promise<Feed>}
 */
export async function updateFeedTags(feedId, tags) {
  const feed = await getFeed(feedId);
  if (!feed) {
    throw new Error('Feed not found');
  }

  feed.tags = tags.filter(Boolean);
  await put(STORES.feeds, feed);
  scheduleSave();

  return feed;
}

/**
 * Set feed error state
 * @param {string} feedId
 * @param {string|null} error
 * @returns {Promise<void>}
 */
export async function setFeedError(feedId, error) {
  const feed = await getFeed(feedId);
  if (feed) {
    feed.lastError = error;
    await put(STORES.feeds, feed);
  }
}

/**
 * Fetch and parse a feed URL
 * @param {string} url
 * @param {object} [options]
 * @param {string} [options.etag]
 * @param {string} [options.lastModified]
 * @param {boolean} [options.forceProxy]
 * @returns {Promise<{ feedData, articles, usedProxy, etag?, lastModified?, notModified? }>}
 */
async function fetchAndParseFeed(url, options = {}) {
  const { etag, lastModified, forceProxy, forceExtension } = options;

  // Build headers for conditional fetching
  const headers = {};
  if (etag) headers['If-None-Match'] = etag;
  if (lastModified) headers['If-Modified-Since'] = lastModified;

  let lastError = null;
  let usedProxy = false;
  let usedExtension = false;

  // Try extension first if available and not forcing proxy
  if (isExtensionAvailable() && (forceExtension || !forceProxy)) {
    try {
      console.log('Feeds: Trying extension for', url);
      const result = await fetchFeedViaExtension(url, { etag, lastModified });

      if (result.success) {
        if (result.notModified) {
          return { notModified: true, usedExtension: true };
        }

        const text = result.content;
        const { feed: feedData, articles } = parseFeed(text);

        return {
          feedData,
          articles,
          usedExtension: true,
          etag: result.etag,
          lastModified: result.lastModified
        };
      }

      lastError = new Error(result.error || 'Extension fetch failed');
      console.warn('Feeds: Extension fetch failed:', lastError.message);
    } catch (error) {
      lastError = error;
      console.warn('Feeds: Extension error:', error.message);
    }
  }

  // Try direct fetch first, then proxies
  const urlsToTry = forceProxy
    ? CORS_PROXIES.map(proxy => proxy + encodeURIComponent(url))
    : [url, ...CORS_PROXIES.map(proxy => proxy + encodeURIComponent(url))];

  for (let i = 0; i < urlsToTry.length; i++) {
    const fetchUrl = urlsToTry[i];
    usedProxy = i > 0;

    try {
      const response = await fetch(fetchUrl, {
        headers,
        signal: AbortSignal.timeout(15000) // 15 second timeout
      });

      // Handle 304 Not Modified
      if (response.status === 304) {
        return { notModified: true, usedProxy };
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const contentType = response.headers.get('content-type') || '';
      const text = await response.text();

      // Check if we got HTML instead of a feed (might need to find feed URL)
      if (contentType.includes('text/html') && !contentType.includes('xml')) {
        const feedUrl = findFeedUrl(text, url);
        if (feedUrl && feedUrl !== url) {
          // Recursively fetch the actual feed URL
          console.log(`Feeds: Found feed URL ${feedUrl} from HTML page`);
          return fetchAndParseFeed(feedUrl, options);
        }
        throw new Error('URL returns HTML, not a feed');
      }

      // Parse the feed
      const { feed: feedData, articles } = parseFeed(text);

      return {
        feedData,
        articles,
        usedProxy,
        etag: response.headers.get('etag'),
        lastModified: response.headers.get('last-modified')
      };

    } catch (error) {
      lastError = error;
      console.warn(`Feeds: Fetch failed for ${fetchUrl}:`, error.message);

      // If it's a CORS error or network error, try the next proxy
      if (error.name === 'TypeError' || error.message.includes('CORS')) {
        continue;
      }

      // For other errors (parsing, 404, etc.), don't try proxies
      if (!usedProxy) {
        break;
      }
    }
  }

  throw lastError || new Error('Failed to fetch feed');
}

/**
 * Refresh a single feed
 * @param {string} feedId
 * @returns {Promise<{ feed: Feed, newArticles: number }>}
 */
export async function refreshFeed(feedId) {
  const feed = await getFeed(feedId);
  if (!feed) {
    throw new Error('Feed not found');
  }

  try {
    const result = await fetchAndParseFeed(feed.url, {
      etag: feed.etag,
      lastModified: feed.lastModified,
      forceProxy: feed.usesProxy
    });

    // Handle not modified
    if (result.notModified) {
      feed.lastFetch = Date.now();
      feed.lastError = null;
      await put(STORES.feeds, feed);
      return { feed, newArticles: 0 };
    }

    const { feedData, articles, usedProxy, etag: newEtag, lastModified: newLastModified } = result;

    // Update feed info
    feed.title = feedData.title || feed.title;
    feed.siteUrl = feedData.siteUrl || feed.siteUrl;
    feed.description = feedData.description || feed.description;
    feed.lastFetch = Date.now();
    feed.lastError = null;
    feed.etag = newEtag || null;
    feed.lastModified = newLastModified || null;
    feed.usesProxy = usedProxy;

    await put(STORES.feeds, feed);

    // Save new articles (will deduplicate)
    const articlesWithFeedId = articles.map(article => ({
      ...article,
      feedId: feed.id,
      fetched: Date.now(),
      read: false
    }));

    const newCount = await saveArticles(feed.id, articlesWithFeedId);

    // Prune old articles
    await pruneArticles(feed.id);

    scheduleSave();

    console.log(`Feeds: Refreshed "${feed.title}" - ${newCount} new articles`);

    return { feed, newArticles: newCount };

  } catch (error) {
    // Update error state
    feed.lastError = error.message;
    feed.lastFetch = Date.now();
    await put(STORES.feeds, feed);

    console.error(`Feeds: Failed to refresh "${feed.title}":`, error.message);

    throw error;
  }
}

/**
 * Refresh all feeds
 * @param {function} [onProgress] - Callback for progress updates
 * @returns {Promise<{ success: number, failed: number, newArticles: number }>}
 */
export async function refreshAllFeeds(onProgress) {
  const feeds = await getAllFeeds();
  let success = 0;
  let failed = 0;
  let totalNewArticles = 0;

  for (let i = 0; i < feeds.length; i++) {
    const feed = feeds[i];

    try {
      const { newArticles } = await refreshFeed(feed.id);
      success++;
      totalNewArticles += newArticles;
    } catch (error) {
      failed++;
    }

    if (onProgress) {
      onProgress({
        current: i + 1,
        total: feeds.length,
        feed: feed.title,
        success,
        failed
      });
    }
  }

  console.log(`Feeds: Refresh complete - ${success} success, ${failed} failed, ${totalNewArticles} new articles`);

  return { success, failed, newArticles: totalNewArticles };
}

/**
 * Get unread count for a feed
 * @param {string} feedId
 * @returns {Promise<number>}
 */
export async function getUnreadCount(feedId) {
  const articles = await getByIndex(STORES.articles, 'feedId', feedId);
  return articles.filter(a => !a.read).length;
}

/**
 * Get unread counts for all feeds
 * @returns {Promise<Map<string, number>>}
 */
export async function getAllUnreadCounts() {
  const articles = await getAll(STORES.articles);
  const counts = new Map();

  articles.forEach(article => {
    if (!article.read) {
      const current = counts.get(article.feedId) || 0;
      counts.set(article.feedId, current + 1);
    }
  });

  return counts;
}

/**
 * Get unread count by tag
 * @param {string} tag
 * @returns {Promise<number>}
 */
export async function getUnreadCountByTag(tag) {
  const feeds = await getFeedsByTag(tag);
  const feedIds = new Set(feeds.map(f => f.id));

  const articles = await getAll(STORES.articles);
  return articles.filter(a => !a.read && feedIds.has(a.feedId)).length;
}

/**
 * Get total unread count
 * @returns {Promise<number>}
 */
export async function getTotalUnreadCount() {
  const articles = await getAll(STORES.articles);
  return articles.filter(a => !a.read).length;
}

/**
 * Initialize feeds module
 */
export async function initFeeds() {
  console.log('Feeds: Initialized');
}
