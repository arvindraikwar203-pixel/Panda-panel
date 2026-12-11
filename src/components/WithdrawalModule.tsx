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
      setError("Please link an active bank account from Payees tab first");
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
          <h2 className="text-sm font-bold text-[#EAECEF] uppercase tracking-wider">INR WITHDRAWAL DESK</h2>
          <p className="text-[11px] text-[#848E9C]">Direct Payout Settlement to Verified Bank Payees</p>
        </div>
      </div>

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
            <span className="font-bold uppercase tracking-wider block text-[#0ECB81]">Payout Queued</span>
            <p className="mt-1 leading-relaxed text-[#848E9C]">{success}</p>
          </div>
        </div>
      )}

      <div className="bg-[#161A1E] border border-[#2B3139] rounded-xl p-5 space-y-5">
        <div className="flex justify-between items-center bg-[#0B0E11] p-4 rounded-xl border border-[#2B3139]">
          <div>
            <span className="text-[10px] text-[#848E9C] uppercase font-bold tracking-wider block">Withdrawable Commission Balance</span>
            <span className="text-xl font-bold text-[#EAECEF] font-mono tabular-nums block mt-1">
              ₹{safeWalletBalance.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </span>
          </div>
          <span className="text-[10px] text-[#0ECB81] font-bold bg-[#0ECB81]/10 px-2.5 py-1 rounded uppercase tracking-wider border border-[#0ECB81]/30">
            FAST PAYOUT
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-[11px] uppercase text-[#848E9C] font-bold tracking-wider mb-1.5">
              Withdrawal Amount (INR)
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-3 text-[#FCD535] font-bold text-base">₹</span>
              <input
                type="number"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder={`Min. ₹${safeMinWithdraw}`}
                className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#FCD535] rounded-lg pl-8 pr-4 py-2.5 text-base font-bold text-[#EAECEF] outline-none transition font-mono tabular-nums"
              />
            </div>
            <p className="text-[11px] text-[#848E9C] mt-1.5">
              Minimum settlement: <span className="font-mono text-[#EAECEF] tabular-nums">₹{safeMinWithdraw}</span>
            </p>
          </div>

          <div>
            <label className="block text-[11px] uppercase text-[#848E9C] font-bold tracking-wider mb-2">
              Select Destination Payee
            </label>
            {banks.length === 0 ? (
              <div className="bg-[#0B0E11] border border-[#2B3139] rounded-xl p-5 text-center space-y-1">
                <p className="text-xs text-[#EAECEF] font-semibold">No active bank payees available</p>
                <p className="text-[11px] text-[#848E9C]">Link or activate a payee inside the Payees tab first.</p>
              </div>
            ) : (
              <div className="space-y-2">
                {banks.map((bank) => {
                  const acctSuffix = safeString(bank?.accountNumber).slice(-4) || "0000";
                  return (
                    <label
                      key={bank.id}
                      className={`flex items-center justify-between p-3.5 rounded-xl border cursor-pointer transition ${
                        selectedBankId === bank.id
                          ? "bg-[#0B0E11] border-[#FCD535] text-[#EAECEF]"
                          : "bg-[#0B0E11]/50 border-[#2B3139] text-[#848E9C] hover:border-[#474D57]"
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <input
                          type="radio"
                          name="withdrawal_bank"
                          checked={selectedBankId === bank.id}
                          onChange={() => setSelectedBankId(bank.id)}
                          className="accent-[#FCD535]"
                        />
                        <div>
                          <div className="text-xs font-bold text-[#EAECEF]">{safeString(bank?.bankName, "Bank Account")}</div>
                          <div className="text-[11px] font-mono text-[#848E9C] mt-0.5">
                            ****{acctSuffix} · {safeString(bank?.holderName, "Payee")}
                          </div>
                        </div>
                      </div>
                      {bank?.upiId && (
                        <span className="text-[10px] font-mono bg-[#161A1E] border border-[#2B3139] text-[#848E9C] px-2 py-0.5 rounded">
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
            className="w-full bg-[#FCD535] hover:bg-[#FCD535]/90 text-[#0B0E11] font-bold py-3 px-4 rounded-lg transition text-xs uppercase tracking-wider disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {loading ? "Processing Payout Request..." : "Confirm Payout Transfer"}
          </button>
        </form>
      </div>

      {/* Payout History */}
      <div className="bg-[#161A1E] border border-[#2B3139] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#2B3139] flex items-center gap-2">
          <ArrowUpRight className="w-4 h-4 text-[#FCD535]" />
          <h3 className="text-xs uppercase font-bold tracking-wider text-[#EAECEF]">Payout History</h3>
        </div>

        <div className="divide-y divide-[#2B3139]">
          {withdrawalHistory.length === 0 ? (
            <p className="text-xs text-[#848E9C] text-center py-6">No payout records found.</p>
          ) : (
            withdrawalHistory.map((tx, idx) => {
              const txAcctSuffix = safeString(tx?.bankDetails?.accountNumber).slice(-4) || "0000";
              const status = safeString(tx?.status, "pending").toLowerCase();
              return (
                <div
                  key={tx?.id || `wtx-${idx}`}
                  className="px-4 py-3 flex justify-between items-center text-xs hover:bg-[#1E2329] transition"
                >
                  <div>
                    <div className="font-bold font-mono text-[#F6465D] tabular-nums">
                      -₹{safeNumber(tx?.amount, 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <div className="text-[10px] text-[#848E9C] mt-0.5 font-mono">
                      {formatSafeDate(tx?.createdAt)} · {formatSafeTime(tx?.createdAt)}
                    </div>
                    {tx?.bankDetails && (
                      <div className="text-[10px] font-mono text-[#848E9C] mt-0.5">
                        {safeString(tx.bankDetails?.bankName, "Bank")} (****{txAcctSuffix})
                      </div>
                    )}
                  </div>

                  <span className={`text-[10px] px-2.5 py-0.5 rounded border font-bold uppercase ${
                    status === "approved"
                      ? "bg-[#0ECB81]/10 text-[#0ECB81] border-[#0ECB81]/30"
                      : status === "rejected"
                      ? "bg-[#F6465D]/10 text-[#F6465D] border-[#F6465D]/30"
                      : "bg-[#FCD535]/10 text-[#FCD535] border-[#FCD535]/30"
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
