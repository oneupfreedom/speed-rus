
"use client";

import React, { useEffect, useState, useCallback } from "react";

const LOCAL_STORAGE_KEY = "elysium_montra_sticky_watchlist_backup_v1";

interface PriceWindow {
m5?: number;
h1?: number;
h24?: number;
}

interface CoinChecks {
liquidity: string;
sellPressure: string;
chartStructure: string;
}

interface WatchlistCoin {
tokenAddress: string;
pairAddress?: string | null;
symbol: string;
name?: string;
dexUrl: string;
mcap: number;
liquidityUsd: number;
volume?: PriceWindow;
priceChange?: PriceWindow;
checks?: CoinChecks;
score: number;
verdict: string;
addedAt?: string;
updatedAt?: string;
}

interface DexPairData {
pairAddress?: string;
priceUsd?: string | number;
marketCap?: string | number;
fdv?: string | number;
baseToken?: {
address?: string;
symbol?: string;
name?: string;
};
liquidity?: {
usd?: string | number;
};
volume?: PriceWindow;
priceChange?: PriceWindow;
txns?: {
m5?: { buys?: number; sells?: number };
h1?: { buys?: number; sells?: number };
h24?: { buys?: number; sells?: number };
};
}

function toNum(v: unknown, fallback = 0): number {
const n = Number(v);
return Number.isFinite(n) ? n : fallback;
}

function fmtUsd(v: unknown): string {
const n = toNum(v, 0);
if (n <= 0) return "$0";
if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
return `$${n.toFixed(0)}`;
}

function fmtPct(v: unknown): string {
const n = toNum(v, 0);
return `${n > 0 ? "+" : ""}${n.toFixed(1)}%`;
}

