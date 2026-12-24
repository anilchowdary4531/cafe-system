export default function ShopBusinessDetails({ form, categories = [], onChange }) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-bold">Shop Details</h3>
        <p className="theme-muted text-xs mt-0.5">
          Provide your retail shop name, category, and customer-facing description.
        </p>
      </div>

      <div>
        <label className="block text-xs font-semibold mb-1">Shop Name *</label>
        <input
          type="text"
          required
          value={form.shopName}
          onChange={(e) => onChange({ shopName: e.target.value })}
          placeholder="e.g. Sri Lakshmi Super Market"
          className="theme-input w-full rounded-xl px-4 py-2.5 text-sm outline-none"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold mb-1">Shop Category *</label>
        <select
          required
          value={form.categoryId}
          onChange={(e) => onChange({ categoryId: e.target.value })}
          className="theme-input w-full rounded-xl px-4 py-2.5 text-sm outline-none"
        >
          <option value="">Select a category...</option>
          {categories.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label className="block text-xs font-semibold mb-1">Description</label>
        <textarea
          rows={3}
          value={form.description}
          onChange={(e) => onChange({ description: e.target.value })}
          placeholder="Briefly describe what your shop sells..."
          className="theme-input w-full rounded-xl px-4 py-2.5 text-sm outline-none"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold mb-1">Business Contact Phone *</label>
          <input
            type="tel"
            required
            value={form.contactPhone}
            onChange={(e) => onChange({ contactPhone: e.target.value })}
            placeholder="9876543210"
            className="theme-input w-full rounded-xl px-4 py-2.5 text-sm outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">Business Contact Email *</label>
          <input
            type="email"
            required
            value={form.contactEmail}
            onChange={(e) => onChange({ contactEmail: e.target.value })}
            placeholder="store@myshop.com"
            className="theme-input w-full rounded-xl px-4 py-2.5 text-sm outline-none"
          />
        </div>
      </div>
    </div>
  );
}
