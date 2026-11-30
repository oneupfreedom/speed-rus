import { ethers } from "ethers";

// Elysium Mainnet Configuration (Chain ID 99901)
const RPC_URL = "https://rpc.elysium.kinetiq.xyz";
const EXPLORER_API = "https://elysium.kinetiq.xyz/api/v2";
const POOL_MANAGER = "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1";
const MONTRA_LAUNCHER = "0x38d3ef3a06d18fa3286fb5deafe611be725fcd15";

// Official Montra Uniswap v4 Hook Contracts
const MONTRA_HOOKS = new Set([
"0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec",
"0x63f6a8a8d0257c0363251a50cde8a8b1046e4d19",
]);

const EXCLUDED_HOLDERS = new Set([
POOL_MANAGER.toLowerCase(),
"0x0000000000000000000000000000000000000000",
"0x000000000000000000000000000000000000dead",
]);

// Loosened Test Configuration (tighten once signals flow reliably)
const CONFIG = {
LOOKBACK_BLOCKS: 1500, // Keep <= 2,000 for public RPC eth_getLogs limits
BLOCK_CHUNK_SIZE: 500,
MIN_AGE_MINUTES: 1, // Was 12
MAX_WATCH_MINUTES: 240, // Was 75
POLL_INTERVAL_MS: 20_000,

MIN_LIQUIDITY_USD: 2500, // Was 15000
MIN_MCAP_USD: 5000, // Was 35000
MAX_MCAP_USD: 2_000_000, // Was 180000

MIN_PULLBACK_FROM_PEAK: 0.0, // Set > 0 (e.g. 0.15) once testing completes
MIN_BOUNCE_FROM_LOW: 0.0, // Set > 0 (e.g. 0.08) once testing completes
MIN_5M_CHANGE_PCT: -50, // Was 4
MAX_5M_SPIKE_PCT: 500, // Was 35
MIN_5M_BUYS: 1, // Was 10
MIN_BUY_SELL_RATIO: 0.5, // Was 1.35

MAX_TOP10_HOLDERS_PCT: 65.0, // Was 20.0
MAX_CREATOR_PCT: 25.0, // Was 4.0
MAX_DEV_BUY_HYPE: 50, // Was 12
SHOW_RAW_CANDIDATES: true, // Prints detected pools even before strict filtering
};

const POOL_MANAGER_ABI = [
"event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)",
];

const ERC20_ABI = [
"function symbol() view returns (string)",
"function totalSupply() view returns (uint256)",
"function balanceOf(address) view returns (uint256)",
];

const provider = new ethers.JsonRpcProvider(RPC_URL);
const poolManager = new ethers.Contract(POOL_MANAGER, POOL_MANAGER_ABI, provider);

const candidates = new Map(); // tokenAddress -> state
const alertedTokens = new Set();

function formatAlert(item, statusLabel = "LOOSE MATCH") {
const dexUrl = item.pairAddress
? `https://dexscreener.com/elysium/${item.pairAddress}`
: `https://dexscreener.com/elysium/${item.tokenAddress}`;

return {
status: statusLabel,
symbol: item.symbol || "TOKEN",
tokenAddress: item.tokenAddress,
pairAddress: item.pairAddress || null,
dexUrl,
mcap: item.mcap || 0,
liquidityUsd: item.liqUsd || 0,
buys5m: item.buys5m || 0,
priceChange5m: item.priceChange5m || 0,
creatorPct: item.creatorPct,
top10Pct: item.top10Pct,
detectedAt: new Date(item.launchTime).toISOString(),
};
}

async function getTop10HoldersPct(tokenAddress, totalSupply) {
try {
if (totalSupply <= 0n) return null;
const controller = new AbortController();
const timeout = setTimeout(() => controller.abort(), 4000);
const res = await fetch(`${EXPLORER_API}/tokens/${tokenAddress}/holders`, {
signal: controller.signal,
});
clearTimeout(timeout);

if (!res.ok) return null;
const data = await res.json();
const items = data?.items || [];
if (!items.length) return null;

let top10Sum = 0n;
let counted = 0;

for (const holder of items) {
const addr = holder?.address?.hash?.toLowerCase();
if (!addr || EXCLUDED_HOLDERS.has(addr)) continue;
top10Sum += BigInt(holder.value || "0");
counted++;
if (counted >= 10) break;
}

return Number((top10Sum * 10000n) / totalSupply) / 100;
} catch {
return null;
}
}

