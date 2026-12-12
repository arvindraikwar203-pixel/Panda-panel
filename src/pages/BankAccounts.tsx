import React, { useEffect, useState } from "react";
import { fetchApi } from "../lib/utils";
import { Building2, Plus } from "lucide-react";
import { safeString } from "../lib/safeFormat";

export default function BankAccounts() {
  const [accounts, setAccounts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ accountName: "", accountNumber: "", bankName: "", routingNumber: "" });

  const loadAccounts = () => {
    fetchApi("/api/bank-accounts")
      .then((res) => setAccounts(Array.isArray(res) ? res.filter(Boolean) : []))
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadAccounts();
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await fetchApi("/api/bank-accounts", {
        method: "POST",
        body: JSON.stringify(form),
      });
      setShowAdd(false);
      setForm({ accountName: "", accountNumber: "", bankName: "", routingNumber: "" });
      loadAccounts();
    } catch (e: any) {
      setError(e?.message || "Failed to add account");
    }
  };

  return (
    <div className="space-y-5 p-4">
      <div className="flex justify-between items-center bg-[#0D1425] border border-slate-800/50 rounded-[20px] p-4">
        <div>
          <h1 className="text-sm font-black text-slate-100 uppercase tracking-wide">Bank Accounts</h1>
          <p className="text-[10px] font-bold text-slate-400 uppercase mt-0.5">Manage your linked accounts for withdrawals</p>
        </div>
        {!showAdd && (
          <button onClick={() => setShowAdd(true)} className="flex items-center gap-1.5 bg-gradient-to-r from-red-500 to-rose-600 text-white px-3.5 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider hover:from-red-400 hover:to-rose-500 transition active:scale-95">
            <Plus className="w-3.5 h-3.5" /> Add Account
          </button>
        )}
      </div>

      {error && (
        <div className="p-3 bg-red-500/10 border border-red-500/20 text-red-400 rounded-xl text-xs font-bold">
          {error}
        </div>
      )}

      {showAdd && (
        <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] p-5 shadow-xl">
          <h2 className="text-xs font-black text-slate-100 uppercase tracking-wider mb-4">Add New Bank Account</h2>
          <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-3 text-xs">
            <div>
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Account Holder Name</label>
              <input required value={form.accountName} onChange={(e) => setForm({...form, accountName: e.target.value})} className="w-full bg-[#05070D] border border-slate-800 rounded-xl py-2.5 px-3.5 text-slate-200 focus:border-red-500/40 focus:outline-none font-semibold" />
            </div>
            <div>
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Bank Name</label>
              <input required value={form.bankName} onChange={(e) => setForm({...form, bankName: e.target.value})} className="w-full bg-[#05070D] border border-slate-800 rounded-xl py-2.5 px-3.5 text-slate-200 focus:border-red-500/40 focus:outline-none font-semibold" />
            </div>
            <div>
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Account Number</label>
              <input required value={form.accountNumber} onChange={(e) => setForm({...form, accountNumber: e.target.value})} className="w-full bg-[#05070D] border border-slate-800 rounded-xl py-2.5 px-3.5 text-slate-200 font-mono focus:border-red-500/40 focus:outline-none" />
            </div>
            <div>
              <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Routing / IFSC Number</label>
              <input required value={form.routingNumber} onChange={(e) => setForm({...form, routingNumber: e.target.value})} className="w-full bg-[#05070D] border border-slate-800 rounded-xl py-2.5 px-3.5 text-slate-200 font-mono focus:border-red-500/40 focus:outline-none" />
            </div>
            <div className="flex justify-end gap-2 mt-2">
              <button type="button" onClick={() => setShowAdd(false)} className="px-4 py-2.5 bg-[#05070D] border border-slate-800 rounded-xl text-slate-400 hover:text-white text-xs font-black uppercase">Cancel</button>
              <button type="submit" className="px-5 py-2.5 bg-gradient-to-r from-red-500 to-rose-600 text-white rounded-xl text-xs font-black uppercase tracking-wider hover:from-red-400 hover:to-rose-500">Save Account</button>
            </div>
          </form>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3">
        {loading ? (
          <p className="text-slate-500 text-xs font-bold text-center py-6">Loading...</p>
        ) : accounts.length === 0 ? (
          <p className="text-slate-500 text-xs font-bold text-center py-6">No linked bank accounts.</p>
        ) : (
          accounts.map((acc, idx) => (
            <div key={acc?.id || `acc-${idx}`} className="bg-[#0D1425] border border-slate-800/50 p-5 rounded-[24px] flex items-start gap-4 shadow-lg">
              <div className="w-10 h-10 rounded-xl bg-[#05070D] flex items-center justify-center border border-slate-800 shrink-0">
                <Building2 className="w-5 h-5 text-red-500" />
              </div>
              <div>
                <h3 className="text-red-500 font-black text-xs uppercase tracking-wider">{safeString(acc?.bankName, "Bank Account")}</h3>
                <p className="text-slate-100 text-sm font-bold mt-0.5">{safeString(acc?.accountName, "Account Holder")}</p>
                <div className="mt-3 flex gap-4 text-xs">
                  <div className="text-slate-500">
                    <span className="block text-[9px] font-black uppercase tracking-wider mb-0.5">Account</span>
                    <span className="text-slate-200 font-mono">••••{safeString(acc?.accountNumber).slice(-4) || "****"}</span>
                  </div>
                  <div className="text-slate-500">
                    <span className="block text-[9px] font-black uppercase tracking-wider mb-0.5">Routing</span>
                    <span className="text-slate-200 font-mono">{safeString(acc?.routingNumber, "N/A")}</span>
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
