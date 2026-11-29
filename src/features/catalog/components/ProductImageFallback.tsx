import { CategoryArtwork, categoryArtwork } from "./category-artwork";

export function ProductImageFallback({ category, categoryRootSlug }: { category?: string | null; categoryRootSlug?: string | null }) {
  const variant = categoryArtwork(categoryRootSlug);
  return (
    <div data-product-fallback={variant} className="flex aspect-square w-full flex-col items-center justify-center gap-4 overflow-hidden rounded-xs bg-linear-to-br from-card to-secondary p-6 text-center">
      <CategoryArtwork variant={variant} />
      <div className="min-w-0 space-y-2">
        <p className="line-clamp-2 wrap-anywhere font-heading text-lg leading-tight font-medium text-foreground">
          {category?.trim() || "Automotive supplies"}
        </p>
        <p className="text-xs text-muted-foreground">Photo coming soon</p>
      </div>
    </div>
  );
}
