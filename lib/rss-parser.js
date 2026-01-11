/**
 * RSS/Atom Parser
 * Parses RSS 2.0 and Atom feeds into a unified format
 */

/**
 * Parse a feed from XML string
 * @param {string} xmlString - Raw XML content
 * @returns {{ feed: FeedInfo, articles: Article[] }}
 */
export function parseFeed(xmlString) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlString, 'application/xml');

  // Check for parse errors
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error('Invalid XML: ' + parseError.textContent.slice(0, 100));
  }

  // Detect feed type and parse accordingly
  const feedType = detectFeedType(doc);

  if (feedType === 'rss') {
    return parseRSS(doc);
  } else if (feedType === 'atom') {
    return parseAtom(doc);
  } else {
    throw new Error('Unknown feed format');
  }
}

/**
 * Detect the feed type from parsed XML
 * @param {Document} doc
 * @returns {'rss' | 'atom' | 'unknown'}
 */
export function detectFeedType(doc) {
  // Check for RSS
  if (doc.querySelector('rss') || doc.querySelector('channel > item')) {
    return 'rss';
  }

  // Check for Atom (with or without namespace)
  if (doc.querySelector('feed') &&
      (doc.documentElement.namespaceURI === 'http://www.w3.org/2005/Atom' ||
       doc.querySelector('feed > entry'))) {
    return 'atom';
  }

  // Check for RDF/RSS 1.0
  if (doc.querySelector('RDF') || doc.querySelector('rdf\\:RDF')) {
    return 'rss';
  }

  return 'unknown';
}

/**
 * Parse RSS 2.0 feed
 * @param {Document} doc
 * @returns {{ feed: FeedInfo, articles: Article[] }}
 */
function parseRSS(doc) {
  const channel = doc.querySelector('channel');
  if (!channel) {
    throw new Error('Invalid RSS: No channel element found');
  }

  // Parse feed info
  const feed = {
    title: getTextContent(channel, 'title') || 'Untitled Feed',
    siteUrl: getTextContent(channel, 'link') || '',
    description: getTextContent(channel, 'description') || '',
    language: getTextContent(channel, 'language') || '',
    lastBuildDate: parseDate(getTextContent(channel, 'lastBuildDate'))
  };

  // Parse items
  const items = channel.querySelectorAll('item');
  const articles = Array.from(items).map(item => parseRSSItem(item, feed.siteUrl));

  return { feed, articles };
}

/**
 * Parse a single RSS item
 * @param {Element} item
 * @param {string} baseUrl
 * @returns {Article}
 */
function parseRSSItem(item, baseUrl) {
  const title = getTextContent(item, 'title') || 'Untitled';
  const link = getTextContent(item, 'link') || '';
  const guid = getTextContent(item, 'guid') || link || generateId(title);
  const pubDate = getTextContent(item, 'pubDate');
  const dcDate = item.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', 'date')[0];

  // Get content - try various elements
  let content = '';
  const contentEncoded = item.getElementsByTagNameNS('http://purl.org/rss/1.0/modules/content/', 'encoded')[0];
  if (contentEncoded) {
    content = contentEncoded.textContent || '';
  } else {
    content = getTextContent(item, 'description') || '';
  }

  // Clean up content
  content = cleanContent(content);

  // Get author
  const author = getTextContent(item, 'author') ||
                 item.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', 'creator')[0]?.textContent ||
                 '';

  // Get categories
  const categories = Array.from(item.querySelectorAll('category'))
    .map(cat => cat.textContent?.trim())
    .filter(Boolean);

  // Get enclosure (for podcasts, images)
  const enclosure = item.querySelector('enclosure');
  const enclosureData = enclosure ? {
    url: enclosure.getAttribute('url') || '',
    type: enclosure.getAttribute('type') || '',
    length: parseInt(enclosure.getAttribute('length') || '0', 10)
  } : null;

  return {
    id: generateId(guid),
    title: decodeEntities(title),
    url: resolveUrl(link, baseUrl),
    content,
    snippet: generateSnippet(content),
    author,
    published: parseDate(pubDate) || parseDate(dcDate?.textContent) || Date.now(),
    categories,
    enclosure: enclosureData,
    guid
  };
}

/**
 * Parse Atom feed
 * @param {Document} doc
 * @returns {{ feed: FeedInfo, articles: Article[] }}
 */
function parseAtom(doc) {
  const feedEl = doc.querySelector('feed');
  if (!feedEl) {
    throw new Error('Invalid Atom: No feed element found');
  }

  // Parse feed info
  const feed = {
    title: getTextContent(feedEl, 'title') || 'Untitled Feed',
    siteUrl: getAtomLink(feedEl, 'alternate') || getAtomLink(feedEl) || '',
    description: getTextContent(feedEl, 'subtitle') || '',
    language: feedEl.getAttribute('xml:lang') || '',
    lastBuildDate: parseDate(getTextContent(feedEl, 'updated'))
  };

  // Parse entries
  const entries = feedEl.querySelectorAll('entry');
  const articles = Array.from(entries).map(entry => parseAtomEntry(entry, feed.siteUrl));

  return { feed, articles };
}

/**
 * Parse a single Atom entry
 * @param {Element} entry
 * @param {string} baseUrl
 * @returns {Article}
 */
