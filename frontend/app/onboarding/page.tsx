"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState, type FormEvent, type KeyboardEvent } from "react";
import { useAuth } from "../context/AuthContext";
import {
  ApiError,
  fetchMyRoles,
  HAS_API,
  submitCreatorOnboarding,
  submitMerchantKyc,
  type CreatorOnboardingResponseDto,
  type MerchantKycResponseDto,
  type MyRolesResponseDto,
} from "../lib/api";
import "./onboarding.css";

type OnboardingTab = "creator" | "merchant";

const SUGGESTED_NICHES = [
  "Fashion",
  "Tech & Gadget",
  "Beauty & Skincare",
  "Lifestyle",
  "Food & Beverage",
  "Home & Living",
  "Gaming",
  "Fitness",
];

const INDONESIAN_BANKS = [
  "BCA",
  "Bank Mandiri",
  "BNI",
  "BRI",
  "BSI",
  "CIMB Niaga",
  "Permata Bank",
  "Bank Jago",
  "SeaBank",
];

const MAX_NICHES = 10;

function sanitizeSlugInput(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-+/, "");
}

function slugifyStoreName(value: string): string {
  return sanitizeSlugInput(value).replace(/-+$/g, "");
}

function CheckIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="10" />
      <polyline points="12 6 12 12 16 14" />
    </svg>
  );
}

function isValidHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function OnboardingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { status, user, activeRole, switchRole, refreshRoles } = useAuth();

  const activeTab: OnboardingTab =
    searchParams.get("tab") === "merchant" ? "merchant" : "creator";

  // Live role status from /api/v1/me/roles
  const [rolesInfo, setRolesInfo] = useState<MyRolesResponseDto | null>(null);

  // Creator form state
  const [niches, setNiches] = useState<string[]>([]);
  const [nicheInput, setNicheInput] = useState("");
  const [instagramUrl, setInstagramUrl] = useState("");
  const [tiktokUrl, setTiktokUrl] = useState("");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [portfolioUrl, setPortfolioUrl] = useState("");
  const [creatorErrors, setCreatorErrors] = useState<Record<string, string>>({});
  const [creatorApiError, setCreatorApiError] = useState<string | null>(null);
  const [creatorSubmitting, setCreatorSubmitting] = useState(false);
  const [creatorResult, setCreatorResult] = useState<CreatorOnboardingResponseDto | null>(null);
  const [switchingToCreator, setSwitchingToCreator] = useState(false);

  // Merchant KYC form state
  const [storeName, setStoreName] = useState("");
  const [storeSlug, setStoreSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [idCardNumber, setIdCardNumber] = useState("");
  const [taxIdNumber, setTaxIdNumber] = useState("");
  const [bankName, setBankName] = useState("BCA");
  const [accountNumber, setAccountNumber] = useState("");
  const [holderName, setHolderName] = useState("");
  const [warehouseAddress, setWarehouseAddress] = useState("");
  const [subDistrictId, setSubDistrictId] = useState("");
  const [postalCode, setPostalCode] = useState("");
  const [ktpDocUrl, setKtpDocUrl] = useState("");
  const [selfieDocUrl, setSelfieDocUrl] = useState("");
  const [npwpDocUrl, setNpwpDocUrl] = useState("");
  const [merchantErrors, setMerchantErrors] = useState<Record<string, string>>({});
  const [merchantApiError, setMerchantApiError] = useState<string | null>(null);
  const [merchantSubmitting, setMerchantSubmitting] = useState(false);
  const [merchantResult, setMerchantResult] = useState<MerchantKycResponseDto | null>(null);

  // Redirect unauthenticated visitors to /login
  useEffect(() => {
    if (status === "guest") {
      router.replace("/login");
    }
  }, [status, router]);

  // Fetch current role statuses from backend and sync AuthContext in a single request
  const syncRolesInfo = useCallback(async () => {
    if (status !== "authenticated" || !HAS_API) return;
    try {
      const data = await fetchMyRoles();
      setRolesInfo(data);
      await refreshRoles(data);
    } catch {
      // Non-blocking: form remains usable even if role summary fails
    }
  }, [status, refreshRoles]);

  useEffect(() => {
    if (status !== "authenticated" || !HAS_API) return;
    let cancelled = false;
    fetchMyRoles()
      .then((data) => {
        if (cancelled) return;
        setRolesInfo(data);
        void refreshRoles(data);
      })
      .catch(() => {
        // Non-blocking: form remains usable even if role summary fails
      });
    return () => {
      cancelled = true;
    };
  }, [status, refreshRoles]);

  const creatorRoleEntry = rolesInfo?.roles.find((r) => r.roleId === "CONTENT_CREATOR");
  const merchantRoleEntry = rolesInfo?.roles.find((r) => r.roleId === "MERCHANT");

  const isCreatorActive =
    creatorRoleEntry?.status === "ACTIVE" || Boolean(user?.roles.includes("creator"));
  const isMerchantActive =
    merchantRoleEntry?.status === "ACTIVE" || Boolean(user?.roles.includes("merchant"));
  const isMerchantPending = merchantRoleEntry?.status === "PENDING_VERIFICATION";
  const isMerchantRejected = merchantRoleEntry?.status === "REJECTED";

  const handleSelectTab = (tab: OnboardingTab) => {
    router.replace(`/onboarding?tab=${tab}`, { scroll: false });
  };

  // Multi-tag helpers for contentNiche
  const addNicheTag = (raw: string) => {
    const cleaned = raw.trim();
    if (!cleaned) return;
    if (niches.some((item) => item.toLowerCase() === cleaned.toLowerCase())) {
      setNicheInput("");
      return;
    }
    if (niches.length >= MAX_NICHES) return;
    setNiches((prev) => [...prev, cleaned]);
    setNicheInput("");
    setCreatorErrors((prev) => {
      const next = { ...prev };
      delete next.contentNiche;
      return next;
    });
  };

  const removeNicheTag = (tag: string) => {
    setNiches((prev) => prev.filter((item) => item !== tag));
  };

  const handleNicheKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      addNicheTag(nicheInput);
    }
  };

  const handleCreatorSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setCreatorApiError(null);

    const nextErrors: Record<string, string> = {};
    const finalNiches = [...niches];
    if (nicheInput.trim() && finalNiches.length < MAX_NICHES) {
      const trimmed = nicheInput.trim();
      if (!finalNiches.some((n) => n.toLowerCase() === trimmed.toLowerCase())) {
        finalNiches.push(trimmed);
      }
    }

    if (finalNiches.length === 0) {
      nextErrors.contentNiche = "Tambahkan minimal 1 niche konten.";
    }
    if (instagramUrl.trim() && !isValidHttpsUrl(instagramUrl.trim())) {
      nextErrors.instagramUrl = "URL Instagram harus diawali https://";
    }
    if (tiktokUrl.trim() && !isValidHttpsUrl(tiktokUrl.trim())) {
      nextErrors.tiktokUrl = "URL TikTok harus diawali https://";
    }
    if (youtubeUrl.trim() && !isValidHttpsUrl(youtubeUrl.trim())) {
      nextErrors.youtubeUrl = "URL YouTube harus diawali https://";
    }
    if (portfolioUrl.trim() && !isValidHttpsUrl(portfolioUrl.trim())) {
      nextErrors.portfolioUrl = "URL Portofolio harus diawali https://";
    }

    setCreatorErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const socialLinks: Record<string, string> = {};
    if (instagramUrl.trim()) socialLinks.instagram = instagramUrl.trim();
    if (tiktokUrl.trim()) socialLinks.tiktok = tiktokUrl.trim();
    if (youtubeUrl.trim()) socialLinks.youtube = youtubeUrl.trim();

    setCreatorSubmitting(true);
    try {
      const res = await submitCreatorOnboarding({
        contentNiche: finalNiches,
        ...(Object.keys(socialLinks).length > 0 ? { socialLinks } : {}),
        ...(portfolioUrl.trim() ? { portfolioUrl: portfolioUrl.trim() } : {}),
      });
      setNiches(finalNiches);
      setNicheInput("");
      setCreatorResult(res);
      await syncRolesInfo();
    } catch (err) {
      setCreatorApiError(
        err instanceof ApiError
          ? err.message
          : "Terjadi kesalahan saat mengirim pendaftaran Creator.",
      );
    } finally {
      setCreatorSubmitting(false);
    }
  };

  const handleActivateCreatorMode = async () => {
    setSwitchingToCreator(true);
    setCreatorApiError(null);
    try {
      await refreshRoles();
      await switchRole("creator");
      router.push("/feed");
    } catch (err) {
      setCreatorApiError(
        err instanceof Error ? err.message : "Gagal berpindah ke Creator Mode.",
      );
    } finally {
      setSwitchingToCreator(false);
    }
  };

  const handleStoreNameChange = (value: string) => {
    setStoreName(value);
    if (!slugTouched) {
      setStoreSlug(slugifyStoreName(value));
    }
  };

  const handleMerchantSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setMerchantApiError(null);

    const nextErrors: Record<string, string> = {};
    const cleanSlug = slugifyStoreName(storeSlug);
    const cleanKtp = idCardNumber.replace(/\s+/g, "");
    const cleanAccountNumber = accountNumber.replace(/\s+/g, "");
    const cleanPostalCode = postalCode.replace(/\s+/g, "");

    if (!storeName.trim()) {
      nextErrors.storeName = "Nama toko wajib diisi.";
    }
    if (!cleanSlug) {
      nextErrors.storeSlug = "Slug toko wajib diisi (huruf kecil, angka, tanda hubung).";
    }
    if (!/^\d{16}$/.test(cleanKtp)) {
      nextErrors.idCardNumber = "Nomor KTP (NIK) harus berupa 16 digit angka.";
    }
    if (!bankName.trim()) {
      nextErrors.bankName = "Nama bank wajib dipilih.";
    }
    if (!/^\d{6,25}$/.test(cleanAccountNumber)) {
      nextErrors.accountNumber = "Nomor rekening harus berupa angka (6–25 digit).";
    }
    if (!holderName.trim()) {
      nextErrors.holderName = "Nama pemilik rekening wajib diisi.";
    }
    if (!warehouseAddress.trim()) {
      nextErrors.warehouseAddress = "Alamat lengkap gudang/toko wajib diisi.";
    }
    if (!subDistrictId.trim()) {
      nextErrors.subDistrictId = "Kecamatan / kode wilayah wajib diisi.";
    }
    if (!/^\d{5}$/.test(cleanPostalCode)) {
      nextErrors.postalCode = "Kode pos harus berupa 5 digit angka.";
    }
    if (!ktpDocUrl.trim() || !isValidHttpsUrl(ktpDocUrl.trim())) {
      nextErrors.ktpDocUrl = "URL foto/scan KTP wajib diisi dengan tautan https:// yang valid.";
    }
    if (selfieDocUrl.trim() && !isValidHttpsUrl(selfieDocUrl.trim())) {
      nextErrors.selfieDocUrl = "URL selfie + KTP harus diawali https://";
    }
    if (npwpDocUrl.trim() && !isValidHttpsUrl(npwpDocUrl.trim())) {
      nextErrors.npwpDocUrl = "URL dokumen NPWP/SIUP harus diawali https://";
    }

    setMerchantErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return;

    const documents: Record<string, string> = {
      ktpUrl: ktpDocUrl.trim(),
    };
    if (selfieDocUrl.trim()) documents.selfieUrl = selfieDocUrl.trim();
    if (npwpDocUrl.trim()) documents.npwpUrl = npwpDocUrl.trim();

    setMerchantSubmitting(true);
    try {
      const res = await submitMerchantKyc({
        storeName: storeName.trim(),
        storeSlug: cleanSlug,
        idCardNumber: cleanKtp,
        ...(taxIdNumber.trim() ? { taxIdNumber: taxIdNumber.trim() } : {}),
        bankAccount: {
          bankName: bankName.trim(),
          accountNumber: cleanAccountNumber,
          holderName: holderName.trim(),
        },
        warehouseAddress: {
          address: warehouseAddress.trim(),
          subDistrictId: subDistrictId.trim(),
          postalCode: cleanPostalCode,
        },
        documents,
      });
      setStoreSlug(cleanSlug);
      setMerchantResult(res);
      await syncRolesInfo();
    } catch (err) {
      setMerchantApiError(
        err instanceof ApiError
          ? err.message
          : "Terjadi kesalahan saat mengirim dokumen KYC Merchant.",
      );
    } finally {
      setMerchantSubmitting(false);
    }
  };

  if (status === "loading" || status === "guest") {
    return (
      <div className="onb-shell">
        <div className="onb-gate-wrap">
          <div className="onb-gate-card">
            <h1 className="onb-gate-title">
              {status === "loading" ? "Memuat sesi akun..." : "Mengarahkan ke halaman login..."}
            </h1>
            <p className="onb-gate-desc">
              Halaman onboarding Creator dan Merchant KYC hanya dapat diakses oleh akun yang sudah masuk.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="onb-shell">
      <main className="onb-main">
        <header className="onb-header">
          <span className="onb-eyebrow">SocMark Onboarding</span>
          <h1 className="onb-title">Buka Peran Kreator atau Merchant Resmi</h1>
          <p className="onb-subtitle">
            Tingkatkan akun <strong>@{user?.username}</strong> untuk mulai membuat konten shoppable sebagai
            Content Creator atau membuka toko terverifikasi dengan pengajuan Merchant KYC.
          </p>
        </header>

        {/* Current role status summary */}
        <section className="onb-status-strip" aria-label="Status peran akun saat ini">
          <div className="onb-status-pill">
            <div className="onb-status-label">
              <span className="onb-status-name">Content Creator</span>
              <span className="onb-status-sub">Aktivasi instan setelah formulir dikirim</span>
            </div>
            <span className={`onb-badge ${isCreatorActive ? "is-active" : "is-idle"}`}>
              {isCreatorActive ? "Aktif" : "Belum Aktif"}
            </span>
          </div>

          <div className="onb-status-pill">
            <div className="onb-status-label">
              <span className="onb-status-name">Merchant Resmi (KYC)</span>
              <span className="onb-status-sub">Ditinjau oleh Admin di halaman /admin</span>
            </div>
            <span
              className={`onb-badge ${
                isMerchantActive
                  ? "is-active"
                  : isMerchantPending || merchantResult
                    ? "is-pending"
                    : isMerchantRejected
                      ? "is-rejected"
                      : "is-idle"
              }`}
            >
              {isMerchantActive
                ? "Aktif"
                : isMerchantPending || merchantResult
                  ? "Menunggu Review"
                  : isMerchantRejected
                    ? "Ditolak"
                    : "Belum Daftar"}
            </span>
          </div>
        </section>

        {/* Tab Selector */}
        <div className="onb-tabs" role="tablist" aria-label="Pilihan onboarding">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "creator"}
            className={`onb-tab${activeTab === "creator" ? " is-active" : ""}`}
            onClick={() => handleSelectTab("creator")}
          >
            <span className="onb-tab-title">Apply as Creator</span>
            <span className="onb-tab-desc">
              Pilih niche konten, tautan media sosial, dan langsung aktifkan Creator Mode.
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "merchant"}
            className={`onb-tab${activeTab === "merchant" ? " is-active" : ""}`}
            onClick={() => handleSelectTab("merchant")}
          >
            <span className="onb-tab-title">Apply as Merchant (KYC)</span>
            <span className="onb-tab-desc">
              Daftarkan nama toko, rekening pencairan escrow, gudang, dan dokumen verifikasi.
            </span>
          </button>
        </div>

        {/* TAB 1: APPLY AS CREATOR */}
        {activeTab === "creator" && (
          <section className="onb-card" role="tabpanel" aria-label="Formulir Apply as Creator">
            {creatorResult ? (
              <div className="onb-result-card">
                <div className="onb-result-icon is-success" aria-hidden="true">
                  <CheckIcon />
                </div>
                <h2 className="onb-result-title">Selamat! Akun Kreator Anda Sudah Aktif</h2>
                <p className="onb-result-desc">
                  {creatorResult.message}. Peran <strong>Content Creator</strong> sudah otomatis
                  ditambahkan ke sesi Anda dan langsung tersedia di Role Switcher.
                </p>

                <div className="onb-result-meta">
                  <div className="onb-meta-row">
                    <span className="onb-meta-key">Status Peran</span>
                    <span className="onb-meta-val">{creatorResult.status}</span>
                  </div>
                  <div className="onb-meta-row">
                    <span className="onb-meta-key">Niche Konten</span>
                    <span className="onb-meta-val">
                      {creatorResult.profile.contentNiche.join(", ")}
                    </span>
                  </div>
                  {creatorResult.profile.portfolioUrl && (
                    <div className="onb-meta-row">
                      <span className="onb-meta-key">Portofolio</span>
                      <span className="onb-meta-val">{creatorResult.profile.portfolioUrl}</span>
                    </div>
                  )}
                </div>

                {creatorApiError && (
                  <div className="onb-alert is-error" role="alert">
                    {creatorApiError}
                  </div>
                )}

                <div className="onb-result-actions">
                  {activeRole !== "creator" && (
                    <button
                      type="button"
                      className="onb-btn-primary"
                      disabled={switchingToCreator}
                      onClick={handleActivateCreatorMode}
                    >
                      {switchingToCreator ? "Mengaktifkan..." : "Aktifkan Creator Mode Sekarang"}
                    </button>
                  )}
                  <Link href="/feed" className="onb-btn-secondary">
                    Buka Feed
                  </Link>
                  <button
                    type="button"
                    className="onb-btn-secondary"
                    onClick={() => setCreatorResult(null)}
                  >
                    Perbarui Profil Kreator
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="onb-card-head">
                  <h2 className="onb-card-title">Pendaftaran Program Content Creator</h2>
                  <p className="onb-card-desc">
                    Lengkapi profil kreator Anda untuk mulai mengunggah video/foto shoppable dan
                    menautkan produk di SocMark.
                  </p>
                </div>

                {isCreatorActive && (
                  <div className="onb-alert is-success">
                    <span className="onb-alert-title">Creator Mode sudah aktif di akun Anda.</span>
                    <span>
                      Anda tetap dapat memperbarui niche konten, tautan media sosial, atau portofolio melalui formulir di bawah ini.
                    </span>
                  </div>
                )}

                {creatorApiError && (
                  <div className="onb-alert is-error" role="alert">
                    <span className="onb-alert-title">Gagal mengirim pendaftaran</span>
                    <span>{creatorApiError}</span>
                  </div>
                )}

                <form className="onb-form" onSubmit={handleCreatorSubmit} noValidate>
                  <div className="onb-section">
                    <h3 className="onb-section-title">1. Niche Konten</h3>

                    <div className="onb-field">
                      <label htmlFor="onb-niche-input" className="onb-label">
                        Kategori / Niche Konten <span className="onb-req">*</span>
                      </label>
                      <div className="onb-tag-input-row">
                        <input
                          id="onb-niche-input"
                          type="text"
                          className={`onb-input${creatorErrors.contentNiche ? " is-invalid" : ""}`}
                          placeholder="Ketik niche lalu tekan Enter (mis. Fashion, Tech)"
                          value={nicheInput}
                          onChange={(e) => setNicheInput(e.target.value)}
                          onKeyDown={handleNicheKeyDown}
                        />
                        <button
                          type="button"
                          className="onb-tag-add-btn"
                          onClick={() => addNicheTag(nicheInput)}
                        >
                          + Tambah
                        </button>
                      </div>

                      {niches.length > 0 && (
                        <div className="onb-tags-list" aria-label="Niche terpilih">
                          {niches.map((tag) => (
                            <span key={tag} className="onb-tag-chip">
                              {tag}
                              <button
                                type="button"
                                className="onb-tag-remove"
                                aria-label={`Hapus ${tag}`}
                                onClick={() => removeNicheTag(tag)}
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="onb-suggestions">
                        <span className="onb-suggestion-label">Pilih cepat:</span>
                        {SUGGESTED_NICHES.filter(
                          (item) => !niches.some((n) => n.toLowerCase() === item.toLowerCase()),
                        ).map((item) => (
                          <button
                            key={item}
                            type="button"
                            className="onb-suggestion-btn"
                            onClick={() => addNicheTag(item)}
                          >
                            + {item}
                          </button>
                        ))}
                      </div>

                      {creatorErrors.contentNiche && (
                        <span className="onb-field-error">{creatorErrors.contentNiche}</span>
                      )}
                    </div>
                  </div>

                  <div className="onb-section">
                    <h3 className="onb-section-title">2. Tautan Media Sosial & Portofolio</h3>

                    <div className="onb-grid-3">
                      <div className="onb-field">
                        <label htmlFor="onb-ig" className="onb-label">
                          Instagram <span className="onb-opt">(opsional)</span>
                        </label>
                        <input
                          id="onb-ig"
                          type="url"
                          className={`onb-input${creatorErrors.instagramUrl ? " is-invalid" : ""}`}
                          placeholder="https://instagram.com/username"
                          value={instagramUrl}
                          onChange={(e) => setInstagramUrl(e.target.value)}
                        />
                        {creatorErrors.instagramUrl && (
                          <span className="onb-field-error">{creatorErrors.instagramUrl}</span>
                        )}
                      </div>

                      <div className="onb-field">
                        <label htmlFor="onb-tiktok" className="onb-label">
                          TikTok <span className="onb-opt">(opsional)</span>
                        </label>
                        <input
                          id="onb-tiktok"
                          type="url"
                          className={`onb-input${creatorErrors.tiktokUrl ? " is-invalid" : ""}`}
                          placeholder="https://tiktok.com/@username"
                          value={tiktokUrl}
                          onChange={(e) => setTiktokUrl(e.target.value)}
                        />
                        {creatorErrors.tiktokUrl && (
                          <span className="onb-field-error">{creatorErrors.tiktokUrl}</span>
                        )}
                      </div>

                      <div className="onb-field">
                        <label htmlFor="onb-youtube" className="onb-label">
                          YouTube <span className="onb-opt">(opsional)</span>
                        </label>
                        <input
                          id="onb-youtube"
                          type="url"
                          className={`onb-input${creatorErrors.youtubeUrl ? " is-invalid" : ""}`}
                          placeholder="https://youtube.com/@channel"
                          value={youtubeUrl}
                          onChange={(e) => setYoutubeUrl(e.target.value)}
                        />
                        {creatorErrors.youtubeUrl && (
                          <span className="onb-field-error">{creatorErrors.youtubeUrl}</span>
                        )}
                      </div>
                    </div>

                    <div className="onb-field">
                      <label htmlFor="onb-portfolio" className="onb-label">
                        URL Portofolio / Media Kit <span className="onb-opt">(opsional, wajib https://)</span>
                      </label>
                      <input
                        id="onb-portfolio"
                        type="url"
                        className={`onb-input${creatorErrors.portfolioUrl ? " is-invalid" : ""}`}
                        placeholder="https://portfolio.anda.com"
                        value={portfolioUrl}
                        onChange={(e) => setPortfolioUrl(e.target.value)}
                      />
                      {creatorErrors.portfolioUrl && (
                        <span className="onb-field-error">{creatorErrors.portfolioUrl}</span>
                      )}
                    </div>
                  </div>

                  <div className="onb-actions">
                    <Link href="/feed" className="onb-btn-secondary">
                      Batal
                    </Link>
                    <button
                      type="submit"
                      className="onb-btn-primary"
                      disabled={creatorSubmitting}
                    >
                      {creatorSubmitting ? "Memproses..." : "Aktifkan Akun Creator"}
                    </button>
                  </div>
                </form>
              </>
            )}
          </section>
        )}

        {/* TAB 2: APPLY AS MERCHANT (KYC) */}
        {activeTab === "merchant" && (
          <section className="onb-card" role="tabpanel" aria-label="Formulir Apply as Merchant KYC">
            {merchantResult || isMerchantPending ? (
              <div className="onb-result-card">
                <div className="onb-result-icon is-pending" aria-hidden="true">
                  <ClockIcon />
                </div>
                <span className="onb-badge is-pending">STATUS: PENDING REVIEW</span>
                <h2 className="onb-result-title">Pengajuan Merchant KYC Sedang Ditinjau</h2>
                <p className="onb-result-desc">
                  {merchantResult?.message ||
                    "Dokumen toko Anda telah kami terima dan saat ini menunggu persetujuan Admin melalui dashboard /admin (estimasi 1x24 jam)."}
                </p>

                <div className="onb-result-meta">
                  <div className="onb-meta-row">
                    <span className="onb-meta-key">Status Verifikasi</span>
                    <span className="onb-meta-val">{merchantResult?.status ?? "PENDING"}</span>
                  </div>
                  {(merchantResult?.kycId ||
                    typeof merchantRoleEntry?.metadata?.kycId === "string") && (
                    <div className="onb-meta-row">
                      <span className="onb-meta-key">ID Pengajuan KYC</span>
                      <span className="onb-meta-val">
                        {merchantResult?.kycId ?? String(merchantRoleEntry?.metadata?.kycId)}
                      </span>
                    </div>
                  )}
                  {(storeName || typeof merchantRoleEntry?.metadata?.storeName === "string") && (
                    <div className="onb-meta-row">
                      <span className="onb-meta-key">Nama Toko</span>
                      <span className="onb-meta-val">
                        {storeName || String(merchantRoleEntry?.metadata?.storeName)}
                      </span>
                    </div>
                  )}
                  <div className="onb-meta-row">
                    <span className="onb-meta-key">Langkah Selanjutnya</span>
                    <span className="onb-meta-val">
                      Admin meninjau & menyetujui di panel /admin
                    </span>
                  </div>
                </div>

                <div className="onb-result-actions">
                  <Link href="/products" className="onb-btn-primary">
                    Jelajahi Produk
                  </Link>
                  <Link href="/profile" className="onb-btn-secondary">
                    Kembali ke Profil
                  </Link>
                </div>
              </div>
            ) : isMerchantActive ? (
              <div className="onb-result-card">
                <div className="onb-result-icon is-success" aria-hidden="true">
                  <CheckIcon />
                </div>
                <span className="onb-badge is-active">MERCHANT TERVERIFIKASI</span>
                <h2 className="onb-result-title">Toko Merchant Anda Sudah Aktif</h2>
                <p className="onb-result-desc">
                  Akun Anda sudah memiliki peran <strong>Merchant</strong> aktif
                  {rolesInfo?.context.store?.shopName
                    ? ` untuk toko "${rolesInfo.context.store.shopName}"`
                    : ""}
                  . Anda dapat beralih ke Merchant Store lewat Role Switcher untuk mengelola produk
                  dan pesanan.
                </p>
                <div className="onb-result-actions">
                  <Link href="/products" className="onb-btn-primary">
                    Kelola Produk
                  </Link>
                  <Link href="/orders" className="onb-btn-secondary">
                    Lihat Pesanan
                  </Link>
                </div>
              </div>
            ) : (
              <>
                <div className="onb-card-head">
                  <h2 className="onb-card-title">Pengajuan Merchant Resmi (KYC)</h2>
                  <p className="onb-card-desc">
                    Data identitas (KTP, NPWP, dan nomor rekening) dienkripsi sebelum disimpan.
                    Setelah dikirim, pengajuan Anda berstatus <strong>PENDING</strong> dan akan
                    ditinjau oleh Admin di <code>/admin</code>.
                  </p>
                </div>

                {isMerchantRejected && (
                  <div className="onb-alert is-error" role="alert">
                    <span className="onb-alert-title">Pengajuan KYC sebelumnya ditolak</span>
                    <span>
                      Silakan periksa kembali data toko, NIK, rekening bank, serta tautan dokumen Anda, lalu kirim ulang pengajuan di bawah ini.
                    </span>
                  </div>
                )}

                {merchantApiError && (
                  <div className="onb-alert is-error" role="alert">
                    <span className="onb-alert-title">Gagal mengirim pengajuan KYC</span>
                    <span>{merchantApiError}</span>
                  </div>
                )}

                <form className="onb-form" onSubmit={handleMerchantSubmit} noValidate>
                  {/* 1. Identitas Toko */}
                  <div className="onb-section">
                    <h3 className="onb-section-title">1. Informasi Toko & Identitas</h3>

                    <div className="onb-grid-2">
                      <div className="onb-field">
                        <label htmlFor="onb-store-name" className="onb-label">
                          Nama Toko <span className="onb-req">*</span>
                        </label>
                        <input
                          id="onb-store-name"
                          type="text"
                          className={`onb-input${merchantErrors.storeName ? " is-invalid" : ""}`}
                          placeholder="Contoh: Studio Audio Nusantara"
                          value={storeName}
                          onChange={(e) => handleStoreNameChange(e.target.value)}
                        />
                        {merchantErrors.storeName && (
                          <span className="onb-field-error">{merchantErrors.storeName}</span>
                        )}
                      </div>

                      <div className="onb-field">
                        <label htmlFor="onb-store-slug" className="onb-label">
                          Slug URL Toko <span className="onb-req">*</span>
                        </label>
                        <div
                          className={`onb-slug-preview${merchantErrors.storeSlug ? " is-invalid" : ""}`}
                        >
                          <span className="onb-slug-prefix">socmark.id/shop/</span>
                          <input
                            id="onb-store-slug"
                            type="text"
                            className="onb-slug-input"
                            placeholder="studio-audio-nusantara"
                            value={storeSlug}
                            onChange={(e) => {
                              setSlugTouched(true);
                              setStoreSlug(sanitizeSlugInput(e.target.value));
                            }}
                            onBlur={() => setStoreSlug((prev) => slugifyStoreName(prev))}
                          />
                        </div>
                        <span className="onb-hint">
                          Otomatis dibuat dari nama toko, dapat disesuaikan.
                        </span>
                        {merchantErrors.storeSlug && (
                          <span className="onb-field-error">{merchantErrors.storeSlug}</span>
                        )}
                      </div>
                    </div>

                    <div className="onb-grid-2">
                      <div className="onb-field">
                        <label htmlFor="onb-ktp" className="onb-label">
                          Nomor KTP (NIK) <span className="onb-req">*</span>
                        </label>
                        <input
                          id="onb-ktp"
                          type="text"
                          inputMode="numeric"
                          className={`onb-input${merchantErrors.idCardNumber ? " is-invalid" : ""}`}
                          placeholder="16 digit NIK sesuai KTP"
                          value={idCardNumber}
                          onChange={(e) => setIdCardNumber(e.target.value)}
                        />
                        {merchantErrors.idCardNumber && (
                          <span className="onb-field-error">{merchantErrors.idCardNumber}</span>
                        )}
                      </div>

                      <div className="onb-field">
                        <label htmlFor="onb-npwp" className="onb-label">
                          Nomor NPWP <span className="onb-opt">(opsional)</span>
                        </label>
                        <input
                          id="onb-npwp"
                          type="text"
                          className="onb-input"
                          placeholder="Contoh: 09.254.294.3-407.000"
                          value={taxIdNumber}
                          onChange={(e) => setTaxIdNumber(e.target.value)}
                        />
                      </div>
                    </div>
                  </div>

                  {/* 2. Rekening Bank */}
                  <div className="onb-section">
                    <h3 className="onb-section-title">2. Rekening Pencairan Escrow</h3>

                    <div className="onb-grid-3">
                      <div className="onb-field">
                        <label htmlFor="onb-bank-name" className="onb-label">
                          Nama Bank <span className="onb-req">*</span>
                        </label>
                        <select
                          id="onb-bank-name"
                          className={`onb-select${merchantErrors.bankName ? " is-invalid" : ""}`}
                          value={bankName}
                          onChange={(e) => setBankName(e.target.value)}
                        >
                          {INDONESIAN_BANKS.map((bank) => (
                            <option key={bank} value={bank}>
                              {bank}
                            </option>
                          ))}
                        </select>
                        {merchantErrors.bankName && (
                          <span className="onb-field-error">{merchantErrors.bankName}</span>
                        )}
                      </div>

                      <div className="onb-field">
                        <label htmlFor="onb-acc-number" className="onb-label">
                          Nomor Rekening <span className="onb-req">*</span>
                        </label>
                        <input
                          id="onb-acc-number"
                          type="text"
                          inputMode="numeric"
                          className={`onb-input${merchantErrors.accountNumber ? " is-invalid" : ""}`}
                          placeholder="Contoh: 1234567890"
                          value={accountNumber}
                          onChange={(e) => setAccountNumber(e.target.value)}
                        />
                        {merchantErrors.accountNumber && (
                          <span className="onb-field-error">{merchantErrors.accountNumber}</span>
                        )}
                      </div>

                      <div className="onb-field">
                        <label htmlFor="onb-acc-holder" className="onb-label">
                          Nama Pemilik Rekening <span className="onb-req">*</span>
                        </label>
                        <input
                          id="onb-acc-holder"
                          type="text"
                          className={`onb-input${merchantErrors.holderName ? " is-invalid" : ""}`}
                          placeholder="Sesuai buku tabungan"
                          value={holderName}
                          onChange={(e) => setHolderName(e.target.value)}
                        />
                        {merchantErrors.holderName && (
                          <span className="onb-field-error">{merchantErrors.holderName}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 3. Alamat Gudang */}
                  <div className="onb-section">
                    <h3 className="onb-section-title">3. Alamat Gudang / Pengiriman</h3>

                    <div className="onb-field">
                      <label htmlFor="onb-warehouse-addr" className="onb-label">
                        Alamat Lengkap <span className="onb-req">*</span>
                      </label>
                      <textarea
                        id="onb-warehouse-addr"
                        className={`onb-textarea${merchantErrors.warehouseAddress ? " is-invalid" : ""}`}
                        placeholder="Jalan, nomor gedung/rumah, RT/RW, patokan pengiriman"
                        value={warehouseAddress}
                        onChange={(e) => setWarehouseAddress(e.target.value)}
                      />
                      {merchantErrors.warehouseAddress && (
                        <span className="onb-field-error">{merchantErrors.warehouseAddress}</span>
                      )}
                    </div>

                    <div className="onb-grid-2">
                      <div className="onb-field">
                        <label htmlFor="onb-subdistrict" className="onb-label">
                          Kecamatan / Kode Wilayah <span className="onb-req">*</span>
                        </label>
                        <input
                          id="onb-subdistrict"
                          type="text"
                          className={`onb-input${merchantErrors.subDistrictId ? " is-invalid" : ""}`}
                          placeholder="Contoh: Bojongsoang, Kab. Bandung"
                          value={subDistrictId}
                          onChange={(e) => setSubDistrictId(e.target.value)}
                        />
                        {merchantErrors.subDistrictId && (
                          <span className="onb-field-error">{merchantErrors.subDistrictId}</span>
                        )}
                      </div>

                      <div className="onb-field">
                        <label htmlFor="onb-postal" className="onb-label">
                          Kode Pos <span className="onb-req">*</span>
                        </label>
                        <input
                          id="onb-postal"
                          type="text"
                          inputMode="numeric"
                          className={`onb-input${merchantErrors.postalCode ? " is-invalid" : ""}`}
                          placeholder="Contoh: 40287"
                          value={postalCode}
                          onChange={(e) => setPostalCode(e.target.value)}
                        />
                        {merchantErrors.postalCode && (
                          <span className="onb-field-error">{merchantErrors.postalCode}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* 4. Dokumen Verifikasi */}
                  <div className="onb-section">
                    <h3 className="onb-section-title">4. Tautan Dokumen Verifikasi (HTTPS)</h3>

                    <div className="onb-field">
                      <label htmlFor="onb-doc-ktp" className="onb-label">
                        URL Foto / Scan KTP <span className="onb-req">*</span>
                      </label>
                      <input
                        id="onb-doc-ktp"
                        type="url"
                        className={`onb-input${merchantErrors.ktpDocUrl ? " is-invalid" : ""}`}
                        placeholder="https://cdn.contoh.com/dokumen/ktp.jpg"
                        value={ktpDocUrl}
                        onChange={(e) => setKtpDocUrl(e.target.value)}
                      />
                      {merchantErrors.ktpDocUrl && (
                        <span className="onb-field-error">{merchantErrors.ktpDocUrl}</span>
                      )}
                    </div>

                    <div className="onb-grid-2">
                      <div className="onb-field">
                        <label htmlFor="onb-doc-selfie" className="onb-label">
                          URL Selfie dengan KTP <span className="onb-opt">(opsional)</span>
                        </label>
                        <input
                          id="onb-doc-selfie"
                          type="url"
                          className={`onb-input${merchantErrors.selfieDocUrl ? " is-invalid" : ""}`}
                          placeholder="https://cdn.contoh.com/dokumen/selfie-ktp.jpg"
                          value={selfieDocUrl}
                          onChange={(e) => setSelfieDocUrl(e.target.value)}
                        />
                        {merchantErrors.selfieDocUrl && (
                          <span className="onb-field-error">{merchantErrors.selfieDocUrl}</span>
                        )}
                      </div>

                      <div className="onb-field">
                        <label htmlFor="onb-doc-npwp" className="onb-label">
                          URL Dokumen NPWP / SIUP <span className="onb-opt">(opsional)</span>
                        </label>
                        <input
                          id="onb-doc-npwp"
                          type="url"
                          className={`onb-input${merchantErrors.npwpDocUrl ? " is-invalid" : ""}`}
                          placeholder="https://cdn.contoh.com/dokumen/npwp.pdf"
                          value={npwpDocUrl}
                          onChange={(e) => setNpwpDocUrl(e.target.value)}
                        />
                        {merchantErrors.npwpDocUrl && (
                          <span className="onb-field-error">{merchantErrors.npwpDocUrl}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="onb-actions">
                    <Link href="/feed" className="onb-btn-secondary">
                      Batal
                    </Link>
                    <button
                      type="submit"
                      className="onb-btn-primary"
                      disabled={merchantSubmitting}
                    >
                      {merchantSubmitting ? "Mengirim Dokumen..." : "Kirim Pengajuan Merchant KYC"}
                    </button>
                  </div>
                </form>
              </>
            )}
          </section>
        )}
      </main>
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense
      fallback={
        <div className="onb-shell">
          <div className="onb-gate-wrap">
            <div className="onb-gate-card">
              <h1 className="onb-gate-title">Memuat halaman onboarding...</h1>
            </div>
          </div>
        </div>
      }
    >
      <OnboardingContent />
    </Suspense>
  );
}
