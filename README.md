# Pump Wrapped

Paste a pump.fun username or a wallet address and get that wallet's year: trades, realized profit and loss, win rate, best and worst trade, rugs eaten, what it left on the table, coins it launched, a trader type and a share card. The **Battle** page (`/#battle`, a tab in the top bar) puts two wallets' years side by side, scores them, and makes a card and a link to share. Read-only: no wallet connect, nothing to sign.

This is an unofficial fan tool, not affiliated with pump.fun. pump.fun has its own Pump Wrapped, so the page says "unofficial" under the search box, in the footer and on the link preview. Keep those lines.

The pages are plain files that GitHub Pages serves at your domain. The `api` folder runs on Vercel and reads wallets for the pages. Both come from this one repository.

## What's in here

Keep every file where it is.

| File | What it is |
| --- | --- |
| `index.html` | The whole site: the **Your year** page and the **Battle** page. Its settings are the `PW_CONFIG` block near the top |
| `app.js` | Runs the pages: the lookup, the story cards, sharing, battles and switching between the two pages |
| `engine.js` | The maths that turns a wallet's trades into the wrap |
| `api/profile.js`, `api/trades.js`, `api/txs.js`, `api/tokens.js` | The server on Vercel: the pump.fun profile, the year's transactions (`trades` is the fast way, `txs` the fallback), and prices |
| `lib/` | Shared server code for the `api` folder |
| `api/sol.js` | `/api/sol`: what SOL cost on each day of the year, for trades made in dollars |
| `api/health.js` | Opens as `/api/health` on your Vercel link: shows the server is running and whether the Helius key is set |
| `logo.svg`, `icon.svg`, `icon.png` | The logo: on its own, and on a dark tile (the browser tab icon; `icon.png` is 512 px, for your X profile picture) |
| `og.png` | The picture X and Discord show when someone posts the site's link |
| `vercel.json`, `package.json` | Vercel's settings. There's nothing to install |
| `CNAME` | Your domain. GitHub makes this file when you save the domain under **Settings**, **Pages**. Keep it |
| `test/` | The tests, a made-up wallet they use (`test/sample.js`), and `test/local.js` for running the site on your own computer. Not used online |

**Never put a file named `server.js` (or `index.js`) at the top of the repository.** Vercel treats it as the whole app, stops running the `api` folder, and every address answers "500 FUNCTION_INVOCATION_FAILED".

## Put it online

GitHub Pages serves the pages. Vercel runs the `api` folder. Menu names on these sites change now and then, so a label may differ slightly.

1. **Upload the files.** In the repository, open **Add file**, **Upload files**, and drag in every file plus the `api`, `lib` and `test` folders (drag the folders themselves, so GitHub keeps them as folders). Commit.
   Then delete what earlier versions left behind (uploading never deletes): `server.js` at the top (this one breaks the server, see above), `sample.js` at the top, and the `public` folder. Open the file or folder, then the **…** menu, **Delete**. Don't delete `CNAME`.
2. **GitHub Pages.** **Settings**, **Pages**, **Deploy from a branch**, `main`, `/ (root)`. If your domain was showing this README, this is already set.
3. **Vercel.** On <https://vercel.com>: **Add New**, **Project**, and import the same repository. Leave the framework as **Other** and every build setting empty. **Deploy**.
4. **The Helius key.** In the Vercel project: **Settings**, **Environment Variables**, add `HELIUS_API_KEY` with your key from <https://dashboard.helius.dev>. Then **Deployments**, the newest one, the **…** menu, **Redeploy**.
5. **Check the server.** Your Vercel link is on the project's page under **Domains** (this project's is `https://pumpwrapped-rho.vercel.app`). Open it with `/api/health` on the end: `https://pumpwrapped-rho.vercel.app/api/health`. You should see `"ok":true` and `"helius":true`. If `helius` is `false`, the key from step 4 is missing or you haven't redeployed since adding it. To test the key itself, add `?check=1`: `https://pumpwrapped-rho.vercel.app/api/health?check=1` should show `"heliusWorks":true`. If it shows `401` instead, Helius rejected the key: copy it again from <https://dashboard.helius.dev> (**API Keys**), replace `HELIUS_API_KEY` in Vercel, and redeploy. Pasting the whole RPC link works too; the server picks the key out of it. If you see "500 FUNCTION_INVOCATION_FAILED", there's still a `server.js` at the top of the repository: delete it.
   To check a lookup, open `/api/profile?user=` with a wallet address after it. You should see a short block of text that includes `wallet`. With a username instead, `"error":"pump_blocked"` means pump.fun refused every way of looking it up (see **Where the data comes from**).
6. **Connect the pages to the server.** `index.html` already has this project's Vercel link on the `api:` line near the top. If the link under **Domains** ever changes, open `index.html` on GitHub, click the pencil, and put the new one between the quotes. Commit. About a minute later, lookups work on your domain.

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

To update the site later, upload the changed files the same way. GitHub Pages and Vercel put each commit live in about a minute. A browser that already had the site open can keep the old page for up to ten minutes: press Ctrl+Shift+R (Cmd+Shift+R on a Mac) to get the new one. The `?v=` number after `app.js` and `engine.js` at the bottom of `index.html` makes browsers fetch new scripts; raise it whenever those files change.

## Settings in index.html

