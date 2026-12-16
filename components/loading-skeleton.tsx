export interface SkeletonProps {
  width?: string;
  height?: string;
  className?: string;
  count?: number;
}

export function Skeleton({
  width = "w-full",
  height = "h-4",
  className = "",
  count = 1,
}: SkeletonProps) {
  return (
    <>
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          aria-hidden="true"
          className={`${width} ${height} bg-[var(--line)] motion-safe:animate-pulse ${className}`}
        />
      ))}
    </>
  );
}
