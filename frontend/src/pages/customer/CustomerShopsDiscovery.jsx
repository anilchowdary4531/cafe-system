import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Store, MapPin, Search, Navigation, ArrowRight } from "lucide-react";
import { api } from "../../utils/apiClient";
import MapLocationPicker from "../../components/MapLocationPicker";
import UnifiedCartButton from "../../components/cart/UnifiedCartButton";

export default function CustomerShopsDiscovery() {
  const [categories, setCategories] = useState([]);
  const [selectedCategory, setSelectedCategory] = useState("");
  const [search, setSearch] = useState("");
  const [coords, setCoords] = useState(null); // { lat, lng }
  const [radiusKm, setRadiusKm] = useState(15);
  const [showMapPicker, setShowMapPicker] = useState(false);

  const [shops, setShops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [geoMessage, setGeoMessage] = useState("");

  useEffect(() => {
    api
      .get("/api/customer/shops/categories")
      .then((res) => setCategories(res.data?.categories || []))
      .catch(() => {});
  }, []);

  const loadShops = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const endpoint = coords ? "/api/customer/shops/nearby" : "/api/customer/shops/search";
      const params = {
        q: search.trim() || undefined,
        categoryId: selectedCategory || undefined,
        ...(coords ? { lat: coords.lat, lng: coords.lng, radiusKm } : {}),
      };
      const res = await api.get(endpoint, { params });
      setShops(res.data?.shops || []);
    } catch (err) {
      setError(err?.response?.data?.message || "Failed to load retail shops");
    } finally {
      setLoading(false);
    }
  }, [coords, radiusKm, search, selectedCategory]);

  useEffect(() => {
    loadShops();
  }, [loadShops]);

  const handleUseCurrentLocation = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setGeoMessage("Geolocation is not supported in this browser. Pick a location on the map.");
      setShowMapPicker(true);
      return;
    }
    setGeoMessage("Detecting current location...");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setCoords({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
        setGeoMessage("Showing shops nearest to your current location");
      },
      () => {
        setGeoMessage("Location permission denied. Please choose your location on the map.");
        setShowMapPicker(true);
      }
    );
  };

  return (
    <div className="theme-page min-h-screen py-6 px-4 sm:px-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold flex items-center gap-2.5">
              <Store className="text-orange-500" size={26} />
              Nearby Retail Shops
            </h1>
            <p className="theme-muted text-xs sm:text-sm mt-1">
              Discover verified local grocery, pharmacy, and neighborhood stores around you.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleUseCurrentLocation}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-orange-500 text-white text-xs font-bold hover:bg-orange-600"
            >
              <Navigation size={14} />
              Use Current Location
            </button>
            <button
              type="button"
              onClick={() => setShowMapPicker((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              <MapPin size={14} />
              {showMapPicker ? "Hide Map" : "Select on Map"}
            </button>
            {coords && (
              <select
                aria-label="Search radius"
                value={radiusKm}
                onChange={(e) => setRadiusKm(Number(e.target.value))}
                className="theme-input rounded-xl px-3 py-2 text-xs font-semibold outline-none"
              >
                <option value={5}>Within 5 km</option>
                <option value={10}>Within 10 km</option>
                <option value={15}>Within 15 km</option>
                <option value={25}>Within 25 km</option>
              </select>
            )}
            <UnifiedCartButton />
          </div>
        </div>

        {geoMessage && (
          <div className="rounded-xl bg-orange-500/10 border border-orange-500/20 px-3.5 py-2 text-xs text-orange-700 dark:text-orange-300 font-medium">
            {geoMessage}
          </div>
        )}

        {showMapPicker && (
          <div className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
            <div className="text-xs font-bold">Pick Delivery / Discovery Location</div>
            <MapLocationPicker
              latitude={coords?.lat ?? 17.385}
              longitude={coords?.lng ?? 78.4867}
              onSelectLocation={({ lat, lng }) => {
                setCoords({ lat, lng });
                setGeoMessage(`Location set (${lat.toFixed(4)}, ${lng.toFixed(4)})`);
              }}
              height="240px"
            />
          </div>
        )}

        {/* Search & Categories */}
        <div className="space-y-3">
          <div className="relative">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 theme-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search local shops by name..."
              className="theme-input w-full pl-10 pr-4 py-2.5 rounded-xl text-sm outline-none"
            />
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setSelectedCategory("")}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold border ${
                selectedCategory === ""
                  ? "bg-orange-500 text-white border-orange-500"
                  : "theme-surface border-slate-200 dark:border-slate-700"
              }`}
            >
              All Categories
            </button>
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(String(cat.id))}
                className={`px-3.5 py-1.5 rounded-full text-xs font-bold border ${
                  String(selectedCategory) === String(cat.id)
                    ? "bg-orange-500 text-white border-orange-500"
                    : "theme-surface border-slate-200 dark:border-slate-700"
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-xl bg-red-500/10 border border-red-500/30 px-4 py-3 text-xs text-red-600 dark:text-red-300 flex items-center justify-between">
            <span>{error}</span>
            <button type="button" onClick={loadShops} className="font-bold underline">
              Retry
            </button>
          </div>
        )}

        {loading ? (
          <div className="theme-surface rounded-2xl p-8 text-center text-sm theme-muted">
            Discovering retail shops...
          </div>
        ) : shops.length === 0 ? (
          <div className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center space-y-2">
            <Store size={30} className="mx-auto text-orange-500" />
            <div className="font-bold text-base">No retail shops found</div>
            <p className="theme-muted text-xs">
              Try increasing the discovery radius or clearing your search filters.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {shops.map((shop) => (
              <Link
                key={shop.id}
                to={`/shops/${shop.id}`}
                className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 p-5 hover:border-orange-500 transition flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h2 className="font-extrabold text-base">{shop.shopName}</h2>
                      <div className="text-xs text-orange-600 dark:text-orange-400 font-semibold">
                        {shop.category?.name || "Retail Store"}
                      </div>
                    </div>
                    {shop.distanceKm != null && (
                      <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 text-[11px] font-bold shrink-0">
                        {shop.distanceKm} km
                      </span>
                    )}
                  </div>

                  {shop.description && (
                    <p className="text-xs theme-muted line-clamp-2">{shop.description}</p>
                  )}

                  {shop.address && (
                    <div className="flex items-start gap-1.5 text-xs theme-muted">
                      <MapPin size={13} className="mt-0.5 shrink-0" />
                      <span>
                        {shop.address.addressLine1}, {shop.address.city}
                      </span>
                    </div>
                  )}
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-bold">
                  <span className="theme-muted">
                    {shop.activeProductCount != null ? `${shop.activeProductCount} items` : "Open"}
                  </span>
                  <span className="inline-flex items-center gap-1 text-orange-500">
                    Browse Products <ArrowRight size={13} />
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
