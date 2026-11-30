import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { User } from "@supabase/supabase-js";
import {
  LayoutDashboard, Building2, CalendarRange, UserRound, LogOut, Menu,
  CalendarDays, BriefcaseBusiness, ChevronDown,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { WorkspaceProvider, useWorkspace } from "@/lib/workspace";
import { LogoLink } from "@/components/brand/Logo";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatDate, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

type NavItem = { to: string; label: string; shortLabel: string; icon: typeof LayoutDashboard };
const MAIN: NavItem[] = [
  { to: "/tableau-de-bord", label: "Tableau de bord", shortLabel: "Accueil", icon: LayoutDashboard },
  { to: "/entreprises", label: "Mes entreprises", shortLabel: "Entreprises", icon: Building2 },
  { to: "/exercices", label: "Exercices comptables", shortLabel: "Exercices", icon: CalendarRange },
];
const ACCOUNT: NavItem[] = [
  { to: "/profil", label: "Profil et paramètres", shortLabel: "Profil", icon: UserRound },
];
const MOBILE_BAR = MAIN.concat(ACCOUNT);

function isActive(path: string, item: NavItem) {
  return path === item.to || path.startsWith(`${item.to}/`);
}

export function AppShell({ user }: { user: User }) {
  return <WorkspaceProvider user={user}><ShellInner /></WorkspaceProvider>;
}

function SidebarBody({ path, onNavigate }: { path: string; onNavigate?: () => void }) {
  const ws = useWorkspace();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const name = ws.profile?.full_name || ws.user.email || "";

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="flex h-full flex-col">
      <div className="px-5 pb-5 pt-6">
        <LogoLink className="flex w-full justify-start rounded-xl bg-card px-3 py-2 shadow-soft" imgClassName="h-12" />
      </div>

      <div className="mx-3 mb-5 flex min-w-0 items-center gap-3 rounded-xl border border-sidebar-border bg-sidebar-accent/50 px-3 py-3">
        <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-xl bg-sidebar-primary/15 text-sidebar-primary">
          <BriefcaseBusiness className="size-[18px]" />
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-sidebar-muted">Espace de travail</p>
          <p className="mt-0.5 truncate text-sm font-semibold text-sidebar-foreground">{ws.activeCompany?.name || "Mon espace FISFIN"}</p>
          <p className="mt-0.5 truncate text-[11px] text-sidebar-muted">Pilotage financier · SYSCOHADA</p>
        </div>
      </div>

      <nav className="flex-1 overflow-y-auto px-3" aria-label="Navigation principale">
        <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.15em] text-sidebar-muted/80">Menu principal</p>
        <ul className="space-y-0.5">
          {MAIN.map((item) => {
            const active = isActive(path, item);
            const Icon = item.icon;
            return <li key={item.to}>
              <Link to={item.to} onClick={onNavigate} aria-current={active ? "page" : undefined}
                className={cn("fisfin-nav-link group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[0.88rem] font-medium",
                  active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground")}>
                <Icon className={cn("size-[17px] shrink-0 transition-colors", active ? "text-sidebar-primary" : "opacity-80 group-hover:opacity-100")} />
                {item.label}
                {active && <span className="ml-auto size-1.5 rounded-full bg-sidebar-primary" />}
              </Link>
            </li>;
          })}
        </ul>

        <p className="mb-2 mt-6 px-3 text-[10px] font-semibold uppercase tracking-[0.15em] text-sidebar-muted/80">Compte</p>
        <ul className="space-y-0.5">
          {ACCOUNT.map((item) => {
            const active = isActive(path, item);
            const Icon = item.icon;
            return <li key={item.to}>
              <Link to={item.to} onClick={onNavigate} aria-current={active ? "page" : undefined}
                className={cn("fisfin-nav-link group flex items-center gap-3 rounded-lg px-3 py-2.5 text-[0.88rem] font-medium",
                  active ? "bg-sidebar-accent text-sidebar-accent-foreground" : "text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground")}>
                <Icon className={cn("size-[17px] shrink-0", active ? "text-sidebar-primary" : "opacity-80")} />
                {item.label}
              </Link>
            </li>;
          })}
        </ul>
      </nav>

      <div className="border-t border-sidebar-border p-3">
        <div className="mb-2 flex items-center gap-2 rounded-lg px-3 py-2">
          <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-sidebar-accent text-[11px] font-semibold text-sidebar-foreground">{initials(name)}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-sidebar-foreground">{name}</p>
            <p className="truncate text-[10px] text-sidebar-muted">{ws.user.email}</p>
          </div>
        </div>
        <button onClick={signOut} className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-[0.88rem] font-medium text-sidebar-muted transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-foreground">
          <LogOut className="size-[17px]" /> Se déconnecter
        </button>
      </div>
    </div>
  );
}

function ShellInner() {
  const [open, setOpen] = useState(false);
  const ws = useWorkspace();
  const path = useRouterState({ select: (s) => s.location.pathname });

  return (
    <div className="fisfin-app-shell min-h-screen bg-background lg:pl-64">
      <aside className="fisfin-sidebar fixed inset-y-0 left-0 z-30 hidden w-64 bg-sidebar lg:block">
        <SidebarBody path={path} />
      </aside>

      <header className="fisfin-mobile-header sticky top-0 z-20 flex h-14 items-center justify-between border-b border-border bg-background/90 px-4 backdrop-blur lg:hidden">
        <Button variant="ghost" size="icon" className="-ml-2" onClick={() => setOpen(true)} aria-label="Ouvrir le menu"><Menu className="size-5" /></Button>
        <LogoLink className="flex items-center" imgClassName="h-9" />
        <span className="max-w-[112px] truncate text-right text-[11px] font-semibold text-muted-foreground">{ws.activeCompany?.name || "FISFIN"}</span>
      </header>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-72 border-0 bg-sidebar p-0">
          <SheetTitle className="sr-only">Menu FISFIN</SheetTitle>
          <SidebarBody path={path} onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="fisfin-workspace-bar sticky top-0 z-20 hidden min-h-[62px] items-center justify-between gap-4 border-b border-border/80 bg-background/85 px-6 backdrop-blur-xl lg:flex lg:px-8">
        <div className="flex min-w-0 items-center gap-2">
          <span className="mr-1 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Espace</span>
          {ws.activeCompanies.length > 0 && <Select value={ws.activeCompany?.id ?? ""} onValueChange={(id) => ws.setActiveCompany(id).catch((e) => toast.error(e.message))}>
            <SelectTrigger className="h-9 w-[220px] border-border bg-card text-sm" aria-label="Entreprise active"><Building2 className="size-4 shrink-0 text-muted-foreground" /><SelectValue placeholder="Entreprise" /></SelectTrigger>
            <SelectContent>{ws.activeCompanies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
          </Select>}
          {ws.fiscalYears.length > 0 && <Select value={ws.activeFiscalYear?.id ?? ""} onValueChange={ws.setActiveFiscalYearId}>
            <SelectTrigger className="h-9 w-[180px] border-border bg-card text-sm" aria-label="Exercice comptable"><CalendarDays className="size-4 shrink-0 text-muted-foreground" /><SelectValue placeholder="Exercice" /></SelectTrigger>
            <SelectContent>{ws.fiscalYears.map((f) => <SelectItem key={f.id} value={f.id}>Exercice {f.label}</SelectItem>)}</SelectContent>
          </Select>}
          {ws.loading && <span className="text-xs text-muted-foreground">Synchronisation…</span>}
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span>{formatDate(new Date())}</span>
          <ChevronDown className="size-3.5 opacity-50" />
        </div>
      </div>

      <main className="fisfin-main mx-auto w-full max-w-[1280px] px-4 pb-28 pt-6 sm:px-6 lg:px-10 lg:pb-12 lg:pt-8">
        <div className="mb-5 flex min-w-0 flex-wrap items-center gap-2 lg:hidden">
          {ws.activeCompanies.length > 0 && <Select value={ws.activeCompany?.id ?? ""} onValueChange={(id) => ws.setActiveCompany(id).catch((e) => toast.error(e.message))}>
            <SelectTrigger className="h-9 min-w-0 max-w-[220px] flex-1 border-border bg-card text-xs" aria-label="Entreprise active"><Building2 className="size-4 shrink-0 text-muted-foreground" /><SelectValue placeholder="Entreprise" /></SelectTrigger>
            <SelectContent>{ws.activeCompanies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
          </Select>}
          {ws.fiscalYears.length > 0 && <Select value={ws.activeFiscalYear?.id ?? ""} onValueChange={ws.setActiveFiscalYearId}>
            <SelectTrigger className="h-9 w-[142px] border-border bg-card text-xs" aria-label="Exercice comptable"><CalendarDays className="size-4 shrink-0 text-muted-foreground" /><SelectValue placeholder="Exercice" /></SelectTrigger>
            <SelectContent>{ws.fiscalYears.map((f) => <SelectItem key={f.id} value={f.id}>Exercice {f.label}</SelectItem>)}</SelectContent>
          </Select>}
        </div>
        <Outlet />
      </main>

      <nav className="fisfin-mobile-nav fixed inset-x-0 bottom-0 z-20 border-t border-border bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden" aria-label="Navigation rapide">
        <ul className="grid grid-cols-4">
          {MOBILE_BAR.map((item) => {
            const active = isActive(path, item);
            const Icon = item.icon;
            return <li key={item.to}>
              <Link to={item.to} className="flex min-h-[62px] flex-col items-center justify-center gap-1 px-1 py-2" aria-current={active ? "page" : undefined}>
                <span className={cn("inline-flex size-8 items-center justify-center rounded-xl transition-colors", active ? "bg-accent text-primary" : "text-muted-foreground")}><Icon className="size-[18px]" /></span>
                <span className={cn("text-[10px] font-medium", active ? "text-primary" : "text-muted-foreground")}>{item.shortLabel}</span>
              </Link>
            </li>;
          })}
        </ul>
      </nav>
    </div>
  );
}
