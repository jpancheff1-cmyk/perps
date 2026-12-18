import { isManualCid } from "./manual-fills";
import { strategyFromCliOrdIds } from "./strategy-cid";

/**
 * Which strategy opened an open position, read from the client order ids of its linked orders
 * (entry, stop, take-profit: te-<tag>-<COIN>-<time>[-sl|-tp]). The same rule the Strategies card
 * uses to count open trades. Returns a strategy id, "manual" for Trading.exe manual trades
 * (te-man-...), or null when no linked order carries a tag (for example a position opened
 * straight on Kraken with no stop).
 */
export function positionStrategy(cids: readonly (string | null | undefined)[]): string | null {
  const id = strategyFromCliOrdIds(cids);
  if (id) return id;
  return cids.some((cid) => Boolean(cid) && (isManualCid(cid) || /^te-man-/i.test(String(cid).trim()))) ? "manual" : null;
}
