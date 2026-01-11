/**
 * Rissy Extension - Background Service Worker
 * Handles article fetching and content extraction
 */

// ============================================
// Configuration
// ============================================

const CONFIG = {
  fetchTimeout: 10000,  // 10 seconds
  maxContentLength: 5 * 1024 * 1024,  // 5MB max
  userAgent: 'Mozilla/5.0 (compatible; RissyBot/1.0; +https://github.com/user/rissy)'
};

// ============================================
// External Message Handler (from PWA)
// ============================================

chrome.runtime.onMessageExternal.addListener((request, sender, sendResponse) => {
  console.log('Rissy Extension: Received external message', request.type);

  switch (request.type) {
    case 'PING':
      // Health check from PWA
      sendResponse({ success: true, version: chrome.runtime.getManifest().version });
      break;

    case 'FETCH_ARTICLE':
      // Fetch full article content
      handleFetchArticle(request.url)
        .then(result => sendResponse(result))
        .catch(error => sendResponse({ success: false, error: error.message }));
      return true;  // Will respond asynchronously

    case 'FETCH_FEED':
      // Fetch RSS feed (CORS bypass)
      handleFetchFeed(request.url, request.options)
        .then(result => sendResponse(result))
        .catch(error => sendResponse({ success: false, error: error.message }));
      return true;  // Will respond asynchronously

    default:
      sendResponse({ success: false, error: 'Unknown request type' });
  }
});

// ============================================
// Internal Message Handler (from popup/content)
// ============================================

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  console.log('Rissy Extension: Received internal message', request.type);

  switch (request.type) {
    case 'GET_STATUS':
      sendResponse({ active: true, version: chrome.runtime.getManifest().version });
      break;

    default:
      sendResponse({ success: false, error: 'Unknown request type' });
  }
});

// ============================================
// Article Fetching
// ============================================

/**
 * Fetch and extract article content from URL
 * @param {string} url - Article URL
 * @returns {Promise<{ success: boolean, content?: string, title?: string, error?: string }>}
 */
async function handleFetchArticle(url) {
  console.log('Rissy Extension: Fetching article', url);

  try {
    // Validate URL
    const parsedUrl = new URL(url);
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
      throw new Error('Invalid URL protocol');
    }

    // Fetch with timeout
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), CONFIG.fetchTimeout);

    const response = await fetch(url, {
      method: 'GET',
      headers: {
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5'
      },
      signal: controller.signal,
      credentials: 'omit'
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    // Check content type
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
      throw new Error('Not an HTML page');
    }

    // Get HTML content
    const html = await response.text();

    // Extract article content
    const extracted = extractArticleContent(html, url);

    return {
      success: true,
      content: extracted.content,
      title: extracted.title,
      author: extracted.author,
      publishedDate: extracted.publishedDate,
      siteName: extracted.siteName
    };

  } catch (error) {
    console.error('Rissy Extension: Fetch failed', error);

    if (error.name === 'AbortError') {
      return { success: false, error: 'Request timed out' };
    }

    return { success: false, error: error.message };
  }
}

/**
 * Fetch RSS/Atom feed (CORS bypass)
 * @param {string} url - Feed URL
 * @param {object} options - Fetch options (etag, lastModified)
 * @returns {Promise<{ success: boolean, content?: string, etag?: string, lastModified?: string }>}
 */
async function handleFetchFeed(url, options = {}) {
  console.log('Rissy Extension: Fetching feed', url);

  try {
    const headers = {
      'Accept': 'application/rss+xml, application/atom+xml, application/xml, text/xml, */*'
    };

    // Conditional fetch headers
    if (options.etag) {
      headers['If-None-Match'] = options.etag;
    }
    if (options.lastModified) {
      headers['If-Modified-Since'] = options.lastModified;
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), CONFIG.fetchTimeout);

    const response = await fetch(url, {
      method: 'GET',
      headers,
      signal: controller.signal,
      credentials: 'omit'
    });

    clearTimeout(timeoutId);

    // Not modified
    if (response.status === 304) {
      return { success: true, notModified: true };
    }

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    }

    const content = await response.text();

    return {
      success: true,
      content,
      etag: response.headers.get('etag'),
      lastModified: response.headers.get('last-modified')
    };

  } catch (error) {
    console.error('Rissy Extension: Feed fetch failed', error);

    if (error.name === 'AbortError') {
      return { success: false, error: 'Request timed out' };
    }

    return { success: false, error: error.message };
  }
}

