import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch
} from 'firebase/firestore';
import {
  computeAccessUntilIso,
  computeChargesBreakdown,
  emailToStaffDocId,
  generateOpaqueToken,
  generateOrderId,
  generateOrderNumber,
  isValidWhatsappNumber,
  maskWhatsapp,
  normalizeWhatsappDigits,
  sanitizeTrackingUrl
} from '../domain/money';
import type {
  AuditEntry,
  BankCreditTx,
  BankTxAnomaly,
  BusinessDivision,
  CreditAnomaly,
  FulfillmentStatus,
  GlobalPaymentSettings,
  LifecycleStatus,
  NotificationEntry,
  PaymentOrder,
  PayMethod,
  ProductCategory,
  ProductCharge,
  ProductItem,
  PublicCheckoutDoc,
  StaffRole,
  StaffUser,
  VerificationEntry
} from '../domain/types';
import { auth, db, handleFirestoreError, OperationType } from './firebase';

const DEFAULT_RESERVATION_MINUTES = 30;
const DEFAULT_COOLDOWN_HOURS = 72;

export class AllSlotsOccupiedError extends Error {
  constructor() {
    super(
      'All 99 unique decimal discount slots for this exact price are currently reserved or cooling down. Please retry later or contact Ayurveez Pay Support.'
    );
    this.name = 'AllSlotsOccupiedError';
  }
}

export function cleanFirestoreData<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null) out[k] = v;
  }
  return out as T;
}

// ---------- Public Catalog & Settings ----------
export async function fetchActiveBusinesses(): Promise<BusinessDivision[]> {
  try {
    const q = query(collection(db, 'businesses'), where('active', '==', true), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as BusinessDivision).sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'businesses');
  }
}

export async function fetchAllBusinessesAdmin(): Promise<BusinessDivision[]> {
  try {
    const q = query(collection(db, 'businesses'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as BusinessDivision).sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'businesses');
  }
}

export async function fetchGlobalSettings(): Promise<GlobalPaymentSettings> {
  try {
    const snap = await getDoc(doc(db, 'settings', 'global'));
    if (snap.exists()) return snap.data() as GlobalPaymentSettings;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'settings/global');
  }
  return {
    centralUpiId: 'thersk@axl',
    centralPayeeName: 'Ayurveez',
    qrImageUrl: '',
    bankAccountName: 'Ayurveez Central Account',
    bankAccountNumber: '',
    bankIfsc: '',
    bankName: '',
    bankBranch: '',
    supportWhatsapp: '918271890090',
    supportEmail: 'ayurveez@gmail.com',
    reservationMinutes: DEFAULT_RESERVATION_MINUTES,
    cooldownHours: DEFAULT_COOLDOWN_HOURS,
    updatedAt: new Date().toISOString()
  };
}

export async function saveGlobalSettings(settings: Omit<GlobalPaymentSettings, 'updatedAt'>): Promise<GlobalPaymentSettings> {
  const actor = requireSignedInAdmin();
  const now = new Date().toISOString();
  const payload: GlobalPaymentSettings = cleanFirestoreData({
    centralUpiId: settings.centralUpiId.trim(),
    centralPayeeName: settings.centralPayeeName.trim(),
    qrImageUrl: settings.qrImageUrl?.trim() || '',
    bankAccountName: settings.bankAccountName?.trim() || '',
    bankAccountNumber: settings.bankAccountNumber?.trim() || '',
    bankIfsc: settings.bankIfsc?.trim().toUpperCase() || '',
    bankName: settings.bankName?.trim() || '',
    bankBranch: settings.bankBranch?.trim() || '',
    supportWhatsapp: normalizeWhatsappDigits(settings.supportWhatsapp) || '918271890090',
    supportEmail: settings.supportEmail.trim() || 'ayurveez@gmail.com',
    reservationMinutes: Math.min(Math.max(Math.round(settings.reservationMinutes || 30), 5), 180),
    cooldownHours: Math.min(Math.max(Math.round(settings.cooldownHours || 72), 1), 720),
    updatedAt: now
  });
  try {
    await setDoc(doc(db, 'settings', 'global'), payload);
    await writeAuditLog({
      entityType: 'settings',
      entityId: 'global',
      action: 'settings.updated',
      detail: `Updated central UPI (${payload.centralUpiId}) and bank transfer instructions.`,
      actorUid: actor.uid,
      actorEmail: actor.email
    });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/global');
  }
}

export async function fetchActiveProducts(): Promise<ProductItem[]> {
  try {
    const q = query(collection(db, 'products'), where('active', '==', true), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ProductItem);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'products');
  }
}

export async function fetchProductById(productId: string): Promise<ProductItem | null> {
  const cleanId = (productId || '').trim();
  if (!cleanId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) return null;
  try {
    const snap = await getDoc(doc(db, 'products', cleanId));
    return snap.exists() ? (snap.data() as ProductItem) : null;
  } catch {
    return null;
  }
}

export async function fetchAllProductsAdmin(): Promise<ProductItem[]> {
  try {
    const q = query(collection(db, 'products'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ProductItem);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'products');
  }
}

function sanitizeLogoUrl(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(val) && val.length <= 300_000) {
    return val;
  }
  if (/^https?:\/\//i.test(val) && val.length <= 2000) {
    return val;
  }
  return '';
}

export async function saveBusinessDivision(input: {
  id?: string;
  name: string;
  tagline?: string;
  description?: string;
  brandColor: string;
  logoInitials: string;
  logoUrl?: string;
  contactEmail?: string;
  contactPhone?: string;
  upiId?: string;
  payeeName?: string;
  qrImageUrl?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  bankName?: string;
  bankBranch?: string;
  webhookUrl?: string;
  catalogUrl?: string;
  allowUpi?: boolean;
  allowBankTransfer?: boolean;
  allowEmi?: boolean;
  allowCod?: boolean;
  isDefault?: boolean;
  active?: boolean;
}): Promise<BusinessDivision> {
  const actor = requireSignedInAdmin();
  const now = new Date().toISOString();
  const slugBase =
    input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'division';
  const id = input.id || `biz_${slugBase.replace(/-/g, '_')}_${generateOpaqueToken(2)}`;
  const ref = doc(db, 'businesses', id);
  try {
    const existingSnap = input.id ? await getDoc(ref) : null;
    const prev = existingSnap?.exists() ? (existingSnap.data() as BusinessDivision) : null;
    const payload: BusinessDivision = cleanFirestoreData({
      id,
      slug: prev ? prev.slug : slugBase,
      name: input.name.trim().slice(0, 80),
      tagline: (input.tagline ?? '').trim().slice(0, 140),
      description: (input.description ?? '').trim().slice(0, 400),
      brandColor: /^#[0-9a-fA-F]{6}$/.test(input.brandColor) ? input.brandColor : '#1E3A8A',
      logoInitials: input.logoInitials.trim().toUpperCase().slice(0, 4) || 'AP',
      logoUrl: input.logoUrl !== undefined ? sanitizeLogoUrl(input.logoUrl) : prev?.logoUrl || '',
      contactEmail: (input.contactEmail ?? '').trim().slice(0, 120) || 'ayurveez@gmail.com',
      contactPhone: (input.contactPhone ?? '').trim().slice(0, 24) || '8271890090',
      upiId: (input.upiId ?? '').trim().slice(0, 100),
      payeeName: (input.payeeName ?? '').trim().slice(0, 80),
      qrImageUrl: (input.qrImageUrl ?? '').trim().slice(0, 600),
      bankAccountName: (input.bankAccountName ?? '').trim().slice(0, 120),
      bankAccountNumber: (input.bankAccountNumber ?? '').trim().slice(0, 40),
      bankIfsc: (input.bankIfsc ?? '').trim().toUpperCase().slice(0, 20),
      bankName: (input.bankName ?? '').trim().slice(0, 100),
      bankBranch: (input.bankBranch ?? '').trim().slice(0, 120),
      webhookUrl: /^https:\/\//i.test((input.webhookUrl ?? '').trim())
        ? (input.webhookUrl ?? '').trim().slice(0, 500)
        : '',
      catalogUrl: /^https:\/\//i.test((input.catalogUrl ?? '').trim())
        ? (input.catalogUrl ?? '').trim().slice(0, 500)
        : '',
      allowUpi: input.allowUpi ?? prev?.allowUpi ?? true,
      allowBankTransfer: input.allowBankTransfer ?? prev?.allowBankTransfer ?? true,
      allowEmi: input.allowEmi ?? prev?.allowEmi ?? false,
      allowCod: input.allowCod ?? prev?.allowCod ?? true,
      isDefault: input.isDefault ?? prev?.isDefault ?? false,
      active: input.active ?? (prev ? prev.active : true),
      createdAt: prev ? prev.createdAt : now,
      updatedAt: now
    });
    await setDoc(ref, payload);
    await writeAuditLog({
      entityType: 'business',
      entityId: id,
      action: prev ? 'business.updated' : 'business.created',
      detail: `${payload.name} (${payload.upiId || 'central UPI'})`,
      actorUid: actor.uid,
      actorEmail: actor.email
    });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `businesses/${id}`);
  }
}

