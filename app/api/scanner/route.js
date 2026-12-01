
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const DEX_QUERIES = [
"elysium",
"montra",
"whype",
"kntq",
"usdc",
"usdt",
"eth",
"meme",
"ai",
"cat",
"dog",
"pepe",
];

const TRUSTED_QUOTES = new Set([
"WHYPE",
"HYPE",
"USDC",
"USDT",
"WETH",
"ETH",
"KNTQ",
]);

const TOP_COIL_LIMIT = 3;
const MIN_LIQUIDITY_USD = 4500;
const DEEP_LIQUIDITY_USD = 15_000;
const MAX_LIQUIDITY_TO_MCAP = 2.5;
const IDEAL_MIN_MCAP_USD = 25_000;
const IDEAL_MAX_MCAP_USD = 100_000;
const FALLBACK_MAX_MCAP_USD = 250_000;
const MIN_PAIR_AGE_MS = 15 * 60 * 1000; // 15m post-sniper shakeout
const FRESH_LAUNCH_WINDOW_MS = 24 * 60 * 60 * 1000; // 24h fresh launch window
const MAX_PREFERRED_AGE_MS = 5 * 24 * 60 * 60 * 1000; // 5d preferred age cap
const STORAGE_KEY = "elysium_montra_auto_watchlist_v4";
const memoryStore = new Map();

function num(v, fallback = 0) {
const n = Number(v);
return Number.isFinite(n) ? n : fallback;
}

function normAddr(v) {
if (!v || typeof v !== "string") return "";
const m = v.trim().match(/0x[a-fA-F0-9]{40}/);
return m ? m[0].toLowerCase() : "";
}

function safeDexUrl(pair, pairAddress) {
const rawUrl = typeof pair?.url === "string" ? pair.url.trim() : "";
if (/^https:\/\/dexscreener\.com\/elysium\/0x[a-fA-F0-9]{40}/i.test(rawUrl)) {
return rawUrl;
}
return pairAddress ? `https://dexscreener.com/elysium/${pairAddress}` : null;
}

function formatAge(createdAtMs) {
if (!createdAtMs || createdAtMs <= 0) return "Unknown";
const diffMs = Math.max(0, Date.now() - createdAtMs);
const mins = Math.floor(diffMs / 60_000);
if (mins < 60) return `${mins}m`;
const hours = Math.floor(mins / 60);
if (hours < 24) return `${hours}h`;
const days = Math.floor(hours / 24);
return `${days}d`;
}

async function fetchJson(url, ms = 3200) {
const ctrl = new AbortController();
const id = setTimeout(() => ctrl.abort(), ms);
try {
const res = await fetch(url, { cache: "no-store", signal: ctrl.signal });
return res.ok ? await res.json() : null;
} catch {
return null;
} finally {
clearTimeout(id);
}
}

async function loadCoins() {
const kvUrl =
process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const kvToken =
process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
if (kvUrl && kvToken) {
try {
const res = await fetch(
`${kvUrl}/get/${encodeURIComponent(STORAGE_KEY)}`,
{
headers: { Authorization: `Bearer ${kvToken}` },
cache: "no-store",
}
);
if (res.ok) {
const d = await res.json();
if (typeof d?.result === "string") return JSON.parse(d.result);
if (Array.isArray(d?.result)) return d.result;
}
} catch {}
}
return memoryStore.get(STORAGE_KEY) || [];
}

async function saveCoins(list) {
const clean = Array.isArray(list) ? list.slice(0, TOP_COIL_LIMIT) : [];
memoryStore.set(STORAGE_KEY, clean);
const kvUrl =
process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const kvToken =
process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
if (kvUrl && kvToken) {
try {
await fetch(`${kvUrl}/set/${encodeURIComponent(STORAGE_KEY)}`, {
method: "POST",
headers: {
Authorization: `Bearer ${kvToken}`,
"Content-Type": "application/json",
},
body: JSON.stringify(JSON.stringify(clean)),
});
} catch {}
}
}

