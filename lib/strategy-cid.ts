/** Map a Kraken client order id to a live desk strategy. Exit suffixes are ignored. te-man- ids are manual. */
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
  bc: "bounce_catch",
  w2: "btc_w2b",
  b2: "bounce_catch_v2",
  er: "ema20_reclaim",
  sq: "squeeze_g7",
  s4: "squeeze_g4",
  ab: "adx_brk",
  ik: "ichi_tk",
  dh: "div_hbear",
  e5: "ema50_rej",
  lhd: "lh_daily",
  rr: "rs_rot_h5",
};

/** te-fade-AAVE-20261203180004, te-cu-ETH-…-sl, te-ab-…-tp, te-lhd-…-close, te-rr-…-trail, te-bc-…, te-w2-…, te-b2-…, te-er-…, te-sq-…, te-s4-…, and the other tagged prefixes. lhd is before lh so the daily tag is not read as short_lh. */
const TAGGED_RE = /^te-(fade|cu|t8|o1|o2|o3|lhd|lh|sf|cl|tm|tl|vr|dc|cb|bc|w2|b2|er|sq|s4|ab|ik|dh|e5|rr)-[A-Z0-9]+-\d{14}(?:-.*)?$/;
/** 4h trend entries are te-<COIN>-<TS> with no strategy tag. Lowercase tags (te-man-, te-eth-scalp-…) do not match. */
const TREND_RE = /^te-[A-Z0-9]+-\d{14}(?:-.*)?$/;

export function strategyFromCliOrdId(cid: string | null | undefined): string | null {
  if (!cid) return null;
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
