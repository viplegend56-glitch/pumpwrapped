# Pump Wrapped

Paste a pump.fun username or a wallet address and get that wallet's year: trades, realized profit and loss, win rate, best and worst trade, rugs eaten, what it left on the table, coins it launched, a trader type and a share card. The **Battle** page (`/#battle`, a tab in the top bar) puts wallets' years against each other (1v1, 2v2, or three or four players each on their own), scores them, and makes a card and a link to share. The **Leaderboard** ranks every wallet wrapped on the site, and every fight. Read-only: no wallet connect, nothing to sign.

This is an unofficial fan tool, not affiliated with pump.fun. The footer and the link preview (its picture and its description) say so. Keep those lines: the name has "Pump" in it and the site shows a coin, so without them people could take it for pump.fun's own.

The pages are plain files that GitHub Pages serves at your domain. The `api` folder runs on Vercel and reads wallets for the pages. Both come from this one repository.

## What's in here

Keep every file where it is.

| File | What it is |
| --- | --- |
| `index.html` | The whole site: the **Your year**, **Battle** and **Leaderboard** pages. Its settings are the `PW_CONFIG` block near the top |
| `admin.html` | The dev page: the coin, links, banner, pause switch, leaderboard clean-up, numbers and checks. Opens as `/admin` |
| `reader.js` | Reads a wallet's year, the same way for the page and for the server's leaderboard check |
| `fight.js` | The fight rules (rounds, teams, free-for-alls, K.O.), the same for the page and for the server's fight leaderboard |
| `app.js` | Runs the pages: the lookup, the story cards, sharing, battles and switching between the two pages |
| `engine.js` | The maths that turns a wallet's trades into the wrap |
| `api/profile.js`, `api/trades.js`, `api/txs.js`, `api/tokens.js` | The server on Vercel: the pump.fun profile, the year's transactions (`trades` is the fast way, `txs` the fallback), and prices |
| `lib/` | Shared server code for the `api` folder |
| `api/sol.js` | `/api/sol`: what SOL cost on each day of the year, for trades made in dollars |
| `api/rank.js`, `api/leaderboard.js` | Putting a wallet on the leaderboard (the server works the year out itself), reading the boards, and counting fights |
| `api/config.js`, `api/admin.js`, `api/event.js` | What the dev page sets for the site, the dev page's server side (password protected), and the wrap and fight counters |
| `api/health.js` | Opens as `/api/health` on your Vercel link: shows the server is running and whether the Helius key is set |
| `logo.svg`, `icon.svg`, `icon.png` | The logo: on its own, and on a dark tile (the browser tab icon; `icon.png` is 512 px, for your X profile picture) |
| `og.png` | The picture X and Discord show when someone posts the site's link. The page asks for `og.png?v=3`: raise the number whenever the picture changes, or Discord and X keep showing the old one |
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

   **Backup keys (optional).** Add more keys as `HELIUS_API_KEY_1`, `HELIUS_API_KEY_2` and so on, up to `HELIUS_API_KEY_9`, the same way, then redeploy. The main key is always tried first. When Helius turns a key away, the next one reads the page instead, and the turned-away key rests: half an hour if it's out of credits or refused, 15 seconds if it was only rate limited. Keys in the same Helius project share its credits, so a backup should come from another project. `/api/health` shows how many backups are set (`"backupKeys"`), and `?check=1` checks each one. No key is ever shown.
5. **Check the server.** Your Vercel link is on the project's page under **Domains** (this project's is `https://pumpwrapped-rho.vercel.app`). Open it with `/api/health` on the end: `https://pumpwrapped-rho.vercel.app/api/health`. You should see `"ok":true` and `"helius":true`. If `helius` is `false`, the key from step 4 is missing or you haven't redeployed since adding it. To test the key itself, add `?check=1`: `https://pumpwrapped-rho.vercel.app/api/health?check=1` should show `"heliusWorks":true` (and, for each backup key, `"works":true` under `"backups"`). If it shows `401` instead, Helius rejected the key: copy it again from <https://dashboard.helius.dev> (**API Keys**), replace `HELIUS_API_KEY` in Vercel, and redeploy. Pasting the whole RPC link works too; the server picks the key out of it. If you see "500 FUNCTION_INVOCATION_FAILED", there's still a `server.js` at the top of the repository: delete it.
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

### The leaderboard and the dev page

Both need a small database. Without one the site works as before, and the Leaderboard tab stays hidden.

