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

// Tuned for ~1 to 3 sniper-shaken, spring-loaded Montra picks per day
const CONFIG = {
LOOKBACK_BLOCKS: 3500,
BLOCK_CHUNK_SIZE: 700,
MIN_AGE_BLOCKS: 25, // Gives initial snipers time to flush before entry
MIN_LIQUIDITY_USD: 4500,
MIN_MCAP_USD: 7500,
MAX_MCAP_USD: 110_000, // Early micro-cap zone with 5x-10x headroom
MIN_5M_BUYS: 10,
MIN_5M_CHANGE_PCT: 8,
MAX_5M_SPIKE_PCT: 180, // Avoids buying right at an extreme vertical blow-off top
MIN_BUY_SELL_RATIO: 1.35,
MAX_TOP10_HOLDERS_PCT: 45.0,
MAX_DEV_BUY_HYPE: 15,
TARGET_DAILY_PICKS: 3,
MAX_KEPT_COINS: 250,
MAX_DEX_LOOKUPS_PER_SCAN: 35,
MAX_TX_LOOKUPS_PER_SCAN: 40,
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

async function loadKeptCoins() {
const kvUrl =
process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const kvToken =
process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;

if (kvUrl && kvToken) {
try {
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), 3000);
const res = await fetch(
`${kvUrl}/get/${encodeURIComponent(STORAGE_KEY)}`,
{
headers: { Authorization: `Bearer ${kvToken}` },
cache: "no-store",
signal: controller.signal,
}
);
clearTimeout(timer);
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
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), 3000);
await fetch(`${kvUrl}/set/${encodeURIComponent(STORAGE_KEY)}`, {
method: "POST",
headers: {
Authorization: `Bearer ${kvToken}`,
"Content-Type": "application/json",
},
body: JSON.stringify(JSON.stringify(trimmed)),
cache: "no-store",
signal: controller.signal,
});
clearTimeout(timer);
} catch {
// Fail-safe: memory store still holds latest coins on warm instance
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
const safeFound = Number.isNaN(foundMs) ? Date.now() : foundMs;
return safeFound >= cutoffMs;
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
const timer = setTimeout(() => controller.abort(), 5500);
try {
const res = await fetch(RPC_URL, {
method: "POST",
headers: { "Content-Type": "application/json" },
body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
cache: "no-store",
signal: controller.signal,
});
if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
const json = await res.json();
if (json.error) throw new Error(json.error.message || "RPC Error");
return json.result;
} finally {
clearTimeout(timer);
}
}

function decodeTopicAddress(topic) {
if (!topic || typeof topic !== "string" || topic.length < 66) {
return ZERO_ADDRESS;
}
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
const timer = setTimeout(() => controller.abort(), 3000);
const res = await fetch(`${EXPLORER_API}/tokens/${tokenAddress}/holders`, {
cache: "no-store",
signal: controller.signal,
});
clearTimeout(timer);
if (!res.ok) return null;

const data = await res.json();
const items = Array.isArray(data?.items) ? data.items : [];
if (!items.length) return null;

let top10Sum = 0n;
let totalSample = 0n;
let counted = 0;

for (const holder of items) {
const val = BigInt(holder?.value || "0");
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
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), 4000);
const res = await fetch(
`https://api.dexscreener.com/latest/dex/tokens/${tokenAddress}`,
{ cache: "no-store", signal: controller.signal }
);
clearTimeout(timer);
if (!res.ok) return null;
const data = await res.json();
const pairs = Array.isArray(data?.pairs) ? data.pairs : [];
return pairs.find((p) => p?.chainId === "elysium") || null;
} catch {
return null;
}
}

function springScore(item) {
const mcap = Math.max(toNum(item.mcap, 0), 7500);
const liq = toNum(item.liquidityUsd, 0);
const buys5m = toNum(item.buys5m, 0);
const sells5m = Math.max(toNum(item.sells5m, 1), 1);
const ratio = toNum(item.buySellRatio, buys5m / sells5m);
const chg5m = toNum(item.priceChange5m, 0);
const ageBlocks = toNum(item.ageBlocks, 0);

// Sweet-spot rebound: positive coil (+8% to +75%) gets full coil bonus
const coilBonus =
chg5m >= 8 && chg5m <= 75 ? 25 : chg5m > 75 && chg5m <= 180 ? 12 : 0;

// Reward shakeout maturity (enough blocks passed for early snipers to clear)
const shakeoutBonus = Math.min(20, ageBlocks / 5);

// Reward lower micro-cap and stronger liquidity-to-mcap cushion
const upsideBonus = Math.min(25, 160_000 / mcap);
const liqCushion = Math.min(20, (liq / mcap) * 30);

return (
buys5m * 2.2 +
ratio * 14 +
coilBonus +
shakeoutBonus +
upsideBonus +
liqCushion
);
}

