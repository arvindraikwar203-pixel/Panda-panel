import { apiFetch } from "../lib/api";
import { useState, useEffect } from "react";
import { Transaction } from "../types";

interface Activity {
  id: string;
  username: string;
  type: "deposit" | "withdrawal";
  amount: number;
  status: string;
  timeAgo: string;
}

export function useLiveActivity() {
  const [activities, setActivities] = useState<Activity[]>([]);
  const [isLocked, setIsLocked] = useState(true);
  const [loading, setLoading] = useState(false);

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
        return; // Skip if response is not JSON (e.g., auth proxy HTML)
      }
      
      const data = await response.json();
      if (data.isLocked !== undefined) setIsLocked(data.isLocked);
      if (data.activities) setActivities(data.activities);
    } catch (err) {
      console.error("Error loading live activity", err);
    }
  };

  useEffect(() => {
    fetchLiveActivity();
    const interval = setInterval(fetchLiveActivity, 5000);
    return () => clearInterval(interval);
  }, []);

  return { activities, isLocked, refresh: fetchLiveActivity };
}
