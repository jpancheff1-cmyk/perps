import { Plus_Jakarta_Sans } from "next/font/google";
import { ApexDashboard } from "@/components/apex/dashboard";
import { liveClosedTrades, type ApexCloseRow } from "@/lib/apex-closes";
import { snapshotClosedTrades } from "@/lib/apex-snapshot";
import { readRememberedFees, writeRememberedFees } from "@/lib/apex-fee-store";
import { rememberedFees, retainKnownFees, volumeFills, type VolumeFill } from "@/lib/apex-volume";
import { PANEL_CLOSES_SINCE_MS, closesSincePanelStart } from "@/lib/closed-window";
import { fetchKrakenHistory } from "@/lib/kraken-history";
import { closedTradeBook } from "@/lib/recent-closes";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

/** The Mission Control home screen. Same layout at / and /apex. */
export async function MissionDashboard() {
  const configured = Boolean(process.env.KRAKEN_FUTURES_API_KEY && process.env.KRAKEN_FUTURES_API_SECRET);
  let closes: ApexCloseRow[] = snapshotClosedTrades();
  let live = false;
  let fills: VolumeFill[] | null = null;
  if (configured) {
    try {
      const history = await fetchKrakenHistory({ since: PANEL_CLOSES_SINCE_MS, pageCap: 80, paceMs: 200 });
      if (history.ok) {
        const priced = volumeFills(history.fills, history.ledger);
        const logFailed = Boolean(history.warning);
        fills = retainKnownFees(priced, logFailed, logFailed ? readRememberedFees() : null);
        if (!logFailed) writeRememberedFees(rememberedFees(priced));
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
  return (
    <div className={`${jakarta.className} apex-root`}>
      <ApexDashboard initialCloses={closes} liveCloses={live} initialFills={fills} />
    </div>
  );
}
