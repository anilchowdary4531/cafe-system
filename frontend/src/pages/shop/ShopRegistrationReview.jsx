export default function ShopRegistrationReview({
  form,
  address,
  selectedCategory,
  documents = [],
  onEditStep,
}) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-bold">Review & Submit Application</h3>
        <p className="theme-muted text-xs mt-0.5">
          Verify your details before submitting. Once submitted, our team will review your shop application.
        </p>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 space-y-1.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-bold uppercase theme-muted">Owner</span>
          <button type="button" onClick={() => onEditStep(1)} className="text-orange-500 font-semibold hover:underline">
            Edit
          </button>
        </div>
        <div>{form.ownerName} • {form.phone} • {form.email}</div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 space-y-1.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-bold uppercase theme-muted">Shop & Category</span>
          <button type="button" onClick={() => onEditStep(3)} className="text-orange-500 font-semibold hover:underline">
            Edit
          </button>
        </div>
        <div className="font-semibold text-sm">{form.shopName}</div>
        <div>Category: {selectedCategory?.name || "—"}</div>
        {form.description && <div className="theme-muted">{form.description}</div>}
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 space-y-1.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-bold uppercase theme-muted">Location</span>
          <button type="button" onClick={() => onEditStep(4)} className="text-orange-500 font-semibold hover:underline">
            Edit
          </button>
        </div>
        <div>
          {address.addressLine1}
          {address.addressLine2 ? `, ${address.addressLine2}` : ""}, {address.city}, {address.state} {address.pincode}
        </div>
        <div className="theme-muted">GPS: {address.latitude}, {address.longitude}</div>
      </div>

      <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3.5 space-y-1.5 text-xs">
        <div className="flex items-center justify-between">
          <span className="font-bold uppercase theme-muted">Documents ({documents.length})</span>
          <button type="button" onClick={() => onEditStep(5)} className="text-orange-500 font-semibold hover:underline">
            Edit
          </button>
        </div>
        {documents.length === 0 ? (
          <div className="text-rose-500">No documents uploaded yet.</div>
        ) : (
          <ul className="space-y-1">
            {documents.map((d) => (
              <li key={d.storageKey}>• {d.docType}: {d.fileName}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
