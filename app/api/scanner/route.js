
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const ELYSIUM_QUERIES = [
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

const SOLANA_QUERIES = [
"solana",
"pump",
"raydium",
"pumpswap",
"cat",
"meme",
"ai",
"dog",
"pepe",
"pengu",
];

const SOLANA_CAT_QUERIES = [
"cat solana",
"kitty solana",
"kitten solana",
"meow solana",
"neko solana",
"purr solana",
"popcat",
"mew",
];

const GTA_NARRATIVE_QUERIES = [
"gta",
"grand theft",
"vice",
"heist",
"robbery",
"cartel",
"mafia",
"gangster",
"outlaw",
"hustle",
"drift",
"syndicate",
"kingpin",
"underworld",
"bounty",
];

const CAT_REGEX =
/\b(cat|cats|kitty|kitties|kitten|meow|neko|feline|paw|paws|purr|tabby|tom|mew|popcat)\b/i;

const GTA_NARRATIVE_REGEX =
/\b(gta|grand\s*theft|vice|heist|robbery|cartel|mafia|gangster|outlaw|hustle|drift|syndicate|kingpin|underworld|bounty|crime|six\s*star|6\s*star|star)\b/i;

const ELYSIUM_QUOTES = new Set([
"WHYPE",
"HYPE",
"USDC",
"USDT",
"WETH",
"ETH",
"KNTQ",
]);

const SOLANA_QUOTES = new Set(["SOL", "WSOL", "USDC", "USDT"]);

const TOP_COIL_LIMIT = 3;
const IDEAL_MIN_MCAP_USD = 25_000;
const IDEAL_MAX_MCAP_USD = 100_000;
const FALLBACK_MAX_MCAP_USD = 250_000;
const MAX_LIQUIDITY_TO_MCAP = 2.5;
const MIN_PAIR_AGE_MS = 15 * 60 * 1000;
const FRESH_LAUNCH_WINDOW_MS = 24 * 60 * 60 * 1000;
const MAX_PREFERRED_AGE_MS = 5 * 24 * 60 * 60 * 1000;
const memoryStore = new Map();

function normalizeMode(raw) {
const m = String(raw || "elysium").toLowerCase().trim();
if (m === "solana") return "solana";
if (m === "solana-cats" || m === "solanacats") return "solana-cats";
if (m === "gta-narrative" || m === "gta" || m === "narrative") {
return "gta-narrative";
}
return "elysium";
}

function storageKeyFor(mode) {
return `scanner_watchlist_v7_${mode}`;
}

function num(v, fallback = 0) {
const n = Number(v);
return Number.isFinite(n) ? n : fallback;
}

function normEvmAddr(v) {
if (!v || typeof v !== "string") return "";
const m = v.trim().match(/0x[a-fA-F0-9]{40}/);
return m ? m[0].toLowerCase() : "";
}

function normSolAddr(v) {
if (!v || typeof v !== "string") return "";
const m = v.trim().match(/[1-9A-HJ-NP-Za-km-z]{32,44}/);
return m ? m[0] : "";
}

function normAddrByChain(v, isSolana) {
return isSolana ? normSolAddr(v) : normEvmAddr(v);
}

function safeDexUrl(pair, chainId, pairAddress) {
const rawUrl = typeof pair?.url === "string" ? pair.url.trim() : "";
if (chainId === "solana") {
if (
/^https:\/\/dexscreener\.com\/solana\/[1-9A-HJ-NP-Za-km-z]{32,44}/i.test(
rawUrl
)
) {
return rawUrl;
}
return pairAddress ? `https://dexscreener.com/solana/${pairAddress}` : null;
}
if (
/^https:\/\/dexscreener\.com\/elysium\/0x[a-fA-F0-9]{40}/i.test(rawUrl)
) {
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

function detectNarrativeTag(label, isTightCoil, alreadyExploded, sniperDump) {
const match = label.match(GTA_NARRATIVE_REGEX);
const angle = alreadyExploded
? "Post-Spike Caution"
: sniperDump
? "Post-Dump / Fade"
: isTightCoil
? "Early Coil"
: "Active Hook";
if (match && match[0]) {
return `GTA / ${match[0].toUpperCase()} · ${angle}`;
}
return `GTA / Crime-Street · ${angle}`;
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

async function loadCoins(mode) {
const key = storageKeyFor(mode);
const kvUrl =
process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const kvToken =
process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
if (kvUrl && kvToken) {
try {
const res = await fetch(`${kvUrl}/get/${encodeURIComponent(key)}`, {
headers: { Authorization: `Bearer ${kvToken}` },
cache: "no-store",
});
if (res.ok) {
const d = await res.json();
if (typeof d?.result === "string") return JSON.parse(d.result);
if (Array.isArray(d?.result)) return d.result;
}
} catch {}
}
return memoryStore.get(key) || [];
}

async function saveCoins(mode, list) {
const key = storageKeyFor(mode);
const clean = Array.isArray(list) ? list.slice(0, TOP_COIL_LIMIT) : [];
memoryStore.set(key, clean);
const kvUrl =
process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const kvToken =
process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
if (kvUrl && kvToken) {
try {
await fetch(`${kvUrl}/set/${encodeURIComponent(key)}`, {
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

async function fetchRugCheckSafety(mint) {
const data = await fetchJson(
`https://api.rugcheck.xyz/v1/tokens/${encodeURIComponent(mint)}/report/summary`,
2800
);

if (!data || typeof data !== "object") {
return {
checked: false,
bundleSafe: true,
clusterSafe: true,
multiWalletSafe: true,
authoritySafe: true,
top10Pct: null,
insidersCount: 0,
rugScore: null,
flags: ["RugCheck unavailable — verify manually"],
};
}

const risks = Array.isArray(data?.risks) ? data.risks : [];
const topHolders = Array.isArray(data?.topHolders) ? data.topHolders : [];
const rugScore = num(data?.score, 0);
const insidersDetected = num(data?.insidersDetected, 0);

let hasBundleRisk = false;
let hasClusterRisk = insidersDetected > 0;
let hasAuthorityRisk = false;
let hasDangerRisk = false;
const flagLabels = [];

for (const r of risks) {
const name = String(r?.name || "");
const desc = String(r?.description || "");
const level = String(r?.level || "").toLowerCase();
const text = `${name} ${desc}`.toLowerCase();

if (level === "danger" || level === "critical") {
hasDangerRisk = true;
}
if (/(bundle|bundled|same block|snipe|sniper|launch manip)/i.test(text)) {
hasBundleRisk = true;
if (name) flagLabels.push(name);
}
if (
/(insider|cluster|linked|related wallet|network|creator|dev)/i.test(text)
) {
hasClusterRisk = true;
if (name) flagLabels.push(name);
}
if (
/(mint authority|freeze authority|mutable|unlocked|removable liq)/i.test(
text
)
) {
hasAuthorityRisk = true;
if (name) flagLabels.push(name);
}
if (/(high holder|top 10|concentration|ownership)/i.test(text)) {
hasClusterRisk = true;
if (name) flagLabels.push(name);
}
}

const nonLpHolders = topHolders.filter(
(h) => !h?.isLiquidityPool && !h?.insider
);
const top10Pct =
nonLpHolders.length > 0
? Number(
nonLpHolders
.slice(0, 10)
.reduce((acc, h) => acc + num(h?.pct, 0), 0)
.toFixed(1)
)
: null;

if (top10Pct !== null && top10Pct > 35) {
hasClusterRisk = true;
flagLabels.push(`Top10 holders ${top10Pct}%`);
}

const bundleSafe = !hasBundleRisk && !hasDangerRisk;
const clusterSafe = !hasClusterRisk && (top10Pct === null || top10Pct <= 35);
const authoritySafe = !hasAuthorityRisk;
const multiWalletSafe =
bundleSafe &&
clusterSafe &&
insidersDetected === 0 &&
(top10Pct === null || top10Pct <= 28);

return {
checked: true,
bundleSafe,
clusterSafe,
multiWalletSafe,
authoritySafe,
top10Pct,
insidersCount: insidersDetected,
rugScore,
flags: Array.from(new Set(flagLabels)).slice(0, 3),
};
}

function evaluatePair(pair, mode, rugSafety = null) {
const pairChain = String(pair?.chainId || "").toLowerCase();
const isSolana =
mode === "solana" ||
mode === "solana-cats" ||
(mode === "gta-narrative" && pairChain === "solana");
const chainId = isSolana ? "solana" : "elysium";
const tokenAddress = normAddrByChain(pair?.baseToken?.address, isSolana);
const pairAddress = normAddrByChain(pair?.pairAddress, isSolana);
const dexUrl = safeDexUrl(pair, chainId, pairAddress);
const symbol = pair?.baseToken?.symbol || "TOKEN";
const name = pair?.baseToken?.name || symbol;
const quoteSymbol = (pair?.quoteToken?.symbol || "").toUpperCase();
const mcap = num(pair?.marketCap ?? pair?.fdv, 0);
const liquidityUsd = num(pair?.liquidity?.usd, 0);
const quoteLiq = num(pair?.liquidity?.quote, 0);
const chg5m = num(pair?.priceChange?.m5, 0);
const chg1h = num(pair?.priceChange?.h1, 0);
const chg24h = num(pair?.priceChange?.h24, 0);
const vol5m = num(pair?.volume?.m5, 0);
const vol1h = num(pair?.volume?.h1, 0);
const vol24h = num(pair?.volume?.h24, 0);
const createdAt = num(pair?.pairCreatedAt, 0);

const b5 = num(pair?.txns?.m5?.buys, 0);
const s5 = num(pair?.txns?.m5?.sells, 0);
const b1 = num(pair?.txns?.h1?.buys, 0);
const s1 = num(pair?.txns?.h1?.sells, 0);
const b24 = num(pair?.txns?.h24?.buys, 0);
const s24 = num(pair?.txns?.h24?.sells, 0);

const recentTxns = b5 + s5 + b1 + s1;
const totalTxns = recentTxns + b24 + s24;
const hasActivity = totalTxns >= 15 || vol1h >= 250 || vol24h >= 1000;
const hasRecentFlow = recentTxns > 0 || vol1h >= 250;

const avg1hTradeUsd = b1 + s1 > 0 ? vol1h / (b1 + s1) : 0;
const suspiciousSplitBurst =
isSolana &&
b1 >= 35 &&
s1 <= 2 &&
vol1h > 5000 &&
avg1hTradeUsd > 250;

const hasKnownAge = createdAt > 0;
const ageMs = hasKnownAge ? Date.now() - createdAt : FRESH_LAUNCH_WINDOW_MS;
const ageLabel = formatAge(createdAt);
const sniperShakeoutDone = ageMs >= MIN_PAIR_AGE_MS;
const isFreshLaunch =
hasKnownAge && ageMs >= MIN_PAIR_AGE_MS && ageMs <= FRESH_LAUNCH_WINDOW_MS;
const isStalePair = hasKnownAge && ageMs > MAX_PREFERRED_AGE_MS;

const r5 = Number((b5 / Math.max(s5, 1)).toFixed(2));
const r1 = Number((b1 / Math.max(s1, 1)).toFixed(2));
const r24 = Number((b24 / Math.max(s24, 1)).toFixed(2));
const liqRatio = mcap > 0 ? liquidityUsd / mcap : 0;
const liqPct = Number((liqRatio * 100).toFixed(1));

// Volume build & acceleration signals:
// Compare 5m volume annualized to 1h volume, and 1h volume to 24h average hourly volume.
const projected1hFrom5m = vol5m * 12;
const avgHourlyFrom24h = vol24h / 24;
const volAccelRatio =
vol1h > 0 ? Number((projected1hFrom5m / vol1h).toFixed(2)) : 0;
const vol1hVs24hRatio =
avgHourlyFrom24h > 0 ? Number((vol1h / avgHourlyFrom24h).toFixed(2)) : 0;
const volTurnover1h =
mcap > 0 ? Number(((vol1h / mcap) * 100).toFixed(1)) : 0;

const trustedQuotes = isSolana ? SOLANA_QUOTES : ELYSIUM_QUOTES;
const minLiqReq = isSolana ? 9500 : 4500;
const deepLiqReq = isSolana ? 20_000 : 15_000;

const trustedQuote = !quoteSymbol || trustedQuotes.has(quoteSymbol);
const validContract = Boolean(tokenAddress && pairAddress && dexUrl);
const liqOk =
liquidityUsd >= minLiqReq &&
liqRatio <= MAX_LIQUIDITY_TO_MCAP &&
(pair?.liquidity?.quote === undefined || quoteLiq > 0);
const deepLiq = liquidityUsd >= deepLiqReq;

const inIdeal10xZone =
mcap >= IDEAL_MIN_MCAP_USD && mcap <= IDEAL_MAX_MCAP_USD;
const inExtendedMicroZone =
mcap > IDEAL_MAX_MCAP_USD && mcap <= FALLBACK_MAX_MCAP_USD;

const heavy1hSells = s1 > b1 && r1 < 1.0;
const sniperDump =
!sniperShakeoutDone ||
chg1h < -25 ||
chg5m < -20 ||
liqRatio > MAX_LIQUIDITY_TO_MCAP;
const alreadyExploded = chg5m > 120 || chg1h > 120 || chg24h > 300;

const isTightCoil =
hasRecentFlow &&
!sniperDump &&
!alreadyExploded &&
Math.abs(chg5m) <= 18 &&
chg1h >= -12 &&
chg1h <= 55;

// Classify whether volume is actively building and ready:
const hasBuySkew = r5 >= 1.05 && r1 >= 1.0 && b5 >= s5;
const volumeSurging =
vol5m >= 150 &&
volAccelRatio >= 1.35 &&
hasBuySkew &&
!sniperDump &&
!alreadyExploded;
const volumeBuilding =
!volumeSurging &&
((vol5m >= 75 && volAccelRatio >= 1.05 && r1 >= 1.0) ||
(vol1h >= 500 && vol1hVs24hRatio >= 1.2 && r1 >= 1.05)) &&
!sniperDump;

const volumeStatus = alreadyExploded
? "SPIKED"
: sniperDump
? "FADING"
: volumeSurging
? "BUILDING · READY"
: volumeBuilding
? "WARMING UP"
: "FLAT VOL";

const bundleSafe = isSolana
? Boolean(rugSafety?.bundleSafe ?? true) && !sniperDump
: !sniperDump;
const clusterSafe = isSolana
? Boolean(rugSafety?.clusterSafe ?? true)
: liqRatio <= MAX_LIQUIDITY_TO_MCAP;
const multiWalletSafe = isSolana
? Boolean(rugSafety?.multiWalletSafe ?? true) && !suspiciousSplitBurst
: !sniperDump && !heavy1hSells;
const authoritySafe = isSolana
? Boolean(rugSafety?.authoritySafe ?? true)
: validContract && trustedQuote;

let score = 28;
const notes = [];

if (!validContract || !trustedQuote) {
score -= 35;
notes.push(
!trustedQuote ? `Risky quote (${quoteSymbol})` : "Unverified pair"
);
} else {
score += 6;
}

if (isSolana) {
if (!bundleSafe || !authoritySafe) {
score -= 40;
notes.push("Bundle/authority risk");
} else if (!clusterSafe || !multiWalletSafe) {
score -= 28;
notes.push("Cluster/multi-wallet risk");
} else if (rugSafety?.checked) {
score += 12;
notes.push("Clean bundle & cluster");
}
}

if (!sniperShakeoutDone) {
score -= 35;
notes.push(`Sniper phase (${ageLabel})`);
} else if (sniperDump) {
score -= 35;
notes.push("Post-grad / dump risk");
} else if (isFreshLaunch) {
score += 18;
notes.push(`Fresh launch (${ageLabel})`);
} else if (isStalePair) {
score -= 10;
notes.push(`Older pair (${ageLabel})`);
} else {
score += 8;
notes.push(`Post-sniper (${ageLabel})`);
}

if (inIdeal10xZone) {
score += 16;
notes.push("10x zone ($25K-$100K)");
} else if (inExtendedMicroZone) {
score -= 10;
notes.push("Over $100K target");
} else if (mcap > 0 && mcap < IDEAL_MIN_MCAP_USD) {
score -= 8;
notes.push("Under $25K");
} else {
score -= 22;
notes.push("Out of range");
}

if (liqOk) {
score += deepLiq ? 14 : 9;
notes.push(
deepLiq
? `Deep liq $${Math.round(liquidityUsd).toLocaleString()}`
: `Liq $${Math.round(liquidityUsd).toLocaleString()}`
);
} else {
score -= 28;
notes.push("Weak/thin liq");
}

if (isTightCoil) {
score += 14;
notes.push("Tight coil");
} else if (alreadyExploded) {
score -= 22;
notes.push("Already pumped");
}

// Volume build scoring — prioritizes coins where 5m/1h volume is actually picking up with buys:
if (volumeSurging) {
score += 18;
notes.push(`Vol building (${volAccelRatio}x pace)`);
} else if (volumeBuilding) {
score += 10;
notes.push(`Vol warming (${volAccelRatio}x pace)`);
} else {
score -= 14;
notes.push("Flat/slow volume");
}

if (!heavy1hSells && (r1 >= 1.05 || r24 >= 1.15)) {
score += 8;
notes.push("Buy flow");
} else if (heavy1hSells) {
score -= 24;
notes.push("Sell pressure");
}

const narrativeTag =
mode === "gta-narrative"
? detectNarrativeTag(`${symbol} ${name}`, isTightCoil, alreadyExploded, sniperDump)
: null;

if (mode === "gta-narrative" && isTightCoil && !alreadyExploded && !sniperDump) {
score += 6;
}

score = Math.max(0, Math.min(100, score));

const qualified =
validContract &&
trustedQuote &&
bundleSafe &&
clusterSafe &&
multiWalletSafe &&
authoritySafe &&
!sniperDump &&
!heavy1hSells &&
!alreadyExploded &&
(volumeSurging || volumeBuilding) &&
liqOk &&
inIdeal10xZone &&
hasActivity &&
hasRecentFlow &&
score >= 68;

const badge =
!validContract ||
!trustedQuote ||
!bundleSafe ||
!authoritySafe ||
sniperDump ||
!liqOk ||
heavy1hSells ||
score < 52
? "CAUTION"
: qualified
? "MATCH"
: "WATCH";

const strongBuySetup =
qualified &&
volumeSurging &&
isFreshLaunch &&
deepLiq &&
isTightCoil &&
r1 >= 1.15 &&
score >= 82;

const buyAlert = strongBuySetup
? {
level: "STRONG_BUY",
label: `ALERT · STRONG SETUP (${score}/100)`,
action:
"Volume building + tight post-sniper coil + clean bundle/cluster checks. Verify live chart before entry.",
}
: qualified
? {
level: "PROBE_BUY",
label: `ALERT · VOLUME BUILDING (${score}/100)`,
action:
"Clean coil with upward volume momentum in $25K-$100K zone. Confirm live candles & top traders.",
}
: badge === "WATCH"
? {
level: "MONITOR",
label: `MONITOR ONLY (${score}/100)`,
action:
!volumeSurging && !volumeBuilding
? "Clean setup, but volume is still flat — wait for 5m/1h volume & buy flow to pick up."
: !clusterSafe || !multiWalletSafe
? "Hold off — elevated holder cluster or multi-wallet concentration detected."
: "Wait for stronger 1h/5m buy flow or cleaner $25K-$100K range.",
}
: {
level: "AVOID",
label: `NO BUY · CAUTION (${score}/100)`,
action:
"Do not enter — failed bundle/cluster safety, liquidity, or post-sniper check.",
};

const bundleSummaryText = isSolana
? `Bundle: ${bundleSafe ? "PASS" : "FLAG"} · Cluster: ${clusterSafe ? "PASS" : "FLAG"} · Multi-Wallet: ${multiWalletSafe ? "PASS" : "FLAG"}${
rugSafety?.top10Pct !== null && rugSafety?.top10Pct !== undefined
? ` (Top10 ${rugSafety.top10Pct}%)`
: ""
}`
: `Post-sniper: ${sniperShakeoutDone ? "PASS" : "WAIT"} · Liq/MCap: ${liqPct}% · Flow: ${!heavy1hSells ? "CLEAN" : "SELLS"}`;

return {
mode,
chainId,
tokenAddress,
pairAddress,
symbol,
name,
quoteSymbol,
ageLabel,
isFreshLaunch,
narrativeTag,
dexUrl,
rugCheckUrl: isSolana
? `https://rugcheck.xyz/tokens/${tokenAddress}`
: null,
bubblemapsUrl: isSolana
? `https://app.bubblemaps.io/sol/token/${tokenAddress}`
: null,
mcap,
liquidityUsd,
volume: {
m5: vol5m,
h1: vol1h,
h24: vol24h,
accelRatio: volAccelRatio,
vol1hVs24hRatio,
turnover1hPct: volTurnover1h,
status: volumeStatus,
isSurging: volumeSurging,
isBuilding: volumeBuilding,
},
priceChange: { m5: chg5m, h1: chg1h, h24: chg24h },
safety: {
bundleSafe,
clusterSafe,
multiWalletSafe,
authoritySafe,
top10Pct: rugSafety?.top10Pct ?? null,
flags: rugSafety?.flags || [],
},
summary: {
liquidity: liqOk
? `$${Math.round(liquidityUsd).toLocaleString()} (${liqPct}%)`
: `Low ($${Math.round(liquidityUsd).toLocaleString()})`,
sellPressure: !hasRecentFlow
? "Flat recent flow"
: heavy1hSells
? `Heavy 1h sells (${r1}x)`
: `Flow 5m ${r5}x · 1h ${r1}x · 24h ${r24}x`,
bundleCluster: bundleSummaryText,
chart1h24h: notes.slice(0, 3).join(" · ") || "Coiling setup",
verifyReminder: isSolana
? "Verify on DexScreener, RugCheck & Bubblemaps: Liq · Flow · Linked Wallets"
: "Verify on DexScreener: Liq depth · Buy/Sell flow · Contract & LP safety",
},
score,
badge,
qualified,
buyAlert,
};
}

export async function DELETE(req) {
const { searchParams } = new URL(req.url);
const mode = normalizeMode(searchParams.get("mode"));
const addr =
normAddrByChain(searchParams.get("address"), true) ||
normAddrByChain(searchParams.get("address"), false);
if (!addr) {
return NextResponse.json(
{ ok: false, error: "Missing address" },
{ status: 400 }
);
}
const current = await loadCoins(mode);
const next = current.filter(
(c) =>
normAddrByChain(c?.tokenAddress, true) !== addr &&
normAddrByChain(c?.tokenAddress, false) !== addr
);
await saveCoins(mode, next);
return NextResponse.json({ ok: true, mode, coins: next });
}

export async function GET(req) {
const { searchParams } = new URL(req.url);
const mode = normalizeMode(searchParams.get("mode"));
const isSolanaOnly = mode === "solana" || mode === "solana-cats";
const isMultiChainNarrative = mode === "gta-narrative";
const targetChainId = isSolanaOnly ? "solana" : "elysium";

const saved = await loadCoins(mode);
const savedMap = new Map();
for (const c of saved) {
const k =
normAddrByChain(c?.tokenAddress, true) ||
normAddrByChain(c?.tokenAddress, false);
if (k) savedMap.set(k, c);
}

const queries =
mode === "gta-narrative"
? GTA_NARRATIVE_QUERIES
: mode === "solana-cats"
? SOLANA_CAT_QUERIES
: mode === "solana"
? SOLANA_QUERIES
: ELYSIUM_QUERIES;

const results = await Promise.all(
queries.map((q) =>
fetchJson(
`https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(q)}`
)
)
);

const bestPairs = new Map();
for (const data of results) {
if (!Array.isArray(data?.pairs)) continue;
for (const p of data.pairs) {
const pChain = String(p?.chainId || "").toLowerCase();
if (isMultiChainNarrative) {
if (pChain !== "solana" && pChain !== "elysium") continue;
} else if (pChain !== targetChainId) {
continue;
}

const pairIsSol = pChain === "solana";
const addr = normAddrByChain(p?.baseToken?.address, pairIsSol);
const pairAddr = normAddrByChain(p?.pairAddress, pairIsSol);
const liq = num(p?.liquidity?.usd, 0);
if (!addr || !pairAddr || liq <= 0) continue;

const label = `${p?.baseToken?.symbol || ""} ${p?.baseToken?.name || ""}`;
if (mode === "solana-cats" && !CAT_REGEX.test(label)) continue;
if (mode === "gta-narrative" && !GTA_NARRATIVE_REGEX.test(label)) continue;

const dedupeKey = `${pChain}:${addr}`;
const prev = bestPairs.get(dedupeKey);
if (!prev || liq > num(prev?.liquidity?.usd, 0)) {
bestPairs.set(dedupeKey, p);
}
}
}

const candidatePairs = Array.from(bestPairs.values())
.sort((a, b) => num(b?.liquidity?.usd, 0) - num(a?.liquidity?.usd, 0))
.slice(0, isSolanaOnly ? 14 : isMultiChainNarrative ? 16 : 30);

const evaluated = await Promise.all(
candidatePairs.map(async (p) => {
const pairIsSol = String(p?.chainId || "").toLowerCase() === "solana";
if (pairIsSol) {
const mint = normSolAddr(p?.baseToken?.address);
const rugSafety = await fetchRugCheckSafety(mint);
return evaluatePair(p, mode, rugSafety);
}
return evaluatePair(p, mode, null);
})
);

const filtered = evaluated
.filter(
(c) =>
c.tokenAddress &&
c.pairAddress &&
c.dexUrl &&
c.mcap > 0 &&
c.liquidityUsd > 0
)
.sort((a, b) => {
const aVol = a.volume?.isSurging ? 2 : a.volume?.isBuilding ? 1 : 0;
const bVol = b.volume?.isSurging ? 2 : b.volume?.isBuilding ? 1 : 0;
if (bVol !== aVol) return bVol - aVol;
return b.score - a.score;
});

const activeIdealCoils = filtered.filter(
(c) =>
c.badge !== "CAUTION" &&
(c.volume?.isSurging || c.volume?.isBuilding) &&
c.mcap >= IDEAL_MIN_MCAP_USD &&
c.mcap <= IDEAL_MAX_MCAP_USD
);

const freshIdealCoils = filtered.filter(
(c) =>
c.badge !== "CAUTION" &&
c.isFreshLaunch &&
c.mcap >= IDEAL_MIN_MCAP_USD &&
c.mcap <= IDEAL_MAX_MCAP_USD
);

const otherIdealCoils = filtered.filter(
(c) =>
c.badge !== "CAUTION" &&
!c.isFreshLaunch &&
c.mcap >= IDEAL_MIN_MCAP_USD &&
c.mcap <= IDEAL_MAX_MCAP_USD
);

const extendedMicroCoils = filtered.filter(
(c) =>
c.badge !== "CAUTION" &&
c.mcap > IDEAL_MAX_MCAP_USD &&
c.mcap <= FALLBACK_MAX_MCAP_USD
);

const refreshedSaved = [];
for (const [addr] of savedMap.entries()) {
const fresh = filtered.find(
(c) =>
normAddrByChain(c.tokenAddress, true) === addr ||
normAddrByChain(c.tokenAddress, false) === addr
);
if (fresh && fresh.badge !== "CAUTION" && fresh.dexUrl) {
refreshedSaved.push(fresh);
}
}

const pool = [
...activeIdealCoils,
...freshIdealCoils,
...otherIdealCoils,
...refreshedSaved,
...extendedMicroCoils,
];

const dedupedTop3 = [];
const seen = new Set();

for (const item of pool) {
const addr =
normAddrByChain(item.tokenAddress, true) ||
normAddrByChain(item.tokenAddress, false);
if (!addr || seen.has(addr)) continue;
seen.add(addr);
dedupedTop3.push(item);
if (dedupedTop3.length === TOP_COIL_LIMIT) break;
}

if (dedupedTop3.length < TOP_COIL_LIMIT) {
for (const item of filtered) {
const addr =
normAddrByChain(item.tokenAddress, true) ||
normAddrByChain(item.tokenAddress, false);
if (!addr || seen.has(addr) || item.badge === "CAUTION") continue;
seen.add(addr);
dedupedTop3.push(item);
if (dedupedTop3.length === TOP_COIL_LIMIT) break;
}
}

const finalList = dedupedTop3.slice(0, TOP_COIL_LIMIT);
await saveCoins(mode, finalList);

return NextResponse.json({
ok: true,
mode,
discovered: filtered.length,
matches: finalList.filter((c) => c.qualified).length,
coins: finalList,
});
}
