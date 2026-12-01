
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const RPC_URL = "https://rpc.elysium.kinetiq.xyz";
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

const CONFIG = {
LOOKBACK_BLOCKS: 1500,
BLOCK_CHUNK_SIZE: 500,
MIN_LIQUIDITY_USD: 4500,
MIN_MCAP_USD: 7500,
MAX_MCAP_USD: 110_000,
MIN_H1_VOLUME_USD: 1500,
MIN_H24_VOLUME_USD: 3000,
MIN_BUY_SELL_RATIO_1H: 1.05,
MIN_BUY_SELL_RATIO_5M: 1.15,
MAX_H24_SPIKE_PCT: 350,
MAX_M5_CHASE_PCT: 140,
MAX_WATCHLIST_COINS: 300,
MAX_TX_LOOKUPS: 15,
MAX_DEX_LOOKUPS: 20,
MAX_WATCHLIST_REFRESH: 12,
};

const STORAGE_KEY = "elysium_montra_sticky_watchlist_v1";
const memoryStore = new Map();

function toNum(val, fallback = 0) {
const n = Number(val);
return Number.isFinite(n) ? n : fallback;
}

function normalizeAddress(input) {
if (!input || typeof input !== "string") return "";
const trimmed = input.trim();
const match = trimmed.match(/0x[a-fA-F0-9]{40}/);
return match ? match[0].toLowerCase() : "";
}

function buildDexUrl(pairAddress, tokenAddress) {
if (pairAddress) return `https://dexscreener.com/elysium/${pairAddress}`;
return `https://dexscreener.com/elysium/${tokenAddress}`;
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

async function loadWatchlist() {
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
// Fall back to memory store
}
}

return memoryStore.get(STORAGE_KEY) || [];
}

async function saveWatchlist(coins) {
const trimmed = Array.isArray(coins)
? coins.slice(0, CONFIG.MAX_WATCHLIST_COINS)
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
method: "POST",
headers: {
Authorization: `Bearer ${kvToken}`,
"Content-Type": "application/json",
},
body: JSON.stringify(JSON.stringify(trimmed)),
},
2500
);
} catch {
// Keep memory store value
}
}
}

