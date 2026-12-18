import { NextRequest, NextResponse } from "next/server";
import { getBtcd } from "@/lib/btcd";
import { requireUser } from "@/lib/guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** BTC dominance (CoinMarketCap, closed UTC days) and the active WATCH / GO / LATE stage, for the top strip. */
export async function GET(request: NextRequest) {
  const denied = requireUser(request);
  if (denied) return denied;
  const btcd = await getBtcd();
  return NextResponse.json({ btcd }, { headers: { "cache-control": "private, max-age=300" } });
}
