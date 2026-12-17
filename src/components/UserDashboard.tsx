import React, { useState } from "react";
import { 
  Wallet, TrendingUp, Users, HelpCircle, Bell, ArrowDown, 
  ArrowUp, History, MessageSquare, Clipboard, ExternalLink, ShieldCheck, 
  ShieldAlert, Shield, Clock, Headset, BarChart3, Send, Plus, Lock,
  Bitcoin, Smartphone, Landmark, Eye, EyeOff, ChevronRight
} from "lucide-react";
import { motion } from "motion/react";
import LiveActivityTicker from "./LiveActivityTicker";
import { Transaction, User, SiteSettings, BankAccount } from "../types";
import { isSafeHttpUrl, LIVE_TICKER_TARGET, resolveMinDeposit, safeNumber, safeString } from "../lib/safeFormat";

interface UserDashboardProps {
  user: User;
  settings: SiteSettings;
  transactions: Transaction[];
  totalDeposit?: number;
  onNavigate: (tab: "dashboard" | "deposit" | "withdraw" | "banks" | "referrals" | "support" | "profile" | "crypto") => void;
  unreadNotificationsCount: number;
  onOpenNotifications: () => void;
  onKycSubmit: () => void;
  banks: BankAccount[];
  tickerActivities: any[];
  tickerLocked: boolean;
}

