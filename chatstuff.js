let flairPrices = {};
let flairDataMap = {};
const currencyName = "$";

function formatCurrency(cents) {
    return `${currencyName}${(cents / 100).toFixed(2)}`;
}

async function fetchFlairData() {
    try {
        const response = await fetch("https://codymkw.github.io/site-chat-stuff/shop-data.json");
        const data = await response.json();
        if (data.flairs) {
            data.flairs.forEach(f => {
                flairPrices[f.value] = f.cost;
                flairDataMap[f.value] = f;
            });
        }
        return data;
    } catch (error) {
        console.error("Failed to fetch flair data:", error);
        return {};
    }
}

function formatFlairName(value) {
    return value
        .replace(/([A-Z])/g, ' $1')
        .replace(/^./, str => str.toUpperCase())
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .replace(/([a-zA-Z])(\d+)/g, '$1 $2');
}

function animatePoints(display, from, to) {
    const duration = 600;
    const start = performance.now();
    const update = (now) => {
        const t = Math.min((now - start) / duration, 1);
        const eased = t < 0.5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
        const current = Math.round(from + (to - from) * eased);
        display.textContent = formatCurrency(current);
        if (t < 1) requestAnimationFrame(update);
    };
    requestAnimationFrame(update);
}

const PRESENCE_API = "https://nxapi-presence.fancy.org.uk/api/presence/";
const PRESENCE_PLAYERS = [
    { who: "Cody",   id: "644cd5195d154bd5", setting: "presenceBonus",       fallback: 50 },
    { who: "Joseph", id: "81eb59c44c80e6d9", setting: "josephPresenceBonus", fallback: null }   // null = same as Cody's bonus
];

// Returns [{ who, game, bonus }] for everyone who is online and playing a game right now.
async function getPlayingFriends(data) {
    const results = await Promise.all(PRESENCE_PLAYERS.map(async p => {
        try {
            const res = await fetch(`${PRESENCE_API}${p.id}?include-splatoon3=1`);
            const presence = (await res.json())?.friend?.presence;
            const game = presence?.game?.name;
            if (presence?.state !== "ONLINE" || !game) return null;
            const codyBonus = Number.isFinite(data.settings?.presenceBonus) ? data.settings.presenceBonus : 50;
            const own = data.settings?.[p.setting];
            return { who: p.who, game, bonus: Number.isFinite(own) ? own : codyBonus };
        } catch {
            console.error(`Failed to fetch presence data for ${p.who}`);
            return null;
        }
    }));
    return results.filter(Boolean);
}

async function getEventBonus(data) {
    const now = new Date();
    const baseEarn = Number.isFinite(data.settings?.baseEarn) ? data.settings.baseEarn : 100;
    let totalPoints = baseEarn;
    let eventActive = false;
    let eventName = "";

    for (const event of (data.events || [])) {
        const start = new Date(event.start.replace(" ", "T"));
        const end = new Date(event.end.replace(" ", "T"));
        if (now >= start && now <= end) {
            totalPoints = event.pointsPerMinute;
            eventName = event.name;
            eventActive = true;
            break;
        }
    }

    // Presence bonuses stack: one for Cody and one for Joseph, each when online and playing a game
    const players = await getPlayingFriends(data);
    const presenceBonus = players.reduce((sum, p) => sum + p.bonus, 0);
    // Same game? "Cody and Joseph are both playing X" instead of repeating the title
    const playText = (players.length > 1 && players.every(p => p.game === players[0].game))
        ? `${players.map(p => p.who).join(" and ")} are both playing ${players[0].game}`
        : players.map(p => `${p.who} is playing ${p.game}`).join(" and ");

    const eventMsg = document.getElementById("event-message");
    const eventText = document.getElementById("event-text");

    if (eventActive && players.length) {
        if (eventMsg) eventMsg.style.display = "block";
        if (eventText) eventText.textContent = `🔥 ${eventName}! Earn ${formatCurrency(totalPoints)}/3 min + 🎮 ${playText}! Bonus +${formatCurrency(presenceBonus)}/3 min! Total: ${formatCurrency(totalPoints + presenceBonus)}/3 min 🔥`;
        return totalPoints + presenceBonus;
    } else if (eventActive) {
        if (eventMsg) eventMsg.style.display = "block";
        if (eventText) eventText.textContent = `🔥 Event Active: ${eventName}! Earn ${formatCurrency(totalPoints)} per 3 minutes! 🔥`;
        return totalPoints;
    } else if (players.length) {
        if (eventMsg) eventMsg.style.display = "block";
        if (eventText) eventText.textContent = `🎮 ${playText}! Bonus event active — earn ${formatCurrency(totalPoints + presenceBonus)} per 3 minutes!`;
        return totalPoints + presenceBonus;
    } else {
        if (eventMsg) eventMsg.style.display = "none";
        return totalPoints;
    }
}