function sanitizeStockQuantity(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n)) return undefined;
  return Math.min(1_000_000, Math.max(0, Math.round(n)));
}

function sanitizeProductImageUrl(raw?: string): string {
  const val = (raw || '').trim();
  if (!val) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(val) && val.length <= 300_000) {
    return val;
  }
  try {
    const parsed = new URL(val);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString().slice(0, 2000);
  } catch {
    return '';
  }
}

function sanitizeIsoDate(raw?: string): string | undefined {
  const val = (raw || '').trim();
  if (!val) return undefined;
  return /^\d{4}-\d{2}-\d{2}$/.test(val) ? val : undefined;
}

export async function saveProductItem(input: {
  id?: string;
  businessId: string;
  externalId?: string;
  name: string;
  description?: string;
  imageUrl?: string;
  category: ProductCategory;
  originalAmountPaise: number;
  baseAmountPaise?: number;
  charges?: Array<{ label: string; type: 'fixed' | 'percent'; value: number }>;
  stockQuantity?: number | null;
  manufacturingDate?: string;
  expiryDate?: string;
  durationMonths?: number;
  allowUpi?: boolean;
  allowBankTransfer?: boolean;
  allowCod: boolean;
  allowEmi?: boolean;
  emiInstallments?: 2 | 3;
  active?: boolean;
}): Promise<ProductItem> {
  const actor = requireSignedInAdmin();
  const now = new Date().toISOString();
  const id = input.id || `prod_${generateOpaqueToken(6)}`;
  const ref = doc(db, 'products', id);
  // Enforce: COD is ONLY allowed for physical products; EMI is ONLY allowed for non-physical items
  const safeAllowCod = input.category === 'physical' ? Boolean(input.allowCod) : false;
  const safeAllowEmi = input.category === 'physical' ? false : Boolean(input.allowEmi);
  const safeEmiInstallments: 2 | 3 = input.emiInstallments === 2 ? 2 : 3;
  const safeDurationMonths =
    input.durationMonths && Number.isFinite(input.durationMonths) && input.durationMonths >= 1
      ? Math.min(60, Math.round(input.durationMonths))
      : undefined;

  const basePaise = Math.round(
    input.baseAmountPaise !== undefined ? input.baseAmountPaise : input.originalAmountPaise
  );
  const chargeCalc =
    Array.isArray(input.charges) && input.charges.length > 0
      ? computeChargesBreakdown(basePaise, input.charges)
      : null;
  const finalAmountPaise = chargeCalc ? chargeCalc.finalAmountPaise : Math.round(input.originalAmountPaise);
  const safeStock = sanitizeStockQuantity(input.stockQuantity);
  const safeMfg = input.category === 'physical' ? sanitizeIsoDate(input.manufacturingDate) : undefined;
  const safeExp = input.category === 'physical' ? sanitizeIsoDate(input.expiryDate) : undefined;

  try {
    const existingSnap = input.id ? await getDoc(ref) : null;
    const prev = existingSnap?.exists() ? (existingSnap.data() as ProductItem) : null;
    const safeImage =
      input.imageUrl !== undefined
        ? sanitizeProductImageUrl(input.imageUrl) || undefined
        : prev?.imageUrl || undefined;
    const payload: ProductItem = cleanFirestoreData({
      id,
      businessId: input.businessId,
      externalId: (input.externalId ?? prev?.externalId ?? '').trim().slice(0, 100) || undefined,
      name: input.name.trim().slice(0, 120),
      description: (input.description?.trim() || '').slice(0, 400),
      imageUrl: safeImage,
      category: input.category,
      originalAmountPaise: finalAmountPaise,
      baseAmountPaise: chargeCalc && chargeCalc.totalChargesPaise > 0 ? basePaise : undefined,
      totalChargesPaise: chargeCalc && chargeCalc.totalChargesPaise > 0 ? chargeCalc.totalChargesPaise : undefined,
      charges: chargeCalc && chargeCalc.charges.length > 0 ? chargeCalc.charges : undefined,
      stockQuantity: safeStock,
      manufacturingDate: safeMfg,
      expiryDate: safeExp,
      durationMonths: safeDurationMonths,
      allowUpi: input.allowUpi ?? prev?.allowUpi ?? true,
      allowBankTransfer: input.allowBankTransfer ?? prev?.allowBankTransfer ?? true,
      allowCod: safeAllowCod,
      allowEmi: safeAllowEmi,
      emiInstallments: safeAllowEmi ? safeEmiInstallments : undefined,
      active: input.active ?? true,
      createdAt: prev ? prev.createdAt : now,
      updatedAt: now
    });
    await setDoc(ref, payload);
    await writeAuditLog({
      entityType: 'product',
      entityId: id,
      action: prev ? 'product.updated' : 'product.created',
      detail: `${payload.name} · ${payload.category} · ₹${(finalAmountPaise / 100).toFixed(2)} · Stock ${safeStock === undefined ? 'unlimited' : safeStock} · COD ${safeAllowCod ? 'on' : 'off'} · EMI ${safeAllowEmi ? `${safeEmiInstallments}x` : 'off'}`,
      actorUid: actor.uid,
      actorEmail: actor.email
    });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `products/${id}`);
  }
}

export async function updateProductStock(
  product: ProductItem,
  nextStock: number | null
): Promise<ProductItem> {
  const actor = requireSignedInAdmin();
  const now = new Date().toISOString();
  const safeStock = sanitizeStockQuantity(nextStock);
  const { stockQuantity: _ignored, ...rest } = product;
  const payload: ProductItem = cleanFirestoreData({
    ...rest,
    stockQuantity: safeStock,
    updatedAt: now
  });
  try {
    await setDoc(doc(db, 'products', product.id), payload);
    await writeAuditLog({
      entityType: 'product',
      entityId: product.id,
      action: 'product.stock_updated',
      detail: `Updated stock for "${product.name}" to ${safeStock === undefined ? 'unlimited' : safeStock}.`,
      actorUid: actor.uid,
      actorEmail: actor.email
    });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `products/${product.id}`);
  }
}

export async function toggleProductActive(
  product: ProductItem,
  nextActive: boolean
): Promise<ProductItem> {
  const actor = requireSignedInAdmin();
  const now = new Date().toISOString();
  const payload: ProductItem = cleanFirestoreData({
    ...product,
    active: nextActive,
    updatedAt: now
  });
  try {
    await setDoc(doc(db, 'products', product.id), payload);
    await writeAuditLog({
      entityType: 'product',
      entityId: product.id,
      action: nextActive ? 'product.shown' : 'product.hidden',
      detail: `${nextActive ? 'Made visible' : 'Hidden'} catalog item "${product.name}".`,
      actorUid: actor.uid,
      actorEmail: actor.email
    });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `products/${product.id}`);
  }
}

export interface SyncedCatalogItem {
  externalId: string;
  name: string;
  description?: string;
  imageUrl?: string;
  category: ProductCategory;
  originalAmountPaise: number;
  baseAmountPaise?: number;
  totalChargesPaise?: number;
  charges?: ProductCharge[];
  stockQuantity?: number;
  manufacturingDate?: string;
  expiryDate?: string;
  durationMonths?: number;
  allowUpi?: boolean;
  allowBankTransfer?: boolean;
  allowCod?: boolean;
  allowEmi?: boolean;
  emiInstallments?: 2 | 3;
  active?: boolean;
}

