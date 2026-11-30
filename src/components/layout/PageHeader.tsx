import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="fisfin-page-heading mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="truncate text-[1.7rem] font-semibold leading-tight tracking-tight text-navy sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Panel({ title, icon, action, children, className = "" }: { title?: string; icon?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("fisfin-card rounded-2xl border border-border bg-card shadow-card", className)}>
      {title && (
        <header className="flex items-center justify-between gap-3 px-5 pt-5 md:px-6 md:pt-6">
          <h2 className="flex min-w-0 items-center gap-2 text-base font-semibold text-navy md:text-[1.05rem]">
            {icon}
            {title}
          </h2>
          {action}
        </header>
      )}
      <div className="p-5 md:p-6">{children}</div>
    </section>
  );
}
