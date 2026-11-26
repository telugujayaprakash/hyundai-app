import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/supabase/server";
import { AppHeader } from "./app-header";

/**
 * Shell for every signed-in page. The proxy already redirects signed-out visitors,
 * but this re-checks with a verified token so the pages never render without a user.
 */
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  return (
    <div className="flex min-h-dvh flex-1 flex-col">
      <AppHeader email={user.email} />
      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  );
}