export async function GET() {
const fallbackSaved = enrichWithAge(await loadKeptCoins());

try {
const keptMap = new Map(
fallbackSaved.map((c) => [(c.tokenAddress || "").toLowerCase(), c])
);

const latestHex = await rpcCall("eth_blockNumber", []);
const latestBlock = parseInt(latestHex, 16);
if (!Number.isFinite(latestBlock) || latestBlock <= 0) {
return NextResponse.json({
ok: true,
degraded: true,
warning: "RPC returned invalid block number; serving saved coins.",
newMatchesCount: 0,
keptCount: fallbackSaved.length,
matches: fallbackSaved,
latestScanMatches: [],
topCandidates: [],
});
}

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
// Fail-safe: skip unresponsive block chunk and keep scanning
}
}

const tokenMap = new Map();
let txLookups = 0;

for (const log of allLogs) {
const currency0 = decodeTopicAddress(log?.topics?.[2]);
const currency1 = decodeTopicAddress(log?.topics?.[3]);
const tokenAddress = currency0 === ZERO_ADDRESS ? currency1 : currency0;
if (
!tokenAddress ||
tokenAddress === ZERO_ADDRESS ||
tokenMap.has(tokenAddress)
) {
continue;
}

const { hooks } = decodeInitializeData(log?.data);
let isLauncherTx = false;
let devBuyHype = 0;

if (log?.transactionHash && txLookups < CONFIG.MAX_TX_LOOKUPS_PER_SCAN) {
txLookups++;
try {
const tx = await rpcCall("eth_getTransactionByHash", [
log.transactionHash,
]);
if (tx) {
isLauncherTx = (tx.to || "").toLowerCase() === MONTRA_LAUNCHER;
devBuyHype = Number(BigInt(tx.value || "0x0")) / 1e18;
}
} catch {
// Fail-safe: continue without tx metadata
}
}

if (!MONTRA_HOOKS.has(hooks) && !isLauncherTx) continue;

const blockNumber = parseInt(log?.blockNumber || "0", 16) || latestBlock;
const ageBlocks = Math.max(0, latestBlock - blockNumber);

tokenMap.set(tokenAddress, {
tokenAddress,
devBuyHype,
blockNumber,
ageBlocks,
});
}

const candidates = [];
const scanPool = Array.from(tokenMap.values())
.sort((a, b) => b.ageBlocks - a.ageBlocks)
.slice(0, CONFIG.MAX_DEX_LOOKUPS_PER_SCAN);

for (const item of scanPool) {
const pair = await fetchDexPair(item.tokenAddress);
if (!pair) continue;

const symbol = pair?.baseToken?.symbol || "TOKEN";
const pairAddress = pair?.pairAddress || null;
const liqUsd = toNum(pair?.liquidity?.usd, 0);
const rawCap = pair?.marketCap ? pair.marketCap : pair?.fdv;
const mcap = toNum(rawCap, 0);
const buys5m = toNum(pair?.txns?.m5?.buys, 0);
const sells5m = Math.max(toNum(pair?.txns?.m5?.sells, 1), 1);
const buySellRatio = buys5m / sells5m;
const priceChange5m = toNum(pair?.priceChange?.m5, 0);
const volume5m = toNum(pair?.volume?.m5, 0);

const dexUrl = pairAddress
? `https://dexscreener.com/elysium/${pairAddress}`
: `https://dexscreener.com/elysium/${item.tokenAddress}`;

const sniperShaken =
item.ageBlocks >= CONFIG.MIN_AGE_BLOCKS &&
buySellRatio >= CONFIG.MIN_BUY_SELL_RATIO &&
toNum(item.devBuyHype, 0) <= CONFIG.MAX_DEV_BUY_HYPE &&
priceChange5m <= CONFIG.MAX_5M_SPIKE_PCT;

candidates.push({
symbol,
tokenAddress: item.tokenAddress,
pairAddress,
dexUrl,
mcap,
liquidityUsd: liqUsd,
volume5m,
buys5m,
sells5m,
buySellRatio: Number(buySellRatio.toFixed(2)),
priceChange5m,
devBuyHype: Number(toNum(item.devBuyHype, 0).toFixed(2)),
blockNumber: item.blockNumber,
ageBlocks: item.ageBlocks,
sniperShaken,
});
}

