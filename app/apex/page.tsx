import { redirect } from "next/navigation";
import { MissionDashboard } from "@/components/apex/screen";
import { isAuthed } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function ApexPage() {
  if (!(await isAuthed())) redirect("/login");
  return <MissionDashboard />;
}
