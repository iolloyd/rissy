# Rissy Full Article Fetcher Extension

A Chrome extension companion for the Rissy RSS Reader that enables:
- Fetching full article content (bypassing CORS restrictions)
- Fetching RSS feeds that block direct requests

## Installation

### Development Mode

1. Generate icons (if not present):
   ```bash
   # Using ImageMagick (convert SVG to PNG)
   convert icons/icon.svg -resize 16x16 icons/icon-16.png
   convert icons/icon.svg -resize 48x48 icons/icon-48.png
   convert icons/icon.svg -resize 128x128 icons/icon-128.png
   ```

   Or use an online SVG to PNG converter.

2. Open Chrome and go to `chrome://extensions/`

3. Enable "Developer mode" (toggle in top right)

4. Click "Load unpacked" and select the `extension` folder

5. The extension icon should appear in your toolbar

## Usage

Once installed, the Rissy PWA will automatically detect the extension and:
- Show a "Fetch Full Article" button on expanded articles
- Use the extension for CORS-blocked feeds

## Permissions

- `activeTab`: Access to current tab when clicked
- `<all_urls>`: Required to fetch articles from any website

## How It Works

1. The PWA sends a message to the extension via `chrome.runtime.sendMessage`
2. The extension fetches the article URL (no CORS restrictions)
3. Content is extracted using heuristics (semantic HTML, common class names)
4. Cleaned HTML is returned to the PWA

## Content Extraction

The extension looks for article content in this order:
1. `<article>` element
2. `<main>` element
3. Elements with roles: `article`, `main`
4. Common class names: `.article-content`, `.post-content`, `.entry-content`, etc.
5. Falls back to `<body>` if nothing found

## Security

- Removes `<script>`, `<style>`, `<iframe>` tags
- Strips inline event handlers (`onclick`, etc.)
- Removes hidden elements
- Cleans data attributes
- Fixes relative URLs to absolute

## Troubleshooting

**Extension not detected:**
- Ensure the extension is installed and enabled
- Check that the PWA is running on localhost
- Open DevTools and check for errors

**Content extraction fails:**
- Some sites use heavy JavaScript rendering
- Content may be behind a paywall
- Check the browser console for errors
