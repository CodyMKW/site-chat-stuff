# site-chat-stuff

Files for the chat page at <https://codymkw.nekoweb.org/chat> (the HTML itself lives on Nekoweb, not here), plus a manager for the chat shop.

| File | What it is |
|---|---|
| `chatstuff.js` | Shop logic loaded by `chat.html` (money, events, promo codes, flair purchases). |
| `chattable.css` | Chat iframe stylesheet — **dark** theme, plus every flair's styling. |
| `chattablelight.css` | Same, **light** theme. |
| `shop-data.json` | Shop data: `flairs`, `events`, `promoCodes`. Prices are in **cents** (`599` = `$5.99`). |
| `index.html` | **Chat Shop Manager** — preview flairs, set prices, add/edit/delete flairs, events and promo codes, edit the CSS, download the updated files. |

## Using the manager

1. Open `index.html` from GitHub Pages (Settings → Pages → deploy from `main`), or run `python3 -m http.server` in this folder and visit `http://localhost:8000`. It loads the three data/CSS files next to it automatically.
   Opening `index.html` straight from disk also works — use **Open / import… → Open files** and pick `shop-data.json`, `chattable.css` and `chattablelight.css`.
2. Edit. Everything is previewed live (dark and light chat). Unsaved work is kept as a draft in your browser.
3. **Download files** (individually or as a .zip), replace them in this repo and commit.

Tips
- A flair's **value** is its CSS class *and* the ID stored in each user's purchases. Renaming it makes existing owners lose it.
- Adding a flair? Use the **CSS helper** in the flair editor to append the styling to both stylesheets. The shop shows a ⚠ on any flair with no CSS rule.
- **Import live shop data from npoint** pulls the current data from `https://api.npoint.io/f0e8a798437fd6d7bae1`, which `chatstuff.js` currently reads.

## Making the site read the data from this repo

`chatstuff.js` still fetches from npoint. To use `shop-data.json` from this repo instead, change the URL in `fetchFlairData()` to
`https://raw.githubusercontent.com/CodyMKW/site-chat-stuff/main/shop-data.json` (GitHub caches raw files for ~5 minutes) or to your GitHub Pages URL for the same file.
