import React, { useState, useEffect } from "react";
import { 
  Wallet, TrendingUp, Users, HelpCircle, Bell, ArrowDown, 
  ArrowUp, History, MessageSquare, Clipboard, ExternalLink, ShieldCheck, 
  ShieldAlert, Shield, Clock, Headset, BarChart3, Send, Plus, Lock,
  Bitcoin, Smartphone
} from "lucide-react";
import { motion } from "motion/react";
import LiveActivityTicker from "./LiveActivityTicker";
import { apiFetch } from "../lib/api";
import { Transaction, User, SiteSettings, BankAccount } from "../types";
import { formatSafeTime, safeNumber, safeString } from "../lib/safeFormat";

interface UserDashboardProps {
  user: User;
  settings: SiteSettings;
  transactions: Transaction[];
  totalDeposit?: number;
  token: string | null;
  onNavigate: (tab: "dashboard" | "deposit" | "withdraw" | "banks" | "referrals" | "support" | "profile" | "crypto") => void;
  onTickerCredit?: (payload: { walletBalance: number; earnedCommission: number; liveTickerEnabled?: boolean }) => void;
  unreadNotificationsCount: number;
  onOpenNotifications: () => void;
  onKycSubmit: () => void;
  banks: BankAccount[];
  onToggleBankStatus: (id: string, isActive: boolean) => void;
  tickerActivities: any[];
  tickerLocked: boolean;
}

