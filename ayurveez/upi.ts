import QRCode from 'qrcode';
import { formatPaiseToRupees, parseAmountToPaise } from './security.ts';

export interface UpiPaymentUriInput {
  vpa: string;
  payeeName: string;
  amountPaise: number;
  orderRef: string;
  note?: string;
}

/** Encode UPI URI parameters with %20 for spaces and literal @ for VPAs. */
function encodeUpiQuery(entries: Array<[string, string]>): string {
  return entries
    .filter(([, v]) => v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v).replace(/%40/g, '@')}`)
    .join('&');
}

/** Build an NPCI-compatible upi://pay deep link URI. */
export function buildUpiUri(input: UpiPaymentUriInput): string {
  const query = encodeUpiQuery([
    ['pa', input.vpa.trim()],
    ['pn', input.payeeName.trim().slice(0, 50)],
    ['am', formatPaiseToRupees(input.amountPaise)],
    ['cu', 'INR'],
    ['tn', (input.note || input.orderRef).trim().slice(0, 50)],
    ['tr', input.orderRef.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 35)]
  ]);
  return `upi://pay?${query}`;
}

export interface UpiAppIntents {
  generic: string;
  gpay: string;
  phonepe: string;
  paytm: string;
  bhim: string;
  android: {
    gpay: string;
    phonepe: string;
    paytm: string;
    bhim: string;
  };
  ios: {
    gpay: string;
    phonepe: string;
    paytm: string;
    bhim: string;
  };
}

/** Build an Android Chrome intent:// URI targeting a specific UPI app package. */
function buildAndroidPackageIntent(query: string, packageName: string): string {
  return `intent://pay?${query}#Intent;scheme=upi;package=${packageName};end`;
}

/** Build app-specific UPI intent URIs for both Android (intent://) and iOS (custom scheme). */
export function buildAppIntents(upiUri: string): UpiAppIntents {
  const query = upiUri.includes('?') ? upiUri.split('?')[1] : '';
  const android = {
    gpay: buildAndroidPackageIntent(query, 'com.google.android.apps.nbu.paisa.user'),
    phonepe: buildAndroidPackageIntent(query, 'com.phonepe.app'),
    paytm: buildAndroidPackageIntent(query, 'net.one97.paytm'),
    bhim: buildAndroidPackageIntent(query, 'in.org.npci.upiapp')
  };
  const ios = {
    gpay: `tez://upi/pay?${query}`,
    phonepe: `phonepe://pay?${query}`,
    paytm: `paytmmp://pay?${query}`,
    bhim: `bhim://upi/pay?${query}`
  };
  return {
    generic: upiUri,
    ...ios,
    android,
    ios
  };
}

/** Generate clean vector SVG QR code string on the server using qrcode. */
export async function generateUpiQrSvg(uri: string, size = 240): Promise<string> {
  return QRCode.toString(uri, {
    type: 'svg',
    width: size,
    margin: 2,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#0F172A',
      light: '#FFFFFF'
    }
  });
}

export interface ParsedBankAlert {
  detected: boolean;
  isCredit: boolean;
  amountPaise: number | null;
  utr: string | null;
  senderHint: string | null;
  bankHint: string | null;
}

const CREDIT_KEYWORDS = /\b(credited|received|deposited|cr\.?\s+by|upi\/cr|imps\/cr|neft\/cr|credit\s+alert)\b/i;
const DEBIT_ONLY_KEYWORDS = /\b(debited|sent\s+rs|paid\s+rs|withdrawn|spent|dr\.?\s+from|purchase\s+of)\b/i;

const BANK_PATTERNS: Array<[string, RegExp]> = [
  ['HDFC Bank', /\bhdfc\b/i],
  ['State Bank of India', /\b(sbi|state bank)\b/i],
  ['ICICI Bank', /\bicici\b/i],
  ['Axis Bank', /\baxis\b/i],
  ['Kotak Mahindra Bank', /\bkotak\b/i],
  ['Punjab National Bank', /\bpnb\b/i],
  ['Bank of Baroda', /\b(bob|bank of baroda)\b/i],
  ['Yes Bank', /\byes bank\b/i],
  ['IndusInd Bank', /\bindusind\b/i],
  ['IDFC First Bank', /\bidfc\b/i],
  ['Federal Bank', /\bfederal\b/i],
  ['Canara Bank', /\bcanara\b/i]
];

/**
 * Parse common Indian bank SMS / email UPI credit alerts.
 * Extracts credit direction, exact integer amount in paise, 12-digit UTR/RRN,
 * sender/VPA hint, and bank name hint.
 */
export function parseBankCreditAlert(rawText: string): ParsedBankAlert {
  const text = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!text) {
    return { detected: false, isCredit: false, amountPaise: null, utr: null, senderHint: null, bankHint: null };
  }

  const hasCredit = CREDIT_KEYWORDS.test(text);
  const hasDebit = DEBIT_ONLY_KEYWORDS.test(text);
  const isCredit = hasCredit && (!hasDebit || text.toLowerCase().indexOf('credit') < text.toLowerCase().indexOf('debit'));

  // Match INR currency amounts: "Rs. 799.00", "Rs 499", "INR 1,250.50", "₹299"
  const amountMatch = text.match(/(?:rs\.?|inr|₹)\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i)
    || text.match(/(?:credited|received)\s+(?:with|by|for)?\s*(?:rs\.?|inr|₹)?\s*([0-9][0-9,]*(?:\.[0-9]{1,2})?)/i);

  let amountPaise: number | null = null;
  if (amountMatch?.[1]) {
    amountPaise = parseAmountToPaise(amountMatch[1].replace(/,/g, ''));
  }

  // Match 12-digit UPI UTR / RRN / Ref numbers across common bank templates
  const utrMatch =
    text.match(/\b(?:utr|rrn|upi\s*ref(?:\s*no\.?)?|ref(?:\s*no\.?|\s*id)?|txn\s*(?:id|no\.?)|im?ps\s*ref)[:\s#-]*([0-9]{12})\b/i) ||
    text.match(/\bUPI\/CR\/([0-9]{12})\b/i) ||
    text.match(/\b([0-9]{12})\b/);

  const utr = utrMatch?.[1] || null;

  // Match sender VPA or name hint
  const vpaMatch = text.match(/\b([a-zA-Z0-9._-]{2,40}@[a-zA-Z]{2,20})\b/);
  const fromNameMatch = text.match(/\b(?:from|by)\s+(?:vpa\s+)?([A-Za-z][A-Za-z0-9 ._-]{1,35})(?=\s+(?:on|via|ref|utr|rrn|upi|dated|bal|avbl|\.)|$)/i);
  const senderHint = vpaMatch?.[1] || (fromNameMatch?.[1]?.trim() || null);

  let bankHint: string | null = null;
  for (const [name, pattern] of BANK_PATTERNS) {
    if (pattern.test(text)) {
      bankHint = name;
      break;
    }
  }

  return {
    detected: Boolean(amountPaise !== null && (isCredit || utr)),
    isCredit,
    amountPaise,
    utr,
    senderHint,
    bankHint
  };
}
