import { ApexDashboard } from "@/components/apex/dashboard";
import { liveClosedTrades, snapshotClosedTrades, type ApexCloseRow } from "@/lib/apex-closes";
import { loadRecentCloses } from "@/lib/recent-closes";

export const dynamic = "force-dynamic";

export default async function ApexPage() {
  const configured = Boolean(process.env.KRAKEN_FUTURES_API_KEY && process.env.KRAKEN_FUTURES_API_SECRET);
  let closes: ApexCloseRow[] = snapshotClosedTrades();
  let live = false;
  if (configured) {
    try {
      const trades = liveClosedTrades((await loadRecentCloses()).trades);
      if (trades.length) {
        closes = trades;
        live = true;
      }
    } catch {
      closes = snapshotClosedTrades();
    }
  }
  return <ApexDashboard initialCloses={closes} liveCloses={live} />;
}
