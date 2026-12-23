import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { User } from "@supabase/supabase-js";
import { LayoutDashboard, Gauge, ChartNoAxesCombined, FileText, Upload, Settings, LogOut, Menu } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { WorkspaceProvider, useWorkspace } from "@/lib/workspace";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

const nav = [
  { to: "/tableau-de-bord", label: "Tableau de bord", icon: LayoutDashboard },
  { to: "/analyse-financiere", label: "Indicateurs", icon: Gauge },
  { to: "/analyse-financiere", label: "Analyse", icon: ChartNoAxesCombined },
  { to: "/analyse-financiere", label: "Rapports", icon: FileText },
  { to: "/imports", label: "Import", icon: Upload },
  { to: "/profil", label: "Paramètres", icon: Settings },
] as const;

export function AppShell({ user }: { user: User }) {
  return <WorkspaceProvider user={user}><ShellInner /></WorkspaceProvider>;
}

function SidebarContentBlock({ onNavigate }: { onNavigate?: () => void }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const ws = useWorkspace();
  const period = ws.activeFiscalYear?.label ? `Exercice ${ws.activeFiscalYear.label}` : "Exercice non défini";
  const latestDate = ws.activeFiscalYear?.end_date
    ? new Date(ws.activeFiscalYear.end_date + "T00:00:00Z").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    : null;
  return (
    <div className="fisfin-sidebar flex h-full flex-col bg-[#0A1628] px-4 py-6 text-white">
      <div className="flex items-center gap-3 px-1">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#1E5AA8] text-xl font-extrabold text-white">F</span>
        <span className="fisfin-sidebar-wordmark text-xl font-bold tracking-[1px] text-white">FISFIN</span>
      </div>
      <nav className="mt-8 flex-1 space-y-1">
        {nav.map((item, index) => {
          const active = index === 0 ? path === item.to : path === item.to && index === 1;
          return (
            <Link key={item.label} to={item.to} onClick={onNavigate}
              className={cn("fisfin-nav-item relative flex h-11 items-center gap-3 rounded-[10px] px-[14px] text-sm font-medium transition-colors",
                active ? "bg-[#14315E] font-bold text-white before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:rounded-l before:bg-[#5B9BD5]" : "text-[#A8B3C5] hover:bg-[#111F36] hover:text-white")}>
              <item.icon className={cn("h-[18px] w-[18px] shrink-0", active ? "text-[#5B9BD5]" : "text-[#7C8AA0")} />
              <span className="fisfin-sidebar-label">{item.label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="fisfin-company-context rounded-xl bg-[#111F36] p-4">
        <p className="truncate text-[13px] font-bold text-white">{ws.activeCompany?.name ?? "Aucune entreprise"}</p>
        <p className="mt-1 text-xs text-[#8A97AC]">{period}</p>
        <p className="mt-2 flex items-center gap-2 text-xs text-[#8A97AC]">
          <span className="h-2 w-2 shrink-0 rounded-full bg-[#16A34A]" />
          <span className="truncate">{latestDate ? `Données au ${latestDate}` : "Données non disponibles"}</span>
        </p>
      </div>
    </div>
  );
}

function ShellInner() {
  const [open, setOpen] = useState(false);
  const ws = useWorkspace();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const isDashboard = path === "/tableau-de-bord";
  const name = ws.profile?.full_name || ws.user.email || "";
  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }
  return (
    <div className="fisfin-app flex min-h-screen w-full bg-[#F4F6F9]">
      <aside className="fisfin-sidebar-rail sticky top-0 hidden h-screen w-[240px] shrink-0 lg:block"><SidebarContentBlock /></aside>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="fisfin-mobile-sheet border-0 p-0" aria-describedby={undefined}>
          <SheetTitle className="sr-only">Navigation</SheetTitle><SidebarContentBlock onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
      <div className="flex min-w-0 flex-1 flex-col">
        {!isDashboard && <header className="fisfin-topbar sticky top-0 z-20 flex min-h-[76px] items-center gap-3 border-b bg-white px-3 sm:px-5 md:px-8">
          <Button variant="ghost" size="icon" className="fisfin-menu-trigger shrink-0 lg:hidden" onClick={() => setOpen(true)} aria-label="Ouvrir le menu"><Menu /></Button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-[#0A1628]">{ws.activeCompany?.name ?? "FISFIN"}</p>
            <p className="text-xs text-[#6B778C]">{ws.activeFiscalYear ? `Exercice ${ws.activeFiscalYear.label}` : "Espace financier"}</p>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger className="flex items-center gap-2 rounded-lg p-1.5 hover:bg-slate-50">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#0F2A52] text-xs font-bold text-white">{initials(name)}</span>
              <span className="hidden text-left text-xs font-semibold text-[#0A1628] md:block">{name}</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel className="truncate">{ws.user.email}</DropdownMenuLabel><DropdownMenuSeparator />
              <DropdownMenuItem onClick={signOut}><LogOut className="mr-2 h-4 w-4" />Se déconnecter</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </header>}
        <main className={cn("fisfin-main min-w-0 flex-1", isDashboard ? "p-0" : "px-4 py-6 sm:px-6 md:px-8 md:py-9")}>
          {!isDashboard && <Button variant="ghost" size="icon" className="mb-3 lg:hidden" onClick={() => setOpen(true)} aria-label="Ouvrir le menu"><Menu /></Button>}
          <Outlet />
        </main>
      </div>
      <style>{`
        .fisfin-sidebar-rail { width: 240px !important; box-shadow: none !important; }
        .fisfin-sidebar { background: #0A1628 !important; }
        .fisfin-sidebar::after { display: none !important; }
        .fisfin-sidebar .fisfin-nav-active { background: #14315E !important; box-shadow: none !important; }
        .fisfin-sidebar .fisfin-nav-item::before { display: none !important; }
        .fisfin-sidebar .fisfin-nav-active::before { display: block !important; content: "" !important; }
        @media (max-width: 1099px) {
          .fisfin-sidebar-rail { width: 72px !important; }
          .fisfin-sidebar { padding-left: 12px !important; padding-right: 12px !important; }
          .fisfin-sidebar-wordmark, .fisfin-sidebar-label, .fisfin-company-context { display: none !important; }
          .fisfin-nav-item { justify-content: center; padding-left: 0 !important; padding-right: 0 !important; }
        }
      `}</style>
    </div>
  );
}
