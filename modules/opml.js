/**
 * OPML Import/Export Module
 * Handles OPML file parsing and generation
 */

import { addFeed, getAllFeeds } from './feeds.js';

/**
 * Parse OPML file content
 * @param {string} xmlString - OPML XML content
 * @returns {{ feeds: ParsedFeed[], errors: string[] }}
 */
export function parseOPML(xmlString) {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlString, 'application/xml');

  // Check for parse errors
  const parseError = doc.querySelector('parsererror');
  if (parseError) {
    throw new Error('Invalid OPML: ' + parseError.textContent.slice(0, 100));
  }

  // Verify it's an OPML file
  const opml = doc.querySelector('opml');
  if (!opml) {
    throw new Error('Invalid OPML: No <opml> element found');
  }

  const feeds = [];
  const errors = [];

  // Get the body element
  const body = doc.querySelector('body');
  if (!body) {
    throw new Error('Invalid OPML: No <body> element found');
  }

  // Parse outlines recursively
  extractOutlines(body, [], feeds, errors);

  return { feeds, errors };
}

/**
 * Recursively extract feed outlines
 * @param {Element} parent
 * @param {string[]} parentTags - Tags from parent folders
 * @param {ParsedFeed[]} feeds
 * @param {string[]} errors
 */
function extractOutlines(parent, parentTags, feeds, errors) {
  const outlines = parent.querySelectorAll(':scope > outline');

  for (const outline of outlines) {
    const type = outline.getAttribute('type')?.toLowerCase();
    const xmlUrl = outline.getAttribute('xmlUrl') || outline.getAttribute('xmlurl');
    const title = outline.getAttribute('title') || outline.getAttribute('text') || 'Untitled';
    const htmlUrl = outline.getAttribute('htmlUrl') || outline.getAttribute('htmlurl') || '';
    const category = outline.getAttribute('category') || '';

    if (xmlUrl) {
      // This is a feed
      const tags = [...parentTags];

      // Add category as tag if present
      if (category) {
        category.split(',').forEach(cat => {
          const trimmed = cat.trim();
          if (trimmed && !tags.includes(trimmed)) {
            tags.push(trimmed);
          }
        });
      }

      feeds.push({
        url: xmlUrl,
        title,
        siteUrl: htmlUrl,
        tags
      });
    } else {
      // This is a folder - use its title as a tag for children
      const folderName = title;
      const childTags = folderName && folderName !== 'Subscriptions'
        ? [...parentTags, folderName]
        : parentTags;

      // Recurse into children
      extractOutlines(outline, childTags, feeds, errors);
    }
  }
}

/**
 * Import feeds from OPML content
 * @param {string} xmlString - OPML XML content
 * @param {function} [onProgress] - Progress callback
 * @returns {Promise<{ imported: number, failed: number, errors: string[] }>}
 */
export async function importOPML(xmlString, onProgress) {
  const { feeds, errors } = parseOPML(xmlString);

  if (feeds.length === 0) {
    throw new Error('No feeds found in OPML file');
  }

  let imported = 0;
  let failed = 0;

  for (let i = 0; i < feeds.length; i++) {
    const feed = feeds[i];

    try {
      await addFeed(feed.url, feed.tags);
      imported++;
    } catch (error) {
      failed++;
      errors.push(`${feed.title}: ${error.message}`);
    }

    if (onProgress) {
      onProgress({
        current: i + 1,
        total: feeds.length,
        feed: feed.title,
        imported,
        failed
      });
    }
  }

  console.log(`OPML: Imported ${imported} feeds, ${failed} failed`);

  return { imported, failed, errors };
}

/**
 * Generate OPML content from feeds
 * @param {Feed[]} [feeds] - Feeds to export (defaults to all)
 * @returns {Promise<string>}
 */
export async function generateOPML(feeds) {
  if (!feeds) {
    feeds = await getAllFeeds();
  }

  const date = new Date().toISOString();

  // Group feeds by first tag (for folder structure)
  const grouped = new Map();
  const untagged = [];

  feeds.forEach(feed => {
    if (feed.tags && feed.tags.length > 0) {
      const tag = feed.tags[0];
      if (!grouped.has(tag)) {
        grouped.set(tag, []);
      }
      grouped.get(tag).push(feed);
    } else {
      untagged.push(feed);
    }
  });

  // Build OPML
  let opml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0">
  <head>
    <title>Rissy RSS Subscriptions</title>
    <dateCreated>${date}</dateCreated>
    <dateModified>${date}</dateModified>
  </head>
  <body>
`;

  // Add grouped feeds (in folders)
  for (const [tag, tagFeeds] of grouped) {
    opml += `    <outline text="${escapeXml(tag)}" title="${escapeXml(tag)}">\n`;
    for (const feed of tagFeeds) {
      opml += generateOutline(feed, 6);
    }
    opml += `    </outline>\n`;
  }

  // Add untagged feeds
  for (const feed of untagged) {
    opml += generateOutline(feed, 4);
  }

  opml += `  </body>
</opml>`;

  return opml;
}

/**
 * Generate a single outline element
 * @param {Feed} feed
 * @param {number} indent
 * @returns {string}
 */
function generateOutline(feed, indent) {
  const spaces = ' '.repeat(indent);
  const title = escapeXml(feed.title);
  const xmlUrl = escapeXml(feed.url);
  const htmlUrl = escapeXml(feed.siteUrl || '');
  const category = feed.tags ? escapeXml(feed.tags.join(',')) : '';

  let outline = `${spaces}<outline type="rss" text="${title}" title="${title}" xmlUrl="${xmlUrl}"`;

  if (htmlUrl) {
    outline += ` htmlUrl="${htmlUrl}"`;
  }

  if (category) {
    outline += ` category="${category}"`;
  }

  outline += `/>\n`;

  return outline;
}

/**
 * Escape special XML characters
 * @param {string} str
 * @returns {string}
 */
function escapeXml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Export feeds as OPML file download
 * @param {string} [filename='rissy-feeds.opml']
 */
export async function exportOPML(filename = 'rissy-feeds.opml') {
  const opml = await generateOPML();

  const blob = new Blob([opml], { type: 'application/xml' });
  const url = URL.createObjectURL(blob);

  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();

  URL.revokeObjectURL(url);

  console.log('OPML: Exported to', filename);
}

/**
 * Read OPML file from File object
 * @param {File} file
 * @returns {Promise<string>}
 */
export async function readOPMLFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      resolve(reader.result);
    };

    reader.onerror = () => {
      reject(new Error('Failed to read file'));
    };

    reader.readAsText(file);
  });
}
