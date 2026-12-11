/** Pure helpers for backup import. No secrets, no I/O. */

export function stringId(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

/**
 * Contacts and streams are listed per user. A backup from another install
 * carries that install's user id. Admins see every stream, but the contacts
 * API only returns rows owned by the signed-in user, so those contacts vanish.
 * If the backup user does not exist here, attach the row to the importer.
 * Known users are left on their own account.
 */
export function ownerForImport(
  isAdmin: boolean,
  importerId: string,
  rawUserId: unknown,
  knownUserIds: Set<string>
): string {
  if (!isAdmin) return importerId;
  const raw = stringId(rawUserId);
  if (raw && knownUserIds.has(raw)) return raw;
  return importerId;
}

export function textField(raw: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = raw[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}
