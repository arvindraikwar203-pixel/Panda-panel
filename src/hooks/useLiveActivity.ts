import { apiFetch } from "../lib/api";
import { useState, useEffect, useCallback } from "react";
import { LiveActivityItem } from "../types";

export function useLiveActivity() {
  const [activities, setActivities] = useState<LiveActivityItem[]>([]);
  const [isLocked, setIsLocked] = useState(true);

  const fetchLiveActivity = useCallback(async (forceRefresh = false) => {
    try {
      const response = await apiFetch(
        forceRefresh ? "/api/live-activity?refresh=true" : "/api/live-activity",
        {
          headers: {
            Authorization: `Bearer ${localStorage.getItem("panda_token") || ""}`,
          },
        }
      );

      if (!response.ok) return;

      const contentType = response.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) {
        return;
      }

      const data = await response.json();
      if (data.isLocked !== undefined) setIsLocked(Boolean(data.isLocked));
      if (Array.isArray(data.activities)) {
        setActivities(data.activities.filter(Boolean).slice(0, 20));
      }
    } catch (err) {
      console.error("Error loading live activity", err);
    }
  }, []);

  useEffect(() => {
    fetchLiveActivity(false);
  }, [fetchLiveActivity]);

  return {
    activities,
    setActivities,
    isLocked,
    setIsLocked,
    refresh: fetchLiveActivity,
  };
}
