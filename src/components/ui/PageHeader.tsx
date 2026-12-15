import type { ReactNode } from "react";

export interface PageHeaderProps {
  title: string;
  description?: string;
  /** Small label above the title, e.g. module group. */
  eyebrow?: string;
  /** Right-aligned actions (buttons, filters). */
  actions?: ReactNode;
}

/** Large, quiet page title with generous space below it. */
export function PageHeader({
  title,
  description,
  eyebrow,
  actions,
}: PageHeaderProps) {
  return (
    <div className="flex flex-col gap-3.5 pb-1 sm:gap-5 sm:pb-2 sm:pt-1 xl:flex-row xl:items-end xl:justify-between">
      <div className="min-w-0 xl:min-w-[22rem] xl:flex-1">
        {eyebrow && (
          <p className="mb-0.5 truncate text-[12px] font-medium text-brand-blue sm:mb-2 sm:text-[13px]">
            {eyebrow}
          </p>
        )}
        <h1 className="text-[1.5rem] font-semibold leading-8 tracking-[-0.02em] text-ink sm:text-display">
          {title}
        </h1>
        {description && (
          <p className="mt-1 line-clamp-2 max-w-2xl text-[13.5px] leading-snug text-muted sm:mt-2.5 sm:leading-relaxed sm:line-clamp-none sm:text-[15px]">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 xl:max-w-[60%] xl:shrink xl:justify-end">
          {actions}
        </div>
      )}
    </div>
  );
}