// ============================================
// Content Extraction (Regex-based for Service Worker)
// ============================================

/**
 * Extract article content from HTML using regex (no DOM available in SW)
 * @param {string} html - Raw HTML
 * @param {string} url - Source URL for resolving relative links
 * @returns {{ content: string, title: string, author?: string, publishedDate?: string, siteName?: string }}
 */
function extractArticleContent(html, url) {
  // Extract metadata
  const metadata = extractMetadata(html);

  // Try to find article content using regex patterns
  let content = '';

  // Priority patterns for content extraction
  const contentPatterns = [
    /<article[^>]*>([\s\S]*?)<\/article>/i,
    /<main[^>]*>([\s\S]*?)<\/main>/i,
    /<div[^>]*class="[^"]*(?:article-content|post-content|entry-content|content-body)[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
    /<div[^>]*class="[^"]*(?:article-body|post-body|entry-body|story-body)[^"]*"[^>]*>([\s\S]*?)<\/div>/i,
    /<div[^>]*id="(?:article|content|main-content)"[^>]*>([\s\S]*?)<\/div>/i,
  ];

  for (const pattern of contentPatterns) {
    const match = html.match(pattern);
    if (match && match[1] && match[1].length > 500) {
      content = match[1];
      break;
    }
  }

  // Fallback: extract body content
  if (!content) {
    const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    content = bodyMatch ? bodyMatch[1] : html;
  }

  // Clean the content
  content = cleanContentRegex(content, url);

  return {
    content,
    title: metadata.title,
    author: metadata.author,
    publishedDate: metadata.publishedDate,
    siteName: metadata.siteName
  };
}

/**
 * Extract metadata from HTML using regex
 * @param {string} html
 * @returns {object}
 */
function extractMetadata(html) {
  const metadata = {
    title: null,
    author: null,
    publishedDate: null,
    siteName: null
  };

  // Helper to extract meta content
  const getMetaContent = (pattern) => {
    const match = html.match(pattern);
    return match ? match[1] : null;
  };

  // OpenGraph
  metadata.title = getMetaContent(/<meta[^>]*property="og:title"[^>]*content="([^"]*)"[^>]*>/i) ||
                   getMetaContent(/<meta[^>]*content="([^"]*)"[^>]*property="og:title"[^>]*>/i);
  metadata.siteName = getMetaContent(/<meta[^>]*property="og:site_name"[^>]*content="([^"]*)"[^>]*>/i) ||
                      getMetaContent(/<meta[^>]*content="([^"]*)"[^>]*property="og:site_name"[^>]*>/i);
  metadata.author = getMetaContent(/<meta[^>]*property="article:author"[^>]*content="([^"]*)"[^>]*>/i) ||
                    getMetaContent(/<meta[^>]*content="([^"]*)"[^>]*property="article:author"[^>]*>/i);
  metadata.publishedDate = getMetaContent(/<meta[^>]*property="article:published_time"[^>]*content="([^"]*)"[^>]*>/i) ||
                           getMetaContent(/<meta[^>]*content="([^"]*)"[^>]*property="article:published_time"[^>]*>/i);

  // Twitter Cards fallback for title
  if (!metadata.title) {
    metadata.title = getMetaContent(/<meta[^>]*name="twitter:title"[^>]*content="([^"]*)"[^>]*>/i) ||
                     getMetaContent(/<meta[^>]*content="([^"]*)"[^>]*name="twitter:title"[^>]*>/i);
  }

  // Standard meta tags
  if (!metadata.author) {
    metadata.author = getMetaContent(/<meta[^>]*name="author"[^>]*content="([^"]*)"[^>]*>/i) ||
                      getMetaContent(/<meta[^>]*content="([^"]*)"[^>]*name="author"[^>]*>/i);
  }

  // Title tag fallback
  if (!metadata.title) {
    const titleMatch = html.match(/<title[^>]*>([^<]*)<\/title>/i);
    metadata.title = titleMatch ? titleMatch[1].trim() : null;
  }

  // Schema.org JSON-LD
  const ldJsonMatch = html.match(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/i);
  if (ldJsonMatch) {
    try {
      const data = JSON.parse(ldJsonMatch[1]);
      const article = Array.isArray(data) ? data.find(d => d['@type'] === 'Article') :
                     data['@type'] === 'Article' ? data : null;

      if (article) {
        if (!metadata.title && article.headline) metadata.title = article.headline;
        if (!metadata.author && article.author) {
          metadata.author = typeof article.author === 'string' ? article.author :
                           article.author.name || null;
        }
        if (!metadata.publishedDate && article.datePublished) {
          metadata.publishedDate = article.datePublished;
        }
      }
    } catch (e) {
      // Ignore JSON parse errors
    }
  }

  return metadata;
}