| Setting | What it does |
| --- | --- |
| `api` | Your Vercel link. Needed on GitHub Pages, and set to this project's link already |
| `brand`, `year` | The name and year shown everywhere, including the share card |
| `site` | Your address for the share text. Set to `https://pumpwrapped.site` |
| `xUrl` | Shows an X link in the top bar when set |
| `coin.ca`, `coin.symbol` | Paste a contract address to show the coin block with **Copy CA** and **Buy on pump.fun** |
| `maxTx`, `maxCoins` | How much of a very active wallet to read and price |
| `reader` | `'moves'` reads every transaction that moves the wallet's tokens. `'out'` reads only the ones where the wallet sent something, which leaves out airdrop spam. Keep `'moves'` until `'out'` has been checked on a real wallet (see **Cost and speed**) |

Share links work as `https://pumpwrapped.site/?u=username`. `https://pumpwrapped.site/#battle` opens the Battle page, and `https://pumpwrapped.site/?a=one&b=two#battle` runs that fight straight away (the address bar shows this link after every fight).

The address in `og:image` and `og:url` near the top of `index.html` is `https://pumpwrapped.site`. Change it there if the domain changes.

## Where the data comes from

- **The Solana chain, through Helius:** every transaction this year that touched the wallet or changed one of its token balances. Trades, profit and loss, win rate, rugs, hold times, fees and the calendar all come from here.
- **pump.fun:** username to wallet, the profile picture and followers, coins launched, today's portfolio value, and each coin's price history for **Left on the table**. On 2 December 2026 pump.fun's API refused the username lookup when it came from Vercel's servers (it answers a browser, but only on its own site), while the rest answered. So the server has a second way: it reads the public profile page (`pump.fun/profile/NAME`), which carries the same record. `/api/health?lookup=NAME` on your Vercel link shows what each way answered (`403` = refused) and whether it found the wallet. If every way is refused, the site still works from a wallet address, and the error for a username links to that profile on pump.fun, where the address is. These are the addresses pump.fun's own site uses. They were checked against the live site on 2 December 2026 and answer without a login, but they're undocumented and can change. If the username lookup breaks, wallet addresses still work. `/api/profile?user=NAME&raw=1` on your Vercel link shows exactly what pump.fun sent back.
- **DexScreener:** current market caps and the SOL price.
- **Kraken (Coinbase if Kraken doesn't answer):** what SOL cost on each day of the year, with no key. A coin bought or sold for dollars (USDC, USDT, USD1) is counted in SOL at that day's price. If neither answers, those trades are left out and everything else still works.

pump.fun answers some requests only for its own site (checked 2 December 2026): the list of a user's callouts, follower lists, and its own per-coin positions. The wrap works profit out from the chain instead. There's no "top 0.01% of traders" ranking either: that needs every trader's numbers, which only pump.fun has.

## How it counts

The site explains every number under **How we count**. In short: realized profit only, fees included; a coin still held is left out unless it's dead (worth under $15K, or no market at all), in which case the rest counts as a loss; a rug is a dead coin that took 80% or more; **Left on the table** is, for each sale of a pump.fun coin, the coins sold times how far the price climbed afterwards, checked on the 24 coins most likely to have run, so it's a minimum.

## Cost and speed

A wallet is read the fast way first: Helius's `getTransactionsForAddress`, up to 1,000 transactions per call, at 10 credits per 100 transactions. It asks only for transactions in which the wallet sent or received a token. A well-known wallet is named in tens of thousands of other people's transactions and gets dusted with spam, and without that filter those bury the trades. (If that finds no trades at all, the page looks once more at everything before saying the wallet is empty.) The page asks for the year as twelve months, and cuts a busy month into four stretches read side by side (six calls at once at most), so a 20,000-transaction wallet is about 25 calls and 2,000 credits, and takes seconds. An empty wallet costs about 120 credits (twelve empty months at the 10-credit minimum).

If the Helius key can't use that method, the page falls back by itself to the old way: the Enhanced Transactions API, 100 transactions per request at 100 credits each, one page after another. The same 20,000-transaction wallet is then 200 requests and 20,000 credits. `/api/health?check=1` on your Vercel link shows which one you're getting: `"fastReading":"works"`.

What keeps the bill down:

- **Small wallets take three calls.** Today, this month so far, and the rest of the year go out together; only a wallet with more than 1,000 transactions before this month gets read month by month.
- **Nothing is read twice.** Every request covers a fixed stretch (the year up to this month, a month, or a day), and Vercel's CDN keeps the answer for a finished stretch for 30 days. The second person to wrap the same wallet, or the same person a week later, spends credits only on today.
- **Only the wallet's own token moves are read**, not other people's transactions that name it.
- **`reader: 'out'`** goes further and skips airdrops too. On one well-known wallet two thirds of everything read was spam coins being sent to it. To check it before switching: open the site with `?reader=out` added to a wallet link (for example `https://pumpwrapped.site/?u=WALLET&reader=out`) and compare the trade count with the same link without it. Same trades, fewer transactions read: set `reader: 'out'` in `index.html`. Fewer trades: leave it on `'moves'`.
- **`maxTx`** (60,000) is the most one wallet can cost: about 6,000 credits. Lower it in `index.html` to cap that harder.
- **`ALLOWED_ORIGINS`** (see above) stops other websites from spending your credits.
- A finished wrap is kept in the visitor's browser for six hours, so reopening it or using it in a battle costs nothing.

## On your own computer

```
HELIUS_API_KEY=your_key node test/local.js  # http://localhost:3000
npm test                                    # 32 tests
```

On your own computer the page calls the local server by itself, whatever the `api` setting says.

The tests cover the profit and loss rules (round trips, average cost, dead coins, airdrops, transfers, stablecoins, left on the table), the API routes against canned pump.fun, Helius and DexScreener answers, and that nothing at the top of the project is named like a server.
