import { useEffect, useMemo, useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { Store, ArrowLeft, ArrowRight, CheckCircle2, ShieldCheck } from "lucide-react";
import { api } from "../../utils/apiClient";
import { getActiveStaffSession, writeStaffSession } from "../../utils/staffSessionStorage";
import ShopOwnerDetails from "./ShopOwnerDetails";
import ShopBusinessDetails from "./ShopBusinessDetails";
import ShopAddressDetails from "./ShopAddressDetails";
import ShopDocumentUpload from "./ShopDocumentUpload";
import ShopRegistrationReview from "./ShopRegistrationReview";

const STEPS = [
  { id: 1, title: "Owner" },
  { id: 2, title: "Verify" },
  { id: 3, title: "Shop" },
  { id: 4, title: "Location" },
  { id: 5, title: "Documents" },
  { id: 6, title: "Review" },
];

const generateRequestId = () => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `shop-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

export default function ShopRegistration() {
  const navigate = useNavigate();
  const hasSupplierSession = typeof window !== "undefined" && Boolean(localStorage.getItem("supplierToken"));
  const staffSession = getActiveStaffSession();
  const isMerchantSession = staffSession?.user?.role === "MERCHANT";
  const isExistingPartner = hasSupplierSession || isMerchantSession;

  const [step, setStep] = useState(1);
  const [categories, setCategories] = useState([]);
  const [loadingCategories, setLoadingCategories] = useState(true);
  const [clientRequestId] = useState(generateRequestId);

  const [form, setForm] = useState({
    ownerName: staffSession?.user?.name || "",
    phone: "",
    email: staffSession?.user?.email || "",
    password: "",
    shopName: "",
    categoryId: "",
    description: "",
    contactPhone: "",
    contactEmail: "",
    businessRegistrationNo: "",
    gstNumber: "",
    licenseNumber: "",
    bankAccountName: "",
    bankAccountNumber: "",
    bankIfscCode: "",
  });

  const [address, setAddress] = useState({
    addressLine1: "",
    addressLine2: "",
    city: "",
    state: "",
    pincode: "",
    country: "India",
    latitude: "",
    longitude: "",
  });

  const [otp, setOtp] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpDebug, setOtpDebug] = useState("");
  const [sendingOtp, setSendingOtp] = useState(false);
  const [verifyingOtp, setVerifyingOtp] = useState(false);
  const [registrationToken, setRegistrationToken] = useState("");

  const [documents, setDocuments] = useState([]);
  const [uploadingDocType, setUploadingDocType] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: "", text: "" });
  const toast = {
    error: (text) => setFeedback({ type: "error", text }),
    success: (text) => setFeedback({ type: "success", text }),
  };

  useEffect(() => {
    let active = true;
    setLoadingCategories(true);
    api
      .get("/api/shop/categories")
      .then((res) => {
        if (active) setCategories(res.data?.categories || []);
      })
      .catch(() => {
        if (active) toast.error("Failed to load shop categories");
      })
      .finally(() => {
        if (active) setLoadingCategories(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const selectedCategory = useMemo(
    () => categories.find((c) => c.id === form.categoryId) || null,
    [categories, form.categoryId]
  );

  const updateForm = (patch) => setForm((prev) => ({ ...prev, ...patch }));
  const updateAddress = (patch) => setAddress((prev) => ({ ...prev, ...patch }));

  const handleSendOtp = async () => {
    if (!form.phone?.trim() || !form.email?.trim()) {
      toast.error("Please enter both phone and email first");
      return;
    }
    setSendingOtp(true);
    try {
      const res = await api.post("/api/shop/auth/send-otp", {
        phone: form.phone.trim(),
        email: form.email.trim(),
      });
      setOtpSent(true);
      setOtpDebug(res.data?.otpDebug || "");
      toast.success(res.data?.message || "Verification OTP sent");
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to send OTP");
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async () => {
    if (!otp.trim()) {
      toast.error("Enter the 6-digit OTP");
      return;
    }
    setVerifyingOtp(true);
    try {
      const res = await api.post("/api/shop/auth/verify-otp", {
        phone: form.phone.trim(),
        email: form.email.trim(),
        otp: otp.trim(),
      });
      if (res.data?.registrationToken) {
        setRegistrationToken(res.data.registrationToken);
        toast.success("Phone & email verified");
        setStep(3);
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || "Invalid or expired OTP");
    } finally {
      setVerifyingOtp(false);
    }
  };

  const handleUploadFile = async (docType, file) => {
    if (!file) return;
    setUploadingDocType(docType);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const headers = { "Content-Type": "multipart/form-data" };
      if (registrationToken && !isExistingPartner) {
        headers.Authorization = `Bearer ${registrationToken}`;
      }
      const res = await api.post(`/api/shop/documents/upload?docType=${encodeURIComponent(docType)}`, formData, {
        headers,
      });
      const uploaded = res.data?.document;
      if (uploaded) {
        setDocuments((prev) => [...prev.filter((d) => d.docType !== docType), uploaded]);
        toast.success(`${docType} uploaded`);
      }
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to upload document");
    } finally {
      setUploadingDocType("");
    }
  };

  const handleRemoveDoc = (docType) => {
    setDocuments((prev) => prev.filter((d) => d.docType !== docType));
  };

  const validateStep = (currentStep) => {
    if (currentStep === 1) {
      if (!form.ownerName.trim() || !form.phone.trim() || !form.email.trim()) {
        toast.error("Owner name, phone, and email are required");
        return false;
      }
      if (!isExistingPartner && (!form.password || form.password.length < 6)) {
        toast.error("Password must be at least 6 characters");
        return false;
      }
    }
    if (currentStep === 2 && !registrationToken) {
      toast.error("Please verify your OTP before continuing");
      return false;
    }
    if (currentStep === 3) {
      if (!form.shopName.trim() || !form.categoryId) {
        toast.error("Shop name and category are required");
        return false;
      }
    }
    if (currentStep === 4) {
      if (
        !address.addressLine1.trim() ||
        !address.city.trim() ||
        !address.state.trim() ||
        !address.pincode.trim()
      ) {
        toast.error("Please fill all required address fields");
        return false;
      }
      if (address.latitude === "" || address.longitude === "") {
        toast.error("Please select the shop GPS location on the map");
        return false;
      }
    }
    if (currentStep === 5) {
      const requiredTypes = Array.isArray(selectedCategory?.requiredDocuments)
        ? selectedCategory.requiredDocuments
        : ["OWNER_ID"];
      const uploadedTypes = new Set(documents.map((d) => d.docType));
      const missing = requiredTypes.filter((t) => !uploadedTypes.has(t));
      if (missing.length > 0) {
        toast.error(`Please upload required documents: ${missing.join(", ")}`);
        return false;
      }
    }
    return true;
  };

  const handleNext = () => {
    if (!validateStep(step)) return;
    if (step === 1 && isExistingPartner && registrationToken) {
      setStep(3);
      return;
    }
    setStep((s) => Math.min(6, s + 1));
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      const payload = {
        ownerName: form.ownerName.trim(),
        password: form.password || undefined,
        shopName: form.shopName.trim(),
        categoryId: form.categoryId,
        description: form.description.trim() || undefined,
        contactPhone: (form.contactPhone || form.phone).trim(),
        contactEmail: (form.contactEmail || form.email).trim(),
        businessRegistrationNo: form.businessRegistrationNo.trim() || undefined,
        gstNumber: form.gstNumber.trim() || undefined,
        licenseNumber: form.licenseNumber.trim() || undefined,
        bankAccountName: form.bankAccountName.trim() || undefined,
        bankAccountNumber: form.bankAccountNumber.trim() || undefined,
        bankIfscCode: form.bankIfscCode.trim() || undefined,
        address: {
          ...address,
          latitude: Number(address.latitude),
          longitude: Number(address.longitude),
        },
        documents,
        clientRequestId,
        submit: true,
      };
      const headers = {};
      if (registrationToken && !isExistingPartner) {
        headers.Authorization = `Bearer ${registrationToken}`;
      }
      const res = await api.post("/api/shop/register", payload, { headers });
      if (res.data?.session?.token && !hasSupplierSession) {
        writeStaffSession({
          token: res.data.session.token,
          user: res.data.session.user,
          scope: "local",
        });
      }
      toast.success("Shop application submitted for approval");
      navigate("/shop/pending-approval", { replace: true });
    } catch (err) {
      toast.error(err?.response?.data?.message || "Failed to submit shop registration");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="theme-page min-h-screen py-8 px-4">
      <div className="max-w-2xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-orange-500 text-white flex items-center justify-center">
              <Store size={20} />
            </div>
            <div>
              <h1 className="text-xl font-extrabold">Register Your Retail Shop</h1>
              <p className="theme-muted text-xs">Tiffzy Partner Portal • KYC & Onboarding</p>
            </div>
          </div>
          <Link
            to={hasSupplierSession ? "/supplier" : "/supplier/login"}
            className="text-xs font-semibold text-orange-500 hover:underline"
          >
            Back to Partner Portal
          </Link>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-6 gap-1.5 mb-6" aria-label="Registration steps">
          {STEPS.map((item) => {
            const active = step === item.id;
            const done = step > item.id;
            return (
              <div
                key={item.id}
                className={`rounded-xl px-2 py-2 text-center border text-[11px] font-bold ${
                  active
                    ? "border-orange-500 bg-orange-500/10 text-orange-600 dark:text-orange-400"
                    : done
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                    : "border-slate-200 dark:border-slate-800 theme-muted"
                }`}
              >
                {item.id}. {item.title}
              </div>
            );
          })}
        </div>

        <div className="theme-surface rounded-2xl border border-slate-200 dark:border-slate-800 p-6 shadow-sm">
          {feedback.text && (
            <div
              role="alert"
              className={`mb-4 rounded-xl px-3.5 py-2.5 text-xs font-semibold ${
                feedback.type === "error"
                  ? "bg-red-500/10 text-red-600 dark:text-red-300 border border-red-500/30"
                  : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30"
              }`}
            >
              {feedback.text}
            </div>
          )}
          {step === 1 && (
            <ShopOwnerDetails
              form={form}
              onChange={updateForm}
              isExistingPartner={isExistingPartner}
            />
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <ShieldCheck size={20} className="text-orange-500" />
                <h3 className="text-lg font-bold">Verify Phone & Email</h3>
              </div>
              <p className="theme-muted text-xs">
                We will send a 6-digit verification code to <span className="font-semibold">{form.phone}</span> /{" "}
                <span className="font-semibold">{form.email}</span>.
              </p>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleSendOtp}
                  disabled={sendingOtp}
                  className="px-4 py-2.5 rounded-xl bg-orange-500 text-white text-xs font-bold hover:bg-orange-600 disabled:opacity-50"
                >
                  {sendingOtp ? "Sending..." : otpSent ? "Resend OTP" : "Send OTP"}
                </button>
              </div>

              {otpDebug && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                  Development OTP: <span className="font-mono font-bold">{otpDebug}</span>
                </div>
              )}

              {otpSent && (
                <div className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold mb-1">Enter 6-digit OTP *</label>
                    <input
                      type="text"
                      value={otp}
                      onChange={(e) => setOtp(e.target.value)}
                      placeholder="6-digit OTP"
                      maxLength={6}
                      className="theme-input w-full rounded-xl px-4 py-2.5 text-sm outline-none tracking-widest font-mono"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleVerifyOtp}
                    disabled={verifyingOtp}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50"
                  >
                    {verifyingOtp ? "Verifying..." : "Verify & Continue"}
                  </button>
                </div>
              )}
            </div>
          )}

          {step === 3 && (
            <ShopBusinessDetails
              form={form}
              categories={loadingCategories ? [] : categories}
              onChange={updateForm}
            />
          )}

          {step === 4 && <ShopAddressDetails address={address} onChange={updateAddress} />}

          {step === 5 && (
            <ShopDocumentUpload
              selectedCategory={selectedCategory}
              form={form}
              onChangeForm={updateForm}
              documents={documents}
              uploadingDocType={uploadingDocType}
              onUploadFile={handleUploadFile}
              onRemoveDoc={handleRemoveDoc}
            />
          )}

          {step === 6 && (
            <ShopRegistrationReview
              form={form}
              address={address}
              selectedCategory={selectedCategory}
              documents={documents}
              onEditStep={(target) => setStep(target)}
            />
          )}

          {/* Footer Navigation */}
          <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <button
              type="button"
              onClick={() => setStep((s) => Math.max(1, s - 1))}
              disabled={step === 1 || submitting}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold disabled:opacity-40"
            >
              <ArrowLeft size={14} />
              Back
            </button>

            {step < 6 ? (
              step !== 2 && (
                <button
                  type="button"
                  onClick={handleNext}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-orange-500 text-white text-xs font-bold hover:bg-orange-600"
                >
                  Next
                  <ArrowRight size={14} />
                </button>
              )
            ) : (
              <button
                type="button"
                onClick={handleSubmit}
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 disabled:opacity-50"
              >
                <CheckCircle2 size={14} />
                {submitting ? "Submitting..." : "Submit Application"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
