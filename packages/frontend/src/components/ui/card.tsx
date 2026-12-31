import type { HTMLAttributes } from "react";
import { cn } from "../../lib/utils";

export function Card({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "min-w-0 rounded-m bg-surface-2 p-4 sm:p-5",
        className,
      )}
      {...props}
    />
  );
}
