
"use client";

import { useEffect, useState } from "react";

interface Signal {
symbol: string;
ca: string;
dexUrl: string;
foundAt?: string;
}

const STORAGE_KEY = "elysium_montra_hits_v1";

export default function HomePage() {
const [signals, setSignals] = useState<Signal[]>([]);
const [status, setStatus] = useState("Connecting to Elysium scanner...");
const [copiedCa, setCopiedCa] = useState<string | null>(null);

// Load saved hits immediately on mount
useEffect(() => {
try {
const saved = localStorage.getItem(STORAGE_KEY);
if (saved) {
const parsed = JSON.parse(saved);
if (Array.isArray(parsed)) {
setSignals(parsed);
}
}
} catch {
// Ignore storage read errors
}
}, []);

// Save updated hits whenever signals change
useEffect(() => {
try {
localStorage.setItem(STORAGE_KEY, JSON.stringify(signals));
} catch {
// Ignore storage write errors
}
}, [signals]);

async function loadSignals() {
try {
const res = await fetch("/api/scanner", { cache: "no-store" });
if (!res.ok) {
setStatus("Scanner error — retrying...");
return;
}
const data = await res.json();

if (Array.isArray(data.signals) && data.signals.length > 0) {
const nowLabel = new Date().toLocaleTimeString([], {
hour: "2-digit",
minute: "2-digit",
});

setSignals((prev) => {
const seen = new Set(prev.map((item) => item.ca.toLowerCase()));
const freshHits: Signal[] = [];

for (const item of data.signals) {
const key = String(item.ca || "").toLowerCase();
if (!key || seen.has(key)) continue;
seen.add(key);
freshHits.push({
symbol: item.symbol || "TOKEN",
ca: item.ca,
dexUrl: item.dexUrl,
foundAt: nowLabel,
});
}

// Newest hits at the top, keeping all previous hits
return freshHits.length > 0 ? [...freshHits, ...prev] : prev;
});
}

setStatus("Live — Elysium Montra");
} catch {
setStatus("Network retry...");
}
}

useEffect(() => {
loadSignals();
const timer = setInterval(loadSignals, 30000);
return () => clearInterval(timer);
}, []);

function copyCa(ca: string) {
navigator.clipboard.writeText(ca);
setCopiedCa(ca);
setTimeout(() => setCopiedCa(null), 1500);
}

function clearHistory() {
setSignals([]);
try {
localStorage.removeItem(STORAGE_KEY);
} catch {
// Ignore storage remove errors
}
}

return (
<main className="min-h-screen bg-[#0b0e14] text-slate-100 px-4 py-8">
<div className="max-w-3xl mx-auto">
<header className="flex items-center justify-between gap-3 bg-slate-900 border border-slate-800 rounded-2xl px-5 py-4 mb-6">
<div className="flex items-center gap-3">
<span className="h-3 w-3 rounded-full bg-emerald-400 animate-pulse" />
<h1 className="text-lg font-bold text-sky-400">
Elysium Montra Scanner
</h1>
</div>

<div className="flex items-center gap-3">
<span className="text-xs text-slate-400">{status}</span>
{signals.length > 0 && (
<button
type="button"
onClick={clearHistory}
className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
>
Clear
</button>
)}
</div>
</header>

{signals.length === 0 ? (
<div className="bg-slate-900/50 border border-dashed border-slate-800 rounded-2xl p-12 text-center text-slate-400 text-sm">
Filtering Montra launches in the background. Matching CA &amp;
DexScreener links will appear here and stay saved.
</div>
) : (
<div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
{signals.map((item) => (
<div
key={item.ca}
className="bg-slate-900 border border-emerald-500/50 rounded-2xl p-4 flex flex-col gap-3"
>
<div className="flex items-center justify-between">
<span className="text-lg font-extrabold text-sky-400">
{item.symbol}
</span>
<div className="flex items-center gap-2">
{item.foundAt && (
<span className="text-[11px] text-slate-400">
{item.foundAt}
</span>
)}
<span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
MONTRA
</span>
</div>
</div>

<div className="flex items-center justify-between gap-2 bg-slate-950 border border-slate-800 rounded-xl px-3 py-2">
<span className="text-xs font-mono truncate text-slate-200">
{item.ca}
</span>
<button
type="button"
onClick={() => copyCa(item.ca)}
className="text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 shrink-0 cursor-pointer"
>
{copiedCa === item.ca ? "Copied" : "Copy CA"}
</button>
</div>

<a
href={item.dexUrl}
target="_blank"
rel="noopener noreferrer"
className="text-center text-xs font-bold py-2.5 px-3 rounded-xl bg-gradient-to-r from-pink-500 to-violet-600 text-white hover:opacity-90"
>
Open DexScreener ↗
</a>
</div>
))}
</div>
)}
</div>
</main>
);
}
