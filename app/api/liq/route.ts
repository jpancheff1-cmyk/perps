import { NextRequest, NextResponse } from "next/server";
import { getLiqClusters } from "@/lib/liq-clusters";
import { requireUser } from "@/lib/guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** BTC liquidation clusters (Hyperliquid on-chain liquidation prices of the largest accounts), for the top strip. */
export async function GET(request: NextRequest) {
  const denied = requireUser(request);
  if (denied) return denied;
  const liq = await getLiqClusters();
  return NextResponse.json({ liq }, { headers: { "cache-control": "private, max-age=120" } });
}
