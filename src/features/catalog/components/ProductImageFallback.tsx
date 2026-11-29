export function ProductImageFallback({ category }: { category?: string | null }) {
  return (
    <div className="flex aspect-square w-full flex-col items-center justify-center gap-4 overflow-hidden rounded-xs bg-linear-to-br from-card to-secondary p-6 text-center">
      <svg
        aria-hidden="true"
        viewBox="0 0 160 140"
        fill="none"
        className="w-2/5 max-w-40 shrink-0 text-primary"
      >
        <circle cx="80" cy="70" r="60" fill="currentColor" opacity="0.06" />
        <circle cx="80" cy="70" r="48" stroke="currentColor" opacity="0.15" />
        <path
          d="M80 28C71 43 53 62 53 79a27 27 0 0 0 54 0c0-17-18-36-27-51Z"
          fill="currentColor"
          fillOpacity="0.12"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinejoin="round"
        />
        <path d="M65 80a15 15 0 0 0 15 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        <path d="M24 113h112" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <div className="min-w-0 space-y-2">
        <p className="wrap-anywhere font-heading text-lg leading-tight font-medium text-foreground">
          {category?.trim() || "Automotive supplies"}
        </p>
        <p className="text-xs text-muted-foreground">Photo coming soon</p>
      </div>
    </div>
  );
}