function evaluatePair(pair) {
const tokenAddress = normAddr(pair?.baseToken?.address);
const pairAddress = normAddr(pair?.pairAddress);
const dexUrl = safeDexUrl(pair, pairAddress);
const symbol = pair?.baseToken?.symbol || "TOKEN";
const quoteSymbol = (pair?.quoteToken?.symbol || "").toUpperCase();
const mcap = num(pair?.marketCap ?? pair?.fdv, 0);
const liquidityUsd = num(pair?.liquidity?.usd, 0);
const quoteLiq = num(pair?.liquidity?.quote, 0);
const chg5m = num(pair?.priceChange?.m5, 0);
const chg1h = num(pair?.priceChange?.h1, 0);
const chg24h = num(pair?.priceChange?.h24, 0);
const vol1h = num(pair?.volume?.h1, 0);
const vol24h = num(pair?.volume?.h24, 0);
const createdAt = num(pair?.pairCreatedAt, 0);

const b5 = num(pair?.txns?.m5?.buys, 0);
const s5 = num(pair?.txns?.m5?.sells, 0);
const b1 = num(pair?.txns?.h1?.buys, 0);
const s1 = num(pair?.txns?.h1?.sells, 0);
const b24 = num(pair?.txns?.h24?.buys, 0);
const s24 = num(pair?.txns?.h24?.sells, 0);

const recentTxns = b5 + s5 + b1 + s1;
const totalTxns = recentTxns + b24 + s24;
const hasActivity = totalTxns >= 15 || vol1h >= 250 || vol24h >= 1000;
const hasRecentFlow = recentTxns > 0 || vol1h >= 250;

const hasKnownAge = createdAt > 0;
const ageMs = hasKnownAge ? Date.now() - createdAt : FRESH_LAUNCH_WINDOW_MS;
const ageLabel = formatAge(createdAt);
const sniperShakeoutDone = ageMs >= MIN_PAIR_AGE_MS;
const isFreshLaunch =
hasKnownAge && ageMs >= MIN_PAIR_AGE_MS && ageMs <= FRESH_LAUNCH_WINDOW_MS;
const isStalePair = hasKnownAge && ageMs > MAX_PREFERRED_AGE_MS;

const r5 = Number((b5 / Math.max(s5, 1)).toFixed(2));
const r1 = Number((b1 / Math.max(s1, 1)).toFixed(2));
const r24 = Number((b24 / Math.max(s24, 1)).toFixed(2));
const liqRatio = mcap > 0 ? liquidityUsd / mcap : 0;
const liqPct = Number((liqRatio * 100).toFixed(1));

const trustedQuote = !quoteSymbol || TRUSTED_QUOTES.has(quoteSymbol);
const validContract = Boolean(tokenAddress && pairAddress && dexUrl);
const liqOk =
liquidityUsd >= MIN_LIQUIDITY_USD &&
liqRatio <= MAX_LIQUIDITY_TO_MCAP &&
(pair?.liquidity?.quote === undefined || quoteLiq > 0);
const deepLiq = liquidityUsd >= DEEP_LIQUIDITY_USD;

const inIdeal10xZone =
mcap >= IDEAL_MIN_MCAP_USD && mcap <= IDEAL_MAX_MCAP_USD;
const inExtendedMicroZone =
mcap > IDEAL_MAX_MCAP_USD && mcap <= FALLBACK_MAX_MCAP_USD;

const heavy1hSells = s1 > b1 && r1 < 1.0;
const sniperDump =
!sniperShakeoutDone ||
chg1h < -25 ||
chg5m < -20 ||
liqRatio > MAX_LIQUIDITY_TO_MCAP;
const alreadyExploded = chg5m > 120 || chg1h > 120 || chg24h > 300;

let score = 32;
const notes = [];

if (!validContract || !trustedQuote) {
score -= 35;
notes.push(
!trustedQuote ? `Risky quote (${quoteSymbol})` : "Unverified pair"
);
} else {
score += 6;
}

if (!sniperShakeoutDone) {
score -= 35;
notes.push(`Sniper phase (${ageLabel})`);
} else if (sniperDump) {
score -= 35;
notes.push("Dump / rug risk");
} else if (isFreshLaunch) {
score += 18;
notes.push(`Fresh launch (${ageLabel})`);
} else if (isStalePair) {
score -= 10;
notes.push(`Older pair (${ageLabel})`);
} else {
score += 8;
notes.push(`Post-sniper (${ageLabel})`);
}

if (inIdeal10xZone) {
score += 18;
notes.push("10x zone ($25K-$100K)");
} else if (inExtendedMicroZone) {
score -= 10;
notes.push("Over $100K target");
} else if (mcap > 0 && mcap < IDEAL_MIN_MCAP_USD) {
score -= 8;
notes.push("Under $25K");
} else {
score -= 22;
notes.push("Out of range");
}

if (liqOk) {
score += deepLiq ? 15 : 10;
notes.push(
deepLiq
? `Deep liq $${Math.round(liquidityUsd).toLocaleString()}`
: `Liq $${Math.round(liquidityUsd).toLocaleString()}`
);
} else {
score -= 28;
notes.push("Weak/thin liq");
}

const isTightCoil =
hasRecentFlow &&
!sniperDump &&
!alreadyExploded &&
Math.abs(chg5m) <= 18 &&
chg1h >= -12 &&
chg1h <= 55;

if (isTightCoil) {
score += 18;
notes.push("Tight coil");
} else if (alreadyExploded) {
score -= 22;
notes.push("Already pumped");
} else if (!hasRecentFlow && hasActivity) {
score -= 14;
notes.push("Flat 5m/1h");
}

if (!heavy1hSells && (r1 >= 1.0 || r24 >= 1.1)) {
score += 12;
notes.push("Buy flow");
} else if (heavy1hSells) {
score -= 24;
notes.push("Sell pressure");
}

score = Math.max(0, Math.min(100, score));

const qualified =
validContract &&
trustedQuote &&
!sniperDump &&
!heavy1hSells &&
!alreadyExploded &&
liqOk &&
inIdeal10xZone &&
hasActivity &&
hasRecentFlow &&
score >= 68;

const badge =
!validContract ||
!trustedQuote ||
sniperDump ||
!liqOk ||
heavy1hSells ||
score < 52
? "CAUTION"
: qualified
? "MATCH"
: "WATCH";

const strongBuySetup =
qualified &&
isFreshLaunch &&
deepLiq &&
isTightCoil &&
r1 >= 1.15 &&
score >= 82;

const buyAlert = strongBuySetup
? {
level: "STRONG_BUY",
label: `ALERT · STRONG SETUP (${score}/100)`,
action:
"Fresh post-sniper coil + deep liq + buy flow. Verify DexScreener chart & LP before entry.",
}
: qualified
? {
level: "PROBE_BUY",
label: `ALERT · PROBE ZONE (${score}/100)`,
action:
"Meets $25K-$100K coil rules. Confirm live candles & liquidity depth on DexScreener first.",
}
: badge === "WATCH"
? {
level: "MONITOR",
label: `MONITOR ONLY (${score}/100)`,
action: "Wait for stronger 1h/5m buy flow or cleaner entry range.",
}
: {
level: "AVOID",
label: `NO BUY · CAUTION (${score}/100)`,
action: "Do not enter — failed liquidity, flow, or post-sniper check.",
};

return {
tokenAddress,
pairAddress,
symbol,
quoteSymbol,
ageLabel,
isFreshLaunch,
dexUrl,
mcap,
liquidityUsd,
priceChange: { m5: chg5m, h1: chg1h, h24: chg24h },
volume: { h1: vol1h, h24: vol24h },
checks: {
liqDepthOk: liqOk,
flowOk: hasRecentFlow && !heavy1hSells,
pairSafeOk: validContract && trustedQuote && !sniperDump,
},
summary: {
liquidity: liqOk
? `$${Math.round(liquidityUsd).toLocaleString()} (${liqPct}%)`
: `Low ($${Math.round(liquidityUsd).toLocaleString()})`,
sellPressure: !hasRecentFlow
? "Flat recent flow"
: heavy1hSells
? `Heavy 1h sells (${r1}x)`
: `Flow 5m ${r5}x · 1h ${r1}x · 24h ${r24}x`,
chart1h24h: notes.slice(0, 3).join(" · ") || "Coiling setup",
verifyReminder:
"Verify on DexScreener: Liq depth · Buy/Sell flow · Contract & LP safety",
},
score,
badge,
qualified,
buyAlert,
};
}