1. **Add the database.** In Vercel open **Integrations**, then **Browse Marketplace**, then **Upstash**, and **Install**. Pick Redis and the free plan (256 MB and 500,000 commands a month, far more than this site uses), any region, any name, then **Create**.
2. **Connect it.** On the database's page choose **Connect Project** and pick this project. Vercel adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` to the project by itself.
3. **Set the dev page password.** In the project, **Settings**, **Environment Variables**: add `ADMIN_PASSWORD` with a password of at least 10 characters (letters, numbers and symbols). Keep it in Vercel only.
4. **Redeploy** (Deployments, the newest one, **Redeploy**). Variables only reach new deployments.
5. Open `https://pumpwrapped-rho.vercel.app` (the plain Vercel link opens the dev page; `/admin` works too) or `https://pumpwrapped.site/admin.html`, and sign in. The **Setup** box at the top says what's still missing. The public site stays at pumpwrapped.site.

On the dev page:

- **The coin.** Paste the CA; the ticker fills itself in from DexScreener, and the page says what DexScreener knows about the address, so you can see it's the right coin before anyone else does. Within a minute the address floats under the headline (all of it on a computer, the ends on a phone; a click copies it) and the coin section appears further down. Empty the box to hide them again; under the headline it then says **CA coming soon**.
- **X link and banner.** The X link puts an X button at the end of the tabs at the top; empty, there's no button. The banner is one line across the top of every page, with a link if you like.
- **Pause wrapping.** Stops new wallet reads, so no more Helius credits get spent. Pages Vercel has already kept still open.
- **Numbers.** Wraps, fights and leaderboard adds, and an estimate of the Helius credits the server spent (Helius's dashboard has the exact figure).
- **Leaderboard.** Take a wallet off the board for good (and put it back).
- **Checks.** Whether Helius and the database answer.

Every wallet wrapped on the site goes on the board by itself (every player in a fight too), in eight lists: best year, worst year, biggest fumble, biggest win, most aped (coins bought), win rate, most trades and most rugs. The last card of a year and the summary after it say where it landed. The Leaderboard page says so at the top, and **Rank it** there adds a wallet without the cards.

**Fights** have their own four lists, under **Fights** on the Leaderboard page: most wins, best record (five fights or more), most K.O.s and longest win streak. After a fight the page ranks every player, then sends only the wallets; the server scores the fight itself from its own records of them with the same rules as the page (`fight.js`), and a team fight counts for everyone on the winning and losing side. In a free-for-all the winner gets the win and everyone else a loss; when two or more are level at the top, it's a draw for them and a loss for the rest. The same line-up counts once a day (either way round), so two people can't farm wins off each other, and one address can count 40 fights an hour (`FIGHT_PER_HOUR` in Vercel changes that). The line under a fight's result says whether it counted.

How the leaderboard stays honest: the page never sends numbers. It sends only the wallet address, and the server reads that wallet's year from the chain itself, with the same code and the same addresses the page uses (`reader.js`). Right after someone wraps a wallet, every one of those pages is already in Vercel's cache, so the check costs no Helius credits. A wallet is worked out again at most every six hours; asking again sooner gets the saved numbers back. One address can rank 20 wallets an hour, and the whole site 1,500 a day (`RANK_PER_HOUR` and `RANK_PER_DAY` in Vercel change that). Wallets with more than 150,000 transactions this year can't be checked in full, so they're turned away rather than listed with half a year. Win rate only lists wallets with 20 or more finished coins.

### Optional: only your site may use the server

Out of the box, any website can call your Vercel server, which spends your Helius credits. To limit it to your site, add `ALLOWED_ORIGINS` in Vercel with your addresses separated by commas, for example `https://yourdomain.xyz,https://www.yourdomain.xyz`, then redeploy. Scripts outside a browser can still call it; this stops other websites from using it.

To update the site later, upload the changed files the same way. GitHub Pages and Vercel put each commit live in about a minute. A browser that already had the site open can keep the old page for up to ten minutes: press Ctrl+Shift+R (Cmd+Shift+R on a Mac) to get the new one. The `?v=` number after `app.js` and `engine.js` at the bottom of `index.html` makes browsers fetch new scripts; raise it whenever those files change.

## Settings in index.html

| Setting | What it does |
| --- | --- |
| `api` | Your Vercel link. Needed on GitHub Pages, and set to this project's link already |
| `brand`, `year` | The name and year shown everywhere, including the share card |
| `site` | Your address for the share text. Set to `https://pumpwrapped.site` |
| `xUrl` | Shows the X button at the end of the tabs |
| `coin.ca`, `coin.symbol` | Paste a contract address to show it under the headline and in the coin block with **Copy CA** and **Buy on pump.fun** |
| `maxTx`, `maxCoins` | How much of a very active wallet to read (150,000 transactions) and price (2,000 coins) |
| `reader` | `'out'` (the default) reads only transactions where the wallet sent something: every buy and sell, none of the airdrop spam. `'moves'` reads every transaction that moves the wallet's tokens, about twice as many |

Share links work as `https://pumpwrapped.site/?u=username`. `https://pumpwrapped.site/#battle` opens the Battle page, `https://pumpwrapped.site/?a=one&b=two#battle` runs that fight straight away, `?a=one,two&b=three,four#battle` runs a 2v2, and `&c=` and `&d=` add a third and fourth player for a free-for-all, as in `?a=one&b=two&c=three#battle` (the address bar shows the link after every fight).

### The battle

Four kinds, picked above the form: **1 v 1**, **2 v 2**, **1 v 1 v 1** and **1 v 1 v 1 v 1**. Six stats are rounds: profit, win rate, best trade, worst trade, rugs eaten and what was left on the table. Trades are shown but not scored, and fees aren't in a fight at all (paying less only means trading less). Each round takes two seconds: the stat comes up, then the numbers, then the hit. A click or Enter skips to the end, and with reduced motion turned on the result shows straight away.

One on one and two on two: the round's winner lands a hit (a crit when it wasn't close), the loser's health bar drops, back-to-back wins make a combo, and a tie is a clash. Winning by five rounds or more ends in a K.O.; otherwise it goes to the scorecard. Health is only for show: every hit is 14, a crit 17, so the side that won more rounds always ends with more health. A team fights as one: its profit, rugs, fumbles and trades added up, its win rate over all its players' finished coins, and its best and worst trade the best and worst of anyone on it.

