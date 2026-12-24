import { Link } from "react-router-dom";
import { Store, ShieldCheck, ArrowRight, MapPin } from "lucide-react";

export default function SuppliesSupplierCard({ supplier }) {
  return (
    <Link
      to={`/supplies/supplier/${supplier.id}`}
      className="group py-3.5 border-b border-[var(--supplies-border)] hover:border-[var(--supplies-primary)] transition flex items-center justify-between gap-3"
    >
      <div className="space-y-1 min-w-0">
        <div className="flex items-center gap-2 font-bold text-sm text-[var(--supplies-text)] group-hover:text-[var(--supplies-primary-hover)] transition">
          <div className="w-8 h-8 rounded-lg bg-[var(--supplies-peach)] text-[var(--supplies-primary)] flex items-center justify-center shrink-0">
            <Store size={15} />
          </div>
          <span className="truncate">{supplier.businessName}</span>
          {supplier.isVerified && <ShieldCheck size={15} className="text-[var(--supplies-stock-success)] shrink-0" />}
        </div>

        <div className="flex items-center gap-3 text-xs text-[var(--supplies-text-secondary)] pl-10">
          <span className="inline-flex items-center gap-1 truncate">
            <MapPin size={12} className="shrink-0 text-[var(--supplies-text-secondary)]" />
            {supplier.city}
            {supplier.state ? `, ${supplier.state}` : ""}
          </span>
          <span className="text-[var(--supplies-border)]">•</span>
          <span className="font-medium text-[var(--supplies-text-secondary)] shrink-0">
            {supplier.activeProductCount != null ? `${supplier.activeProductCount} wholesale products` : "Verified Supplier"}
            {supplier.rating ? ` • ★ ${supplier.rating}` : ""}
          </span>
        </div>
      </div>

      <ArrowRight size={16} className="text-[var(--supplies-text-secondary)] group-hover:text-[var(--supplies-primary-hover)] group-hover:translate-x-0.5 transition shrink-0" />
    </Link>
  );
}
