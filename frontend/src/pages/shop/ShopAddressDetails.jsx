import MapLocationPicker from "../../components/MapLocationPicker";

export default function ShopAddressDetails({ address, onChange }) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-bold">Shop Location</h3>
        <p className="theme-muted text-xs mt-0.5">
          Enter your primary shop address and pin the exact GPS location on the map.
        </p>
      </div>

      <div>
        <label className="block text-xs font-semibold mb-1">Address Line 1 *</label>
        <input
          type="text"
          required
          value={address.addressLine1}
          onChange={(e) => onChange({ addressLine1: e.target.value })}
          placeholder="Door No, Street, Landmark"
          className="theme-input w-full rounded-xl px-4 py-2.5 text-sm outline-none"
        />
      </div>

      <div>
        <label className="block text-xs font-semibold mb-1">Address Line 2</label>
        <input
          type="text"
          value={address.addressLine2}
          onChange={(e) => onChange({ addressLine2: e.target.value })}
          placeholder="Area / Locality (optional)"
          className="theme-input w-full rounded-xl px-4 py-2.5 text-sm outline-none"
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold mb-1">City *</label>
          <input
            type="text"
            required
            value={address.city}
            onChange={(e) => onChange({ city: e.target.value })}
            placeholder="Hyderabad"
            className="theme-input w-full rounded-xl px-4 py-2.5 text-sm outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">State *</label>
          <input
            type="text"
            required
            value={address.state}
            onChange={(e) => onChange({ state: e.target.value })}
            placeholder="Telangana"
            className="theme-input w-full rounded-xl px-4 py-2.5 text-sm outline-none"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold mb-1">PIN Code *</label>
          <input
            type="text"
            required
            value={address.pincode}
            onChange={(e) => onChange({ pincode: e.target.value })}
            placeholder="500001"
            className="theme-input w-full rounded-xl px-4 py-2.5 text-sm outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">Country *</label>
          <input
            type="text"
            required
            value={address.country}
            onChange={(e) => onChange({ country: e.target.value })}
            placeholder="India"
            className="theme-input w-full rounded-xl px-4 py-2.5 text-sm outline-none"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold mb-1">Latitude *</label>
          <input
            type="number"
            step="any"
            required
            value={address.latitude}
            onChange={(e) => onChange({ latitude: e.target.value })}
            placeholder="17.3850"
            className="theme-input w-full rounded-xl px-4 py-2 text-sm outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">Longitude *</label>
          <input
            type="number"
            step="any"
            required
            value={address.longitude}
            onChange={(e) => onChange({ longitude: e.target.value })}
            placeholder="78.4867"
            className="theme-input w-full rounded-xl px-4 py-2 text-sm outline-none"
          />
        </div>
      </div>

      <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700">
        <MapLocationPicker
          latitude={address.latitude}
          longitude={address.longitude}
          height="220px"
          onSelectLocation={({ lat, lng }) =>
            onChange({ latitude: Number(lat).toFixed(6), longitude: Number(lng).toFixed(6) })
          }
        />
      </div>
    </div>
  );
}
