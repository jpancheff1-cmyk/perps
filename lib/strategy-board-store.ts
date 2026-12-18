import fs from "fs";
import path from "path";
import { strategyBoard, strategyTodayView, type StoredStrategyBoard, type StrategyBoardView } from "./strategy-board";

const EMPTY: StoredStrategyBoard = { generated_at: null, day_start: null, strategies: [] };

let cache: StoredStrategyBoard | null = null;

function persistent() {
  return Boolean(process.env.DATA_DIR);
}

function file() {
  return path.join(process.env.DATA_DIR || "", "strategy-board.json");
}

export function resetStrategyBoardForTests() {
  cache = null;
}

function readStored(): StoredStrategyBoard {
  if (cache) return cache;
  if (!persistent()) {
    cache = EMPTY;
    return cache;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ file(), "utf8")) as StoredStrategyBoard;
    cache = parsed && Array.isArray(parsed.strategies) ? parsed : EMPTY;
  } catch {
    cache = EMPTY;
  }
  return cache;
}

export function readStrategyBoard(): StrategyBoardView {
  const stored = readStored();
  return { generated_at: stored.generated_at, rows: strategyBoard(stored), health: stored.health ?? null, today: strategyTodayView(stored.today), receivedAt: stored.received_at ?? null, positions: stored.positions ?? [], regime: stored.regime ?? null, caps: stored.caps ?? null };
}

export function writeStrategyBoard(board: StoredStrategyBoard) {
  cache = board;
  if (!persistent()) return;
  const target = file();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(board));
  fs.renameSync(tmp, target);
}
