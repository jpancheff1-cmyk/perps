import { ApexDashboard } from "@/components/apex/dashboard";
import { loadRecentCloses } from "@/lib/recent-closes";
import type { RecentClose } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function ApexPage() {
  const configured = Boolean(process.env.KRAKEN_FUTURES_API_KEY && process.env.KRAKEN_FUTURES_API_SECRET);
  let closes: RecentClose[] = [];
  let notice: string | null = null;
  if (!configured) {
    notice = "Live Kraken history is not available here. Closed trades use the desk loader and stay empty instead of sample rows.";
  } else {
    try {
      closes = (await loadRecentCloses()).trades;
    } catch {
      notice = "The desk closed-trades read failed. No rows were added.";
    }
  }
  return <ApexDashboard initialCloses={closes} closesNotice={notice} />;
}