const ANNOUNCE_STYLES = {
    info:    { bg: "#1e6fd9", fg: "#ffffff", icon: "📢" },
    warning: { bg: "#fdd835", fg: "#1a1a1a", icon: "⚠️" },
    success: { bg: "#00C900", fg: "#052b05", icon: "🎉" }
};
let announcementSignature = null;
// Limited-time items: a flair can have  limited: { start?, end?, label? }  in shop-data.json
// Dates are "YYYY-MM-DD HH:mm" (one-off) or "MM-DD HH:mm" with no year, which repeats every year
// (e.g. start "12-01 00:00", end "12-26 23:59" = shows up every December; windows may wrap New Year).
function parseWhen(s, isEnd) {
    const m = String(s).trim().match(/^(?:(\d{4})-)?(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?$/);
    if (!m) return null;
    return {
        y: m[1] ? +m[1] : null, mo: +m[2], d: +m[3],
        h: m[4] !== undefined ? +m[4] : (isEnd ? 23 : 0),
        mi: m[5] !== undefined ? +m[5] : (isEnd ? 59 : 0)
    };
}
const whenToDate = (p, year) => new Date(p.y ?? year, p.mo - 1, p.d, p.h, p.mi);

// Every [start, end] window (Date or null = open-ended) worth checking right now
function limitedWindows(l, now = new Date()) {
    const S = l.start ? parseWhen(l.start, false) : null;
    const E = l.end ? parseWhen(l.end, true) : null;
    const Y = now.getFullYear();
    const recurring = (S && !S.y) || (E && !E.y);
    if (!recurring) return [[S ? whenToDate(S) : null, E ? whenToDate(E) : null]];
    if (S && E && (S.y || E.y)) return [[whenToDate(S, Y), whenToDate(E, Y)]];   // mixed formats: yearless side uses this year
    const out = [];
    for (const y of [Y - 1, Y]) {
        if (S && E) {
            const s = whenToDate(S, y);
            let e = whenToDate(E, y);
            if (e < s) e = whenToDate(E, y + 1);
            out.push([s, e]);
        } else if (S) {
            out.push([whenToDate(S, y), new Date(y, 11, 31, 23, 59)]);
        } else if (E) {
            out.push([new Date(y, 0, 1, 0, 0), whenToDate(E, y)]);
        }
    }
    return out;
}
function activeWindow(l, now = new Date()) {
    return limitedWindows(l, now).find(([s, e]) => (!s || now >= s) && (!e || now <= e)) || null;
}
function flairAvailable(flair) {
    const l = flair.limited;
    if (!l || (!l.start && !l.end)) return true;
    return !!activeWindow(l);
}
function limitedNoticeText(l) {
    let text = l.label || "⏳ Limited time";
    const win = activeWindow(l);
    if (win && win[1] && win[1] > new Date()) {
        const when = win[1].toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
        text += ` · ends ${when}`;
    }
    return text;
}

let applyEquipped = null;   // set by initFlairShop so the Remove Flair link can update the shop UI

function announcementKey(a) {
    let h = 0;
    for (const ch of String(a.text)) h = (h * 31 + ch.charCodeAt(0)) | 0;
    return `${a.id}:${h}`;
}

// Little site announcements — managed in shop-data.json ("announcements") via the manager.
function renderAnnouncements(data) {
    let box = document.getElementById("announcements");
    if (!box) {
        const anchor = document.getElementById("event-message") || document.getElementById("chat-info");
        if (!anchor || !anchor.parentNode) return;
        box = document.createElement("div");
        box.id = "announcements";
        anchor.parentNode.insertBefore(box, anchor);
    }

    let dismissed = [];
    try { dismissed = JSON.parse(localStorage.getItem("dismissedAnnouncements")) || []; } catch {}

    const now = new Date();
    const live = (data.announcements || []).filter(a => {
        if (!a || !a.enabled || !a.text) return false;
        if (a.start && now < new Date(String(a.start).replace(" ", "T"))) return false;
        if (a.end && now > new Date(String(a.end).replace(" ", "T"))) return false;
        if (a.dismissible && dismissed.includes(announcementKey(a))) return false;
        return true;
    });

    const signature = JSON.stringify(live);
    if (signature === announcementSignature) return;
    announcementSignature = signature;
    box.innerHTML = "";

    live.forEach(a => {
        const s = ANNOUNCE_STYLES[a.type] || ANNOUNCE_STYLES.info;
        const el = document.createElement("div");
        el.className = "announcement";
        el.style.cssText = `background:${s.bg};color:${s.fg};padding:10px 14px;margin:0 0 10px;border-radius:8px;text-align:center;font-weight:bold;position:relative;`;
        el.textContent = `${s.icon} ${a.text}`;
        if (a.dismissible) {
            const x = document.createElement("span");
            x.textContent = "✕";
            x.title = "Dismiss";
            x.style.cssText = "position:absolute;right:10px;top:8px;cursor:pointer;opacity:.7;";
            x.addEventListener("click", () => {
                dismissed.push(announcementKey(a));
                try { localStorage.setItem("dismissedAnnouncements", JSON.stringify(dismissed)); } catch {}
                el.remove();
                announcementSignature = null;
            });
            el.style.paddingRight = "34px";
            el.appendChild(x);
        }
        box.appendChild(el);
    });
}

function showMessage(el, duration = 2000) {
    el.style.display = "block";
    clearTimeout(el._hideTimer);
    el._hideTimer = setTimeout(() => el.style.display = "none", duration);
}

function currentSiteTheme() {
    let t = null;
    try { t = localStorage.getItem("theme"); } catch {}
    return t || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
}
document.addEventListener("themeChanged", e => {
    const t = e.detail === "light" ? "light" : "dark";
    document.querySelectorAll(".flair-tabs").forEach(b => { b.dataset.theme = t; });
});

// Category tabs for the flair shop — shows one category at a time instead of one long list.
function buildShopTabs(flairOptions) {
    if (!document.getElementById("flair-tabs-style")) {
        const style = document.createElement("style");
        style.id = "flair-tabs-style";
        style.textContent = `
            .flair-tabs { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; margin: 10px 0 14px; --tab-fg: #e6e6e6; --tab-border: #6b6b6b; --tab-hover: rgba(255,255,255,.1); --tab-accent: #00C900; --tab-accent-fg: #052b05; }
            .flair-tabs[data-theme="light"] { --tab-fg: #222; --tab-border: #9a9a9a; --tab-hover: rgba(0,0,0,.07); --tab-accent: #0078d4; --tab-accent-fg: #fff; }
            .flair-tabs .flair-tab { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 5px; flex: 0 0 auto; white-space: nowrap; line-height: 1.2; padding: 8px 16px; border-radius: 999px; border: 1px solid var(--tab-border); background: transparent; color: var(--tab-fg); font-weight: bold; font-size: 0.95em; cursor: pointer; }
            .flair-tabs .flair-tab:hover { background: var(--tab-hover); }
            .flair-tabs .flair-tab:focus-visible { outline: 2px solid var(--tab-accent); outline-offset: 2px; }
            .flair-tabs .flair-tab[aria-selected="true"] { background: var(--tab-accent); border-color: var(--tab-accent); color: var(--tab-accent-fg); }
            .flair-tabs .flair-tab .flair-tab-count { font-weight: normal; font-size: 0.85em; opacity: .75; }
            .flair-category:not([hidden]) { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 8px; padding: 10px; }
            .flair-category .flair-item { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; margin: 0; padding: 8px 10px; border: 1px solid rgba(128,128,128,.4); border-radius: 10px; cursor: pointer; transition: border-color .15s, background .15s; }
            .flair-category .flair-item:hover { border-color: currentColor; background: rgba(128,128,128,.12); }
            .flair-category .flair-item label { display: flex !important; flex-wrap: wrap !important; justify-content: center !important; align-items: center !important; column-gap: 6px; width: 100%; text-align: center; }
            .flair-category .flair-item .cost-text { display: block !important; flex: 0 0 100% !important; text-align: center !important; font-size: 0.85em; opacity: .85; }
            .flair-category .flair-item.purchased { opacity: .6; }
            .flair-category .flair-item .flair-cat { font-size: 0.7em; opacity: .65; margin-top: 2px; }
            .flair-inventory-empty { grid-column: 1 / -1; text-align: center; opacity: .8; padding: 18px 8px; }
            .flair-notice { text-align: center; font-weight: bold; margin: 0 0 10px; }
            .flair-category .flair-item.equipped { border-color: currentColor; background: rgba(128,128,128,.18); box-shadow: inset 0 0 0 1px currentColor; }
            .flair-item.equipped label { font-weight: bold; }
            .flair-limited { margin-top: 5px; padding: 1px 9px; border-radius: 999px; background: #fdd835; color: #1a1a1a; font-size: 0.75em; font-weight: bold; }
            .flair-status { text-align: center; margin: 4px 0 12px; }
            .flair-status-line { font-weight: bold; }
            .flair-status-hint { font-size: 0.8em; opacity: .8; margin-top: 2px; }
            .flair-category[hidden] { display: none; }
            .flair-category > legend { display: none; }
        `;
        document.head.appendChild(style);
    }

    const panels = [...flairOptions.querySelectorAll("fieldset.flair-category")];
    if (panels.length < 2) return;

    let saved = null;
    try { saved = localStorage.getItem("flairShopTab"); } catch {}

    const bar = document.createElement("div");
    bar.className = "flair-tabs";
    bar.dataset.theme = currentSiteTheme();
    bar.setAttribute("role", "tablist");

    const select = (name) => {
        panels.forEach(p => { p.hidden = p.dataset.category !== name; });
        bar.querySelectorAll(".flair-tab").forEach(b => b.setAttribute("aria-selected", b.dataset.category === name));
        try { localStorage.setItem("flairShopTab", name); } catch {}
    };

    panels.forEach(p => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "flair-tab";
        btn.setAttribute("role", "tab");
        btn.dataset.category = p.dataset.category;
        btn.textContent = p.dataset.label || p.dataset.category;
        const count = document.createElement("span");
        count.className = "flair-tab-count";
        count.textContent = `(${p.querySelectorAll(".flair-item").length})`;
        btn.appendChild(count);
        btn.addEventListener("click", () => select(p.dataset.category));
        bar.appendChild(btn);
    });

    flairOptions.insertBefore(bar, flairOptions.firstChild);
    select(panels.some(p => p.dataset.category === saved) ? saved : panels[0].dataset.category);
}

