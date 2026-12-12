import { apiFetch } from "../lib/api";
import React, { useState, useEffect } from "react";
import {
  ArrowLeft, MessageSquare, AlertCircle, MessageSquarePlus, Send, MessageCircle
} from "lucide-react";
import { SupportTicket, SiteSettings } from "../types";
import { formatSafeDate, safeString } from "../lib/safeFormat";

interface SupportCenterProps {
  settings: SiteSettings;
  onBack: () => void;
  token: string;
}

export default function SupportCenter({ settings, onBack, token }: SupportCenterProps) {
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [replyText, setReplyText] = useState("");
  const [activeTicketId, setActiveTicketId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const fetchTickets = async () => {
    try {
      const response = await apiFetch("/api/tickets", {
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (!response.ok) return;
      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) return;
      const data = await response.json();
      if (Array.isArray(data)) {
        setTickets(data.filter(Boolean));
      }
    } catch (err) {
      console.error("Error fetching support tickets", err);
    }
  };

  useEffect(() => {
    fetchTickets();
  }, []);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    if (!subject || !message) {
      setError("Please fill out both subject and message");
      return;
    }

    setLoading(true);

    try {
      const response = await apiFetch("/api/tickets", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ subject, message })
      });

      const contentType = response.headers.get("content-type");
      let data: any = {};
      if (contentType && contentType.includes("application/json")) {
        data = await response.json();
      }
      if (!response.ok) {
        throw new Error(data.error || `Failed to create support ticket (${response.status})`);
      }

      setSuccess("Support ticket registered successfully.");
      setSubject("");
      setMessage("");
      fetchTickets();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyText.trim() || !activeTicketId) return;

    try {
      const response = await apiFetch(`/api/tickets/${activeTicketId}/reply`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ message: replyText })
      });

      if (response.ok) {
        setReplyText("");
        await fetchTickets();
      }
    } catch (err) {
      console.error("Error sending reply", err);
    }
  };

  const activeTicket = tickets.find(t => t?.id === activeTicketId);
  const activeReplies = Array.isArray(activeTicket?.replies) ? activeTicket.replies.filter(Boolean) : [];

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
          <h2 className="text-sm font-black text-slate-100 uppercase tracking-wide">PRIORITY SUPPORT DESK</h2>
          <p className="text-[10px] text-slate-400 font-bold uppercase">24/7 Support Resolution &amp; Ticket Dispatch</p>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-red-500/10 border border-red-500/20 rounded-xl text-red-400 text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="p-3 bg-green-500/10 border border-green-500/20 rounded-xl text-green-300 text-xs font-bold">
          {success}
        </div>
      )}

      {/* Direct Telegram Support */}
      <a
        href={safeString(settings?.telegramSupport, "https://t.me")}
        target="_blank"
        rel="noopener noreferrer"
        className="bg-[#0D1425] hover:bg-[#0D1425]/80 border border-slate-800/50 hover:border-red-500/40 rounded-[20px] p-4 flex items-center justify-between transition shadow-lg"
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-[#05070D] border border-slate-800 flex items-center justify-center text-red-500">
            <MessageCircle className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-black text-slate-100 uppercase tracking-wider">Official Telegram Desk</div>
            <div className="text-[10px] text-slate-400 font-bold uppercase">Direct support officer channel</div>
          </div>
        </div>
        <span className="text-[10px] font-black text-red-400 bg-red-500/10 border border-red-500/20 px-3 py-1 rounded-lg uppercase tracking-wider">Open Chat</span>
      </a>

      {activeTicketId && activeTicket ? (
        <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] p-5 shadow-xl space-y-4">
          <div className="flex justify-between items-center pb-3 border-b border-slate-800/60">
            <div>
              <span className="text-[10px] uppercase font-black text-red-500 tracking-wider block">Ticket Subject</span>
              <h4 className="font-bold text-slate-100 text-xs mt-0.5">{activeTicket.subject}</h4>
            </div>
            <button
              type="button"
              onClick={() => setActiveTicketId(null)}
              className="text-[10px] font-black uppercase text-slate-300 hover:text-white bg-[#05070D] border border-slate-800 px-3 py-1.5 rounded-xl transition"
            >
              Back
            </button>
          </div>

          <div className="space-y-3 max-h-64 overflow-y-auto pr-1 text-xs custom-scrollbar">
            <div className="bg-[#05070D] border border-slate-800/60 rounded-2xl p-3.5 max-w-[85%]">
              <span className="text-[10px] text-red-500 font-black uppercase tracking-wider block mb-1">My Inquiry</span>
              <p className="leading-relaxed text-slate-200">{activeTicket.message}</p>
              <span className="text-[10px] text-slate-500 block mt-2 font-mono">
                {formatSafeDate(activeTicket.createdAt)}
              </span>
            </div>

            {activeReplies.map((reply, index) => (
              <div
                key={index}
                className={`p-3.5 rounded-2xl max-w-[85%] text-xs border ${
                  reply?.sender === "admin"
                    ? "bg-green-500/5 text-slate-200 ml-auto border-green-500/20"
                    : "bg-[#05070D] text-slate-200 border-slate-800/60"
                }`}
              >
                <span className={`text-[10px] font-black uppercase tracking-wider block mb-1 ${
                  reply?.sender === "admin" ? "text-green-400" : "text-red-500"
                }`}>
                  {reply?.sender === "admin" ? "Support Officer" : "My Response"}
                </span>
                <p className="leading-relaxed">{safeString(reply?.message)}</p>
                <span className="text-[10px] text-slate-500 block mt-2 font-mono">
                  {formatSafeDate(reply?.createdAt)}
                </span>
              </div>
            ))}
          </div>

          <form onSubmit={handleSendReply} className="flex gap-2 pt-3 border-t border-slate-800/60">
            <input
              type="text"
              required
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Write a reply..."
              className="flex-1 bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-3.5 py-2.5 text-xs text-slate-200 placeholder:text-slate-600 outline-none transition font-semibold"
            />
            <button
              type="submit"
              className="px-4 py-2.5 bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-400 hover:to-rose-500 text-white font-black rounded-xl transition shrink-0 active:scale-95"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] p-5 shadow-xl space-y-4">
            <h3 className="text-[11px] uppercase font-black tracking-widest text-slate-100 flex items-center gap-2">
              <MessageSquarePlus className="w-4 h-4 text-red-500" /> Submit Support Ticket
            </h3>

            <form onSubmit={handleCreateTicket} className="space-y-3 text-xs">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Subject *</label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Deposit UTR verification / Payout inquiry"
                  className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-3.5 py-2.5 text-slate-200 placeholder:text-slate-600 outline-none transition font-semibold"
                />
              </div>

              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-wider mb-1">Message *</label>
                <textarea
                  required
                  rows={3}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Include your username, UTR or transaction reference for faster resolution."
                  className="w-full bg-[#05070D] border border-slate-800 focus:border-red-500/40 rounded-xl px-3.5 py-2.5 text-slate-200 placeholder:text-slate-600 outline-none transition resize-none font-semibold"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-gradient-to-r from-red-500 to-rose-600 hover:from-red-400 hover:to-rose-500 active:scale-95 text-white font-black py-3.5 px-4 rounded-2xl shadow-xl transition text-xs uppercase tracking-wider disabled:opacity-60"
              >
                {loading ? "Submitting..." : "Register Support Ticket"}
              </button>
            </form>
          </div>

          <div className="bg-[#0D1425] border border-slate-800/50 rounded-[24px] shadow-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-800/60 flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-red-500" />
              <h3 className="text-[11px] uppercase font-black tracking-widest text-slate-100">
                Ticket History ({tickets.length})
              </h3>
            </div>

            <div className="divide-y divide-slate-800/50">
              {tickets.length === 0 ? (
                <p className="text-xs text-slate-500 font-bold text-center py-6">No support tickets submitted.</p>
              ) : (
                tickets.map((t, idx) => (
                  <button
                    key={t?.id || `tkt-${idx}`}
                    type="button"
                    onClick={() => t?.id && setActiveTicketId(t.id)}
                    className="w-full px-5 py-3.5 hover:bg-[#05070D]/50 text-left transition flex justify-between items-center gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-slate-100 text-xs truncate">{safeString(t?.subject, "Support Inquiry")}</div>
                      <p className="text-[11px] text-slate-400 truncate mt-0.5">{safeString(t?.message)}</p>
                      <div className="text-[10px] text-slate-500 font-mono mt-1">{formatSafeDate(t?.createdAt)}</div>
                    </div>

                    <span className={`text-[9px] px-2.5 py-0.5 rounded-full border font-black uppercase tracking-wider shrink-0 ${
                      t?.status === "open"
                        ? "bg-red-500/10 text-red-400 border-red-500/20"
                        : "bg-green-500/10 text-green-400 border-green-500/20"
                    }`}>
                      {safeString(t?.status, "open")}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