/**
 * Clean content using regex (for service worker without DOM)
 * @param {string} html - HTML content
 * @param {string} baseUrl - For resolving relative URLs
 * @returns {string} - Cleaned HTML
 */
function cleanContentRegex(html, baseUrl) {
  let content = html;

  // Remove unwanted tags completely
  const tagsToRemove = [
    'script', 'style', 'noscript', 'iframe', 'object', 'embed',
    'form', 'input', 'button', 'nav', 'header', 'footer', 'aside'
  ];

  for (const tag of tagsToRemove) {
    content = content.replace(new RegExp(`<${tag}[^>]*>[\\s\\S]*?<\\/${tag}>`, 'gi'), '');
    content = content.replace(new RegExp(`<${tag}[^>]*\\/?>`, 'gi'), '');
  }

  // Remove elements with certain classes
  const classesToRemove = [
    'advertisement', 'ad', 'ads', 'social-share', 'social-buttons',
    'share-buttons', 'comments', 'comment-section', 'related-posts',
    'related-articles', 'sidebar', 'newsletter', 'subscribe', 'popup', 'modal'
  ];

  for (const cls of classesToRemove) {
    content = content.replace(new RegExp(`<[^>]*class="[^"]*${cls}[^"]*"[^>]*>[\\s\\S]*?<\\/[^>]+>`, 'gi'), '');
  }

  // Remove inline event handlers (onclick, onload, etc.)
  content = content.replace(/\s+on\w+="[^"]*"/gi, '');
  content = content.replace(/\s+on\w+='[^']*'/gi, '');

  // Remove hidden elements
  content = content.replace(/<[^>]*style="[^"]*display:\s*none[^"]*"[^>]*>[^<]*<\/[^>]+>/gi, '');
  content = content.replace(/<[^>]*hidden[^>]*>[^<]*<\/[^>]+>/gi, '');

  // Fix relative URLs for images
  try {
    const base = new URL(baseUrl);
    content = content.replace(/(<img[^>]*src=")([^"]+)"/gi, (match, prefix, src) => {
      try {
        const absoluteUrl = new URL(src, base).href;
        return prefix + absoluteUrl + '"';
      } catch (e) {
        return match;
      }
    });

    // Fix relative URLs for links
    content = content.replace(/(<a[^>]*href=")([^"]+)"/gi, (match, prefix, href) => {
      try {
        if (href.startsWith('#') || href.startsWith('javascript:')) return match;
        const absoluteUrl = new URL(href, base).href;
        return prefix + absoluteUrl + '"';
      } catch (e) {
        return match;
      }
    });
  } catch (e) {
    // Invalid base URL, skip URL fixing
  }

  // Clean up excessive whitespace
  content = content.replace(/\s+/g, ' ');
  content = content.replace(/>\s+</g, '><');

  return content.trim();
}

// ============================================
// Extension Lifecycle
// ============================================

// Log when extension loads
console.log('Rissy Extension: Service worker loaded');

// Handle extension installation
chrome.runtime.onInstalled.addListener((details) => {
  console.log('Rissy Extension: Installed', details.reason);
});
