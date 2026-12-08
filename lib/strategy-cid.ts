import { baseCid } from "./manual-fills";

/** The 5 Dec XRP short was sent with a te-man- cid but it is the trend_off3 trade. */
const ALLOWED_STRATEGY: Record<string, string> = {
  "te-man-XRP-20261205005610": "trend_off3",
};

/** Map a Kraken client order id to a live desk strategy. Exit suffixes are ignored. */
const TAGGED: Record<string, string> = {
  fade: "bb_fade",
  cu: "btc_catchup",
  t8: "trend_8h",
  o1: "trend_off1",
  o2: "trend_off2",
  o3: "trend_off3",
  lh: "short_lh",
  sf: "short_fund",
  cl: "cap_long",
  tm: "tsmom",
  tl: "tsmom_long",
  vr: "vwap_rej",
  dc: "donchian55",
  cb: "cap_bounce",
};

/** te-fade-AAVE-20261203180004, te-cu-ETH-…-sl, te-vr-…-tstop, te-dc-…-trail, and the other tagged live prefixes. */
const TAGGED_RE = /^te-(fade|cu|t8|o1|o2|o3|lh|sf|cl|tm|tl|vr|dc|cb)-[A-Z0-9]+-\d{14}(?:-.*)?$/;
/** 4h trend entries are te-<COIN>-<TS> with no strategy tag. Lowercase tags (te-man-, te-eth-scalp-…) do not match. */
const TREND_RE = /^te-[A-Z0-9]+-\d{14}(?:-.*)?$/;

export function strategyFromCliOrdId(cid: string | null | undefined): string | null {
  if (!cid) return null;
  const allowed = ALLOWED_STRATEGY[baseCid(cid)];
  if (allowed) return allowed;
  const tagged = TAGGED_RE.exec(cid);
  if (tagged) return TAGGED[tagged[1]] ?? null;
  if (TREND_RE.test(cid)) return "trend";
  return null;
}

/** First mapped id in fill order. A trip's entry, TP, SL and mclose cids share a prefix. */
export function strategyFromCliOrdIds(cids: readonly (string | null | undefined)[]): string | null {
  for (const cid of cids) {
    const id = strategyFromCliOrdId(cid);
    if (id) return id;
  }
  return null;
}
