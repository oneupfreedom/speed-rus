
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

// Loosened Test Settings
const CONFIG = {
LOOKBACK_BLOCKS: 1500,
BLOCK_CHUNK_SIZE: 500,
MIN_LIQUIDITY_USD: 2500,
MIN_MCAP_USD: 5000,
MAX_MCAP_USD: 2_000_000,
MIN_5M_BUYS: 1,
MAX_TOP10_HOLDERS_PCT: 65.0,
MAX_DEV_BUY_HYPE: 50,
};

async function rpcCall(method, params) {
const res = await fetch(RPC_URL, {
method: "POST",
headers: { "Content-Type": "application/json" },
body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
cache: "no-store",
});
const json = await res.json();
if (json.error) throw new Error(json.error.message || "RPC Error");
return json.result;
}

function decodeTopicAddress(topic) {
if (!topic || topic.length < 66) return ZERO_ADDRESS;
return ("0x" + topic.slice(26)).toLowerCase();
}

function decodeInitializeData(dataHex) {
const clean = (dataHex || "").replace(/^0x/, "");
// Word 0: fee, Word 1: tickSpacing, Word 2: hooks address (last 40 hex chars)
const word2 = clean.slice(128, 192);
const hooks = word2.length === 64 ? ("0x" + word2.slice(24)).toLowerCase() : ZERO_ADDRESS;
return { hooks };
}

async function getTop10HoldersPct(tokenAddress) {
try {
const res = await fetch(`${EXPLORER_API}/tokens/${tokenAddress}/holders`, {
cache: "no-store",
});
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

export async function GET() {
try {
const latestHex = await rpcCall("eth_blockNumber", []);
const latestBlock = parseInt(latestHex, 16);
const fromBlock = Math.max(0, latestBlock - CONFIG.LOOKBACK_BLOCKS);

const allLogs = [];
for (let start = fromBlock; start <= latestBlock; start += CONFIG.BLOCK_CHUNK_SIZE) {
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
// Skip failed chunk and continue
}
}

const seenTokens = new Set();
const montraTokens = [];

for (const log of allLogs) {
const currency0 = decodeTopicAddress(log.topics?.[2]);
const currency1 = decodeTopicAddress(log.topics?.[3]);
const tokenAddress = currency0 === ZERO_ADDRESS ? currency1 : currency0;
if (!tokenAddress || tokenAddress === ZERO_ADDRESS || seenTokens.has(tokenAddress)) {
continue;
}

const { hooks } = decodeInitializeData(log.data);
let isLauncherTx = false;
let devBuyHype = 0;

if (log.transactionHash) {
const tx = await rpcCall("eth_getTransactionByHash", [log.transactionHash]).catch(
() => null
);
if (tx) {
isLauncherTx = (tx.to || "").toLowerCase() === MONTRA_LAUNCHER;
devBuyHype = Number(BigInt(tx.value || "0x0")) / 1e18;
}
}

if (!MONTRA_HOOKS.has(hooks) && !isLauncherTx) continue;

seenTokens.add(tokenAddress);
montraTokens.push({ tokenAddress, devBuyHype, blockNumber: parseInt(log.blockNumber, 16) });
}

const results = [];
const rawCandidates = [];

for (const item of montraTokens) {
try {
const dexRes = await fetch(
`https://api.dexscreener.com/latest/dex/tokens/${item.tokenAddress}`,
{ cache: "no-store" }
);
const dexData = dexRes.ok ? await dexRes.json() : null;
const pair = dexData?.pairs?.find((p) => p.chainId === "elysium");

const symbol = pair?.baseToken?.symbol || "TOKEN";
const pairAddress = pair?.pairAddress || null;
const liqUsd = Number(pair?.liquidity?.usd || 0);
const mcap = Number(pair?.marketCap || pair?.fdv || 0);
const buys5m = Number(pair?.txns?.m5?.buys || 0);
const priceChange5m = Number(pair?.priceChange?.m5 || 0);
const dexUrl = pairAddress
? `https://dexscreener.com/elysium/${pairAddress}`
: `https://dexscreener.com/elysium/${item.tokenAddress}`;

const entry = {
symbol,
tokenAddress: item.tokenAddress,
pairAddress,
dexUrl,
mcap,
liquidityUsd: liqUsd,
buys5m,
priceChange5m,
};

rawCandidates.push(entry);

const passesLooseFilter =
liqUsd >= CONFIG.MIN_LIQUIDITY_USD &&
mcap >= CONFIG.MIN_MCAP_USD &&
mcap <= CONFIG.MAX_MCAP_USD &&
buys5m >= CONFIG.MIN_5M_BUYS &&
item.devBuyHype <= CONFIG.MAX_DEV_BUY_HYPE;

if (passesLooseFilter) {
const top10Pct = await getTop10HoldersPct(item.tokenAddress);
if (top10Pct === null || top10Pct < CONFIG.MAX_TOP10_HOLDERS_PCT) {
results.push({ ...entry, top10Pct });
}
}
} catch {
// Continue to next token
}
}

return NextResponse.json({
ok: true,
latestBlock,
fromBlock,
totalPoolEvents: allLogs.length,
montraDetected: montraTokens.length,
matches: results,
rawCandidates,
});
} catch (err) {
return NextResponse.json(
{ ok: false, error: err?.message || "Scanner failed" },
{ status: 500 }
);
}
}
