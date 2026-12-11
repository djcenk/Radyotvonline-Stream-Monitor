import assert from "node:assert/strict";
import { ownerForImport, stringId, textField } from "./backupImport.ts";

const known = new Set(["admin-new"]);

assert.equal(
  ownerForImport(true, "admin-new", "user-from-old-install", known),
  "admin-new",
  "unknown backup user is reassigned to the importer"
);

assert.equal(
  ownerForImport(true, "admin-new", "admin-new", known),
  "admin-new",
  "known user id is preserved"
);

assert.equal(
  ownerForImport(false, "member-1", "someone-else", known),
  "member-1",
  "non-admin imports always land on the signed-in user"
);

assert.equal(stringId(42), "42");
assert.equal(stringId("  abc  "), "abc");
assert.equal(stringId(null), "");

assert.equal(
  textField({ pushoverUserKey: "k", email: "a@b.c" }, ["pushoverKey", "pushoverUserKey"]),
  "k"
);

console.log("backupImport tests passed");
