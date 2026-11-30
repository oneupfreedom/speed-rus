import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Elysium Mainnet Configuration (Chain ID 99901)
const RPC_URL = "https://rpc.elysium.kinetiq.xyz";
const EXPLORER_API = "https://elysium.kinetiq.xyz/api/v2";
const POOL_MANAGER = "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1";
const MONTRA_LAUNCHER = "0x38d3ef3a06d18fa3286fb5deafe611be725fcd15";

// keccak256("Initialize(bytes32,address,address,uint24,int24,address,uint160,int24)")
const INITIALIZE_TOPIC =
"0xdd466e674ea557f56295e2d0218a125ea4b4f0f6f3307b95f85e6110838d6438";

const MONTRA_HOOKS = new Set([
"0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec",
"0x63f6a8a8d0257c0363251a50cde8a8b1046e4d19",
]);

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

const EXCLUDED_HOLDERS = new Set([
POOL_MANAGER.toLowerCase(),
ZERO_ADDRESS,
"0x000000000000000000000000000000000000dead",
]);

// Fast, bounded configuration for serverless execution + 1-3 daily spring-loaded picks
const CONFIG = {
LOOKBACK_BLOCKS: 1500,
BLOCK_CHUNK_SIZE: 500,
MIN_AGE_BLOCKS: 25,
MIN_LIQUIDITY_USD: 4500,
MIN_MCAP_USD: 7500,
MAX_MCAP_USD: 110_000,
MIN_5M_BUYS: 10,
MIN_5M_CHANGE_PCT: 8,
MAX_5M_SPIKE_PCT: 180,
MIN_BUY_SELL_RATIO: 1.35,
MAX_TOP10_HOLDERS_PCT: 45.0,
MAX_DEV_BUY_HYPE: 15,
TARGET_DAILY_PICKS: 3,
MAX_KEPT_COINS: 250,
MAX_TX_LOOKUPS_PER_SCAN: 15,
MAX_DEX_LOOKUPS_PER_SCAN: 20,
MAX_KEPT_REFRESH_PER_SCAN: 8,
};

const STORAGE_KEY = "elysium_montra_kept_coins_v1";
const memoryStore = new Map();

function toNum(val, fallback = 0) {
const n = Number(val);
return Number.isFinite(n) ? n : fallback;
}

function enrichWithAge(coins) {
const now = Date.now();
return coins.map((c) => {
const foundMs = c.foundAt ? new Date(c.foundAt).getTime() : now;
const safeFound = Number.isNaN(foundMs) ? now : foundMs;
const ageMs = Math.max(0, now - safeFound);
const ageHours = Number((ageMs / (1000 * 60 * 60)).toFixed(1));
const ageDays = Number((ageMs / (1000 * 60 * 60 * 24)).toFixed(2));
return { ...c, ageHours, ageDays };
});
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 3500) {
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), timeoutMs);
try {
return await fetch(url, {
...options,
cache: "no-store",
signal: controller.signal,
});
} finally {
clearTimeout(timer);
}
}

async function loadKeptCoins() {
const kvUrl =
process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const kvToken =
process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

if (kvUrl && kvToken) {
try {
const res = await fetchWithTimeout(
`${kvUrl}/get/${encodeURIComponent(STORAGE_KEY)}`,
{ headers: { Authorization: `Bearer ${kvToken}` } },
2500
);
if (res.ok) {
const data = await res.json();
if (typeof data?.result === "string") {
const parsed = JSON.parse(data.result);
return Array.isArray(parsed) ? parsed : [];
}
if (Array.isArray(data?.result)) {
return data.result;
}
}
} catch {
// Fail-safe: fall back to memory store
}
}

return memoryStore.get(STORAGE_KEY) || [];
}

async function saveKeptCoins(coins) {
const trimmed = Array.isArray(coins)
? coins.slice(0, CONFIG.MAX_KEPT_COINS)
: [];
memoryStore.set(STORAGE_KEY, trimmed);

const kvUrl =
process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const kvToken =
process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

if (kvUrl && kvToken) {
try {
await fetchWithTimeout(
`${kvUrl}/set/${encodeURIComponent(STORAGE_KEY)}`,
{
