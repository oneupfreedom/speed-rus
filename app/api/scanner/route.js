
import { NextResponse } from "next/server";

const RPC_URL = "https://rpc.elysium.kinetiq.xyz";
const EXPLORER_API = "https://elysium.kinetiq.xyz/api/v2";
const POOL_MANAGER = "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1";

// keccak256("Initialize(bytes32,address,address,uint24,int24,address,uint160,int24)")
const INITIALIZE_TOPIC0 =
"0xdd466e674fe557bab563630069e5e4b77315a41e390273e867e7fd842cf93f61";

const MONTRA_HOOKS = new Set([
"0x6b1216a40b65c83e9c9e18a562c446697b8cf8ec",
"0x63f6a8a8d0257c0363251a50cde8a8b1046e4d19",
]);

const EXCLUDED_HOLDERS = new Set([
POOL_MANAGER.toLowerCase(),
"0x0000000000000000000000000000000000000000",
"0x000000000000000000000000000000000000dead",
]);

const CONFIG = {
LOOKBACK_BLOCKS: 1500,
MAX_CANDIDATES: 20,
MIN_LIQUIDITY_USD: 15000,
MIN_MCAP_USD: 35000,
MAX_MCAP_USD: 180000,
MIN_5M_CHANGE_PCT: 4,
MAX_5M_SPIKE_PCT: 35,
MIN_5M_BUYS: 10,
MIN_BUY_SELL_RATIO: 1.35,
MAX_TOP10_HOLDERS_PCT: 20.0,
MAX_CREATOR_PCT: 4.0,
MAX_DEV_BUY_HYPE: 12,
};

let rpcId = 1;
async function rpc(method, params = []) {
const res = await fetch(RPC_URL, {
method: "POST",
headers: { "Content-Type": "application/json" },
body: JSON.stringify({
jsonrpc: "2.0",
id: rpcId++,
method,
params,
}),
cache: "no-store",
});
if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
const json = await res.json();
if (json.error) throw new Error(json.error.message || "RPC error");
return json.result;
}

function topicToAddress(topicHex) {
if (!topicHex || topicHex.length < 42) return "";
return ("0x" + topicHex.slice(-40)).toLowerCase();
}

function decodeInitializeData(dataHex) {
const clean = (dataHex || "").replace(/^0x/, "");
// ABI layout of non-indexed Initialize params:
// uint24 fee (32 bytes), int24 tickSpacing (32 bytes), address hooks (32 bytes),
// uint160 sqrtPriceX96 (32 bytes), int24 tick (32 bytes)
if (clean.length < 320) return null;
const hooksWord = clean.slice(128, 192);
const hooks = ("0x" + hooksWord.slice(-40)).toLowerCase();
return { hooks };
}

async function getTokenSupplyAndBalance(tokenAddress, holderAddress) {
// totalSupply() selector = 0x18160ddd
// balanceOf(address) selector = 0x70a08231
const supplyHex = await rpc("eth_call", [
{ to: tokenAddress, data: "0x18160ddd" },
"latest",
]).catch(() => "0x0");

let balanceHex = "0x0";
if (holderAddress) {
const paddedAddr = holderAddress.replace(/^0x/, "").toLowerCase().padStart(64, "0");
balanceHex = await rpc("eth_call", [
{ to: tokenAddress, data: `0x70a08231${paddedAddr}` },
"latest",
]).catch(() => "0x0");
}

return {
totalSupply: BigInt(supplyHex || "0x0"),
creatorBal: BigInt(balanceHex || "0x0"),
};
}

