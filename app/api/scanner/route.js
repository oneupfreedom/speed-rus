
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

// Tuned for ~1 to 3 early micro-cap Montra picks per day with 5x-10x upside room
const CONFIG = {
LOOKBACK_BLOCKS: 3000,
BLOCK_CHUNK_SIZE: 750,
MIN_LIQUIDITY_USD: 4500,
MIN_MCAP_USD: 7500,
MAX_MCAP_USD: 120_000, // Keeps focus on early micro-caps rather than late runners
MIN_5M_BUYS: 12,
MIN_5M_CHANGE_PCT: 12,
MIN_BUY_SELL_RATIO: 1.25,
MAX_TOP10_HOLDERS_PCT: 45.0,
MAX_DEV_BUY_HYPE: 20,
TARGET_DAILY_PICKS: 3,
MAX_KEPT_COINS: 250,
};

const STORAGE_KEY = "elysium_montra_kept_coins_v1";
const memoryStore = new Map();

function enrichWithAge(coins) {
const now = Date.now();
return coins.map((c) => {
const foundMs = c.foundAt ? new Date(c.foundAt).getTime() : now;
const ageMs = Math.max(0, now - (Number.isNaN(foundMs) ? now : foundMs));
const ageHours = Number((ageMs / (1000 * 60 * 60)).toFixed(1));
const ageDays = Number((ageMs / (1000 * 60 * 60 * 24)).toFixed(2));
return { ...c, ageHours, ageDays };
});
}

async function loadKeptCoins() {
const kvUrl = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const kvToken =
process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

if (kvUrl && kvToken) {
try {
const res = await fetch(`${kvUrl}/get/${encodeURIComponent(STORAGE_KEY)}`, {
headers: { Authorization: `Bearer ${kvToken}` },
cache: "no-store",
});
if (res.ok) {
const data = await res.json();
if (typeof data?.result === "string") {
return JSON.parse(data.result);
}
if (Array.isArray(data?.result)) {
return data.result;
}
}
} catch {
// Fall back to memory store
}
}

return memoryStore.get(STORAGE_KEY) || [];
}

async function saveKeptCoins(coins) {
const trimmed = coins.slice(0, CONFIG.MAX_KEPT_COINS);
memoryStore.set(STORAGE_KEY, trimmed);

const kvUrl = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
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
body: JSON.stringify(JSON.stringify(trimmed)),
cache: "no-store",
});
} catch {
// Memory store still holds latest coins for this instance
}
}
}

export async function DELETE(req) {
try {
const { searchParams } = new URL(req.url);
const address = (searchParams.get("address") || "").trim().toLowerCase();
const olderThanDaysParam = searchParams.get("olderThanDays");

const current = await loadKeptCoins();
let updated = current;

if (address) {
updated = current.filter(
(c) => (c.tokenAddress || "").toLowerCase() !== address
);
} else if (olderThanDaysParam !== null) {
const days = Number(olderThanDaysParam);
if (Number.isNaN(days) || days < 0) {
return NextResponse.json(
{ ok: false, error: "Invalid olderThanDays value" },
{ status: 400 }
);
}
const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000;
updated = current.filter((c) => {
const foundMs = c.foundAt ? new Date(c.foundAt).getTime() : Date.now();
return (Number.isNaN(foundMs) ? Date.now() : foundMs) >= cutoffMs;
});
} else {
return NextResponse.json(
{ ok: false, error: "Provide ?address=0x... or ?olderThanDays=2" },
{ status: 400 }
);
}

await saveKeptCoins(updated);
const enriched = enrichWithAge(updated);

return NextResponse.json({
ok: true,
removedCount: current.length - updated.length,
keptCount: enriched.length,
matches: enriched,
});
} catch (err) {
return NextResponse.json(
{ ok: false, error: err?.message || "Failed to delete saved coin" },
{ status: 500 }
);
}
}

async function rpcCall(method, params) {
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), 6000);
try {
const res = await fetch(RPC_URL, {
method: "POST",
headers: { "Content-Type": "application/json" },
body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
cache: "no-store",
signal: controller.signal,
});
const json = await res.json();
if (json.error) throw new Error(json.error.message || "RPC Error");
return json.result;
} finally {
clearTimeout(timer);
}
}

function decodeTopicAddress(topic) {
if (!topic || topic.length < 66) return ZERO_ADDRESS;
return ("0x" + topic.slice(26)).toLowerCase();
}

