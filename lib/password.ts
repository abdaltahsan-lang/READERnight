// Password hashing. Existing users keep their hashes:
//   $2a/$2b/$2y -> bcryptjs
//   $argon2...  -> @node-rs/argon2
// New registrations use argon2id.

import { compare as bcryptCompare } from "bcryptjs";
import { hash as argonHash, verify as argonVerify } from "@node-rs/argon2";

export const BCRYPT_PREFIXES = ["$2a$", "$2b$", "$2y$"];

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: "mismatch" | "unsupported" | "unavailable" };

export function hashPrefix(hash: string): "bcrypt" | "argon2" | "unknown" {
  if (BCRYPT_PREFIXES.some((p) => hash.startsWith(p))) return "bcrypt";
  if (hash.startsWith("$argon2")) return "argon2";
  return "unknown";
}

export async function hashPassword(password: string): Promise<string> {
  // 2 = Argon2id. The numeric value avoids an ambient const enum under isolatedModules.
  return argonHash(password, { algorithm: 2 });
}

export async function verifyPassword(password: string, stored: string): Promise<VerifyResult> {
  const kind = hashPrefix(stored);
  try {
    if (kind === "bcrypt") {
      return (await bcryptCompare(password, stored)) ? { ok: true } : { ok: false, reason: "mismatch" };
    }
    if (kind === "argon2") {
      return (await argonVerify(stored, password)) ? { ok: true } : { ok: false, reason: "mismatch" };
    }
    // Do not log or return the hash. Report the format only.
    return { ok: false, reason: "unsupported" };
  } catch {
    return { ok: false, reason: "unavailable" };
  }
}
