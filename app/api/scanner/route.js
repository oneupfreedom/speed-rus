
"use client";

import { useEffect, useState } from "react";

export default function HomePage() {
const [coins, setCoins] = useState([]);
const [latestPicks, setLatestPicks] = useState([]);
const [status, setStatus] = useState("Loading Elysium Montra Scanner...");
const [loading, setLoading] = useState(true);
const [copiedAddr, setCopiedAddr] = useState("");

async function runScan() {
setLoading(true);
setStatus(
"Scanning Elysium Montra launches for shaken, spring-loaded setups..."
);
try {
const res = await fetch("/api/scanner/", { cache: "no-store" });
const data = await res.json();
if (!data?.ok) {
setStatus(data?.error || "Scanner returned an error.");
return;
}
setCoins(Array.isArray(data.matches) ? data.matches : []);
setLatestPicks(
Array.isArray(data.latestScanMatches) ? data.latestScanMatches : []
);
const note =
data.warning || data.error ? ` (${data.warning || data.error})` : "";
setStatus(
`Scan complete — ${data.newMatchesCount ?? 0} fresh pick(s), ${
data.keptCount ?? (data.matches || []).length
} kept in list${note}`
);
} catch {
setStatus("Could not reach /api/scanner/.");
} finally {
setLoading(false);
}
}

async function handleEraseOne(tokenAddress) {
setStatus("Erasing coin...");
try {
const res = await fetch(
`/api/scanner/?address=${encodeURIComponent(tokenAddress)}`,
{ method: "DELETE", cache: "no-store" }
);
const data = await res.json();
if (data?.ok) {
setCoins(Array.isArray(data.matches) ? data.matches : []);
setStatus(`Coin erased. ${data.keptCount} kept in list.`);
}
} catch {
setStatus("Failed to erase coin.");
}
}

async function handleEraseOlderThan(days) {
setStatus(`Erasing coins ${days}+ days old...`);
try {
const res = await fetch(`/api/scanner/?olderThanDays=${days}`, {
method: "DELETE",
cache: "no-store",
});
const data = await res.json();
if (data?.ok) {
setCoins(Array.isArray(data.matches) ? data.matches : []);
setStatus(
`Erased ${data.removedCount} coin(s). ${data.keptCount} kept in list.`
);
}
} catch {
setStatus("Failed to erase old coins.");
}
}

async function copyAddress(addr) {
try {
await navigator.clipboard.writeText(addr);
setCopiedAddr(addr);
setTimeout(() => setCopiedAddr(""), 1500);
} catch {
// Ignore clipboard permission errors
}
}

useEffect(() => {
runScan();
}, []);

return (
<main
style={{
minHeight: "100vh",
background: "#0b192c",
color: "#f4f7fb",
fontFamily: "system-ui, -apple-system, sans-serif",
padding: 16,
}}
>
<div style={{ maxWidth: 680, margin: "0 auto" }}>
<div
style={{
background: "#13294b",
border: "1px solid #294c7d",
borderRadius: 12,
padding: 14,
marginBottom: 14,
display: "flex",
justifyContent: "space-between",
alignItems: "center",
}}
>
<strong>Elysium Montra Scanner</strong>
<span style={{ fontSize: 13, color: "#9ec5ff" }}>
Kept: {coins.length}
</span>
</div>

<p style={{ fontSize: 13, color: "#cfe0f5", marginBottom: 12 }}>
{status}
</p>

<div
style={{
display: "flex",
flexWrap: "wrap",
gap: 8,
marginBottom: 18,
}}
>
<button
onClick={runScan}
disabled={loading}
style={{
background: "#2563eb",
color: "#fff",
border: "none",
borderRadius: 8,
padding: "9px 14px",
fontWeight: 600,
cursor: "pointer",
}}
>
{loading ? "Scanning..." : "Scan Now"}
</button>

<button
onClick={() => handleEraseOlderThan(2)}
disabled={loading}
style={{
background: "#1e3a5f",
color: "#f4f7fb",
border: "1px solid #3b6998",
borderRadius: 8,
padding: "9px 12px",
cursor: "pointer",
}}
>
Erase 2d+ Old
</button>

<button
onClick={() => handleEraseOlderThan(3)}
disabled={loading}
style={{
background: "#1e3a5f",
color: "#f4f7fb",
border: "1px solid #3b6998",
borderRadius: 8,
padding: "9px 12px",
cursor: "pointer",
}}
>
Erase 3d+ Old
</button>
</div>

{latestPicks.length > 0 && (
<div style={{ marginBottom: 18 }}>
<h2 style={{ fontSize: 15, marginBottom: 8, color: "#93c5fd" }}>
Latest Spring-Loaded Picks ({latestPicks.length})
</h2>
<div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
{latestPicks.map((p) => (
<span
key={`pick-${p.tokenAddress}`}
style={{
background: "#17325a",
border: "1px solid #335c94",
borderRadius: 8,
padding: "6px 10px",
fontSize: 12,
}}
>
{p.symbol} — {p.setupSignal || "Spring Loaded"} ($
{Number(p.mcap || 0).toLocaleString()} | {p.buys5m ?? 0} buys)
</span>
))}
</div>
</div>
)}

<h2 style={{ fontSize: 16, marginBottom: 10 }}>
Saved Watchlist (Review & Erase)
</h2>

{coins.length === 0 ? (
<div
style={{
background: "#13294b",
border: "1px solid #294c7d",
borderRadius: 12,
padding: 16,
fontSize: 14,
color: "#dbeafe",
}}
>
{loading
? "Filtering Montra launches in the background..."
: "No saved coins right now. Tap Scan Now to check latest Montra launches."}
</div>
) : (
<div style={{ display: "grid", gap: 10 }}>
{coins.map((c) => (
<div
key={c.tokenAddress}
style={{
background: "#13294b",
border: "1px solid #294c7d",
borderRadius: 12,
padding: 14,
display: "flex",
justifyContent: "space-between",
alignItems: "flex-start",
gap: 12,
}}
>
<div style={{ fontSize: 13, lineHeight: 1.45 }}>
<div style={{ fontSize: 15, fontWeight: 700 }}>
{c.symbol}{" "}
<span
style={{
fontSize: 12,
fontWeight: 500,
color: "#7dd3fc",
}}
>
[{c.setupSignal || "Kept"}]
</span>{" "}
<span
style={{
fontSize: 12,
fontWeight: 400,
color: "#93c5fd",
}}
>
— {c.ageDays ?? 0}d old ({c.ageHours ?? 0}h)
</span>
</div>

<div style={{ color: "#dbeafe", marginTop: 2 }}>
MCap: ${Number(c.mcap || 0).toLocaleString()} | Liq: $
{Number(c.liquidityUsd || 0).toLocaleString()} | 5m Buys:{" "}
{c.buys5m ?? 0} | Ratio: {c.buySellRatio ?? "-"}x | 5m:{" "}
{c.priceChange5m ?? 0}%
</div>

<div
style={{
fontSize: 12,
color: "#bfdbfe",
wordBreak: "break-all",
marginTop: 6,
}}
>
CA: {c.tokenAddress}
</div>

<div
style={{
display: "flex",
gap: 12,
marginTop: 8,
fontSize: 13,
}}
>
<button
onClick={() => copyAddress(c.tokenAddress)}
style={{
background: "#1d4ed8",
color: "#fff",
border: "none",
borderRadius: 6,
padding: "5px 10px",
fontSize: 12,
cursor: "pointer",
}}
>
{copiedAddr === c.tokenAddress ? "Copied!" : "Copy CA"}
</button>

{c.dexUrl && (
<a
href={c.dexUrl}
target="_blank"
rel="noreferrer"
style={{
color: "#7dd3fc",
alignSelf: "center",
textDecoration: "underline",
}}
>
DexScreener
</a>
)}
</div>
</div>

<button
onClick={() => handleEraseOne(c.tokenAddress)}
style={{
background: "#7f1d1d",
color: "#fecaca",
border: "1px solid #dc2626",
borderRadius: 8,
padding: "8px 12px",
fontSize: 12,
fontWeight: 600,
cursor: "pointer",
flexShrink: 0,
}}
>
Erase
</button>
</div>
))}
</div>
)}
</div>
</main>
);
}
