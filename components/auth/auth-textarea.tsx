
import type { TextareaHTMLAttributes } from "react";

interface AuthTextareaProps
  extends Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "className"> {
  label: string;
}

export function AuthTextarea({
  label,
  id,
  ...props
}: AuthTextareaProps) {
  return (
    <div>
      <label
        htmlFor={id}
        className="mb-2 block text-sm font-semibold text-gray-800"
      >
        {label}
      </label>

      <textarea
        id={id}
        {...props}
        className="w-full rounded-lg border border-gray-300 bg-white px-4 py-3 text-gray-900 placeholder:text-gray-400 outline-none transition-colors focus:border-[#f47c38] focus:ring-2 focus:ring-[#f47c38]/20"
      />
    </div>
  );
}
