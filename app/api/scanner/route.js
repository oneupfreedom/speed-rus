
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

const MIN_LIQUIDITY_USD = 4500;
const MIN_MCAP_USD = 7500;
const MAX_MCAP_USD = 250_000;
const STORAGE_KEY = "elysium_montra_auto_watchlist_v3";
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
const clean = Array.isArray(list) ? list.slice(0, 150) : [];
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
const pairAddress = pair?.pairAddress || null;
const symbol = pair?.baseToken?.symbol || "TOKEN";
const quoteSymbol = pair?.quoteToken?.symbol || "";
const mcap = num(pair?.marketCap ?? pair?.fdv, 0);
const liquidityUsd = num(pair?.liquidity?.usd, 0);
const chg5m = num(pair?.priceChange?.m5, 0);
const chg1h = num(pair?.priceChange?.h1, 0);
const chg24h = num(pair?.priceChange?.h24, 0);
const vol1h = num(pair?.volume?.h1, 0);
const vol24h = num(pair?.volume?.h24, 0);

const b5 = num(pair?.txns?.m5?.buys, 0);
const s5 = num(pair?.txns?.m5?.sells, 0);
const b1 = num(pair?.txns?.h1?.buys, 0);
const s1 = num(pair?.txns?.h1?.sells, 0);
const b24 = num(pair?.txns?.h24?.buys, 0);
const s24 = num(pair?.txns?.h24?.sells, 0);

const recentTxns = b5 + s5 + b1 + s1;
const totalTxns = recentTxns + b24 + s24;
const hasActivity = totalTxns > 0 || vol1h >= 250 || vol24h >= 1000;
const hasRecentFlow = recentTxns > 0 || vol1h >= 250;

const r5 = Number((b5 / Math.max(s5, 1)).toFixed(2));
const r1 = Number((b1 / Math.max(s1, 1)).toFixed(2));
const r24 = Number((b24 / Math.max(s24, 1)).toFixed(2));
const liqPct =
mcap > 0 ? Number(((liquidityUsd / mcap) * 100).toFixed(1)) : 0;

const liqOk = liquidityUsd >= MIN_LIQUIDITY_USD;
const inCap = mcap >= MIN_MCAP_USD && mcap <= MAX_MCAP_USD;
const heavy1hSells = s1 > b1 && r1 < 1.0;

let score = 40;
const notes = [];

if (!hasActivity) {
score -= 20;
notes.push("Quiet / 0 txns");
} else {
score += 8;
notes.push(`${totalTxns} txns`);
}

if (inCap) {
score += 12;
notes.push("Micro-cap");
} else if (mcap > 0 && mcap < MIN_MCAP_USD) {
score -= 10;
notes.push("Tiny cap");
}

if (liqOk) {
score += 10;
notes.push(`Liq $${Math.round(liquidityUsd).toLocaleString()}`);
} else {
score -= 20;
notes.push("Low liq");
}

if (!hasRecentFlow && hasActivity) {
score -= 14;
notes.push("Flat 5m/1h");
}

if (
hasRecentFlow &&
chg1h >= -15 &&
chg1h <= 95 &&
chg5m >= -15 &&
chg5m <= 60
) {
score += 14;
notes.push("1h/5m coil");
} else if (chg1h < -10 || chg24h < -15) {
score -= 14;
notes.push("Pullback");
} else if (chg5m > 150) {
score -= 16;
notes.push("5m spike");
}

if (chg24h > 0 && chg24h <= 250 && hasActivity) {
score += 10;
notes.push("Healthy 24h");
} else if (chg24h > 400) {
score -= 15;
notes.push("Extended 24h");
}

if (hasActivity && !heavy1hSells && (r1 >= 1.0 || r24 >= 1.1)) {
score += 10;
notes.push("Buy flow");
} else if (heavy1hSells) {
score -= 22;
notes.push("Sell pressure");
}

if (vol1h >= 1000 || vol24h >= 2500) score += 6;

score = Math.max(0, Math.min(100, score));

const qualified =
hasActivity &&
hasRecentFlow &&
liqOk &&
inCap &&
!heavy1hSells &&
chg1h >= -15 &&
chg5m <= 150 &&
score >= 75;

const badge =
!liqOk || heavy1hSells || score < 55
? "CAUTION"
: qualified
? "MATCH"
: "WATCH";

return {
tokenAddress,
pairAddress,
symbol,
quoteSymbol,
dexUrl: pairAddress
? `https://dexscreener.com/elysium/${pairAddress}`
: `https://dexscreener.com/elysium/${tokenAddress}`,
mcap,
liquidityUsd,
priceChange: { m5: chg5m, h1: chg1h, h24: chg24h },
volume: { h1: vol1h, h24: vol24h },
summary: {
liquidity: liqOk
? `$${Math.round(liquidityUsd).toLocaleString()} (${liqPct}%)`
: `Low ($${Math.round(liquidityUsd).toLocaleString()})`,
sellPressure: !hasActivity
? "No recent txns"
: heavy1hSells
? `Heavy 1h sells (${r1}x)`
: `Flow 5m ${r5}x · 1h ${r1}x · 24h ${r24}x`,
chart1h24h: notes.slice(0, 3).join(" · ") || "Active pair",
},
score,
badge,
qualified,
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
const map = new Map();
for (const c of saved) {
const k = normAddr(c?.tokenAddress);
if (k) map.set(k, c);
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
if (!addr) continue;
const prev = bestPairs.get(addr);
if (
!prev ||
num(p?.liquidity?.usd, 0) > num(prev?.liquidity?.usd, 0)
) {
bestPairs.set(addr, p);
}
}
}

for (const [k, prev] of map.entries()) {
const fresh = bestPairs.get(k);
if (fresh) map.set(k, evaluatePair(fresh));
else map.set(k, prev);
}

const evaluated = Array.from(bestPairs.values())
.map(evaluatePair)
.filter((c) => c.tokenAddress && c.mcap > 0)
.sort((a, b) => b.score - a.score);

const matches = evaluated.filter((c) => c.qualified).slice(0, 8);
const picks = matches.length > 0 ? matches : evaluated.slice(0, 6);
for (const pick of picks) {
map.set(normAddr(pick.tokenAddress), pick);
}

const finalList = Array.from(map.values()).sort((a, b) => b.score - a.score);
await saveCoins(finalList);

return NextResponse.json({
ok: true,
discovered: evaluated.length,
matches: matches.length,
coins: finalList,
});
}
