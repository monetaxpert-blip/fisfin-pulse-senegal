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
      <div className="border-b border-sidebar-border/70 px-5 py-6">
        <LogoLink className="flex w-full py-1" imgClassName="h-14" />
        <p className="mt-2 pl-1 text-[9px] font-semibold uppercase tracking-[.2em] text-sidebar-muted/80">Pilotage financier</p>
      </div>
      <nav className="flex-1 px-3 py-6">
        <p className="px-3 pb-3 text-[10px] font-semibold uppercase tracking-[.2em] text-sidebar-muted/75">Espace de travail</p>
        <div className="space-y-1">
        {nav.slice(0, 5).map((item) => {
          const active = path === item.to || path.startsWith(item.to + "/");
          return (
            <Link
              key={item.to}
              to={item.to}
              onClick={onNavigate}
              className={cn(
                "fisfin-nav-item flex items-center gap-3 rounded-xl px-3.5 py-3 text-sm font-medium transition-all duration-200",
                active ? "fisfin-nav-active bg-sidebar-primary text-sidebar-primary-foreground shadow-card" : "text-sidebar-foreground/85 hover:bg-sidebar-accent hover:translate-x-0.5",
              )}
            >
              <item.icon className="h-5 w-5" />
              {item.label}
            </Link>
          );
        })}
        </div>
        <div className="mx-3 my-5 h-px bg-sidebar-border/80" />
        <p className="px-3 pb-3 text-[10px] font-semibold uppercase tracking-[.2em] text-sidebar-muted/75">Compte</p>
        {nav.slice(5).map((item) => {
          const active = path === item.to || path.startsWith(item.to + "/");
          return (
            <Link key={item.to} to={item.to} onClick={onNavigate}
              className={cn("fisfin-nav-item flex items-center gap-3 rounded-lg px-3.5 py-3 text-sm font-medium transition-colors", active ? "fisfin-nav-active text-sidebar-primary-foreground" : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground")}>
              <item.icon className="h-[18px] w-[18px]" />{item.label}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-sidebar-border/70 px-5 py-5">
        <p className="text-[11px] font-semibold uppercase tracking-[.18em] text-sidebar-muted">FISFIN · Finance et suivi financier</p><p className="mt-2 font-display text-lg font-semibold leading-snug text-sidebar-foreground">Votre gestion,<br />simplifiée.</p>
        <div className="mt-3 h-0.5 w-10 bg-sidebar-primary" />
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
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="fisfin-app flex min-h-screen w-full">
      <aside className="fisfin-sidebar-rail sticky top-0 hidden h-screen w-[276px] shrink-0 lg:block"><SidebarContentBlock /></aside>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-72 border-0 p-0">
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SidebarContentBlock onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="fisfin-topbar sticky top-0 z-20 flex h-[68px] items-center gap-2 border-b bg-card/95 px-3 backdrop-blur sm:h-[72px] sm:gap-3 sm:px-4 md:px-8">
          <Button variant="ghost" size="icon" className="lg:hidden" onClick={() => setOpen(true)} aria-label="Ouvrir le menu"><Menu /></Button>

          <div className="flex min-w-0 flex-1 items-center gap-2">
            {ws.activeCompanies.length > 0 && (
              <Select
                value={ws.activeCompany?.id ?? ""}
                onValueChange={(id) => ws.setActiveCompany(id).catch((e) => toast.error(e.message))}
              >
                <SelectTrigger className="h-9 w-full max-w-[180px] bg-card sm:max-w-[220px]" aria-label="Entreprise active">
                  <Building2 className="h-4 w-4 text-muted-foreground" />
                  <SelectValue placeholder="Entreprise" />
                </SelectTrigger>
                <SelectContent>
                  {ws.activeCompanies.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            {ws.fiscalYears.length > 0 && (
              <Select value={ws.activeFiscalYear?.id ?? ""} onValueChange={ws.setActiveFiscalYearId}>
                <SelectTrigger className="hidden h-9 w-[170px] bg-card sm:flex" aria-label="Période">
                  <CalendarDays className="h-4 w-4 text-muted-foreground" />
                  <SelectValue placeholder="Exercice" />
                </SelectTrigger>
                <SelectContent>
                  {ws.fiscalYears.map((f) => <SelectItem key={f.id} value={f.id}>Exercice {f.label}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
          </div>

          <span className="hidden border-l border-border pl-4 text-xs font-medium tabular-nums text-muted-foreground xl:inline">{formatDate(new Date())}</span>

          <DropdownMenu>
            <DropdownMenuTrigger className="flex items-center gap-2 rounded-full p-1 pr-2 hover:bg-muted">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-navy text-sm font-semibold text-primary-foreground">{initials(name)}</span>
              <span className="hidden text-left md:block">
                <span className="block max-w-[160px] truncate text-sm font-semibold">{name}</span>
                <span className="block text-xs text-muted-foreground">{ws.profile?.job_title || "Utilisateur"}</span>
              </span>
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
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
