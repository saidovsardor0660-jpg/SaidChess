# SaidChess v3 — Cloudflare MVP
1. Upload all extracted files AND folders to the root of the GitHub SaidChess repository, not the ZIP itself. Commit changes.
2. Cloudflare Workers: project name `saidchess`, build command `npm test && npm run build`, deploy command (if shown) `npx wrangler deploy`.
3. After successful deploy, open Worker Settings > Variables and Secrets > add Secret `BOT_TOKEN` (BotFather token). Do not commit it.
4. BotFather `/setmenubutton`: select bot, enter HTTPS Worker URL and SaidChess label. Open Telegram bot and tap menu. This is sufficient without webhook. Optional webhook requires `WEBHOOK_SECRET` and Telegram setWebhook registration; not necessary for menu-based app.
5. Open from two Telegram accounts to test online matchmaking, clocks, ELO, invite and tournament. `/health` should return {"ok":true}.

Limits: 3-second polling, shared single Durable Object, one round tournament (2–8), no anti-cheat or full Chess.com parity. Stockfish browser WASM dependency is built by npm. Local testing only checks pure helpers and JS syntax; external npm access was unavailable, so build, chess rules, Stockfish and Telegram integration are not certified. No guaranteed uptime on free tier. No bot secrets included.
SaidChess v3.0 — Production deployment
