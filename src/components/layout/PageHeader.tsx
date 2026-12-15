import type { ReactNode } from "react";

export function PageHeader({ title, subtitle, actions, eyebrow = "FISFIN / ESPACE FINANCIER" }: { title: string; subtitle?: string; actions?: ReactNode; eyebrow?: string }) {
  return (
    <header data-scroll-reveal className="fisfin-page-header mb-8 grid grid-cols-1 gap-5 border-b border-border/80 pb-7 lg:flex lg:items-end lg:justify-between">
      <div className="fisfin-page-heading min-w-0 lg:flex-1">
        <p className="fisfin-page-eyebrow mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.2em] text-primary">
          {eyebrow}
        </p>
        <h1 className="break-words font-display text-[1.9rem] font-bold leading-[1.08] tracking-[-.05em] text-navy md:text-[2.5rem]">{title}</h1>
        {subtitle && <p className="mt-3 max-w-3xl text-sm leading-7 text-muted-foreground md:text-[15px]">{subtitle}</p>}
      </div>
      {actions && <div className="fisfin-page-actions flex min-w-0 flex-wrap gap-2 lg:shrink-0 lg:justify-end">{actions}</div>}
    </header>
  );
}

export function Panel({ title, icon, action, children, className = "" }: { title?: string; icon?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section data-scroll-reveal className={`fisfin-panel min-w-0 rounded-xl border border-border/80 bg-card p-5 md:p-6 ${className}`}>
      {title && (
        <div className="fisfin-panel-heading mb-5 grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-3 border-b border-border/70 pb-4">
          <h2 className="flex min-w-0 items-center gap-2.5 break-words text-[15px] font-bold tracking-[-.025em] text-navy">{icon && <span className="shrink-0 text-primary">{icon}</span>}{title}</h2>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
