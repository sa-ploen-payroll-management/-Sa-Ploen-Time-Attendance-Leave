# Sa-Ploen Firestore Security Specification

## 1. Data Invariants
1. **Owner-Only Private PII & Secrets**: Raw employee PINs, employee emails, owner email, `adminPin`, `spreadsheetId`, and `driveFolderId` are stored strictly in `/stores/saploen_private` and can ONLY be read or written by the verified store owner (`sa.ploen2026@gmail.com` with `email_verified == true`).
2. **Public Config Integrity**: `/stores/saploen_public` stores only non-PII store hours, geofencing radius/coordinates, `adminPinHash`, and public employee roster entries (`id`, `name`, `role`, `active`, `pinHash`). Only the verified store owner may write to `/stores/saploen_public`.
3. **Attendance Record Integrity**: Employees may only create `work` check-in records matching strict schema/length constraints, and may only update an existing open check-in record (`checkOutTime == ''`) to fill in checkout fields (`checkOutTime`, `checkOutCoords`, `checkOutDistance`, `totalHours`, `checkOutPhotoUrl`) without altering immutable fields. Only the verified store owner may record `absent`, edit past times, or delete attendance logs.
4. **Leave Request Integrity**: Employees may only create leave requests with `status == 'รออนุมัติ'` and `reviewerNote == ''`. Only the verified store owner may approve/reject (`status`, `reviewerNote`) or delete leave requests.
5. **Document ID & Payload Bounds**: Every document ID must match `^[a-zA-Z0-9_-]+$` (`<= 128` chars), and every string/array field enforces strict `.size()` caps to prevent Denial-of-Wallet abuse.

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. Unauthenticated read of `/stores/saploen_private`.
2. Unauthenticated write to `/stores/saploen_public` to inject a fake employee or change `adminPinHash`.
3. Signed-in non-owner Google user (`other@gmail.com`) attempting to read/write `/stores/saploen_private`.
4. Unverified email claim spoofing (`email: 'sa.ploen2026@gmail.com'`, `email_verified: false`).
5. Shadow-field injection on `/attendance_logs/{id}` create (`{ ..., isVerified: true }`).
6. Oversized >1MB photo/note injection (`note.size() > 500` or `checkInPhotoUrl.size() > 350000`).
7. Non-owner creating an `absent` record directly (`recordType: 'absent'`).
8. Employee modifying `checkInTime` or `lateMinutes` during check-out update.
9. Employee overwriting an already-checked-out attendance record (`existing.checkOutTime != ''`).
10. Employee submitting a pre-approved leave request (`status: 'อนุมัติแล้ว'`).
11. Employee updating their own leave request `status` to `'อนุมัติแล้ว'`.
12. Path-poisoning oversized document ID (`id.size() > 128` or special characters).
