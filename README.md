# MistCulture AI Assistant (WordPress Plugin)

Standalone, theme-independent WordPress plugin for the **MistCulture AI Agronomy & Plant Vision Assistant** (`https://mistculture.com/`).

## Architecture ($0/month)
- **Zero PHP/WordPress runtime overhead:** The floating launcher button renders lightweight inline CSS and lazy-loads drawer assets (`chatbot.min.css` / `chatbot.min.js`) only on first hover, focus, or click.
- **Direct Edge Backend:** Connects directly from the browser to the MistCulture Cloudflare Worker (`/api/chat`) backed by Cloudflare Vectorize RAG (`4,380` vectors), Google Gemini Free Tier (`gemini-3.5-flash-lite` text + plant-photo vision), and Cloudflare Workers AI fallback.
- **Theme-Independent:** Works across any WordPress theme. When active alongside the `mistculture` theme (`v2.7.30+`), the theme automatically suppresses its built-in launcher via `defined( 'MC_AI_ASSISTANT_VERSION' )`.

## Configuration
- Go to **Settings → MistCulture AI** in WP-Admin to view or override the Worker `/api/chat` endpoint.
- Or define `MISTCULTURE_CHATBOT_ORIGIN` in `wp-config.php`, or filter via `mc_chatbot_endpoint`.

## License
GPLv2 or later — Abdullah Al Shoyeb (`https://mistculture.com/about/`).

