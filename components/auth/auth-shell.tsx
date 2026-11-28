
import Link from "next/link";
import type { ReactNode } from "react";

interface AuthShellProps {
  children: ReactNode;
  width?: "md" | "xl";
}

export function AuthShell({
  children,
  width = "md",
}: AuthShellProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f5f7f6] px-4 py-12">
      <div
        className={`w-full ${
          width === "xl" ? "max-w-xl" : "max-w-md"
        }`}
      >
        <div className="mb-8 text-center">
          <Link
            href="/"
            className="text-3xl font-bold tracking-tight text-[#073b3a]"
          >
            Fleet<span className="text-[#f47c38]">Flow</span>
          </Link>

          <p className="mt-3 text-sm text-gray-500">
            Your freight operations, simplified.
          </p>
        </div>

        {children}
      </div>
    </main>
  );
}
