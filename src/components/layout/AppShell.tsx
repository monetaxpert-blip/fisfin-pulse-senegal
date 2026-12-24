import { Link, Outlet, useNavigate, useRouterState } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { User } from "@supabase/supabase-js";
import { LayoutDashboard, ChartNoAxesCombined, FileText, Upload, Settings, LogOut, Menu, Building2, CircleHelp } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { WorkspaceProvider, useWorkspace } from "@/lib/workspace";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { initials } from "@/lib/format";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Logo } from "@/components/brand/Logo";

const nav = [
  { to: "/tableau-de-bord", label: "Tableau de bord", icon: LayoutDashboard },
  { to: "/analyse-financiere", label: "Analyse", icon: ChartNoAxesCombined },
  { to: "/rapports", label: "Rapports", icon: FileText },
  { to: "/imports", label: "Import", icon: Upload },
  { to: "/profil", label: "Paramètres", icon: Settings },
] as const;

export function AppShell({ user }: { user: User }) {
  return <WorkspaceProvider user={user}><ShellInner /></WorkspaceProvider>;
}

function SidebarContentBlock({ onNavigate, analysisMode = false }: { onNavigate?: () => void; analysisMode?: boolean }) {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const ws = useWorkspace();
  const [helpOpen, setHelpOpen] = useState(false);
  const period = ws.activeFiscalYear?.label ? "Exercice " + ws.activeFiscalYear.label : "Exercice non défini";
  const latestDate = ws.activeFiscalYear?.end_date
    ? new Date(ws.activeFiscalYear.end_date + "T00:00:00Z").toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    : null;
  const analysisNav = [
    { to: "/tableau-de-bord", label: "Tableau de bord", icon: LayoutDashboard },
    { to: "/analyse-financiere", label: "Analyse financière", icon: ChartNoAxesCombined },
    { to: "/rapports", label: "Rapports", icon: FileText },
    { to: "/entreprises", label: "Entreprises", icon: Building2 },
    { to: "/profil", label: "Paramètres", icon: Settings },
  ] as const;
  const navItems = analysisMode ? analysisNav : nav;
  return (
    <>
      <div className={cn("fisfin-sidebar flex h-full flex-col bg-[#0A1628] px-4 py-6 text-white", analysisMode && "fisfin-analysis-sidebar")}>
        {analysisMode ? (
          <div className="flex h-[112px] shrink-0 flex-col items-center justify-center gap-1 text-center">
            <ChartNoAxesCombined className="h-10 w-10 text-[#75B8FF]" strokeWidth={2.5}/>
            <span className="text-[27px] font-extrabold leading-none tracking-[.04em] text-white">FISFIN</span>
            <span className="text-[10px] text-[#DCE8F8]">Votre gestion, simplifiée.</span>
          </div>
        ) : (
          <div className="flex h-[112px] shrink-0 items-center justify-center rounded-xl bg-white p-1.5 shadow-sm"><Logo className="h-[104px] w-[112px] object-contain" /></div>
        )}
        <nav className={cn("mt-8 flex-1 space-y-1", analysisMode && "mt-7")}>
          {navItems.map((item) => {
            const active = path === item.to;
            return (
              <Link key={item.label} to={item.to} onClick={onNavigate}
                className={cn("fisfin-nav-item relative flex h-11 items-center gap-3 rounded-[10px] px-[14px] text-sm font-medium transition-colors", active && "fisfin-nav-active",
                  active ? "bg-[#14315E] font-bold text-white before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:rounded-l before:bg-[#5B9BD5]" : "text-[#A8B3C5] hover:bg-[#111F36] hover:text-white")}>
                <item.icon className={cn("h-[18px] w-[18px] shrink-0", active ? "text-[#5B9BD5]" : "text-[#7C8AA0]")} />
                <span className="fisfin-sidebar-label">{item.label}</span>
              </Link>
            );
          })}
          {analysisMode && <button type="button" onClick={() => setHelpOpen(true)} className="fisfin-nav-item flex h-11 w-full items-center gap-3 rounded-[10px] px-[14px] text-left text-sm font-medium text-[#A8B3C5] transition-colors hover:bg-[#111F36] hover:text-white"><CircleHelp className="h-[18px] w-[18px] shrink-0 text-[#7C8AA0]"/><span className="fisfin-sidebar-label">Aide</span></button>}
        </nav>
        {analysisMode ? (
          <div className="relative mt-auto overflow-hidden pt-10">
            <svg viewBox="0 0 220 130" className="mb-2 h-auto w-full opacity-35" aria-hidden="true">
              <path d="M0 130V82h18V65h12v65M36 130V48h20v82M62 130V75h14V56h10v74M96 130V34h24v96M126 130V68h18V50h13v80M164 130V84h17V61h12v69M199 130V42h21v88" fill="#174A91"/>
              <path d="M0 130h220M45 48v82M103 34v96M206 42v88" stroke="#7EB9FF" strokeWidth="1.5" fill="none"/>
            </svg>
            <p className="text-center text-[9px] leading-4 text-[#DCE8F8]">© 2026 FISFIN<br/>TOUS DROITS RÉSERVÉS</p>
          </div>
        ) : (
          <div className="fisfin-company-context rounded-xl bg-[#111F36] p-4">
            <p className="truncate text-[13px] font-bold text-white">{ws.activeCompany?.name ?? "Aucune entreprise"}</p>
            <p className="mt-1 text-xs text-[#8A97AC]">{period}</p>
            <p className="mt-2 flex items-center gap-2 text-xs text-[#8A97AC]">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#16A34A]" />
              <span className="truncate">{latestDate ? "Données au " + latestDate : "Données non disponibles"}</span>
            </p>
          </div>
        )}
      </div>
      {analysisMode && <Dialog open={helpOpen} onOpenChange={setHelpOpen}><DialogContent><DialogHeader><DialogTitle>Aide FISFIN</DialogTitle><DialogDescription>Retrouvez les principales étapes pour utiliser votre espace financier.</DialogDescription></DialogHeader><div className="space-y-3 text-sm text-slate-600"><p><strong className="text-[#102746]">1. Importer une balance</strong><br/>Ajoutez votre balance mensuelle au format Excel depuis la rubrique Import.</p><p><strong className="text-[#102746]">2. Vérifier les données</strong><br/>Contrôlez les correspondances et les anomalies avant validation.</p><p><strong className="text-[#102746]">3. Analyser les résultats</strong><br/>Consultez les indicateurs et les diagnostics calculés à partir de la balance.</p></div><div className="flex justify-end"><Button onClick={() => setHelpOpen(false)}>Fermer</Button></div></DialogContent></Dialog>}
    </>
  );
}
function ShellInner() {
  const [open, setOpen] = useState(false);
  const ws = useWorkspace();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const path = useRouterState({ select: (s) => s.location.pathname });
  const isDashboard = path === "/tableau-de-bord";
  const isAnalysis = path === "/analyse-financiere";
  const name = ws.profile?.full_name || ws.user.email || "";
  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }
  return (
    <div className="fisfin-app flex min-h-screen w-full bg-[#F4F6F9]">
      {!isDashboard && <aside className={cn("fisfin-sidebar-rail sticky top-0 hidden h-screen w-[240px] shrink-0 lg:block", isAnalysis && "fisfin-analysis-sidebar-rail")}><SidebarContentBlock analysisMode={isAnalysis} /></aside>}
      {!isDashboard && <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="fisfin-mobile-sheet border-0 p-0" aria-describedby={undefined}>
          <SheetTitle className="sr-only">Navigation</SheetTitle><SidebarContentBlock onNavigate={() => setOpen(false)} analysisMode={isAnalysis} />
        </SheetContent>
      </Sheet>}
      <div className="flex min-w-0 flex-1 flex-col">
        {!isDashboard && !isAnalysis && <header className="fisfin-topbar sticky top-0 z-20 flex min-h-[76px] items-center gap-3 border-b bg-white px-3 sm:px-5 md:px-8">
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
        <main className={cn("fisfin-main min-w-0 flex-1", isDashboard ? "p-0" : isAnalysis ? "fisfin-analysis-main px-4 py-5 sm:px-5 md:px-6 md:py-6" : "px-4 py-6 sm:px-6 md:px-8 md:py-9")}>
          {!isDashboard && <Button variant="ghost" size="icon" className="mb-3 lg:hidden" onClick={() => setOpen(true)} aria-label="Ouvrir le menu"><Menu /></Button>}
          <Outlet />
        </main>
      </div>
      <style>{`
        .fisfin-sidebar-rail { width: 240px !important; box-shadow: none !important; }
        .fisfin-analysis-sidebar-rail { width: 172px !important; }
        .fisfin-analysis-sidebar { padding: 14px 10px 12px !important; }
        .fisfin-analysis-sidebar .fisfin-nav-item { height: 42px !important; min-height: 42px !important; padding-left: 10px !important; padding-right: 8px !important; font-size: 11px !important; gap: 9px !important; border-radius: 7px !important; }
        .fisfin-analysis-main { padding: 20px 24px 24px !important; }
        .fisfin-analysis-main > * { max-width: none !important; }
        @media (max-width: 1023px) { .fisfin-analysis-sidebar-rail { width: 240px !important; } .fisfin-analysis-main { padding: 14px !important; } }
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