export async function upsertSyncedProducts(
  business: BusinessDivision,
  items: SyncedCatalogItem[]
): Promise<{ created: number; updated: number; total: number }> {
  const actor = requireSignedInAdmin();
  const now = new Date().toISOString();
  const safeBiz = business.slug.replace(/[^a-zA-Z0-9]/g, '_').slice(0, 32) || 'merchant';
  let created = 0;
  let updated = 0;

  try {
    const existingSnap = await getDocs(
      query(collection(db, 'products'), where('businessId', '==', business.id), limit(250))
    );
    const existingById = new Map<string, ProductItem>();
    for (const d of existingSnap.docs) {
      existingById.set(d.id, d.data() as ProductItem);
    }

    const batch = writeBatch(db);
    let processed = 0;
    for (const item of items.slice(0, 100)) {
      const extKey = item.externalId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 72);
      if (!extKey || !item.name.trim()) continue;
      const docId = `ext_${safeBiz}_${extKey}`.slice(0, 118);
      const prev = existingById.get(docId);
      const safeAllowCod = item.category === 'physical' ? Boolean(item.allowCod) : false;
      const safeAllowEmi = item.category === 'physical' ? false : Boolean(item.allowEmi);
      const safeEmiInstallments: 2 | 3 = item.emiInstallments === 2 ? 2 : 3;
      const safeDuration =
        item.durationMonths && Number.isFinite(item.durationMonths) && item.durationMonths >= 1
          ? Math.min(60, Math.round(item.durationMonths))
          : undefined;
      const safeBase = Math.min(
        50_000_000,
        Math.max(100, Math.round(item.baseAmountPaise ?? item.originalAmountPaise))
      );
      const chargeCalc =
        Array.isArray(item.charges) && item.charges.length > 0
          ? computeChargesBreakdown(safeBase, item.charges)
          : null;
      const safePaise = chargeCalc
        ? chargeCalc.finalAmountPaise
        : Math.min(50_000_000, Math.max(100, Math.round(item.originalAmountPaise)));
      const safeStock = sanitizeStockQuantity(item.stockQuantity);

      const safeImage =
        item.imageUrl !== undefined
          ? sanitizeProductImageUrl(item.imageUrl) || undefined
          : prev?.imageUrl || undefined;
      const safeMfg = item.category === 'physical' ? sanitizeIsoDate(item.manufacturingDate) : undefined;
      const safeExp = item.category === 'physical' ? sanitizeIsoDate(item.expiryDate) : undefined;

      const payload: ProductItem = cleanFirestoreData({
        id: docId,
        businessId: business.id,
        externalId: item.externalId.slice(0, 100),
        name: item.name.trim().slice(0, 120),
        description: (item.description || '').trim().slice(0, 400),
        imageUrl: safeImage,
        category: item.category,
        originalAmountPaise: safePaise,
        baseAmountPaise: chargeCalc && chargeCalc.totalChargesPaise > 0 ? safeBase : undefined,
        totalChargesPaise: chargeCalc && chargeCalc.totalChargesPaise > 0 ? chargeCalc.totalChargesPaise : undefined,
        charges: chargeCalc && chargeCalc.charges.length > 0 ? chargeCalc.charges : undefined,
        stockQuantity: safeStock,
        manufacturingDate: safeMfg,
        expiryDate: safeExp,
        durationMonths: safeDuration,
        allowUpi: item.allowUpi ?? prev?.allowUpi ?? true,
        allowBankTransfer: item.allowBankTransfer ?? prev?.allowBankTransfer ?? true,
        allowCod: safeAllowCod,
        allowEmi: safeAllowEmi,
        emiInstallments: safeAllowEmi ? safeEmiInstallments : undefined,
        active: item.active !== false,
        createdAt: prev ? prev.createdAt : now,
        updatedAt: now
      });
      batch.set(doc(db, 'products', docId), payload);
      if (prev) updated++;
      else created++;
      processed++;
    }

    if (processed > 0) {
      await batch.commit();
      await writeAuditLog({
        entityType: 'catalog_sync',
        entityId: business.id,
        action: 'catalog.synced',
        detail: `Synced ${processed} item(s) from ${business.name} (${created} new, ${updated} updated).`,
        actorUid: actor.uid,
        actorEmail: actor.email
      });
    }
    return { created, updated, total: processed };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'products');
  }
}

export async function deleteProductItem(product: ProductItem): Promise<void> {
  const actor = requireSignedInAdmin();
  try {
    await deleteDoc(doc(db, 'products', product.id));
    await writeAuditLog({
      entityType: 'product',
      entityId: product.id,
      action: 'product.deleted',
      detail: `Deleted catalog item "${product.name}" (${product.id}).`,
      actorUid: actor.uid,
      actorEmail: actor.email
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `products/${product.id}`);
  }
}

/**
 * Explicitly seeds the 3 core Ayurveez divisions, central UPI/support settings,
 * and starter catalog items (physical product with COD vs consultation without COD).
 * Guarded by explicit admin button click — never runs automatically on mount.
 */
export async function seedInitialWorkspace(): Promise<void> {
  const actor = requireSignedInAdmin();
  const now = new Date().toISOString();

  const divisions: BusinessDivision[] = [
    {
      id: 'biz_ayurveez_bams',
      slug: 'ayurveez-bams',
      name: 'Ayurveez BAMS',
      tagline: 'Academic & BAMS Learning Division',
      description: 'BAMS study resources, courses, test series, and academic mentorship.',
      brandColor: '#1E3A8A',
      logoInitials: 'AB',
      contactEmail: 'ayurveez@gmail.com',
      contactPhone: '8271890090',
      isDefault: true,
      active: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'biz_ayurveez_healthcare',
      slug: 'ayurveez-healthcare',
      name: 'Ayurveez Healthcare',
      tagline: 'Clinical Consultations & Wellness',
      description: 'Ayurvedic physician consultations, treatment plans, and physical formulations.',
      brandColor: '#0F766E',
      logoInitials: 'AH',
      contactEmail: 'ayurveez@gmail.com',
      contactPhone: '8271890090',
      isDefault: false,
      active: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'biz_ayurveez_connect',
      slug: 'ayurveez-connect',
      name: 'Ayurveez Connect',
      tagline: 'Community, Events & Partnerships',
      description: 'Practitioner network, workshops, memberships, and partner services.',
      brandColor: '#4338CA',
      logoInitials: 'AC',
      contactEmail: 'ayurveez@gmail.com',
      contactPhone: '8271890090',
      isDefault: false,
      active: true,
      createdAt: now,
      updatedAt: now
    }
  ];

  const products: ProductItem[] = [
    {
      id: 'prod_bams_notes',
      businessId: 'biz_ayurveez_bams',
      name: 'BAMS Complete Study Pass',
      description: 'Digital revision notes, question banks, and mock test series.',
      category: 'service',
      originalAmountPaise: 49900,
      allowCod: false,
      active: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'prod_health_consult',
      businessId: 'biz_ayurveez_healthcare',
      name: 'Ayurvedic Doctor Consultation',
      description: 'One-on-one online clinical consultation and personalised plan (online payment only).',
      category: 'consultation',
      originalAmountPaise: 29900,
      allowCod: false,
      active: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'prod_herbal_kit',
      businessId: 'biz_ayurveez_healthcare',
      name: 'Triphala Wellness Care Pack',
      description: 'Dispatched physical Ayurvedic formulation kit. COD eligible.',
      category: 'physical',
      originalAmountPaise: 79900,
      allowCod: true,
      active: true,
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'prod_connect_workshop',
      businessId: 'biz_ayurveez_connect',
      name: 'Practitioner Workshop Seat',
      description: 'Live interactive clinical training session.',
      category: 'service',
      originalAmountPaise: 99900,
      allowCod: false,
      active: true,
      createdAt: now,
      updatedAt: now
    }
  ];

  try {
    const coreBatch = writeBatch(db);
    for (const d of divisions) {
      coreBatch.set(doc(db, 'businesses', d.id), d, { merge: true });
    }
    coreBatch.set(
      doc(db, 'settings', 'global'),
      {
        centralUpiId: 'thersk@axl',
        centralPayeeName: 'Ayurveez',
        qrImageUrl: '',
        bankAccountName: 'Ayurveez Central Account',
        bankAccountNumber: '',
        bankIfsc: '',
        bankName: '',
        bankBranch: '',
        supportWhatsapp: '918271890090',
        supportEmail: 'ayurveez@gmail.com',
        reservationMinutes: 30,
        cooldownHours: 72,
        updatedAt: now
      } satisfies GlobalPaymentSettings,
      { merge: true }
    );
    await coreBatch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'businesses/settings');
  }

  try {
    const productBatch = writeBatch(db);
    for (const p of products) {
      productBatch.set(doc(db, 'products', p.id), p, { merge: true });
    }
    await productBatch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'products');
  }

  await writeAuditLog({
    entityType: 'workspace',
    entityId: 'bootstrap',
    action: 'workspace.seeded',
    detail: 'Initialized Ayurveez BAMS, Ayurveez Healthcare, Ayurveez Connect divisions and starter catalog.',
    actorUid: actor.uid,
    actorEmail: actor.email
  });
}

