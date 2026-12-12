import { apiFetch } from "../lib/api";
import React, { useState, useEffect } from "react";
import { ArrowLeft, Users, Share2, Copy, Trophy, History, Check, ExternalLink } from "lucide-react";
import { Transaction } from "../types";
import { formatSafeDate, safeNumber, safeString } from "../lib/safeFormat";

interface ReferralSystemProps {
  onBack: () => void;
  token: string;
}

interface ReferredUser {
  username: string;
  kycStatus: string;
  createdAt: string;
}

export default function ReferralSystem({ onBack, token }: ReferralSystemProps) {
  const [referralCode, setReferralCode] = useState("");
  const [referredUsers, setReferredUsers] = useState<ReferredUser[]>([]);
  const [commissions, setCommissions] = useState<Transaction[]>([]);
  const [referralIncome, setReferralIncome] = useState(0);
  const [copied, setCopied] = useState(false);

  const fetchReferralDetails = async () => {
    try {
      const response = await apiFetch("/api/referrals", {
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (!response.ok) return;
      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) return;
      const data = await response.json();
      if (data) {
        setReferralCode(safeString(data.referralCode, ""));
        setReferredUsers(Array.isArray(data.referredUsers) ? data.referredUsers.filter(Boolean) : []);
        setCommissions(Array.isArray(data.commissions) ? data.commissions.filter(Boolean) : []);
        setReferralIncome(safeNumber(data.referralIncome, 0));
      }
    } catch (err) {
      console.error("Error loading referral details", err);
    }
  };

  useEffect(() => {
    fetchReferralDetails();
  }, []);

  const getInviteLink = () => `${window.location.origin}/?ref=${referralCode}`;

  const handleCopy = () => {
    navigator.clipboard?.writeText(getInviteLink()).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const shareText = `Join PANDA PANEL™ using my referral link to earn 1% direct commission plus ₹200 activation bonus.`;
  const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(`${shareText}\n\n${getInviteLink()}`)}`;
  const telegramUrl = `https://t.me/share/url?url=${encodeURIComponent(getInviteLink())}&text=${encodeURIComponent(shareText)}`;

  return (
    <div className="space-y-5">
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
          <h2 className="text-sm font-black text-slate-100 uppercase tracking-wide">AFFILIATE &amp; REFERRAL PROGRAM</h2>
          <p className="text-[10px] text-slate-400 font-bold uppercase">Earn 1% direct commissions and network rewards</p>
        </div>
      </div>

      {/* Overview */}
      <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] p-5 shadow-xl space-y-4">
        <div className="flex justify-between items-center bg-[#05070D] border border-slate-800/60 p-4 rounded-2xl">
          <div>
            <span className="text-[9px] uppercase font-black text-slate-500 tracking-wider block">Total Referral Commissions</span>
            <span className="text-2xl font-black text-green-400 font-mono tabular-nums block mt-1">
              ₹{safeNumber(referralIncome, 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="p-2.5 bg-red-500/10 border border-red-500/20 text-red-500 rounded-xl">
            <Trophy className="w-5 h-5" />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[10px] uppercase text-slate-400 font-black tracking-wider">Unique Referral Code</label>
          <div className="flex items-center gap-2 bg-[#05070D] border border-slate-800/60 rounded-2xl p-2 pl-4">
            <span className="font-mono text-sm font-black text-red-500 tracking-widest uppercase select-all">
              {referralCode || "LOADING..."}
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="ml-auto bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-400 hover:to-rose-500 text-white text-[10px] font-black uppercase tracking-wider px-3.5 py-2 rounded-xl transition flex items-center gap-1.5 active:scale-95"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? "Copied" : "Copy Link"}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs font-black uppercase">
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-green-500/10 hover:bg-green-500/20 border border-green-500/20 text-green-400 py-3 px-3 rounded-2xl flex items-center justify-center gap-2 transition text-[10px] tracking-wider"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>WhatsApp Share</span>
          </a>
          <a
            href={telegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-red-500/10 hover:bg-red-500/20 border border-red-500/20 text-red-400 py-3 px-3 rounded-2xl flex items-center justify-center gap-2 transition text-[10px] tracking-wider"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Telegram Share</span>
          </a>
        </div>
      </div>

      {/* Network Members */}
      <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] shadow-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800/60 flex items-center justify-between">
          <h3 className="text-[11px] uppercase font-black tracking-widest text-slate-100 flex items-center gap-2">
            <Users className="w-4 h-4 text-red-500" /> Team Network ({referredUsers.length})
          </h3>
        </div>

        <div className="divide-y divide-slate-800/50 max-h-64 overflow-y-auto custom-scrollbar">
          {referredUsers.length === 0 ? (
            <p className="text-xs text-slate-500 font-bold text-center py-6">No referred members yet.</p>
          ) : (
            referredUsers.map((member, idx) => (
              <div
                key={idx}
                className="px-5 py-3.5 flex justify-between items-center text-xs hover:bg-[#05070D]/50 transition"
              >
                <div>
                  <div className="font-bold text-slate-100">{safeString(member?.username, "Member")}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5 font-mono">Joined: {formatSafeDate(member?.createdAt)}</div>
                </div>

                <span className={`text-[9px] px-2.5 py-0.5 rounded-full border font-black uppercase tracking-wider ${
                  member?.kycStatus === "Approved"
                    ? "bg-green-500/10 text-green-400 border-green-500/20"
                    : member?.kycStatus === "Pending"
                    ? "bg-red-500/10 text-red-400 border-red-500/20"
                    : "bg-[#05070D] text-slate-400 border-slate-800"
                }`}>
                  KYC: {safeString(member?.kycStatus, "Not Submitted")}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Commission Earning Logs */}
      <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] shadow-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800/60 flex items-center gap-2">
          <History className="w-4 h-4 text-red-500" />
          <h3 className="text-[11px] uppercase font-black tracking-widest text-slate-100">Commission Payout Ledger</h3>
        </div>

        <div className="divide-y divide-slate-800/50">
          {commissions.length === 0 ? (
            <p className="text-xs text-slate-500 font-bold text-center py-6">No commission payouts recorded yet.</p>
          ) : (
            commissions.map((tx, idx) => (
              <div
                key={tx?.id || `comm-${idx}`}
                className="px-5 py-3.5 flex justify-between items-center text-xs hover:bg-[#05070D]/50 transition"
              >
                <div>
                  <div className="font-black font-mono text-green-400 tabular-nums">
                    +₹{safeNumber(tx?.amount, 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5 font-mono">Cleared: {formatSafeDate(tx?.createdAt)}</div>
                </div>

                <span className="text-[9px] font-mono text-green-400 font-black uppercase bg-green-500/10 border border-green-500/20 px-2.5 py-0.5 rounded-full">
                  1% + Bonus
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
