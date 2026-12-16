import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, UserCheck, UserX, Users, X } from "lucide-react";
import { isServerDesignation, isServerStaff } from "../utils/staffRole";

/**
 * Shared Assign Server Modal for Owner Panel (/owner and /owner/tables).
 * Displays actual server staff with availability status, current assigned tables / workload,
 * and prevents selecting inactive/unavailable servers or silently overwriting active assignments.
 */
export default function AssignServerModal({
    isOpen,
    onClose,
    table,
    staffList = [],
    tables = [],
    onAssign,
    onUnassign,
    submitting = false,
    error = "",
}) {
    const currentAssignedId = table?.assignedWaiterId || table?.activeSession?.waiterId || null;
    const currentAssignedName = table?.assignedWaiterName || table?.activeSession?.waiterName || null;

    const [selectedWaiterId, setSelectedWaiterId] = useState("");
    const [confirmOverwrite, setConfirmOverwrite] = useState(false);

    useEffect(() => {
        if (isOpen && table) {
            setSelectedWaiterId(currentAssignedId ? String(currentAssignedId) : "");
            setConfirmOverwrite(false);
        }
    }, [isOpen, table?.id, currentAssignedId]);

    // Compute per-server workload from live tables list
    const workloadByServerId = useMemo(() => {
        const map = new Map();
        (tables || []).forEach((t) => {
            const wid = t?.assignedWaiterId || t?.activeSession?.waiterId;
            if (!wid) return;
            const key = String(wid);
            if (!map.has(key)) {
                map.set(key, []);
            }
            map.get(key).push({
                id: t.id,
                tableNo: t.tableNo,
                section: t.section,
                isOccupied: Boolean(t.isOccupied || t.activeSession),
            });
        });
        return map;
    }, [tables]);

    // Include all server-role staff so inactive/unavailable ones are visible (and disabled)
    const serverCandidates = useMemo(() => {
        return (staffList || [])
            .filter((s) => {
                if (!s) return false;
                return isServerDesignation(
                    s.designation || s.staffDesignation || s.jobTitle,
                    s.role
                );
            })
            .map((s) => {
                const sid = String(s.id);
                const eligible = isServerStaff(s) && s.isAvailable !== false;
                const assignedTables = workloadByServerId.get(sid) || [];
                const otherTables = assignedTables.filter((t) => String(t.id) !== String(table?.id));
                const isAssignedToThisTable = Boolean(currentAssignedId && String(currentAssignedId) === sid);
                const isAssignedElsewhere = otherTables.length > 0;

                return {
                    ...s,
                    sid,
                    eligible,
                    assignedTables,
                    otherTables,
                    isAssignedToThisTable,
                    isAssignedElsewhere,
                };
            })
            .sort((a, b) => {
                if (a.eligible !== b.eligible) return a.eligible ? -1 : 1;
                if (a.isAssignedToThisTable !== b.isAssignedToThisTable) return a.isAssignedToThisTable ? -1 : 1;
                return a.assignedTables.length - b.assignedTables.length;
            });
    }, [staffList, workloadByServerId, table?.id, currentAssignedId]);

    if (!isOpen || !table) return null;

    const selectedServer = serverCandidates.find((s) => s.sid === String(selectedWaiterId));
    const isReassigningTable = Boolean(
        currentAssignedId &&
        selectedWaiterId &&
        String(currentAssignedId) !== String(selectedWaiterId)
    );
    const canSubmit =
        Boolean(selectedWaiterId) &&
        Boolean(selectedServer?.eligible) &&
        !submitting &&
        (!isReassigningTable || confirmOverwrite) &&
        !(currentAssignedId && String(currentAssignedId) === String(selectedWaiterId));

    const handleSubmit = async (e) => {
        e?.preventDefault?.();
        if (!canSubmit) return;
        await onAssign?.(Number(selectedWaiterId), {
            isReassignment: isReassigningTable,
            previousWaiterId: currentAssignedId,
            previousWaiterName: currentAssignedName,
        });
    };

    return (
        <div
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
            onClick={onClose}
            role="dialog"
            aria-modal="true"
            aria-labelledby="assign-server-modal-title"
        >
            <form
                onSubmit={handleSubmit}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-lg rounded-2xl border border-[color:var(--app-border)]/40 bg-[color:var(--app-bg)] text-[color:var(--app-text)] p-5 sm:p-6 shadow-2xl space-y-4 max-h-[90vh] flex flex-col"
            >
                {/* Header */}
                <div className="flex items-center justify-between border-b border-[color:var(--app-border)]/40 pb-3 shrink-0">
                    <div>
                        <h4 id="assign-server-modal-title" className="text-lg font-bold flex items-center gap-2">
                            <Users className="h-5 w-5 text-orange-500" />
                            <span>Assign Server to Table {table.tableNo}</span>
                        </h4>
                        <p className="text-xs theme-muted mt-0.5">
                            {table.section || "Main Floor"} • {table.seats || 4} Seats
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-lg p-1.5 theme-muted hover:text-[color:var(--app-text)] hover:bg-black/5 dark:hover:bg-white/5"
                        aria-label="Close assign server dialog"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {/* Current Assignment Banner */}
                {(currentAssignedId || currentAssignedName) && (
                    <div className="rounded-xl border border-orange-500/30 bg-orange-500/10 p-3 text-xs flex items-center justify-between gap-3 shrink-0">
                        <div>
                            <span className="theme-muted">Currently Assigned: </span>
                            <strong className="text-orange-500 font-bold">
                                {currentAssignedName || `Staff #${currentAssignedId}`}
                            </strong>
                        </div>
                        {onUnassign && (
                            <button
                                type="button"
                                disabled={submitting}
                                onClick={() => onUnassign(table)}
                                className="rounded-lg border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-xs font-bold text-red-500 hover:bg-red-500/20 disabled:opacity-50"
                            >
                                Unassign
                            </button>
                        )}
                    </div>
                )}

                {error && (
                    <div className="rounded-xl border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-500 font-medium shrink-0">
                        {error}
                    </div>
                )}

                {/* Server List */}
                <div className="overflow-y-auto space-y-2 pr-1 flex-1 min-h-0">
                    {serverCandidates.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-[color:var(--app-border)]/40 p-6 text-center text-xs theme-muted">
                            No servers available. Add active staff with Server / Waiter role in Staff Directory.
                        </div>
                    ) : (
                        serverCandidates.map((server) => {
                            const isSelected = String(selectedWaiterId) === server.sid;
                            const otherTableLabels = server.otherTables.map((t) => `T${t.tableNo}`).join(", ");
                            const occupiedCount = server.assignedTables.filter((t) => t.isOccupied).length;

                            return (
                                <button
                                    key={server.sid}
                                    type="button"
                                    disabled={!server.eligible || submitting}
                                    onClick={() => {
                                        if (!server.eligible) return;
                                        setSelectedWaiterId(server.sid);
                                        setConfirmOverwrite(false);
                                    }}
                                    data-testid={`server-option-${server.sid}`}
                                    className={`w-full text-left rounded-xl border p-3 transition flex items-start justify-between gap-3 ${
                                        !server.eligible
                                            ? "opacity-55 cursor-not-allowed border-[color:var(--app-border)]/30 bg-black/5 dark:bg-white/[0.02]"
                                            : isSelected
                                            ? "border-orange-500 bg-orange-500/10 ring-1 ring-orange-500"
                                            : "border-[color:var(--app-border)]/40 hover:border-orange-500/50 hover:bg-black/5 dark:hover:bg-white/5 cursor-pointer"
                                    }`}
                                >
                                    <div className="min-w-0 flex-1 space-y-1">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="font-bold text-sm truncate">
                                                {server.name || server.userName || `Staff #${server.id}`}
                                            </span>
                                            <span className="text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded bg-black/10 dark:bg-white/10 theme-muted">
                                                {server.designation || server.role || "Server"}
                                            </span>
                                            {server.isAssignedToThisTable && (
                                                <span className="inline-flex items-center gap-1 rounded-full bg-orange-500/20 text-orange-500 px-2 py-0.5 text-[10px] font-bold">
                                                    Current
                                                </span>
                                            )}
                                        </div>

                                        <div className="flex items-center gap-2 flex-wrap text-[11px]">
                                            {!server.eligible ? (
                                                <span className="inline-flex items-center gap-1 text-red-500 font-semibold">
                                                    <UserX className="h-3 w-3" />
                                                    Unavailable (Inactive)
                                                </span>
                                            ) : server.isAssignedElsewhere ? (
                                                <span className="inline-flex items-center gap-1 text-amber-500 font-semibold">
                                                    <CheckCircle2 className="h-3 w-3" />
                                                    Active • Assigned to {otherTableLabels}
                                                </span>
                                            ) : (
                                                <span className="inline-flex items-center gap-1 text-emerald-500 font-semibold">
                                                    <UserCheck className="h-3 w-3" />
                                                    Available
                                                </span>
                                            )}

                                            <span className="theme-muted">
                                                • Workload: {server.assignedTables.length}{" "}
                                                {server.assignedTables.length === 1 ? "table" : "tables"}
                                                {occupiedCount > 0 ? ` (${occupiedCount} running)` : ""}
                                            </span>
                                        </div>
                                    </div>

                                    <div className="shrink-0 pt-0.5">
                                        <span
                                            className={`inline-block h-4 w-4 rounded-full border-2 ${
                                                isSelected
                                                    ? "border-orange-500 bg-orange-500"
                                                    : "border-[color:var(--app-border)]"
                                            }`}
                                        />
                                    </div>
                                </button>
                            );
                        })
                    )}
                </div>

                {/* Explicit Reassignment Guard */}
                {isReassigningTable && (
                    <label className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs cursor-pointer shrink-0">
                        <input
                            type="checkbox"
                            checked={confirmOverwrite}
                            onChange={(e) => setConfirmOverwrite(e.target.checked)}
                            className="mt-0.5 accent-orange-500"
                        />
                        <span>
                            <strong className="text-amber-500 inline-flex items-center gap-1">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                Confirm Reassignment:
                            </strong>{" "}
                            Table {table.tableNo} is currently assigned to{" "}
                            <strong>{currentAssignedName || `Staff #${currentAssignedId}`}</strong>. Replace with{" "}
                            <strong>{selectedServer?.name || "selected server"}</strong> and notify both servers.
                        </span>
                    </label>
                )}

                {/* Footer Actions */}
                <div className="flex gap-2 justify-end pt-2 border-t border-[color:var(--app-border)]/40 shrink-0">
                    <button
                        type="button"
                        onClick={onClose}
                        className="rounded-xl border border-[color:var(--app-border)]/40 px-4 py-2 text-sm theme-muted hover:bg-black/5 dark:hover:bg-white/5"
                    >
                        Cancel
                    </button>
                    <button
                        type="submit"
                        disabled={!canSubmit}
                        className="rounded-xl bg-orange-500 px-5 py-2 text-sm font-bold text-black hover:bg-orange-400 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                        {submitting
                            ? "Saving..."
                            : isReassigningTable
                            ? "Confirm Reassignment"
                            : "Assign Server"}
                    </button>
                </div>
            </form>
        </div>
    );
}
