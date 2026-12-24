import { Upload, CheckCircle2, Trash2 } from "lucide-react";

const DOC_LABELS = {
  OWNER_ID: "Owner Government ID (Aadhaar / PAN)",
  BUSINESS_REG: "Business Registration / Shop Act Certificate",
  GST_CERT: "GST Registration Certificate",
  FSSAI: "FSSAI Food License",
  DRUG_LICENSE: "Pharmacy / Drug License",
  BANK_PROOF: "Bank Cancelled Cheque / Passbook",
  OTHER: "Supporting Business Document",
};

export default function ShopDocumentUpload({
  selectedCategory,
  form,
  onChangeForm,
  documents = [],
  uploadingDocType,
  onUploadFile,
  onRemoveDoc,
}) {
  const requiredTypes = Array.isArray(selectedCategory?.requiredDocuments)
    ? selectedCategory.requiredDocuments
    : ["OWNER_ID"];

  const showFssai = requiredTypes.includes("FSSAI");
  const showDrugLicense = requiredTypes.includes("DRUG_LICENSE");
  const showGst = requiredTypes.includes("GST_CERT") || Boolean(form.gstNumber);

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-lg font-bold">Business & KYC Documents</h3>
        <p className="theme-muted text-xs mt-0.5">
          Upload required verification files (PDF, JPEG, PNG, or WebP, max 10 MB) for{" "}
          <span className="font-semibold">{selectedCategory?.name || "your shop category"}</span>.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-semibold mb-1">Business Registration No.</label>
          <input
            type="text"
            value={form.businessRegistrationNo}
            onChange={(e) => onChangeForm({ businessRegistrationNo: e.target.value })}
            placeholder="Optional unless applicable"
            className="theme-input w-full rounded-xl px-3 py-2 text-sm outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">
            GST Number {requiredTypes.includes("GST_CERT") ? "*" : "(Optional)"}
          </label>
          <input
            type="text"
            value={form.gstNumber}
            onChange={(e) => onChangeForm({ gstNumber: e.target.value })}
            placeholder="22AAAAA0000A1Z5"
            className="theme-input w-full rounded-xl px-3 py-2 text-sm outline-none"
          />
        </div>
      </div>

      {(showFssai || showDrugLicense) && (
        <div>
          <label className="block text-xs font-semibold mb-1">
            {showDrugLicense ? "Drug License Number *" : "FSSAI License Number *"}
          </label>
          <input
            type="text"
            value={form.licenseNumber}
            onChange={(e) => onChangeForm({ licenseNumber: e.target.value })}
            placeholder="Enter license number"
            className="theme-input w-full rounded-xl px-3 py-2 text-sm outline-none"
          />
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div>
          <label className="block text-xs font-semibold mb-1">Bank Account Name</label>
          <input
            type="text"
            value={form.bankAccountName}
            onChange={(e) => onChangeForm({ bankAccountName: e.target.value })}
            placeholder="Account holder"
            className="theme-input w-full rounded-xl px-3 py-2 text-sm outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">Bank Account Number</label>
          <input
            type="text"
            value={form.bankAccountNumber}
            onChange={(e) => onChangeForm({ bankAccountNumber: e.target.value })}
            placeholder="Account number"
            className="theme-input w-full rounded-xl px-3 py-2 text-sm outline-none"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold mb-1">IFSC Code</label>
          <input
            type="text"
            value={form.bankIfscCode}
            onChange={(e) => onChangeForm({ bankIfscCode: e.target.value })}
            placeholder="HDFC0001234"
            className="theme-input w-full rounded-xl px-3 py-2 text-sm outline-none"
          />
        </div>
      </div>

      <div className="space-y-2.5 pt-2">
        <div className="text-xs font-bold uppercase tracking-wider theme-muted">
          Required Documents
        </div>
        {requiredTypes.map((docType) => {
          const uploaded = documents.find((d) => d.docType === docType);
          const isBusy = uploadingDocType === docType;
          return (
            <div
              key={docType}
              className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 p-3"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold flex items-center gap-1.5">
                  {uploaded ? (
                    <CheckCircle2 size={14} className="text-emerald-500 shrink-0" />
                  ) : null}
                  <span className="truncate">{DOC_LABELS[docType] || docType}</span>
                </div>
                {uploaded && (
                  <div className="text-[11px] theme-muted truncate mt-0.5">
                    {uploaded.fileName} ({Math.round(uploaded.fileSize / 1024)} KB)
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {uploaded && (
                  <button
                    type="button"
                    onClick={() => onRemoveDoc(uploaded.storageKey)}
                    className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    title="Remove document"
                  >
                    <Trash2 size={14} />
                  </button>
                )}
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-600 text-white text-xs font-bold cursor-pointer">
                  <Upload size={13} />
                  <span>{isBusy ? "Uploading..." : uploaded ? "Replace" : "Upload"}</span>
                  <input
                    type="file"
                    accept=".pdf,.jpg,.jpeg,.png,.webp"
                    disabled={isBusy}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) onUploadFile(docType, file);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            </div>
          );
        })}

        {!showGst && (
          <div className="text-[11px] theme-muted">
            GST Certificate is optional for {selectedCategory?.name || "this category"}.
          </div>
        )}
      </div>
    </div>
  );
}
