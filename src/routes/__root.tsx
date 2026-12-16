import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { supabase } from "@/integrations/supabase/client";
import { Toaster } from "@/components/ui/sonner";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page introuvable</h2>
        <p className="mt-2 text-sm text-muted-foreground">La page demandée n'existe pas ou a été déplacée.</p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Retour à l'accueil
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">Cette page n'a pas pu être chargée</h1>
        <p className="mt-2 text-sm text-muted-foreground">Une erreur est survenue. Réessayez ou revenez à l'accueil.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Réessayer
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Accueil
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: "FISFIN | Votre gestion simplifiée" },
      { name: "description", content: "Plateforme de pilotage financier des PME sénégalaises selon le référentiel SYSCOHADA." },
      { property: "og:title", content: "FISFIN | Votre gestion simplifiée" },
      { property: "og:description", content: "Plateforme de pilotage financier des PME sénégalaises selon le référentiel SYSCOHADA." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", type: "image/png", href: "/favicon.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Manrope:wght@600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="fr">
      <head>
        <HeadContent />
      </head>
      <body>
        <style>{String.raw`
/* Legacy media-query fallback: iOS Safari 15 (iPhone 7 Plus). Kept inline
   so the CSS optimizer cannot rewrite max-width into unsupported range syntax. */
@media only screen and (max-width: 1024px) {
  .fisfin-x-links, .fisfin-x-actions { display: none !important; }
  .fisfin-x-menu { display: inline-flex !important; }
  .fisfin-x-nav-inner {
    display: flex !important; width: calc(100% - 32px) !important;
    min-height: 68px !important; height: 68px !important;
    margin: 0 auto !important; align-items: center !important;
    justify-content: space-between !important; gap: 16px !important;
  }
  .fisfin-x-nav .fisfin-x-logo { display: inline-flex !important; min-width: 0 !important; max-width: calc(100% - 58px) !important; }
  .fisfin-x-nav .fisfin-x-logo img { display: block !important; height: 34px !important; width: auto !important; max-width: 148px !important; object-fit: contain !important; }
  .fisfin-x-hero { width: 100% !important; min-height: 0 !important; padding: 88px 22px 24px !important; box-sizing: border-box !important; }
  .fisfin-x-hero-grid { display: flex !important; width: 100% !important; min-width: 0 !important; min-height: 0 !important; flex-direction: column !important; align-items: stretch !important; gap: 8px !important; margin: 18px auto 24px !important; }
  .fisfin-x-hero-copy { width: 100% !important; min-width: 0 !important; padding: 22px 0 0 !important; }
  .fisfin-x-hero h1 { max-width: 100% !important; font-size: 56px !important; line-height: .98 !important; letter-spacing: -.075em !important; }
  .fisfin-x-lead { width: 100% !important; max-width: 38rem !important; font-size: 14px !important; line-height: 1.8 !important; }
  .fisfin-x-monument { width: 100% !important; max-width: 390px !important; margin: 0 auto !important; }
  .fisfin-x-intro, .fisfin-x-reading, .fisfin-x-reliability, .fisfin-x-closing { display: block !important; width: 100% !important; min-width: 0 !important; padding: 72px 22px !important; box-sizing: border-box !important; }
  .fisfin-x-intro-main, .fisfin-x-intro-aside, .fisfin-x-reading-aside { min-width: 0 !important; width: 100% !important; }
  .fisfin-x-intro-aside { margin-top: 28px !important; }
  .fisfin-x-process { width: 100% !important; min-width: 0 !important; padding: 72px 22px 82px !important; box-sizing: border-box !important; }
  .fisfin-x-process-head { display: block !important; margin-bottom: 30px !important; }
  .fisfin-x-process-row { display: grid !important; grid-template-columns: 34px 28px minmax(0,1fr) 20px !important; grid-template-rows: auto auto !important; grid-template-areas: "number icon title arrow" ". . description description" !important; align-items: center !important; column-gap: 11px !important; row-gap: 12px !important; min-width: 0 !important; padding: 22px 0 !important; }
  .fisfin-x-step-no { grid-area: number !important; }
  .fisfin-x-step-icon { grid-area: icon !important; width: 22px !important; height: 22px !important; }
  .fisfin-x-process-row h3 { grid-area: title !important; min-width: 0 !important; margin: 0 !important; font-size: 24px !important; line-height: 1.12 !important; overflow-wrap: break-word !important; }
  .fisfin-x-process-row p { grid-area: description !important; min-width: 0 !important; max-width: 34rem !important; margin: 0 !important; font-size: 12px !important; line-height: 1.75 !important; overflow-wrap: break-word !important; }
  .fisfin-x-step-arrow { grid-area: arrow !important; justify-self: end !important; }
  .fisfin-x-indicators { margin-top: 42px !important; }
  .fisfin-x-principles { display: block !important; margin-top: 38px !important; }
  .fisfin-x-principles article, .fisfin-x-principles article + article { min-width: 0 !important; padding: 24px 0 !important; border-left: 0 !important; }
  .fisfin-x-footer { display: flex !important; flex-wrap: wrap !important; justify-content: space-between !important; gap: 18px !important; padding: 22px !important; }
}
@media only screen and (max-width: 380px) {
  .fisfin-x-hero, .fisfin-x-intro, .fisfin-x-process, .fisfin-x-reading, .fisfin-x-reliability, .fisfin-x-closing { padding-left: 18px !important; padding-right: 18px !important; }
  .fisfin-x-hero h1 { font-size: 46px !important; }
  .fisfin-x-process-row { grid-template-columns: 28px 24px minmax(0,1fr) 18px !important; column-gap: 8px !important; }
  .fisfin-x-process-row h3 { font-size: 21px !important; }
}
`}</style>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      router.invalidate();
      if (event !== "SIGNED_OUT") queryClient.invalidateQueries();
    });
    return () => data.subscription.unsubscribe();
  }, [router, queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  );
}