function decodeInitializeData(dataHex) {
const clean = (dataHex || "").replace(/^0x/, "");
const word2 = clean.slice(128, 192);
const hooks =
word2.length === 64 ? ("0x" + word2.slice(24)).toLowerCase() : ZERO_ADDRESS;
return { hooks };
}

async function getTop10HoldersPct(tokenAddress) {
try {
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), 3500);
const res = await fetch(`${EXPLORER_API}/tokens/${tokenAddress}/holders`, {
cache: "no-store",
signal: controller.signal,
});
clearTimeout(timer);
if (!res.ok) return null;

const data = await res.json();
const items = data?.items || [];
if (!items.length) return null;

let top10Sum = 0n;
let totalSample = 0n;
let counted = 0;

for (const holder of items) {
const val = BigInt(holder.value || "0");
totalSample += val;
const addr = holder?.address?.hash?.toLowerCase();
if (!addr || EXCLUDED_HOLDERS.has(addr)) continue;
if (counted < 10) {
top10Sum += val;
counted++;
}
}

if (totalSample <= 0n) return null;
return Number((top10Sum * 10000n) / totalSample) / 100;
} catch {
return null;
}
}

async function fetchDexPair(tokenAddress) {
try {
const res = await fetch(
`https://api.dexscreener.com/latest/dex/tokens/${tokenAddress}`,
{ cache: "no-store" }
);
if (!res.ok) return null;
const data = await res.json();
return data?.pairs?.find((p) => p.chainId === "elysium") || null;
} catch {
return null;
}
}

// Ranks early micro-cap coins with strong buy flow, healthy liquidity, and room to run
function upsideScore(item) {
const mcapFactor =
item.mcap > 0 ? Math.min(25, 180_000 / Math.max(item.mcap, 7500)) : 0;
const liqToMcap =
item.mcap > 0 ? Math.min(20, (item.liquidityUsd / item.mcap) * 25) : 0;
return (
(item.buys5m || 0) * 2.2 +
Math.max(item.priceChange5m || 0, 0) * 1.4 +
(item.buySellRatio || 1) * 12 +
mcapFactor +
liqToMcap
);
}