candidates.sort((a, b) => springScore(b) - springScore(a));

const freshMatches = [];
for (const c of candidates) {
const passesSize =
c.liquidityUsd >= CONFIG.MIN_LIQUIDITY_USD &&
c.mcap >= CONFIG.MIN_MCAP_USD &&
c.mcap <= CONFIG.MAX_MCAP_USD &&
c.devBuyHype <= CONFIG.MAX_DEV_BUY_HYPE;

const passesSpringSetup =
c.sniperShaken &&
c.buys5m >= CONFIG.MIN_5M_BUYS &&
c.priceChange5m >= CONFIG.MIN_5M_CHANGE_PCT &&
c.priceChange5m <= CONFIG.MAX_5M_SPIKE_PCT &&
c.buySellRatio >= CONFIG.MIN_BUY_SELL_RATIO;

if (!passesSize || !passesSpringSetup) continue;

const top10Pct = await getTop10HoldersPct(c.tokenAddress);
if (top10Pct !== null && top10Pct > CONFIG.MAX_TOP10_HOLDERS_PCT) {
continue;
}

freshMatches.push({
...c,
top10Pct,
setupSignal: "Snipers Shaken + Spring Loaded",
reason: "Sniper Shakeout + Buy Ratio + Early Micro-Cap Coil",
foundAt: new Date().toISOString(),
kept: true,
});

if (freshMatches.length >= CONFIG.TARGET_DAILY_PICKS) break;
}

// Fail-safe fallback if strict spring coil has 0 hits in current window
if (freshMatches.length === 0) {
const springFallback = candidates
.filter(
(c) =>
c.liquidityUsd >= 3500 &&
c.mcap > 0 &&
c.mcap <= CONFIG.MAX_MCAP_USD &&
c.buys5m >= 5 &&
c.buySellRatio >= 1.1 &&
c.priceChange5m <= CONFIG.MAX_5M_SPIKE_PCT
)
.slice(0, 2)
.map((c) => ({
...c,
top10Pct: null,
setupSignal: "Early Coil (Fallback)",
reason: "Active Early Runner Within Micro-Cap Cap",
foundAt: new Date().toISOString(),
kept: true,
}));
freshMatches.push(...springFallback);
}

for (const match of freshMatches) {
const key = (match.tokenAddress || "").toLowerCase();
if (!key) continue;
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
if (!existing?.tokenAddress) continue;
const pair = await fetchDexPair(existing.tokenAddress);
if (pair) {
const pairAddress = pair?.pairAddress || existing.pairAddress || null;
const latestCap = pair?.marketCap ? pair.marketCap : pair?.fdv;
keptMap.set(key, {
...existing,
symbol: pair?.baseToken?.symbol || existing.symbol,
pairAddress,
dexUrl: pairAddress
? `https://dexscreener.com/elysium/${pairAddress}`
: existing.dexUrl,
mcap: toNum(latestCap, toNum(existing.mcap, 0)),
liquidityUsd: toNum(
pair?.liquidity?.usd,
toNum(existing.liquidityUsd, 0)
),
buys5m: toNum(pair?.txns?.m5?.buys, toNum(existing.buys5m, 0)),
priceChange5m: toNum(
pair?.priceChange?.m5,
toNum(existing.priceChange5m, 0)
),
lastCheckedAt: new Date().toISOString(),
});
}
}

const keptCoins = enrichWithAge(
Array.from(keptMap.values()).filter((c) => c && c.tokenAddress)
);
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
return NextResponse.json({
ok: true,
degraded: true,
error: err?.message || "Scanner degraded; serving saved list",
newMatchesCount: 0,
keptCount: fallbackSaved.length,
matches: fallbackSaved,
latestScanMatches: [],
topCandidates: [],
});
}
}
