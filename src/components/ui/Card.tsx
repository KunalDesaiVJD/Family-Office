import type { ReactNode } from "react";

export interface CardProps {
  children: ReactNode;
  className?: string;
  /** Optional section title rendered in a header row. */
  title?: string;
  description?: string;
  /** Optional right-aligned header content (buttons, badges, links). */
  action?: ReactNode;
  /** Toggle inner padding (default true). Set false for flush tables. */
  padded?: boolean;
}

/** White rounded surface with soft enterprise shadow. */
export function Card({
  children,
  className = "",
  title,
  description,
  action,
  padded = true,
}: CardProps) {
  const hasHeader = Boolean(title || description || action);

  return (
    <section
      className={`min-w-0 rounded-xl2 bg-white shadow-card ${className}`}
    >
      {hasHeader && (
        <header
          className={`flex flex-wrap items-start justify-between gap-x-4 gap-y-3 px-5 pt-5 sm:px-7 sm:pt-6 ${
            padded ? "" : "border-b border-slate-100 pb-4 sm:pb-5"
          }`}
        >
          <div className="min-w-0 flex-1 basis-56">
            {title && (
              <h3 className="text-[17px] font-semibold leading-6 text-ink">{title}</h3>
            )}
            {description && (
              <p className="mt-1 text-[13px] leading-5 text-muted">{description}</p>
            )}
          </div>
          {action && (
            <div className="max-w-full shrink-0 text-[13px] font-medium text-brand-blue [&_a:hover]:text-brand-royal">
              {action}
            </div>
          )}
        </header>
      )}
      <div className={padded ? (hasHeader ? "px-5 pb-5 pt-4 sm:px-7 sm:pb-7" : "p-5 sm:p-7") : ""}>{children}</div>
    </section>
  );
}
