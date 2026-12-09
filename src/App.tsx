import { useEffect, useState } from "react";
import AnalysisMaterialPage from "./pages/AnalysisMaterialPage";
import DashboardPage from "./pages/DashboardPage";
import MobileDashboardPage from "./pages/MobileDashboardPage";
import PredictionPage from "./pages/PredictionPage";
import RacesPage from "./pages/RacesPage";
import ReviewPage from "./pages/ReviewPage";
import { getJstOperationalDate, nextJstRetentionBoundary } from "./lib/predictionRetention";

const normalizeHashRoute = (hash: string) => {
  const value = hash.replace(/^#/, "").trim();
  if (!value) return "dashboard";
  return value;
};

function useAutoRefreshAtDateChange() {
  useEffect(() => {
    if (typeof window === "undefined") return;

    const getDateKey = () => getJstOperationalDate();

    const initialDateKey = getDateKey();

    const scheduleReloadAtNextBoundary = () => {
      const ms = nextJstRetentionBoundary() - Date.now();

      return window.setTimeout(() => {
        window.location.reload();
      }, ms);
    };

    const timeoutId = scheduleReloadAtNextBoundary();

    const handleVisibilityChange = () => {
      if (document.visibilityState !== "visible") return;
      if (getDateKey() !== initialDateKey) {
        window.location.reload();
      }
    };

    const handleFocus = () => {
      if (getDateKey() !== initialDateKey) {
        window.location.reload();
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", handleFocus);

    return () => {
      window.clearTimeout(timeoutId);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", handleFocus);
    };
  }, []);
}

export default function App() {
  useAutoRefreshAtDateChange();
  const [route, setRoute] = useState(() => normalizeHashRoute(window.location.hash));

  useEffect(() => {
    const onHashChange = () => {
      setRoute(normalizeHashRoute(window.location.hash));
    };

    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  if (route.startsWith("mobile-dashboard")) {
    return <MobileDashboardPage />;
  }

  if (route.startsWith("races-page")) {
    return <RacesPage />;
  }

  if (route.startsWith("prediction-page")) {
    return <PredictionPage />;
  }

  if (route.startsWith("review-page")) {
    return <ReviewPage />;
  }

  if (route.startsWith("analysis-material-page")) {
    return <AnalysisMaterialPage />;
  }

  return <DashboardPage />;
}
