import { redirect } from "next/navigation";
import { MissionDashboard } from "@/components/apex/screen";
import { isAuthed } from "@/lib/auth";
import "./apex/apex.css";

export const dynamic = "force-dynamic";

export default async function Page() {
  if (!(await isAuthed())) redirect("/login");
  return <MissionDashboard />;
}
