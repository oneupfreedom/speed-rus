
"use client";

import React, { useEffect, useState, useCallback } from "react";

interface CoinItem {
tokenAddress: string;
symbol: string;
name?: string;
quoteSymbol?: string;
dexUrl: string;
mcap: number;
liquidityUsd: number;
priceChange?: { m5?: number; h1?: number; h24?: number };
volume?: { h1?: number; h24?: number };
summary?: {
liquidity: string;
sellPressure: string;
chart1h24h: string;
};
score: number;
badge: string;
qualified?: boolean;
}

function fmtUsd(v?: number): string {
const n = Number(v || 0);
if (!Number.isFinite(n) || n <= 0) return "$0";
if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
return `$${n.toFixed(0)}`;
}

function fmtPct(v?: number): string {
const n = Number(v || 0);
if (!Number.isFinite(n)) return "0%";
return `${n > 0 ? "+" : ""}${n.toFixed(1)}%`;
}

function pctColor(v?: number): string {
const n = Number(v || 0);
if (n > 0) return "#34d399";
if (n < 0) return "#fb7185";
return "#cbd5e1";
}

function badgeColors(badge: string): { bg: string; border: string; text: string } {
if (badge === "MATCH") {
return {
bg: "rgba(16, 185, 129, 0.2)",
border: "#10b981",
text: "#6ee7b7",
};
}
if (badge === "CAUTION") {
return {
bg: "rgba(244, 63, 94, 0.2)",
border: "#f43f5e",
text: "#fda4af",
};
}
return {
bg: "rgba(250, 204, 21, 0.18)",
border: "#facc15",
text: "#fde047",
};
}

