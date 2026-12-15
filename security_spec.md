# Security Specification & Payload-First TDD (`security_spec.md`)

## 1. Data Invariants
1. **Strict Ownership & PII Isolation**: Every document across `products`, `orders`, `transactions`, `notifications`, `chatMessages`, and `botSettings` carries an immutable `ownerId` matching `request.auth.uid`. PII fields (`customerPhone`, `address` on `orders`) can ONLY be read or listed by `ownerId == request.auth.uid` or a verified Admin.
2. **Verified Identity**: All writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Temporal Integrity**: `createdAt` must equal `request.time` on create and remain immutable on update. `updatedAt` must equal `request.time` on create and update.
4. **Terminal Order Locking**: Once an order reaches `Selesai` or `Dibatalkan`, standard updates are locked (only verified Admin override may correct states).
5. **Bounded Arrays & String Sizes**: Every string has an explicit `.size()` bound; `products.variants` is bounded `<= 10`; `orders.items` is bounded `1..20`; all document IDs match `^[a-zA-Z0-9_\-]+$` (`<= 128` chars).

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. **Unauthenticated Read on Orders (PII Leak)**: `get /orders/ord-1` with `auth = null`.
2. **Cross-Tenant PII Read**: `get /orders/ord-1` where `resource.data.ownerId = 'alice'` and `auth.uid = 'bob'`.
3. **Unscoped List Scraping**: `list /orders` without `where('ownerId', '==', uid)` by non-admin.
4. **Shadow/Ghost Field Injection**: `create /orders/ord-2` adding `{ "isVerified": true, "role": "admin" }`.
5. **Identity Spoofing on Create**: `create /transactions/tx-1` setting `ownerId: 'victim-uid'` while signed in as `'attacker-uid'`.
6. **Email Spoofing (Unverified Admin Email)**: `read /orders/ord-1` with `email: 'agilbaron59@gmail.com'` and `email_verified: false`.
7. **ID Poisoning**: `create /products/<200-char-junk-id-with-spaces>` violating `isValidId()`.
8. **Backdated Timestamp Tampering**: `create /transactions/tx-2` with client-forged `createdAt` not equal to `request.time`.
9. **Immutable Field Mutation**: `update /transactions/tx-1` attempting to modify `ownerId` or `createdAt`.
10. **Value Poisoning on Whitelisted Update Key**: `update /orders/ord-1` setting `status: 12345` or `status: 'HackedStatus'`.
11. **Terminal State Bypass**: Non-admin `update /orders/ord-cancelled` changing `status` from `'Dibatalkan'` back to `'Disetujui'`.
12. **Unbounded Array / Payload DoS**: `create /products/p-1` with 25 variants or a 5,000-character description.