async function rpcCall(method, params, timeoutMs = 3500) {
const res = await fetchWithTimeout(
RPC_URL,
{
method: "POST",
headers: { "Content-Type": "application/json" },
body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
},
timeoutMs
);
if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
const json = await res.json();
if (json.error) throw new Error(json.error.message || "RPC Error");
return json.result;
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

async function fetchBestElysiumPair(addressOrPair) {
try {
const res = await fetchWithTimeout(
`https://api.dexscreener.com/latest/dex/tokens/${addressOrPair}`,
{},
3200
);
if (!res.ok) return null;
const data = await res.json();
const pairs = Array.isArray(data?.pairs)
? data.pairs.filter((p) => p?.chainId === "elysium")
: [];
if (!pairs.length) return null;

// Pick highest liquidity pool so split/dust pools don't mask real liquidity
pairs.sort(
(a, b) => toNum(b?.liquidity?.usd, 0) - toNum(a?.liquidity?.usd, 0)
);
return pairs[0];
} catch {
return null;
}
}

function evaluatePairMetrics(pair, fallbackMeta = {}) {
const tokenAddress =
normalizeAddress(pair?.baseToken?.address) ||
normalizeAddress(fallbackMeta.tokenAddress);
const pairAddress = pair?.pairAddress || fallbackMeta.pairAddress || null;
const symbol =
pair?.baseToken?.symbol || fallbackMeta.symbol || "UNKNOWN";
const name = pair?.baseToken?.name || fallbackMeta.name || symbol;
const priceUsd = toNum(pair?.priceUsd, toNum(fallbackMeta.priceUsd, 0));
const mcap = toNum(
pair?.marketCap ?? pair?.fdv,
toNum(fallbackMeta.mcap, 0)
);
const liquidityUsd = toNum(
pair?.liquidity?.usd,
toNum(fallbackMeta.liquidityUsd, 0)
);

const vol5m = toNum(pair?.volume?.m5, 0);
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
const liqToMcapPct =
mcap > 0 ? Number(((liquidityUsd / mcap) * 100).toFixed(1)) : 0;

// 1) Liquidity Check
const liquidityOk = liquidityUsd >= CONFIG.MIN_LIQUIDITY_USD;
const liquidityStatus = !liquidityOk
? `LOW LIQ ($${Math.round(liquidityUsd).toLocaleString()} < $${CONFIG.MIN_LIQUIDITY_USD.toLocaleString()})`
: liqToMcapPct < 10
? `THIN VS MCAP (${liqToMcapPct}% liq/mcap)`
: `OK ($${Math.round(liquidityUsd).toLocaleString()} | ${liqToMcapPct}% liq/mcap)`;

// 2) Sell Pressure Check (5m, 1h, 24h)
const heavy5mSells = sells5m > buys5m && ratio5m < 0.85;
const heavy1hSells = sells1h > buys1h && ratio1h < CONFIG.MIN_BUY_SELL_RATIO_1H;
const heavy24hSells = sells24h > buys24h && ratio24h < 0.9;

const sellFlags = [];
if (heavy5mSells) sellFlags.push(`5m net sells (${buys5m}B/${sells5m}S)`);
if (heavy1hSells) sellFlags.push(`1h net sells (${buys1h}B/${sells1h}S)`);
if (heavy24hSells) sellFlags.push(`24h net sells (${buys24h}B/${sells24h}S)`);

const sellPressureStatus =
sellFlags.length === 0
? `BUY-SUPPORTED (5m ${ratio5m}x | 1h ${ratio1h}x | 24h ${ratio24h}x)`
: `SELL PRESSURE: ${sellFlags.join(", ")}`;

// 3) Chart Structure Heuristic (from 5m / 1h / 24h price & volume behavior)
const chartNotes = [];
let chartScore = 50;

if (chg1h < -35 && chg5m < 0) {
chartScore -= 25;
chartNotes.push("1h downtrend + 5m still sliding");
} else if (chg1h < -10 && chg5m > 0 && ratio5m >= CONFIG.MIN_BUY_SELL_RATIO_5M) {
chartScore += 18;
chartNotes.push("pullback/shakeout on 1h with 5m bounce");
} else if (chg1h >= 0 && chg1h <= 85 && chg5m >= -15 && chg5m <= 45) {
chartScore += 20;
chartNotes.push("controlled 1h coil/climb");
}

if (chg24h > CONFIG.MAX_H24_SPIKE_PCT) {
chartScore -= 20;
chartNotes.push(`extended 24h run (+${Math.round(chg24h)}%)`);
} else if (chg24h > 0 && chg24h <= 180) {
chartScore += 10;
chartNotes.push(`healthy 24h trend (+${Math.round(chg24h)}%)`);
}

if (chg5m > CONFIG.MAX_M5_CHASE_PCT) {
chartScore -= 18;
chartNotes.push(`vertical 5m spike (+${Math.round(chg5m)}%) — chase risk`);
}

if (vol1h < CONFIG.MIN_H1_VOLUME_USD && vol24h < CONFIG.MIN_H24_VOLUME_USD) {
chartScore -= 15;
chartNotes.push("thin 1h/24h volume");
} else {
chartScore += 10;
chartNotes.push(`1h vol $${Math.round(vol1h).toLocaleString()}`);
}

const mcapInSweetSpot =
mcap >= CONFIG.MIN_MCAP_USD && mcap <= CONFIG.MAX_MCAP_USD;
if (mcapInSweetSpot) chartScore += 10;

const chartVerdict =
chartScore >= 70 ? "COIL / REBOUND" : chartScore >= 50 ? "MIXED" : "STRETCHED / WEAK";

// Overall Setup Verdict (still a shortlist aid—always eyeball the live chart)
const hardFail =
!liquidityOk ||
heavy1hSells ||
(heavy5mSells && chg5m < -15) ||
chg5m > CONFIG.MAX_M5_CHASE_PCT;

const verdict = hardFail
? "PASS / CAUTION"
: chartScore >= 68 && !heavy5mSells && mcapInSweetSpot
? "STRONG WATCH"
: "REVIEW CHART";

const score = Math.max(0, Math.min(100, chartScore));

return {
symbol,
name,
tokenAddress,
pairAddress,
dexUrl: buildDexUrl(pairAddress, tokenAddress),
priceUsd,
mcap,
liquidityUsd,
liqToMcapPct,
volume: { m5: vol5m, h1: vol1h, h24: vol24h },
priceChange: { m5: chg5m, h1: chg1h, h24: chg24h },
txns: {
m5: { buys: buys5m, sells: sells5m, ratio: ratio5m },
h1: { buys: buys1h, sells: sells1h, ratio: ratio1h },
h24: { buys: buys24h, sells: sells24h, ratio: ratio24h },
},
checks: {
liquidity: liquidityStatus,
sellPressure: sellPressureStatus,
chartStructure: `${chartVerdict} (${chartNotes.join("; ") || "neutral"})`,
},
score,
verdict,
updatedAt: new Date().toISOString(),
};
}

// Add a coin manually to the sticky watchlist (stays until DELETE is called)
export async function POST(req) {
try {
const body = await req.json().catch(() => ({}));
const rawAddr =
normalizeAddress(body?.tokenAddress) || normalizeAddress(body?.dexUrl);

if (!rawAddr) {
return NextResponse.json(
{
ok: false,
error: "Provide a valid tokenAddress or dexUrl containing 0x...",
},
{ status: 400 }
);
}

const pair = await fetchBestElysiumPair(rawAddr);
const evaluated = evaluatePairMetrics(pair, { tokenAddress: rawAddr });
const current = await loadWatchlist();

const filtered = current.filter(
(c) => normalizeAddress(c?.tokenAddress) !== evaluated.tokenAddress
);
const existing = current.find(
(c) => normalizeAddress(c?.tokenAddress) === evaluated.tokenAddress
);

const record = {
...evaluated,
addedAt: existing?.addedAt || new Date().toISOString(),
pinned: true,
};

const updated = [record, ...filtered];
await saveWatchlist(updated);

return NextResponse.json({
ok: true,
coin: record,
watchlistCount: updated.length,
watchlist: updated,
});
} catch (err) {
return NextResponse.json(
{ ok: false, error: err?.message || "Failed to add coin to watchlist" },
{ status: 500 }
);
}
}

// Remove a coin from the watchlist (?address=0x... or ?clearAll=true)
export async function DELETE(req) {
try {
const { searchParams } = new URL(req.url);
const address = normalizeAddress(searchParams.get("address"));
const clearAll = searchParams.get("clearAll") === "true";

const current = await loadWatchlist();
let updated = current;

if (clearAll) {
updated = [];
} else if (address) {
updated = current.filter(
(c) => normalizeAddress(c?.tokenAddress) !== address
);
} else {
return NextResponse.json(
{ ok: false, error: "Pass ?address=0x... or ?clearAll=true" },
{ status: 400 }
);
}

await saveWatchlist(updated);

return NextResponse.json({
ok: true,
removedCount: current.length - updated.length,
watchlistCount: updated.length,
watchlist: updated,
});
} catch (err) {
return NextResponse.json(
{ ok: false, error: err?.message || "Failed to remove coin" },
{ status: 500 }
);
}
}

// Default GET returns your sticky watchlist + refreshes metrics; pass ?scan=1 to run a fresh Elysium scan
export async function GET(req) {
const { searchParams } = new URL(req.url);
const runScan = searchParams.get("scan") === "1";
const saved = await loadWatchlist();

// Refresh saved watchlist coins (bounded so it stays fast)
const watchlistMap = new Map();
for (const item of saved) {
const key = normalizeAddress(item?.tokenAddress);
if (key) watchlistMap.set(key, item);
}

const toRefresh = Array.from(watchlistMap.entries()).slice(
0,
CONFIG.MAX_WATCHLIST_REFRESH
);
const refreshedPairs = await Promise.allSettled(
toRefresh.map(([, coin]) => fetchBestElysiumPair(coin.tokenAddress))
);

toRefresh.forEach(([key, coin], idx) => {
const pair =
refreshedPairs[idx]?.status === "fulfilled"
? refreshedPairs[idx].value
: null;
if (pair) {
watchlistMap.set(key, {
...evaluatePairMetrics(pair, coin),
addedAt: coin.addedAt || new Date().toISOString(),
pinned: true,
});
}
});

if (!runScan) {
const currentList = Array.from(watchlistMap.values());
await saveWatchlist(currentList);
return NextResponse.json({
ok: true,
mode: "watchlist-only",
watchlistCount: currentList.length,
watchlist: currentList,
scannedCandidates: [],
});
}

try {
const latestHex = await rpcCall("eth_blockNumber", [], 3500);
const latestBlock = parseInt(latestHex, 16);
const fromBlock = Math.max(0, latestBlock - CONFIG.LOOKBACK_BLOCKS);

const chunks = [];
for (
let start = fromBlock;
start <= latestBlock;
start += CONFIG.BLOCK_CHUNK_SIZE
) {
chunks.push({
start,
end: Math.min(start + CONFIG.BLOCK_CHUNK_SIZE - 1, latestBlock),
});
}

const logResults = await Promise.allSettled(
chunks.map(({ start, end }) =>
rpcCall(
"eth_getLogs",
[
{
address: POOL_MANAGER,
topics: [INITIALIZE_TOPIC],
fromBlock: "0x" + start.toString(16),
toBlock: "0x" + end.toString(16),
},
],
3500
)
)
);

const logs = [];
for (const r of logResults) {
if (r.status === "fulfilled" && Array.isArray(r.value)) {
logs.push(...r.value);
}
}

const rawTokens = [];
const seen = new Set();

for (const log of logs) {
const c0 = decodeTopicAddress(log?.topics?.[2]);
const c1 = decodeTopicAddress(log?.topics?.[3]);
const tokenAddress = c0 === ZERO_ADDRESS ? c1 : c0;
if (!tokenAddress || tokenAddress === ZERO_ADDRESS || seen.has(tokenAddress)) {
continue;
}
seen.add(tokenAddress);
const { hooks } = decodeInitializeData(log?.data);
rawTokens.push({
tokenAddress,
hooks,
txHash: log?.transactionHash || null,
});
}

const txChecks = rawTokens
.filter((t) => !MONTRA_HOOKS.has(t.hooks) && t.txHash)
.slice(0, CONFIG.MAX_TX_LOOKUPS);

const txResults = await Promise.allSettled(
txChecks.map((t) => rpcCall("eth_getTransactionByHash", [t.txHash], 2800))
);

const txMap = new Map();
txChecks.forEach((t, i) => {
if (txResults[i]?.status === "fulfilled" && txResults[i].value) {
txMap.set(t.txHash, txResults[i].value);
}
});

const montraTokens = rawTokens
.filter((t) => {
const tx = t.txHash ? txMap.get(t.txHash) : null;
return (
MONTRA_HOOKS.has(t.hooks) ||
(tx?.to || "").toLowerCase() === MONTRA_LAUNCHER
);
})
.slice(0, CONFIG.MAX_DEX_LOOKUPS);

const dexResults = await Promise.allSettled(
montraTokens.map((t) => fetchBestElysiumPair(t.tokenAddress))
);

const evaluatedCandidates = [];
montraTokens.forEach((t, i) => {
const pair =
dexResults[i]?.status === "fulfilled" ? dexResults[i].value : null;
if (!pair) return;
evaluatedCandidates.push(evaluatePairMetrics(pair, t));
});

evaluatedCandidates.sort((a, b) => b.score - a.score);

// Auto-add top 1-3 STRONG WATCH coins to watchlist (never removes existing ones)
const topPicks = evaluatedCandidates
.filter((c) => c.verdict === "STRONG WATCH")
.slice(0, 3);

for (const pick of topPicks) {
const key = normalizeAddress(pick.tokenAddress);
if (!key) continue;
const existing = watchlistMap.get(key);
watchlistMap.set(key, {
...pick,
addedAt: existing?.addedAt || new Date().toISOString(),
pinned: true,
});
}

const finalWatchlist = Array.from(watchlistMap.values());
await saveWatchlist(finalWatchlist);

return NextResponse.json({
ok: true,
mode: "scan+watchlist",
watchlistCount: finalWatchlist.length,
watchlist: finalWatchlist,
topPicks,
scannedCandidates: evaluatedCandidates.slice(0, 12),
});
} catch (err) {
const currentList = Array.from(watchlistMap.values());
return NextResponse.json({
ok: true,
degraded: true,
error: err?.message || "Scan error; serving sticky watchlist",
watchlistCount: currentList.length,
watchlist: currentList,
scannedCandidates: [],
});
}
}
