
import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { auth } from "@/lib/auth";
import type { UserRole } from "@/db/schema/users";

// Where each role should land after login.
const dashboardPaths: Record<UserRole, string> = {
  owner: "/dashboard",
  dispatcher: "/dispatcher",
  driver: "/driver",
  shipper: "/shipper/dashboard",
  broker: "/broker/dashboard",
};

// Get the currently authenticated session.
export async function getCurrentSession() {
  return auth.api.getSession({
    headers: await headers(),
  });
}

// Require the user to be logged in.
export async function requireAuth() {
  const session = await getCurrentSession();

  if (!session) {
    redirect("/login");
  }

  return session;
}

// Require a specific role or set of roles.
export async function requireRole(allowedRoles: UserRole[]) {
  const session = await requireAuth();

  const role = session.user.role as UserRole;

  if (!allowedRoles.includes(role)) {
    redirect(dashboardPaths[role] ?? "/login");
  }

  return session;
}

// Get the correct dashboard for a role.
export function getDashboardPath(role: UserRole) {
  return dashboardPaths[role] ?? "/login";
}
