"use client";

import React, { useCallback, useEffect, useState } from "react";

interface BuyAlert {
level: "STRONG_BUY" | "PROBE_BUY" | "MONITOR" | "AVOID" | string;
label: string;
action: string;
}

interface CoinSummary {
liquidity?: string;
sellPressure?: string;
chart1h24h?: string;
verifyReminder?: string;
}

interface PriceChange {
m5?: number;
h1?: number;
h24?: number;
}

interface ScannerCoin {
tokenAddress: string;
pairAddress?: string | null;
symbol?: string;
quoteSymbol?: string;
ageLabel?: string;
dexUrl?: string;
mcap?: number;
liquidityUsd?: number;
priceChange?: PriceChange;
summary?: CoinSummary;
score?: number;
badge?: string;
buyAlert?: BuyAlert;
}

function fmtMoney(v?: number): string {
const n = Number(v || 0);
if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
return `$${Math.round(n).toLocaleString()}`;
}

function fmtPct(v?: number): string {
const n = Number(v || 0);
const sign = n > 0 ? "+" : "";
return `${sign}${n.toFixed(1)}%`;
}

export default function HomePage() {
const [coins, setCoins] = useState<ScannerCoin[]>([]);
const [loading, setLoading] = useState<boolean>(true);
const [removingAddr, setRemovingAddr] = useState<string | null>(null);
const [lastUpdated, setLastUpdated] = useState<string>("");

const runScan = useCallback(async () => {
setLoading(true);
try {
const res = await fetch("/api/scanner", { cache: "no-store" });
if (res.ok) {
const data = await res.json();
if (Array.isArray(data?.coins)) {
setCoins(data.coins.slice(0, 3));
}
setLastUpdated(new Date().toLocaleTimeString());
}
} catch {
// Keep existing state on transient network hiccup
} finally {
setLoading(false);
}
}, []);

useEffect(() => {
runScan();
}, [runScan]);

const handleRemove = async (address: string) => {
if (!address) return;
setRemovingAddr(address);
try {
const res = await fetch(
`/api/scanner?address=${encodeURIComponent(address)}`,
{
method: "DELETE",
cache: "no-store",
}
);
if (res.ok) {
const data = await res.json();
if (Array.isArray(data?.coins)) {
setCoins(data.coins.slice(0, 3));
} else {
setCoins((prev) =>
prev.filter(
(c) =>
(c.tokenAddress || "").toLowerCase() !== address.toLowerCase()
)
);
}
}
} finally {
setRemovingAddr(null);
}
};

return (
<main className="min-h-screen bg-slate-950 px-4 py-6 text-white sm:px-8">
<div className="mx-auto max-w-6xl">
{/* Top Banner */}
<div className="flex flex-col justify-between gap-4 rounded-2xl bg-gradient-to-r from-indigo-600 via-purple-600 to-fuchsia-600 p-6 shadow-xl sm:flex-row sm:items-center">
<div>
<h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
Elysium Auto DexScreener Finder
</h1>
<p className="mt-1 text-sm text-indigo-100">
Top 3 Post-Sniper Coils · $25K–$100K 10x Zone · Live Rotation
{lastUpdated ? ` · Updated ${lastUpdated}` : ""}
</p>
</div>

<button
type="button"
onClick={runScan}
disabled={loading}
className="rounded-xl bg-white px-5 py-2.5 text-sm font-bold text-slate-950 shadow transition hover:bg-indigo-50 disabled:opacity-60"
>
{loading ? "Scanning..." : "Refresh Auto Scan"}
</button>
</div>

{/* Cards Grid */}
{coins.length === 0 && !loading ? (
<div className="mt-8 rounded-2xl border border-white/10 bg-slate-900/80 p-8 text-center text-slate-300">
No matching Elysium coils right now. Click{" "}
<strong>Refresh Auto Scan</strong> to check again.
</div>
) : (
<div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
{coins.map((coin) => {
const badge = coin.badge || "WATCH";
const score = Number(coin.score ?? 0);
const alertLevel = coin.buyAlert?.level || "MONITOR";

return (
<div
key={coin.tokenAddress}
className="flex flex-col justify-between rounded-2xl border border-cyan-400/20 bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950/70 p-5 shadow-lg"
>
<div>
{/* Header Row */}
<div className="flex items-start justify-between gap-2">
<div>
<div className="text-lg font-extrabold tracking-wide text-cyan-300">
{coin.symbol || "TOKEN"}{" "}
<span className="text-sm font-semibold text-slate-400">
/ {coin.quoteSymbol || "WHYPE"}
</span>
</div>
</div>

<span
className={`rounded-full px-3 py-1 text-xs font-bold ${
badge === "MATCH"
? "bg-emerald-500/20 text-emerald-300 border border-emerald-400/40"
: badge === "CAUTION"
? "bg-rose-500/20 text-rose-300 border border-rose-400/40"
: "bg-amber-500/20 text-amber-300 border border-amber-400/40"
}`}
>
{badge} · {score}
</span>
</div>

{/* MCap, Liq, Age */}
<div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-200">
<span>
MCap: <strong>{fmtMoney(coin.mcap)}</strong>
</span>
<span>·</span>
<span>
Liq: <strong>{fmtMoney(coin.liquidityUsd)}</strong>
</span>
{coin.ageLabel && (
<span className="rounded bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-cyan-200">
Age: {coin.ageLabel}
</span>
)}
</div>

{/* 5m / 1h / 24h */}
<div className="mt-2.5 flex flex-wrap gap-3 text-xs font-semibold">
<span
className={
(coin.priceChange?.m5 ?? 0) >= 0
? "text-emerald-300"
: "text-rose-300"
}
>
5m: {fmtPct(coin.priceChange?.m5)}
</span>
<span
className={
(coin.priceChange?.h1 ?? 0) >= 0
? "text-emerald-300"
: "text-rose-300"
}
>
1h: {fmtPct(coin.priceChange?.h1)}
</span>
<span
className={
(coin.priceChange?.h24 ?? 0) >= 0
? "text-emerald-300"
: "text-rose-300"
}
>
24h: {fmtPct(coin.priceChange?.h24)}
</span>
</div>

{/* Summary Metrics */}
<div className="mt-3 space-y-1 text-xs text-slate-300">
{coin.summary?.liquidity && (
<div>Liquidity: {coin.summary.liquidity}</div>
)}
{coin.summary?.sellPressure && (
<div>Flow: {coin.summary.sellPressure}</div>
)}
{coin.summary?.chart1h24h && (
<div>Setup: {coin.summary.chart1h24h}</div>
)}
</div>

{/* Score Buy Alert + DexScreener Verification Reminder */}
{coin.buyAlert && (
<div
className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
alertLevel === "STRONG_BUY"
? "border-emerald-400/50 bg-emerald-500/20 text-emerald-100"
: alertLevel === "PROBE_BUY"
? "border-cyan-400/40 bg-cyan-500/15 text-cyan-100"
: alertLevel === "MONITOR"
? "border-amber-400/35 bg-amber-500/10 text-amber-100"
: "border-rose-400/35 bg-rose-500/10 text-rose-100"
}`}
>
<div className="font-bold tracking-wide">
{coin.buyAlert.label}
</div>
<div className="mt-0.5 text-[11px] opacity-90">
{coin.buyAlert.action}
</div>
{coin.summary?.verifyReminder && (
<div className="mt-1.5 border-t border-white/10 pt-1 text-[10px] text-amber-200/90">
{coin.summary.verifyReminder}
</div>
)}
</div>
)}
</div>

{/* Actions */}
<div className="mt-4 flex items-center gap-2.5">
<a
href={
coin.dexUrl ||
`https://dexscreener.com/elysium/${coin.tokenAddress}`
}
target="_blank"
rel="noopener noreferrer"
className="flex-1 rounded-xl bg-emerald-500 px-3 py-2 text-center text-xs font-bold text-slate-950 transition hover:bg-emerald-400"
>
Open DexScreener ↗
</a>

<button
type="button"
onClick={() => handleRemove(coin.tokenAddress)}
disabled={removingAddr === coin.tokenAddress}
className="rounded-xl bg-rose-500/20 px-3 py-2 text-xs font-semibold text-rose-200 border border-rose-400/30 transition hover:bg-rose-500/30 disabled:opacity-50"
>
{removingAddr === coin.tokenAddress ? "..." : "Remove"}
</button>
</div>
</div>
);
})}
</div>
)}
</div>
</main>
);
}
