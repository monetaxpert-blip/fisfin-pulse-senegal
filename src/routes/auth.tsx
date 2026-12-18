import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { z } from "zod";
import { toast } from "sonner";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { LogoLink } from "@/components/brand/Logo";
import { passwordSchema, safeRedirect } from "@/lib/validation";

const search = z.object({
  redirect: z.string().optional(),
  mode: z.enum(["signin", "signup", "forgot"]).optional(),
});

export const Route = createFileRoute("/auth")({
  validateSearch: search,
  head: () => ({
    meta: [
      { title: "Accès à FISFIN | FISFIN" },
      { name: "description", content: "Connectez-vous, créez votre compte ou réinitialisez votre mot de passe FISFIN." },
      { property: "og:title", content: "Accès à FISFIN | FISFIN" },
      { property: "og:description", content: "Accédez à votre espace de suivi financier FISFIN." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: AuthPage,
});

const emailSchema = z.string().trim().email("Adresse e-mail invalide").max(255);

function authErrorMessage(message: string): string {
  const value = message.toLowerCase();
  if (value.includes("invalid login credentials")) return "Identifiants incorrects.";
  if (value.includes("email not confirmed")) return "Confirmez d’abord votre adresse e-mail.";
  if (value.includes("email logins are disabled")) return "La connexion par e-mail est désactivée dans la configuration du service.";
  if (value.includes("email rate limit") || value.includes("over_email_send_rate_limit")) return "Trop de demandes d’e-mail ont été effectuées. Patientez avant de réessayer.";
  if (value.includes("user already registered")) return "Un compte existe déjà pour cette adresse e-mail.";
  if (value.includes("password")) return "Le mot de passe ne respecte pas les règles de sécurité.";
  return "L’opération n’a pas pu aboutir. Vérifiez votre connexion et réessayez.";
}

function AuthPage() {
  const { redirect, mode } = Route.useSearch();
  const navigate = useNavigate();
  const target = safeRedirect(redirect);
  const [tab, setTab] = useState<"signin" | "signup" | "forgot">(mode ?? "signin");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<string | null>(null);

  useEffect(() => { setTab(mode ?? "signin"); }, [mode]);
  useEffect(() => {
    document.title = tab === "signup"
      ? "Inscription | FISFIN"
      : tab === "forgot"
        ? "Mot de passe oublié | FISFIN"
        : "Connexion | FISFIN";
  }, [tab]);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) navigate({ to: target, replace: true });
    }).catch(() => undefined);
    const { data } = supabase.auth.onAuthStateChange((e, s) => {
      if (e === "SIGNED_IN" && s) navigate({ to: target, replace: true });
    });
    return () => data.subscription.unsubscribe();
  }, [navigate, target]);

  async function onSignIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = emailSchema.safeParse(f.get("email"));
    if (!email.success) return toast.error(email.error.issues[0]!.message);
    setBusy(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email: email.data, password: String(f.get("password") ?? "") });
      if (error) toast.error(authErrorMessage(error.message));
    } catch {
      toast.error("Connexion impossible pour le moment. Vérifiez votre connexion et réessayez.");
    } finally {
      setBusy(false);
    }
  }

  async function onSignUp(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const name = z.string().trim().min(2, "Nom complet requis").max(100).safeParse(f.get("full_name"));
    const email = emailSchema.safeParse(f.get("email"));
    const pwd = passwordSchema.safeParse(f.get("password"));
    const err = [name, email, pwd].find((r) => !r.success);
    if (err && !err.success) return toast.error(err.error.issues[0]!.message);
    if (f.get("password") !== f.get("confirm")) return toast.error("Les mots de passe ne correspondent pas.");
    setBusy(true);
    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.data!,
        password: pwd.data!,
        options: { emailRedirectTo: window.location.origin + target, data: { full_name: name.data } },
      });
      if (error) return toast.error(authErrorMessage(error.message));
      if (!data.session) setSent(`Un e-mail de confirmation a été envoyé à ${email.data}. Cliquez sur le lien pour activer votre compte.`);
    } catch {
      toast.error("Création du compte impossible pour le moment. Vérifiez votre connexion et réessayez.");
    } finally {
      setBusy(false);
    }
  }

  async function onForgot(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const email = emailSchema.safeParse(new FormData(e.currentTarget).get("email"));
    if (!email.success) return toast.error(email.error.issues[0]!.message);
    setBusy(true);
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email.data, { redirectTo: `${window.location.origin}/reset-password` });
      if (error) return toast.error(authErrorMessage(error.message));
      setSent(`Si un compte existe pour ${email.data}, un lien de réinitialisation vient d'être envoyé.`);
    } catch {
      toast.error("Envoi impossible pour le moment. Vérifiez votre connexion et réessayez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fisfin-public-auth grid min-h-screen lg:grid-cols-2">
      <aside data-scroll-reveal className="fisfin-auth-aside relative hidden overflow-hidden bg-sidebar-gradient p-12 text-sidebar-foreground lg:flex lg:flex-col lg:justify-between">
        <div className="fisfin-auth-logo-wrap"><LogoLink className="fisfin-auth-logo w-fit px-4 py-3" imgClassName="h-24" /></div>
        <div>
          <div className="fisfin-auth-brand-copy"><p className="fisfin-auth-eyebrow">FINANCE ET SUIVI FINANCIER</p><h2>Votre gestion,<br /><span>simplifiée.</span></h2><p className="fisfin-auth-description">Suivez la santé financière de votre entreprise, mois après mois.</p></div>
          <p className="mt-4 max-w-md text-sidebar-muted">FISFIN accompagne les PME dans le suivi de leur santé financière.</p>
        </div>
        <p className="text-xs text-sidebar-muted">Vos données restent strictement privées et isolées par entreprise.</p>
      </aside>
      <main className="flex min-w-0 items-center justify-center p-6">
        <div className="w-full max-w-md">
          <div className="fisfin-auth-mobile-brand mb-8 flex justify-center lg:hidden"><LogoLink className="fisfin-auth-mobile-logo" imgClassName="h-20" /></div>
          {sent ? (
            <div data-scroll-reveal className="fisfin-auth-card rounded-2xl border bg-card p-8 shadow-card">
              <h1 className="text-xl font-bold text-navy">Vérifiez votre boîte e-mail</h1>
              <p className="mt-3 text-sm text-muted-foreground">{sent}</p>
              <Button className="mt-6 w-full" variant="outline" onClick={() => { setSent(null); setTab("signin"); }}>Retour à la connexion</Button>
            </div>
          ) : (
            <div data-scroll-reveal className="fisfin-auth-card rounded-2xl border bg-card p-8 shadow-card">
              <p className="fisfin-auth-card-eyebrow">ESPACE FINANCIER SÉCURISÉ</p><h1 className="text-2xl font-bold text-navy">{tab === "signup" ? "Créer un compte" : tab === "forgot" ? "Mot de passe oublié" : "Connexion"}</h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {tab === "forgot" ? "Recevez un lien pour définir un nouveau mot de passe." : "Retrouvez votre espace de suivi financier."}
              </p>
              <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
                {tab !== "forgot" && (
                  <TabsList className="mb-5 grid w-full grid-cols-2">
                    <TabsTrigger value="signin">Connexion</TabsTrigger>
                    <TabsTrigger value="signup">Inscription</TabsTrigger>
                  </TabsList>
                )}
                <TabsContent value="signin">
                  <form onSubmit={onSignIn} className="space-y-4">
                    <Field label="Adresse e-mail" name="email" type="email" autoComplete="email" />
                    <Field label="Mot de passe" name="password" type="password" autoComplete="current-password" />
                    <button type="button" className="text-sm font-medium text-primary hover:underline" onClick={() => setTab("forgot")}>Mot de passe oublié ?</button>
                    <Button type="submit" variant="brand" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Se connecter</Button>
                  </form>
                </TabsContent>
                <TabsContent value="signup">
                  <form onSubmit={onSignUp} className="space-y-4">
                    <Field label="Nom complet" name="full_name" autoComplete="name" />
                    <Field label="Adresse e-mail" name="email" type="email" autoComplete="email" />
                    <Field label="Mot de passe (8 caractères, lettre et chiffre)" name="password" type="password" autoComplete="new-password" />
                    <Field label="Confirmer le mot de passe" name="confirm" type="password" autoComplete="new-password" />
                    <Button type="submit" variant="brand" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Créer mon compte</Button>
                  </form>
                </TabsContent>
                <TabsContent value="forgot">
                  <form onSubmit={onForgot} className="mt-4 space-y-4">
                    <Field label="Adresse e-mail" name="email" type="email" autoComplete="email" />
                    <Button type="submit" variant="brand" className="w-full" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Envoyer le lien</Button>
                    <Button type="button" variant="ghost" className="w-full" onClick={() => setTab("signin")}>Retour à la connexion</Button>
                  </form>
                </TabsContent>
              </Tabs>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}

function Field({ label, name, type = "text", autoComplete }: { label: string; name: string; type?: string; autoComplete?: string }) {
  const [visible, setVisible] = useState(false);
  const password = type === "password";
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>{label}</Label>
      <div className={password ? "relative" : undefined}>
        <Input
          id={name}
          name={name}
          type={password && visible ? "text" : type}
          autoComplete={autoComplete}
          required
          className={password ? "pr-11" : undefined}
        />
        {password && (
          <button
            type="button"
            onClick={() => setVisible((value) => !value)}
            aria-label={visible ? "Masquer le mot de passe" : "Afficher le mot de passe"}
            aria-pressed={visible}
            className="absolute inset-y-0 right-2 flex w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {visible ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        )}
      </div>
    </div>
  );
}

