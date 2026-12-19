import assert from "node:assert/strict";
import test from "node:test";
import { walletRows } from "../lib/apex-live.ts";

type Acc = Parameters<typeof walletRows>[0];
type Spot = Parameters<typeof walletRows>[1];
type Earn = Parameters<typeof walletRows>[2];

const account = (extra: Record<string, unknown> = {}) =>
  ({ connected: true, portfolioValue: 1000, availableMargin: 400, usdcWallet: null, usdcSource: null, staleAt: null, ...extra }) as unknown as Acc;
const spot = (totalUsd: number | null) => ({ connected: totalUsd != null, totalUsd }) as unknown as Spot;
const earn = (totalUsd: number | null) => ({ connected: totalUsd != null, totalUsd }) as unknown as Earn;
const total = (rows: ReturnType<typeof walletRows>) => rows.find((row) => row.name === "Total balance");

test("Total balance replaces the USDC wallet row and combines every wallet", () => {
  const rows = walletRows(account({ usdcWallet: 50, usdcSource: "cash" }), spot(200), earn(30));
  assert.equal(rows.some((row) => /USDC/.test(row.name)), false);
  assert.equal(rows[rows.length - 1].name, "Total balance");
  assert.equal(total(rows)?.amount, 1000 + 200 + 30 + 50);
  assert.equal(total(rows)?.note, null);
});

test("Available margin and a flex USDC balance are not counted twice", () => {
  assert.equal(total(walletRows(account({ usdcWallet: 50, usdcSource: "flex" }), spot(200), earn(30)))?.amount, 1230);
});

test("Total balance says which wallets are missing, and is unavailable when none are known", () => {
  const partial = total(walletRows(account(), spot(null), earn(30)));
  assert.equal(partial?.amount, 1030);
  assert.equal(partial?.note, "excl. Spot");
  const none = total(walletRows(null, null, null));
  assert.equal(none?.amount, null);
  assert.equal(none?.note, "Unavailable");
});

test("staked coins in the spot balance are not counted twice when Earn is known", () => {
  const spotWithEarn = {
    connected: true,
    totalUsd: 8216.67,
    assets: [
      { asset: "USDC.F", balance: 8016.67, usd: 8016.67 },
      { asset: "DOT.S", balance: 10, usd: 40 },
      { asset: "USDC", balance: 150, usd: 150 },
      { asset: "AAPLx.T", balance: 0.05, usd: 10 },
    ],
  } as unknown as Spot;
  const rows = walletRows(account(), spotWithEarn, earn(8056.67));
  assert.equal(rows.find((row) => row.name === "Spot Wallet")?.amount, 160);
  assert.equal(total(rows)?.amount, 1000 + 160 + 8056.67);
  const noEarn = walletRows(account(), spotWithEarn, earn(null));
  assert.equal(noEarn.find((row) => row.name === "Spot Wallet")?.amount, 8216.67, "without an Earn total nothing is dropped");
});
