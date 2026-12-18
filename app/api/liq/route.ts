import { NextRequest, NextResponse } from "next/server";
import { getLiqClusters } from "@/lib/liq-clusters-server";
import { requireUser } from "@/lib/guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** BTC liquidation clusters (Hyperliquid on-chain liquidation prices), for the top strip. Answers at once with the last saved snapshot. */
export async function GET(request: NextRequest) {
  const denied = requireUser(request);
  if (denied) return denied;
  const liq = getLiqClusters(); // never waits for a rebuild
  return NextResponse.json({ liq }, { headers: { "cache-control": "private, max-age=120" } });
}