async function initFlairShop() {
    let points = parseInt(localStorage.getItem("userPoints")) || 0;
    let ownedFlairs = JSON.parse(localStorage.getItem("ownedFlairs")) || [];
    let redeemedCodes = JSON.parse(localStorage.getItem("redeemedCodes")) || [];

    const pointsDisplay = document.getElementById("points-display");
    const flairOptions = document.getElementById("flair-options");
    const message = document.getElementById("flair-message");
    const message2 = document.getElementById("flair-message2");
    const promoInput = document.getElementById("promo-input");
    const redeemButton = document.getElementById("redeem-button");
    const promoMessage = document.getElementById("promo-message");

    function savePoints() {
        localStorage.setItem("userPoints", points);
    }

    function saveFlairs() {
        localStorage.setItem("ownedFlairs", JSON.stringify(ownedFlairs));
    }

    const flairData = await fetchFlairData();
    renderAnnouncements(flairData);
    let pointsPerMinute = await getEventBonus(flairData);

    pointsDisplay.textContent = formatCurrency(points);

// Points interval — runs every 3 minutes, awards points and refreshes event display
setInterval(async () => {
    const freshData = await fetchFlairData();
    pointsPerMinute = await getEventBonus(freshData);
    const prev = points;
    points += pointsPerMinute;
    savePoints();
    animatePoints(pointsDisplay, prev, points);
}, 180000);

// Event status check — runs every 30 seconds, hides banner if event has ended
setInterval(async () => {
    const freshData = await fetchFlairData();
    renderAnnouncements(freshData);
    const now = new Date();

    let anyActive = false;

    for (const event of (freshData.events || [])) {
        const start = new Date(event.start.replace(" ", "T"));
        const end = new Date(event.end.replace(" ", "T"));
        if (now >= start && now <= end) {
            anyActive = true;
            break;
        }
    }

    // Also check presence bonuses (Cody and Joseph)
    const presenceActive = (await getPlayingFriends(freshData)).length > 0;

    if (!anyActive && !presenceActive) {
        const eventMsg = document.getElementById("event-message");
        if (eventMsg) eventMsg.style.display = "none";
    } else {
        // Something is still active — do a full refresh of the banner text
        pointsPerMinute = await getEventBonus(freshData);
    }
}, 30000);

    flairOptions.innerHTML = "";

    const categories = {};
    // The shop only lists items that are currently available; everything you own lives in the Inventory tab
    (flairData.flairs || []).filter(f => flairAvailable(f)).forEach(flair => {
        const cat = flair.category || "Other";
        if (!categories[cat]) categories[cat] = [];
        categories[cat].push(flair);
    });

    const defaultTariffReason = "📈 Price adjusted due to tariffs imposed by Princess Peach";

    for (const [category, flairs] of Object.entries(categories)) {
        const fieldset = document.createElement("fieldset");
        const legend = document.createElement("legend");
        legend.textContent = category;
        fieldset.appendChild(legend);

        flairs.forEach(flair => {
            const container = document.createElement("div");
            container.className = "flair-item";

            const label = document.createElement("label");
            const input = document.createElement("input");
            input.type = "checkbox";
            input.name = "flair";
            input.value = flair.value;

            const costSpan = document.createElement("span");
            costSpan.className = "cost-text";

            label.appendChild(input);
            label.appendChild(document.createTextNode(` ${flair.displayName || formatFlairName(flair.value)}`));
            label.appendChild(costSpan);

            if (flair.description) {
                const desc = document.createElement("div");
                desc.className = "flair-description";
                desc.textContent = flair.description;
                container.appendChild(desc);
            }

            container.appendChild(label);

            if (flair.limited && (flair.limited.label || flair.limited.start || flair.limited.end)) {
                const note = document.createElement("div");
                note.className = "flair-limited";
                note.textContent = limitedNoticeText(flair.limited);
                container.appendChild(note);
            }

            fieldset.appendChild(container);
        });

        fieldset.className = "flair-category";
        fieldset.dataset.category = category;
        flairOptions.appendChild(fieldset);
    }

    // Inventory tab: everything you've bought, with equip / unequip
    const inventory = document.createElement("fieldset");
    inventory.className = "flair-category flair-inventory";
    inventory.dataset.category = "Inventory";
    inventory.dataset.label = "🎒 Inventory";
    flairOptions.appendChild(inventory);

    buildShopTabs(flairOptions);

    const checkboxes = flairOptions.querySelectorAll("input[type='checkbox']");

    // Which flair is currently equipped (only one at a time; a bundle counts as one flair)
    let equipped = null;
    try { equipped = localStorage.getItem("equippedFlair"); } catch {}
    if (!equipped && typeof chattable?.user?.flair === "string") equipped = chattable.user.flair;
    if (!equipped || !ownedFlairs.includes(equipped)) equipped = null;

    const status = document.createElement("div");
    status.className = "flair-status";
    const notice = document.createElement("div");
    notice.className = "flair-notice";
    notice.style.display = "none";
    const firstPanel = flairOptions.querySelector("fieldset.flair-category");
    flairOptions.insertBefore(status, firstPanel);
    flairOptions.insertBefore(notice, firstPanel);

    let noticeTimer;
    const showNotice = (text) => {
        notice.textContent = text;
        notice.style.display = "block";
        clearTimeout(noticeTimer);
        noticeTimer = setTimeout(() => { notice.style.display = "none"; }, 3500);
    };

    const toggleEquip = (flair) => {
        if (equipped === flair) {
            chattable.setFlair("none");
            setEquipped(null);
            showMessage(document.getElementById("remove-flair-message"));
        } else {
            chattable.setFlair(flair);
            setEquipped(flair);
            showMessage(message);
        }
    };

    const renderInventory = () => {
        const owned = (flairData.flairs || []).filter(f => ownedFlairs.includes(f.value));
        owned.sort((a, b) => (b.value === equipped) - (a.value === equipped));   // equipped first
        inventory.innerHTML = "";

        const legend = document.createElement("legend");
        legend.textContent = "Inventory";
        inventory.appendChild(legend);

        if (!owned.length) {
            const empty = document.createElement("div");
            empty.className = "flair-inventory-empty";
            empty.textContent = "Nothing here yet — buy something in the shop and it will show up here.";
            inventory.appendChild(empty);
        }

        owned.forEach(flair => {
            const container = document.createElement("div");
            container.className = "flair-item" + (flair.value === equipped ? " equipped" : "");

            const label = document.createElement("label");
            label.appendChild(document.createTextNode(` ${flair.displayName || formatFlairName(flair.value)}`));
            const state = document.createElement("span");
            state.className = "cost-text";
            state.textContent = flair.value === equipped ? "✓ Equipped — click to unequip" : "Click to equip";
            label.appendChild(state);
            container.appendChild(label);

            const cat = document.createElement("div");
            cat.className = "flair-cat";
            cat.textContent = flair.category || "Other";
            container.appendChild(cat);

            container.addEventListener("click", () => toggleEquip(flair.value));
            inventory.appendChild(container);
        });

        const count = flairOptions.querySelector('.flair-tab[data-category="Inventory"] .flair-tab-count');
        if (count) count.textContent = `(${owned.length})`;
    };

    const refreshers = [];
    const updateEquippedUI = () => {
        refreshers.forEach(fn => fn());
        renderInventory();
        const info = equipped ? flairDataMap[equipped] : null;
        status.innerHTML = "";
        const line = document.createElement("div");
        line.className = "flair-status-line";
        line.textContent = equipped
            ? `✓ Equipped: ${info?.displayName || formatFlairName(equipped)}`
            : "No flair equipped";
        const hint = document.createElement("div");
        hint.className = "flair-status-hint";
        hint.textContent = "Buy items in the shop tabs, then equip or unequip them from 🎒 Inventory. Only one flair can be active at a time — a bundle is a single flair that mixes several effects together.";
        status.append(line, hint);
    };
    const setEquipped = (value) => {
        equipped = value;
        try {
            if (value) localStorage.setItem("equippedFlair", value);
            else localStorage.removeItem("equippedFlair");
        } catch {}
        updateEquippedUI();
    };
    applyEquipped = setEquipped;

    checkboxes.forEach(checkbox => {
        const container = checkbox.closest(".flair-item");
        const label = checkbox.parentElement;
        const flair = checkbox.value;
        const flairInfo = flairDataMap[flair];
        let cost = flairPrices[flair] || 0;
        let originalCost = cost;

        if (flairInfo?.tariff) {
            const { type, amount } = flairInfo.tariff;
            if (type === "percent") {
                cost += Math.ceil(cost * (amount / 100));
            } else if (type === "flat") {
                cost += amount;
            }
            label.classList.add("tariffed");
            label.title = flairInfo.tariff.tooltip || defaultTariffReason;
        }

        const costText = label.querySelector(".cost-text");

        // The shop always shows the price; items you own are just dimmed
        const refresh = () => {
            container.classList.toggle("purchased", ownedFlairs.includes(flair));
            checkbox.checked = false;
            if (!costText) return;
            if (cost === 0) {
                costText.textContent = "FREE";
            } else if (flairInfo?.tariff) {
                costText.innerHTML = `<span style="text-decoration:line-through;opacity:0.6">${formatCurrency(originalCost)}</span> → <strong>${formatCurrency(cost)}</strong>`;
            } else {
                costText.textContent = formatCurrency(cost);
            }
        };
        refreshers.push(refresh);

        container.addEventListener("click", (e) => {
            e.preventDefault();

            if (ownedFlairs.includes(flair)) {
                showNotice("You already own this — equip it from 🎒 Inventory.");
                return;
            }
            if (flairInfo?.limited && !flairAvailable(flairInfo)) {   // window closed while the page was open
                container.style.display = "none";
                return;
            }
            if (points < cost) {
                showMessage(message2);
                return;
            }
            const prev = points;
            points -= cost;
            ownedFlairs.push(flair);
            savePoints();
            saveFlairs();
            animatePoints(pointsDisplay, prev, points);
            chattable.setFlair(flair);
            setEquipped(flair);
            showMessage(message);
            showNotice(`Bought and equipped ${flairInfo?.displayName || formatFlairName(flair)}! Manage it in 🎒 Inventory.`);
        });
    });

    updateEquippedUI();

    redeemButton.addEventListener("click", async () => {
        const promoCode = promoInput.value.trim();
        const promoData = await fetchFlairData();

        let text = "";
        let color = "red";

        if (!promoCode) {
            text = "⚠️ Please enter a promo code!";
        } else if (redeemedCodes.includes(promoCode)) {
            text = "❌ You have already redeemed this promo code!";
        } else if (promoData.promoCodes?.[promoCode]) {
            const promo = promoData.promoCodes[promoCode];
            const expires = new Date(promo.expires.replace(" ", "T"));
            if (new Date() > expires) {
                text = "⏳ This promo code has expired!";
            } else {
                const prev = points;
                points += promo.points;
                redeemedCodes.push(promoCode);
                savePoints();
                localStorage.setItem("redeemedCodes", JSON.stringify(redeemedCodes));
                animatePoints(pointsDisplay, prev, points);
                text = `✅ Success! You earned ${formatCurrency(promo.points)}.`;
                color = "green";
                promoInput.value = "";
            }
        } else {
            text = "⚠️ Invalid promo code!";
        }

        promoMessage.textContent = text;
        promoMessage.style.color = color;
        showMessage(promoMessage, 3000);
    });

    promoInput.addEventListener("keydown", (e) => {
        if (e.key === "Enter") redeemButton.click();
    });

    pointsDisplay.textContent = formatCurrency(points);
}

