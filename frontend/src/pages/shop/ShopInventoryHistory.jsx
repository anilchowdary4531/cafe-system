import { History } from "lucide-react";

export default function ShopInventoryHistory({
  transactions = [],
  loading = false,
  selectedProduct = null,
  onClearProductFilter,
}) {
  return (
    <div className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
      <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-bold text-sm">
          <History size={16} className="text-orange-500" />
          <span>
            Inventory Transaction Ledger
            {selectedProduct ? ` — ${selectedProduct.productName}` : ""}
          </span>
        </div>
        {selectedProduct && onClearProductFilter && (
          <button
            type="button"
            onClick={onClearProductFilter}
            className="text-xs font-bold text-orange-500 hover:underline"
          >
            Show All Products
          </button>
        )}
      </div>

      {loading ? (
        <div className="p-6 text-center text-xs theme-muted">Loading transaction history...</div>
      ) : transactions.length === 0 ? (
        <div className="p-6 text-center text-xs theme-muted">No stock movements recorded yet.</div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 theme-muted uppercase">
              <tr>
                <th className="p-3">Date</th>
                <th className="p-3">Product</th>
                <th className="p-3">Type</th>
                <th className="p-3">Qty</th>
                <th className="p-3">Before → After</th>
                <th className="p-3">Reason</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {transactions.map((tx) => (
                <tr key={tx.id}>
                  <td className="p-3 theme-muted">{new Date(tx.createdAt).toLocaleString()}</td>
                  <td className="p-3 font-bold">
                    {tx.product?.productName || selectedProduct?.productName || `Product #${tx.productId}`}
                  </td>
                  <td className="p-3 font-mono text-[11px]">{tx.transactionType}</td>
                  <td className="p-3 font-bold">{tx.quantity}</td>
                  <td className="p-3 font-mono">
                    {tx.previousQuantity} → {tx.newQuantity}
                  </td>
                  <td className="p-3">{tx.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