// ---------- Staff & RBAC (Gmail-keyed, legacy UID fallback) ----------
export async function ensureBootstrappedSuperAdminProfile(): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !user.email) return;
  const emailLower = user.email.trim().toLowerCase();
  if (emailLower !== 'ayurveez@gmail.com') return;
  const docId = emailToStaffDocId(emailLower);
  const ref = doc(db, 'users', docId);
  try {
    const snap = await getDoc(ref);
    const now = new Date().toISOString();
    if (!snap.exists()) {
      await setDoc(
        ref,
        cleanFirestoreData({
          id: docId,
          uid: user.uid,
          email: emailLower,
          displayName: user.displayName || 'Ayurveez Super Admin',
          role: 'super_admin' as StaffRole,
          businessIds: [],
          active: true,
          createdAt: now,
          updatedAt: now
        })
      );
      return;
    }
    const existing = snap.data() as StaffUser;
    if (existing.role !== 'super_admin' || !existing.active) {
      await setDoc(
        ref,
        cleanFirestoreData({
          id: docId,
          uid: user.uid,
          email: emailLower,
          displayName: existing.displayName || user.displayName || 'Ayurveez Super Admin',
          role: 'super_admin' as StaffRole,
          businessIds: existing.businessIds || [],
          active: true,
          createdAt: existing.createdAt || now,
          updatedAt: now
        })
      );
    }
  } catch (err) {
    console.warn('Could not sync super_admin profile doc:', err);
  }
}

export interface StaffProfile {
  role: StaffRole;
  businessIds: string[];
}

function normalizeStaffRole(raw: unknown): StaffRole | null {
  if (raw === 'super_admin' || raw === 'finance_admin' || raw === 'read_only') {
    return raw;
  }
  return null;
}

function normalizeBusinessIds(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((v): v is string => typeof v === 'string' && v.trim().length > 0 && v !== '*');
}

export async function fetchCurrentStaffProfile(): Promise<StaffProfile | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || !user.email) return null;
  const emailLower = user.email.trim().toLowerCase();
  if (emailLower === 'ayurveez@gmail.com') {
    await ensureBootstrappedSuperAdminProfile();
    return { role: 'super_admin', businessIds: [] };
  }
  try {
    const emailSnap = await getDoc(doc(db, 'users', emailToStaffDocId(emailLower)));
    if (emailSnap.exists()) {
      const data = emailSnap.data() as StaffUser;
      const role = data.active ? normalizeStaffRole(data.role) : null;
      return role ? { role, businessIds: normalizeBusinessIds(data.businessIds) } : null;
    }
  } catch {
    // Try legacy UID lookup below
  }
  try {
    const uidSnap = await getDoc(doc(db, 'users', user.uid));
    if (!uidSnap.exists()) return null;
    const data = uidSnap.data() as StaffUser;
    const role = data.active ? normalizeStaffRole(data.role) : null;
    return role ? { role, businessIds: normalizeBusinessIds(data.businessIds) } : null;
  } catch {
    return null;
  }
}

export async function fetchCurrentStaffRole(): Promise<StaffRole | null> {
  const profile = await fetchCurrentStaffProfile();
  return profile ? profile.role : null;
}

export async function fetchStaffUsers(): Promise<StaffUser[]> {
  try {
    const q = query(collection(db, 'users'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as StaffUser)
    }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function saveStaffUser(input: {
  id?: string;
  uid?: string;
  email: string;
  displayName?: string;
  role: StaffRole;
  businessIds?: string[];
  active: boolean;
}): Promise<StaffUser> {
  const actor = requireSignedInAdmin();
  const cleanEmail = input.email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Enter a valid Gmail / Google email address.');
  }
  const now = new Date().toISOString();
  const docId = input.id || emailToStaffDocId(cleanEmail);
  const ref = doc(db, 'users', docId);
  try {
    const existingSnap = await getDoc(ref);
    const prev = existingSnap.exists() ? (existingSnap.data() as StaffUser) : null;
    const nextBusinessIds =
      input.role === 'super_admin'
        ? []
        : input.businessIds !== undefined
          ? normalizeBusinessIds(input.businessIds)
          : normalizeBusinessIds(prev?.businessIds);
    const payload: StaffUser = cleanFirestoreData({
      id: docId,
      uid: input.uid || prev?.uid,
      email: cleanEmail,
      displayName: input.displayName?.trim().slice(0, 100) || '',
      role: input.role,
      businessIds: nextBusinessIds,
      active: input.active,
      createdAt: prev ? prev.createdAt : now,
      updatedAt: now
    });
    await setDoc(ref, payload);
    await writeAuditLog({
      entityType: 'user',
      entityId: docId,
      action: prev ? 'staff.updated' : 'staff.added',
      detail: `${payload.email} -> ${payload.role} (${nextBusinessIds.length === 0 ? 'all merchants' : nextBusinessIds.join(', ')})`,
      actorUid: actor.uid,
      actorEmail: actor.email
    });
    return payload;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `users/${docId}`);
  }
}

