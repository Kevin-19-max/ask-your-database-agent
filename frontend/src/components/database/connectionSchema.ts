import { z } from "zod";

/** Characters that indicate connection-string or option injection. */
const CONN_STRING = /(:\/\/|[=;?&\s'"\\])/;

const part = (label: string) =>
  z
    .string()
    .trim()
    .min(1, `${label} is required.`)
    .max(255, `${label} is too long.`)
    .refine((v) => !CONN_STRING.test(v), `Enter only the ${label.toLowerCase()}, not a connection string or options.`);

export function connectionSchema(requirePassword: boolean) {
  return z.object({
    host: part("Host").refine((v) => !v.includes("/") && !v.includes("@"), "Enter only the host name or IP address."),
    port: z
      .string()
      .trim()
      .regex(/^\d+$/, "Port must be a whole number.")
      .refine((v) => {
        const n = Number(v);
        return n >= 1 && n <= 65535;
      }, "Port must be between 1 and 65535."),
    database: part("Database"),
    username: part("Username"),
    password: requirePassword
      ? z.string().min(1, "Password is required for a new connection.").max(1024)
      : z.string().max(1024),
  });
}

export type ConnectionFormValues = z.infer<ReturnType<typeof connectionSchema>>;

export function readOnlySchema() {
  return z.object({
    username: part("Username"),
    password: z.string().min(1, "Password is required.").max(1024),
  });
}

export type ReadOnlyFormValues = z.infer<ReturnType<typeof readOnlySchema>>;

/**
 * Non-reversible fingerprint (FNV-1a) of the tested values, so the UI can
 * tell whether the current form still matches a passed test without keeping
 * a second copy of the password.
 */
export function fingerprint(values: readonly string[]): string {
  let h = 0x811c9dc5;
  for (const ch of values.join("\u0000")) {
    h ^= ch.codePointAt(0) ?? 0;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16);
}
