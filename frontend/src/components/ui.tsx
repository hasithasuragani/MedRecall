import { forwardRef, type ButtonHTMLAttributes, type HTMLAttributes } from "react";

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "accent" | "quiet";
const VARIANT: Record<Variant, string> = { primary: "btn-primary", accent: "btn-accent", quiet: "btn-quiet" };

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "md" | "lg"; loading?: boolean }>(
  function Button({ variant = "primary", size = "md", loading, className, children, disabled, ...rest }, ref) {
    return (
      <button ref={ref} className={cx(VARIANT[variant], size === "lg" && "btn-lg", className)} disabled={disabled || loading} aria-busy={loading || undefined} {...rest}>
        {loading && <span className="h-3.5 w-3.5 animate-spin rounded-full border-[1.5px] border-current border-r-transparent" aria-hidden="true" />}
        {children}
      </button>
    );
  },
);

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cx("card", className)} {...rest} />;
}

/** Placeholder block while data loads. */
export function Skeleton({ className }: { className?: string }) {
  return <span className={cx("skeleton block rounded-[6px]", className)} aria-hidden="true" />;
}

/** A card-shaped group of skeleton rows. */
export function SkeletonRows({ rows = 4, className }: { rows?: number; className?: string }) {
  return (
    <div className={cx("space-y-3", className)} role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4">
          <Skeleton className="h-9 w-9 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
        </div>
      ))}
    </div>
  );
}
