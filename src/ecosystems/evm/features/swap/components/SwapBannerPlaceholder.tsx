export function SwapBannerPlaceholder() {
  return (
    <section class="swap-banner-placeholder" aria-hidden="true">
      <div class="swap-banner-blur" />
      <div class="swap-banner-sheen" />
      <div class="swap-banner-skeleton-copy">
        <span class="swap-banner-skeleton-line swap-banner-skeleton-line-primary" />
        <span class="swap-banner-skeleton-line swap-banner-skeleton-line-secondary" />
      </div>
      <span class="swap-banner-skeleton-chip" />
    </section>
  );
}

