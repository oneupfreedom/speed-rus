
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const RPC_URL = "https://rpc.elysium.kinetiq.xyz";
const POOL_MANAGER = "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1";

// keccak256("Initialize(bytes32,address,address,uint24,int24,address,uint160,int24)")
const INITIALIZE_TOPIC =
"0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438";

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

const CONFIG = {
LOOKBACK_BLOCKS: 1500,
BLOCK_CHUNK_SIZE: 500,
MIN_LIQUIDITY_USD: 3500,
MIN_MCAP_USD: 5000,
MAX_MCAP_USD: 250_000,
MAX_WATCHLIST_COINS: 200,
};

const STORAGE_KEY = "elysium_montra_auto_watchlist_v2";
const memoryStore = new Map();

function toNum(v, fallback = 0) {
const n = Number(v);
return Number.isFinite(n) ? n : fallback;
}

function normAddr(v) {
if (!v || typeof v !== "string") return "";
const m = v.trim().match(/0x[a-fA-F0-9]{40}/);
return m ? m[0].toLowerCase() : "";
}

async function fetchTimeout(url, opts = {}, ms = 3500) {
const ctrl = new AbortController();
const id = setTimeout(() => ctrl.abort(), ms);
try {
return await fetch(url, { ...opts, cache: "no-store", signal: ctrl.signal });
} finally {
clearTimeout(id);
}
}

async function loadList() {
const kvUrl = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const kvToken = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
if (kvUrl && kvToken) {
try {
const res = await fetchTimeout(
`${kvUrl}/get/${encodeURIComponent(STORAGE_KEY)}`,
{ headers: { Authorization: `Bearer ${kvToken}` } },
2500
);
if (res.ok) {
const d = await res.json();
if (typeof d?.result === "string") return JSON.parse(d.result);
if (Array.isArray(d?.result)) return d.result;
}
} catch {
// fallback to memory store
}
}
return memoryStore.get(STORAGE_KEY) || [];
}

async function saveList(items) {
const clean = Array.isArray(items) ? items.slice(0, CONFIG.MAX_WATCHLIST_COINS) : [];
memoryStore.set(STORAGE_KEY, clean);
const kvUrl = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const kvToken = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
if (kvUrl && kvToken) {
try {
await fetchTimeout(
`${kvUrl}/set/${encodeURIComponent(STORAGE_KEY)}`,
{
method: "POST",
headers: {
Authorization: `Bearer ${kvToken}`,
"Content-Type": "application/json",
},
body: JSON.stringify(JSON.stringify(clean)),
},
2500
);
} catch {
// fallback to memory store
}
}
}

function scoreAndEvaluatePair(pair) {
const tokenAddress = normAddr(pair?.baseToken?.address);
const pairAddress = pair?.pairAddress || null;
const symbol = pair?.baseToken?.symbol || "TOKEN";
const name = pair?.baseToken?.name || symbol;
const quoteSymbol = pair?.quoteToken?.symbol || "";

const mcap = toNum(pair?.marketCap ?? pair?.fdv, 0);
const liquidityUsd = toNum(pair?.liquidity?.usd, 0);
const vol1h = toNum(pair?.volume?.h1, 0);
const vol24h = toNum(pair?.volume?.h24, 0);

const chg5m = toNum(pair?.priceChange?.m5, 0);
const chg1h = toNum(pair?.priceChange?.h1, 0);
const chg24h = toNum(pair?.priceChange?.h24, 0);

const buys5m = toNum(pair?.txns?.m5?.buys, 0);
const sells5m = toNum(pair?.txns?.m5?.sells, 0);
const buys1h = toNum(pair?.txns?.h1?.buys, 0);
const sells1h = toNum(pair?.txns?.h1?.sells, 0);
const buys24h = toNum(pair?.txns?.h24?.buys, 0);
const sells24h = toNum(pair?.txns?.h24?.sells, 0);

const ratio5m = Number((buys5m / Math.max(sells5m, 1)).toFixed(2));
const ratio1h = Number((buys1h / Math.max(sells1h, 1)).toFixed(2));
const ratio24h = Number((buys24h / Math.max(sells24h, 1)).toFixed(2));
const liqRatioPct =
mcap > 0 ? Number(((liquidityUsd / mcap) * 100).toFixed(1)) : 0;

const liquidityOk = liquidityUsd >= CONFIG.MIN_LIQUIDITY_USD;
const inCapWindow = mcap >= CONFIG.MIN_MCAP_USD && mcap <= CONFIG.MAX_MCAP_USD;
const heavySells1h = sells1h > buys1h && ratio1h < 1.0;
const heavySells5m = sells5m > buys5m && ratio5m < 0.85;

let score = 50;
const reasons = [];

if (inCapWindow) {
score += 15;
reasons.push("Micro-cap range");
}
