import { CarFront } from "lucide-react";
import { cn } from "@/lib/utils";

/** App wordmark. Deliberately generic (no manufacturer logo) — this is an independent project. */
export function Brand({ className, inverted = false }: { className?: string; inverted?: boolean }) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <span
        className={cn(
          "grid size-8 place-items-center rounded-lg",
          inverted ? "bg-white/15 text-white" : "bg-primary text-primary-foreground",
        )}
      >
        <CarFront className="size-4.5" aria-hidden />
      </span>
      <span className="leading-tight">
        <span className={cn("block text-sm font-semibold tracking-tight", inverted && "text-white")}>
          Hyundai Assistant
        </span>
        <span
          className={cn(
            "block text-[11px] font-medium uppercase tracking-[0.12em]",
            inverted ? "text-white/60" : "text-muted-foreground",
          )}
        >
          Brochure-backed AI
        </span>
      </span>
    </div>
  );
}