async function getTop10HoldersPct(tokenAddress, totalSupply) {
try {
if (totalSupply <= 0n) return null;
const res = await fetch(`${EXPLORER_API}/tokens/${tokenAddress}/holders`, {
cache: "no-store",
});
if (!res.ok) return null;

const data = await res.json();
const items = Array.isArray(data?.items) ? data.items : [];
if (items.length === 0) return null;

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

async function evaluateLaunch(launch) {
try {
const dexRes = await fetch(
`https://api.dexscreener.com/latest/dex/tokens/${launch.tokenAddress}`,
{ cache: "no-store" }
);
if (!dexRes.ok) return null;

const dexData = await dexRes.json();
const pairs = Array.isArray(dexData?.pairs) ? dexData.pairs : [];
const pair = pairs.find((p) => p.chainId === "elysium");
if (!pair || !pair.pairAddress) return null;

const liqUsd = Number(pair.liquidity?.usd || 0);
const mcap = Number(pair.marketCap || pair.fdv || 0);
const buys5m = Number(pair.txns?.m5?.buys || 0);
const sells5m = Number(pair.txns?.m5?.sells || 0);
const ratio = buys5m / Math.max(sells5m, 1);
const priceChange5m = Number(pair.priceChange?.m5 || 0);

const healthySize =
liqUsd >= CONFIG.MIN_LIQUIDITY_USD &&
mcap >= CONFIG.MIN_MCAP_USD &&
mcap <= CONFIG.MAX_MCAP_USD;

const goodFlow =
priceChange5m >= CONFIG.MIN_5M_CHANGE_PCT &&
priceChange5m <= CONFIG.MAX_5M_SPIKE_PCT &&
buys5m >= CONFIG.MIN_5M_BUYS &&
ratio >= CONFIG.MIN_BUY_SELL_RATIO;

if (!healthySize || !goodFlow) return null;

const tx = await rpc("eth_getTransactionByHash", [launch.txHash]).catch(
() => null
);
const creatorAddress = tx?.from ? tx.from.toLowerCase() : "";
const devBuyWei = BigInt(tx?.value || "0x0");
const devBuyHype = Number(devBuyWei) / 1e18;

const { totalSupply, creatorBal } = await getTokenSupplyAndBalance(
launch.tokenAddress,
creatorAddress
);

const creatorPct =
totalSupply > 0n
? Number((creatorBal * 10000n) / totalSupply) / 100
: 0;

const top10Pct = await getTop10HoldersPct(launch.tokenAddress, totalSupply);

const safeCreator =
creatorPct <= CONFIG.MAX_CREATOR_PCT &&
devBuyHype <= CONFIG.MAX_DEV_BUY_HYPE;
const safeHolders =
top10Pct !== null && top10Pct < CONFIG.MAX_TOP10_HOLDERS_PCT;

if (!safeCreator || !safeHolders) return null;

return {
symbol: pair.baseToken?.symbol || "TOKEN",
ca: launch.tokenAddress,
dexUrl: `https://dexscreener.com/elysium/${pair.pairAddress}`,
};
} catch {
return null;
}
}

export async function GET() {
try {
const latestHex = await rpc("eth_blockNumber");
const latestBlock = parseInt(latestHex, 16);
const fromBlock = Math.max(0, latestBlock - CONFIG.LOOKBACK_BLOCKS);

const logs = await rpc("eth_getLogs", [
{
address: POOL_MANAGER,
topics: [INITIALIZE_TOPIC0],
fromBlock: "0x" + fromBlock.toString(16),
toBlock: "0x" + latestBlock.toString(16),
},
]);

const uniqueByToken = new Map();
for (const log of Array.isArray(logs) ? logs : []) {
const decoded = decodeInitializeData(log.data);
if (!decoded || !MONTRA_HOOKS.has(decoded.hooks)) continue;

const currency0 = topicToAddress(log.topics?.[1]);
const currency1 = topicToAddress(log.topics?.[2]);
const zeroAddr = "0x0000000000000000000000000000000000000000";

const tokenAddress = currency0 === zeroAddr ? currency1 : currency0;
if (!tokenAddress || tokenAddress === zeroAddr) continue;

uniqueByToken.set(tokenAddress, {
tokenAddress,
txHash: log.transactionHash,
});
}

const candidates = Array.from(uniqueByToken.values()).slice(
-CONFIG.MAX_CANDIDATES
);

const results = await Promise.all(
candidates.map((launch) => evaluateLaunch(launch))
);

const signals = results.filter(Boolean);

return NextResponse.json({
chainId: 99901,
scannedBlocks: { fromBlock, toBlock: latestBlock },
signals,
});
} catch (error) {
return NextResponse.json(
{ error: error?.message || "Failed to scan Elysium Montra launches" },
{ status: 500 }
);
}
}