export async function deleteStaffUser(docId: string, email: string): Promise<void> {
  const actor = requireSignedInAdmin();
  const cleanEmail = email.trim().toLowerCase();
  if (cleanEmail === 'ayurveez@gmail.com') {
    throw new Error('The primary Super Admin account cannot be removed.');
  }
  if (cleanEmail === actor.email.toLowerCase()) {
    throw new Error('You cannot delete your own active admin account.');
  }
  try {
    await deleteDoc(doc(db, 'users', docId));
    await writeAuditLog({
      entityType: 'user',
      entityId: docId,
      action: 'staff.deleted',
      detail: `Removed authorized staff member ${cleanEmail}`,
      actorUid: actor.uid,
      actorEmail: actor.email
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${docId}`);
  }
}

// ---------- Smart Decimal Matching Order Creation (Atomic Firestore Transaction) ----------
export interface DeliveryAddressInput {
  shippingName: string;
  shippingPhone: string;
  shippingAddressLine: string;
  shippingLandmark?: string;
  shippingPincode: string;
  shippingCity: string;
  shippingState: string;
}

export interface CreateCheckoutInput {
  business: BusinessDivision;
  productId?: string;
  productName: string;
  productCategory: ProductCategory;
  originalAmountPaise: number;
  baseAmountPaise?: number;
  totalChargesPaise?: number;
  chargesSummary?: string;
  allowCod: boolean;
  paymentMethod: PayMethod;
  customerName: string;
  customerWhatsapp: string;
  customerEmail?: string;
  deliveryAddress?: DeliveryAddressInput;
  expectedDelivery?: string;
  isEmi?: boolean;
  emiInstallmentNumber?: number;
  emiTotalInstallments?: 2 | 3;
  emiDurationMonths?: number;
  emiAccessMonths?: number;
  emiTotalAmountPaise?: number;
}

export async function createSmartDecimalOrder(
  input: CreateCheckoutInput
): Promise<{ order: PaymentOrder; publicCheckout: PublicCheckoutDoc; accessToken: string }> {
  if (!isValidWhatsappNumber(input.customerWhatsapp)) {
    throw new Error('Enter a valid 10–15 digit WhatsApp number for payment updates.');
  }
  const cleanName = input.customerName.trim();
  if (cleanName.length < 2) {
    throw new Error('Enter the customer full name.');
  }
  const cleanWhatsapp = normalizeWhatsappDigits(input.customerWhatsapp);
  const cleanEmail = input.customerEmail?.trim() || '';
  if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Enter a valid email address or leave email blank.');
  }

  // Enforce COD strictly for physical products
  const safeAllowCod = input.productCategory === 'physical' && input.allowCod;
  if (input.paymentMethod === 'COD' && !safeAllowCod) {
    throw new Error('Cash on Delivery is available only for eligible physical products.');
  }

  const settings = await fetchGlobalSettings();
  const reservationMs = Math.round(Number(settings.reservationMinutes || DEFAULT_RESERVATION_MINUTES) * 60_000);
  const cooldownMs = Math.round(Number(settings.cooldownHours || DEFAULT_COOLDOWN_HOURS) * 3600_000);
  const originalPaise = Math.round(input.originalAmountPaise);
  if (!Number.isSafeInteger(originalPaise) || originalPaise < 100 || originalPaise > 50_000_000) {
    throw new Error('Amount must be between ₹1.00 and ₹5,00,000.00.');
  }

  const safeBasePaise =
    input.totalChargesPaise &&
    Math.round(input.totalChargesPaise) > 0 &&
    input.baseAmountPaise &&
    Math.round(input.baseAmountPaise) >= 100
      ? Math.round(input.baseAmountPaise)
      : undefined;
  const safeChargesPaise =
    safeBasePaise !== undefined && input.totalChargesPaise
      ? Math.round(input.totalChargesPaise)
      : undefined;
  const safeChargesSummary =
    safeChargesPaise !== undefined && input.chargesSummary
      ? input.chargesSummary.trim().slice(0, 300)
      : undefined;

  const orderId = generateOrderId();
  const orderNumber = generateOrderNumber();
  const accessToken = generateOpaqueToken(24);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAtMs = Math.round(nowMs + reservationMs);
  const cooldownUntilMs = Math.round(expiresAtMs + cooldownMs);
  const cleanBusinessName = input.business.name.trim().slice(0, 100);
  const cleanProductId = input.productId ? input.productId.trim().slice(0, 120) : undefined;
  const cleanBrandColor = (input.business.brandColor || '#0F5132').slice(0, 16);
  const expectedDelivery =
    input.productCategory === 'physical'
      ? (input.expectedDelivery?.trim() || '5–7 business days').slice(0, 60)
      : undefined;

  const addr = input.deliveryAddress;
  const cleanShippingName = addr?.shippingName?.trim().slice(0, 120);
  const cleanShippingPhone = addr?.shippingPhone ? normalizeWhatsappDigits(addr.shippingPhone).slice(0, 20) : undefined;
  const cleanShippingAddressLine = addr?.shippingAddressLine?.trim().slice(0, 400);
  const cleanShippingLandmark = addr?.shippingLandmark?.trim().slice(0, 160);
  const cleanShippingPincode = addr?.shippingPincode?.replace(/\D/g, '').slice(0, 10);
  const cleanShippingCity = addr?.shippingCity?.trim().slice(0, 80);
  const cleanShippingState = addr?.shippingState?.trim().slice(0, 80);

  if (input.paymentMethod === 'COD') {
    const order: PaymentOrder = cleanFirestoreData({
      id: orderId,
      orderNumber,
      accessToken,
      businessId: input.business.id,
      businessName: cleanBusinessName,
      productId: cleanProductId,
      productName: input.productName.trim().slice(0, 140),
      productCategory: input.productCategory,
      paymentMethod: 'COD' as PayMethod,
      originalAmountPaise: originalPaise,
      discountPaise: 0,
      payableAmountPaise: originalPaise,
      baseAmountPaise: safeBasePaise,
      totalChargesPaise: safeChargesPaise,
      chargesSummary: safeChargesSummary,
      currency: 'INR' as const,
      customerName: cleanName.slice(0, 120),
      customerWhatsapp: cleanWhatsapp.slice(0, 20),
      customerEmail: cleanEmail.slice(0, 160),
      status: 'PAYMENT_VERIFICATION_PENDING' as LifecycleStatus,
      expiresAtMs,
      cooldownUntilMs,
      submittedAt: nowIso,
      creditAnomaly: 'none' as CreditAnomaly,
      emailStatus: 'none' as const,
      shippingName: cleanShippingName || cleanName.slice(0, 120),
      shippingPhone: cleanShippingPhone || cleanWhatsapp.slice(0, 20),
      shippingAddressLine: cleanShippingAddressLine,
      shippingLandmark: cleanShippingLandmark || undefined,
      shippingPincode: cleanShippingPincode,
      shippingCity: cleanShippingCity,
      shippingState: cleanShippingState,
      expectedDelivery,
      fulfillmentStatus: 'PLACED' as FulfillmentStatus,
      createdAt: nowIso,
      updatedAt: nowIso
    });

    // Only store non-PII delivery summary on unauthenticated public_checkouts
    const publicCheckout: PublicCheckoutDoc = cleanFirestoreData({
      orderId,
      orderNumber,
      businessId: input.business.id,
      businessName: cleanBusinessName,
      brandColor: cleanBrandColor,
      productName: order.productName,
      productCategory: order.productCategory,
      allowCod: true,
      paymentMethod: 'COD' as PayMethod,
      originalAmountPaise: originalPaise,
      discountPaise: 0,
      payableAmountPaise: originalPaise,
      baseAmountPaise: safeBasePaise,
      totalChargesPaise: safeChargesPaise,
      chargesSummary: safeChargesSummary,
      customerName: order.customerName,
      customerWhatsappMasked: maskWhatsapp(cleanWhatsapp),
      status: 'PAYMENT_VERIFICATION_PENDING' as LifecycleStatus,
      expiresAtMs,
      submittedAt: nowIso,
      shippingCity: cleanShippingCity,
      shippingState: cleanShippingState,
      shippingPincode: cleanShippingPincode,
      expectedDelivery,
      fulfillmentStatus: 'PLACED' as FulfillmentStatus,
      createdAt: nowIso,
      updatedAt: nowIso
    });

    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'orders', orderId), order);
      batch.set(doc(db, 'public_checkouts', accessToken), publicCheckout);
      await batch.commit();
      void logPaymentAttemptEvent({
        orderId,
        accessToken,
        method: 'COD',
        event: 'cod_order_placed',
        note: `COD order placed${cleanShippingPincode ? ` (PIN ${cleanShippingPincode})` : ''}`.slice(0, 300)
      });
      return { order, publicCheckout, accessToken };
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `orders/${orderId} (COD batch)`);
    }
  }

  // Shuffle 1..99 paise discount slots randomly; ALWAYS subtract (never add!)
  const candidates = Array.from({ length: 99 }, (_, i) => i + 1);
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
  }

  // Try reserving unique integer-paise payable amount atomically across ALL divisions
  for (const discountPaise of candidates) {
    const payablePaise = originalPaise - discountPaise;
    if (payablePaise < 1) continue;
    const amountKey = String(payablePaise);
    const resRef = doc(db, 'amount_reservations', amountKey);

    try {
      const won = await runTransaction(db, async (tx) => {
        const resSnap = await tx.get(resRef);
        if (resSnap.exists()) {
          const data = resSnap.data();
          // NEVER reuse while verification is pending!
          if (data.status === 'PENDING_VERIFICATION') return null;
          // Enforce 72-hour post-expiry cooldown before reuse
          if (nowMs < Number(data.cooldownUntilMs || 0)) return null;
        }

        const isPhysical = input.productCategory === 'physical';
        const order: PaymentOrder = cleanFirestoreData({
          id: orderId,
          orderNumber,
          accessToken,
          businessId: input.business.id,
          businessName: cleanBusinessName,
          productId: cleanProductId,
          productName: input.productName.trim().slice(0, 140),
          productCategory: input.productCategory,
          paymentMethod: input.paymentMethod,
          originalAmountPaise: originalPaise,
          discountPaise,
          payableAmountPaise: payablePaise,
          baseAmountPaise: safeBasePaise,
          totalChargesPaise: safeChargesPaise,
          chargesSummary: safeChargesSummary,
          currency: 'INR' as const,
          customerName: cleanName.slice(0, 120),
          customerWhatsapp: cleanWhatsapp.slice(0, 20),
          customerEmail: cleanEmail.slice(0, 160),
          status: 'PAYMENT_PENDING' as LifecycleStatus,
          expiresAtMs,
          cooldownUntilMs,
          creditAnomaly: 'none' as CreditAnomaly,
          emailStatus: 'none' as const,
          isEmi: input.isEmi ? true : undefined,
          emiInstallmentNumber: input.isEmi ? input.emiInstallmentNumber : undefined,
          emiTotalInstallments: input.isEmi ? input.emiTotalInstallments : undefined,
          emiDurationMonths: input.isEmi ? input.emiDurationMonths : undefined,
          emiAccessMonths: input.isEmi ? input.emiAccessMonths : undefined,
          emiTotalAmountPaise: input.isEmi ? input.emiTotalAmountPaise : undefined,
          shippingName: isPhysical ? cleanShippingName || cleanName.slice(0, 120) : undefined,
          shippingPhone: isPhysical ? cleanShippingPhone || cleanWhatsapp.slice(0, 20) : undefined,
          shippingAddressLine: isPhysical ? cleanShippingAddressLine : undefined,
          shippingLandmark: isPhysical && cleanShippingLandmark ? cleanShippingLandmark : undefined,
          shippingPincode: isPhysical ? cleanShippingPincode : undefined,
          shippingCity: isPhysical ? cleanShippingCity : undefined,
          shippingState: isPhysical ? cleanShippingState : undefined,
          expectedDelivery: isPhysical ? expectedDelivery : undefined,
          fulfillmentStatus: isPhysical ? ('PLACED' as FulfillmentStatus) : undefined,
          createdAt: nowIso,
          updatedAt: nowIso
        });

        // Only store non-PII delivery summary on unauthenticated public_checkouts
        const publicCheckout: PublicCheckoutDoc = cleanFirestoreData({
          orderId,
          orderNumber,
          businessId: input.business.id,
          businessName: cleanBusinessName,
          brandColor: cleanBrandColor,
          productName: order.productName,
          productCategory: order.productCategory,
          allowCod: safeAllowCod,
          paymentMethod: input.paymentMethod,
          originalAmountPaise: originalPaise,
          discountPaise,
          payableAmountPaise: payablePaise,
          baseAmountPaise: order.baseAmountPaise,
          totalChargesPaise: order.totalChargesPaise,
          chargesSummary: order.chargesSummary,
          customerName: order.customerName,
          customerWhatsappMasked: maskWhatsapp(cleanWhatsapp),
          status: 'PAYMENT_PENDING' as LifecycleStatus,
          expiresAtMs,
          isEmi: input.isEmi ? true : undefined,
          emiInstallmentNumber: input.isEmi ? input.emiInstallmentNumber : undefined,
          emiTotalInstallments: input.isEmi ? input.emiTotalInstallments : undefined,
          emiDurationMonths: input.isEmi ? input.emiDurationMonths : undefined,
          emiAccessMonths: input.isEmi ? input.emiAccessMonths : undefined,
          emiTotalAmountPaise: input.isEmi ? input.emiTotalAmountPaise : undefined,
          shippingCity: isPhysical ? cleanShippingCity : undefined,
          shippingState: isPhysical ? cleanShippingState : undefined,
          shippingPincode: isPhysical ? cleanShippingPincode : undefined,
          expectedDelivery: isPhysical ? expectedDelivery : undefined,
          fulfillmentStatus: isPhysical ? ('PLACED' as FulfillmentStatus) : undefined,
          createdAt: nowIso,
          updatedAt: nowIso
        });

        tx.set(resRef, {
          payableAmountPaise: payablePaise,
          originalAmountPaise: originalPaise,
          discountPaise,
          orderId,
          orderNumber,
          businessId: input.business.id,
          status: 'RESERVED',
          reservedUntilMs: expiresAtMs,
          cooldownUntilMs,
          createdAt: nowIso,
          updatedAt: nowIso
        });
        tx.set(doc(db, 'orders', orderId), order);
        tx.set(doc(db, 'public_checkouts', accessToken), publicCheckout);
        return { order, publicCheckout };
      });

      if (won) {
        return { ...won, accessToken };
      }
    } catch (err) {
      // On contention or rule rejection for an occupied slot, try next candidate unless fatal auth/config issue
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('offline') || msg.includes('businesses')) {
        handleFirestoreError(err, OperationType.WRITE, `amount_reservations/${amountKey}`);
      }
    }
  }

  throw new AllSlotsOccupiedError();
}

export async function fetchPublicCheckout(accessToken: string): Promise<PublicCheckoutDoc | null> {
  if (!accessToken || accessToken.length < 24) return null;
  try {
    const snap = await getDoc(doc(db, 'public_checkouts', accessToken));
    return snap.exists() ? (snap.data() as PublicCheckoutDoc) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `public_checkouts/${accessToken}`);
  }
}

export async function submitCustomerPaymentPending(input: {
  accessToken: string;
  orderId: string;
  payableAmountPaise: number;
  method: PayMethod;
  customerUtr?: string;
  customerName?: string;
  customerWhatsapp?: string;
  customerEmail?: string;
}): Promise<PublicCheckoutDoc> {
  const nowIso = new Date().toISOString();
  const cleanUtr = (input.customerUtr || '').trim().replace(/\s+/g, '').toUpperCase().slice(0, 40);
  const cleanName = input.customerName?.trim().slice(0, 120);
  const cleanWhatsapp = input.customerWhatsapp ? normalizeWhatsappDigits(input.customerWhatsapp) : undefined;
  const cleanEmail = input.customerEmail !== undefined ? input.customerEmail.trim().slice(0, 160) : undefined;

  const resRef = doc(db, 'amount_reservations', String(input.payableAmountPaise));
  const orderRef = doc(db, 'orders', input.orderId);
  const pubRef = doc(db, 'public_checkouts', input.accessToken);
  const attemptRef = doc(db, 'payment_attempts', `att_${generateOpaqueToken(8)}`);

  try {
    const resSnap = input.method !== 'COD' ? await getDoc(resRef) : null;
    const batch = writeBatch(db);
    const orderUpdate = cleanFirestoreData({
      status: 'PAYMENT_VERIFICATION_PENDING' as LifecycleStatus,
      paymentMethod: input.method,
      customerUtr: cleanUtr,
      customerName: cleanName && cleanName.length >= 2 ? cleanName : undefined,
      customerWhatsapp: cleanWhatsapp && cleanWhatsapp.length >= 10 ? cleanWhatsapp : undefined,
      customerEmail: cleanEmail,
      submittedAt: nowIso,
      updatedAt: nowIso
    });
    const pubUpdate = cleanFirestoreData({
      status: 'PAYMENT_VERIFICATION_PENDING' as LifecycleStatus,
      paymentMethod: input.method,
      customerUtr: cleanUtr,
      customerName: cleanName && cleanName.length >= 2 ? cleanName : undefined,
      customerWhatsappMasked:
        cleanWhatsapp && cleanWhatsapp.length >= 10 ? maskWhatsapp(cleanWhatsapp) : undefined,
      submittedAt: nowIso,
      updatedAt: nowIso
    });
    batch.update(orderRef, orderUpdate);
    batch.update(pubRef, pubUpdate);
    if (resSnap?.exists()) {
      const rData = resSnap.data();
      if (rData.status === 'RESERVED' && rData.orderId === input.orderId) {
        batch.update(resRef, { status: 'PENDING_VERIFICATION', updatedAt: nowIso });
      }
    }
    batch.set(attemptRef, {
      orderId: input.orderId,
      accessToken: input.accessToken,
      method: input.method,
      event: 'customer_submitted_paid',
      note: cleanUtr ? `Customer submitted optional UTR: ${cleanUtr}` : 'Customer clicked I Have Paid (no UTR entered)',
      createdAt: nowIso
    });
    await batch.commit();
    const fresh = await fetchPublicCheckout(input.accessToken);
    if (!fresh) throw new Error('Unable to reload checkout status.');
    return fresh;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${input.orderId}`);
  }
}

export async function logPaymentAttemptEvent(input: {
  orderId: string;
  accessToken: string;
  method: PayMethod;
  event: string;
  note?: string;
}) {
  try {
    const attemptRef = doc(db, 'payment_attempts', `att_${generateOpaqueToken(8)}`);
    await setDoc(attemptRef, {
      orderId: input.orderId,
      accessToken: input.accessToken,
      method: input.method,
      event: input.event.slice(0, 60),
      note: (input.note || '').slice(0, 300),
      createdAt: new Date().toISOString()
    });
  } catch {
    // Non-blocking telemetry event
  }
}

export async function transitionCustomerCheckoutStatus(input: {
  accessToken: string;
  orderId: string;
  nextStatus: 'CANCELLED' | 'FAILED' | 'EXPIRED';
}) {
  const nowIso = new Date().toISOString();
  const batch = writeBatch(db);
  batch.update(doc(db, 'orders', input.orderId), {
    status: input.nextStatus,
    updatedAt: nowIso
  });
  batch.update(doc(db, 'public_checkouts', input.accessToken), {
    status: input.nextStatus,
    updatedAt: nowIso
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${input.orderId}`);
  }
}

// ---------- Admin Orders, Verification & Refunds ----------
export async function fetchAdminOrders(maxRows = 200): Promise<PaymentOrder[]> {
  try {
    const q = query(collection(db, 'orders'), orderBy('createdAt', 'desc'), limit(maxRows));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PaymentOrder);
  } catch (err) {
    // Fallback without composite index if needed
    try {
      const q = query(collection(db, 'orders'), limit(maxRows));
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => d.data() as PaymentOrder)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } catch (inner) {
      handleFirestoreError(inner, OperationType.LIST, 'orders');
    }
  }
}

export async function verifyOrderByAdmin(input: {
  order: PaymentOrder;
  bankCreditConfirmed: boolean;
  bankUtr?: string;
  payerName?: string;
  bankCreditTime?: string;
  adminNotes?: string;
  creditAnomaly?: CreditAnomaly;
}): Promise<PaymentOrder> {
  const actor = requireSignedInAdmin();
  if (!input.bankCreditConfirmed) {
    throw new Error('You must confirm that you checked the actual credit in the central bank account before verifying.');
  }
  const nowIso = new Date().toISOString();
  const emiAccessUntil =
    input.order.isEmi && input.order.emiAccessMonths
      ? computeAccessUntilIso(nowIso, input.order.emiAccessMonths)
      : undefined;
  const patch = cleanFirestoreData({
    status: 'VERIFIED' as LifecycleStatus,
    bankCreditConfirmed: true,
    verifiedAt: nowIso,
    verifiedByUid: actor.uid,
    verifiedByEmail: actor.email.slice(0, 160),
    adminBankUtr: (input.bankUtr?.trim().toUpperCase() || '').slice(0, 60),
    adminPayerName: (input.payerName?.trim() || '').slice(0, 120),
    adminBankCreditTime: (input.bankCreditTime?.trim() || nowIso).slice(0, 120),
    adminNotes: (input.adminNotes?.trim() || '').slice(0, 2000),
    creditAnomaly: input.creditAnomaly || 'none',
    emiAccessUntil,
    updatedAt: nowIso
  });

  const verificationId = `ver_${generateOpaqueToken(8)}`;
  const pubRef = doc(db, 'public_checkouts', input.order.accessToken);
  const resRef = doc(db, 'amount_reservations', String(input.order.payableAmountPaise));
  try {
    const [pubSnap, resSnap] = await Promise.all([
      getDoc(pubRef),
      input.order.paymentMethod !== 'COD' ? getDoc(resRef) : Promise.resolve(null)
    ]);
    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', input.order.id), patch);
    if (pubSnap.exists()) {
      batch.update(
        pubRef,
        cleanFirestoreData({
          status: 'VERIFIED',
          verifiedAt: nowIso,
          emiAccessUntil,
          updatedAt: nowIso
        })
      );
    }
    if (resSnap?.exists()) {
      batch.update(resRef, {
        status: 'RELEASED',
        updatedAt: nowIso
      });
    }
    batch.set(
      doc(db, 'payment_verifications', verificationId),
      cleanFirestoreData({
        orderId: input.order.id,
        orderNumber: input.order.orderNumber,
        decision: 'VERIFIED',
        bankCreditConfirmed: true,
        bankUtr: patch.adminBankUtr,
        payerName: patch.adminPayerName,
        bankCreditTime: patch.adminBankCreditTime,
        notes: patch.adminNotes,
        adminUid: actor.uid,
        adminEmail: actor.email.slice(0, 160),
        createdAt: nowIso
      } satisfies VerificationEntry)
    );
    await batch.commit();
    await writeAuditLog({
      orderId: input.order.id,
      entityType: 'order',
      entityId: input.order.id,
      action: 'order.verified',
      detail: `Verified ₹${(input.order.payableAmountPaise / 100).toFixed(2)} for ${input.order.orderNumber}${patch.adminBankUtr ? ` (UTR ${patch.adminBankUtr})` : ''}.`,
      actorUid: actor.uid,
      actorEmail: actor.email
    });
    return { ...input.order, ...patch };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${input.order.id}`);
  }
}

export async function rejectOrFailOrderByAdmin(input: {
  order: PaymentOrder;
  decision: 'REJECTED' | 'FAILED';
  reason: string;
  adminNotes?: string;
  creditAnomaly?: CreditAnomaly;
}): Promise<PaymentOrder> {
  const actor = requireSignedInAdmin();
  const cleanReason = input.reason.trim();
  if (!cleanReason) {
    throw new Error('Provide a clear reason before rejecting or marking failed.');
  }
  const nowIso = new Date().toISOString();
  const patch = cleanFirestoreData({
    status: input.decision as LifecycleStatus,
    rejectionReason: cleanReason.slice(0, 600),
    adminNotes: (input.adminNotes?.trim() || input.order.adminNotes || '').slice(0, 2000),
    creditAnomaly: input.creditAnomaly || input.order.creditAnomaly || 'none',
    verifiedByUid: actor.uid,
    verifiedByEmail: actor.email.slice(0, 160),
    updatedAt: nowIso
  });

  const verificationId = `ver_${generateOpaqueToken(8)}`;
  const pubRef = doc(db, 'public_checkouts', input.order.accessToken);
  const resRef = doc(db, 'amount_reservations', String(input.order.payableAmountPaise));
  try {
    const [pubSnap, resSnap] = await Promise.all([
      getDoc(pubRef),
      input.order.paymentMethod !== 'COD' ? getDoc(resRef) : Promise.resolve(null)
    ]);
    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', input.order.id), patch);
    if (pubSnap.exists()) {
      batch.update(pubRef, {
        status: input.decision,
        rejectionReason: patch.rejectionReason,
        updatedAt: nowIso
      });
    }
    // Keep 72-hour cooldown intact when releasing
    if (resSnap?.exists()) {
      batch.update(resRef, {
        status: 'RELEASED',
        updatedAt: nowIso
      });
    }
    batch.set(
      doc(db, 'payment_verifications', verificationId),
      cleanFirestoreData({
        orderId: input.order.id,
        orderNumber: input.order.orderNumber,
        decision: input.decision,
        bankCreditConfirmed: false,
        reason: patch.rejectionReason,
        notes: patch.adminNotes,
        adminUid: actor.uid,
        adminEmail: actor.email.slice(0, 160),
        createdAt: nowIso
      } satisfies VerificationEntry)
    );
    await batch.commit();
    await writeAuditLog({
      orderId: input.order.id,
      entityType: 'order',
      entityId: input.order.id,
      action: `order.${input.decision.toLowerCase()}`,
      detail: `${input.order.orderNumber}: ${patch.rejectionReason}`,
      actorUid: actor.uid,
      actorEmail: actor.email
    });
    return { ...input.order, ...patch };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${input.order.id}`);
  }
}

export async function recordManualRefundByAdmin(input: {
  order: PaymentOrder;
  refundStatus: 'REFUND_PENDING' | 'REFUNDED';
  refundAmountPaise: number;
  refundReason: string;
  refundReference?: string;
}): Promise<PaymentOrder> {
  const actor = requireSignedInAdmin();
  const nowIso = new Date().toISOString();
  const patch = cleanFirestoreData({
    status: input.refundStatus as LifecycleStatus,
    refundAmountPaise: Math.round(input.refundAmountPaise),
    refundReason: input.refundReason.trim().slice(0, 400),
    refundReference: (input.refundReference?.trim() || '').slice(0, 80),
    refundedAt: input.refundStatus === 'REFUNDED' ? nowIso : undefined,
    updatedAt: nowIso
  });
  const pubRef = doc(db, 'public_checkouts', input.order.accessToken);
  try {
    const pubSnap = await getDoc(pubRef);
    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', input.order.id), patch);
    if (pubSnap.exists()) {
      batch.update(pubRef, {
        status: input.refundStatus,
        updatedAt: nowIso
      });
    }
    await batch.commit();
    await writeAuditLog({
      orderId: input.order.id,
      entityType: 'order',
      entityId: input.order.id,
      action: `refund.${input.refundStatus.toLowerCase()}`,
      detail: `₹${(patch.refundAmountPaise / 100).toFixed(2)} — ${patch.refundReason}`,
      actorUid: actor.uid,
      actorEmail: actor.email
    });
    return { ...input.order, ...patch };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${input.order.id}`);
  }
}

