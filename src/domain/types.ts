export type StaffRole = 'super_admin' | 'finance_admin' | 'read_only';

export type ProductCategory = 'physical' | 'consultation' | 'service' | 'course' | 'subscription';

export type PayMethod = 'UPI_QR' | 'UPI_INTENT' | 'BANK_TRANSFER' | 'COD';

export type LifecycleStatus =
  | 'CREATED'
  | 'PAYMENT_PENDING'
  | 'PAYMENT_VERIFICATION_PENDING'
  | 'VERIFIED'
  | 'REJECTED'
  | 'FAILED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'REFUND_PENDING'
  | 'REFUNDED';

export type CreditAnomaly = 'none' | 'underpaid' | 'overpaid' | 'duplicate' | 'late' | 'unmatched';
export type BankTxAnomaly = 'none' | 'duplicate' | 'reused' | 'underpaid' | 'overpaid' | 'late' | 'unmatched';

export type FulfillmentStatus =
  | 'PLACED'
  | 'CONFIRMED'
  | 'PACKED'
  | 'SHIPPED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export interface BusinessDivision {
  id: string;
  slug: string;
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
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface GlobalPaymentSettings {
  centralUpiId: string;
  centralPayeeName: string;
  qrImageUrl?: string;
  bankAccountName?: string;
  bankAccountNumber?: string;
  bankIfsc?: string;
  bankName?: string;
  bankBranch?: string;
  supportWhatsapp: string;
  supportEmail: string;
  reservationMinutes: number;
  cooldownHours: number;
  updatedAt: string;
}

export interface StaffUser {
  id?: string;
  uid?: string;
  email: string;
  displayName?: string;
  role: StaffRole;
  businessIds?: string[];
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProductCharge {
  label: string;
  type: 'fixed' | 'percent';
  value: number;
  amountPaise: number;
}

export interface ProductItem {
  id: string;
  businessId: string;
  externalId?: string;
  name: string;
  description?: string;
  imageUrl?: string;
  category: ProductCategory;
  /** Final checkout price (baseAmountPaise + totalChargesPaise) in integer paise */
  originalAmountPaise: number;
  /** Optional base MRP before extra charges (defaults to originalAmountPaise on legacy items) */
  baseAmountPaise?: number;
  totalChargesPaise?: number;
  charges?: ProductCharge[];
  /** Optional available stock count (0..1000000); omit for unlimited/untracked items */
  stockQuantity?: number;
  /** Optional manufacturing date (YYYY-MM-DD) for physical products */
  manufacturingDate?: string;
  /** Optional expiry date (YYYY-MM-DD) for physical products */
  expiryDate?: string;
  durationMonths?: number;
  allowUpi?: boolean;
  allowBankTransfer?: boolean;
  allowCod: boolean;
  allowEmi?: boolean;
  emiInstallments?: 2 | 3;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AmountReservation {
  payableAmountPaise: number;
  originalAmountPaise: number;
  discountPaise: number;
  orderId: string;
  orderNumber: string;
  businessId: string;
  status: 'RESERVED' | 'PENDING_VERIFICATION' | 'RELEASED';
  reservedUntilMs: number;
  cooldownUntilMs: number;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentOrder {
  id: string;
  orderNumber: string;
  accessToken: string;
  businessId: string;
  businessName: string;
  productId?: string;
  productName: string;
  productCategory: ProductCategory;
  paymentMethod: PayMethod;
  originalAmountPaise: number;
  discountPaise: number;
  payableAmountPaise: number;
  currency: 'INR';
  customerName: string;
  customerWhatsapp: string;
  customerEmail?: string;
  customerUtr?: string;
  status: LifecycleStatus;
  expiresAtMs: number;
  cooldownUntilMs: number;
  submittedAt?: string;
  verifiedAt?: string;
  verifiedByUid?: string;
  verifiedByEmail?: string;
  adminBankUtr?: string;
  adminPayerName?: string;
  adminBankCreditTime?: string;
  adminNotes?: string;
  rejectionReason?: string;
  bankCreditConfirmed?: boolean;
  creditAnomaly?: CreditAnomaly;
  emailStatus?: 'none' | 'sent' | 'failed';
  emailError?: string;
  emailSentAt?: string;
  emailStatusFor?: string;
  refundAmountPaise?: number;
  refundReason?: string;
  refundReference?: string;
  refundedAt?: string;
  isEmi?: boolean;
  emiInstallmentNumber?: number;
  emiTotalInstallments?: number;
  emiDurationMonths?: number;
  emiAccessMonths?: number;
  emiTotalAmountPaise?: number;
  emiAccessUntil?: string;
  baseAmountPaise?: number;
  totalChargesPaise?: number;
  chargesSummary?: string;
  shippingName?: string;
  shippingPhone?: string;
  shippingAddressLine?: string;
  shippingLandmark?: string;
  shippingPincode?: string;
  shippingCity?: string;
  shippingState?: string;
  expectedDelivery?: string;
  fulfillmentStatus?: FulfillmentStatus;
  courierName?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  shippedAt?: string;
  deliveredAt?: string;
  shippingNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PublicCheckoutDoc {
  orderId: string;
  orderNumber: string;
  businessId: string;
  businessName: string;
  brandColor?: string;
  productName: string;
  productCategory: ProductCategory;
  allowCod: boolean;
  paymentMethod: PayMethod;
  originalAmountPaise: number;
  discountPaise: number;
  payableAmountPaise: number;
  customerName: string;
  customerWhatsappMasked?: string;
  customerUtr?: string;
  status: LifecycleStatus;
  rejectionReason?: string;
  expiresAtMs: number;
  submittedAt?: string;
  verifiedAt?: string;
  isEmi?: boolean;
  emiInstallmentNumber?: number;
  emiTotalInstallments?: number;
  emiDurationMonths?: number;
  emiAccessMonths?: number;
  emiTotalAmountPaise?: number;
  emiAccessUntil?: string;
  baseAmountPaise?: number;
  totalChargesPaise?: number;
  chargesSummary?: string;
  shippingCity?: string;
  shippingState?: string;
  shippingPincode?: string;
  expectedDelivery?: string;
  fulfillmentStatus?: FulfillmentStatus;
  courierName?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface BankCreditTx {
  id: string;
  batchId?: string;
  amountPaise: number;
  utr?: string;
  payerName?: string;
  transactionTime?: string;
  rawDescription?: string;
  reconciled: boolean;
  matchedOrderId?: string;
  anomaly: BankTxAnomaly;
  createdByUid: string;
  createdAt: string;
  updatedAt: string;
}

export interface VerificationEntry {
  id?: string;
  orderId: string;
  orderNumber: string;
  decision: 'VERIFIED' | 'REJECTED' | 'FAILED' | 'REFUND_PENDING' | 'REFUNDED';
  bankCreditConfirmed: boolean;
  bankUtr?: string;
  payerName?: string;
  bankCreditTime?: string;
  reason?: string;
  notes?: string;
  adminUid: string;
  adminEmail: string;
  createdAt: string;
}

export interface NotificationEntry {
  id?: string;
  orderId: string;
  orderNumber: string;
  channel: 'email' | 'whatsapp_manual';
  statusFor: string;
  recipient?: string;
  deliveryState: 'sent' | 'failed' | 'opened_manual';
  errorMessage?: string;
  messageId?: string;
  actorUid?: string;
  createdAt: string;
}

export interface AuditEntry {
  id?: string;
  orderId?: string;
  entityType: string;
  entityId: string;
  action: string;
  detail: string;
  actorUid: string;
  actorEmail: string;
  createdAt: string;
}
