import { apiFetch } from "../lib/api";
import React, { useEffect, useState } from "react";
import { ArrowUpRight, ArrowDownLeft, Lock, Activity } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { safeNumber, safeString } from "../lib/safeFormat";

interface LiveActivity {
  id: string;
  username: string;
  type: "deposit" | "withdrawal";
  amount: number;
  commission?: number;
  status: string;
  timestamp?: string;
  timeAgo: string;
}

interface LiveActivityTickerProps {
  activities?: LiveActivity[];
  isLocked?: boolean;
  keepVisibleWhenEmpty?: boolean;
}

export default function LiveActivityTicker({ activities: propsActivities, isLocked: propsIsLocked, keepVisibleWhenEmpty = false }: LiveActivityTickerProps) {
  const [internalActivities, setInternalActivities] = useState<LiveActivity[]>([]);
  const [isLocked, setIsLocked] = useState(true);

  const fetchLiveActivity = async () => {
    try {
      const response = await apiFetch("/api/live-activity", {
        headers: {
          "Authorization": `Bearer ${localStorage.getItem("panda_token") || ""}`
        }
      });

      if (!response.ok) return;

      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) {
        return;
      }

      const data = await response.json();
      if (data.isLocked !== undefined) setIsLocked(data.isLocked);
      if (data.activities) setInternalActivities(data.activities);
    } catch (err) {
      console.error("Error loading live activity ticker", err);
    }
  };

  useEffect(() => {
    if (propsActivities === undefined) {
      fetchLiveActivity();
    }
  }, [propsActivities]);

  const rawActivities = propsActivities !== undefined ? propsActivities : internalActivities;
  const activities = Array.isArray(rawActivities) ? rawActivities.filter(Boolean) : [];
  const locked = propsIsLocked !== undefined ? propsIsLocked : isLocked;

  if (!activities.length && !locked && !keepVisibleWhenEmpty) return null;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 min-w-0">
          <Activity className="w-3.5 h-3.5 text-red-500 shrink-0" />
          <h3 className="text-[11px] font-black text-slate-100 uppercase tracking-widest truncate">
            LIVE ACTIVITY
          </h3>
        </div>
        <div className="bg-red-600 px-2 py-0.5 rounded-full flex items-center gap-1 shrink-0">
          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
          <span className="text-[8px] font-black text-white uppercase">LIVE</span>
        </div>
      </div>

      <section className="bg-slate-900/40 border border-slate-800/60 rounded-3xl overflow-hidden">
        {locked ? (
          <div className="p-5 flex flex-col items-center justify-center text-center space-y-2.5 min-h-[180px]">
            <div className="w-10 h-10 rounded-xl bg-[#05070D] border border-slate-800 flex items-center justify-center text-red-500">
              <Lock className="w-4 h-4" />
            </div>
            <h4 className="text-[10px] font-black text-slate-100 uppercase tracking-wider">
              LIVE FEED LOCKED
            </h4>
            <p className="text-[10px] text-slate-400 font-bold leading-snug">
              Complete a ₹2,000 activation deposit to unlock real-time live records.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/50 max-h-[240px] min-h-[180px] overflow-y-auto custom-scrollbar">
            <AnimatePresence mode="popLayout">
              {activities.length === 0 ? (
                <div className="flex flex-col items-center justify-center text-center min-h-[180px] px-4 space-y-1.5">
                  <Activity className="w-4 h-4 text-red-500 animate-pulse" />
                  <p className="text-[10px] text-slate-300 font-black uppercase tracking-wider">Live Stream Active</p>
                  <p className="text-[9px] text-slate-500 font-bold">Incoming transactions appear every 5s...</p>
                </div>
              ) : (
                activities.map((activity, idx) => {
                  const isDeposit = activity?.type === "deposit";
                  const safeType = isDeposit ? "Deposit" : "Withdrawal";
                  const safeAmount = safeNumber(activity?.amount, 0);
                  return (
                    <motion.div
                      key={activity?.id || `live-${idx}`}
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="flex items-center justify-between px-3.5 py-2.5 hover:bg-slate-950/60 transition"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-xl flex items-center justify-center border shrink-0 ${
                            isDeposit
                              ? "bg-green-500/10 border-green-500/20 text-green-400"
                              : "bg-red-500/10 border-red-500/20 text-red-400"
                          }`}
                        >
                          {isDeposit ? (
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[11px] font-black text-slate-200 truncate">
                            {safeString(activity?.username, "Member")}
                          </div>
                          <div className="text-[9px] text-slate-500 font-bold uppercase tracking-tighter">
                            {safeType} · <span className="text-green-400">{safeString(activity?.status, "Verified")}</span>
                          </div>
                        </div>
                      </div>
                      <div className="text-right shrink-0 ml-2">
                        <div
                          className={`font-mono font-black text-[11px] tabular-nums ${
                            isDeposit ? "text-green-400" : "text-red-500"
                          }`}
                        >
                          {isDeposit ? "+" : "-"}₹{safeAmount.toLocaleString("en-IN")}
                        </div>
                        <div className="text-[9px] text-slate-500 font-mono">
                          {safeString(activity?.timeAgo, "Just now")}
                        </div>
                      </div>
                    </motion.div>
                  );
                })
              )}
            </AnimatePresence>
          </div>
        )}
      </section>
    </div>
  );
}