export default function ElysiumAutoDexScannerPage() {
const [coins, setCoins] = useState<CoinItem[]>([]);
const [status, setStatus] = useState("Auto-scanning Elysium...");
const [loading, setLoading] = useState(false);

const runAutoScan = useCallback(async () => {
setLoading(true);
try {
const res = await fetch("/api/scanner", { cache: "no-store" });
if (res.ok) {
const data = await res.json();
const list: CoinItem[] = Array.isArray(data?.coins) ? data.coins : [];
setCoins(list);
setStatus(
list.length > 0
? `Live · ${list.length} Elysium Coins Tracked`
: "Live · Scanning Elysium Pairs..."
);
} else {
setStatus("Live · Retrying Elysium Feed...");
}
} catch {
setStatus("Live · Retrying Elysium Feed...");
} finally {
setLoading(false);
}
}, []);

useEffect(() => {
runAutoScan();
}, [runAutoScan]);

async function removeCoin(tokenAddress: string) {
setCoins((prev) =>
prev.filter((c) => c.tokenAddress.toLowerCase() !== tokenAddress.toLowerCase())
);
try {
const res = await fetch(
`/api/scanner?address=${encodeURIComponent(tokenAddress)}`,
{ method: "DELETE" }
);
if (res.ok) {
const data = await res.json();
if (Array.isArray(data?.coins)) setCoins(data.coins);
}
} catch {
// keep optimistic removal
}
}

return (
<main
style={{
minHeight: "100vh",
background:
"radial-gradient(circle at top left, #1e1b4b 0%, #090d1a 48%, #041c24 100%)",
color: "#f8fafc",
fontFamily: "system-ui, -apple-system, sans-serif",
padding: "22px",
}}
>
<div style={{ maxWidth: "1060px", margin: "0 auto" }}>
<div
style={{
display: "flex",
flexWrap: "wrap",
justifyContent: "space-between",
alignItems: "center",
gap: "12px",
padding: "16px 20px",
borderRadius: "14px",
background: "linear-gradient(135deg, #2563eb 0%, #7c3aed 55%, #06b6d4 100%)",
boxShadow: "0 10px 30px rgba(37, 99, 235, 0.35)",
marginBottom: "22px",
}}
>
<div>
<h1 style={{ margin: 0, fontSize: "20px", fontWeight: 800 }}>
Elysium Auto DexScreener Finder
</h1>
<div style={{ fontSize: "13px", opacity: 0.95, marginTop: "3px" }}>
{status} · Kept until you click Remove
</div>
</div>

<button
type="button"
disabled={loading}
onClick={runAutoScan}
style={{
background: "#ffffff",
color: "#0f172a",
border: "none",
borderRadius: "9px",
padding: "10px 16px",
fontWeight: 800,
fontSize: "13px",
cursor: loading ? "not-allowed" : "pointer",
}}
>
{loading ? "Scanning..." : "Refresh Auto Scan"}
</button>
</div>

{coins.length === 0 ? (
<div
style={{
padding: "22px",
borderRadius: "12px",
background: "rgba(30, 41, 59, 0.75)",
border: "1px solid rgba(56, 189, 248, 0.4)",
color: "#e2e8f0",
fontSize: "14px",
}}
>
{loading
? "Auto-scanning Elysium pairs, liquidity, sell pressure, and 1h/24h charts..."
: "No Elysium pairs returned yet. Click Refresh Auto Scan to pull fresh coins."}
</div>
) : (
<div
style={{
display: "grid",
gridTemplateColumns: "repeat(auto-fill, minmax(310px, 1fr))",
gap: "16px",
}}
>
{coins.map((coin) => {
const b = badgeColors(coin.badge);
return (
<div
key={coin.tokenAddress}
style={{
background: "rgba(15, 23, 42, 0.9)",
border: "1px solid rgba(99, 102, 241, 0.45)",
borderRadius: "14px",
padding: "16px",
display: "flex",
flexDirection: "column",
justifyContent: "space-between",
gap: "12px",
boxShadow: "0 8px 24px rgba(0, 0, 0, 0.35)",
}}
>
<div>
<div
style={{
display: "flex",
justifyContent: "space-between",
alignItems: "center",
gap: "8px",
marginBottom: "8px",
}}
>
<div>
<span style={{ fontSize: "18px", fontWeight: 800, color: "#38bdf8" }}>
{coin.symbol}
</span>
{coin.quoteSymbol && (
<span style={{ fontSize: "12px", color: "#94a3b8", marginLeft: "6px" }}>
/ {coin.quoteSymbol}
</span>
)}
</div>

<span
style={{
background: b.bg,
border: `1px solid ${b.border}`,
color: b.text,
fontSize: "11px",
fontWeight: 800,
padding: "3px 9px",
borderRadius: "999px",
}}
>
{coin.badge} · {coin.score}
</span>
</div>

<div
style={{
display: "flex",
flexWrap: "wrap",
gap: "10px",
fontSize: "13px",
marginBottom: "10px",
}}
>
<span>
MCap: <strong style={{ color: "#facc15" }}>{fmtUsd(coin.mcap)}</strong>
</span>
<span>
Liq: <strong style={{ color: "#22d3ee" }}>{fmtUsd(coin.liquidityUsd)}</strong>
</span>
</div>

<div
style={{
display: "flex",
gap: "12px",
fontSize: "12px",
marginBottom: "10px",
}}
>
<span>
5m:{" "}
<strong style={{ color: pctColor(coin.priceChange?.m5) }}>
{fmtPct(coin.priceChange?.m5)}
</strong>
</span>
<span>
1h:{" "}
<strong style={{ color: pctColor(coin.priceChange?.h1) }}>
{fmtPct(coin.priceChange?.h1)}
</strong>
</span>
<span>
24h:{" "}
<strong style={{ color: pctColor(coin.priceChange?.h24) }}>
{fmtPct(coin.priceChange?.h24)}
</strong>
</span>
</div>

<div style={{ fontSize: "12px", color: "#cbd5e1", lineHeight: 1.5 }}>
<div>Liquidity: {coin.summary?.liquidity}</div>
<div>Flow: {coin.summary?.sellPressure}</div>
<div>Setup: {coin.summary?.chart1h24h}</div>
</div>
</div>

<div style={{ display: "flex", gap: "8px", marginTop: "4px" }}>
<a
href={coin.dexUrl}
target="_blank"
rel="noopener noreferrer"
style={{
flex: 1,
textAlign: "center",
textDecoration: "none",
background: "linear-gradient(90deg, #10b981 0%, #06b6d4 100%)",
color: "#04131c",
fontWeight: 800,
fontSize: "13px",
padding: "9px 12px",
borderRadius: "8px",
}}
>
Open DexScreener ↗
</a>

<button
type="button"
onClick={() => removeCoin(coin.tokenAddress)}
style={{
background: "rgba(244, 63, 94, 0.16)",
border: "1px solid rgba(244, 63, 94, 0.5)",
color: "#fda4af",
fontWeight: 700,
fontSize: "12px",
padding: "9px 12px",
borderRadius: "8px",
cursor: "pointer",
}}
>
Remove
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
