
import { NextResponse } from "next/server";
import { ethers } from "ethers";

const RPC_URL = "https://rpc.elysium.kinetiq.xyz";
const EXPLORER_API = "https://elysium.kinetiq.xyz/api/v2";
const POOL_MANAGER = "0xe2e105d3f7209a9da11f83ccf3e7398a753823f1";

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
LOOKBACK_BLOCKS: 1800, // ~30–60 mins of recent blocks depending on block time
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

const POOL_MANAGER_IFACE = new ethers.Interface([
"event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)",
]);

const ERC20_ABI = [
"function totalSupply() view returns (uint256)",
"function balanceOf(address) view returns (uint256)",
];

async function getTop10HoldersPct(tokenAddress, totalSupply) {
try {
if (totalSupply <= 0n) return 100;
const res = await fetch(`${EXPLORER_API}/tokens/${tokenAddress}/holders`, {
cache: "no-store",
});
if (!res.ok) return null;

const data = await res.json();
const items = data?.items || [];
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

export async function GET() {
try {
const provider = new ethers.JsonRpcProvider(RPC_URL);
const latestBlock = await provider.getBlockNumber();
const fromBlock = Math.max(0, latestBlock - CONFIG.LOOKBACK_BLOCKS);

const initTopic = POOL_MANAGER_IFACE.getEvent("Initialize").topicHash;
const logs = await provider.getLogs({
address: POOL_MANAGER,
topics: [initTopic],
fromBlock,
toBlock: latestBlock,
});

const montraLaunches = [];
for (const log of logs) {
const parsed = POOL_MANAGER_IFACE.parseLog(log);
if (!parsed) continue;

const hookAddr = parsed.args.hooks.toLowerCase();
if (!MONTRA_HOOKS.has(hookAddr)) continue;

const currency0 = parsed.args.currency0;
const currency1 = parsed.args.currency1;
const tokenAddress =
currency0 === ethers.ZeroAddress ? currency1 : currency0;

montraLaunches.push({
tokenAddress,
txHash: log.transactionHash,
blockNumber: log.blockNumber,
});
}

// Deduplicate by token address (keep most recent)
const uniqueByToken = new Map();
for (const item of montraLaunches) {
uniqueByToken.set(item.tokenAddress.toLowerCase(), item);
}

const candidates = Array.from(uniqueByToken.values()).slice(-25);
const signals = [];

for (const launch of candidates) {
try {
const dexRes = await fetch(
`https://api.dexscreener.com/latest/dex/tokens/${launch.tokenAddress}`,
{ cache: "no-store" }
);
if (!dexRes.ok) continue;

const dexData = await dexRes.json();
const pair = dexData?.pairs?.find((p) => p.chainId === "elysium");
if (!pair) continue;

const liqUsd = pair.liquidity?.usd || 0;
const mcap = pair.marketCap || pair.fdv || 0;
const buys5m = pair.txns?.m5?.buys || 0;
const sells5m = pair.txns?.m5?.sells || 1;
const ratio = buys5m / Math.max(sells5m, 1);
const priceChange5m = pair.priceChange?.m5 || 0;

const healthySize =
liqUsd >= CONFIG.MIN_LIQUIDITY_USD &&
mcap >= CONFIG.MIN_MCAP_USD &&
mcap <= CONFIG.MAX_MCAP_USD;

const goodFlow =
priceChange5m >= CONFIG.MIN_5M_CHANGE_PCT &&
priceChange5m <= CONFIG.MAX_5M_SPIKE_PCT &&
buys5m >= CONFIG.MIN_5M_BUYS &&
ratio >= CONFIG.MIN_BUY_SELL_RATIO;

if (!healthySize || !goodFlow) continue;

const tx = await provider.getTransaction(launch.txHash);
const creatorAddress = tx?.from;
const devBuyHype = tx?.value ? Number(ethers.formatEther(tx.value)) : 0;

const tokenContract = new ethers.Contract(
launch.tokenAddress,
ERC20_ABI,
provider
);

const [totalSupply, creatorBal] = await Promise.all([
tokenContract.totalSupply().catch(() => 0n),
creatorAddress
? tokenContract.balanceOf(creatorAddress).catch(() => 0n)
: Promise.resolve(0n),
]);

const creatorPct =
totalSupply > 0n
? Number((creatorBal * 10000n) / totalSupply) / 100
: 0;

const top10Pct = await getTop10HoldersPct(
launch.tokenAddress,
totalSupply
);

const safeCreator =
creatorPct <= CONFIG.MAX_CREATOR_PCT &&
devBuyHype <= CONFIG.MAX_DEV_BUY_HYPE;
const safeHolders =
top10Pct !== null && top10Pct < CONFIG.MAX_TOP10_HOLDERS_PCT;

if (safeCreator && safeHolders) {
signals.push({
symbol: pair.baseToken?.symbol || "TOKEN",
ca: launch.tokenAddress,
dexUrl: `https://dexscreener.com/elysium/${pair.pairAddress}`,
});
}
} catch {
continue;
}
}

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