export async function updateOrderFulfillmentByAdmin(input: {
  order: PaymentOrder;
  fulfillmentStatus: FulfillmentStatus;
  courierName?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  expectedDelivery?: string;
  shippingNotes?: string;
}): Promise<PaymentOrder> {
  const actor = requireSignedInAdmin();
  const rawTrack = (input.trackingUrl || '').trim();
  const safeTrackUrl = rawTrack ? sanitizeTrackingUrl(rawTrack) : '';
  if (rawTrack && !safeTrackUrl) {
    throw new Error('Tracking link must start with https:// or http://');
  }
  const nowIso = new Date().toISOString();
  const isShippedStatus =
    input.fulfillmentStatus === 'SHIPPED' || input.fulfillmentStatus === 'OUT_FOR_DELIVERY';
  const patch = cleanFirestoreData({
    fulfillmentStatus: input.fulfillmentStatus,
    courierName: (input.courierName || '').trim().slice(0, 80),
    trackingNumber: (input.trackingNumber || '').trim().slice(0, 80),
    trackingUrl: safeTrackUrl,
    expectedDelivery: (input.expectedDelivery || input.order.expectedDelivery || '5–7 business days')
      .trim()
      .slice(0, 60),
    shippingNotes: (input.shippingNotes || '').trim().slice(0, 500),
    shippedAt:
      isShippedStatus && !input.order.shippedAt ? nowIso : input.order.shippedAt || undefined,
    deliveredAt:
      input.fulfillmentStatus === 'DELIVERED' && !input.order.deliveredAt
        ? nowIso
        : input.order.deliveredAt || undefined,
    updatedAt: nowIso
  });

  const pubRef = input.order.accessToken ? doc(db, 'public_checkouts', input.order.accessToken) : null;
  try {
    const pubSnap = pubRef ? await getDoc(pubRef) : null;
    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', input.order.id), patch);
    if (pubRef && pubSnap?.exists()) {
      batch.update(
        pubRef,
        cleanFirestoreData({
          fulfillmentStatus: patch.fulfillmentStatus,
          courierName: patch.courierName,
          trackingNumber: patch.trackingNumber,
          trackingUrl: patch.trackingUrl,
          expectedDelivery: patch.expectedDelivery,
          updatedAt: nowIso
        })
      );
    }
    await batch.commit();
    await writeAuditLog({
      orderId: input.order.id,
      entityType: 'order',
      entityId: input.order.id,
      action: `fulfillment.${input.fulfillmentStatus.toLowerCase()}`,
      detail: `${input.order.orderNumber} -> ${input.fulfillmentStatus}${patch.courierName ? ` (${patch.courierName}` : ''}${patch.trackingNumber ? ` #${patch.trackingNumber}` : ''}${patch.courierName ? ')' : ''}`,
      actorUid: actor.uid,
      actorEmail: actor.email
    });
    return { ...input.order, ...patch };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `orders/${input.order.id}`);
  }
}

