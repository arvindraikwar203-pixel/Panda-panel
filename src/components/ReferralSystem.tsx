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

  const shareText = `Join PANDA PANEL PRO institutional settlement desk using my referral link to earn 1% direct commission plus ₹200 activation bonus.`;
  const whatsappUrl = `https://api.whatsapp.com/send?text=${encodeURIComponent(`${shareText}\n\n${getInviteLink()}`)}`;
  const telegramUrl = `https://t.me/share/url?url=${encodeURIComponent(getInviteLink())}&text=${encodeURIComponent(shareText)}`;

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 bg-[#161A1E] border border-[#2B3139] p-4 rounded-xl">
        <button
          type="button"
          onClick={onBack}
          className="p-2 bg-[#0B0E11] hover:bg-[#1E2329] border border-[#2B3139] rounded-lg text-[#EAECEF] transition"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <h2 className="text-sm font-bold text-[#EAECEF] uppercase tracking-wider">AFFILIATE &amp; REFERRAL PROGRAM</h2>
          <p className="text-[11px] text-[#848E9C]">Earn 1% direct commissions and network volume rewards</p>
        </div>
      </div>

      {/* Overview */}
      <div className="bg-[#161A1E] border border-[#2B3139] rounded-xl p-5 space-y-4">
        <div className="flex justify-between items-center bg-[#0B0E11] border border-[#2B3139] p-4 rounded-xl">
          <div>
            <span className="text-[10px] uppercase font-bold text-[#848E9C] tracking-wider block">Total Referral Commissions</span>
            <span className="text-2xl font-bold text-[#0ECB81] font-mono tabular-nums block mt-1">
              ₹{safeNumber(referralIncome, 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <div className="p-2.5 bg-[#FCD535]/10 border border-[#FCD535]/30 text-[#FCD535] rounded-lg">
            <Trophy className="w-5 h-5" />
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="block text-[11px] uppercase text-[#848E9C] font-bold tracking-wider">Unique Referral Code</label>
          <div className="flex items-center gap-2 bg-[#0B0E11] border border-[#2B3139] rounded-lg p-2 pl-3.5">
            <span className="font-mono text-sm font-bold text-[#FCD535] tracking-widest uppercase select-all">
              {referralCode || "LOADING..."}
            </span>
            <button
              type="button"
              onClick={handleCopy}
              className="ml-auto bg-[#FCD535] hover:bg-[#FCD535]/90 text-[#0B0E11] text-[10px] font-bold uppercase px-3 py-1.5 rounded transition flex items-center gap-1"
            >
              {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? "Copied" : "Copy Link"}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs font-bold uppercase">
          <a
            href={whatsappUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-[#0ECB81]/10 hover:bg-[#0ECB81]/20 border border-[#0ECB81]/30 text-[#0ECB81] py-2.5 px-3 rounded-lg flex items-center justify-center gap-2 transition text-[11px]"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>WhatsApp Share</span>
          </a>
          <a
            href={telegramUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="bg-[#FCD535]/10 hover:bg-[#FCD535]/20 border border-[#FCD535]/30 text-[#FCD535] py-2.5 px-3 rounded-lg flex items-center justify-center gap-2 transition text-[11px]"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Telegram Share</span>
          </a>
        </div>
      </div>

      {/* Network Members */}
      <div className="bg-[#161A1E] border border-[#2B3139] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#2B3139] flex items-center justify-between">
          <h3 className="text-xs uppercase font-bold tracking-wider text-[#EAECEF] flex items-center gap-2">
            <Users className="w-4 h-4 text-[#FCD535]" /> Team Network ({referredUsers.length})
          </h3>
        </div>

        <div className="divide-y divide-[#2B3139] max-h-64 overflow-y-auto custom-scrollbar">
          {referredUsers.length === 0 ? (
            <p className="text-xs text-[#848E9C] text-center py-6">No referred members yet.</p>
          ) : (
            referredUsers.map((member, idx) => (
              <div
                key={idx}
                className="px-4 py-3 flex justify-between items-center text-xs hover:bg-[#1E2329] transition"
              >
                <div>
                  <div className="font-semibold text-[#EAECEF]">{safeString(member?.username, "Member")}</div>
                  <div className="text-[10px] text-[#848E9C] mt-0.5 font-mono">Joined: {formatSafeDate(member?.createdAt)}</div>
                </div>

                <span className={`text-[10px] px-2.5 py-0.5 rounded border font-bold uppercase ${
                  member?.kycStatus === "Approved"
                    ? "bg-[#0ECB81]/10 text-[#0ECB81] border-[#0ECB81]/30"
                    : member?.kycStatus === "Pending"
                    ? "bg-[#FCD535]/10 text-[#FCD535] border-[#FCD535]/30"
                    : "bg-[#0B0E11] text-[#848E9C] border-[#2B3139]"
                }`}>
                  KYC: {safeString(member?.kycStatus, "Not Submitted")}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Commission Earning Logs */}
      <div className="bg-[#161A1E] border border-[#2B3139] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#2B3139] flex items-center gap-2">
          <History className="w-4 h-4 text-[#FCD535]" />
          <h3 className="text-xs uppercase font-bold tracking-wider text-[#EAECEF]">Commission Payout Ledger</h3>
        </div>

        <div className="divide-y divide-[#2B3139]">
          {commissions.length === 0 ? (
            <p className="text-xs text-[#848E9C] text-center py-6">No commission payouts recorded yet.</p>
          ) : (
            commissions.map((tx, idx) => (
              <div
                key={tx?.id || `comm-${idx}`}
                className="px-4 py-3 flex justify-between items-center text-xs hover:bg-[#1E2329] transition"
              >
                <div>
                  <div className="font-bold font-mono text-[#0ECB81] tabular-nums">
                    +₹{safeNumber(tx?.amount, 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                  <div className="text-[10px] text-[#848E9C] mt-0.5 font-mono">Cleared: {formatSafeDate(tx?.createdAt)}</div>
                </div>

                <span className="text-[10px] font-mono text-[#0ECB81] font-bold uppercase bg-[#0ECB81]/10 border border-[#0ECB81]/30 px-2 py-0.5 rounded">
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
