import { NextRequest, NextResponse } from "next/server";
import { requireUser } from "@/lib/guard";
import { fetchClosedTradeSource } from "@/lib/kraken-history";
import { CLOSES_SINCE_MS, recentCloses } from "@/lib/recent-closes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Signed-in, read-only dump of the fills and account log behind Closed trades. */
export async function GET(request: NextRequest) {
  const denied = requireUser(request);
  if (denied) return denied;
  const source = await fetchClosedTradeSource(CLOSES_SINCE_MS);
  if (!source.ok) return NextResponse.json(source, { status: 502 });
  const trips = recentCloses(source.fills, source.ledger, CLOSES_SINCE_MS);
  return NextResponse.json(
    {
      since: "2026-11-01T00:00:00+02:00",
      sinceMs: CLOSES_SINCE_MS,
      truncated: source.truncated,
      warning: source.warning,
      fillCount: source.rawFills.length,
      logCount: source.rawLogs.length,
      fills: source.rawFills,
      logs: source.rawLogs,
      trips,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
