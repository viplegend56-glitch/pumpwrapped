# Pump Wrapped

Paste a pump.fun username or a wallet address and get that wallet's year: trades, realized profit and loss, win rate, best and worst trade, rugs eaten, what it left on the table, coins it launched, a trader type and a share card. The **Battle** page (`/#battle`, a tab in the top bar) puts two wallets' years side by side and scores them. Read-only: no wallet connect, nothing to sign.

Not affiliated with pump.fun; the footer says so in one line.

The pages are plain files that GitHub Pages serves at your domain. The `api` folder runs on Vercel and reads wallets for the pages. Both come from this one repository.

## What's in here

Keep every file where it is.

| File | What it is |
| --- | --- |
| `index.html` | The whole site: the **Your year** page and the **Battle** page. Its settings are the `PW_CONFIG` block near the top |
| `app.js` | Runs the pages: the lookup, the story cards, sharing, battles and switching between the two pages |
| `engine.js` | The maths that turns a wallet's trades into the wrap |
| `api/profile.js`, `api/txs.js`, `api/tokens.js` | The server on Vercel: the pump.fun profile, the year's transactions, and prices |
| `lib/` | Shared server code for the `api` folder |
| `vercel.json`, `package.json`, `.vercelignore` | Vercel's settings. There's nothing to install |
| `.nojekyll` | Tells GitHub Pages to serve the files exactly as they are, instead of turning this README into the home page |
| `CNAME` | Your domain. GitHub makes this file when you save the domain under **Settings**, **Pages**. Keep it |
| `server.js`, `test/` | For running it on your own computer, and the tests (`test/sample.js` is a made-up wallet they use). Not used online |

## Put it online

GitHub Pages serves the pages. Vercel runs the `api` folder. Menu names on these sites change now and then, so a label may differ slightly.

1. **Upload the files.** In the repository, open **Add file**, **Upload files**, and drag in every file plus the `api`, `lib` and `test` folders (drag the folders themselves, so GitHub keeps them as folders). Commit. If the repository still has a `public` folder or a `sample.js` at the top from an earlier version, delete them (open the file or folder, then the **…** menu, **Delete**): the old pages in them are still reachable otherwise. Don't delete `CNAME`.
2. **GitHub Pages.** **Settings**, **Pages**, **Deploy from a branch**, `main`, `/ (root)`. If your domain was showing this README, this is already set.
3. **Vercel.** On <https://vercel.com>: **Add New**, **Project**, and import the same repository. Leave the framework as **Other** and every build setting empty. **Deploy**.
4. **The Helius key.** In the Vercel project: **Settings**, **Environment Variables**, add `HELIUS_API_KEY` with your key from <https://dashboard.helius.dev>. Then **Deployments**, the newest one, the **…** menu, **Redeploy**.
5. **Check the server.** Your Vercel link is on the project's page under **Domains**. `pumpwrapped.vercel.app` belongs to someone else's project, so yours will look more like `pumpwrapped-abc123.vercel.app`. Open it with `/api/profile?user=` and any pump.fun username after it, for example `https://pumpwrapped-abc123.vercel.app/api/profile?user=alon`. You should see a short block of text that includes that user's `wallet`. The Vercel link on its own also shows the whole site with lookups working.
6. **Connect the pages to the server.** On GitHub, open `index.html`, click the pencil, and put your Vercel link between the quotes on the `api:` line near the top, like `api: 'https://pumpwrapped-abc123.vercel.app'` (your own link). Commit. About a minute later, lookups work on your domain.

Keep the Helius key in Vercel only. Never put it in a file, in the page, or in a chat.

### Your domain

If your domain already shows this README or the site, this part is done.

1. **Settings**, **Pages**: type the domain under **Custom domain**, then **Save**.
2. At Porkbun, open **Domain Management**, then the domain's **DNS** records. Delete any record that points to `pixie.porkbun.com` (Porkbun's parking page). Then add:

   | Type | Host | Answer |
   | --- | --- | --- |
   | `A` | leave empty | `185.199.108.153` |
   | `A` | leave empty | `185.199.109.153` |
   | `A` | leave empty | `185.199.110.153` |
   | `A` | leave empty | `185.199.111.153` |
   | `CNAME` | `www` | `viplegend56-glitch.github.io` |

3. Back on the **Pages** settings, click **Check again** until the DNS check passes, then tick **Enforce HTTPS**. A brand-new domain can take up to an hour.

### Optional: only your site may use the server

Out of the box, any website can call your Vercel server, which spends your Helius credits. To limit it to your site, add `ALLOWED_ORIGINS` in Vercel with your addresses separated by commas, for example `https://yourdomain.xyz,https://www.yourdomain.xyz`, then redeploy. Scripts outside a browser can still call it; this stops other websites from using it.

To update the site later, upload the changed files the same way. GitHub Pages and Vercel put each commit live in about a minute.

## Settings in index.html

| Setting | What it does |
| --- | --- |
| `api` | Your Vercel link. Needed on GitHub Pages; leave it empty when the page itself is on Vercel |
| `brand`, `year` | The name and year shown everywhere, including the share card |
| `site` | Your address for the share text. Set to `https://pumpwrapped.site` |
| `xUrl` | Shows an X link in the top bar when set |
| `coin.ca`, `coin.symbol` | Paste a contract address to show the coin block with **Copy CA** and **Buy on pump.fun** |
| `maxTx`, `maxCoins` | How much of a very active wallet to read and price |

Share links work as `https://pumpwrapped.site/?u=username`, and `https://pumpwrapped.site/#battle` opens the Battle page.

## Where the data comes from

- **The Solana chain, through Helius:** every transaction the wallet made this year. Trades, profit and loss, win rate, rugs, hold times, fees and the calendar all come from here.
- **pump.fun:** username to wallet, the profile picture and followers, coins launched, today's portfolio value, and each coin's price history for **Left on the table**. These are the addresses pump.fun's own site uses. They were checked against the live site on 2 December 2026 and answer without a login, but they're undocumented and can change. If the username lookup breaks, wallet addresses still work. `/api/profile?user=NAME&raw=1` on your Vercel link shows exactly what pump.fun sent back.
- **DexScreener:** current market caps and the SOL price.

pump.fun answers some requests only for its own site (checked 2 December 2026): the list of a user's callouts, follower lists, and its own per-coin positions. The wrap works profit out from the chain instead. There's no "top 0.01% of traders" ranking either: that needs every trader's numbers, which only pump.fun has.

## How it counts

The site explains every number under **How we count**. In short: realized profit only, fees included; a coin still held is left out unless it's dead (worth under $15K, or no market at all), in which case the rest counts as a loss; a rug is a dead coin that took 80% or more; **Left on the table** is, for each sale of a pump.fun coin, the coins sold times how far the price climbed afterwards, checked on the 24 coins most likely to have run, so it's a minimum.

## Cost

Each page of 100 transactions is one Helius Enhanced Transactions request, which costs more credits than a plain call (check the rate on your plan). A wallet with 20,000 transactions is about 200 requests. `maxTx` caps the worst case, and repeat visits come from cache.

## On your own computer

```
HELIUS_API_KEY=your_key node server.js      # http://localhost:3000
npm test                                    # 18 tests
```

The tests cover the profit and loss rules (round trips, average cost, dead coins, airdrops, transfers, stablecoins, left on the table) and the three API routes against canned pump.fun, Helius and DexScreener answers.
