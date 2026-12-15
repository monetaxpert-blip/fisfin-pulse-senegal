import type { ReactNode } from "react";

export function PageHeader({ title, subtitle, actions, eyebrow = "FISFIN / ESPACE FINANCIER" }: { title: string; subtitle?: string; actions?: ReactNode; eyebrow?: string }) {
  return (
    <header data-scroll-reveal className="fisfin-page-header mb-8 grid grid-cols-1 gap-5 border-b border-border/80 pb-7 sm:flex sm:items-end sm:justify-between">
      <div className="min-w-0">
        <p className="mb-3 text-[10px] font-semibold uppercase tracking-[.22em] text-primary">{eyebrow}</p>
        <h1 className="break-words font-display text-[1.8rem] font-bold leading-tight tracking-[-.045em] text-navy md:text-[2.35rem]">{title}</h1>
        {subtitle && <p className="mt-3 max-w-3xl text-sm leading-7 text-muted-foreground md:text-[15px]">{subtitle}</p>}
      </div>
      {actions && <div className="flex min-w-0 flex-wrap gap-2 sm:justify-end">{actions}</div>}
    </header>
  );
}

export function Panel({ title, icon, action, children, className = "" }: { title?: string; icon?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section data-scroll-reveal className={`fisfin-panel min-w-0 rounded-xl border border-border/80 bg-card p-5 md:p-6 ${className}`}>
      {title && (
        <div className="mb-5 flex min-w-0 items-center justify-between gap-3 border-b border-border/70 pb-4">
          <h2 className="flex min-w-0 items-center gap-2.5 text-[15px] font-bold tracking-[-.02em] text-navy">{icon && <span className="text-primary">{icon}</span>}{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