Three or four on their own: the best on each stat scores a point (everyone level at the top does) and the worst takes a hit. Most points wins, then the fewest hits taken, then the most profit; level on all three at the top is a draw. A lead of five points or more is a K.O. that floors everyone else; otherwise last place gets stamped REKT. The result lists everyone in finishing order with every row, the best on each in yellow and the worst in red.

The years are read two at a time. After a fight any player's year opens from the result.

### Sound

Seven original songs, made in the browser with Web Audio (nothing downloaded, no licence needed). Under the cards the song follows the card and fades into the next: a bright one to open, an easy swung groove for the numbers, a big four-on-the-floor one for a green year and the best trade, a slow dark one for a red year, the worst trade and the rugs, a tense ticking one for what got away, and a finale for the last card and the summary. Fights have their own, with the hits, bells and stingers. Pausing the cards turns the music down. Muting pauses the music where it is, so unmuting carries on from the same spot. Browsers only allow sound after a click, so a shared link shows **Tap for sound** (on the cards, the speaker icon pulses) and the first tap starts it. The speaker turns sound off everywhere, and the choice is remembered.

### The cards

Fifteen at most, in this order: the cover; trades; the calendar; profit, with the year drawn as a line week by week and its high (or low) marked; month by month; win rate; best and worst trade; the coins you lived in (the five that took the most SOL, and their share of everything traded); rugs; left on the table, with a chart of the biggest fumble's price from the day of the sale to now, the sale and the top marked; most aped; hold time, with how many coins were gone inside ten minutes; coins launched; and the last card: the trader type, the year in six numbers, where the wallet landed on the leaderboard, and **Post on X**, **Share image**, **Battle a friend**, **Watch again** and **Wrap another**. Cards with nothing to show are left out.

Next on the last card ends the cards and opens the whole year on one screen, over the darkened page: the trader type, profit, win rate and trades, the year's line, nine more numbers, where it landed on the leaderboard, and the same buttons.

On a computer, the space around the cards changes with every card: a candy-stripe sunburst with sweets drifting up, sonar rings, a moving grid, confetti for wins, rain for losses, rising bars, a giant peppermint, bills flying off for what got away, bubbles for the rugs, stars, all in the colour of the card, with a ring that shoots out on every change. On a phone the card fills the screen. With reduced motion only a still glow is left.

**Post on X** makes the share card as a picture. On a phone it opens the share sheet with the picture and the words together (pick X there). On a computer it copies the picture and opens the post with the words filled in, ready to paste the picture into with Ctrl+V.

The address in `og:image` and `og:url` near the top of `index.html` is `https://pumpwrapped.site`. Change it there if the domain changes.

## Where the data comes from

