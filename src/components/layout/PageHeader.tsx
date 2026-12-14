import type { ReactNode } from "react";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="fisfin-page-header mb-7 grid grid-cols-1 gap-4 border-b border-border/70 pb-6 sm:flex sm:items-end sm:justify-between">
      <div className="min-w-0">
        <h1 className="break-words text-2xl font-bold tracking-tight text-navy md:text-[2rem]">{title}</h1>
        {subtitle && <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground md:text-base">{subtitle}</p>}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap gap-2 sm:justify-end">{actions}</div>}
    </div>
  );
}

export function Panel({ title, icon, action, children, className = "" }: { title?: string; icon?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`fisfin-panel rounded-2xl border bg-card p-5 shadow-card md:p-6 ${className}`}>
      {title && (
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="flex min-w-0 items-center gap-2 text-lg font-bold text-navy">{icon}{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
