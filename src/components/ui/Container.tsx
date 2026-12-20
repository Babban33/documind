import type { ReactNode } from "react";

interface ContainerProps {
  children: ReactNode;
  className?: string;
}

/**
 * Centered 1200px max-width page container matching Stitch layout spacing.
 */
export function Container({ children, className = "" }: ContainerProps) {
  return (
    <div
      className={`max-w-[1200px] mx-auto px-lg md:px-xl ${className}`.trim()}
    >
      {children}
    </div>
  );
}
