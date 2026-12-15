import fs from "fs";
import path from "path";

let rememberedMemory: Record<string, number> | null = null;

function feeFile() {
  return path.join(process.env.DATA_DIR || path.join(process.cwd(), "data"), "apex-fees.json");
}

export function resetRememberedFeesForTests() {
  rememberedMemory = null;
}

/** Last fees read from a successful account log. Null when this process has never stored one. */
export function readRememberedFees(): Record<string, number> | null {
  if (rememberedMemory) return rememberedMemory;
  try {
    const parsed = JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ feeFile(), "utf8")) as { fees?: Record<string, unknown> };
    const fees: Record<string, number> = {};
    for (const [id, value] of Object.entries(parsed?.fees ?? {})) {
      if (typeof value === "number" && Number.isFinite(value)) fees[id] = value;
    }
    rememberedMemory = Object.keys(fees).length ? fees : null;
    return rememberedMemory;
  } catch {
    return null;
  }
}

export function writeRememberedFees(fees: Record<string, number>) {
  rememberedMemory = fees;
  try {
    const target = feeFile();
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = `${target}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ fees }));
    fs.renameSync(tmp, target);
  } catch {
    /* The memory copy still covers later reads in this process. */
  }
}
