import { apiFetch } from "../lib/api";
import React, { useState } from "react";
import {
  ArrowLeft, Copy, Upload, ShieldCheck, CheckCircle2, Lock, AlertCircle, Check
} from "lucide-react";
import { SiteSettings } from "../types";
import LiveActivityTicker from "./LiveActivityTicker";
import { resolveMinDeposit, safeString } from "../lib/safeFormat";

interface DepositModuleProps {
  settings: SiteSettings;
  onBack: () => void;
  token: string;
  onRefresh: () => void;
  tickerActivities?: any[];
  tickerLocked?: boolean;
}

export default function DepositModule({
  settings,
  onBack,
  token,
  onRefresh,
  tickerActivities,
  tickerLocked
}: DepositModuleProps) {
  const [utr, setUtr] = useState("");
  const [screenshot, setScreenshot] = useState("");
  const [copiedText, setCopiedText] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const safeMinDeposit = resolveMinDeposit(settings);
  const safeUpiId = safeString(settings?.upiId, "Not configured");

  const handleCopy = (text: string, type: string) => {
    if (!text) return;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedText(type);
    setTimeout(() => setCopiedText(null), 1500);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onloadend = () => {
        setScreenshot(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const amtNum = safeMinDeposit;

    if (!utr || utr.trim().length < 8) {
      setError("Please enter a valid Transaction UTR reference (min 8 digits)");
      return;
    }

    setLoading(true);

    try {
      const response = await apiFetch("/api/deposits", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          amount: amtNum,
          method: "UPI ID Payment",
          utr,
          screenshot
        })
      });

      const contentType = response.headers.get("content-type");
      let data: any = {};
      if (contentType && contentType.includes("application/json")) {
        data = await response.json();
      }
      if (!response.ok) {
        throw new Error(data.error || `Deposit submission failed (${response.status})`);
      }

      setSuccess("Deposit request submitted. Settlement confirmation completes within 15-30 minutes.");
      onRefresh();
      setUtr("");
      setScreenshot("");
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center gap-3 bg-[#0D1425] border border-slate-800/50 p-4 rounded-[20px]">
        <button
          type="button"
          onClick={onBack}
          className="p-2 bg-[#05070D] hover:bg-slate-900 border border-slate-800 rounded-xl text-slate-300 hover:text-white transition active:scale-95"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div className="w-9 h-9 rounded-full flex items-center justify-center bg-gradient-to-br from-red-600 to-rose-600 border border-red-500/30 text-white font-black text-xs tracking-wider shrink-0 shadow-md">PP</div>
        <div>
          <h2 className="text-sm font-black text-slate-100 uppercase tracking-wide">INR DEPOSIT GATEWAY</h2>
          <p className="text-[10px] text-slate-400 font-bold uppercase">UPI Funding &amp; Account Activation</p>
        </div>
      </div>

      {settings?.depositEnabled === false ? (
        <div className="bg-[#0D1425] border border-red-500/20 p-8 rounded-[24px] shadow-xl flex flex-col items-center justify-center text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center">
            <Lock className="w-5 h-5 text-red-500" />
          </div>
          <div>
            <h3 className="font-black text-xs uppercase tracking-wider text-slate-100">Deposits Temporarily Suspended</h3>
            <p className="text-xs text-slate-400 mt-1.5 max-w-sm leading-relaxed">
              New deposits are temporarily paused during gateway maintenance. Contact Telegram Support for status updates.
            </p>
          </div>
        </div>
      ) : (
        <>
          {error && (
            <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-xs font-bold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="p-4 bg-green-500/10 border border-green-500/20 rounded-2xl text-green-300 text-xs flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-green-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-black uppercase tracking-wider block text-green-400">Submission Registered</span>
                <p className="mt-1 leading-relaxed text-slate-300 font-semibold">{success}</p>
              </div>
            </div>
          )}

          <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] p-5 shadow-xl space-y-5">
            <div>
              <label className="block text-[10px] uppercase text-slate-400 font-black tracking-wider mb-1.5">
                Deposit Amount (Fixed Activation)
              </label>
              <div className="relative">
                <span className="absolute left-4 top-3 text-red-500 font-black text-base">₹</span>
                <input
                  type="number"
                  readOnly
                  value={safeMinDeposit}
                  className="w-full bg-[#05070D] border border-slate-800 rounded-2xl pl-9 pr-4 py-3 text-lg font-black text-slate-100 outline-none font-mono tabular-nums cursor-not-allowed"
                />
              </div>
              <p className="text-[10px] text-slate-500 font-bold uppercase mt-1.5">Fixed activation ledger deposit · Zero processing fees</p>
            </div>

            <div className="bg-[#05070D] border border-slate-800/60 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] uppercase font-black text-red-500 tracking-wider">Official UPI Receiver</span>
                <span className="text-[9px] font-black uppercase text-green-400 bg-green-500/10 border border-green-500/20 px-2 py-0.5 rounded-full">Verified Channel</span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed font-semibold">
                Transfer <span className="font-mono font-black text-slate-100 tabular-nums">₹{safeMinDeposit.toLocaleString("en-IN")}</span> to the verified UPI ID below via GPay, PhonePe, or Paytm.
              </p>
              <div className="flex items-center justify-between bg-[#0D1425] border border-slate-800 rounded-xl px-3.5 py-2.5 gap-2">
                <span className="font-mono text-xs font-bold text-slate-200 select-all truncate">{safeUpiId}</span>
                <button
                  type="button"
                  onClick={() => handleCopy(settings?.upiId || "", "upi")}
                  className="text-[10px] bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 font-black px-3 py-1.5 rounded-lg flex items-center gap-1 uppercase tracking-wider shrink-0 transition"
                >
                  {copiedText === "upi" ? <Check className="w-3 h-3 text-green-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedText === "upi" ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 pt-4 border-t border-slate-800/60">
              <div>
                <label className="block text-[10px] uppercase text-slate-400 font-black tracking-wider mb-1.5">
                  12-Digit UTR / Transaction Reference *
                </label>
                <input
                  type="text"
                  required
                  value={utr}
                  onChange={(e) => setUtr(e.target.value.replace(/[^a-zA-Z0-9]/g, ""))}
                  placeholder="e.g. 123456789012"
                  className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-4 py-3 text-slate-200 placeholder:text-slate-600 font-mono outline-none transition text-xs"
                />
              </div>

              <div>
                <label className="block text-[10px] uppercase text-slate-400 font-black tracking-wider mb-1.5">
                  Payment Receipt Attachment (Optional)
                </label>
                <label className="flex flex-col items-center justify-center w-full h-28 border border-dashed border-slate-800 hover:border-red-500/40 rounded-2xl cursor-pointer bg-[#05070D] transition relative overflow-hidden">
                  {screenshot ? (
                    <div className="absolute inset-0 flex items-center justify-center bg-[#05070D]">
                      <img src={screenshot} alt="Screenshot proof" className="h-full w-auto object-contain p-2" />
                      <button
                        type="button"
                        onClick={(e) => { e.preventDefault(); setScreenshot(""); }}
                        className="absolute right-2 top-2 bg-red-500 hover:bg-red-400 text-white font-black text-[10px] px-2.5 py-1 rounded-lg uppercase"
                      >
                        Clear
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center">
                      <Upload className="w-5 h-5 text-slate-500 mb-1.5" />
                      <p className="text-xs text-slate-200 font-bold">Upload Receipt Image</p>
                      <p className="text-[10px] text-slate-500 font-semibold mt-0.5">PNG, JPG supported</p>
                    </div>
                  )}
                  <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
                </label>
              </div>

              <div className="p-3 bg-[#05070D] rounded-2xl border border-slate-800/60 flex items-center gap-3">
                <div className="w-8 h-8 rounded-xl bg-green-500/10 border border-green-500/20 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-4 h-4 text-green-500" />
                </div>
                <p className="text-[10px] text-slate-400 font-bold leading-relaxed">
                  All deposits are matched strictly against bank UTR logs. Duplicate or invalid submissions are automatically flagged.
                </p>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-400 hover:to-rose-500 active:scale-95 text-white font-black py-3.5 px-4 rounded-2xl shadow-xl transition text-xs uppercase tracking-wider disabled:opacity-60"
              >
                {loading ? "Verifying Submission..." : "Submit Deposit Proof"}
              </button>
            </form>
          </div>
        </>
      )}

      <LiveActivityTicker activities={tickerActivities} isLocked={tickerLocked} minDeposit={safeMinDeposit} />
    </div>
  );
}