document.addEventListener("DOMContentLoaded", () => {
    initFlairShop();

    document.getElementById("remove-flair").addEventListener("click", (e) => {
        e.preventDefault();
        chattable.setFlair("none");
        if (applyEquipped) applyEquipped(null);
        showMessage(document.getElementById("remove-flair-message"));
    });

    document.getElementById("reset-purchases").addEventListener("click", (e) => {
        e.preventDefault();
        if (!confirm("Are you sure you want to reset all your flair purchases?")) return;
        localStorage.setItem("ownedFlairs", JSON.stringify([]));
        localStorage.removeItem("equippedFlair");
        chattable.setFlair("none");
        setTimeout(() => location.reload(), 300);
    });
});

function exportShopData() {
    const data = {
        userPoints: localStorage.getItem("userPoints"),
        ownedFlairs: localStorage.getItem("ownedFlairs"),
        redeemedCodes: localStorage.getItem("redeemedCodes")
    };
    const blob = new Blob([btoa(JSON.stringify(data))], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = Object.assign(document.createElement("a"), { href: url, download: "yourflairshop.savedata" });
    a.click();
    URL.revokeObjectURL(url);
}

function importShopData(event) {
    const file = event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (e) => {
        try {
            const data = JSON.parse(atob(e.target.result));
            localStorage.setItem("userPoints", data.userPoints);
            localStorage.setItem("ownedFlairs", data.ownedFlairs);
            localStorage.setItem("redeemedCodes", data.redeemedCodes);
            alert("✅ Import successful! Reload the page to see changes.");
        } catch {
            alert("❌ Failed to import data. File might be corrupted.");
        }
    };
    reader.readAsText(file);
}
