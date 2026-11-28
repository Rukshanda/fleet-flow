
import type { ReactNode } from "react";

interface AuthAlertProps {
  children: ReactNode;
  variant?: "error" | "success";
}

export function AuthAlert({
  children,
  variant = "error",
}: AuthAlertProps) {
  const styles = {
    error: "border-red-200 bg-red-50 text-red-700",
    success: "border-green-200 bg-green-50 text-green-800",
  };

  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={`mb-6 rounded-lg border px-4 py-3 text-sm ${styles[variant]}`}
    >
      {children}
    </div>
  );
}
