
import type { ButtonHTMLAttributes, ReactNode } from "react";

interface AuthButtonProps
  extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> {
  children: ReactNode;
  loading?: boolean;
  loadingText?: string;
  variant?: "teal" | "orange";
}

export function AuthButton({
  children,
  loading = false,
  loadingText = "Please wait...",
  disabled,
  variant = "teal",
  ...props
}: AuthButtonProps) {
  const variants = {
    teal: "bg-[#073b3a] hover:bg-[#0b5551]",
    orange: "bg-[#f47c38] hover:bg-[#df682b]",
  };

  return (
    <button
      {...props}
      disabled={disabled || loading}
      className={`w-full rounded-lg px-4 py-3 font-semibold text-white transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${variants[variant]}`}
    >
      {loading ? loadingText : children}
    </button>
  );
}
