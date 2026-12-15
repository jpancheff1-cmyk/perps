import { Plus_Jakarta_Sans } from "next/font/google";
import { ApexDashboard } from "@/components/apex/dashboard";
import { liveClosedTrades, type ApexCloseRow } from "@/lib/apex-closes";
import { snapshotClosedTrades } from "@/lib/apex-snapshot";
import type { VolumeFill } from "@/lib/apex-volume";
import { loadRecentCloses } from "@/lib/recent-closes";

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
      const book = await loadRecentCloses();
      if (book.trades.length) {
        closes = liveClosedTrades(book.trades);
        live = true;
      }
      if (book.volumeFills != null) fills = book.volumeFills;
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
