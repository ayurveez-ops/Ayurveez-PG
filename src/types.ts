export type OrderStatus = 'pending' | 'reviewing' | 'paid' | 'cod' | 'rejected' | 'expired';

export interface MerchantProfile {
  id: string;
  slug: string;
  businessName: string;
  payeeName: string;
  upiId: string;
  supportEmail: string;
  supportPhone: string;
  isDefault: boolean;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MerchantPublic {
  id?: string;
  businessName: string;
  payeeName: string;
  upiId: string;
  supportEmail: string;
  supportPhone?: string;
  allowUpi: boolean;
  allowCod: boolean;
  expiryMinutes?: number;
  webhookConfigured?: boolean;
}

export interface MerchantSettingsFull extends MerchantPublic {
  supportPhone: string;
  expiryMinutes: number;
  webhookUrl: string;
  webhookSecret: string;
  apiKey: string;
  observerToken: string;
  updatedAt: string;
}

export interface SummaryStats {
  collectedPaise: number;
  paidCount: number;
  reviewingCount: number;
  pendingCount: number;
  codCount: number;
  totalOrders: number;
}

export interface PaymentLink {
  id: string;
  slug: string;
  merchantId: string | null;
  title: string;
  description: string;
  amountPaise: number;
  allowCod: boolean;
  active: boolean;
  createdAt: string;
}

export interface PublicOrder {
  id: string;
  orderRef: string;
  title: string;
  amountPaise: number;
  amountRupees: string;
  currency: string;
  status: OrderStatus;
  method: 'UPI' | 'COD';
  allowCod: boolean;
  utr: string | null;
  verificationSource: string | null;
  returnUrl: string | null;
  expiresAt: string;
  utrSubmittedAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
  merchant: MerchantPublic;
  upiUri: string;
  qrDataUrl?: string;
  orderToken?: string;
  checkoutUrl?: string;
  intents: {
    generic: string;
    gpay: string;
    phonepe: string;
    paytm: string;
    bhim: string;
    android?: {
      gpay: string;
      phonepe: string;
      paytm: string;
      bhim: string;
    };
    ios?: {
      gpay: string;
      phonepe: string;
      paytm: string;
      bhim: string;
    };
  };
}

export interface AdminOrder {
  id: string;
  orderRef: string;
  linkId: string | null;
  merchantId: string | null;
  merchantName?: string;
  title: string;
  amountPaise: number;
  currency: string;
  status: OrderStatus;
  method: 'UPI' | 'COD';
  allowCod: boolean;
  utr: string | null;
  verificationSource: string | null;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  returnUrl: string | null;
  notes: string;
  metadata: Record<string, unknown>;
  expiresAt: string;
  utrSubmittedAt: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ObservationRecord {
  id: string;
  source: 'sms' | 'email' | 'csv' | 'sandbox';
  amountPaise: number;
  utr: string | null;
  bankHint: string | null;
  senderHint: string | null;
  rawText: string;
  matchedOrderId: string | null;
  createdAt: string;
}

export interface WebhookDelivery {
  id: string;
  orderId: string | null;
  eventType: string;
  targetUrl: string;
  payloadJson: string;
  signature: string;
  status: 'delivered' | 'failed';
  httpStatus: number | null;
  responseSnippet: string;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  orderId: string | null;
  actor: string;
  action: string;
  detail: string;
  createdAt: string;
}

export interface AuthStatus {
  configured: boolean;
  usingEnvPasscode: boolean;
  authenticated: boolean;
}
