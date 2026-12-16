import { ReactNode } from "react";

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "tertiary";
  size?: "sm" | "md" | "lg";
  children: ReactNode;
  isLoading?: boolean;
  icon?: ReactNode;
}

export function Button({
  variant = "primary",
  size = "md",
  children,
  isLoading = false,
  icon,
  disabled,
  className = "",
  ...props
}: ButtonProps) {
  const baseClass =
    "inline-flex items-center justify-center gap-2 font-medium rounded-sm transition-colors disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-3 focus-visible:outline-[var(--accent)] focus-visible:outline-offset-2";

  const sizeClass = {
    sm: "px-3 py-2 text-xs min-h-8",
    md: "px-4 py-2 text-sm min-h-10",
    lg: "px-5 py-3 text-base min-h-12",
  }[size];

  const variantClass = {
    primary:
      "bg-[var(--accent)] text-[var(--accent-contrast)] hover:bg-[var(--accent-hover)] active:opacity-90",
    secondary:
      "border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-hover)] active:opacity-90",
    tertiary:
      "text-[var(--accent)] hover:bg-[var(--accent-soft)] active:opacity-90",
  }[variant];

  return (
    <button
      disabled={disabled || isLoading}
      className={`${baseClass} ${sizeClass} ${variantClass} ${className}`}
      {...props}
    >
      {isLoading && (
        <svg
          className="animate-spin h-4 w-4"
          xmlns="http://www.w3.org/2000/svg"
          fill="none"
          viewBox="0 0 24 24"
        >
          <circle
            className="opacity-25"
            cx="12"
            cy="12"
            r="10"
            stroke="currentColor"
            strokeWidth="4"
          />
          <path
            className="opacity-75"
            fill="currentColor"
            d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
          />
        </svg>
      )}
      {icon && !isLoading && <span className="flex-shrink-0">{icon}</span>}
      {children}
    </button>
  );
}
