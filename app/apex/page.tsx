import { redirect } from "next/navigation";
import { ApexDashboard } from "@/components/apex/dashboard";
import { isAuthed } from "@/lib/auth";
import { liveClosedTrades, type ApexCloseRow } from "@/lib/apex-closes";
import { snapshotClosedTrades } from "@/lib/apex-snapshot";
import { volumeFills, type VolumeFill } from "@/lib/apex-volume";
import { PANEL_CLOSES_SINCE_MS, closesSincePanelStart } from "@/lib/closed-window";
import { fetchKrakenHistory } from "@/lib/kraken-history";
import { closedTradeBook } from "@/lib/recent-closes";

export const dynamic = "force-dynamic";

export default async function ApexPage() {
  if (!(await isAuthed())) redirect("/login");

  const configured = Boolean(process.env.KRAKEN_FUTURES_API_KEY && process.env.KRAKEN_FUTURES_API_SECRET);
  let closes: ApexCloseRow[] = snapshotClosedTrades();
  let live = false;
  let fills: VolumeFill[] | null = null;
  if (configured) {
    try {
      const history = await fetchKrakenHistory({ since: PANEL_CLOSES_SINCE_MS, pageCap: 80, paceMs: 200 });
      if (history.ok) {
        fills = volumeFills(history.fills, history.ledger);
        const trades = liveClosedTrades(closesSincePanelStart(closedTradeBook(history.fills, history.ledger).trips));
        if (trades.length) {
          closes = trades;
          live = true;
        }
      }
    } catch {
      closes = snapshotClosedTrades();
      fills = null;
    }
  }
  return <ApexDashboard initialCloses={closes} liveCloses={live} initialFills={fills} />;
}