export async function deleteOrderByAdmin(order: PaymentOrder): Promise<void> {
  const actor = requireSignedInAdmin();
  const pubRef = order.accessToken ? doc(db, 'public_checkouts', order.accessToken) : null;
  const resRef =
    order.paymentMethod !== 'COD'
      ? doc(db, 'amount_reservations', String(order.payableAmountPaise))
      : null;

  try {
    const [pubSnap, resSnap] = await Promise.all([
      pubRef ? getDoc(pubRef) : Promise.resolve(null),
      resRef ? getDoc(resRef) : Promise.resolve(null)
    ]);
    const batch = writeBatch(db);
    batch.delete(doc(db, 'orders', order.id));
    if (pubRef && pubSnap?.exists()) {
      batch.delete(pubRef);
    }
    if (resRef && resSnap?.exists() && resSnap.data().orderId === order.id) {
      batch.delete(resRef);
    }
    await batch.commit();
    await writeAuditLog({
      orderId: order.id,
      entityType: 'order',
      entityId: order.id,
      action: 'order.deleted',
      detail: `Deleted ${order.orderNumber} (${order.businessName}, ${order.productName}, ₹${(order.payableAmountPaise / 100).toFixed(2)}, ${order.status}).`,
      actorUid: actor.uid,
      actorEmail: actor.email
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `orders/${order.id}`);
  }
}

export async function updateOrderEmailStatus(input: {
  orderId: string;
  orderNumber: string;
  recipient: string;
  statusFor: string;
  state: 'sent' | 'failed';
  errorMessage?: string;
  messageId?: string;
}) {
  const actor = auth.currentUser;
  const nowIso = new Date().toISOString();
  try {
    await updateDoc(
      doc(db, 'orders', input.orderId),
      cleanFirestoreData({
        emailStatus: input.state,
        emailError: input.errorMessage?.slice(0, 400) || '',
        emailSentAt: input.state === 'sent' ? nowIso : undefined,
        emailStatusFor: input.state === 'sent' ? input.statusFor : undefined,
        updatedAt: nowIso
      })
    );
    await logNotification({
      orderId: input.orderId,
      orderNumber: input.orderNumber,
      channel: 'email',
      statusFor: input.statusFor,
      recipient: input.recipient,
      deliveryState: input.state,
      errorMessage: input.errorMessage,
      messageId: input.messageId,
      actorUid: actor?.uid
    });
  } catch (err) {
    console.error('Failed recording email status:', err);
  }
}

export async function logNotification(entry: Omit<NotificationEntry, 'id' | 'createdAt'>) {
  const id = `ntf_${generateOpaqueToken(8)}`;
  try {
    await setDoc(
      doc(db, 'notifications', id),
      cleanFirestoreData({
        ...entry,
        createdAt: new Date().toISOString()
      })
    );
  } catch (err) {
    console.error('Failed logging notification:', err);
  }
}

// ---------- Bank Transactions & Reconciliation ----------
export async function fetchBankTransactions(maxRows = 200): Promise<BankCreditTx[]> {
  try {
    const q = query(collection(db, 'bank_transactions'), limit(maxRows));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as BankCreditTx).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'bank_transactions');
  }
}

