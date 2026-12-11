import { apiFetch } from "../lib/api";
import React, { useState } from "react";
import {
  ArrowLeft, Copy, Upload, ShieldCheck, CheckCircle2, Lock, AlertCircle, Check
} from "lucide-react";
import { SiteSettings } from "../types";
import LiveActivityTicker from "./LiveActivityTicker";
import { safeNumber, safeString } from "../lib/safeFormat";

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

  const safeMinDeposit = safeNumber(settings?.minDeposit, 2000);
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
    <div className="space-y-4">
      {/* Header */}
      <div className="flex items-center gap-3 bg-[#161A1E] border border-[#2B3139] p-4 rounded-xl">
        <button
          type="button"
          onClick={onBack}
          className="p-2 bg-[#0B0E11] hover:bg-[#1E2329] border border-[#2B3139] rounded-lg text-[#EAECEF] transition"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <h2 className="text-sm font-bold text-[#EAECEF] uppercase tracking-wider">INR DEPOSIT GATEWAY</h2>
          <p className="text-[11px] text-[#848E9C]">Institutional UPI Funding &amp; Activation Desk</p>
        </div>
      </div>

      {settings?.depositEnabled === false ? (
        <div className="bg-[#161A1E] border border-[#F6465D]/30 p-8 rounded-xl flex flex-col items-center justify-center text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-[#F6465D]/10 border border-[#F6465D]/30 flex items-center justify-center">
            <Lock className="w-5 h-5 text-[#F6465D]" />
          </div>
          <div>
            <h3 className="font-bold text-xs uppercase tracking-wider text-[#EAECEF]">Deposits Temporarily Suspended</h3>
            <p className="text-xs text-[#848E9C] mt-1.5 max-w-sm leading-relaxed">
              New deposits are temporarily paused during gateway maintenance. Contact Telegram Support for status updates.
            </p>
          </div>
        </div>
      ) : (
        <>
          {error && (
            <div className="p-3.5 bg-[#F6465D]/10 border border-[#F6465D]/30 rounded-xl text-[#F6465D] text-xs font-medium flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {success && (
            <div className="p-4 bg-[#0ECB81]/10 border border-[#0ECB81]/30 rounded-xl text-[#EAECEF] text-xs flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 text-[#0ECB81] shrink-0 mt-0.5" />
              <div>
                <span className="font-bold uppercase tracking-wider block text-[#0ECB81]">Submission Registered</span>
                <p className="mt-1 leading-relaxed text-[#848E9C]">{success}</p>
              </div>
            </div>
          )}

          <div className="bg-[#161A1E] border border-[#2B3139] rounded-xl p-5 space-y-5">
            <div>
              <label className="block text-[11px] uppercase text-[#848E9C] font-bold tracking-wider mb-1.5">
                Deposit Amount (Fixed Activation)
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-3 text-[#FCD535] font-bold text-base">₹</span>
                <input
                  type="number"
                  readOnly
                  value={safeMinDeposit}
                  className="w-full bg-[#0B0E11] border border-[#2B3139] rounded-lg pl-8 pr-4 py-2.5 text-lg font-bold text-[#EAECEF] outline-none font-mono tabular-nums cursor-not-allowed"
                />
              </div>
              <p className="text-[11px] text-[#848E9C] mt-1.5">Fixed activation ledger deposit. Zero processing fees.</p>
            </div>

            <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] uppercase font-bold text-[#FCD535] tracking-wider">Official UPI Receiver</span>
                <span className="text-[10px] font-bold uppercase text-[#0ECB81]">Verified Channel</span>
              </div>
              <p className="text-xs text-[#848E9C] leading-relaxed">
                Transfer <span className="font-mono font-bold text-[#EAECEF] tabular-nums">₹{safeMinDeposit.toLocaleString("en-IN")}</span> to the verified UPI ID below via GPay, PhonePe, or Paytm.
              </p>
              <div className="flex items-center justify-between bg-[#161A1E] border border-[#2B3139] rounded-lg px-3.5 py-2.5">
                <span className="font-mono text-xs font-bold text-[#EAECEF] select-all truncate pr-2">{safeUpiId}</span>
                <button
                  type="button"
                  onClick={() => handleCopy(settings?.upiId || "", "upi")}
                  className="text-[11px] bg-[#FCD535] hover:bg-[#FCD535]/90 text-[#0B0E11] font-bold px-2.5 py-1 rounded flex items-center gap-1 uppercase shrink-0"
                >
                  {copiedText === "upi" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  <span>{copiedText === "upi" ? "Copied" : "Copy"}</span>
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4 pt-4 border-t border-[#2B3139]">
              <div>
                <label className="block text-[11px] uppercase text-[#848E9C] font-bold tracking-wider mb-1.5">
                  12-Digit UTR / Transaction Reference *
                </label>
                <input
                  type="text"
                  required
                  value={utr}
                  onChange={(e) => setUtr(e.target.value.replace(/[^a-zA-Z0-9]/g, ""))}
                  placeholder="e.g. 123456789012"
                  className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#FCD535] rounded-lg px-3.5 py-2.5 text-[#EAECEF] font-mono outline-none transition text-sm"
                />
              </div>

              <div>
                <label className="block text-[11px] uppercase text-[#848E9C] font-bold tracking-wider mb-1.5">
                  Payment Receipt Attachment (Optional)
                </label>
                <label className="flex flex-col items-center justify-center w-full h-28 border border-dashed border-[#2B3139] hover:border-[#FCD535]/50 rounded-xl cursor-pointer bg-[#0B0E11] transition relative overflow-hidden">
                  {screenshot ? (
                    <div className="absolute inset-0 flex items-center justify-center bg-[#0B0E11]">
                      <img src={screenshot} alt="Screenshot proof" className="h-full w-auto object-contain p-2" />
                      <button
                        type="button"
                        onClick={(e) => { e.preventDefault(); setScreenshot(""); }}
                        className="absolute right-2 top-2 bg-[#F6465D] text-white font-bold text-[10px] px-2.5 py-1 rounded uppercase"
                      >
                        Clear
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center">
                      <Upload className="w-5 h-5 text-[#848E9C] mb-1.5" />
                      <p className="text-xs text-[#EAECEF] font-semibold">Upload Receipt Image</p>
                      <p className="text-[10px] text-[#848E9C] mt-0.5">PNG, JPG supported</p>
                    </div>
                  )}
                  <input type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
                </label>
              </div>

              <div className="p-3 bg-[#0B0E11] rounded-lg border border-[#2B3139] flex items-center gap-3">
                <ShieldCheck className="w-4 h-4 text-[#0ECB81] shrink-0" />
                <p className="text-[11px] text-[#848E9C] leading-relaxed">
                  All deposits are matched strictly against bank UTR logs. Duplicate or invalid submissions are automatically flagged.
                </p>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-[#FCD535] hover:bg-[#FCD535]/90 text-[#0B0E11] font-bold py-3 px-4 rounded-lg transition text-xs uppercase tracking-wider disabled:opacity-60"
              >
                {loading ? "Verifying Submission..." : "Submit Deposit Proof"}
              </button>
            </form>
          </div>
        </>
      )}

      <LiveActivityTicker activities={tickerActivities} isLocked={tickerLocked} />
    </div>
  );
}
