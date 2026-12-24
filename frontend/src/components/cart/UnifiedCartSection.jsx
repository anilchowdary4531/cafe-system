export default function UnifiedCartSection({ title, icon: Icon, subtotal, count, children }) {
  if (!count) return null;

  return (
    <section className="space-y-2">
      <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
        <div className="flex items-center gap-1.5 font-extrabold text-xs uppercase tracking-wide text-slate-800">
          {Icon && <Icon size={14} className="text-[var(--supplies-primary)]" />}
          <span>{title}</span>
          <span className="text-slate-400 font-semibold">({count})</span>
        </div>
        <span className="text-xs font-extrabold text-slate-900">₹{subtotal}</span>
      </div>
      <div className="space-y-2">{children}</div>
    </section>
  );
}
