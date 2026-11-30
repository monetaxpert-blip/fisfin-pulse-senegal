import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { User } from "@supabase/supabase-js";
import {
  LayoutDashboard, Building2, CalendarRange, FileSpreadsheet, LineChart, FileText,
  UserRound, LogOut, Menu, ChevronDown, CalendarDays,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { WorkspaceProvider, useWorkspace } from "@/lib/workspace";
import { LogoLink } from "@/components/brand/Logo";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { formatDate, initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const nav = [
  { to: "/tableau-de-bord", label: "Tableau de bord", shortLabel: "Accueil", icon: LayoutDashboard },
  { to: "/entreprises", label: "Mes entreprises", shortLabel: "Entreprises", icon: Building2 },
  { to: "/exercices", label: "Exercices comptables", shortLabel: "Exercices", icon: CalendarRange },
  { to: "/profil", label: "Profil et paramètres", shortLabel: "Profil", icon: UserRound },
] as const;

const upcoming = [
  { label: "Données comptables", icon: FileSpreadsheet },
  { label: "Analyse financière", icon: LineChart },
  { label: "Rapports", icon: FileText },
];

function isActive(path: string, to: string) {
  return path === to || path.startsWith(to + "/");
}

export function AppShell({ user }: { user: User }) {
  return (
    <WorkspaceProvider user={user}>
      <ShellInner />
    </WorkspaceProvider>
  );
}

function SidebarContentBlock({ onNavigate }: { onNavigate?: () => void }) {
  const path = useRouterState({ select: (s) => s.location.pathname });

  return (
    <div className="fisfin-sidebar flex h-full flex-col bg-sidebar-gradient text-sidebar-foreground">
      <div className="px-5 pb-5 pt-6">
        <LogoLink className="fisfin-sidebar-brand flex w-full justify-start rounded-xl bg-card px-3 py-2 shadow-card" imgClassName="h-14" />
      </div>

      <div className="mx-3 mb-5 rounded-xl border border-sidebar-border bg-sidebar-accent/60 px-3 py-3">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-sidebar-muted">Espace de travail</p>
        <p className="mt-1 text-sm font-semibold text-sidebar-foreground">Pilotage financier</p>
        <p className="mt-0.5 text-xs text-sidebar-muted">Référentiel SYSCOHADA</p>
      </div>

      <nav className="flex-1 overflow-y-auto px-3" aria-label="Navigation principale">
        <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-sidebar-muted">Navigation</p>
        <ul className="space-y-1">
          {nav.map((item) => {
            const active = isActive(path, item.to);
            const Icon = item.icon;
            return (
              <li key={item.to}>
                <Link
                  to={item.to}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  data-active={active ? "true" : "false"}
                  className={cn(
                    "fisfin-nav-link group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors",
                    active
                      ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-card"
                      : "text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-foreground",
                  )}
                >
                  <Icon className={cn("size-[18px] shrink-0 transition-colors", active ? "text-sidebar-primary" : "opacity-80 group-hover:opacity-100")} />
                  <span>{item.label}</span>
                  {active && <span className="ml-auto size-1.5 rounded-full bg-sidebar-primary" />}
                </Link>
              </li>
            );
          })}
        </ul>

        <div className="mx-2 my-5 border-t border-sidebar-border" />
        <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.16em] text-sidebar-muted">Prochaines phases</p>
        <ul className="space-y-0.5">
          {upcoming.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.label} aria-disabled="true" title="Disponible dans une prochaine phase">
                <div className="flex cursor-not-allowed items-center gap-3 rounded-lg px-3 py-2.5 text-sm text-sidebar-muted/75">
                  <Icon className="size-[17px] shrink-0 opacity-70" />
                  <span className="min-w-0 flex-1">{item.label}</span>
                  <span className="rounded-md bg-sidebar-accent px-1.5 py-0.5 text-[10px]">Bientôt</span>
                </div>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="border-t border-sidebar-border px-5 py-5">
        <p className="font-display text-sm font-medium leading-relaxed text-sidebar-foreground/90">
          Des décisions éclairées
          <br />
          pour un avenir solide.
        </p>
        <div className="mt-3 h-0.5 w-9 rounded-full bg-sidebar-primary" />
        <p className="mt-3 text-[10px] text-sidebar-muted">FISFIN · Votre gestion simplifiée</p>
      </div>
    </div>
  );
}

function ShellInner() {
  const [open, setOpen] = useState(false);
  const ws = useWorkspace();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const name = ws.profile?.full_name || ws.user.email || "";
  const path = useRouterState({ select: (s) => s.location.pathname });

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="fisfin-app-shell min-h-screen bg-background lg:pl-64">
      <aside className="fisfin-sidebar fixed inset-y-0 left-0 z-30 hidden w-64 lg:block">
        <SidebarContentBlock />
      </aside>

      <header className="fisfin-topbar sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-border px-4 sm:px-6 lg:px-8">
        <Button variant="ghost" size="icon" className="shrink-0 lg:hidden" onClick={() => setOpen(true)} aria-label="Ouvrir le menu">
          <Menu className="size-5" />
        </Button>

        <div className="flex min-w-0 flex-1 items-center gap-2">
          {ws.activeCompanies.length > 0 && (
            <Select
              value={ws.activeCompany?.id ?? ""}
              onValueChange={(id) => ws.setActiveCompany(id).catch((e) => toast.error(e.message))}
            >
              <SelectTrigger className="fisfin-select-trigger h-9 min-w-0 max-w-[220px] border-border bg-background text-sm" aria-label="Entreprise active">
                <Building2 className="size-4 shrink-0 text-muted-foreground" />
                <SelectValue placeholder="Entreprise" />
              </SelectTrigger>
              <SelectContent>
                {ws.activeCompanies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {ws.fiscalYears.length > 0 && (
            <Select value={ws.activeFiscalYear?.id ?? ""} onValueChange={ws.setActiveFiscalYearId}>
              <SelectTrigger className="fisfin-select-trigger hidden h-9 w-[170px] border-border bg-background sm:flex" aria-label="Exercice comptable">
                <CalendarDays className="size-4 shrink-0 text-muted-foreground" />
                <SelectValue placeholder="Exercice" />
              </SelectTrigger>
              <SelectContent>
                {ws.fiscalYears.map((f) => <SelectItem key={f.id} value={f.id}>Exercice {f.label}</SelectItem>)}
              </SelectContent>
            </Select>
          )}
          {ws.loading && <span className="hidden text-xs text-muted-foreground md:inline">Synchronisation…</span>}
        </div>

        <span className="hidden whitespace-nowrap text-xs text-muted-foreground xl:inline">
          {formatDate(new Date())}
        </span>

        <DropdownMenu>
          <DropdownMenuTrigger className="flex min-w-0 items-center gap-2 rounded-xl p-1.5 pr-2 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary text-xs font-semibold text-primary-foreground">
              {initials(name)}
            </span>
            <span className="hidden min-w-0 text-left md:block">
              <span className="block max-w-[150px] truncate text-sm font-semibold text-foreground">{name}</span>
              <span className="block text-[11px] text-muted-foreground">{ws.profile?.job_title || "Utilisateur"}</span>
            </span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuLabel className="truncate">{ws.user.email}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild><Link to="/profil"><UserRound />Profil et paramètres</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to="/entreprises"><Building2 />Mes entreprises</Link></DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={signOut} className="text-destructive focus:text-destructive"><LogOut />Se déconnecter</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </header>

      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-72 border-0 bg-sidebar p-0">
          <SheetTitle className="sr-only">Navigation FISFIN</SheetTitle>
          <SidebarContentBlock onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>

      <main className="fisfin-main mx-auto w-full max-w-[1440px] px-4 pb-28 pt-6 sm:px-6 lg:px-10 lg:pb-12 lg:pt-8">
        <Outlet />
      </main>

      <nav className="fisfin-mobile-nav fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Navigation rapide">
        <ul className="grid grid-cols-4">
          {nav.map((item) => {
            const active = isActive(path, item.to);
            const Icon = item.icon;
            return (
              <li key={item.to}>
                <Link
                  to={item.to}
                  className="flex min-h-[62px] flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-medium"
                  aria-current={active ? "page" : undefined}
                >
                  <span className={cn("inline-flex size-8 items-center justify-center rounded-xl transition-colors", active ? "bg-accent text-primary" : "text-muted-foreground")}>
                    <Icon className="size-[18px]" />
                  </span>
                  <span className={active ? "text-primary" : "text-muted-foreground"}>{item.shortLabel}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
