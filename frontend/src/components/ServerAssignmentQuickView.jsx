import { useEffect, useMemo, useRef, useState } from "react";
import { Users, X } from "lucide-react";

const getInitials = (name) => {
    const parts = String(name || "")
        .trim()
        .split(/\s+/)
        .filter(Boolean);
    if (parts.length === 0) return "SV";
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
};

const formatTableNo = (tableNo) => {
    const raw = String(tableNo || "").trim();
    return raw || "--";
};

/**
 * Floating Server Management dropdown anchored to the Owner Panel navbar.
 * Shows all restaurant servers, their active/inactive status, assigned table numbers,
 * availability, and an Unassigned Tables summary synchronized with live table state.
 */
export default function ServerAssignmentQuickView({
    servers = [],
    tables = [],
    tableAssignments = {},
    loading = false,
}) {
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef(null);

    // Close on outside click or Escape key
    useEffect(() => {
        if (!isOpen) return;

        const handlePointerDown = (event) => {
            if (containerRef.current && !containerRef.current.contains(event.target)) {
                setIsOpen(false);
            }
        };

        const handleKeyDown = (event) => {
            if (event.key === "Escape") {
                setIsOpen(false);
            }
        };

        document.addEventListener("mousedown", handlePointerDown);
        document.addEventListener("keydown", handleKeyDown);
        return () => {
            document.removeEventListener("mousedown", handlePointerDown);
            document.removeEventListener("keydown", handleKeyDown);
        };
    }, [isOpen]);

    const { serverRows, unassignedTables } = useMemo(() => {
        const allServers = Array.isArray(servers) ? servers.filter(Boolean) : [];
        const tablesByServerId = new Map();
        const unassignedMap = new Map();

        (Array.isArray(tables) ? tables : []).forEach((table) => {
            if (!table) return;
            const idKey = table.id ? `table-id-${table.id}` : null;
            const localAssigned = idKey ? tableAssignments[idKey] || "" : "";
            const isExplicitlyFree = table.status === "AVAILABLE" || table.isOccupied === false;
            const assignedStaffId = isExplicitlyFree
                ? (table.assignedWaiterId ? String(table.assignedWaiterId) : "")
                : String(
                    table.assignedWaiterId ||
                    table.activeSession?.waiterId ||
                    localAssigned ||
                    ""
                ).trim();

            const canonicalTableKey = String(
                table.id ? `id:${table.id}` : table.assignmentKey || table.key || table.tableNo
            );
            const label = formatTableNo(table.tableNo || table.key);

            if (!assignedStaffId) {
                unassignedMap.set(canonicalTableKey, label);
                return;
            }

            if (!tablesByServerId.has(assignedStaffId)) {
                tablesByServerId.set(assignedStaffId, new Map());
            }
            tablesByServerId.get(assignedStaffId).set(canonicalTableKey, label);
        });

        const rows = allServers.map((server) => {
            const sid = String(server.id);
            const tableMap = tablesByServerId.get(sid);
            const assignedTables = tableMap
                ? Array.from(tableMap.values()).sort((a, b) =>
                    a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
                )
                : [];
            const name = String(server.name || server.userName || "Server").trim();
            const avatarUrl = server.avatarUrl || server.profileImage || server.photoUrl || null;
            const isActive = server.isActive !== false;
            const isAssigned = assignedTables.length > 0;

            return {
                id: sid,
                name,
                avatarUrl,
                initials: getInitials(name),
                isActive,
                assignedTables,
                assignedCount: assignedTables.length,
                isAssigned,
                availabilityLabel: !isActive
                    ? "Unavailable"
                    : isAssigned
                    ? "Assigned"
                    : "Available",
            };
        });

        const sortedUnassigned = Array.from(unassignedMap.values()).sort((a, b) =>
            a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
        );

        return {
            serverRows: rows,
            unassignedTables: sortedUnassigned,
        };
    }, [servers, tables, tableAssignments]);

    const activeCount = serverRows.filter((s) => s.isActive).length;

    return (
        <div ref={containerRef} className="relative shrink-0">
            <button
                type="button"
                onClick={() => setIsOpen((prev) => !prev)}
                className={`theme-icon-button relative shrink-0 rounded-2xl p-2.5 sm:p-3 transition cursor-pointer ${
                    isOpen ? "ring-2 ring-orange-500/60 bg-orange-500/10 text-orange-500" : ""
                }`}
                title="Server Assignments"
                aria-label="Server Assignments"
                aria-expanded={isOpen}
                aria-haspopup="dialog"
                data-testid="navbar-server-assignments-btn"
            >
                <Users size={18} />
            </button>

            {isOpen && (
                <div
                    role="dialog"
                    aria-label="Server Management"
                    data-testid="server-assignments-popover"
                    onClick={(e) => e.stopPropagation()}
                    className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2.5 z-[120] sm:w-96 max-w-[calc(100vw-24px)] rounded-2xl border border-orange-500/20 bg-white/90 dark:bg-slate-900/90 backdrop-blur-xl shadow-[0_20px_50px_rgba(15,23,42,0.18)] text-[color:var(--app-text)] overflow-hidden origin-top-right animate-in fade-in zoom-in-95 duration-200"
                >
                    {/* Header */}
                    <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[color:var(--app-border)]/30 bg-orange-500/[0.04]">
                        <div className="flex items-center gap-2 min-w-0">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-orange-500/15 text-orange-600 dark:text-orange-400">
                                <Users size={15} />
                            </span>
                            <div className="min-w-0">
                                <h3 className="text-sm font-bold leading-tight truncate">
                                    Server Management
                                </h3>
                                <p className="text-[11px] theme-muted">
                                    {activeCount} active / {serverRows.length} total{" "}
                                    {serverRows.length === 1 ? "server" : "servers"}
                                </p>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={() => setIsOpen(false)}
                            className="rounded-lg p-1.5 theme-muted hover:text-[color:var(--app-text)] hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
                            aria-label="Close Server Management"
                        >
                            <X size={15} />
                        </button>
                    </div>

                    {/* Server List */}
                    <div className="max-h-[min(56vh,380px)] overflow-y-auto divide-y divide-[color:var(--app-border)]/20">
                        {loading && serverRows.length === 0 ? (
                            <div className="px-4 py-8 text-center text-xs theme-muted">
                                Loading restaurant servers...
                            </div>
                        ) : serverRows.length === 0 ? (
                            <div className="px-4 py-8 text-center text-xs theme-muted">
                                No servers found for this restaurant.
                            </div>
                        ) : (
                            serverRows.map((server) => (
                                <div
                                    key={server.id}
                                    data-testid={`server-assignment-row-${server.id}`}
                                    className="flex items-start justify-between gap-3 px-4 py-2.5 hover:bg-orange-500/[0.04] transition"
                                >
                                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                        {server.avatarUrl ? (
                                            <img
                                                src={server.avatarUrl}
                                                alt={server.name}
                                                className="h-8 w-8 shrink-0 rounded-full object-cover border border-orange-500/30 mt-0.5"
                                            />
                                        ) : (
                                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-orange-500/15 border border-orange-500/30 text-[11px] font-bold text-orange-600 dark:text-orange-400 mt-0.5">
                                                {server.initials}
                                            </span>
                                        )}

                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                                                <p className="text-xs font-bold truncate">
                                                    {server.name}
                                                </p>
                                                <span
                                                    className={`rounded-full px-1.5 py-0.2 text-[9px] font-bold ${
                                                        server.isActive
                                                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                                            : "bg-slate-500/15 text-slate-500 dark:text-slate-400"
                                                    }`}
                                                >
                                                    {server.isActive ? "Active" : "Inactive"}
                                                </span>
                                            </div>
                                            <p className="text-[11px] text-[color:var(--app-text)]/80 truncate mt-0.5">
                                                Assigned Tables:{" "}
                                                <span className="font-semibold">
                                                    {server.isAssigned
                                                        ? server.assignedTables.join(", ")
                                                        : "None"}
                                                </span>
                                            </p>
                                            <p className="text-[10px] theme-muted mt-0.5">
                                                {server.assignedCount}{" "}
                                                {server.assignedCount === 1 ? "Table" : "Tables"} Assigned
                                            </p>
                                        </div>
                                    </div>

                                    <span
                                        className={`inline-flex items-center gap-1.5 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold border mt-0.5 ${
                                            !server.isActive
                                                ? "bg-slate-500/10 text-slate-500 dark:text-slate-400 border-slate-500/25"
                                                : server.isAssigned
                                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                                                : "bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/25"
                                        }`}
                                    >
                                        <span
                                            className={`h-1.5 w-1.5 rounded-full ${
                                                !server.isActive
                                                    ? "bg-slate-400"
                                                    : server.isAssigned
                                                    ? "bg-emerald-500"
                                                    : "bg-orange-500"
                                            }`}
                                        />
                                        <span>{server.availabilityLabel}</span>
                                    </span>
                                </div>
                            ))
                        )}
                    </div>

                    {/* Unassigned Tables Footer */}
                    <div
                        data-testid="unassigned-tables-summary"
                        className="px-4 py-2.5 border-t border-[color:var(--app-border)]/30 bg-black/[0.02] dark:bg-white/[0.02]"
                    >
                        <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-orange-600 dark:text-orange-400">
                                Unassigned Tables
                            </span>
                            <span className="text-[10px] font-mono theme-muted">
                                {unassignedTables.length}
                            </span>
                        </div>
                        <p className="text-[11px] theme-muted mt-0.5 break-words">
                            Tables:{" "}
                            <span className="font-semibold text-[color:var(--app-text)]">
                                {unassignedTables.length > 0 ? unassignedTables.join(", ") : "None"}
                            </span>
                        </p>
                    </div>
                </div>
            )}
        </div>
    );
}
