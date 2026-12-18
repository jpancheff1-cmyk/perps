import { NextRequest, NextResponse } from "next/server";
import { getCoinLogos } from "@/lib/coin-logos";
import { requireUser } from "@/lib/guard";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** { logos: { TICKER: url } } for coins without a real logo in public/coins. Cached a day on the server. */
export async function GET(request: NextRequest) {
  const denied = requireUser(request);
  if (denied) return denied;
  const logos = await getCoinLogos();
  return NextResponse.json({ logos }, { headers: { "cache-control": "private, max-age=3600" } });
}