export default function UserDashboard({ 
  user, 
  settings, 
  transactions, 
  totalDeposit: propTotalDeposit,
  onNavigate, 
  banks,
  tickerActivities,
  tickerLocked
}: UserDashboardProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [showAccountNumber, setShowAccountNumber] = useState(false);

  const safeBanks = Array.isArray(banks) ? banks.filter(Boolean) : [];
  const primaryBank = safeBanks.find((b) => Boolean(b?.isActive)) || safeBanks[0] || null;
  const safeTransactions = Array.isArray(transactions) ? transactions.filter(Boolean) : [];
  const liveTicker = Boolean(settings?.liveActivityEnabled) || Boolean(user?.liveTickerEnabled);
  const computedTotalDeposit = safeTransactions
    .filter((t) => t?.type === "deposit" && t?.status === "approved")
    .reduce((sum, t) => sum + safeNumber(t?.amount, 0), 0);
  const totalDeposit = typeof propTotalDeposit === "number" ? Math.max(0, propTotalDeposit) : computedTotalDeposit;
  const minDeposit = resolveMinDeposit(settings);
  const showDepositBanner = !liveTicker && totalDeposit < minDeposit;
  const showLiveTickerSpot = liveTicker || showDepositBanner;

  const formatMaskedAccount = (rawValue: unknown): string => {
    const clean = safeString(rawValue).trim();
    if (!clean) return "N/A";
    if (clean.includes("@")) {
      const [handle, domain] = clean.split("@");
      if (!domain) return clean;
      if (handle.length <= 2) return `${"•".repeat(handle.length)}@${domain}`;
      return `${handle.slice(0, 2)}${"•".repeat(Math.min(6, handle.length - 2))}@${domain}`;
    }
    const compact = clean.replace(/\s+/g, "");
    if (compact.length <= 4) return "•".repeat(compact.length);
    const groups = compact.length > 12 ? "•••• •••• ••••" : "•••• ••••";
    return `${groups} ${compact.slice(-4)}`;
  };

  // Daily persisted earned commission & ₹5,00,000 live ticker volume (auto-reset to 0 at 12:00 AM IST)
  const displayEarnedCommission = Math.max(0, safeNumber(user?.earnedCommission, 0));
  const referralIncome = Math.max(0, safeNumber(user?.referralIncome, 0));
  const liveTickerVolume = Math.max(0, Math.min(LIVE_TICKER_TARGET, safeNumber(user?.liveTickerVolume, 0)));
  const progressPercent = Math.min(100, (liveTickerVolume / LIVE_TICKER_TARGET) * 100);
  const isTickerRunning = liveTicker && !tickerLocked;
  const isTargetReached = liveTickerVolume >= LIVE_TICKER_TARGET;
  const rawTelegramUrl = safeString(settings?.telegramSupport).trim();
  const safeTelegramUrl = isSafeHttpUrl(rawTelegramUrl) ? rawTelegramUrl : "";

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
      {/* Primary Bank Account & Commission Section */}
      <div className="grid grid-cols-12 gap-3">
        {/* Primary Bank Account Card */}
        <section
          aria-label="Primary Bank Account"
          className="col-span-12 bg-gradient-to-br from-[#131B2F] via-[#0D1425] to-[#1C0A11] border border-red-500/25 rounded-[32px] p-5 relative overflow-hidden shadow-xl min-h-[188px] flex flex-col justify-between gap-4"
        >
          {/* Subtle ambient glow */}
          <div className="pointer-events-none absolute -top-12 -right-12 w-36 h-36 bg-red-500/15 rounded-full blur-2xl" />

          {primaryBank ? (
            <>
              <div className="relative flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-red-600/25 to-rose-600/10 border border-red-500/30 flex items-center justify-center shrink-0">
                    <Landmark className="w-5 h-5 text-red-400" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[9px] font-black text-red-400 uppercase tracking-widest block leading-none">
                      {primaryBank.isActive ? "Primary Bank Account" : "Linked Bank Account"}
                    </span>
                    <h2 className="text-base font-black text-slate-100 tracking-tight truncate mt-1">
                      {safeString(primaryBank.bankName, "Bank Account").trim() || "Bank Account"}
                    </h2>
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-[8px] font-black uppercase tracking-wider border shrink-0 ${
                    primaryBank.isActive
                      ? "bg-green-500/10 text-green-400 border-green-500/25"
                      : "bg-red-500/10 text-red-400 border-red-500/25"
                  }`}
                >
                  {primaryBank.isActive ? "Active" : "Inactive"}
                </span>
              </div>

              <div className="relative space-y-3">
                <div className="bg-black/45 border border-slate-800/80 rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[8px] font-black text-slate-500 uppercase tracking-widest block">
                      {safeString(primaryBank.accountNumber).includes("@") ? "UPI / Account ID" : "Account Number"}
                    </span>
                    <div className="text-sm font-mono font-black text-slate-100 tracking-wider tabular-nums truncate mt-0.5">
                      {showAccountNumber
                        ? safeString(primaryBank.accountNumber, "N/A").trim() || "N/A"
                        : formatMaskedAccount(primaryBank.accountNumber)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAccountNumber((prev) => !prev)}
                    aria-label={showAccountNumber ? "Hide account number" : "Show full account number"}
                    className="p-2 rounded-xl bg-slate-900/80 hover:bg-slate-800 border border-slate-800 text-slate-400 hover:text-slate-100 transition active:scale-95 shrink-0"
                  >
                    {showAccountNumber ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3 px-0.5">
                  <div className="min-w-0">
                    <span className="text-[8px] font-black text-slate-500 uppercase tracking-widest block">
                      Account Holder
                    </span>
                    <span className="text-xs font-extrabold text-slate-200 truncate block mt-0.5">
                      {safeString(primaryBank.holderName, "N/A").trim() || "N/A"}
                    </span>
                  </div>
                  <div className="min-w-0 text-right">
                    <span className="text-[8px] font-black text-slate-500 uppercase tracking-widest block">
                      IFSC Code
                    </span>
                    <span className="text-xs font-mono font-extrabold text-red-400 tracking-wider uppercase truncate block mt-0.5">
                      {safeString(primaryBank.ifsc, "N/A").trim().toUpperCase() || "N/A"}
                    </span>
                  </div>
                </div>
              </div>

              <div className="relative flex items-center justify-between gap-2 pt-3 border-t border-slate-800/60">
                <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider truncate">
                  {safeBanks.length} {safeBanks.length === 1 ? "Bank Linked" : "Banks Linked"}
                </span>
                <button
                  type="button"
                  onClick={() => onNavigate("banks")}
                  className="bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-300 hover:text-white text-[9px] font-black uppercase tracking-wider px-3 py-1.5 rounded-xl flex items-center gap-1 transition active:scale-95 shrink-0"
                >
                  <span>Change / Manage Bank</span>
                  <ChevronRight className="w-3 h-3" />
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="relative flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-red-500/10 border border-red-500/25 flex items-center justify-center shrink-0">
                    <Landmark className="w-5 h-5 text-red-500" />
                  </div>
                  <span className="text-[10px] font-black text-red-400 uppercase tracking-widest truncate">
                    Bank Account
                  </span>
                </div>
                <span className="px-2.5 py-1 rounded-full text-[8px] font-black uppercase tracking-wider bg-slate-900/90 text-slate-400 border border-slate-800 shrink-0">
                  Not Linked
                </span>
              </div>

              <div className="relative space-y-1">
                <h2 className="text-base font-black text-slate-100 tracking-tight">
                  No Bank Account Linked
                </h2>
                <p className="text-[11px] text-slate-400 font-semibold leading-snug">
                  Add your primary bank account or UPI details to manage payouts seamlessly.
                </p>
              </div>

              <button
                type="button"
                onClick={() => onNavigate("banks")}
                className="relative w-full bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-400 hover:to-rose-500 text-white text-[11px] font-black uppercase tracking-wider py-3 px-4 rounded-2xl shadow-lg shadow-red-600/20 flex items-center justify-center gap-1.5 transition active:scale-95"
              >
                <Plus className="w-4 h-4" />
                <span>Add Bank Account</span>
              </button>
            </>
          )}
        </section>

        {/* Live Ticker ₹5,00,000 Volume Progress Bar */}
        <div className="col-span-12 bg-slate-900/60 border border-slate-800/80 rounded-[24px] px-4 py-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  isTargetReached
                    ? "bg-emerald-400"
                    : isTickerRunning
                    ? "bg-red-500 animate-pulse"
                    : "bg-slate-600"
                }`}
              />
              <span className="text-[10px] font-black text-slate-300 uppercase tracking-widest truncate">
                Live Volume Target
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="text-[11px] font-mono font-black text-slate-100 tabular-nums">
                {progressPercent.toFixed(1)}%
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[8px] font-black uppercase tracking-wider border ${
                  isTargetReached
                    ? "bg-green-500/10 text-green-400 border-green-500/20"
                    : isTickerRunning
                    ? "bg-emerald-500/10 text-emerald-400 border-emerald-500/20"
                    : "bg-slate-800/80 text-slate-400 border-slate-700/80"
                }`}
              >
                {isTargetReached ? "Completed" : isTickerRunning ? "Active" : "Paused"}
              </span>
            </div>
          </div>

          <div
            className="h-2.5 w-full bg-slate-950 rounded-full overflow-hidden border border-slate-800/80"
            role="progressbar"
            aria-label="Live ticker volume progress toward ₹5,00,000"
            aria-valuenow={Math.round(liveTickerVolume)}
            aria-valuemin={0}
            aria-valuemax={LIVE_TICKER_TARGET}
          >
            <motion.div
              initial={false}
              animate={{ width: `${progressPercent}%` }}
              transition={{ duration: 0.65, ease: "easeOut" }}
              className={`h-full rounded-full ${
                isTargetReached
                  ? "bg-gradient-to-r from-green-500 to-emerald-400"
                  : isTickerRunning
                  ? "bg-gradient-to-r from-red-500 via-rose-500 to-orange-400 shadow-[0_0_12px_rgba(239,68,68,0.45)]"
                  : "bg-slate-600/80"
              }`}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-mono font-bold tabular-nums">
            <span className="text-slate-200 whitespace-nowrap">
              ₹{liveTickerVolume.toLocaleString("en-IN", { maximumFractionDigits: 0 })}
            </span>
            <span className="text-[8px] font-sans font-bold text-slate-500 uppercase tracking-wide whitespace-nowrap">
              Resets 12:00 AM IST
            </span>
            <span className="text-slate-500 whitespace-nowrap">
              Target: ₹{LIVE_TICKER_TARGET.toLocaleString("en-IN")}
            </span>
          </div>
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
            <div className="mt-2 min-w-0">
              <span className="text-xl sm:text-2xl font-black text-red-500 tabular-nums block leading-tight truncate">
                ₹{displayEarnedCommission.toLocaleString("en-IN", { maximumFractionDigits: 2 })}
              </span>
              {referralIncome > 0 && (
                <span className="text-[9px] font-bold text-slate-400 tabular-nums block mt-0.5">
                  + ₹{referralIncome.toLocaleString("en-IN", { maximumFractionDigits: 2 })} referral
                </span>
              )}
              <span className="text-[8px] font-bold text-slate-500 uppercase tracking-wider block mt-1">
                Resets 12:00 AM IST
              </span>
            </div>
          </div>

          {/* Telegram Large Button */}
          {safeTelegramUrl ? (
            <a
              href={safeTelegramUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex-1 bg-slate-900/60 border border-slate-800/80 rounded-[28px] p-4 flex flex-col items-center justify-center gap-2 group transition active:scale-95"
            >
              <div className="p-2 bg-red-500/10 rounded-xl group-hover:bg-red-500 group-hover:text-black transition duration-300">
                <Send className="w-5 h-5 text-red-500 group-hover:text-black" />
              </div>
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-tighter">TELEGRAM</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate("support")}
              className="flex-1 bg-slate-900/60 border border-slate-800/80 rounded-[28px] p-4 flex flex-col items-center justify-center gap-2 group transition active:scale-95"
            >
              <div className="p-2 bg-red-500/10 rounded-xl group-hover:bg-red-500 group-hover:text-black transition duration-300">
                <Send className="w-5 h-5 text-red-500 group-hover:text-black" />
              </div>
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-tighter">TELEGRAM</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Activity / Conditional Deposit Banner Row (full-width) */}
      {showLiveTickerSpot && (
        <div className="grid grid-cols-1 gap-4">
          {liveTicker ? (
            <div className="space-y-3">
              <LiveActivityTicker activities={tickerActivities} isLocked={tickerLocked} minDeposit={minDeposit} isActive={liveTicker} />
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
                  <h4 className="text-[11px] font-black text-slate-100 tracking-wide tabular-nums">
                    {minDeposit} Deposit then Active
                  </h4>
                  <p className="text-[10px] font-bold text-slate-400 tabular-nums">
                    Total Deposited: ₹{totalDeposit.toLocaleString("en-IN")} / ₹{minDeposit.toLocaleString("en-IN")}
                  </p>
                </div>

                <div className="space-y-2.5 mt-2">
                  <div className="w-full h-1.5 bg-slate-950 rounded-full overflow-hidden border border-slate-800/80">
                    <motion.div
                      initial={false}
                      animate={{ width: `${Math.max(0, Math.min(100, Math.round((totalDeposit / minDeposit) * 100)))}%` }}
                      transition={{ duration: 0.5, ease: "easeOut" }}
                      className="h-full bg-gradient-to-r from-red-500 to-rose-500 rounded-full"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate("deposit")}
                    className="w-full bg-red-500 hover:bg-red-400 text-white text-[9px] font-black uppercase py-2 rounded-xl transition active:scale-95 tracking-wider"
                  >
                    Deposit Now
                  </button>
                </div>
              </section>
            </div>
          ) : null}
        </div>
      )}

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
