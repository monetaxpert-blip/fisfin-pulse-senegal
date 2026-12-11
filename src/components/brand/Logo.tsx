import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";

type LogoTone = "dark" | "light";

/** Horizontal FISFIN wordmark with a compact financial-growth symbol. */
export function Logo({ className, tone = "dark", markClassName }: { className?: string; tone?: LogoTone; markClassName?: string }) {
  const light = tone === "light";
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <svg
        viewBox="0 0 44 44"
        role="img"
        aria-label="Symbole FISFIN"
        className={cn("h-10 w-10 shrink-0", markClassName)}
        fill="none"
      >
        <rect x="1" y="1" width="42" height="42" rx="13" fill={light ? "#FFFFFF" : "#173FC2"} />
        <path d="M11 29.5V23.5C11 22.4 11.9 21.5 13 21.5H15C16.1 21.5 17 22.4 17 23.5V29.5" stroke={light ? "#173FC2" : "#FFFFFF"} strokeWidth="2.8" strokeLinecap="round" />
        <path d="M21 29.5V17.5C21 16.4 21.9 15.5 23 15.5H25C26.1 15.5 27 16.4 27 17.5V29.5" stroke={light ? "#173FC2" : "#FFFFFF"} strokeWidth="2.8" strokeLinecap="round" />
        <path d="M31 29.5V11.5" stroke={light ? "#173FC2" : "#FFFFFF"} strokeWidth="2.8" strokeLinecap="round" />
        <path d="M10 33H34" stroke={light ? "#173FC2" : "#FFFFFF"} strokeOpacity=".5" strokeWidth="1.8" strokeLinecap="round" />
        <circle cx="31" cy="11.5" r="2.2" fill={light ? "#173FC2" : "#FFFFFF"} />
      </svg>
      <span className="flex min-w-0 flex-col leading-none">
        <span className={cn("font-display text-[1.32rem] font-extrabold tracking-[.11em]", light ? "text-white" : "text-[#102746]")}>FISFIN</span>
        <span className={cn("mt-1 text-[8px] font-semibold uppercase tracking-[.19em]", light ? "text-white/65" : "text-[#657796]")}>Pilotage financier</span>
      </span>
    </span>
  );
}

/** Responsive wordmark that always links back to the public home page. */
export function LogoLink({ className, imgClassName, surface = true, tone = "dark" }: { className?: string; imgClassName?: string; surface?: boolean; tone?: LogoTone }) {
  return (
    <Link
      to="/"
      aria-label="FISFIN — retour à l’accueil"
      className={cn(
        "inline-flex shrink-0 items-center justify-center rounded-xl transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        surface && "bg-card px-2.5 py-1 shadow-card",
        className,
      )}
    >
      <Logo tone={tone} markClassName={imgClassName} />
    </Link>
  );
}
