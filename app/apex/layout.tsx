import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./apex.css";

const jakarta = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Apex — Crypto Trading Dashboard",
  description: "Preview replica of the Apex cryptocurrency trading dashboard.",
  robots: { index: false, follow: false },
};

export default function ApexLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${jakarta.className} apex-root`}>{children}</div>;
}
