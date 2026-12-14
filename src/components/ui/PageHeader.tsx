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
    <div className="flex flex-col gap-5 pb-2 pt-1 xl:flex-row xl:items-end xl:justify-between">
      <div className="min-w-0 xl:min-w-[22rem] xl:flex-1">
        {eyebrow && (
          <p className="mb-1.5 truncate text-[13px] font-medium text-brand-blue sm:mb-2">
            {eyebrow}
          </p>
        )}
        <h1 className="text-display-sm font-semibold text-ink sm:text-display">
          {title}
        </h1>
        {description && (
          <p className="mt-2 line-clamp-3 max-w-2xl text-[14px] leading-relaxed text-muted sm:mt-2.5 sm:line-clamp-none sm:text-[15px]">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="-mx-4 flex shrink-0 items-center gap-2.5 overflow-x-auto px-4 pb-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:overflow-visible sm:px-0 sm:pb-0 xl:max-w-[60%] xl:shrink xl:justify-end [&::-webkit-scrollbar]:hidden">
          {actions}
        </div>
      )}
    </div>
  );
}