function parseAtomEntry(entry, baseUrl) {
  const title = getTextContent(entry, 'title') || 'Untitled';
  const link = getAtomLink(entry, 'alternate') || getAtomLink(entry) || '';
  const id = getTextContent(entry, 'id') || link || generateId(title);

  // Get content - prefer content over summary
  let content = '';
  const contentEl = entry.querySelector('content');
  const summaryEl = entry.querySelector('summary');

  if (contentEl) {
    content = getAtomContent(contentEl);
  } else if (summaryEl) {
    content = getAtomContent(summaryEl);
  }

  // Clean up content
  content = cleanContent(content);

  // Get author
  const authorEl = entry.querySelector('author');
  const author = authorEl ? getTextContent(authorEl, 'name') || '' : '';

  // Get categories
  const categories = Array.from(entry.querySelectorAll('category'))
    .map(cat => cat.getAttribute('term') || cat.getAttribute('label'))
    .filter(Boolean);

  // Get dates
  const published = getTextContent(entry, 'published') || getTextContent(entry, 'updated');

  return {
    id: generateId(id),
    title: decodeEntities(title),
    url: resolveUrl(link, baseUrl),
    content,
    snippet: generateSnippet(content),
    author,
    published: parseDate(published) || Date.now(),
    categories,
    enclosure: null,
    guid: id
  };
}

/**
 * Get Atom link href with optional rel filter
 * @param {Element} parent
 * @param {string} [rel]
 * @returns {string}
 */
function getAtomLink(parent, rel) {
  const links = parent.querySelectorAll('link');

  for (const link of links) {
    const linkRel = link.getAttribute('rel') || 'alternate';
    if (!rel || linkRel === rel) {
      return link.getAttribute('href') || '';
    }
  }

  return '';
}

/**
 * Get Atom content handling different types
 * @param {Element} el
 * @returns {string}
 */
function getAtomContent(el) {
  const type = el.getAttribute('type') || 'text';

  if (type === 'xhtml') {
    // XHTML content - serialize child nodes
    const div = el.querySelector('div');
    return div ? div.innerHTML : el.innerHTML;
  } else if (type === 'html') {
    // HTML content - might be escaped
    return el.textContent || '';
  } else {
    // Plain text
    return el.textContent || '';
  }
}

// ============================================
// Utility Functions
// ============================================

/**
 * Get text content of first matching child element
 * @param {Element} parent
 * @param {string} selector
 * @returns {string}
 */
function getTextContent(parent, selector) {
  const el = parent.querySelector(selector);
  return el?.textContent?.trim() || '';
}

/**
 * Parse various date formats to timestamp
 * @param {string|null|undefined} dateStr
 * @returns {number|null}
 */
function parseDate(dateStr) {
  if (!dateStr) return null;

  try {
    const date = new Date(dateStr);
    if (!isNaN(date.getTime())) {
      return date.getTime();
    }
  } catch {
    // Ignore parse errors
  }

  // Try common RSS date formats
  // RFC 822: "Sat, 07 Sep 2002 09:42:31 GMT"
  // ISO 8601: "2003-12-13T18:30:02Z"
  const formats = [
    // Already handled by Date constructor in most cases
  ];

  return null;
}

/**
 * Generate a consistent ID from a string
 * @param {string} str
 * @returns {string}
 */
function generateId(str) {
  // Simple hash function
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return 'article-' + Math.abs(hash).toString(36);
}

/**
 * Resolve a potentially relative URL
 * @param {string} url
 * @param {string} baseUrl
 * @returns {string}
 */
function resolveUrl(url, baseUrl) {
  if (!url) return '';
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }

  try {
    return new URL(url, baseUrl).href;
  } catch {
    return url;
  }
}

/**
 * Decode HTML entities
 * @param {string} str
 * @returns {string}
 */
function decodeEntities(str) {
  const textarea = document.createElement('textarea');
  textarea.innerHTML = str;
  return textarea.value;
}

/**
 * Clean up HTML content
 * @param {string} html
 * @returns {string}
 */
function cleanContent(html) {
  if (!html) return '';

  // Decode entities first if it looks encoded
  if (html.includes('&lt;') || html.includes('&gt;')) {
    html = decodeEntities(html);
  }

  // Remove script and style tags
  html = html.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  html = html.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '');

  // Remove comments
  html = html.replace(/<!--[\s\S]*?-->/g, '');

  // Trim whitespace
  return html.trim();
}

/**
 * Generate a plain text snippet from HTML content
 * @param {string} html
 * @param {number} [maxLength=200]
 * @returns {string}
 */
function generateSnippet(html, maxLength = 200) {
  if (!html) return '';

  // Strip HTML tags
  const text = html
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Decode entities
  const decoded = decodeEntities(text);

  // Truncate
  if (decoded.length <= maxLength) {
    return decoded;
  }

  // Find a good break point
  const truncated = decoded.slice(0, maxLength);
  const lastSpace = truncated.lastIndexOf(' ');

  if (lastSpace > maxLength * 0.7) {
    return truncated.slice(0, lastSpace) + '...';
  }

  return truncated + '...';
}

/**
 * Validate if a string looks like a valid feed URL
 * @param {string} url
 * @returns {boolean}
 */
export function isValidFeedUrl(url) {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Try to find feed URL from HTML page
 * @param {string} html
 * @param {string} baseUrl
 * @returns {string|null}
 */
export function findFeedUrl(html, baseUrl) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(html, 'text/html');

  // Look for RSS/Atom link tags
  const selectors = [
    'link[type="application/rss+xml"]',
    'link[type="application/atom+xml"]',
    'link[type="application/feed+json"]',
    'link[rel="alternate"][type*="rss"]',
    'link[rel="alternate"][type*="atom"]'
  ];

  for (const selector of selectors) {
    const link = doc.querySelector(selector);
    if (link) {
      const href = link.getAttribute('href');
      if (href) {
        return resolveUrl(href, baseUrl);
      }
    }
  }

  return null;
}
