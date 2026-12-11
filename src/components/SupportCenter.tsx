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
          <h2 className="text-sm font-bold text-[#EAECEF] uppercase tracking-wider">PRIORITY SUPPORT DESK</h2>
          <p className="text-[11px] text-[#848E9C]">24/7 Treasury Resolution &amp; Ticket Dispatch</p>
        </div>
      </div>

      {error && (
        <div className="p-3 bg-[#F6465D]/10 border border-[#F6465D]/30 rounded-xl text-[#F6465D] text-xs font-medium flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="p-3 bg-[#0ECB81]/10 border border-[#0ECB81]/30 rounded-xl text-[#0ECB81] text-xs font-medium">
          {success}
        </div>
      )}

      {/* Direct Telegram Support */}
      <a
        href={safeString(settings?.telegramSupport, "https://t.me")}
        target="_blank"
        rel="noopener noreferrer"
        className="bg-[#161A1E] hover:bg-[#1E2329] border border-[#2B3139] hover:border-[#FCD535]/40 rounded-xl p-4 flex items-center justify-between transition"
      >
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-[#0B0E11] border border-[#2B3139] flex items-center justify-center text-[#FCD535]">
            <MessageCircle className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold text-[#EAECEF] uppercase tracking-wider">Official Telegram Desk</div>
            <div className="text-[11px] text-[#848E9C]">Direct officer response channel</div>
          </div>
        </div>
        <span className="text-[11px] font-bold text-[#FCD535] uppercase">Open Chat</span>
      </a>

      {activeTicketId && activeTicket ? (
        <div className="bg-[#161A1E] border border-[#2B3139] rounded-xl p-5 space-y-4">
          <div className="flex justify-between items-center pb-3 border-b border-[#2B3139]">
            <div>
              <span className="text-[10px] uppercase font-bold text-[#FCD535] tracking-wider block">Ticket Subject</span>
              <h4 className="font-bold text-[#EAECEF] text-xs mt-0.5">{activeTicket.subject}</h4>
            </div>
            <button
              type="button"
              onClick={() => setActiveTicketId(null)}
              className="text-[11px] font-bold uppercase text-[#848E9C] hover:text-[#EAECEF] bg-[#0B0E11] border border-[#2B3139] px-3 py-1.5 rounded-lg"
            >
              Back
            </button>
          </div>

          <div className="space-y-3 max-h-64 overflow-y-auto pr-1 text-xs custom-scrollbar">
            <div className="bg-[#0B0E11] border border-[#2B3139] rounded-lg p-3.5 max-w-[85%]">
              <span className="text-[10px] text-[#FCD535] font-bold uppercase tracking-wider block mb-1">My Inquiry</span>
              <p className="leading-relaxed text-[#EAECEF]">{activeTicket.message}</p>
              <span className="text-[10px] text-[#848E9C] block mt-2 font-mono">
                {formatSafeDate(activeTicket.createdAt)}
              </span>
            </div>

            {activeReplies.map((reply, index) => (
              <div
                key={index}
                className={`p-3.5 rounded-lg max-w-[85%] text-xs border ${
                  reply?.sender === "admin"
                    ? "bg-[#0ECB81]/5 text-[#EAECEF] ml-auto border-[#0ECB81]/30"
                    : "bg-[#0B0E11] text-[#EAECEF] border-[#2B3139]"
                }`}
              >
                <span className={`text-[10px] font-bold uppercase tracking-wider block mb-1 ${
                  reply?.sender === "admin" ? "text-[#0ECB81]" : "text-[#FCD535]"
                }`}>
                  {reply?.sender === "admin" ? "Treasury Officer" : "My Response"}
                </span>
                <p className="leading-relaxed">{safeString(reply?.message)}</p>
                <span className="text-[10px] text-[#848E9C] block mt-2 font-mono">
                  {formatSafeDate(reply?.createdAt)}
                </span>
              </div>
            ))}
          </div>

          <form onSubmit={handleSendReply} className="flex gap-2 pt-3 border-t border-[#2B3139]">
            <input
              type="text"
              required
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              placeholder="Write a reply..."
              className="flex-1 bg-[#0B0E11] border border-[#2B3139] focus:border-[#FCD535] rounded-lg px-3.5 py-2 text-xs text-[#EAECEF] outline-none transition"
            />
            <button
              type="submit"
              className="px-4 py-2 bg-[#FCD535] hover:bg-[#FCD535]/90 text-[#0B0E11] font-bold rounded-lg transition shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-[#161A1E] border border-[#2B3139] rounded-xl p-5 space-y-4">
            <h3 className="text-xs uppercase font-bold tracking-wider text-[#EAECEF] flex items-center gap-2">
              <MessageSquarePlus className="w-4 h-4 text-[#FCD535]" /> Submit Support Ticket
            </h3>

            <form onSubmit={handleCreateTicket} className="space-y-3 text-xs">
              <div>
                <label className="block text-[#848E9C] font-semibold mb-1">Subject *</label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Deposit UTR verification / Payout inquiry"
                  className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#FCD535] rounded-lg px-3.5 py-2.5 text-[#EAECEF] outline-none transition"
                />
              </div>

              <div>
                <label className="block text-[#848E9C] font-semibold mb-1">Message *</label>
                <textarea
                  required
                  rows={3}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Include your username, UTR or transaction reference for faster resolution."
                  className="w-full bg-[#0B0E11] border border-[#2B3139] focus:border-[#FCD535] rounded-lg px-3.5 py-2.5 text-[#EAECEF] outline-none transition resize-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-[#FCD535] hover:bg-[#FCD535]/90 text-[#0B0E11] font-bold py-2.5 px-4 rounded-lg transition text-xs uppercase tracking-wider"
              >
                {loading ? "Submitting..." : "Register Support Ticket"}
              </button>
            </form>
          </div>

          <div className="bg-[#161A1E] border border-[#2B3139] rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[#2B3139] flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#FCD535]" />
              <h3 className="text-xs uppercase font-bold tracking-wider text-[#EAECEF]">
                Ticket History ({tickets.length})
              </h3>
            </div>

            <div className="divide-y divide-[#2B3139]">
              {tickets.length === 0 ? (
                <p className="text-xs text-[#848E9C] text-center py-6">No support tickets submitted.</p>
              ) : (
                tickets.map((t, idx) => (
                  <button
                    key={t?.id || `tkt-${idx}`}
                    type="button"
                    onClick={() => t?.id && setActiveTicketId(t.id)}
                    className="w-full px-4 py-3 hover:bg-[#1E2329] text-left transition flex justify-between items-center gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#EAECEF] text-xs truncate">{safeString(t?.subject, "Support Inquiry")}</div>
                      <p className="text-[11px] text-[#848E9C] truncate mt-0.5">{safeString(t?.message)}</p>
                      <div className="text-[10px] text-[#848E9C] font-mono mt-1">{formatSafeDate(t?.createdAt)}</div>
                    </div>

                    <span className={`text-[10px] px-2.5 py-0.5 rounded border font-bold uppercase shrink-0 ${
                      t?.status === "open"
                        ? "bg-[#FCD535]/10 text-[#FCD535] border-[#FCD535]/30"
                        : "bg-[#0ECB81]/10 text-[#0ECB81] border-[#0ECB81]/30"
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
