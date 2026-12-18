import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Eye, EyeOff } from "lucide-react";
import { LogoLink } from "@/components/brand/Logo";
import { passwordSchema } from "@/lib/validation";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Nouveau mot de passe | FISFIN" },
      { name: "description", content: "Définissez un nouveau mot de passe pour votre compte FISFIN." },
      { property: "og:title", content: "Nouveau mot de passe | FISFIN" },
      { property: "og:description", content: "Réinitialisation du mot de passe FISFIN." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ResetPassword,
});

function ResetPassword() {
  const navigate = useNavigate();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);

  useEffect(() => {
    const isRecovery = window.location.hash.includes("type=recovery");
    const { data } = supabase.auth.onAuthStateChange((e) => {
      if (e === "PASSWORD_RECOVERY") setReady(true);
    });
    supabase.auth.getSession().then(({ data }) => { if (data.session && isRecovery) setReady(true); });
    return () => data.subscription.unsubscribe();
  }, []);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const pwd = passwordSchema.safeParse(f.get("password"));
    if (!pwd.success) return toast.error(pwd.error.issues[0]!.message);
    if (f.get("password") !== f.get("confirm")) return toast.error("Les mots de passe ne correspondent pas.");
    setBusy(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: pwd.data });
      if (error) {
        const errorText = error.message.toLowerCase();
        const message = errorText.includes("expired") || errorText.includes("invalid refresh token") || errorText.includes("session_not_found")
          ? "Le lien de réinitialisation a expiré. Demandez-en un nouveau depuis la page de connexion."
          : errorText.includes("password")
            ? "Le mot de passe ne respecte pas les règles de sécurité."
            : "Impossible de mettre à jour le mot de passe. Réessayez.";
        return toast.error(message);
      }
      toast.success("Mot de passe mis à jour.");
      navigate({ to: "/tableau-de-bord", replace: true });
    } catch {
      toast.error("Impossible de mettre à jour le mot de passe. Vérifiez votre connexion et réessayez.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <div data-scroll-reveal className="fisfin-auth-card w-full max-w-md rounded-2xl border bg-card p-8 shadow-card">
        <div className="mb-6 flex justify-center"><LogoLink surface={false} imgClassName="h-20" /></div>
        <h1 className="text-xl font-bold text-navy">Nouveau mot de passe</h1>
        {!ready ? (
          <p className="mt-3 text-sm text-muted-foreground">Ouvrez cette page depuis le lien reçu par e-mail. Si le lien a expiré, demandez-en un nouveau depuis la page de connexion.</p>
        ) : (
          <form onSubmit={onSubmit} className="mt-6 space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="password">Nouveau mot de passe</Label>
              <div className="relative">
                <Input id="password" name="password" type={showPassword ? "text" : "password"} autoComplete="new-password" required className="pr-11" />
                <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"} aria-pressed={showPassword} className="absolute inset-y-0 right-2 flex w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="confirm">Confirmer le nouveau mot de passe</Label>
              <div className="relative">
                <Input id="confirm" name="confirm" type={showConfirm ? "text" : "password"} autoComplete="new-password" required className="pr-11" />
                <button type="button" onClick={() => setShowConfirm((value) => !value)} aria-label={showConfirm ? "Masquer la confirmation" : "Afficher la confirmation"} aria-pressed={showConfirm} className="absolute inset-y-0 right-2 flex w-9 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  {showConfirm ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>
            <Button type="submit" variant="brand" className="w-full" disabled={busy}>Enregistrer</Button>
          </form>
        )}
      </div>
    </div>
  );
}
