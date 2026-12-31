import type { SelectHTMLAttributes } from "react";
import { cn } from "../../lib/utils";

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "h-11 max-w-full min-w-0 w-full rounded-s border border-line bg-control px-3 text-sm text-ink shadow-rim outline-none transition-colors focus:border-brand",
        className,
      )}
      {...props}
    />
  );
}
