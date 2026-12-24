import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowDownRight, ArrowRight, ChevronLeft, ChevronRight, Store } from "lucide-react";
import heroIllustration from "../../assets/supplies-hero-b2b.svg";
import { API_BASE_URL } from "../../config";

function resolveMediaUrl(url) {
  if (!url) return "";
  if (/^https?:\/\//i.test(url) || url.startsWith("data:")) return url;
  return `${API_BASE_URL || ""}${url}`;
}

export default function SuppliesHeroBanner({
  banners = [],
  loading = false,
  onExploreClick,
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const touchStartX = useRef(null);

  const count = Array.isArray(banners) ? banners.length : 0;
  const safeIndex = count > 0 ? activeIndex % count : 0;

  useEffect(() => {
    if (count <= 1 || paused) return undefined;
    const timer = setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % count);
    }, 5000);
    return () => clearInterval(timer);
  }, [count, paused]);

  if (loading && count === 0) {
    return (
      <section
        aria-label="Loading promotional banners"
        className="w-full bg-slate-50 border-b border-slate-200/80"
      >
        <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-10 py-10">
          <div className="h-56 sm:h-64 rounded-xl bg-slate-200/70 animate-pulse" />
        </div>
      </section>
    );
  }

  // Fallback default hero when no active promotional banners are configured
  if (count === 0) {
    return (
      <section
        aria-label="Tiffzy Supplies Marketplace Hero"
        className="w-full bg-[var(--supplies-cream)] border-b border-[var(--supplies-border)]"
      >
        <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-10 py-6 sm:py-8 lg:py-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-center">
            <div className="lg:col-span-7 space-y-4">
              <p className="text-xs font-extrabold tracking-widest uppercase text-[var(--supplies-primary)]">
                Tiffzy Supplies Marketplace
              </p>

              <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-[var(--supplies-text)] tracking-tight leading-[1.12]">
                Smarter sourcing for your restaurant business.
              </h1>

              <p className="text-sm sm:text-base text-[var(--supplies-text-secondary)] leading-relaxed max-w-2xl">
                Everything your restaurant needs, from trusted suppliers. Discover quality products, competitive wholesale prices and reliable supply partners with Tiffzy.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={onExploreClick}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[var(--supplies-primary)] text-white text-sm font-bold hover:bg-[var(--supplies-primary-hover)] transition cursor-pointer"
                >
                  <span>Explore Supplies</span>
                  <ArrowDownRight size={16} />
                </button>

                <Link
                  to="/supplier/register"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg border border-[var(--supplies-border)] bg-white text-[var(--supplies-text)] text-sm font-bold hover:bg-[var(--supplies-beige)]/40 transition"
                >
                  <Store size={16} className="text-[var(--supplies-text-secondary)]" />
                  <span>Become a Supplier</span>
                </Link>
              </div>
            </div>

            <div className="lg:col-span-5 flex justify-center lg:justify-end">
              <img
                src={heroIllustration}
                alt="Restaurant wholesale procurement and kitchen supply management"
                loading="eager"
                decoding="async"
                className="w-full max-w-[460px] max-h-[290px] object-contain rounded-xl"
              />
            </div>
          </div>
        </div>
      </section>
    );
  }

  const active = banners[safeIndex];
  const desktopSrc = resolveMediaUrl(active.desktopImageUrl);
  const mobileSrc = resolveMediaUrl(active.mobileImageUrl || active.desktopImageUrl);

  const handleTouchStart = (e) => {
    touchStartX.current = e.touches?.[0]?.clientX ?? null;
  };

  const handleTouchEnd = (e) => {
    if (touchStartX.current === null || count <= 1) return;
    const endX = e.changedTouches?.[0]?.clientX ?? touchStartX.current;
    const diff = touchStartX.current - endX;
    if (diff > 40) {
      setActiveIndex((prev) => (prev + 1) % count);
    } else if (diff < -40) {
      setActiveIndex((prev) => (prev - 1 + count) % count);
    }
    touchStartX.current = null;
  };

  return (
    <section
      aria-label="Tiffzy Supplies Promotional Banners"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      className="relative w-full bg-[var(--supplies-cream)] border-b border-[var(--supplies-border)] overflow-hidden"
    >
      <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-10 py-6 sm:py-8 lg:py-10">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-10 items-center">
          {/* Left: Promotional Headline, Offer & CTA */}
          <div className="lg:col-span-6 space-y-3.5">
            {active.subtitle && (
              <p className="text-xs font-extrabold tracking-widest uppercase text-[var(--supplies-primary)]">
                {active.subtitle}
              </p>
            )}

            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-black text-[var(--supplies-text)] tracking-tight leading-[1.12]">
              {active.title}
            </h1>

            {active.description && (
              <p className="text-sm sm:text-base text-[var(--supplies-text-secondary)] leading-relaxed max-w-2xl">
                {active.description}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                to={active.ctaUrl || "/supplies"}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[var(--supplies-primary)] text-white text-sm font-bold hover:bg-[var(--supplies-primary-hover)] transition"
              >
                <span>{active.ctaLabel || "Shop Now"}</span>
                <ArrowRight size={16} />
              </Link>

              <button
                type="button"
                onClick={onExploreClick}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg border border-[var(--supplies-border)] bg-white text-[var(--supplies-text)] text-sm font-bold hover:bg-[var(--supplies-beige)]/40 transition cursor-pointer"
              >
                <span>Browse All Supplies</span>
                <ArrowDownRight size={15} />
              </button>
            </div>
          </div>

          {/* Right: Desktop & Mobile Banner Image */}
          <div className="lg:col-span-6">
            <Link to={active.ctaUrl || "/supplies"} className="block overflow-hidden rounded-xl bg-white border border-[var(--supplies-border)] aspect-[16/9] max-h-[320px] w-full">
              <picture>
                <source media="(max-width: 639px)" srcSet={mobileSrc} />
                <img
                  src={desktopSrc}
                  alt={active.imageAltText || active.title}
                  loading="eager"
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              </picture>
            </Link>
          </div>
        </div>

        {/* Carousel Navigation (only when multiple active banners exist) */}
        {count > 1 && (
          <div className="flex items-center justify-between pt-4">
            <div className="flex items-center gap-2" role="tablist" aria-label="Banner slides">
              {banners.map((b, idx) => (
                <button
                  key={b.id || idx}
                  type="button"
                  role="tab"
                  aria-selected={idx === safeIndex}
                  aria-label={`Go to banner ${idx + 1}: ${b.title}`}
                  onClick={() => setActiveIndex(idx)}
                  className={`h-2 rounded-full transition-all cursor-pointer ${
                    idx === safeIndex ? "w-7 bg-[var(--supplies-primary)]" : "w-2 bg-[var(--supplies-border)] hover:bg-[var(--supplies-muted-orange)]"
                  }`}
                />
              ))}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Previous banner"
                onClick={() => setActiveIndex((prev) => (prev - 1 + count) % count)}
                className="p-2 rounded-lg border border-[var(--supplies-border)] bg-white text-[var(--supplies-text)] hover:border-[var(--supplies-primary)] hover:text-[var(--supplies-primary-hover)] transition cursor-pointer"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                aria-label="Next banner"
                onClick={() => setActiveIndex((prev) => (prev + 1) % count)}
                className="p-2 rounded-lg border border-[var(--supplies-border)] bg-white text-[var(--supplies-text)] hover:border-[var(--supplies-primary)] hover:text-[var(--supplies-primary-hover)] transition cursor-pointer"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
