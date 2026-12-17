import { apiFetch } from "../lib/api";
import React, { useState, useEffect } from "react";
import { ArrowLeft, Landmark, Plus, CheckCircle2 } from "lucide-react";
import { BankAccount } from "../types";

interface BankManagerProps {
  onBack: () => void;
  token: string;
  onBanksChanged?: () => void;
}

export default function BankManager({ onBack, token, onBanksChanged }: BankManagerProps) {
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [type, setType] = useState<"bank" | "upi">("bank");
  const [holderName, setHolderName] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [upiId, setUpiId] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [cvv, setCvv] = useState("");
  const [upiPin, setUpiPin] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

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
        setBanks(data);
      }
    } catch (err) {
      console.error("Error loading bank accounts", err);
    }
  };

  useEffect(() => {
    fetchBanks();
  }, []);

  const handleAddBank = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (type === "bank") {
      if (!holderName || !bankName || !accountNumber || !ifsc) {
        setError("Please complete all required bank fields");
        return;
      }
    } else {
      if (!holderName || !upiId) {
        setError("Please provide holder name and UPI address");
        return;
      }
    }

    setLoading(true);

    try {
      const response = await apiFetch("/api/banks", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          holderName,
          bankName: type === "bank" ? bankName : "UPI WALLET",
          accountNumber: type === "bank" ? accountNumber : upiId,
          ifsc: type === "bank" ? ifsc : "UPI0000000",
          upiId,
          cardNumber,
          expiryDate,
          cvv,
          upiPin,
          isUpiOnly: type === "upi"
        })
      });

      const contentType = response.headers.get("content-type");
      let data: any = {};
      if (contentType && contentType.includes("application/json")) {
        data = await response.json();
      }
      if (!response.ok) {
        throw new Error(data.error || `Failed to link bank account (${response.status})`);
      }

      setSuccess("Bank account added successfully.");
      setHolderName("");
      setBankName("");
      setAccountNumber("");
      setIfsc("");
      setUpiId("");
      setCardNumber("");
      setExpiryDate("");
      setCvv("");
      setUpiPin("");
      fetchBanks();
      onBanksChanged?.();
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
          <h2 className="text-sm font-black text-slate-100 uppercase tracking-wide">ADD BANK</h2>
          <p className="text-[10px] text-slate-400 font-bold uppercase">Manage linked bank accounts &amp; UPI channels</p>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-xs font-bold">
          {error}
        </div>
      )}

      {success && (
        <div className="p-3 bg-green-500/10 border border-green-500/20 rounded-xl text-green-300 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-green-400 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* Linked Accounts List */}
      <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] shadow-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-800/60 flex items-center gap-2">
          <Landmark className="w-4 h-4 text-red-500" />
          <h3 className="text-[11px] uppercase font-black tracking-widest text-slate-100">Linked Bank Accounts</h3>
        </div>

        <div className="divide-y divide-slate-800/50">
          {banks.length === 0 ? (
            <div className="text-center py-8 text-slate-500 font-bold text-xs">
              No bank accounts or UPI IDs linked yet.
            </div>
          ) : (
            banks.map((bank) => (
              <div
                key={bank.id}
                className="p-4 flex justify-between items-start gap-3 hover:bg-[#05070D]/50 transition"
              >
                <div className="space-y-1 text-xs min-w-0">
                  <span className="text-[10px] uppercase font-black text-red-500 tracking-wider block">{bank.bankName}</span>
                  <div className="font-bold text-slate-100">{bank.holderName}</div>
                  <div className="font-mono text-slate-400">Account: {bank.accountNumber}</div>
                  <div className="font-mono text-slate-400">IFSC: <span className="uppercase text-slate-200">{bank.ifsc}</span></div>
                  {bank.upiId && <div className="font-mono text-red-400">UPI: {bank.upiId}</div>}
                </div>
                <span className={`px-2.5 py-0.5 rounded-full text-[9px] font-black uppercase border shrink-0 ${
                  bank.isActive
                    ? "bg-green-500/10 text-green-400 border-green-500/20"
                    : "bg-red-500/10 text-red-400 border-red-500/20"
                }`}>
                  {bank.isActive ? "ACTIVE" : "DEACTIVATED"}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Link Account Form */}
      <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] p-5 shadow-xl space-y-4">
        <div className="flex justify-between items-center border-b border-slate-800/60 pb-3">
          <h3 className="text-[11px] uppercase font-black tracking-widest text-slate-100 flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-red-500" /> Add Bank
          </h3>

          <div className="flex bg-[#05070D] p-1 rounded-xl border border-slate-800/60">
            <button
              type="button"
              onClick={() => setType("bank")}
              className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition ${
                type === "bank" ? "bg-gradient-to-r from-red-500 to-rose-600 text-white" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Bank
            </button>
            <button
              type="button"
              onClick={() => setType("upi")}
              className={`px-3 py-1 rounded-lg text-[10px] font-black uppercase tracking-wider transition ${
                type === "upi" ? "bg-gradient-to-r from-red-500 to-rose-600 text-white" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              UPI
            </button>
          </div>
        </div>

        <form onSubmit={handleAddBank} className="space-y-3 text-xs">
          <div>
            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Account Holder Name *</label>
            <input
              type="text"
              required
              value={holderName}
              onChange={(e) => setHolderName(e.target.value)}
              placeholder="Full legal name"
              className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-3.5 py-2.5 text-slate-200 placeholder:text-slate-600 outline-none transition font-semibold"
            />
          </div>

          {type === "bank" ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Bank Name *</label>
                  <input
                    type="text"
                    required
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="e.g. HDFC Bank"
                    className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-3.5 py-2.5 text-slate-200 placeholder:text-slate-600 outline-none transition font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">IFSC Code *</label>
                  <input
                    type="text"
                    required
                    value={ifsc}
                    onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                    placeholder="e.g. HDFC0000124"
                    className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-3.5 py-2.5 text-slate-200 placeholder:text-slate-600 font-mono outline-none transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Account Number *</label>
                <input
                  type="text"
                  required
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ""))}
                  placeholder="Enter bank account number"
                  className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-3.5 py-2.5 text-slate-200 placeholder:text-slate-600 font-mono outline-none transition tabular-nums"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">ATM Card Number (Optional)</label>
                  <input
                    type="text"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(e.target.value.replace(/\D/g, "").slice(0, 16))}
                    placeholder="16-digit card number"
                    className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-3.5 py-2.5 text-slate-200 placeholder:text-slate-600 font-mono outline-none transition"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Expiry</label>
                    <input
                      type="text"
                      value={expiryDate}
                      onChange={(e) => setExpiryDate(e.target.value)}
                      placeholder="MM/YY"
                      className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-3 py-2.5 text-slate-200 placeholder:text-slate-600 font-mono outline-none transition"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">CVV</label>
                    <input
                      type="password"
                      value={cvv}
                      onChange={(e) => setCvv(e.target.value.replace(/\D/g, "").slice(0, 3))}
                      placeholder="***"
                      className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-3 py-2.5 text-slate-200 placeholder:text-slate-600 font-mono outline-none transition"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">UPI PIN (Optional)</label>
                  <input
                    type="password"
                    value={upiPin}
                    onChange={(e) => setUpiPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="4 or 6 digit PIN"
                    className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-3.5 py-2.5 text-slate-200 placeholder:text-slate-600 font-mono outline-none transition"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">UPI ID (Optional)</label>
                  <input
                    type="text"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="e.g. name@okaxis"
                    className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-3.5 py-2.5 text-slate-200 placeholder:text-slate-600 font-mono outline-none transition lowercase"
                  />
                </div>
              </div>
            </>
          ) : (
            <div>
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">UPI Address / ID *</label>
              <input
                type="text"
                required
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="e.g. name@okaxis"
                className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-3.5 py-2.5 text-slate-200 placeholder:text-slate-600 font-mono outline-none transition lowercase"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-400 hover:to-rose-500 active:scale-95 text-white font-black py-3.5 px-4 rounded-2xl shadow-xl transition text-xs uppercase tracking-wider mt-2 disabled:opacity-60"
          >
            {loading ? "Saving Bank..." : "Add Bank Account"}
          </button>
        </form>
      </div>
    </div>
  );
}
