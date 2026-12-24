export default function ShopOwnerDetails({ form, onChange, isExistingPartner }) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-bold">Owner Details</h3>
        <p className="theme-muted text-xs mt-0.5">
          {isExistingPartner
            ? "You are signed in as an existing partner. Your shop will be linked to your verified partner account."
            : "Enter the shop owner's contact details and create your partner login password."}
        </p>
      </div>

      <div>
        <label className="block text-xs font-semibold mb-1">Owner Full Name *</label>
        <input
          type="text"
          required
          value={form.ownerName}
          onChange={(e) => onChange({ ownerName: e.target.value })}
          placeholder="e.g. Ramesh Kumar"
          className="theme-input w-full rounded-xl px-4 py-2.5 text-sm outline-none"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold mb-1">Mobile Phone *</label>
        <input
          type="tel"
          required
          value={form.phone}
          onChange={(e) => onChange({ phone: e.target.value })}
          placeholder="9876543210"
          className="theme-input w-full rounded-xl px-4 py-2.5 text-sm outline-none"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold mb-1">Email Address *</label>
        <input
          type="email"
          required
          value={form.email}
          onChange={(e) => onChange({ email: e.target.value })}
          placeholder="owner@myshop.com"
          className="theme-input w-full rounded-xl px-4 py-2.5 text-sm outline-none"
        />
      </div>

      {!isExistingPartner && (
        <div>
          <label className="block text-xs font-semibold mb-1">Account Password *</label>
          <input
            type="password"
            required
            minLength={6}
            value={form.password}
            onChange={(e) => onChange({ password: e.target.value })}
            placeholder="Minimum 6 characters"
            className="theme-input w-full rounded-xl px-4 py-2.5 text-sm outline-none"
          />
        </div>
      )}
    </div>
  );
}
