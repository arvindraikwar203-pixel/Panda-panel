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
  status: string;
  timeAgo: string;
}

interface LiveActivityTickerProps {
  activities?: LiveActivity[];
  isLocked?: boolean;
}

export default function LiveActivityTicker({ activities: propsActivities, isLocked: propsIsLocked }: LiveActivityTickerProps) {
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
      const interval = setInterval(fetchLiveActivity, 5000);
      return () => clearInterval(interval);
    }
  }, [propsActivities]);

  const rawActivities = propsActivities !== undefined ? propsActivities : internalActivities;
  const activities = Array.isArray(rawActivities) ? rawActivities.filter(Boolean) : [];
  const locked = propsIsLocked !== undefined ? propsIsLocked : isLocked;

  if (!activities.length && !locked) return null;

  return (
    <section className="bg-[#161A1E] border border-[#2B3139] rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-[#2B3139] flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-[#FCD535]" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#EAECEF]">
            LIVE SETTLEMENT FEED
          </h3>
        </div>
        <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#0ECB81]/10 border border-[#0ECB81]/30 text-[#0ECB81] text-[10px] font-bold uppercase tracking-wider">
          <span className="w-1.5 h-1.5 rounded-full bg-[#0ECB81] animate-pulse" />
          LIVE
        </span>
      </div>

      {locked ? (
        <div className="p-8 flex flex-col items-center justify-center text-center space-y-2.5 bg-[#0B0E11]/40">
          <div className="w-11 h-11 rounded-xl bg-[#161A1E] border border-[#2B3139] flex items-center justify-center text-[#FCD535]">
            <Lock className="w-5 h-5" />
          </div>
          <h4 className="text-xs font-bold text-[#EAECEF] uppercase tracking-wider">
            LIVE ORDERBOOK FEED LOCKED
          </h4>
          <p className="text-[11px] text-[#848E9C] font-medium">
            Complete a ₹2,000 activation deposit to unlock real-time settlement telemetry.
          </p>
        </div>
      ) : (
        <div className="divide-y divide-[#2B3139] max-h-[260px] overflow-y-auto custom-scrollbar">
          <AnimatePresence mode="popLayout">
            {activities.length === 0 ? (
              <p className="text-xs text-[#848E9C] text-center py-6">No recent live activity.</p>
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
                    className="flex items-center justify-between px-4 py-3 hover:bg-[#1E2329] transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center border shrink-0 ${
                          isDeposit
                            ? "bg-[#0ECB81]/10 border-[#0ECB81]/25 text-[#0ECB81]"
                            : "bg-[#F6465D]/10 border-[#F6465D]/25 text-[#F6465D]"
                        }`}
                      >
                        {isDeposit ? (
                          <ArrowDownLeft className="w-4 h-4" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#EAECEF] truncate">
                          {safeString(activity?.username, "Member")}
                        </div>
                        <div className="text-[11px] text-[#848E9C]">
                          {safeType} <span className="text-[#0ECB81]">Verified</span>
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 ml-3">
                      <div
                        className={`font-mono font-bold text-xs tabular-nums ${
                          isDeposit ? "text-[#0ECB81]" : "text-[#F6465D]"
                        }`}
                      >
                        {isDeposit ? "+" : "-"}₹{safeAmount.toLocaleString("en-IN")}
                      </div>
                      <div className="text-[10px] text-[#848E9C] font-mono">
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
  );
}
