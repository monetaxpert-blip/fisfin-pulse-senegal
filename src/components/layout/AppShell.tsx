import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { User } from "@supabase/supabase-js";
import {
  LayoutDashboard, Building2, CalendarRange, CalendarDays, FileSpreadsheet, LineChart, UserRound, LogOut, Menu, ChevronDown,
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
  { to: "/tableau-de-bord", label: "Tableau de bord", icon: LayoutDashboard },
  { to: "/entreprises", label: "Mes entreprises", icon: Building2 },
  { to: "/exercices", label: "Exercices comptables", icon: CalendarRange },
  { to: "/imports", label: "Balances mensuelles", icon: FileSpreadsheet },
  { to: "/analyse-financiere", label: "Analyse financière", icon: LineChart },
  { to: "/profil", label: "Profil et paramètres", icon: UserRound },
] as const;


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
      <div className="fisfin-sidebar-brand border-b border-sidebar-border/70 px-4 py-4">
        <LogoLink className="fisfin-workspace-logo flex w-fit max-w-full py-0.5" imgClassName="h-9 max-w-[108px] object-contain" surface />
        <div className="mt-2.5 flex items-center gap-2 pl-1">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,.65)]" />
          <p className="text-[9px] font-semibold uppercase tracking-[.2em] text-sidebar-muted/85">Espace de pilotage</p>
        </div>
      </div>
      <nav className="fisfin-sidebar-nav flex-1 px-3 py-6">
        <p className="fisfin-sidebar-label px-3 pb-3 text-[9px] font-bold uppercase tracking-[.2em] text-sidebar-muted/70">Votre activité</p>
        <div className="space-y-1">
          {nav.slice(0, 5).map((item) => {
            const active = path === item.to || path.startsWith(item.to + "/");
            return (
              <Link
                key={item.to}
                to={item.to}
                onClick={onNavigate}
                className={cn(
                  "fisfin-nav-item flex items-center gap-3 rounded-xl px-3.5 py-3 text-[13px] font-semibold transition-all duration-200",
                  active ? "fisfin-nav-active bg-sidebar-primary text-sidebar-primary-foreground shadow-card" : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-white",
                )}
              >
                <item.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />
                <span className="min-w-0 flex-1">{item.label}</span>
                {active && <span className="fisfin-nav-indicator" aria-hidden="true" />}
              </Link>
            );
          })}
        </div>
        <div className="mx-3 my-6 h-px bg-sidebar-border/80" />
        <p className="fisfin-sidebar-label px-3 pb-3 text-[9px] font-bold uppercase tracking-[.2em] text-sidebar-muted/70">Préférences</p>
        {nav.slice(5).map((item) => {
          const active = path === item.to || path.startsWith(item.to + "/");
          return (
            <Link key={item.to} to={item.to} onClick={onNavigate}
              className={cn("fisfin-nav-item flex items-center gap-3 rounded-xl px-3.5 py-3 text-[13px] font-semibold transition-colors", active ? "fisfin-nav-active text-sidebar-primary-foreground" : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-white")}>
              <item.icon className="h-[18px] w-[18px] shrink-0" strokeWidth={1.8} />
              <span>{item.label}</span>
              {active && <span className="fisfin-nav-indicator" aria-hidden="true" />}
            </Link>
          );
        })}
      </nav>
      <div className="fisfin-sidebar-footer border-t border-sidebar-border/70 px-5 py-5">
        <p className="text-[9px] font-bold uppercase tracking-[.18em] text-sidebar-muted/75">Finance et suivi financier</p>
        <p className="mt-2 font-display text-[17px] font-semibold leading-snug tracking-tight text-sidebar-foreground">Votre gestion,<br />simplifiée.</p>
        <div className="mt-4 flex items-center justify-between">
          <span className="h-px w-9 bg-sidebar-primary" />
          <span className="text-[9px] font-medium tracking-[.12em] text-sidebar-muted/55">FISFIN · SYSCOHADA</span>
        </div>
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

  async function signOut() {
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
      await qc.cancelQueries();
      qc.clear();
      navigate({ to: "/auth", replace: true });
    } catch {
      toast.error("La déconnexion n'a pas abouti. Vérifiez votre connexion et réessayez.");
    }
  }

  return (
    <div className="fisfin-app flex min-h-screen w-full">
      <aside className="fisfin-sidebar-rail sticky top-0 hidden h-screen w-[276px] shrink-0 lg:block"><SidebarContentBlock /></aside>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="fisfin-mobile-sheet border-0 p-0" aria-describedby={undefined}>
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SidebarContentBlock onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="fisfin-topbar sticky top-0 z-20 flex min-h-[76px] items-center gap-3 border-b px-3 sm:px-5 md:px-8">
          <Button variant="ghost" size="icon" className="fisfin-menu-trigger shrink-0 lg:hidden" onClick={() => setOpen(true)} aria-label="Ouvrir le menu"><Menu /></Button>

          <div className="fisfin-context-switchers flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            {ws.activeCompanies.length > 0 && (
              <div className="fisfin-context-field min-w-0">
                <span className="hidden text-[9px] font-bold uppercase tracking-[.16em] text-muted-foreground sm:block">Entreprise</span>
                <Select
                  value={ws.activeCompany?.id ?? ""}
                  onValueChange={(id) => ws.setActiveCompany(id).catch((e) => toast.error(e.message))}
                >
                  <SelectTrigger className="h-10 w-full max-w-[190px] border-transparent bg-transparent px-2 text-sm font-semibold shadow-none hover:bg-muted/70 sm:max-w-[250px]" aria-label="Entreprise active">
                    <Building2 className="h-4 w-4 shrink-0 text-primary" />
                    <SelectValue placeholder="Entreprise" />
                  </SelectTrigger>
                  <SelectContent>
                    {ws.activeCompanies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            {ws.fiscalYears.length > 0 && (
              <div className="fisfin-context-field min-w-0">
                <span className="hidden text-[9px] font-bold uppercase tracking-[.16em] text-muted-foreground sm:block">Période</span>
                <Select value={ws.activeFiscalYear?.id ?? ""} onValueChange={ws.setActiveFiscalYearId}>
                  <SelectTrigger className="flex h-10 w-full sm:w-[160px] border-transparent bg-transparent px-2 text-sm font-semibold shadow-none hover:bg-muted/70" aria-label="Période comptable">
                    <CalendarDays className="h-4 w-4 shrink-0 text-primary" />
                    <SelectValue placeholder="Exercice" />
                  </SelectTrigger>
                  <SelectContent>
                    {ws.fiscalYears.map((f) => <SelectItem key={f.id} value={f.id}>Exercice {f.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <span className="fisfin-date-stamp hidden items-center gap-2 border-l border-border pl-4 text-[11px] font-semibold tabular-nums text-muted-foreground xl:flex">
            <CalendarDays className="h-4 w-4 text-primary/70" />{formatDate(new Date())}
          </span>

          <DropdownMenu>
            <DropdownMenuTrigger aria-label="Ouvrir le menu du compte" className="fisfin-account-trigger flex items-center gap-2 rounded-xl border border-transparent p-1.5 pr-2.5 transition-colors hover:border-border hover:bg-muted/70">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-navy text-xs font-bold tracking-wide text-primary-foreground">{initials(name)}</span>
              <span className="hidden min-w-0 text-left md:block">
                <span className="block max-w-[150px] truncate text-[12px] font-bold text-navy">{name}</span>
                <span className="block text-[10px] text-muted-foreground">{ws.profile?.job_title || "Espace personnel"}</span>
              </span>
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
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
        <main className="fisfin-main flex-1 px-4 py-6 sm:px-6 md:px-8 md:py-9 xl:px-10">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