export async function DELETE(req) {
const { searchParams } = new URL(req.url);
const addr = normAddr(searchParams.get("address"));
if (!addr) {
return NextResponse.json(
{ ok: false, error: "Missing address" },
{ status: 400 }
);
}
const current = await loadCoins();
const next = current.filter((c) => normAddr(c?.tokenAddress) !== addr);
await saveCoins(next);
return NextResponse.json({ ok: true, coins: next });
}

export async function GET() {
const saved = await loadCoins();
const savedMap = new Map();
for (const c of saved) {
const k = normAddr(c?.tokenAddress);
if (k) savedMap.set(k, c);
}

const results = await Promise.all(
DEX_QUERIES.map((q) =>
fetchJson(
`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`
)
)
);

const bestPairs = new Map();
for (const data of results) {
if (!Array.isArray(data?.pairs)) continue;
for (const p of data.pairs) {
if (p?.chainId !== "elysium") continue;
const addr = normAddr(p?.baseToken?.address);
const pairAddr = normAddr(p?.pairAddress);
const liq = num(p?.liquidity?.usd, 0);
if (!addr || !pairAddr || liq <= 0) continue;
const prev = bestPairs.get(addr);
if (!prev || liq > num(prev?.liquidity?.usd, 0)) {
bestPairs.set(addr, p);
}
}
}

const evaluated = Array.from(bestPairs.values())
.map(evaluatePair)
.filter(
(c) =>
c.tokenAddress &&
c.pairAddress &&
c.dexUrl &&
c.mcap > 0 &&
c.liquidityUsd > 0
)
.sort((a, b) => b.score - a.score);

const freshIdealCoils = evaluated.filter(
(c) =>
c.badge !== "CAUTION" &&
c.isFreshLaunch &&
c.mcap >= IDEAL_MIN_MCAP_USD &&
c.mcap <= IDEAL_MAX_MCAP_USD
);

const otherIdealCoils = evaluated.filter(
(c) =>
c.badge !== "CAUTION" &&
!c.isFreshLaunch &&
c.mcap >= IDEAL_MIN_MCAP_USD &&
c.mcap <= IDEAL_MAX_MCAP_USD
);

const extendedMicroCoils = evaluated.filter(
(c) =>
c.badge !== "CAUTION" &&
c.mcap > IDEAL_MAX_MCAP_USD &&
c.mcap <= FALLBACK_MAX_MCAP_USD
);

const refreshedSaved = [];
for (const [addr] of savedMap.entries()) {
const fresh = evaluated.find((c) => normAddr(c.tokenAddress) === addr);
if (fresh && fresh.badge !== "CAUTION" && fresh.dexUrl) {
refreshedSaved.push(fresh);
}
}

const pool = [
...freshIdealCoils,
...otherIdealCoils,
...refreshedSaved,
...extendedMicroCoils,
];

const dedupedTop3 = [];
const seen = new Set();

for (const item of pool) {
const addr = normAddr(item.tokenAddress);
if (!addr || seen.has(addr)) continue;
seen.add(addr);
dedupedTop3.push(item);
if (dedupedTop3.length === TOP_COIL_LIMIT) break;
}

if (dedupedTop3.length < TOP_COIL_LIMIT) {
for (const item of evaluated) {
const addr = normAddr(item.tokenAddress);
if (!addr || seen.has(addr) || item.badge === "CAUTION") continue;
seen.add(addr);
dedupedTop3.push(item);
if (dedupedTop3.length === TOP_COIL_LIMIT) break;
}
}

const finalList = dedupedTop3.slice(0, TOP_COIL_LIMIT);
await saveCoins(finalList);

return NextResponse.json({
ok: true,
discovered: evaluated.length,
matches: finalList.filter((c) => c.qualified).length,
coins: finalList,
});
}
