import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  Mail,
  MessageCircle,
  RotateCcw,
  X,
  XCircle
} from 'lucide-react';
import {
  buildAdminCustomerWhatsappUrl,
  formatPaise,
  formatTimestamp,
  methodLabel,
  parseRupeesToPaise,
  statusMeta
} from '../../domain/money';
import type { CreditAnomaly, PaymentOrder, StaffRole } from '../../domain/types';
import {
  logNotification,
  recordManualRefundByAdmin,
  rejectOrFailOrderByAdmin,
  verifyOrderByAdmin
} from '../../lib/firestoreStore';
import {
  dispatchAdminWebhookEvent,
  dispatchStatusEmailForOrder
} from '../../lib/notifyClient';
import { downloadReceiptPng } from '../../lib/receiptImage';
import { StatusDotLabel } from '../BrandMark';

interface OrderVerifyModalProps {
  order: PaymentOrder;
  staffRole: StaffRole;
  onClose: () => void;
  onOrderUpdated: (updated: PaymentOrder) => void;
}

export function OrderVerifyModal({
  order,
  staffRole,
  onClose,
  onOrderUpdated
}: OrderVerifyModalProps) {
  const canVerify = staffRole === 'super_admin' || staffRole === 'finance_admin';

  const [bankCreditConfirmed, setBankCreditConfirmed] = useState(false);
  const [bankUtr, setBankUtr] = useState(order.adminBankUtr || order.customerUtr || '');
  const [payerName, setPayerName] = useState(order.adminPayerName || '');
  const [bankCreditTime, setBankCreditTime] = useState(order.adminBankCreditTime || '');
  const [adminNotes, setAdminNotes] = useState(order.adminNotes || '');
  const [creditAnomaly, setCreditAnomaly] = useState<CreditAnomaly>(order.creditAnomaly || 'none');
  const [rejectReason, setRejectReason] = useState(order.rejectionReason || '');

  const [refundRupees, setRefundRupees] = useState(
    String((order.refundAmountPaise || order.payableAmountPaise) / 100)
  );
  const [refundReason, setRefundReason] = useState(order.refundReason || '');
  const [refundReference, setRefundReference] = useState(order.refundReference || '');

  const [busy, setBusy] = useState(false);
  const [retryingEmail, setRetryingEmail] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [showReceipt, setShowReceipt] = useState(false);

  const meta = statusMeta(order.status);
  const isFinalNotifyState =
    order.status === 'VERIFIED' || order.status === 'REJECTED' || order.status === 'FAILED';

  const waUrl = isFinalNotifyState
    ? buildAdminCustomerWhatsappUrl({
        customerWhatsapp: order.customerWhatsapp,
        customerName: order.customerName,
        orderNumber: order.orderNumber,
        payableAmountPaise: order.payableAmountPaise,
        businessName: order.businessName,
        productName: order.productName,
        outcome: order.status as 'VERIFIED' | 'REJECTED' | 'FAILED',
        reason: order.rejectionReason || rejectReason
      })
    : '';

  async function runVerify() {
    if (!bankCreditConfirmed) {
      setError('Check the confirmation box verifying you checked actual credit in the central bank account.');
      return;
    }
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const updated = await verifyOrderByAdmin({
        order,
        bankCreditConfirmed: true,
        bankUtr,
        payerName,
        bankCreditTime,
        adminNotes,
        creditAnomaly
      });
      onOrderUpdated(updated);
      setNotice('Order marked Verified against central bank records.');
      void dispatchAdminWebhookEvent({
        order: updated,
        event: 'VERIFIED',
        bankUtr
      });
      if (updated.customerEmail) {
        const emailRes = await dispatchStatusEmailForOrder({
          order: updated,
          outcome: 'VERIFIED'
        });
        const withEmail: PaymentOrder = {
          ...updated,
          emailStatus: emailRes.ok ? 'sent' : 'failed',
          emailError: emailRes.error,
          emailStatusFor: emailRes.ok ? 'VERIFIED' : undefined,
          emailSentAt: emailRes.ok ? new Date().toISOString() : undefined
        };
        onOrderUpdated(withEmail);
        setNotice(
          emailRes.ok
            ? 'Order verified. Confirmation email sent via Gmail SMTP.'
            : `Order verified. Email failed to send (${emailRes.error || 'SMTP error'}). Use Retry Email below.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to verify order.');
    } finally {
      setBusy(false);
    }
  }

  async function runRejectOrFail(decision: 'REJECTED' | 'FAILED') {
    const cleanReason = rejectReason.trim();
    if (!cleanReason) {
      setError(`Enter a clear reason before marking this order ${decision}.`);
      return;
    }
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const updated = await rejectOrFailOrderByAdmin({
        order,
        decision,
        reason: cleanReason,
        adminNotes,
        creditAnomaly
      });
      onOrderUpdated(updated);
      setNotice(`Order marked ${decision === 'FAILED' ? 'Failed' : 'Rejected'}.`);
      void dispatchAdminWebhookEvent({
        order: updated,
        event: decision,
        reason: cleanReason
      });
      if (updated.customerEmail) {
        const emailRes = await dispatchStatusEmailForOrder({
          order: updated,
          outcome: decision,
          reason: cleanReason
        });
        const withEmail: PaymentOrder = {
          ...updated,
          emailStatus: emailRes.ok ? 'sent' : 'failed',
          emailError: emailRes.error,
          emailStatusFor: emailRes.ok ? decision : undefined,
          emailSentAt: emailRes.ok ? new Date().toISOString() : undefined
        };
        onOrderUpdated(withEmail);
        setNotice(
          emailRes.ok
            ? `Order marked ${decision}. Notification email sent via Gmail SMTP.`
            : `Order marked ${decision}. Email failed to send (${emailRes.error || 'SMTP error'}). Use Retry Email below.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update order status.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRetryEmail() {
    if (!isFinalNotifyState || !order.customerEmail) return;
    setError('');
    setRetryingEmail(true);
    try {
      const emailRes = await dispatchStatusEmailForOrder({
        order,
        outcome: order.status as 'VERIFIED' | 'REJECTED' | 'FAILED',
        reason: order.rejectionReason,
        retry: true
      });
      onOrderUpdated({
        ...order,
        emailStatus: emailRes.ok ? 'sent' : 'failed',
        emailError: emailRes.ok ? '' : emailRes.error,
        emailStatusFor: emailRes.ok ? order.status : order.emailStatusFor,
        emailSentAt: emailRes.ok ? new Date().toISOString() : order.emailSentAt
      });
      setNotice(
        emailRes.ok
          ? 'Email sent via Gmail SMTP.'
          : `Retry failed: ${emailRes.error || 'Check GMAIL_USER / GMAIL_APP_PASSWORD env vars.'}`
      );
    } finally {
      setRetryingEmail(false);
    }
  }

  async function handleRefund(target: 'REFUND_PENDING' | 'REFUNDED') {
    const amountPaise = parseRupeesToPaise(refundRupees);
    if (!amountPaise) {
      setError('Enter a valid refund amount.');
      return;
    }
    if (!refundReason.trim()) {
      setError('Enter a reason for the refund.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const updated = await recordManualRefundByAdmin({
        order,
        refundStatus: target,
        refundAmountPaise: amountPaise,
        refundReason,
        refundReference
      });
      onOrderUpdated(updated);
      void dispatchAdminWebhookEvent({
        order: updated,
        event: target,
        reason: refundReason
      });
      setNotice(
        target === 'REFUNDED'
          ? 'Manual refund marked complete.'
          : 'Order marked Refund Pending.'
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to record refund.');
    } finally {
      setBusy(false);
    }
  }

  function handleWhatsappClick() {
    logNotification({
      orderId: order.id,
      orderNumber: order.orderNumber,
      channel: 'whatsapp_manual',
      statusFor: order.status,
      recipient: order.customerWhatsapp,
      deliveryState: 'opened_manual'
    });
  }

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto">
      <div className="print-surface bg-white border border-slate-200 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="no-print px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="font-mono text-sm font-bold text-slate-900">{order.orderNumber}</span>
              <StatusDotLabel {...meta} />
            </div>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {order.businessName} · {order.productName}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            {order.status === 'VERIFIED' && (
              <button
                type="button"
                onClick={() => setShowReceipt((v) => !v)}
                className="h-8 px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                {showReceipt ? 'Details' : 'Receipt'}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="w-8 h-8 rounded-lg hover:bg-slate-100 flex items-center justify-center text-slate-500"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {showReceipt && order.status === 'VERIFIED' ? (
            <div className="space-y-5">
              <div className="flex justify-between items-start border-b border-slate-200 pb-4">
                <div>
                  <div className="text-xs font-bold tracking-wider text-[#1E3A8A]">AYURVEEZ PAY</div>
                  <h2 className="font-display text-2xl font-semibold text-slate-900 mt-1">
                    Verified Payment Receipt
                  </h2>
                  <p className="text-xs text-slate-500">{order.businessName}</p>
                </div>
                <div className="text-right">
                  <div className="text-xs text-slate-500">Total Verified</div>
                  <div className="font-mono text-2xl font-bold tabular-nums text-emerald-700">
                    {formatPaise(order.payableAmountPaise)}
                  </div>
                </div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                  Paid For Product / Service
                </div>
                <div className="text-base font-semibold text-slate-900 mt-0.5">
                  {order.productName}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <div className="text-xs text-slate-500">Order ID</div>
                  <div className="font-mono font-semibold text-slate-900">{order.orderNumber}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Verified On</div>
                  <div className="text-slate-900">{formatTimestamp(order.verifiedAt)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Customer</div>
                  <div className="text-slate-900">{order.customerName}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Payment Method</div>
                  <div className="text-slate-900">{methodLabel(order.paymentMethod)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Original Amount</div>
                  <div className="font-mono tabular-nums">{formatPaise(order.originalAmountPaise)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Smart Matching Discount</div>
                  <div className="font-mono tabular-nums text-emerald-700">
                    −{formatPaise(order.discountPaise)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Bank UTR / Ref</div>
                  <div className="font-mono">{order.adminBankUtr || order.customerUtr || '—'}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Verified By</div>
                  <div className="text-slate-800">{order.verifiedByEmail || '—'}</div>
                </div>
              </div>
              <div className="no-print pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() =>
                    downloadReceiptPng({
                      orderNumber: order.orderNumber,
                      businessName: order.businessName,
                      productName: order.productName,
                      customerName: order.customerName,
                      paymentMethod: order.paymentMethod,
                      originalAmountPaise: order.originalAmountPaise,
                      discountPaise: order.discountPaise,
                      payableAmountPaise: order.payableAmountPaise,
                      verifiedAt: order.verifiedAt,
                      bankUtr: order.adminBankUtr || order.customerUtr,
                      verifiedByEmail: order.verifiedByEmail
                    })
                  }
                  className="h-10 px-4 rounded-lg bg-[#0F5132] hover:bg-[#0B3E26] text-white text-sm font-medium inline-flex items-center gap-2"
                >
                  <Download className="w-4 h-4" />
                  Download Receipt (PNG)
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Summary Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl bg-slate-50 border border-slate-200 p-4 text-xs">
                <div>
                  <div className="text-slate-500">Original Price</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-slate-900">
                    {formatPaise(order.originalAmountPaise)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Decimal Discount</div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-emerald-700">
                    −{formatPaise(order.discountPaise)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Final Payable</div>
                  <div className="mt-0.5 font-mono text-sm font-bold tabular-nums text-[#1E3A8A]">
                    {formatPaise(order.payableAmountPaise)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Method</div>
                  <div className="mt-0.5 font-medium text-slate-900">
                    {methodLabel(order.paymentMethod)}
                  </div>
                </div>
              </div>

              {/* Customer & Timestamps */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm border border-slate-200 rounded-xl p-4">
                <div>
                  <div className="text-xs text-slate-500">Customer Name</div>
                  <div className="font-medium text-slate-900">{order.customerName}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">WhatsApp Number</div>
                  <div className="font-mono text-slate-900">+{order.customerWhatsapp}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Email</div>
                  <div className="text-slate-900 truncate">{order.customerEmail || 'Not provided'}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Customer-provided UTR (Optional)</div>
                  <div className="font-mono text-slate-900">{order.customerUtr || 'Not entered'}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Order Created</div>
                  <div className="text-slate-800">{formatTimestamp(order.createdAt)}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Payment Submitted</div>
                  <div className="text-slate-800">{formatTimestamp(order.submittedAt)}</div>
                </div>
                {(order.shippingAddressLine || order.shippingPincode) && (
                  <div className="sm:col-span-2 pt-2.5 border-t border-slate-100 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700">Delivery Address</span>
                      <span className="text-[11px] font-medium text-emerald-700">
                        Expected: {order.expectedDelivery || '5–7 business days'}
                      </span>
                    </div>
                    <div className="text-xs text-slate-800 leading-relaxed">
                      {[
                        order.shippingName || order.customerName,
                        order.shippingAddressLine,
                        order.shippingLandmark ? `Landmark: ${order.shippingLandmark}` : '',
                        [order.shippingCity, order.shippingState].filter(Boolean).join(', '),
                        order.shippingPincode ? `PIN: ${order.shippingPincode}` : '',
                        order.shippingPhone ? `Phone: ${order.shippingPhone}` : ''
                      ]
                        .filter(Boolean)
                        .join(', ')}
                    </div>
                  </div>
                )}
              </div>

              {/* Notification Actions (Post Verification / Rejection / Failure) */}
              {isFinalNotifyState && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Customer Notifications
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={handleWhatsappClick}
                      className="flex-1 h-10 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <MessageCircle className="w-4 h-4" />
                      Notify on WhatsApp
                      <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                    </a>

                    {order.customerEmail && order.emailStatus === 'failed' && canVerify && (
                      <button
                        type="button"
                        disabled={retryingEmail}
                        onClick={handleRetryEmail}
                        className="h-10 px-3.5 rounded-lg border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        {retryingEmail ? 'Retrying…' : 'Retry Email'}
                      </button>
                    )}
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-600 gap-2 flex-wrap">
                    <span className="inline-flex items-center gap-1.5">
                      <Mail className="w-3.5 h-3.5 text-slate-400" />
                      Email status:{' '}
                      <strong className="text-slate-900">
                        {!order.customerEmail
                          ? 'No email provided'
                          : order.emailStatus === 'sent'
                            ? 'Sent (Gmail SMTP accepted)'
                            : order.emailStatus === 'failed'
                              ? 'Failed'
                              : 'Pending'}
                      </strong>
                    </span>
                    <span className="text-[11px] text-slate-500">
                      WhatsApp opens manually with a pre-filled message (never marked delivered).
                    </span>
                  </div>
                  {order.emailStatus === 'failed' && order.emailError && (
                    <div className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                      {order.emailError}
                    </div>
                  )}
                </div>
              )}

              {/* Public Status Link */}
              <div className="flex items-center justify-between gap-2 text-xs rounded-lg border border-slate-200 px-3.5 py-2">
                <span className="text-slate-500 truncate">
                  Customer status URL:{' '}
                  <span className="font-mono text-slate-700">/pay/{order.accessToken.slice(0, 12)}…</span>
                </span>
                <a
                  href={`/pay/${order.accessToken}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-[#1E3A8A] hover:underline inline-flex items-center gap-1 shrink-0"
                >
                  Open
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              {error && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                  {error}
                </div>
              )}
              {notice && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-800">
                  {notice}
                </div>
              )}

              {/* Admin Manual Verification Panel */}
              {canVerify &&
                order.status !== 'VERIFIED' &&
                order.status !== 'REFUND_PENDING' &&
                order.status !== 'REFUNDED' && (
                  <div className="border-t border-slate-200 pt-5 space-y-4">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <AlertTriangle className="w-4 h-4 text-amber-600" />
                      Manual Bank Verification
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Bank UTR / Ref (Optional)
                        </label>
                        <input
                          type="text"
                          value={bankUtr}
                          onChange={(e) => setBankUtr(e.target.value)}
                          placeholder="From central bank statement"
                          className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Payer Name (Optional)
                        </label>
                        <input
                          type="text"
                          value={payerName}
                          onChange={(e) => setPayerName(e.target.value)}
                          placeholder="Name shown in bank record"
                          className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Bank Credit Time (Optional)
                        </label>
                        <input
                          type="text"
                          value={bankCreditTime}
                          onChange={(e) => setBankCreditTime(e.target.value)}
                          placeholder="e.g. 26 Dec 2026 14:22"
                          className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Credit Anomaly Tag
                        </label>
                        <select
                          value={creditAnomaly}
                          onChange={(e) => setCreditAnomaly(e.target.value as CreditAnomaly)}
                          className="w-full h-9 rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
                        >
                          <option value="none">None — Exact Match</option>
                          <option value="underpaid">Underpaid</option>
                          <option value="overpaid">Overpaid</option>
                          <option value="duplicate">Duplicate Payment</option>
                          <option value="late">Late Payment (After Expiry)</option>
                          <option value="unmatched">Unmatched / Ambiguous</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Internal Admin Notes
                      </label>
                      <textarea
                        rows={2}
                        value={adminNotes}
                        onChange={(e) => setAdminNotes(e.target.value)}
                        placeholder="Optional internal audit note"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                      />
                    </div>

                    <label className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={bankCreditConfirmed}
                        onChange={(e) => setBankCreditConfirmed(e.target.checked)}
                        className="mt-0.5 h-4 w-4 accent-[#1E3A8A]"
                      />
                      <span className="text-xs font-medium text-slate-800 leading-relaxed">
                        I have checked the actual credit in the central bank account.
                      </span>
                    </label>

                    <div className="flex flex-col sm:flex-row gap-2.5">
                      <button
                        type="button"
                        disabled={busy || !bankCreditConfirmed}
                        onClick={runVerify}
                        className="flex-1 h-10 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Verify Payment
                      </button>
                    </div>

                    <div className="pt-3 border-t border-slate-100 space-y-2.5">
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Reason for rejecting or marking failed (required to reject/fail)"
                        className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => runRejectOrFail('REJECTED')}
                          className="flex-1 h-9 rounded-lg border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center justify-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reject Payment
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => runRejectOrFail('FAILED')}
                          className="flex-1 h-9 rounded-lg border border-slate-300 hover:bg-slate-50 text-slate-700 text-xs font-semibold"
                        >
                          Mark Failed
                        </button>
                      </div>
                    </div>
                  </div>
                )}

              {/* Manual Refund Panel */}
              {canVerify && (order.status === 'VERIFIED' || order.status === 'REFUND_PENDING') && (
                <div className="border-t border-slate-200 pt-5 space-y-3">
                  <div className="text-sm font-semibold text-slate-900">Manual Refund Tracking</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Refund Amount (INR)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        value={refundRupees}
                        onChange={(e) => setRefundRupees(e.target.value)}
                        className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Refund Bank Ref (Optional)
                      </label>
                      <input
                        type="text"
                        value={refundReference}
                        onChange={(e) => setRefundReference(e.target.value)}
                        placeholder="NEFT / UPI refund UTR"
                        className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs font-mono"
                      />
                    </div>
                  </div>
                  <input
                    type="text"
                    value={refundReason}
                    onChange={(e) => setRefundReason(e.target.value)}
                    placeholder="Reason for refund (e.g. duplicate payment, cancellation)"
                    className="w-full h-9 rounded-lg border border-slate-300 px-3 text-xs"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRefund('REFUND_PENDING')}
                      className="h-9 px-3.5 rounded-lg border border-violet-200 bg-violet-50 hover:bg-violet-100 text-violet-700 text-xs font-semibold"
                    >
                      Mark Refund Pending
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleRefund('REFUNDED')}
                      className="h-9 px-3.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-semibold"
                    >
                      Mark Refunded
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
