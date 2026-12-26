# Ayurveez Pay — Firestore Security Specification

## Data Invariants
1. **Default Deny**: No read or write is permitted unless explicitly allowed.
2. **Global Unique Payable Amount**: Every active UPI/bank order reserves an integer-paise key in `/amount_reservations/{amountKey}` where `discountPaise` is strictly between `1` and `99` and `payableAmountPaise == originalAmountPaise - discountPaise`.
3. **72-Hour Post-Expiry Cooldown**: Reservations with `status == 'PENDING_VERIFICATION'` can never be overwritten. Released/expired amounts enforce `cooldownUntilMs >= reservedUntilMs`.
4. **Strict PII Isolation**: `/orders` and `/payment_attempts` are never readable or listable by unauthenticated users or non-admins. Public customer status pages read only `/public_checkouts/{accessToken}` using an unguessable random token (`allow list: if false`).
5. **COD Physical-Only Gate**: `paymentMethod == 'COD'` is allowed only when `productCategory == 'physical'`.
6. **Manual Bank Verification Gate**: Only `super_admin` or `finance_admin` (verified email) can transition an order to `VERIFIED`, and only when `bankCreditConfirmed == true`.
7. **Immutable Audit & Verification Records**: `payment_verifications`, `audit_logs`, `payment_attempts`, and `notifications` forbid deletes and tamper updates.
8. **No Self-Assigned Roles**: Only `super_admin` can create or update `/users/{userId}` roles. Bootstrapped super admin checks `request.auth.token.email == 'ayurveez@gmail.com' && request.auth.token.email_verified == true`.

## Dirty Dozen Adversarial Payloads
1. Unauthenticated `list` on `/orders` -> `PERMISSION_DENIED`
2. Unauthenticated `get` on `/orders/{orderId}` -> `PERMISSION_DENIED`
3. Unauthenticated `list` on `/public_checkouts` -> `PERMISSION_DENIED`
4. Customer updates `/orders/{orderId}` setting `status: 'VERIFIED'` -> `PERMISSION_DENIED`
5. Customer updates `/orders/{orderId}` with wrong `accessToken` -> `PERMISSION_DENIED`
6. Order created with `discountPaise: 150` (> 99 paise) or negative discount -> `PERMISSION_DENIED`
7. Order created with `payableAmountPaise != originalAmountPaise - discountPaise` -> `PERMISSION_DENIED`
8. Order created with `paymentMethod: 'COD'` for `productCategory: 'consultation'` -> `PERMISSION_DENIED`
9. Admin approves `status: 'VERIFIED'` without `bankCreditConfirmed: true` -> `PERMISSION_DENIED`
10. Unverified email spoofing `email: 'ayurveez@gmail.com'` with `email_verified: false` -> `PERMISSION_DENIED`
11. Staff user mutates own `/users/{uid}` setting `role: 'super_admin'` -> `PERMISSION_DENIED`
12. Overwriting an `amount_reservations/{key}` doc whose `status == 'PENDING_VERIFICATION'` -> `PERMISSION_DENIED`