export async function GET() {
try {
const existingCoins = await loadKeptCoins();
const keptMap = new Map(
existingCoins.map((c) => [c.tokenAddress.toLowerCase(), c])
);

const latestHex = await rpcCall("eth_blockNumber", []);
const latestBlock = parseInt(latestHex, 16);
const fromBlock = Math.max(0, latestBlock - CONFIG.LOOKBACK_BLOCKS);

const allLogs = [];
for (
let start = fromBlock;
start <= latestBlock;
start += CONFIG.BLOCK_CHUNK_SIZE
) {
const end = Math.min(start + CONFIG.BLOCK_CHUNK_SIZE - 1, latestBlock);
try {
const logs = await rpcCall("eth_getLogs", [
{
address: POOL_MANAGER,
topics: [INITIALIZE_TOPIC],
fromBlock: "0x" + start.toString(16),
toBlock: "0x" + end.toString(16),
},
]);
if (Array.isArray(logs)) allLogs.push(...logs);
} catch {
// Continue if a chunk times out
}
}

const tokenMap = new Map();

for (const log of allLogs) {
const currency0 = decodeTopicAddress(log.topics?.[2]);
const currency1 = decodeTopicAddress(log.topics?.[3]);
const tokenAddress = currency0 === ZERO_ADDRESS ? currency1 : currency0;
if (
!tokenAddress ||
tokenAddress === ZERO_ADDRESS ||
tokenMap.has(tokenAddress)
) {
continue;
}

const { hooks } = decodeInitializeData(log.data);
let isLauncherTx = false;
let devBuyHype = 0;

if (log.transactionHash) {
const tx = await rpcCall("eth_getTransactionByHash", [
log.transactionHash,
]).catch(() => null);
if (tx) {
isLauncherTx = (tx.to || "").toLowerCase() === MONTRA_LAUNCHER;
devBuyHype = Number(BigInt(tx.value || "0x0")) / 1e18;
}
}

if (!MONTRA_HOOKS.has(hooks) && !isLauncherTx) continue;

tokenMap.set(tokenAddress, {
tokenAddress,
devBuyHype,
blockNumber: parseInt(log.blockNumber, 16),
});
}

const candidates = [];

for (const item of tokenMap.values()) {
const pair = await fetchDexPair(item.tokenAddress);
if (!pair) continue;

const symbol = pair.baseToken?.symbol || "TOKEN";
const pairAddress = pair.pairAddress || null;
const liqUsd = Number(pair.liquidity?.usd || 0);
const mcap = Number(pair.marketCap || pair.fdv || 0);
const buys5m = Number(pair.txns?.m5?.buys || 0);
const sells5m = Number(pair.txns?.m5?.sells || 1);
const buySellRatio = buys5m / Math.max(sells5m, 1);
const priceChange5m = Number(pair.priceChange?.m5 || 0);

const dexUrl = pairAddress
? `https://dexscreener.com/elysium/${pairAddress}`
: `https://dexscreener.com/elysium/${item.tokenAddress}`;

candidates.push({
symbol,
tokenAddress: item.tokenAddress,
pairAddress,
dexUrl,
mcap,
liquidityUsd: liqUsd,
buys5m,
sells5m,
buySellRatio: Number(buySellRatio.toFixed(2)),
priceChange5m,
devBuyHype: Number(item.devBuyHype.toFixed(2)),
blockNumber: item.blockNumber,
});
}

candidates.sort((a, b) => upsideScore(b) - upsideScore(a));

const freshMatches = [];
for (const c of candidates) {
const passesSize =
c.liquidityUsd >= CONFIG.MIN_LIQUIDITY_USD &&
c.mcap >= CONFIG.MIN_MCAP_USD &&
c.mcap <= CONFIG.MAX_MCAP_USD &&
c.devBuyHype <= CONFIG.MAX_DEV_BUY_HYPE;

const passesMomentum =
c.buys5m >= CONFIG.MIN_5M_BUYS &&
c.priceChange5m >= CONFIG.MIN_5M_CHANGE_PCT &&
c.buySellRatio >= CONFIG.MIN_BUY_SELL_RATIO;

if (!passesSize || !passesMomentum) continue;

const top10Pct = await getTop10HoldersPct(c.tokenAddress);
if (top10Pct !== null && top10Pct > CONFIG.MAX_TOP10_HOLDERS_PCT) {
continue;
}

freshMatches.push({
...c,
top10Pct,
reason: "Early Micro-Cap Upside + Buy Flow",
foundAt: new Date().toISOString(),
kept: true,
});

if (freshMatches.length >= CONFIG.TARGET_DAILY_PICKS) break;
}

if (freshMatches.length === 0) {
const activeFallback = candidates
.filter(
(c) =>
c.liquidityUsd >= 3500 &&
c.mcap > 0 &&
c.mcap <= CONFIG.MAX_MCAP_USD &&
c.buys5m >= 5
)
.slice(0, 2)
.map((c) => ({
...c,
top10Pct: null,
reason: "Top Early Runner (Fallback)",
foundAt: new Date().toISOString(),
kept: true,
}));
freshMatches.push(...activeFallback);
}

for (const match of freshMatches) {
const key = match.tokenAddress.toLowerCase();
const prev = keptMap.get(key);
keptMap.set(key, {
...(prev || {}),
...match,
foundAt: prev?.foundAt || match.foundAt,
});
}

const existingKeys = Array.from(keptMap.keys()).slice(0, 10);
for (const key of existingKeys) {
const existing = keptMap.get(key);
const pair = await fetchDexPair(existing.tokenAddress);
if (pair) {
const pairAddress = pair.pairAddress || existing.pairAddress || null;
keptMap.set(key, {
...existing,
symbol: pair.baseToken?.symbol || existing.symbol,
pairAddress,
dexUrl: pairAddress
? `https://dexscreener.com/elysium/${pairAddress}`
: existing.dexUrl,
mcap: Number(pair.marketCap || pair.fdv ?? existing.mcap ?? 0),
liquidityUsd: Number(pair.liquidity?.usd ?? existing.liquidityUsd ?? 0),
buys5m: Number(pair.txns?.m5?.buys ?? existing.buys5m ?? 0),
priceChange5m: Number(pair.priceChange?.m5 ?? existing.priceChange5m ?? 0),
lastCheckedAt: new Date().toISOString(),
});
}
}

const keptCoins = enrichWithAge(Array.from(keptMap.values()));
await saveKeptCoins(keptCoins);

return NextResponse.json({
ok: true,
latestBlock,
fromBlock,
totalPoolEvents: allLogs.length,
montraDetected: tokenMap.size,
newMatchesCount: freshMatches.length,
keptCount: keptCoins.length,
matches: keptCoins,
latestScanMatches: freshMatches,
topCandidates: candidates.slice(0, 10),
});
} catch (err) {
return NextResponse.json(
{ ok: false, error: err?.message || "Scanner failed" },
{ status: 500 }
);
}
}