function shortAddr(addr?: string): string {
if (!addr || addr.length < 10) return addr || "";
return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function extractAddressOrPair(input?: string): string {
if (!input || typeof input !== "string") return "";
const match = input.trim().match(/0x[a-fA-F0-9]{40}/);
return match ? match[0].toLowerCase() : "";
}

function evaluateCoin(
pair: DexPairData | null,
fallback: Partial<WatchlistCoin> = {}
): WatchlistCoin {
const tokenAddress =
extractAddressOrPair(pair?.baseToken?.address) ||
extractAddressOrPair(fallback.tokenAddress);
const pairAddress = pair?.pairAddress || fallback.pairAddress || null;
const symbol = pair?.baseToken?.symbol || fallback.symbol || "TOKEN";
const name = pair?.baseToken?.name || fallback.name || symbol;

const mcap = toNum(pair?.marketCap ?? pair?.fdv, toNum(fallback.mcap, 0));
const liquidityUsd = toNum(
pair?.liquidity?.usd,
toNum(fallback.liquidityUsd, 0)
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

const liquidityOk = liquidityUsd >= 4500;
const liquidityCheck = !liquidityOk
? `Low liquidity (${fmtUsd(liquidityUsd)} < $4.5K)`
: liqToMcapPct < 10
? `Thin vs MCap (${fmtUsd(liquidityUsd)} | ${liqToMcapPct}%)`
: `Solid (${fmtUsd(liquidityUsd)} | ${liqToMcapPct}% liq/mcap)`;

const heavy1hSells = sells1h > buys1h && ratio1h < 1.05;
const heavy5mSells = sells5m > buys5m && ratio5m < 0.85;
const heavy24hSells = sells24h > buys24h && ratio24h < 0.9;

const sellNotes: string[] = [];
if (heavy5mSells) sellNotes.push(`5m sells (${buys5m}B/${sells5m}S)`);
if (heavy1hSells) sellNotes.push(`1h sells (${buys1h}B/${sells1h}S)`);
if (heavy24hSells) sellNotes.push(`24h sells (${buys24h}B/${sells24h}S)`);

const sellCheck =
sellNotes.length === 0
? `Buy-supported (5m ${ratio5m}x · 1h ${ratio1h}x · 24h ${ratio24h}x)`
: `Sell pressure: ${sellNotes.join(", ")}`;

let score = 50;
const chartNotes: string[] = [];

if (chg1h < -35 && chg5m < 0) {
score -= 25;
chartNotes.push("1h slide + 5m red");
} else if (chg1h < -10 && chg5m > 0 && ratio5m >= 1.15) {
score += 18;
chartNotes.push("1h pullback with 5m rebound");
} else if (chg1h >= 0 && chg1h <= 85 && chg5m >= -15 && chg5m <= 45) {
score += 20;
chartNotes.push("controlled 1h coil");
}

if (chg24h > 350) {
score -= 20;
chartNotes.push(`extended 24h (${fmtPct(chg24h)})`);
} else if (chg24h > 0 && chg24h <= 180) {
score += 10;
chartNotes.push(`healthy 24h (${fmtPct(chg24h)})`);
}

if (chg5m > 140) {
score -= 18;
chartNotes.push(`5m vertical spike (${fmtPct(chg5m)})`);
}

if (vol1h >= 1500 || vol24h >= 3000) {
score += 10;
chartNotes.push(`1h vol ${fmtUsd(vol1h)}`);
} else {
score -= 12;
chartNotes.push("low 1h/24h vol");
}

const inMicroSweetSpot = mcap >= 7500 && mcap <= 110_000;
if (inMicroSweetSpot) score += 10;

score = Math.max(0, Math.min(100, score));

const caution =
!liquidityOk || heavy1hSells || (heavy5mSells && chg5m < -15) || chg5m > 140;

const verdict = caution
? "CAUTION"
: score >= 68 && !heavy5mSells && inMicroSweetSpot
? "STRONG WATCH"
: "REVIEW CHART";

const chartLabel =
score >= 70
? "Coil / Rebound"
: score >= 50
? "Mixed Structure"
: "Extended / Weak";

return {
tokenAddress,
pairAddress,
symbol,
name,
dexUrl: pairAddress
? `https://dexscreener.com/elysium/${pairAddress}`
: `https://dexscreener.com/elysium/${tokenAddress}`,
mcap,
liquidityUsd,
volume: { m5: vol5m, h1: vol1h, h24: vol24h },
priceChange: { m5: chg5m, h1: chg1h, h24: chg24h },
checks: {
liquidity: liquidityCheck,
sellPressure: sellCheck,
chartStructure: `${chartLabel} (${chartNotes.join(" · ") || "neutral"})`,
},
score,
verdict,
updatedAt: new Date().toISOString(),
};
}

async function fetchDexPairDirect(address: string): Promise<DexPairData | null> {
try {
const controller = new AbortController();
const timer = setTimeout(() => controller.abort(), 3500);
const res = await fetch(
`https://api.dexscreener.com/latest/dex/tokens/${address}`,
{ cache: "no-store", signal: controller.signal }
);
clearTimeout(timer);
if (!res.ok) return null;
const data = await res.json();
const pairs: DexPairData[] = Array.isArray(data?.pairs)
? data.pairs.filter((p: { chainId?: string }) => p?.chainId === "elysium")
: [];
if (!pairs.length) return null;
pairs.sort(
(a, b) => toNum(b?.liquidity?.usd, 0) - toNum(a?.liquidity?.usd, 0)
);
return pairs[0];
} catch {
return null;
}
}

function readLocalBackup(): WatchlistCoin[] {
if (typeof window === "undefined") return [];
try {
const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
const parsed = raw ? JSON.parse(raw) : [];
return Array.isArray(parsed) ? parsed : [];
} catch {
return [];
}
}

function writeLocalBackup(list: WatchlistCoin[]): void {
if (typeof window === "undefined") return;
try {
window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(list));
} catch {
// Ignore storage quota issues
}
}

export default function ElysiumMontraScannerPage() {
const [watchlist, setWatchlist] = useState<WatchlistCoin[]>([]);
const [candidates, setCandidates] = useState<WatchlistCoin[]>([]);
const [input, setInput] = useState("");
const [status, setStatus] = useState("Live — Elysium Ready");
const [busy, setBusy] = useState(false);

const syncWatchlist = useCallback(async (withScan = false) => {
setBusy(true);
const localList = readLocalBackup();
if (localList.length > 0) {
setWatchlist(localList);
}

try {
const endpoint = withScan ? "/api/scanner?scan=1" : "/api/scanner";
const res = await fetch(endpoint, { cache: "no-store" });
if (res.ok) {
const data = await res.json();
const serverList: WatchlistCoin[] = Array.isArray(data?.watchlist)
? data.watchlist
: [];
const merged = serverList.length > 0 ? serverList : localList;
setWatchlist(merged);
writeLocalBackup(merged);
if (Array.isArray(data?.scannedCandidates)) {
setCandidates(data.scannedCandidates);
}
setStatus(
withScan
? "Live — Scanned Elysium (1h/24h + Liquidity/Sells)"
: "Live — Elysium Watchlist Active"
);
setBusy(false);
return;
}
} catch {
// Fall back cleanly to direct DexScreener refresh on local watchlist
}

const refreshed = await Promise.all(
localList.map(async (item) => {
const pair = await fetchDexPairDirect(item.tokenAddress);
return pair
? { ...evaluateCoin(pair, item), addedAt: item.addedAt }
: item;
})
);
setWatchlist(refreshed);
writeLocalBackup(refreshed);
setStatus("Live — Direct DexScreener Fallback");
setBusy(false);
}, []);

useEffect(() => {
syncWatchlist(false);
}, [syncWatchlist]);

async function handlePin(e: React.FormEvent) {
e.preventDefault();
const addr = extractAddressOrPair(input);
if (!addr) {
setStatus("Paste a DexScreener URL or token address starting with 0x");
return;
}

setBusy(true);
try {
let coinRecord: WatchlistCoin | null = null;
const postRes = await fetch("/api/scanner", {
method: "POST",
headers: { "Content-Type": "application/json" },
body: JSON.stringify({ tokenAddress: addr, dexUrl: input.trim() }),
});

if (postRes.ok) {
const postData = await postRes.json();
if (postData?.coin) coinRecord = postData.coin;
if (Array.isArray(postData?.watchlist) && postData.watchlist.length > 0) {
setWatchlist(postData.watchlist);
writeLocalBackup(postData.watchlist);
setInput("");
setStatus(`Pinned ${coinRecord?.symbol || shortAddr(addr)}`);
setBusy(false);
return;
}
}

const pair = await fetchDexPairDirect(addr);
coinRecord = evaluateCoin(pair, { tokenAddress: addr });
const current = readLocalBackup();
const next = [
{ ...coinRecord, addedAt: new Date().toISOString() },
...current.filter((c) => c.tokenAddress !== addr),
];
setWatchlist(next);
writeLocalBackup(next);
setInput("");
setStatus(`Pinned ${coinRecord.symbol} to watchlist`);
} catch {
setStatus("Could not fetch pair right now; try again");
} finally {
setBusy(false);
}
}

async function handleRemove(tokenAddress: string) {
const cleanAddr = extractAddressOrPair(tokenAddress);
if (!cleanAddr) return;

setBusy(true);
const updatedLocal = readLocalBackup().filter(
(c) => extractAddressOrPair(c.tokenAddress) !== cleanAddr
);
setWatchlist(updatedLocal);
writeLocalBackup(updatedLocal);

try {
const res = await fetch(
`/api/scanner?address=${encodeURIComponent(cleanAddr)}`,
{ method: "DELETE" }
);
if (res.ok) {
const data = await res.json();
if (Array.isArray(data?.watchlist)) {
setWatchlist(data.watchlist);
writeLocalBackup(data.watchlist);
}
}
setStatus("Removed from watchlist");
} catch {
setStatus("Removed from local watchlist");
} finally {
setBusy(false);
}
}

return (
<main
style={{
minHeight: "100vh",
background: "#091120",
color: "#f8fafc",
fontFamily: "system-ui, -apple-system, sans-serif",
padding: "20px",
}}
>
<div style={{ maxWidth: "1040px", margin: "0 auto" }}>
<header
style={{
display: "flex",
flexWrap: "wrap",
justifyContent: "space-between",
alignItems: "center",
gap: "12px",
background: "#15284f",
border: "1px solid #294985",
borderRadius: "10px",
padding: "14px 18px",
marginBottom: "16px",
}}
>
<div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
<span
style={{
width: "10px",
height: "10px",
borderRadius: "50%",
background: "#22c55e",
display: "inline-block",
}}
/>
<h1 style={{ margin: 0, fontSize: "18px", fontWeight: 700 }}>
Elysium Montra Scanner
</h1>
</div>

<div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
<span style={{ fontSize: "13px", color: "#cbd5e1" }}>{status}</span>
<button
type="button"
disabled={busy}
onClick={() => syncWatchlist(true)}
style={{
background: "#2563eb",
color: "#ffffff",
border: "none",
borderRadius: "7px",
padding: "8px 14px",
fontWeight: 600,
cursor: busy ? "not-allowed" : "pointer",
}}
>
{busy ? "Scanning..." : "Scan 1h / 24h"}
</button>
</div>
</header>

<form
onSubmit={handlePin}
style={{
display: "flex",
flexWrap: "wrap",
gap: "10px",
background: "#101f3d",
border: "1px solid #223b6c",
borderRadius: "10px",
padding: "14px 18px",
marginBottom: "22px",
}}
>
<input
type="text"
value={input}
onChange={(e) => setInput(e.target.value)}
placeholder="Paste DexScreener URL or 0x token contract to keep until removed..."
style={{
flex: "1 1 320px",
background: "#091120",
color: "#f8fafc",
border: "1px solid #35528a",
borderRadius: "7px",
padding: "10px 12px",
fontSize: "14px",
}}
/>
<button
type="submit"
disabled={busy}
style={{
background: "#0ea5e9",
color: "#061121",
border: "none",
borderRadius: "7px",
padding: "10px 16px",
fontWeight: 700,
cursor: busy ? "not-allowed" : "pointer",
}}
>
Add &amp; Keep
</button>
</form>

<section style={{ marginBottom: "26px" }}>
<h2 style={{ fontSize: "16px", fontWeight: 700, marginBottom: "10px" }}>
Sticky Watchlist ({watchlist.length}) — Kept Until Removed
</h2>

{watchlist.length === 0 ? (
<div
style={{
background: "#15284f",
border: "1px solid #294985",
borderRadius: "10px",
padding: "16px",
color: "#cbd5e1",
fontSize: "14px",
}}
>
Paste any Elysium DexScreener link or 0x token address above to
check liquidity, sell pressure, and 1h/24h chart structure—or
click <strong>Scan 1h / 24h</strong>. Coins stay here until you
click <strong>Remove</strong>.
</div>
) : (
<div style={{ display: "grid", gap: "12px" }}>
{watchlist.map((coin) => (
<div
key={coin.tokenAddress}
style={{
background: "#112140",
border: "1px solid #254178",
borderRadius: "10px",
padding: "14px 16px",
}}
>
<div
style={{
display: "flex",
flexWrap: "wrap",
justifyContent: "space-between",
alignItems: "center",
gap: "10px",
marginBottom: "8px",
}}
>
<div
style={{
display: "flex",
alignItems: "center",
gap: "10px",
}}
>
<strong style={{ fontSize: "16px" }}>
{coin.symbol}
</strong>
<span style={{ fontSize: "12px", color: "#94a3b8" }}>
{shortAddr(coin.tokenAddress)}
</span>
<span
style={{
fontSize: "11px",
fontWeight: 700,
padding: "3px 8px",
borderRadius: "999px",
background: "rgba(59, 130, 246, 0.2)",
color: "#93c5fd",
}}
>
{coin.verdict} · {coin.score}/100
</span>
</div>

<div style={{ display: "flex", gap: "8px" }}>
<a
href={coin.dexUrl}
target="_blank"
rel="noopener noreferrer"
style={{
background: "#2563eb",
color: "#ffffff",
textDecoration: "none",
fontSize: "13px",
fontWeight: 600,
padding: "6px 12px",
borderRadius: "6px",
}}
>
DexScreener
</a>
<button
type="button"
disabled={busy}
onClick={() => handleRemove(coin.tokenAddress)}
style={{
background: "rgba(239, 68, 68, 0.18)",
color: "#fca5a5",
border: "1px solid rgba(239, 68, 68, 0.45)",
borderRadius: "6px",
padding: "6px 12px",
fontSize: "13px",
fontWeight: 600,
cursor: busy ? "not-allowed" : "pointer",
}}
>
Remove
</button>
</div>
</div>

<div
style={{
display: "flex",
flexWrap: "wrap",
gap: "14px",
fontSize: "13px",
marginBottom: "8px",
}}
>
<span>MCap: {fmtUsd(coin.mcap)}</span>
<span>Liq: {fmtUsd(coin.liquidityUsd)}</span>
<span>5m: {fmtPct(coin.priceChange?.m5)}</span>
<span>1h: {fmtPct(coin.priceChange?.h1)}</span>
<span>24h: {fmtPct(coin.priceChange?.h24)}</span>
<span>1h Vol: {fmtUsd(coin.volume?.h1)}</span>
<span>24h Vol: {fmtUsd(coin.volume?.h24)}</span>
</div>

<div
style={{
fontSize: "12px",
color: "#cbd5e1",
lineHeight: 1.5,
}}
>
<div>Liquidity: {coin.checks?.liquidity}</div>
<div>Sell Pressure: {coin.checks?.sellPressure}</div>
<div>
Chart Structure: {coin.checks?.chartStructure}
</div>
</div>
</div>
))}
</div>
)}
</section>

{candidates.length > 0 && (
<section>
<h2 style={{ fontSize: "15px", fontWeight: 700, marginBottom: "10px" }}>
Recent Scan Candidates ({candidates.length})
</h2>
<div style={{ display: "grid", gap: "8px" }}>
{candidates.map((c) => (
<div
key={c.tokenAddress}
style={{
display: "flex",
flexWrap: "wrap",
justifyContent: "space-between",
alignItems: "center",
gap: "10px",
background: "#0e1b36",
border: "1px solid #1e3563",
borderRadius: "8px",
padding: "10px 14px",
fontSize: "13px",
}}
>
<div>
<strong>{c.symbol}</strong> · MCap {fmtUsd(c.mcap)} · Liq{" "}
{fmtUsd(c.liquidityUsd)} · 1h {fmtPct(c.priceChange?.h1)} · 24h{" "}
{fmtPct(c.priceChange?.h24)}
</div>
<div
style={{ display: "flex", gap: "10px", alignItems: "center" }}
>
<span style={{ color: "#94a3b8" }}>{c.verdict}</span>
<a
href={c.dexUrl}
target="_blank"
rel="noopener noreferrer"
style={{ color: "#60a5fa", textDecoration: "none" }}
>
DexScreener ↗
</a>
</div>
</div>
))}
</div>
</section>
)}
</div>
</main>
);
}
