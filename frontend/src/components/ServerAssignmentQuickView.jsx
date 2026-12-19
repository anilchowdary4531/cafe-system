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

const formatTableLabel = (tableNo) => {
    const raw = String(tableNo || "").trim();
    if (!raw) return "Table";
    if (/^(table\b|t\d+)/i.test(raw)) return raw;
    return `Table ${raw}`;
};

/**
 * Floating glassmorphism Server Assignment Quick-View anchored to the Owner Panel navbar.
 * Derives live server-to-table assignments directly from the active staff and table overview state.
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

    const serverRows = useMemo(() => {
        const activeServers = Array.isArray(servers)
            ? servers.filter((s) => s && s.isActive !== false)
            : [];

        // Map serverId -> Map<canonicalTableKey, tableLabel> to prevent duplicates
        const tablesByServerId = new Map();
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

            if (!assignedStaffId) return;

            const canonicalTableKey = String(
                table.id ? `id:${table.id}` : table.assignmentKey || table.key || table.tableNo
            );
            const label = formatTableLabel(table.tableNo || table.key);

            if (!tablesByServerId.has(assignedStaffId)) {
                tablesByServerId.set(assignedStaffId, new Map());
            }
            tablesByServerId.get(assignedStaffId).set(canonicalTableKey, label);
        });

        return activeServers.map((server) => {
            const sid = String(server.id);
            const tableMap = tablesByServerId.get(sid);
            const assignedTables = tableMap
                ? Array.from(tableMap.values()).sort((a, b) =>
                    a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" })
                )
                : [];
            const name = String(server.name || server.userName || "Server").trim();
            const avatarUrl = server.avatarUrl || server.profileImage || server.photoUrl || null;

            return {
                id: sid,
                name,
                avatarUrl,
                initials: getInitials(name),
                assignedTables,
                assignedCount: assignedTables.length,
                isAssigned: assignedTables.length > 0,
            };
        });
    }, [servers, tables, tableAssignments]);

    return (
        <div ref={containerRef} className="relative shrink-0">
            <button
                type="button"
                onClick={() => setIsOpen((prev) => !prev)}
                className={`theme-icon-button relative shrink-0 rounded-2xl p-2.5 sm:p-3 transition ${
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
                    aria-label="Server Assignments"
                    data-testid="server-assignments-popover"
                    onClick={(e) => e.stopPropagation()}
                    className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2.5 z-[120] sm:w-96 max-w-[calc(100vw-24px)] rounded-2xl border border-white/60 dark:border-slate-700/60 bg-white/85 dark:bg-slate-900/85 backdrop-blur-xl shadow-[0_20px_50px_rgba(15,23,42,0.16)] text-[color:var(--app-text)] overflow-hidden transition-all duration-150"
                >
                    {/* Header */}
                    <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[color:var(--app-border)]/30 bg-white/40 dark:bg-slate-800/40">
                        <div className="flex items-center gap-2 min-w-0">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-orange-500/15 text-orange-600 dark:text-orange-400">
                                <Users size={15} />
                            </span>
                            <div className="min-w-0">
                                <h3 className="text-sm font-bold leading-tight truncate">
                                    Server Assignments
                                </h3>
                                <p className="text-[11px] theme-muted">
                                    {serverRows.length} active {serverRows.length === 1 ? "server" : "servers"}
                                </p>
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={() => setIsOpen(false)}
                            className="rounded-lg p-1.5 theme-muted hover:text-[color:var(--app-text)] hover:bg-black/5 dark:hover:bg-white/10 transition cursor-pointer"
                            aria-label="Close Server Assignments"
                        >
                            <X size={15} />
                        </button>
                    </div>

                    {/* Server List */}
                    <div className="max-h-[min(60vh,420px)] overflow-y-auto divide-y divide-[color:var(--app-border)]/20">
                        {loading && serverRows.length === 0 ? (
                            <div className="px-4 py-8 text-center text-xs theme-muted">
                                Loading active servers...
                            </div>
                        ) : serverRows.length === 0 ? (
                            <div className="px-4 py-8 text-center text-xs theme-muted">
                                No active servers found for this restaurant.
                            </div>
                        ) : (
                            serverRows.map((server) => (
                                <div
                                    key={server.id}
                                    data-testid={`server-assignment-row-${server.id}`}
                                    className="flex items-center justify-between gap-3 px-4 py-2.5 hover:bg-orange-500/[0.04] transition"
                                >
                                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                        {server.avatarUrl ? (
                                            <img
                                                src={server.avatarUrl}
                                                alt={server.name}
                                                className="h-8 w-8 shrink-0 rounded-full object-cover border border-orange-500/30"
                                            />
                                        ) : (
                                            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-orange-500/15 border border-orange-500/30 text-[11px] font-bold text-orange-600 dark:text-orange-400">
                                                {server.initials}
                                            </span>
                                        )}

                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <p className="text-xs font-bold truncate">
                                                    {server.name}
                                                </p>
                                                <span className="shrink-0 text-[10px] font-mono theme-muted">
                                                    ({server.assignedCount})
                                                </span>
                                            </div>
                                            <p className="text-[11px] theme-muted truncate mt-0.5">
                                                {server.isAssigned
                                                    ? server.assignedTables.join(", ")
                                                    : "None"}
                                            </p>
                                        </div>
                                    </div>

                                    <span
                                        className={`inline-flex items-center gap-1.5 shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold border ${
                                            server.isAssigned
                                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30"
                                                : "bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/25"
                                        }`}
                                    >
                                        <span
                                            className={`h-1.5 w-1.5 rounded-full ${
                                                server.isAssigned ? "bg-emerald-500" : "bg-orange-500"
                                            }`}
                                        />
                                        <span>{server.isAssigned ? "Assigned" : "Unassigned"}</span>
                                    </span>
                                </div>
                            ))
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
