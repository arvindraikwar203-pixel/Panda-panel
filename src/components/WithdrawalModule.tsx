import { apiFetch } from "../lib/api";
import React, { useState, useEffect } from "react";
import {
  ArrowLeft, CheckCircle2, AlertCircle, ArrowUpRight
} from "lucide-react";
import { SiteSettings, BankAccount, Transaction } from "../types";
import { formatSafeDate, formatSafeTime, safeNumber, safeString } from "../lib/safeFormat";

interface WithdrawalModuleProps {
  settings: SiteSettings;
  walletBalance: number;
  onBack: () => void;
  token: string;
  onRefresh: () => void;
  transactions: Transaction[];
}

export default function WithdrawalModule({
  settings,
  walletBalance,
  onBack,
  token,
  onRefresh,
  transactions
}: WithdrawalModuleProps) {
  const [amount, setAmount] = useState<string>("");
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [selectedBankId, setSelectedBankId] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const safeWalletBalance = safeNumber(walletBalance, 0);
  const safeMinWithdraw = safeNumber(settings?.minWithdraw, 500);

  const withdrawalHistory = Array.isArray(transactions)
    ? transactions.filter((t) => t && t.type === "withdrawal")
    : [];

  const fetchBanks = async () => {
    try {
      const response = await apiFetch("/api/banks", {
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (!response.ok) return;
      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) return;
      const data = await response.json();
      if (Array.isArray(data)) {
        const activeBanks = data.filter((b) => b && b.isActive);
        setBanks(activeBanks);
        if (activeBanks.length > 0 && activeBanks[0]?.id) {
          setSelectedBankId(activeBanks[0].id);
        }
      }
    } catch (err) {
      console.error("Error loading bank accounts", err);
    }
  };

  useEffect(() => {
    fetchBanks();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const amtNum = Number(amount);
    if (!amount || isNaN(amtNum) || amtNum <= 0) {
      setError("Please enter a valid withdrawal amount");
      return;
    }

    if (amtNum < safeMinWithdraw) {
      setError(`Minimum withdrawal limit is ₹${safeMinWithdraw}`);
      return;
    }

    if (amtNum > safeWalletBalance) {
      setError("Insufficient balance in your PANDA PANEL wallet");
      return;
    }

    if (!selectedBankId) {
      setError("Please link an active bank account from Add Bank tab first");
      return;
    }

    setLoading(true);

    try {
      const response = await apiFetch("/api/withdrawals", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          amount: amtNum,
          bankAccountId: selectedBankId
        })
      });

      const contentType = response.headers.get("content-type");
      let data: any = {};
      if (contentType && contentType.includes("application/json")) {
        data = await response.json();
      }
      if (!response.ok) {
        throw new Error(data.error || `Withdrawal failed (${response.status})`);
      }

      setSuccess("Payout request submitted and queued for settlement.");
      setAmount("");
      onRefresh();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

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
          <h2 className="text-sm font-black text-slate-100 uppercase tracking-wide">INR WITHDRAWAL DESK</h2>
          <p className="text-[10px] text-slate-400 font-bold uppercase">Direct Payout Settlement to Verified Banks</p>
        </div>
      </div>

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
            <span className="font-black uppercase tracking-wider block text-green-400">Payout Queued</span>
            <p className="mt-1 leading-relaxed text-slate-300 font-semibold">{success}</p>
          </div>
        </div>
      )}

      <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] p-5 shadow-xl space-y-5">
        <div className="flex justify-between items-center bg-[#05070D] p-4 rounded-2xl border border-slate-800/60">
          <div>
            <span className="text-[9px] text-slate-500 uppercase font-black tracking-wider block">Withdrawable Commission Balance</span>
            <span className="text-xl font-black text-slate-100 font-mono tabular-nums block mt-1">
              ₹{safeWalletBalance.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <span className="text-[9px] text-green-400 font-black bg-green-500/10 px-2.5 py-1 rounded-full uppercase tracking-wider border border-green-500/20">
            FAST PAYOUT
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-[10px] uppercase text-slate-400 font-black tracking-wider mb-1.5">
              Withdrawal Amount (INR)
            </label>
            <div className="relative">
              <span className="absolute left-4 top-3 text-red-500 font-black text-base">₹</span>
              <input
                type="number"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={`Min. ₹${safeMinWithdraw}`}
                className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-2xl pl-9 pr-4 py-3 text-base font-black text-slate-100 placeholder:text-slate-600 outline-none transition font-mono tabular-nums"
              />
            </div>
            <p className="text-[10px] text-slate-500 font-bold uppercase mt-1.5">
              Minimum settlement: <span className="font-mono text-slate-300 tabular-nums">₹{safeMinWithdraw}</span>
            </p>
          </div>

          <div>
            <label className="block text-[10px] uppercase text-slate-400 font-black tracking-wider mb-2">
              Select Destination Bank
            </label>
            {banks.length === 0 ? (
              <div className="bg-[#05070D] border border-slate-800/60 rounded-2xl p-5 text-center space-y-1">
                <p className="text-xs text-slate-200 font-bold">No active bank accounts available</p>
                <p className="text-[10px] text-slate-500 font-semibold">Link or activate a bank inside the Add Bank tab first.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {banks.map((bank) => {
                  const acctSuffix = safeString(bank?.accountNumber).slice(-4) || "0000";
                  return (
                    <label
                      key={bank.id}
                      className={`flex items-center justify-between p-3.5 rounded-2xl border cursor-pointer transition ${
                        selectedBankId === bank.id
                          ? "bg-[#05070D] border-red-500/40 text-slate-100"
                          : "bg-[#05070D]/60 border-slate-800/60 text-slate-400 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="radio"
                          name="withdrawal_bank"
                          checked={selectedBankId === bank.id}
                          onChange={() => setSelectedBankId(bank.id)}
                          className="accent-red-500"
                        />
                        <div>
                          <div className="text-xs font-black text-slate-100">{safeString(bank?.bankName, "Bank Account")}</div>
                          <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                            ****{acctSuffix} · {safeString(bank?.holderName, "Account")}
                          </div>
                        </div>
                      </div>
                      {bank?.upiId && (
                        <span className="text-[10px] font-mono bg-[#0D1425] border border-slate-800 text-slate-300 px-2 py-0.5 rounded-lg">
                          {bank.upiId}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={loading || banks.length === 0}
            className="w-full bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-400 hover:to-rose-500 active:scale-95 text-white font-black py-3.5 px-4 rounded-2xl shadow-xl transition text-xs uppercase tracking-wider disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? "Processing Payout Request..." : "Confirm Payout Transfer"}
          </button>
        </form>
      </div>

      {/* Payout History */}
      <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] shadow-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800/60 flex items-center gap-2">
          <ArrowUpRight className="w-4 h-4 text-red-500" />
          <h3 className="text-[11px] uppercase font-black tracking-widest text-slate-100">Payout History</h3>
        </div>

        <div className="divide-y divide-slate-800/50">
          {withdrawalHistory.length === 0 ? (
            <p className="text-xs text-slate-500 font-bold text-center py-6">No payout records found.</p>
          ) : (
            withdrawalHistory.map((tx, idx) => {
              const txAcctSuffix = safeString(tx?.bankDetails?.accountNumber).slice(-4) || "0000";
              const status = safeString(tx?.status, "pending").toLowerCase();
              return (
                <div
                  key={tx?.id || `wtx-${idx}`}
                  className="px-5 py-3.5 flex justify-between items-center text-xs hover:bg-[#05070D]/50 transition"
                >
                  <div>
                    <div className="font-black font-mono text-red-500 tabular-nums">
                      -₹{safeNumber(tx?.amount, 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5 font-mono">
                      {formatSafeDate(tx?.createdAt)} · {formatSafeTime(tx?.createdAt)}
                    </div>
                    {tx?.bankDetails && (
                      <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                        {safeString(tx.bankDetails?.bankName, "Bank")} (****{txAcctSuffix})
                      </div>
                    )}
                  </div>

                  <span className={`text-[9px] px-2.5 py-0.5 rounded-full border font-black uppercase tracking-wider ${
                    status === "approved"
                      ? "bg-green-500/10 text-green-400 border-green-500/20"
                      : status === "rejected"
                      ? "bg-red-500/10 text-red-400 border-red-500/20"
                      : "bg-red-500/10 text-red-400 border-red-500/20"
                  }`}>
                    {status.toUpperCase()}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
