# Rissy

A fast, keyboard-driven RSS reader that runs entirely in your browser. No server required.

## Features

- **Offline-First PWA** - Works without internet once feeds are loaded
- **Keyboard Navigation** - Vim-style shortcuts for power users
- **Local Storage** - Your data stays on your device via IndexedDB
- **File Backup** - Export/import data using the File System Access API
- **Tag Organization** - Organize feeds with custom tags
- **Full Article Fetch** - Browser extension bypasses CORS to fetch complete articles
- **OPML Support** - Import and export your feed subscriptions
- **Dark Theme** - Easy on the eyes with a dense, compact layout

## Quick Start

### Option 1: Run Locally

```bash
# Clone the repository
git clone https://github.com/yourusername/rissy.git
cd rissy

# Serve with any static file server
python3 -m http.server 8080
# or
npx serve .
# or
php -S localhost:8080
```

Open http://localhost:8080 in your browser.

### Option 2: Deploy to Static Hosting

Rissy is a static site - deploy to any hosting provider:
- GitHub Pages
- Netlify
- Vercel
- Cloudflare Pages

## Keyboard Shortcuts

| Key | Action |
|-----|--------|
| `j` / `k` | Navigate down / up |
| `n` | Next unread article |
| `o` or `Enter` | Expand article / Open in new tab |
| `m` | Toggle read/unread |
| `r` | Refresh all feeds |
| `/` | Focus search |
| `g` `a` | Go to All articles |
| `g` `u` | Go to Unread |
| `?` | Show help |
| `Esc` | Close / Clear |

## Browser Extension

The optional browser extension enables:
- Fetching feeds blocked by CORS
- Extracting full article content from original pages

### Installing the Extension

1. Open Chrome and go to `chrome://extensions/`
2. Enable "Developer mode" (toggle in top right)
3. Click "Load unpacked"
4. Select the `extension` folder from this repository

After loading, note the extension ID and configure it in Rissy:
1. Open browser console (F12)
2. Run: `await setExtensionId('your-extension-id-here')`

The extension will be auto-detected on subsequent visits.

## Project Structure

```
rissy/
├── index.html          # Main HTML
├── app.js              # Application entry point
├── styles.css          # All styles
├── sw.js               # Service worker for offline
├── manifest.json       # PWA manifest
├── modules/
│   ├── storage.js      # IndexedDB & file operations
│   ├── feeds.js        # Feed management
│   ├── articles.js     # Article CRUD
│   ├── ui.js           # Rendering & state
│   ├── opml.js         # OPML import/export
│   ├── keyboard.js     # Keyboard shortcuts
│   ├── search.js       # Search functionality
│   └── extension.js    # Extension communication
├── lib/
│   └── rss-parser.js   # RSS/Atom parsing
├── extension/
│   ├── manifest.json   # Extension manifest (MV3)
│   ├── background.js   # Service worker
│   └── icons/          # Extension icons
└── assets/
    └── icons/          # PWA icons
```

## Data Storage

Rissy stores data in three places:

1. **IndexedDB** - Primary storage for feeds and articles
2. **localStorage** - Extension ID and preferences
3. **File System** - Optional backup via File System Access API

Your data never leaves your browser unless you explicitly export it.

## Development

No build step required - edit files and refresh.

```bash
# Start local server
python3 -m http.server 8080

# Run with live reload (optional)
npx live-server
```

### Adding New Features

- **New keyboard shortcuts**: Edit `modules/keyboard.js`
- **UI changes**: Edit `modules/ui.js` and `styles.css`
- **Storage changes**: Edit `modules/storage.js`
- **Feed parsing**: Edit `lib/rss-parser.js`

## Browser Support

- Chrome/Edge 89+ (File System Access API)
- Firefox 111+ (limited File System Access)
- Safari 15.4+

The extension currently supports Chromium-based browsers only.

## Contributing

Contributions are welcome! Please:

1. Fork the repository
2. Create a feature branch
3. Make your changes
4. Test thoroughly
5. Submit a pull request

## License

MIT License - see [LICENSE](LICENSE) for details.

## Acknowledgments

Built with vanilla JavaScript, no frameworks. Inspired by the simplicity of classic RSS readers.
