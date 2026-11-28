
import type { ReactNode } from "react";

interface AuthCardProps {
  children: ReactNode;
}

export function AuthCard({ children }: AuthCardProps) {
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-7 shadow-sm sm:p-8">
      {children}
    </div>
  );
}
