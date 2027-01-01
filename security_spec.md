# Security Specification & Payload Invariants (Phase 0)

## 1. Data Invariants
1. Every document under `/users/{userId}` belongs strictly to the authenticated, email-verified user whose `request.auth.uid == userId`.
2. Subcollections (`/leads/{leadId}`, `/templates/{templateId}`, `/activities/{activityId}`) require the parent `/users/{userId}` document to exist on single-document operations (`get`, `create`, `update`, `delete`) and require `resource.data.ownerUid == request.auth.uid` on `list` queries without `get()`/`exists()`.
3. All document IDs (`userId`, `leadId`, `templateId`, `activityId`) must match `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
4. `createdAt` and `updatedAt` timestamps must equal `request.time` on creation; `createdAt`, `id`, and `ownerUid` are immutable on updates, and `updatedAt` must equal `request.time`.
5. No shadow/unexpected fields are permitted (`hasAll` + `hasOnly` on `create`, `affectedKeys().hasOnly` on `update`).
6. String and array fields enforce strict `.size()` bounds to prevent resource exhaustion attacks.

## 2. Adversarial "Dirty Dozen" Payloads (All Must Return PERMISSION_DENIED)
1. Unauthenticated read/write to `/users/{uid}/leads/{leadId}`.
2. Authenticated user reading or listing another user's `/users/{otherUid}/leads`.
3. Unverified email user (`email_verified: false`) attempting create/update.
4. Identity spoofing: setting `ownerUid` to another UID inside `/users/{myUid}/leads/{leadId}`.
5. Shadow field injection: adding `isAdmin: true` or `role: "superadmin"` on `UserProfile` or `SavedLead`.
6. ID poisoning: creating a lead with document ID `../../../../admin` or 500-char string.
7. Oversized payload / Denial of Wallet: submitting `notes` > 4000 chars or `painPoints` array with > 5 items.
8. Client timestamp spoofing: submitting `createdAt` in the past or future instead of `request.time`.
9. Immutable field tampering: updating `ownerUid`, `id`, or `createdAt` on an existing lead.
10. Invalid enum injection: setting `status: "ArbitraryStatus"` outside the allowed pipeline states.
11. Orphaned subcollection write: writing to `/users/{uid}/leads/{leadId}` before `/users/{uid}` profile exists.
12. Query trust bypass: executing a `list` query on another user's subcollection path.
