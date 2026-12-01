"use client";

import React, { useEffect, useState, useCallback } from "react";

function fmtUsd(val) {
const n = Number(val);
if (!Number.isFinite(n) || n <= 0) return "$0";
if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
return `$${n.toFixed(0)}`;
}

function fmtPct(val) {
const n = Number(val);
if (!Number.isFinite(n)) return "0%";
const sign = n > 0 ? "+" : "";
return `${sign}${n.toFixed(1)}%`;
}

function shortAddr(addr) {
if (!addr || addr.length < 10) return addr || "";
return `${addr.slice(0, 6)}...${addr.slice(-4)}`;
}

function verdictBadgeStyle(verdict) {
if (verdict === "STRONG WATCH") {
return {
background: "rgba(16, 185, 129, 0.16)",
border: "1px solid rgba(16, 185, 129, 0.45)",
color: "#6ee7b7",
};
}
if (verdict === "REVIEW CHART") {
return {
background: "rgba(245, 158, 11, 0.16)",
border: "1px solid rgba(245, 158, 11, 0.45)",
color: "#fcd34d",
};
}
return {
background: "rgba(239, 68, 68, 0.16)",
border: "1px solid rgba(239, 68, 68, 0.45)",
color: "#fca5a5",
};
}

export default function ElysiumScannerPage() {
const [watchlist, setWatchlist] = useState([]);
const [scannedCandidates, setScannedCandidates] = useState([]);
const [inputValue, setInputValue] = useState("");
const [statusText, setStatusText] = useState("Loading watchlist...");
const [isLive, setIsLive] = useState(true);
const [busy, setBusy] = useState(false);

const loadData = useCallback(async (withScan = false) => {
setBusy(true);
try {
const url = withScan ? "/api/scanner?scan=1" : "/api/scanner";
const res = await fetch(url, { cache: "no-store" });
const data = await res.json();

if (!res.ok || data?.ok === false) {
setIsLive(false);
setStatusText(data?.error || "Scanner error — retrying...");
return;
}

setIsLive(true);
setWatchlist(Array.isArray(data.watchlist) ? data.watchlist : []);
if (Array.isArray(data.scannedCandidates)) {
setScannedCandidates(data.scannedCandidates);
}
setStatusText(
data.degraded
? `Live (degraded) — Elysium`
: withScan
? `Live — Scanned & updated`
: `Live — Elysium Watchlist`
);
} catch (err) {
setIsLive(false);
setStatusText(err?.message || "Scanner error — retrying...");
} finally {
setBusy(false);
}
}, []);

useEffect(() => {
loadData(false);
}, [loadData]);

async function handleAddCoin(e) {
e.preventDefault();
const trimmed = inputValue.trim();
if (!trimmed) return;

setBusy(true);
try {
const res = await fetch("/api/scanner", {
method: "POST",
headers: { "Content-Type": "application/json" },
body: JSON.stringify({
tokenAddress: trimmed,
dexUrl: trimmed,
}),
});
const data = await res.json();
if (!res.ok || data?.ok === false) {
setStatusText(data?.error || "Could not add coin");
return;
}
setWatchlist(Array.isArray(data.watchlist) ? data.watchlist : []);
setInputValue("");
setIsLive(true);
setStatusText(`Pinned ${data?.coin?.symbol || "coin"} to watchlist`);
} catch (err) {
setStatusText(err?.message || "Failed to add coin");
} finally {
setBusy(false);
}
}

async function handleRemoveCoin(tokenAddress) {
if (!tokenAddress) return;
setBusy(true);
try {
const res = await fetch(
`/api/scanner?address=${encodeURIComponent(tokenAddress)}`,
{ method: "DELETE" }
);
const data = await res.json();
if (res.ok && data?.ok !== false) {
setWatchlist(Array.isArray(data.watchlist) ? data.watchlist : []);
setStatusText("Removed coin from watchlist");
}
} catch (err) {
setStatusText(err?.message || "Failed to remove coin");
} finally {
setBusy(false);
}
}

return (
<main
style={{
minHeight: "100vh",
background: "#0b1324",
color: "#f1f5f9",
fontFamily: "system-ui, -apple-system, sans-serif",
padding: "20px",
}}
>
<div style={{ maxWidth: "1060px", margin: "0 auto" }}>
{/* Header Bar */}
<div
style={{
display: "flex",
flexWrap: "wrap",
justifyContent: "space-between",
alignItems: "center",
gap: "12px",
background: "#162952",
border: "1px solid #284682",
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
borderRadius: "999px",
background: isLive ? "#22c55e" : "#f59e0b",
display: "inline-block",
}}
/>
<h1 style={{ fontSize: "19px", fontWeight: 700, margin: 0 }}>
Elysium Montra Scanner &amp; Sticky Watchlist
</h1>
</div>

<div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
<span style={{ fontSize: "13px", color: "#cbd5e1" }}>
{statusText}
</span>
<button
type="button"
disabled={busy}
onClick={() => loadData(true)}
style={{
background: "#2563eb",
color: "#fff",
border: "none",
borderRadius: "7px",
padding: "8px 14px",
fontWeight: 600,
cursor: busy ? "not-allowed" : "pointer",
}}
>
{busy ? "Working..." : "Scan New Pairs"}
</button>
</div>
</div>

{/* Manual Pin Bar */}
<form
onSubmit={handleAddCoin}
style={{
display: "flex",
flexWrap: "wrap",
gap: "10px",
background: "#11203e",
border: "1px solid #223b6e",
borderRadius: "10px",
padding: "14px 18px",
marginBottom: "20px",
}}
>
<input
type="text"
value={inputValue}
onChange={(e) => setInputValue(e.target.value)}
placeholder="Paste DexScreener URL or 0x token contract to keep until removed..."
style={{
flex: "1 1 320px",
background: "#0b1324",
color: "#f8fafc",
border: "1px solid #334e84",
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
color: "#061224",
border: "none",
borderRadius: "7px",
padding: "10px 16px",
fontWeight: 700,
cursor: busy ? "not-allowed" : "pointer",
}}
>
Pin to Watchlist
</button>
</form>

{/* Sticky Watchlist Section */}
<section style={{ marginBottom: "28px" }}>
<h2 style={{ fontSize: "16px", fontWeight: 700, marginBottom: "10px" }}>
Saved Watchlist ({watchlist.length}) — Stays Until You Remove
</h2>

{watchlist.length === 0 ? (
<div
style={{
background: "#162952",
border: "1px solid #284682",
borderRadius: "10px",
padding: "18px",
color: "#cbd5e1",
fontSize: "14px",
}}
>
No coins pinned yet. Paste a DexScreener URL or token address above,
or click <strong>Scan New Pairs</strong>. Any coin added here stays
until you click <strong>Remove</strong>.
</div>
) : (
<div style={{ display: "grid", gap: "12px" }}>
{watchlist.map((coin) => {
const badge = verdictBadgeStyle(coin.verdict);
return (
<div
key={coin.tokenAddress}
style={{
background: "#122244",
border: "1px solid #26427a",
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
flexWrap: "wrap",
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
...badge,
fontSize: "11px",
fontWeight: 700,
padding: "3px 8px",
borderRadius: "999px",
}}
>
{coin.verdict || "WATCH"} ({coin.score ?? 0})
</span>
</div>

<div style={{ display: "flex", gap: "8px" }}>
{coin.dexUrl && (
<a
href={coin.dexUrl}
target="_blank"
rel="noopener noreferrer"
style={{
background: "#1d4ed8",
color: "#fff",
textDecoration: "none",
fontSize: "13px",
fontWeight: 600,
padding: "6px 12px",
borderRadius: "6px",
}}
>
DexScreener
</a>
)}
<button
type="button"
disabled={busy}
onClick={() => handleRemoveCoin(coin.tokenAddress)}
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
color: "#e2e8f0",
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
<div>Liquidity: {coin.checks?.liquidity || "—"}</div>
<div>Sell Pressure: {coin.checks?.sellPressure || "—"}</div>
<div>Chart Structure: {coin.checks?.chartStructure || "—"}</div>
</div>
</div>
);
})}
</div>
)}
</section>

{/* Latest Scanned Candidates */}
{scannedCandidates.length > 0 && (
<section>
<h2 style={{ fontSize: "15px", fontWeight: 700, marginBottom: "10px" }}>
Latest Scan Candidates ({scannedCandidates.length})
</h2>
<div style={{ display: "grid", gap: "8px" }}>
{scannedCandidates.map((c) => (
<div
key={c.tokenAddress}
style={{
display: "flex",
flexWrap: "wrap",
justifyContent: "space-between",
alignItems: "center",
gap: "10px",
background: "#0f1c38",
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
<div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
<span style={{ color: "#94a3b8" }}>{c.verdict}</span>
{c.dexUrl && (
<a
href={c.dexUrl}
target="_blank"
rel="noopener noreferrer"
style={{ color: "#60a5fa", textDecoration: "none" }}
>
Chart ↗
</a>
)}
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
