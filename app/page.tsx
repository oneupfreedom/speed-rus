
"use client";

import { useEffect, useState } from "react";

interface Signal {
symbol: string;
ca: string;
dexUrl: string;
}

export default function HomePage() {
const [signals, setSignals] = useState<Signal[]>([]);
const [status, setStatus] = useState("Connecting to Elysium scanner...");
const [copiedCa, setCopiedCa] = useState<string | null>(null);

async function loadSignals() {
try {
const res = await fetch("/api/scanner", { cache: "no-store" });
if (!res.ok) {
setStatus("Scanner error — retrying...");
return;
}
const data = await res.json();
if (Array.isArray(data.signals)) {
setSignals(data.signals);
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

return (
<main className="min-h-screen bg-[#0b0e14] text-slate-100 px-4 py-8">
<div className="max-w-3xl mx-auto">
<header className="flex items-center justify-between bg-slate-900 border border-slate-800 rounded-2xl px-5 py-4 mb-6">
<div className="flex items-center gap-3">
<span className="h-3 w-3 rounded-full bg-emerald-400 animate-pulse" />
<h1 className="text-lg font-bold text-sky-400">
Elysium Montra Scanner
</h1>
</div>
<span className="text-xs text-slate-400">{status}</span>
</header>

{signals.length === 0 ? (
<div className="bg-slate-900/50 border border-dashed border-slate-800 rounded-2xl p-12 text-center text-slate-400 text-sm">
Filtering Montra launches in the background. Matching CA &amp;
DexScreener links will appear here.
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
<span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
MONTRA
</span>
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