export async function createBankTransactionsBatch(input: {
  filename: string;
  rows: Array<{
    amountPaise: number;
    utr?: string;
    payerName?: string;
    transactionTime?: string;
    rawDescription?: string;
  }>;
}): Promise<{ added: number; duplicates: number }> {
  const actor = requireSignedInAdmin();
  const existing = await fetchBankTransactions(500);
  const seenUtrs = new Set(existing.map((e) => (e.utr || '').toUpperCase()).filter(Boolean));
  const batchId = `bat_${generateOpaqueToken(6)}`;
  const nowIso = new Date().toISOString();
  let duplicates = 0;

  try {
    const batch = writeBatch(db);
    for (const row of input.rows.slice(0, 200)) {
      const cleanUtr = (row.utr || '').trim().toUpperCase();
      const isDup = Boolean(cleanUtr && seenUtrs.has(cleanUtr));
      if (isDup) duplicates++;
      if (cleanUtr) seenUtrs.add(cleanUtr);
      const id = `btx_${generateOpaqueToken(7)}`;
      const txDoc: BankCreditTx = cleanFirestoreData({
        id,
        batchId,
        amountPaise: Math.round(row.amountPaise),
        utr: cleanUtr,
        payerName: row.payerName?.trim().slice(0, 140) || '',
        transactionTime: row.transactionTime?.trim().slice(0, 60) || nowIso,
        rawDescription: row.rawDescription?.trim().slice(0, 500) || '',
        reconciled: false,
        anomaly: (isDup ? 'duplicate' : 'unmatched') as BankTxAnomaly,
        createdByUid: actor.uid,
        createdAt: nowIso,
        updatedAt: nowIso
      });
      batch.set(doc(db, 'bank_transactions', id), txDoc);
    }
    batch.set(doc(db, 'reconciliation_batches', batchId), {
      id: batchId,
      filename: input.filename.slice(0, 160),
      rowCount: Math.min(input.rows.length, 200),
      duplicateCount: duplicates,
      importedByUid: actor.uid,
      importedByEmail: actor.email,
      createdAt: nowIso
    });
    await batch.commit();
    await writeAuditLog({
      entityType: 'reconciliation_batch',
      entityId: batchId,
      action: 'bank_csv.imported',
      detail: `Imported ${Math.min(input.rows.length, 200)} rows from ${input.filename} (${duplicates} duplicate UTRs flagged).`,
      actorUid: actor.uid,
      actorEmail: actor.email
    });
    return { added: Math.min(input.rows.length, 200), duplicates };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'bank_transactions');
  }
}

export async function markBankTxReconciled(input: {
  txId: string;
  reconciled: boolean;
  matchedOrderId?: string;
  anomaly: BankTxAnomaly;
}) {
  const nowIso = new Date().toISOString();
  try {
    await updateDoc(
      doc(db, 'bank_transactions', input.txId),
      cleanFirestoreData({
        reconciled: input.reconciled,
        matchedOrderId: input.matchedOrderId || '',
        anomaly: input.anomaly,
        updatedAt: nowIso
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `bank_transactions/${input.txId}`);
  }
}

// ---------- Logs ----------
export async function fetchAuditLogs(maxRows = 100): Promise<AuditEntry[]> {
  try {
    const q = query(collection(db, 'audit_logs'), limit(maxRows));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as AuditEntry) })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'audit_logs');
  }
}

export async function fetchNotifications(maxRows = 100): Promise<NotificationEntry[]> {
  try {
    const q = query(collection(db, 'notifications'), limit(maxRows));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as NotificationEntry) }))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'notifications');
  }
}

async function writeAuditLog(entry: Omit<AuditEntry, 'id' | 'createdAt'>) {
  const id = `aud_${generateOpaqueToken(8)}`;
  try {
    await setDoc(
      doc(db, 'audit_logs', id),
      cleanFirestoreData({
        ...entry,
        createdAt: new Date().toISOString()
      })
    );
  } catch (err) {
    console.error('Audit log error:', err);
  }
}

function requireSignedInAdmin() {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Sign in with an authorized admin account first.');
  }
  return { uid: user.uid, email: user.email };
}
