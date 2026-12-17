import { apiFetch } from "../lib/api";
import React, { useState } from "react";
import { 
  ArrowLeft, RefreshCw, Copy, Check, TrendingDown, ShieldCheck
} from "lucide-react";
import { User, SiteSettings } from "../types";
import { safeNumber, safeString } from "../lib/safeFormat";

interface CryptoModuleProps {
  user: User;
  settings: SiteSettings;
  onBack: () => void;
  token: string;
  onRefresh: () => void;
}

export default function CryptoModule({ user, settings, onBack, token, onRefresh }: CryptoModuleProps) {
  const [usdtAmount, setUsdtAmount] = useState("");
  const [utr, setUtr] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const sellRate = safeNumber(settings?.usdtSellRate, 0) || safeNumber(settings?.cleanFundRate, 90) || 90;
  const parsedUsdt = parseFloat(usdtAmount);
  const validUsdt = Number.isFinite(parsedUsdt) && parsedUsdt > 0 ? parsedUsdt : 0;
  const inrAmount = (validUsdt * sellRate).toFixed(2);
  const safeWalletAddress = safeString(settings?.usdtWalletAddress, "Not configured");

  const handleCopy = () => {
    if (!settings?.usdtWalletAddress) return;
    navigator.clipboard?.writeText(settings.usdtWalletAddress).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!validUsdt || validUsdt <= 0) {
      setError("Please enter a valid USDT amount");
      return;
    }

    const cleanTxid = utr.trim();
    if (!cleanTxid) {
      setError("Please enter your TXID / Transaction Hash");
      return;
    }

    setLoading(true);
    try {
      const response = await apiFetch("/api/usdt/sell", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          usdtAmount: validUsdt,
          inrAmount: Number(inrAmount),
          utr: cleanTxid
        })
      });

      const contentType = response.headers.get("content-type");
      let data: any = {};
      if (contentType && contentType.includes("application/json")) {
        data = await response.json();
      }
      if (!response.ok) throw new Error(data.error || `Transaction failed (${response.status})`);

      setSuccess(`Order submitted! ₹${Number(inrAmount).toLocaleString("en-IN", { minimumFractionDigits: 2 })} will be credited 100% to your Earned Commission balance upon verification.`);
      setUsdtAmount("");
      setUtr("");
      onRefresh();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex items-center gap-3 bg-[#0D1425] border border-slate-800/50 p-4 rounded-[20px]">
        <button 
          onClick={onBack}
          className="p-2 bg-[#05070D] hover:bg-slate-850 border border-slate-800 rounded-xl text-slate-300 hover:text-white transition active:scale-95"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="w-9 h-9 rounded-full flex items-center justify-center bg-gradient-to-br from-red-600 to-rose-600 border border-red-500/30 text-white font-black text-xs tracking-wider shrink-0 shadow-md">PP</div>
        <div>
          <h2 className="text-sm font-black text-slate-100 uppercase tracking-wide">SELL USDT</h2>
          <p className="text-[10px] text-slate-400 font-bold uppercase">Direct Earned Commission Desk</p>
        </div>
      </div>

      <div className="p-1 bg-[#05070D] border border-slate-800/60 rounded-2xl">
        <div className="py-2.5 rounded-xl text-xs font-black transition flex items-center justify-center gap-2 bg-[#0D1425] text-red-500 border border-slate-800/40 shadow-inner">
          <TrendingDown className="w-3.5 h-3.5" />
          <span className="uppercase tracking-wider">SELL USDT (TRC20)</span>
        </div>
      </div>

      <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] p-5 shadow-xl space-y-5">
        {/* Fixed Rate & Wallet Balance */}
        <div className="flex justify-between items-center bg-[#05070D] p-4 rounded-2xl border border-slate-800/60">
          <div>
            <span className="text-[9px] font-black text-slate-500 uppercase tracking-wider">FIXED USDT RATE</span>
            <div className="text-xl font-black text-red-500 mt-0.5 tabular-nums">₹{sellRate} <span className="text-[10px] text-slate-400">/ USDT</span></div>
          </div>
          <div className="text-right">
            <span className="text-[9px] font-black text-slate-500 uppercase tracking-wider">EARNED COMMISSION</span>
            <div className="text-sm font-mono font-black text-slate-200 mt-0.5 tabular-nums">₹{(safeNumber(user?.earnedCommission, 0) + safeNumber(user?.referralIncome, 0)).toLocaleString("en-IN", { maximumFractionDigits: 2 })}</div>
          </div>
        </div>

        {error && <div className="p-3 bg-red-500/10 border border-red-500/20 text-red-400 text-xs rounded-xl font-bold">{error}</div>}
        {success && <div className="p-3 bg-green-500/10 border border-green-500/20 text-green-300 text-xs rounded-xl font-bold">{success}</div>}

        {/* a) Admin's USDT Deposit Address */}
        <div className="space-y-2 bg-[#05070D] border border-slate-800/60 rounded-2xl p-4">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Admin USDT Deposit Address</span>
            <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded bg-red-500/10 text-red-400 border border-red-500/20">TRC20</span>
          </div>
          <div className="flex items-center justify-between bg-[#0D1425] border border-slate-800 rounded-xl p-3 gap-3">
            <span className="font-mono text-[11px] font-bold text-slate-200 truncate select-all">{safeWalletAddress}</span>
            <button
              type="button"
              onClick={handleCopy}
              className="text-[10px] bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 px-3 py-1.5 rounded-lg font-black flex items-center gap-1.5 shrink-0 uppercase tracking-wider transition"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {/* b) USDT Amount Input */}
          <div>
            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-2">USDT Amount</label>
            <div className="relative">
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={usdtAmount}
                onChange={(e) => setUsdtAmount(e.target.value)}
                placeholder="Enter USDT amount"
                className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-2xl px-5 py-3.5 text-base font-black text-slate-100 outline-none transition font-mono tabular-nums"
              />
              <span className="absolute right-5 top-3.5 font-black text-xs text-slate-500 uppercase tracking-wider">USDT</span>
            </div>
          </div>

          {/* c) Auto-calculated You Will Receive (INR) */}
          <div className="bg-[#05070D] p-4 rounded-2xl border border-slate-800/60 flex justify-between items-center">
            <div>
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider block">You Will Receive (INR)</span>
              <span className="text-[9px] font-bold text-slate-500 font-mono tabular-nums">
                {validUsdt || 0} USDT × ₹{sellRate}
              </span>
            </div>
            <span className="text-xl font-black text-green-400 font-mono tabular-nums">
              ₹{Number(inrAmount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>

          {/* d) TXID / Transaction Hash */}
          <div>
            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-2">TXID / Transaction Hash</label>
            <input
              type="text"
              required
              value={utr}
              onChange={(e) => setUtr(e.target.value)}
              placeholder="Paste TRC20 TXID / transaction hash"
              className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-4 py-3 text-xs text-slate-200 outline-none transition font-mono"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-400 text-white font-black py-4 rounded-2xl shadow-xl transition active:scale-95 flex items-center justify-center gap-2 uppercase text-xs tracking-wider mt-2 disabled:opacity-60"
          >
            {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <TrendingDown className="w-4 h-4" />}
            <span>Submit Order</span>
          </button>
        </form>

        <div className="pt-4 border-t border-slate-800/60 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-green-500/10 border border-green-500/20 flex items-center justify-center">
            <ShieldCheck className="w-4 h-4 text-green-500" />
          </div>
          <div className="flex-1">
            <h4 className="text-[10px] font-black text-slate-300 uppercase tracking-wide">INSTANT COMMISSION SETTLEMENT</h4>
            <p className="text-[9px] text-slate-500 font-bold uppercase tracking-tight mt-0.5">Once Admin approves your TXID, 100% of the INR amount is credited directly to your Earned Commission balance.</p>
          </div>
        </div>
      </div>
    </div>
  );
}
