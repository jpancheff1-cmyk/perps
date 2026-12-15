import { NextRequest, NextResponse } from "next/server";
import { getSnapshot } from "@/lib/account-poller";
import { readFeed } from "@/lib/activity-store";
import { loadRecentCloses } from "@/lib/recent-closes";
import { readEquity } from "@/lib/equity-store";
import { getFuturesQuotes, getTickerPrices } from "@/lib/futures-quotes";
import { getMarketLiquidations } from "@/lib/market-liqs";
import { getSignalWatch } from "@/lib/signal-poller";
import { coinFromPerp } from "@/lib/universe";
import { chatRelayConfigured } from "@/lib/chat";
import { requireUser } from "@/lib/guard";
import { forceStopArmed } from "@/lib/kraken-trade";
import { getFuturesProfit } from "@/lib/futures-profit";
import { readStrategyBoard } from "@/lib/strategy-board-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = requireUser(request);
  if (denied) return denied;
  const snapshot = await getSnapshot();
  const feed = readFeed();
  const [marketLiqs, quotes, tickerPrices] = await Promise.all([
    getMarketLiquidations(snapshot.account.positions.map((position) => position.symbol)),
    getFuturesQuotes(),
    getTickerPrices(),
  ]);
  const signals = await getSignalWatch(snapshot.account.positions.filter((position) => position.size).map((position) => coinFromPerp(position.symbol)));
  const futuresProfit = await getFuturesProfit(
    snapshot.account.connected ? snapshot.account.portfolioValue : null,
    snapshot.account.connected ? snapshot.account.unrealizedPnl : null,
  );
  const closes = await loadRecentCloses();
  return NextResponse.json(
    {
      ...snapshot,
      items: feed.items,
      trades: feed.trades,
      recentCloses: closes.trades,
      lastFillAt: closes.lastFillAt,
      volumeFills: closes.volumeFills,
      equity: readEquity(),
      marketLiqs,
      quotes: quotes.quotes,
      quotesAt: quotes.quotes.length ? quotes.at : null,
      tickerPrices: tickerPrices.prices,
      signals,
      strategyBoard: readStrategyBoard(),
      serverTime: Date.now(),
      chatRelay: chatRelayConfigured(),
      forceStopArmed: forceStopArmed(),
      futuresProfit,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