- **The Solana chain, through Helius:** every transaction this year that touched the wallet or changed one of its token balances. Trades, profit and loss, win rate, rugs, hold times, fees and the calendar all come from here.
- **pump.fun:** username to wallet, the profile picture and followers, coins launched, today's portfolio value, and each coin's price history for **Left on the table**. On 2 December 2026 pump.fun's API refused the username lookup when it came from Vercel's servers (it answers a browser, but only on its own site), while the rest answered. So the server has a second way: it reads the public profile page (`pump.fun/profile/NAME`), which carries the same record. `/api/health?lookup=NAME` on your Vercel link shows what each way answered (`403` = refused) and whether it found the wallet. If every way is refused, the site still works from a wallet address, and the error for a username links to that profile on pump.fun, where the address is. These are the addresses pump.fun's own site uses. They were checked against the live site on 2 December 2026 and answer without a login, but they're undocumented and can change. If the username lookup breaks, wallet addresses still work. `/api/profile?user=NAME&raw=1` on your Vercel link shows exactly what pump.fun sent back.
- **DexScreener:** current market caps and the SOL price.
- **Kraken (Coinbase if Kraken doesn't answer):** what SOL cost on each day of the year, with no key. A coin bought or sold for dollars (USDC, USDT, USD1) is counted in SOL at that day's price. If neither answers, those trades are left out and everything else still works.

pump.fun answers some requests only for its own site (checked 2 December 2026): the list of a user's callouts, follower lists, and its own per-coin positions. The wrap works profit out from the chain instead. There's no "top 0.01% of traders" ranking either: that needs every trader's numbers, which only pump.fun has.

## How it counts

In short: realized profit only, fees included; a coin still held is left out unless it's dead (worth under $15K, or no market at all), in which case the rest counts as a loss; a rug is a dead coin that took 80% or more; **Left on the table** is, for each sale of a pump.fun coin, the coins sold times how far the price climbed afterwards, checked on the 24 coins most likely to have run, so it's a minimum.

Trades the chain shows in odd shapes are counted as what they are:

- **Paid in dollars.** A coin bought or sold for USDC, USDT or USD1 is a trade, counted in SOL at that day's SOL price.
- **A speck of a second coin.** Some launchpads and routers leave a few billionths of another token in a trade. It's ignored, and the trade counts.
- **Coin for coin.** When a coin is swapped straight into another, or moves to a new address one for one (seen on a real wallet: the same 12,514,162 tokens moved through three addresses), its cost goes with it. The old coin doesn't look held and written off, and the new one isn't free.
- **Part of the bag was free.** When some of the coins came in for free (an airdrop, or bought before the year), a sale counts only for the share that was paid for here. Each sale is charged what the bag cost at that moment.
- **Left on the table** skips a single sale of more than a tenth of a pump.fun coin's supply (that's a pool move or a bad amount), and a candle's high counts as at most three times where it opened or closed (one bad print shouldn't invent a fortune).

## Cost and speed

A wallet is read the fast way first: Helius's `getTransactionsForAddress`, up to 1,000 transactions per call, at 10 credits per 100 transactions. It asks only for transactions in which the wallet sent or received a token. A well-known wallet is named in tens of thousands of other people's transactions and gets dusted with spam, and without that filter those bury the trades. (If that finds no trades at all, the page looks once more at everything before saying the wallet is empty.) The page asks for the year as twelve months, and cuts a busy month into four stretches read side by side (six calls at once at most), so a 20,000-transaction wallet is about 25 calls and 2,000 credits, and takes seconds. An empty wallet costs about 120 credits (twelve empty months at the 10-credit minimum).

If the Helius key can't use that method, the page falls back by itself to the old way: the Enhanced Transactions API, 100 transactions per request at 100 credits each, one page after another. The same 20,000-transaction wallet is then 200 requests and 20,000 credits. `/api/health?check=1` on your Vercel link shows which one you're getting: `"fastReading":"works"`.

What keeps the bill down:

- **Small wallets take three calls.** Today, this month so far, and the rest of the year go out together; only a wallet with more than 1,000 transactions before this month gets read month by month.
- **Nothing is read twice.** Every request covers a fixed stretch (the year up to this month, a month, or a day), and Vercel's CDN keeps the answer for a finished stretch for 30 days. The second person to wrap the same wallet, or the same person a week later, spends credits only on today.
- **Only the wallet's own token moves are read**, not other people's transactions that name it.
- **Only transactions where the wallet sent something** (`reader: 'out'`). Spam only ever arrives, so it's never read. Checked on 2 December 2026 against the old way on four days spread across a busy wallet's year: the same buys and sells every day, from about half the transactions. On another wallet that had been dusted with spam, a fifth.
- **`maxTx`** (150,000) is the most one wallet can cost: about 15,000 credits. With the spam left out, a full year of a wallet doing 16,000 trades was 35,000 transactions (about 3,500 credits, read in under 10 seconds).
- **`ALLOWED_ORIGINS`** (see above) stops other websites from spending your credits.
- A finished wrap is kept in the visitor's browser for six hours, so reopening it or using it in a battle costs nothing.

## On your own computer

```
HELIUS_API_KEY=your_key node test/local.js  # http://localhost:3000
npm test                                    # 67 tests
```

On your own computer the page calls the local server by itself, whatever the `api` setting says.

The tests cover the profit and loss rules (round trips, average cost, dead coins, airdrops, transfers, stablecoins, left on the table), the fight rules (rounds, teams, free-for-alls, K.O.s), the API routes against canned pump.fun, Helius and DexScreener answers, backup Helius keys taking over when a key is out of credits, refused or rate limited, the leaderboards and fight counting against a stand-in database, and that nothing at the top of the project is named like a server.
