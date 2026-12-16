import { useCallback, useEffect, useState } from "react";
import { Layers, LoaderCircle, Printer, RefreshCw, Save, Settings, Volume2 } from "lucide-react";
import { api } from "../../utils/apiClient";
import { showToast } from "../../utils/toast";
import NotificationSoundPicker from "../../components/NotificationSoundPicker";
import SeniorChefShell from "../../components/kitchen/SeniorChefShell";

function KitchenSettingsContent({ restaurantId }) {
    const [config, setConfig] = useState({
        mode: "DISPATCHER",
        scope: "ITEMS",
        defaultPrepMinutes: 15,
    });
    const [stations, setStations] = useState([]);
    const [printers, setPrinters] = useState([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    const loadSettings = useCallback(async () => {
        if (!restaurantId) {
            setError("Restaurant context is missing.");
            setLoading(false);
            return;
        }
        setLoading(true);
        setError("");
        try {
            const [cfgRes, stRes, prRes] = await Promise.all([
                api.get(`/owner/${restaurantId}/kitchen/config`),
                api.get(`/owner/${restaurantId}/stations`).catch(() => ({ data: { stations: [] } })),
                api.get(`/owner/${restaurantId}/printers`).catch(() => ({ data: { printers: [] } })),
            ]);

            if (cfgRes.data) {
                setConfig({
                    mode: cfgRes.data.mode || "DISPATCHER",
                    scope: cfgRes.data.scope || "ITEMS",
                    defaultPrepMinutes: Number(cfgRes.data.defaultPrepMinutes || 15),
                });
            }
            setStations(Array.isArray(stRes.data?.stations) ? stRes.data.stations : []);
            setPrinters(Array.isArray(prRes.data?.printers) ? prRes.data.printers : []);
        } catch (err) {
            setError(err?.response?.data?.message || err?.message || "Failed to load kitchen settings.");
        } finally {
            setLoading(false);
        }
    }, [restaurantId]);

    useEffect(() => {
        loadSettings();
    }, [loadSettings]);

    const handleSaveConfig = async (e) => {
        e.preventDefault();
        setSaving(true);
        try {
            const prepMins = Math.min(180, Math.max(1, Number(config.defaultPrepMinutes || 15)));
            const res = await api.put(`/owner/${restaurantId}/kitchen/config`, {
                mode: config.mode,
                scope: config.scope,
                defaultPrepMinutes: prepMins,
            });
            if (res.data) {
                setConfig((prev) => ({
                    ...prev,
                    mode: res.data.mode || prev.mode,
                    scope: res.data.scope || prev.scope,
                    defaultPrepMinutes: Number(res.data.defaultPrepMinutes || prepMins),
                }));
            }
            showToast({ title: "Kitchen Settings Saved", message: "Kitchen configuration updated.", variant: "success" });
        } catch (err) {
            showToast({
                title: "Save Failed",
                message: err?.response?.data?.message || err?.message || "Unable to update kitchen settings.",
                variant: "error",
            });
        } finally {
            setSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center gap-2 py-24 text-sm text-[#6B7280]">
                <LoaderCircle size={20} className="animate-spin text-orange-500" />
                Loading Kitchen Settings...
            </div>
        );
    }

    if (error) {
        return (
            <div role="alert" className="rounded-xl border border-[#EF4444]/40 bg-red-50 p-4 flex items-center justify-between gap-3 text-xs text-[#EF4444]">
                <span className="font-semibold">{error}</span>
                <button
                    type="button"
                    onClick={loadSettings}
                    className="rounded-lg border border-red-300 bg-white px-3 py-1 font-bold hover:bg-red-100 cursor-pointer"
                >
                    Retry
                </button>
            </div>
        );
    }

    return (
        <div className="-m-4 sm:-m-6 p-4 sm:p-6 bg-white min-h-full space-y-6" data-testid="kitchen-settings-page">
            {/* Kitchen Execution & Dispatch Settings */}
            <form onSubmit={handleSaveConfig} className="max-w-4xl space-y-4 pb-5 border-b border-[#E5E7EB]">
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E5E7EB]">
                    <div>
                        <h2 className="text-sm font-black text-[#1F2937] flex items-center gap-2">
                            <Settings size={16} className="text-orange-500" aria-hidden="true" />
                            Kitchen Workflow & SLA Settings
                        </h2>
                        <p className="text-xs text-[#6B7280]">
                            Configure assignment mode, self-pick scope, Hands-Free automation, and default prep SLA.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={loadSettings}
                        className="inline-flex items-center gap-1 text-xs font-bold text-orange-600 hover:text-orange-700 cursor-pointer"
                    >
                        <RefreshCw size={13} /> Refresh
                    </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
                    <div className="space-y-1">
                        <label htmlFor="kitchen-mode-select" className="block text-xs font-bold text-[#1F2937]">
                            Assignment Mode
                        </label>
                        <select
                            id="kitchen-mode-select"
                            data-testid="kitchen-settings-mode"
                            value={config.mode}
                            onChange={(e) => setConfig((prev) => ({ ...prev, mode: e.target.value }))}
                            className="w-full border-b border-[#E5E7EB] bg-transparent py-1.5 text-xs font-semibold text-[#1F2937] outline-none focus:border-orange-500"
                        >
                            <option value="DISPATCHER">DISPATCHER (Senior Chef assigns items)</option>
                            <option value="SELF_PICK">SELF_PICK (Line chefs claim work)</option>
                        </select>
                    </div>

                    <div className="space-y-1">
                        <label htmlFor="kitchen-scope-select" className="block text-xs font-bold text-[#1F2937]">
                            Self-Pick Scope
                        </label>
                        <select
                            id="kitchen-scope-select"
                            data-testid="kitchen-settings-scope"
                            value={config.scope}
                            disabled={config.mode !== "SELF_PICK"}
                            onChange={(e) => setConfig((prev) => ({ ...prev, scope: e.target.value }))}
                            className="w-full border-b border-[#E5E7EB] bg-transparent py-1.5 text-xs font-semibold text-[#1F2937] outline-none focus:border-orange-500 disabled:opacity-50"
                        >
                            <option value="ITEMS">ITEMS</option>
                            <option value="KOTS">KOTS</option>
                            <option value="BOTH">BOTH</option>
                        </select>
                    </div>

                    <div className="space-y-1">
                        <label htmlFor="kitchen-prep-minutes" className="block text-xs font-bold text-[#1F2937]">
                            Default Preparation Time (minutes)
                        </label>
                        <input
                            id="kitchen-prep-minutes"
                            data-testid="kitchen-settings-prep-minutes"
                            type="number"
                            min={1}
                            max={180}
                            value={config.defaultPrepMinutes}
                            onChange={(e) => setConfig((prev) => ({ ...prev, defaultPrepMinutes: e.target.value }))}
                            className="w-full border-b border-[#E5E7EB] bg-transparent py-1.5 text-xs font-semibold text-[#1F2937] outline-none focus:border-orange-500"
                        />
                    </div>

                </div>

                <div className="flex justify-end pt-1">
                    <button
                        type="submit"
                        data-testid="kitchen-settings-save-btn"
                        disabled={saving}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white px-4 py-2 text-xs font-bold transition disabled:opacity-50 cursor-pointer"
                    >
                        {saving ? <LoaderCircle size={14} className="animate-spin" /> : <Save size={14} />}
                        {saving ? "Saving..." : "Save Kitchen Settings"}
                    </button>
                </div>
            </form>

            {/* Sound & Notification Preferences */}
            <div className="max-w-4xl space-y-3 pb-5 border-b border-[#E5E7EB]">
                <h2 className="text-sm font-black text-[#1F2937] flex items-center gap-2">
                    <Volume2 size={16} className="text-orange-500" aria-hidden="true" />
                    Kitchen Sound & Alert Preferences
                </h2>
                <NotificationSoundPicker />
            </div>

            {/* Read-Only Stations & Printers Status */}
            <div className="max-w-4xl grid grid-cols-1 md:grid-cols-2 gap-8">
                <div className="space-y-2">
                    <h2 className="text-sm font-black text-[#1F2937] flex items-center gap-2">
                        <Layers size={15} className="text-orange-500" aria-hidden="true" />
                        Configured Kitchen Stations (Read-Only)
                    </h2>
                    {stations.length === 0 ? (
                        <div className="py-2 text-xs text-[#6B7280]">
                            No stations configured.
                        </div>
                    ) : (
                        <ul className="divide-y divide-[#E5E7EB] text-xs">
                            {stations.map((st) => (
                                <li key={st.id} className="py-2 flex items-center justify-between">
                                    <span className="font-bold text-[#1F2937]">{st.name}</span>
                                    <span className={`text-[11px] font-bold ${
                                        st.isActive !== false ? "text-[#429B50]" : "text-[#6B7280]"
                                    }`}>
                                        {st.isActive !== false ? "ACTIVE" : "INACTIVE"}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>

                <div className="space-y-2">
                    <h2 className="text-sm font-black text-[#1F2937] flex items-center gap-2">
                        <Printer size={15} className="text-orange-500" aria-hidden="true" />
                        Kitchen Printers (Read-Only)
                    </h2>
                    {printers.length === 0 ? (
                        <div className="py-2 text-xs text-[#6B7280]">
                            No printers configured.
                        </div>
                    ) : (
                        <ul className="divide-y divide-[#E5E7EB] text-xs">
                            {printers.map((pr) => (
                                <li key={pr.id} className="py-2 flex items-center justify-between">
                                    <span className="font-bold text-[#1F2937]">{pr.name || `Printer #${pr.id}`}</span>
                                    <span className={`text-[11px] font-bold ${
                                        pr.isActive !== false ? "text-[#429B50]" : "text-[#6B7280]"
                                    }`}>
                                        {pr.isActive !== false ? "ONLINE" : "OFFLINE"}
                                    </span>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
            </div>
        </div>
    );
}

export default function KitchenSettings() {
    return (
        <SeniorChefShell
            activeItem="settings"
            title="Kitchen Settings"
            subtitle="Configure kitchen dispatch mode, prep SLAs, and audio alert preferences"
        >
            {({ restaurantId }) => <KitchenSettingsContent restaurantId={restaurantId} />}
        </SeniorChefShell>
    );
}