async function fetchRecentInitializeLogs(fromBlock, toBlock) {
const logs = [];
for (let start = fromBlock; start <= toBlock; start += CONFIG.BLOCK_CHUNK_SIZE) {
const end = Math.min(start + CONFIG.BLOCK_CHUNK_SIZE - 1, toBlock);
try {
const chunk = await poolManager.queryFilter("Initialize", start, end);
logs.push(...chunk);
} catch (err) {
console.warn(`Log chunk ${start}-${end} failed:`, err?.shortMessage || err?.message || err);
}
}
return logs;
}

export async function runScanCycle({ includeDebug = false } = {}) {
const latestBlock = await provider.getBlockNumber();
const fromBlock = Math.max(0, latestBlock - CONFIG.LOOKBACK_BLOCKS);
const events = await fetchRecentInitializeLogs(fromBlock, latestBlock);

for (const ev of events) {
const hooksAddr = (ev.args?.hooks || "").toLowerCase();
const currency0 = ev.args?.currency0;
const currency1 = ev.args?.currency1;
if (!currency0 || !currency1) continue;

const tokenAddress = (
currency0 === ethers.ZeroAddress ? currency1 : currency0
).toLowerCase();

if (candidates.has(tokenAddress)) continue;

let creatorAddress = ethers.ZeroAddress;
let devBuyHype = 0;
let isMontraLauncherTx = false;
let launchTime = Date.now();

try {
const [tx, block] = await Promise.all([
ev.getTransaction().catch(() => null),
ev.getBlock().catch(() => null),
]);
if (tx) {
creatorAddress = (tx.from || ethers.ZeroAddress).toLowerCase();
devBuyHype = Number(ethers.formatEther(tx.value || 0n));
isMontraLauncherTx = (tx.to || "").toLowerCase() === MONTRA_LAUNCHER;
}
if (block?.timestamp) {
launchTime = Number(block.timestamp) * 1000;
}
} catch {
// Keep defaults if tx/block metadata lookup is rate-limited
}

if (!MONTRA_HOOKS.has(hooksAddr) && !isMontraLauncherTx) continue;

let symbol = "TOKEN";
try {
const erc20 = new ethers.Contract(tokenAddress, ERC20_ABI, provider);
symbol = (await erc20.symbol()) || "TOKEN";
} catch {
// Fallback symbol until DexScreener responds
}

candidates.set(tokenAddress, {
tokenAddress,
symbol,
creatorAddress,
devBuyHype,
launchTime,
peakMcap: 0,
troughAfterPeak: Infinity,
pairAddress: null,
liqUsd: 0,
mcap: 0,
buys5m: 0,
priceChange5m: 0,
creatorPct: null,
top10Pct: null,
});
}

const matches = [];
const rawList = [];

for (const [tokenAddress, state] of candidates.entries()) {
const ageMinutes = (Date.now() - state.launchTime) / 60_000;
if (ageMinutes > CONFIG.MAX_WATCH_MINUTES) continue;

try {
const res = await fetch(
`https://api.dexscreener.com/latest/dex/tokens/${tokenAddress}`
);
if (res.ok) {
const data = await res.json();
const pair = data?.pairs?.find((p) => p.chainId === "elysium");

if (pair) {
state.pairAddress = pair.pairAddress;
state.symbol = pair.baseToken?.symbol || state.symbol;
state.liqUsd = Number(pair.liquidity?.usd || 0);
state.mcap = Number(pair.marketCap || pair.fdv || 0);
state.buys5m = Number(pair.txns?.m5?.buys || 0);
const sells5m = Number(pair.txns?.m5?.sells || 1);
state.ratio = state.buys5m / Math.max(sells5m, 1);
state.priceChange5m = Number(pair.priceChange?.m5 || 0);

if (state.mcap > 0) {
if (state.mcap > state.peakMcap) {
state.peakMcap = state.mcap;
state.troughAfterPeak = state.mcap;
} else if (state.mcap < state.troughAfterPeak) {
state.troughAfterPeak = state.mcap;
}
}
}
}
} catch {
// Keep last known metrics if DexScreener transiently fails
}

const pullbackPct =
state.peakMcap > 0
? (state.peakMcap - state.troughAfterPeak) / state.peakMcap
: 0;
const bounceFromLowPct =
state.troughAfterPeak > 0 && Number.isFinite(state.troughAfterPeak)
? (state.mcap - state.troughAfterPeak) / state.troughAfterPeak
: 0;

const validChartShape =
ageMinutes >= CONFIG.MIN_AGE_MINUTES &&
pullbackPct >= CONFIG.MIN_PULLBACK_FROM_PEAK &&
bounceFromLowPct >= CONFIG.MIN_BOUNCE_FROM_LOW &&
state.priceChange5m >= CONFIG.MIN_5M_CHANGE_PCT &&
state.priceChange5m <= CONFIG.MAX_5M_SPIKE_PCT;

const healthySize =
state.liqUsd >= CONFIG.MIN_LIQUIDITY_USD &&
state.mcap >= CONFIG.MIN_MCAP_USD &&
state.mcap <= CONFIG.MAX_MCAP_USD;

const goodFlow =
state.buys5m >= CONFIG.MIN_5M_BUYS &&
(state.ratio ?? 1) >= CONFIG.MIN_BUY_SELL_RATIO;

if (CONFIG.SHOW_RAW_CANDIDATES) {
rawList.push(formatAlert(state, "RAW DETECTED"));
}

if (validChartShape && healthySize && goodFlow) {
if (state.top10Pct === null) {
try {
const token = new ethers.Contract(tokenAddress, ERC20_ABI, provider);
const [totalSupply, creatorBal] = await Promise.all([
token.totalSupply().catch(() => 0n),
state.creatorAddress && state.creatorAddress !== ethers.ZeroAddress
? token.balanceOf(state.creatorAddress).catch(() => 0n)
: Promise.resolve(0n),
]);

state.creatorPct =
totalSupply > 0n
? Number((creatorBal * 10000n) / totalSupply) / 100
: null;
state.top10Pct = await getTop10HoldersPct(tokenAddress, totalSupply);
} catch {
// Leave as null if RPC/explorer times out
}
}

const safeCreator =
state.creatorPct === null || state.creatorPct <= CONFIG.MAX_CREATOR_PCT;
const safeDevBuy = state.devBuyHype <= CONFIG.MAX_DEV_BUY_HYPE;
const safeHolders =
state.top10Pct === null || state.top10Pct < CONFIG.MAX_TOP10_HOLDERS_PCT;

if (safeCreator && safeDevBuy && safeHolders) {
alertedTokens.add(tokenAddress);
matches.push(formatAlert(state, "LOOSE MATCH"));
}
}
}

return {
ok: true,
latestBlock,
fromBlock,
eventsFound: events.length,
trackedCount: candidates.size,
matches,
...(includeDebug ? { rawCandidates: rawList } : {}),
};
}

// Allow running directly from terminal (`node scanner.mjs`)
const isDirectRun =
process.argv[1] &&
import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/"));

if (isDirectRun) {
const loop = async () => {
try {
const result = await runScanCycle({ includeDebug: true });
console.log(
`[Block ${result.fromBlock}->${result.latestBlock}] Events: ${result.eventsFound} | Tracked: ${result.trackedCount} | Matches: ${result.matches.length}`
);
for (const m of result.matches.length ? result.matches : result.rawCandidates.slice(0, 5)) {
console.log(` • [${m.status}] ${m.symbol} | CA: ${m.tokenAddress} | MCap: $${Math.round(m.mcap)} | Liq: $${Math.round(m.liquidityUsd)}`);
}
} catch (err) {
console.error("Scan error:", err?.message || err);
}
setTimeout(loop, CONFIG.POLL_INTERVAL_MS);
};
loop();
}
