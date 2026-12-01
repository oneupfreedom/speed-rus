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
const
