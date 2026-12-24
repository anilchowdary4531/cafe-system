import { Layers, BadgePercent, ShieldCheck, ClipboardCheck } from "lucide-react";

const VALUE_PROPS = [
  {
    icon: Layers,
    title: "Everything in one place",
    description: "Discover restaurant essentials from multiple wholesale suppliers.",
  },
  {
    icon: BadgePercent,
    title: "Better wholesale pricing",
    description: "Find competitive business prices, MOQ tiers, and bulk discounts.",
  },
  {
    icon: ShieldCheck,
    title: "Trusted suppliers",
    description: "Discover verified, active suppliers and their available products.",
  },
  {
    icon: ClipboardCheck,
    title: "Simpler restaurant purchasing",
    description: "Make sourcing and managing restaurant supplies faster and easier.",
  },
];

export default function SuppliesValueProps() {
  return (
    <section
      aria-label="Wholesale value propositions"
      className="py-5 border-b border-[var(--supplies-border)]"
    >
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 lg:gap-8">
        {VALUE_PROPS.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.title} className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-[var(--supplies-peach)] text-[var(--supplies-primary)] flex items-center justify-center shrink-0 mt-0.5">
                <Icon size={17} />
              </div>
              <div className="space-y-1 min-w-0">
                <h3 className="text-sm font-bold text-[var(--supplies-text)] leading-snug">{item.title}</h3>
                <p className="text-xs text-[var(--supplies-text-secondary)] leading-relaxed">{item.description}</p>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
