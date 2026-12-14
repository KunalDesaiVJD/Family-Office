import type { ButtonHTMLAttributes, ReactNode } from "react";
import Link from "next/link";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost";
export type ButtonSize = "sm" | "md" | "lg";

interface BaseProps {
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  leftIcon?: ReactNode;
  className?: string;
}

export type ButtonProps = BaseProps &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "className"> & {
    href?: string;
    /** With href: a file download (plain link, no router prefetch). */
    download?: boolean;
  };

const base =
  "inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium transition duration-200 ease-smooth focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-blue/20 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-45";

const variants: Record<ButtonVariant, string> = {
  primary: "bg-brand-blue text-white shadow-button hover:bg-[#1d4fd8]",
  secondary: "bg-brand-navy text-white shadow-button hover:bg-[#0f2140]",
  outline:
    "bg-card text-ink shadow-[0_0_0_1px_rgba(17,24,39,0.1),0_1px_2px_rgba(17,24,39,0.05)] hover:bg-raised dark:shadow-[0_0_0_1px_rgba(255,255,255,0.1)]",
  ghost: "text-brand-blue hover:bg-brand-blue/[0.07] dark:text-blue-400",
};

const sizes: Record<ButtonSize, string> = {
  sm: "h-8 px-3.5 text-[13px]",
  md: "h-10 px-5 text-sm",
  lg: "h-12 px-6 text-[15px]",
};

/** Presentational button. Renders a Link when `href` is provided. */
export function Button({
  children,
  variant = "primary",
  size = "md",
  leftIcon,
  className = "",
  href,
  download,
  ...props
}: ButtonProps) {
  const classes = `${base} ${variants[variant]} ${sizes[size]} ${className}`;

  if (href && download) {
    // Files (Excel, PDF): a plain link, so the router never prefetches it.
    return (
      <a href={href} className={classes} download>
        {leftIcon}
        {children}
      </a>
    );
  }

  if (href) {
    return (
      <Link href={href} className={classes}>
        {leftIcon}
        {children}
      </Link>
    );
  }

  return (
    <button className={classes} {...props}>
      {leftIcon}
      {children}
    </button>
  );
}
