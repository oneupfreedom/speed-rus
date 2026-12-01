{coin.buyAlert && (
<div
className={`mt-3 rounded-lg border px-3 py-2 text-xs ${
coin.buyAlert.level === "STRONG_BUY"
? "border-emerald-400/50 bg-emerald-500/20 text-emerald-100"
: coin.buyAlert.level === "PROBE_BUY"
? "border-cyan-400/40 bg-cyan-500/15 text-cyan-100"
: coin.buyAlert.level === "MONITOR"
? "border-amber-400/35 bg-amber-500/10 text-amber-100"
: "border-rose-400/35 bg-rose-500/10 text-rose-100"
}`}
>
<div className="font-bold tracking-wide">{coin.buyAlert.label}</div>
<div className="mt-0.5 text-[11px] opacity-90">{coin.buyAlert.action}</div>
{coin.summary?.verifyReminder && (
<div className="mt-1 border-t border-white/10 pt-1 text-[10px] text-amber-200/90">
{coin.summary.verifyReminder}
</div>
)}
</div>
)}
