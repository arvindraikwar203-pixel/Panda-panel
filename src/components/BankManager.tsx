import { apiFetch } from "../lib/api";
import React, { useState, useEffect } from "react";
import { ArrowLeft, Landmark, Plus, CheckCircle2 } from "lucide-react";
import { BankAccount } from "../types";

interface BankManagerProps {
  onBack: () => void;
  token: string;
}

export default function BankManager({ onBack, token }: BankManagerProps) {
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
        throw new Error(data.error || `Failed to link payee channel (${response.status})`);
      }

      setSuccess("Payee channel linked successfully.");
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
          <h2 className="text-sm font-bold text-[#EAECEF] uppercase tracking-wider">PAYEE SETTLEMENT ACCOUNTS</h2>
          <p className="text-[11px] text-[#848E9C]">Manage verified bank accounts &amp; UPI channels for withdrawals</p>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-[#F6465D]/10 border border-[#F6465D]/30 rounded-xl text-[#F6465D] text-xs font-medium">
          {error}
        </div>
      )}

      {success && (
        <div className="p-3 bg-[#0ECB81]/10 border border-[#0ECB81]/30 rounded-xl text-[#0ECB81] text-xs font-medium flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* Linked Accounts List */}
      <div className="bg-[#161A1E] border border-[#2B3139] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#2B3139] flex items-center gap-2">
          <Landmark className="w-4 h-4 text-[#FCD535]" />
          <h3 className="text-xs uppercase font-bold tracking-wider text-[#EAECEF]">Linked Payee Channels</h3>
        </div>

        <div className="divide-y divide-[#2B3139]">
          {banks.length === 0 ? (
            <div className="text-center py-8 text-[#848E9C] text-xs">
              No bank accounts or UPI IDs linked yet.
            </div>
          ) : (
            banks.map((bank) => (
              <div
                key={bank.id}
                className="p-4 flex justify-between items-start gap-3 hover:bg-[#1E2329] transition"
              >
                <div className="space-y-1 text-xs min-w-0">
                  <span className="text-[11px] uppercase font-bold text-[#FCD535] tracking-wider block">{bank.bankName}</span>
                  <div className="font-semibold text-[#EAECEF]">{bank.holderName}</div>
                  <div className="font-mono text-[#848E9C]">Account: {bank.accountNumber}</div>
                  <div className="font-mono text-[#848E9C]">IFSC: <span className="uppercase text-[#EAECEF]">{bank.ifsc}</span></div>
                  {bank.upiId && <div className="font-mono text-[#FCD535]">UPI: {bank.upiId}</div>}
                </div>
                <span className={`px-2.5 py-0.5 rounded text-[10px] font-bold uppercase border shrink-0 ${
                  bank.isActive
                    ? "bg-[#0ECB81]/10 text-[#0ECB81] border-[#0ECB81]/30"
                    : "bg-[#F6465D]/10 text-[#F6465D] border-[#F6465D]/30"
                }`}>
                  {bank.isActive ? "ACTIVE" : "DEACTIVATED"}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Link Account Form */}
      <div className="bg-[#161A1E] border border-[#2B3139] rounded-xl p-5 space-y-4">
        <div className="flex justify-between items-center border-b border-[#2B3139] pb-3">
          <h3 className="text-xs uppercase font-bold tracking-wider text-[#EAECEF] flex items-center gap-1.5">
            <Plus className="w-4 h-4 text-[#FCD535]" /> Link New Payee
          </h3>

          <div className="flex bg-[#0B0E11] p-1 rounded-lg border border-[#2B3139]">
            <button
              type="button"
              onClick={() => setType("bank")}
              className={`px-3 py-1 rounded text-[10px] font-bold uppercase transition ${
                type === "bank" ? "bg-[#FCD535] text-[#0B0E11]" : "text-[#848E9C] hover:text-[#EAECEF]"
              }`}
            >
              Bank
            </button>
            <button
              type="button"
              onClick={() => setType("upi")}
              className={`px-3 py-1 rounded text-[10px] font-bold uppercase transition ${
                type === "upi" ? "bg-[#FCD535] text-[#0B0E11]" : "text-[#848E9C] hover:text-[#EAECEF]"
              }`}
            >
              UPI
            </button>
          </div>
        </div>

        <form onSubmit={handleAddBank} className="space-y-3 text-xs">
          <div>
            <label className="block text-[#848E9C] font-semibold mb-1">Account Holder Name *</label>
            <input
              type="text"
              required
              value={holderName}
              onChange={(e) => setHolderName(e.target.value)}
              placeholder="Full legal name"
              className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#FCD535] rounded-lg px-3.5 py-2.5 text-[#EAECEF] outline-none transition"
            />
          </div>

          {type === "bank" ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#848E9C] font-semibold mb-1">Bank Name *</label>
                  <input
                    type="text"
                    required
                    value={bankName}
                    onChange={(e) => setBankName(e.target.value)}
                    placeholder="e.g. HDFC Bank"
                    className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#FCD535] rounded-lg px-3.5 py-2.5 text-[#EAECEF] outline-none transition"
                  />
                </div>
                <div>
                  <label className="block text-[#848E9C] font-semibold mb-1">IFSC Code *</label>
                  <input
                    type="text"
                    required
                    value={ifsc}
                    onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                    placeholder="e.g. HDFC0000124"
                    className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#FCD535] rounded-lg px-3.5 py-2.5 text-[#EAECEF] font-mono outline-none transition"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[#848E9C] font-semibold mb-1">Account Number *</label>
                <input
                  type="text"
                  required
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, ""))}
                  placeholder="Enter bank account number"
                  className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#FCD535] rounded-lg px-3.5 py-2.5 text-[#EAECEF] font-mono outline-none transition tabular-nums"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#848E9C] font-semibold mb-1">ATM Card Number (Optional)</label>
                  <input
                    type="text"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(e.target.value.replace(/\D/g, "").slice(0, 16))}
                    placeholder="16-digit card number"
                    className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#FCD535] rounded-lg px-3.5 py-2.5 text-[#EAECEF] font-mono outline-none transition"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[#848E9C] font-semibold mb-1">Expiry</label>
                    <input
                      type="text"
                      value={expiryDate}
                      onChange={(e) => setExpiryDate(e.target.value)}
                      placeholder="MM/YY"
                      className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#FCD535] rounded-lg px-3 py-2.5 text-[#EAECEF] font-mono outline-none transition"
                    />
                  </div>
                  <div>
                    <label className="block text-[#848E9C] font-semibold mb-1">CVV</label>
                    <input
                      type="password"
                      value={cvv}
                      onChange={(e) => setCvv(e.target.value.replace(/\D/g, "").slice(0, 3))}
                      placeholder="***"
                      className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#FCD535] rounded-lg px-3 py-2.5 text-[#EAECEF] font-mono outline-none transition"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#848E9C] font-semibold mb-1">UPI PIN (Optional)</label>
                  <input
                    type="password"
                    value={upiPin}
                    onChange={(e) => setUpiPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
                    placeholder="4 or 6 digit PIN"
                    className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#FCD535] rounded-lg px-3.5 py-2.5 text-[#EAECEF] font-mono outline-none transition"
                  />
                </div>
                <div>
                  <label className="block text-[#848E9C] font-semibold mb-1">UPI ID (Optional)</label>
                  <input
                    type="text"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                    placeholder="e.g. name@okaxis"
                    className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#FCD535] rounded-lg px-3.5 py-2.5 text-[#EAECEF] font-mono outline-none transition lowercase"
                  />
                </div>
              </div>
            </>
          ) : (
            <div>
              <label className="block text-[#848E9C] font-semibold mb-1">UPI Address / ID *</label>
              <input
                type="text"
                required
                value={upiId}
                onChange={(e) => setUpiId(e.target.value)}
                placeholder="e.g. name@okaxis"
                className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#FCD535] rounded-lg px-3.5 py-2.5 text-[#EAECEF] font-mono outline-none transition lowercase"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-[#FCD535] hover:bg-[#FCD535]/90 text-[#0B0E11] font-bold py-3 px-4 rounded-lg transition text-xs uppercase tracking-wider mt-2"
          >
            {loading ? "Saving Payee..." : "Save Payee Account"}
          </button>
        </form>
      </div>
    </div>
  );
}
