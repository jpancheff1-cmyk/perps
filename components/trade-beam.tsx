"use client";

import { useEffect, useRef, useState } from "react";
import type { BeamTarget } from "@/lib/trade-beam";

type Shot = BeamTarget & { born: number };

const STAGGER = 280;
const EMERGE = 220;
const FLIGHT = 1000;
const LAND = 260;

type Chip = {
  id: string;
  coin: string;
  side: string;
  x: number;
  y: number;
  scale: number;
  opacity: number;
};

export function TradeBeam({ beams, reduced }: { beams: BeamTarget[]; reduced: boolean }) {
  const shots = useRef<Shot[]>([]);
  const seen = useRef(new Set<string>());
  const [chips, setChips] = useState<Chip[]>([]);

  useEffect(() => {
    const now = performance.now();
    let extra = 0;
    for (const beam of beams) {
      if (seen.current.has(beam.id)) continue;
      seen.current.add(beam.id);
      shots.current.push({ ...beam, born: now + extra });
      extra += STAGGER;
    }
  }, [beams]);

  useEffect(() => {
    if (reduced) {
      shots.current = [];
      setChips((current) => (current.length ? [] : current));
      document.querySelectorAll(".beam-hit").forEach((node) => node.classList.remove("beam-hit"));
      return;
    }
    let raf = 0;
    const tick = () => {
      const now = performance.now();
      const life = EMERGE + FLIGHT + LAND;
      shots.current = shots.current.filter((shot) => now - shot.born < life);
      if (shots.current.length === 0) {
        setChips((current) => (current.length ? [] : current));
        document.querySelectorAll(".beam-hit").forEach((node) => node.classList.remove("beam-hit"));
        raf = window.requestAnimationFrame(tick);
        return;
      }
      const orb = document.querySelector("[data-avatar-orb]")?.getBoundingClientRect();
      const next: Chip[] = [];
      const landed = new Set<Element>();
      for (const shot of shots.current) {
        const age = now - shot.born;
        if (age < 0) continue;
        const row = document.querySelector(`[data-trade-row="${CSS.escape(shot.symbol)}"]`);
        if (!orb || !row) continue;
        const box = row.getBoundingClientRect();
        const x1 = orb.left + orb.width * 0.62;
        const y1 = orb.top + orb.height * 0.74;
        const x2 = box.left + 28;
        const y2 = box.top + box.height / 2;
        const pose = chipPose(age, x1, y1, x2, y2);
        next.push({ id: shot.id, coin: chipCoin(shot.coin), side: shot.side, ...pose });
        const flying = age >= EMERGE && age < EMERGE + FLIGHT;
        const landing = age >= EMERGE + FLIGHT;
        if (flying || landing) landed.add(row);
        row.classList.toggle("beam-hit", landing);
      }
      document.querySelectorAll(".beam-hit").forEach((node) => {
        if (!landed.has(node)) node.classList.remove("beam-hit");
      });
      setChips(next);
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [reduced]);

  if (reduced || chips.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-40" aria-hidden>
      {chips.map((chip) => {
        const short = chip.side.toLowerCase().startsWith("short") || chip.side.toLowerCase() === "sell";
        return (
          <div
            key={chip.id}
            data-spit-chip={chip.coin}
            className="absolute flex items-center gap-1 rounded-md border border-[#16324a] bg-[#071018] px-1.5 py-1 shadow-[0_8px_18px_rgba(0,0,0,0.45)]"
            style={{ left: chip.x, top: chip.y, transform: `translate(-50%, -50%) scale(${chip.scale})`, opacity: chip.opacity }}
          >
            <span className="text-[11px] font-bold leading-none text-[#e7f6ff]">{chip.coin}</span>
            <span className={`px-1 text-[10px] font-bold leading-none uppercase ${short ? "bg-[#7f1d1d] text-[#ffe4e6]" : "bg-[#145c3a] text-[#d1fae5]"}`}>{short ? "SHORT" : "LONG"}</span>
          </div>
        );
      })}
    </div>
  );
}

function chipPose(age: number, x1: number, y1: number, x2: number, y2: number) {
  if (age < EMERGE) {
    const t = age / EMERGE;
    return { x: x1 + 22 * t, y: y1 - 4 * t, scale: 0.12 + t * 0.38, opacity: Math.min(1, t * 2) };
  }
  if (age < EMERGE + FLIGHT) {
    const t = easeOutCubic((age - EMERGE) / FLIGHT);
    const head = pointOnQuad(x1, y1, x1 + (x2 - x1) * 0.45, Math.min(y1, y2) - 48, x2, y2, t);
    return { x: head.x, y: head.y, scale: 0.5 + 0.5 * Math.min(1, t), opacity: 1 };
  }
  const t = (age - EMERGE - FLIGHT) / LAND;
  return { x: x2, y: y2, scale: 1 - t * 0.15, opacity: 1 - t };
}

function easeOutCubic(t: number) {
  return 1 - (1 - t) ** 3;
}

function pointOnQuad(x1: number, y1: number, cx: number, cy: number, x2: number, y2: number, t: number) {
  const u = 1 - t;
  return {
    x: u * u * x1 + 2 * u * t * cx + t * t * x2,
    y: u * u * y1 + 2 * u * t * cy + t * t * y2,
  };
}

function chipCoin(coin: string) {
  let name = coin.toUpperCase().replace(/^(PF_|PI_|FI_|FF_)/, "");
  name = name.replace(/(USDT|USDC|USD)$/, "");
  if (name === "XBT") return "BTC";
  return name || coin.toUpperCase();
}
