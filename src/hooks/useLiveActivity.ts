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

  const fetchLiveActivity = async (forceRefresh = false) => {
    try {
      const response = await apiFetch(forceRefresh ? "/api/live-activity?refresh=true" : "/api/live-activity", {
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
  }, []);

  return { activities, isLocked, refresh: fetchLiveActivity };
}
