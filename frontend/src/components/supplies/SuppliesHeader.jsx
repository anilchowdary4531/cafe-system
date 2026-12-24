import { Link } from "react-router-dom";
import { Package, Search, ShoppingCart, UserCircle2, HelpCircle } from "lucide-react";
import BrandLogo from "../BrandLogo";
import UnifiedCartButton from "../cart/UnifiedCartButton";

export default function SuppliesHeader({
  search,
  onSearchChange,
  isAuthenticated,
  canPurchaseWholesale,
  accountLabel,
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-[var(--supplies-border)] bg-[var(--supplies-white)]/95 backdrop-blur">
      <div className="w-full max-w-[1600px] mx-auto px-4 sm:px-6 lg:px-10 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Left: Tiffzy Supplies Brand */}
          <Link to="/" className="inline-flex items-center gap-2.5 shrink-0">
            <BrandLogo className="h-9 w-9 object-contain" title="Tiffzy Home" />
            <div>
              <div className="text-base sm:text-lg font-black text-[var(--supplies-text)] leading-tight flex items-center gap-1.5">
                <Package size={17} className="text-[var(--supplies-primary)]" />
                <span>Tiffzy Supplies</span>
              </div>
              <p className="text-[11px] text-[var(--supplies-text-secondary)] hidden sm:block">
                B2B Restaurant Procurement
              </p>
            </div>
          </Link>

          {/* Center: Integrated Search (Desktop inline, Mobile full-width below) */}
          <div className="order-3 lg:order-2 w-full lg:flex-1 lg:max-w-2xl">
            <div className="relative">
              <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--supplies-text-secondary)]" />
              <input
                type="text"
                aria-label="Search wholesale products or suppliers"
                value={search}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search wholesale products, categories, or suppliers..."
                className="w-full rounded-lg border border-[var(--supplies-border)] bg-[var(--supplies-cream)] pl-10 pr-4 py-2 text-xs sm:text-sm text-[var(--supplies-text)] placeholder:text-[var(--supplies-text-secondary)] outline-none focus:bg-white focus:border-[var(--supplies-primary)] transition"
              />
            </div>
          </div>

          {/* Right: Cross-Portal Links, Support & Authenticated Controls */}
          <div className="order-2 lg:order-3 flex items-center gap-3">
            <Link
              to="/"
              className="hidden sm:inline-flex items-center px-1.5 py-1 text-xs font-semibold text-[var(--supplies-text)] hover:text-[var(--supplies-primary-hover)] transition"
            >
              Food
            </Link>
            <Link
              to="/shops"
              className="hidden sm:inline-flex items-center px-1.5 py-1 text-xs font-semibold text-[var(--supplies-text)] hover:text-[var(--supplies-primary-hover)] transition"
            >
              Shops
            </Link>
            <Link
              to="/contact-us"
              className="inline-flex items-center gap-1 px-1.5 py-1 text-xs font-semibold text-[var(--supplies-text)] hover:text-[var(--supplies-primary-hover)] transition"
            >
              <HelpCircle size={14} className="text-[var(--supplies-text-secondary)]" />
              <span className="hidden sm:inline">Support</span>
            </Link>

            <UnifiedCartButton />

            {canPurchaseWholesale ? (
              <>
                <Link
                  to="/owner/supply"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[var(--supplies-border)] bg-[var(--supplies-cream)] text-[var(--supplies-text)] text-xs font-bold hover:border-[var(--supplies-primary)] hover:text-[var(--supplies-primary-hover)] transition"
                >
                  <ShoppingCart size={14} className="text-[var(--supplies-primary)]" />
                  <span>Supply Cart</span>
                </Link>
                <Link
                  to="/owner"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--supplies-border)] text-xs font-semibold text-[var(--supplies-text)] hover:bg-[var(--supplies-cream)] transition"
                >
                  <UserCircle2 size={14} className="text-[var(--supplies-text-secondary)]" />
                  <span className="hidden sm:inline">{accountLabel || "Owner Panel"}</span>
                </Link>
              </>
            ) : isAuthenticated ? (
              <Link
                to="/profile/overview?scope=customer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[var(--supplies-border)] text-xs font-semibold text-[var(--supplies-text)] hover:bg-[var(--supplies-cream)] transition"
              >
                <UserCircle2 size={14} className="text-[var(--supplies-text-secondary)]" />
                <span className="hidden sm:inline">{accountLabel || "Profile"}</span>
              </Link>
            ) : null}
          </div>
        </div>
      </div>
    </header>
  );
}