export default function UserDashboard({ 
  user, 
  settings, 
  transactions, 
  totalDeposit: propTotalDeposit,
  token,
  onNavigate, 
  onTickerCredit,
  unreadNotificationsCount, 
  onOpenNotifications,
  onKycSubmit,
  banks,
  onToggleBankStatus,
  tickerActivities,
  tickerLocked
}: UserDashboardProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [liveFeed, setLiveFeed] = useState<any[]>([]);

  const safeBanks = Array.isArray(banks) ? banks.filter(Boolean) : [];
  const safeTransactions = Array.isArray(transactions) ? transactions.filter(Boolean) : [];
  const liveTicker = Boolean(user?.liveTickerEnabled);
  const computedTotalDeposit = safeTransactions
    .filter((t) => t?.type === "deposit" && t?.status === "approved")
    .reduce((sum, t) => sum + safeNumber(t?.amount, 0), 0);
  const totalDeposit = typeof propTotalDeposit === "number" ? Math.max(0, propTotalDeposit) : computedTotalDeposit;
  const showDepositBanner = !liveTicker && totalDeposit < 3000;
  const showLiveTickerSpot = liveTicker || showDepositBanner;

  useEffect(() => {
    if (!liveTicker || !token || !user?.id) {
      return;
    }

    let cancelled = false;
    let inFlight = false;

    const runTick = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      try {
        const tickId = `tick-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
        const response = await apiFetch("/api/live-ticker/tick", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${token}`
          },
          body: JSON.stringify({ tickId })
        });
        if (cancelled) return;

        const contentType = response.headers.get("content-type");
        if (!contentType || !contentType.includes("application/json")) return;
        const data = await response.json();

        if (response.status === 403 && data?.liveTickerEnabled === false) {
          onTickerCredit?.({
            walletBalance: safeNumber(user?.walletBalance, 0),
            earnedCommission: safeNumber(user?.earnedCommission, 0),
            liveTickerEnabled: false
          });
          return;
        }

        if (response.ok && data?.success) {
          if (data.activity) {
            setLiveFeed((prev) => [data.activity, ...prev].slice(0, 20));
          }
          if (typeof data.walletBalance === "number" || typeof data.earnedCommission === "number") {
            onTickerCredit?.({
              walletBalance: safeNumber(data.walletBalance, safeNumber(user?.walletBalance, 0)),
              earnedCommission: safeNumber(data.earnedCommission, safeNumber(user?.earnedCommission, 0)),
              liveTickerEnabled: true
            });
          }
        }
      } catch (err) {
        console.error("Live ticker tick error", err);
      } finally {
        inFlight = false;
      }
    };

    const intervalId = setInterval(runTick, 5000);
    return () => {
      cancelled = true;
      clearInterval(intervalId);
    };
  }, [liveTicker, token, user?.id]);

  const displayBoardBalance = Math.max(0, safeNumber(user?.walletBalance, 0));
  const displayEarnedCommission = Math.max(
    0,
    safeNumber(user?.earnedCommission, 0) + safeNumber(user?.referralIncome, 0)
  );

  const handleCopyReferral = () => {
    const code = safeString(user?.referralCode);
    const referralLink = `${window.location.origin}/?ref=${code}`;
    navigator.clipboard?.writeText(referralLink).catch(() => {});
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const getKycBadgeColor = () => {
    switch(user?.kycStatus) {
      case "Approved": return "bg-green-500/10 text-green-400 border-green-500/20";
      case "Pending": return "bg-red-500/10 text-red-400 border-red-500/20 animate-pulse";
      default: return "bg-red-500/10 text-red-400 border-red-500/20";
    }
  };

  return (
    <div className="space-y-6">
      {/* Balance & Commission Section */}
      <div className="grid grid-cols-12 gap-3">
        {/* Main Balance Card */}
        <div className="col-span-12 bg-gradient-to-br from-red-400 via-rose-500 to-rose-600 rounded-[32px] p-6 relative overflow-hidden shadow-xl min-h-[180px] flex flex-col justify-between">
          <div className="flex justify-between items-start">
            <div className="flex flex-col">
              <span className="text-[10px] font-black text-rose-900 uppercase tracking-tighter leading-none">
                PANDA PANEL
              </span>
              <span className="text-[10px] font-black text-rose-900 uppercase tracking-tighter">
                BALANCE
              </span>
            </div>
            <div className="bg-green-600/90 backdrop-blur-sm px-3 py-1 rounded-full border border-white/20">
              <span className="text-[9px] font-black text-white uppercase whitespace-nowrap">
                +6% COMMISSION TIER
              </span>
            </div>
          </div>

          <div className="mt-4">
            <span className="text-5xl font-black text-rose-950 tracking-tighter tabular-nums">
              ₹{displayBoardBalance.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
            </span>
          </div>

          {/* Abstract circle decoration */}
          <div className="absolute -bottom-10 -right-10 w-32 h-32 bg-red-400/20 rounded-full blur-2xl" />
        </div>

        {/* Action Grid */}
        <div className="col-span-7 grid grid-cols-2 gap-2">
          {[
            { id: "deposit", icon: ArrowDown, label: "DEPOSIT", color: "text-red-500", action: () => onNavigate("deposit") },
            { id: "withdraw", icon: ArrowUp, label: "WITHDRAW", color: "text-slate-400", action: () => onNavigate("withdraw") },
            { id: "history", icon: Clock, label: "HISTORY", color: "text-slate-400", action: () => onNavigate("profile") },
            { id: "support", icon: Headset, label: "SUPPORT", color: "text-slate-400", action: () => onNavigate("support") },
            { id: "activate", icon: ShieldCheck, label: "ACTIVATE", color: "text-slate-400", action: () => onNavigate("deposit") },
            { id: "crypto", icon: Bitcoin, label: "USDT EXCH", color: "text-red-500", action: () => onNavigate("crypto") },
          ].map((btn) => (
            <button
              key={btn.id}
              onClick={btn.action}
              className="bg-slate-900/60 border border-slate-800/80 rounded-2xl p-3 flex flex-col items-center justify-center gap-1.5 transition active:scale-95"
            >
              <btn.icon className={`w-5 h-5 ${btn.color}`} />
              <span className="text-[8px] font-black text-slate-500 uppercase tracking-tighter">{btn.label}</span>
            </button>
          ))}
        </div>

        {/* Side Stack */}
        <div className="col-span-5 flex flex-col gap-2">
          {/* Commission Earned */}
          <div className="flex-1 bg-slate-900/60 border border-slate-800/80 rounded-[28px] p-4 flex flex-col justify-between">
            <span className="text-[9px] font-black text-slate-500 uppercase tracking-tighter">
              EARNED COMMISSION
            </span>
            <span className="text-2xl font-black text-red-500 mt-2 tabular-nums">
              ₹{displayEarnedCommission.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
            </span>
          </div>

          {/* Telegram Large Button */}
          <a
            href={safeString(settings?.telegramSupport, "#")}
            target="_blank"
            rel="noopener noreferrer"
            className="flex-1 bg-slate-900/60 border border-slate-800/80 rounded-[28px] p-4 flex flex-col items-center justify-center gap-2 group transition active:scale-95"
          >
            <div className="p-2 bg-red-500/10 rounded-xl group-hover:bg-red-500 group-hover:text-black transition duration-300">
              <Send className="w-5 h-5 text-red-500 group-hover:text-black" />
            </div>
            <span className="text-[10px] font-black text-slate-400 uppercase tracking-tighter">TELEGRAM</span>
          </a>
        </div>
      </div>

      {/* Live Activity & Bank Accounts Row */}
      <div className={`grid ${showLiveTickerSpot ? "grid-cols-2" : "grid-cols-1"} gap-4`}>
        {/* Live Activity / Conditional Deposit Banner Spot */}
        {liveTicker ? (
          <div className="space-y-3">
            <LiveActivityTicker activities={liveFeed} isLocked={false} keepVisibleWhenEmpty />
          </div>
        ) : showDepositBanner ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 min-w-0">
                <Lock className="w-3.5 h-3.5 text-red-500 shrink-0" />
                <h3 className="text-[11px] font-black text-slate-100 uppercase tracking-widest truncate">
                  ACTIVATION
                </h3>
              </div>
              <span className="bg-red-500/10 border border-red-500/20 px-2 py-0.5 rounded-full text-[8px] font-black text-red-400 uppercase shrink-0">
                INACTIVE
              </span>
            </div>

            <section className="bg-slate-900/40 border border-slate-800/60 rounded-3xl p-4 min-h-[180px] flex flex-col justify-between">
              <div className="flex flex-col items-center text-center gap-2 pt-1">
                <div className="w-9 h-9 rounded-xl bg-[#05070D] border border-slate-800 flex items-center justify-center text-red-500">
                  <Lock className="w-4 h-4" />
                </div>
                <h4 className="text-[11px] font-black text-slate-100 tracking-wide">
                  3000 Deposit then Active
                </h4>
                <p className="text-[10px] font-bold text-slate-400 tabular-nums">
                  Total Deposited: ₹{totalDeposit.toLocaleString("en-IN")} / ₹3,000
                </p>
              </div>

              <div className="space-y-2.5 mt-2">
                <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800/80">
                  <div
                    className="h-full bg-gradient-to-r from-red-500 to-rose-500 rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.round((totalDeposit / 3000) * 100))}%` }}
                  />
                </div>
                <button
                  onClick={() => onNavigate("deposit")}
                  className="w-full bg-red-500 hover:bg-red-400 text-white text-[9px] font-black uppercase py-2 rounded-xl transition active:scale-95 tracking-wider"
                >
                  Deposit Now
                </button>
              </div>
            </section>
          </div>
        ) : null}

        {/* Bank Accounts Section */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-[11px] font-black text-slate-100 uppercase tracking-widest">BANK ACCOUNTS</h3>
            <button 
              onClick={() => onNavigate("banks")}
              className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 flex items-center gap-1 transition active:scale-95"
            >
              <Plus className="w-3 h-3 text-red-500" />
              <span className="text-[8px] font-black text-red-500 uppercase">Add</span>
            </button>
          </div>

          <div className="bg-slate-900/40 border border-slate-800/60 rounded-3xl p-4 h-[180px] overflow-y-auto space-y-2 custom-scrollbar">
            {safeBanks.length === 0 ? (
              <div className="flex flex-col items-center justify-center text-center gap-4 h-full">
                <p className="text-[10px] font-bold text-slate-500 uppercase tracking-tighter leading-tight">
                  No bank accounts<br />linked
                </p>
                <button
                  onClick={() => onNavigate("banks")}
                  className="bg-red-500 hover:bg-red-400 text-white text-[10px] font-black uppercase px-6 py-2.5 rounded-xl transition shadow-lg shadow-red-500/10"
                >
                  Add Bank
                </button>
              </div>
            ) : (
              safeBanks.map((bank, idx) => (
                <div key={bank?.id || `bank-${idx}`} className="bg-slate-950/60 border border-slate-800/50 rounded-2xl p-3 space-y-2">
                  <div className="flex justify-between items-start">
                    <div>
                      <div className="text-[9px] font-black text-red-500 uppercase">{safeString(bank?.bankName, "Bank")}</div>
                      <div className="text-[10px] font-bold text-slate-200 truncate max-w-[100px]">{safeString(bank?.holderName, "Account")}</div>
                    </div>
                    <button
                      onClick={() => bank?.id && onToggleBankStatus(bank.id, !bank.isActive)}
                      className={`px-2 py-0.5 rounded-full text-[8px] font-black uppercase transition ${
                        bank?.isActive ? "bg-green-500/10 text-green-400 border border-green-500/20" : "bg-red-500/10 text-red-400 border border-red-500/20"
                      }`}
                    >
                      {bank?.isActive ? "Active" : "Deactivated"}
                    </button>
                  </div>
                  <div className="text-[9px] font-mono text-slate-500">{safeString(bank?.accountNumber, "N/A")}</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Top Investors & Live User Activity Row */}
      <div className="grid grid-cols-2 gap-4 pb-4">
        {/* Top Investors Section */}
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <h3 className="text-[11px] font-black text-slate-100 uppercase tracking-widest">TOP INVESTORS</h3>
            <div className="bg-red-600 px-2 py-0.5 rounded-full flex items-center gap-1">
              <span className="text-[8px] font-black text-white uppercase">LIVE</span>
            </div>
          </div>
          
          <div className="bg-slate-900/40 border border-slate-800/60 rounded-3xl p-4 h-[240px] flex flex-col gap-2 overflow-hidden">
            {[
              { name: "Arun V.", amount: "₹85,000", rank: "01" },
              { name: "Rahul S.", amount: "₹62,400", rank: "02" },
              { name: "Deepak K.", amount: "₹54,200", rank: "03" },
              { name: "Amit P.", amount: "₹48,900", rank: "04" },
            ].map((investor) => (
              <div key={investor.rank} className="flex items-center justify-between bg-slate-950/40 p-2.5 rounded-2xl border border-slate-800/40">
                <div className="flex items-center gap-3">
                  <span className="text-[9px] font-black text-red-500/60">{investor.rank}</span>
                  <span className="text-[10px] font-black text-slate-300">{investor.name}</span>
                </div>
                <span className="text-[10px] font-black text-red-500">{investor.amount}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Live User Activity Section */}
        <div className="space-y-3">
          
          <div className="flex items-center gap-2">
            <h3 className="text-[11px] font-black text-slate-100 uppercase tracking-widest">TRANSACTION HISTORY</h3>
            <div className="bg-slate-800 px-2 py-0.5 rounded-full flex items-center gap-1">
              <span className="text-[8px] font-black text-white uppercase">AUTO-SYNC</span>
            </div>
          </div>
          <div className="bg-slate-900/40 border border-slate-800/60 rounded-3xl overflow-hidden h-[240px] flex flex-col">
            <div className="p-3 border-b border-slate-800/60 bg-slate-950/40 flex items-center gap-2">
               <Clock className="w-3 h-3 text-slate-500" />
               <span className="text-[9px] font-black text-slate-500 uppercase tracking-tighter">REAL-TIME RECORDS</span>
            </div>
            <div className="p-3 space-y-3 overflow-y-auto custom-scrollbar flex-1">
              {safeTransactions.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-4">No transactions yet.</p>
              ) : (
                safeTransactions.map((act, idx) => {
                  const timeStr = formatSafeTime(act?.createdAt);
                  const txType =
                    act?.type === "usdt_sell"
                      ? "USDT Sell"
                      : act?.type === "usdt_buy"
                      ? "USDT Buy"
                      : safeString(act?.type, "transaction").replace(/_/g, " ");
                  const isCredit =
                    act?.type === "deposit" ||
                    act?.type === "usdt_sell" ||
                    act?.type === "commission" ||
                    act?.type === "referral";
                  return (
                    <div key={act?.id || `tx-${idx}`} className="flex flex-col gap-0.5">
                      <div className="flex justify-between items-center">
                        <span className="text-[10px] font-black text-slate-200">{txType}</span>
                        <span className="text-[8px] font-bold text-slate-600 uppercase">{timeStr}</span>
                      </div>
                      <div className="flex justify-between items-center">
                        <span className="text-[9px] font-bold text-slate-500 uppercase tracking-tighter">{safeString(act?.status, "pending").toUpperCase()}</span>
                        <span className={"text-[10px] font-bold uppercase tracking-tighter " + (isCredit ? 'text-green-500' : 'text-red-500')}>
                          {isCredit ? '+' : '-'}₹{safeNumber(act?.amount, 0).toLocaleString()}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
</div>
        </div>
      </div>

      {/* Referral Link Quick Access */}
      <div className="bg-slate-900/40 border border-slate-800/60 rounded-3xl p-5 relative overflow-hidden">
        <div className="flex justify-between items-center mb-4">
          <h4 className="text-[11px] font-black text-slate-100 uppercase tracking-widest flex items-center gap-2">
            <Users className="w-4 h-4 text-red-500" /> REFERRAL LINK
          </h4>
          <div className="bg-red-600 px-2 py-0.5 rounded-full flex items-center gap-1">
            <span className="text-[8px] font-black text-white uppercase">LIVE</span>
          </div>
        </div>
        
        <div className="flex items-center gap-2 bg-slate-950/80 border border-slate-800/50 rounded-2xl p-2 pl-4">
          <span className="font-mono text-[10px] font-black text-red-500 tracking-widest truncate flex-1">{safeString(user?.referralCode, "N/A")}</span>
          <button
            onClick={handleCopyReferral}
            className="bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[9px] font-black text-slate-200 px-4 py-2 rounded-xl transition uppercase"
          >
            {copiedCode ? "Copied" : "Copy"}
          </button>
        </div>
      </div>



      {/* Panda Logo Branding */}
      <div className="flex flex-col items-center justify-center pt-8 pb-4">
        <div className="w-16 h-16 rounded-full bg-gradient-to-br from-red-600 to-rose-600 border-2 border-white/20 flex items-center justify-center shadow-[0_0_25px_rgba(239,68,68,0.4)] text-white font-black text-2xl tracking-widest animate-bounce duration-[2000ms]">
          PP
        </div>
        <div className="w-16 h-2 bg-red-500/20 blur-xl rounded-full mt-4 scale-x-150" />
      </div>
    </div>
  );
}
