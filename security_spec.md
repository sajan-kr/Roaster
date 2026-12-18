# SmartCab Firestore Security Specification

## 1. Data Invariants
1. **Strict Tenant Isolation**: Every document inside `/companies/{companyId}/...` can only be read or mutated by an active member of that exact `companyId` (or the verified Super Admin `sajan@purplehires.com`). Cross-tenant reads and writes are strictly rejected.
2. **PII Isolation**: Residential addresses, phone numbers, and personal emails live in `/companies/{companyId}/employeeAddresses/{employeeId}`, separate from operational routing records in `/companies/{companyId}/employees/{employeeId}`. Read access is restricted strictly to `company_admin`, Super Admin, or the owning employee record.
3. **Immutable Audit Logs**: Entries under `/companies/{companyId}/auditLogs/{logId}` are append-only; client updates and deletes are forbidden.
4. **Locked Roster Integrity**: Once a roster reaches `status == 'locked'`, non-admin updates are rejected; only `company_admin` or `super_admin` may unlock or archive.
5. **No Self-Assigned Privileges**: Users cannot write `role: 'super_admin'` or escalate their own role in `/users/{uid}` or `/companies/{companyId}/members/{memberUid}`.
6. **Path Variable Hardening**: Every single-document ID must match `^[a-zA-Z0-9_-]{1,128}$`.

## 2. Adversarial Test Scenarios ("Dirty Dozen")
1. Unauthenticated read on `/companies/acme/employees` → DENIED.
2. Cross-tenant read by Company A member on `/companies/company-b/employees/e1` → DENIED.
3. Unverified email spoofing `email: "sajan@purplehires.com", email_verified: false` → DENIED.
4. Employee self-escalating `role: "super_admin"` in `/users/{uid}` → DENIED.
5. Non-admin reading `/companies/acme/employeeAddresses/other-emp` → DENIED.
6. Client injecting shadow field `isVerified: true` on `/companies/acme/employees/e1` → DENIED (`hasOnly` check).
7. Poisoned 500-char document ID `/companies/acme/offices/{longId}` → DENIED (`isValidId`).
8. Deleting an audit log entry `/companies/acme/auditLogs/log1` → DENIED.
9. Modifying an audit log entry `/companies/acme/auditLogs/log1` → DENIED.
10. Vendor creating a new subscription plan `/subscriptionPlans/free` → DENIED.
11. Employee modifying vehicle seating capacity `/companies/acme/vehicles/v1` → DENIED.
12. Creating employee record with mismatched `companyId` field inside `/companies/acme/employees/e2` → DENIED.
