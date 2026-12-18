import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./apex.css";

const inter = Inter({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Mission Control",
  description: "Preview of the Mission Control dashboard.",
  robots: { index: false, follow: false },
};

export default function ApexLayout({ children }: { children: React.ReactNode }) {
  return <div className={`${inter.className} apex-root`}>{children}</div>;
}
