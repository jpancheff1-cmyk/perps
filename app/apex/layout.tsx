import type { Metadata } from "next";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./apex.css";

const jakarta = Plus_Jakarta_Sans({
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
  return <div className={`${jakarta.className} apex-root`}>{children}</div>;
}
