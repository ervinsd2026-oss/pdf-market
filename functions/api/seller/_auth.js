import { betterAuth } from "better-auth";

export const json = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export async function getCurrentUser(request, env) {
  if (!env.DB) return { error: json({ error: "Database is not configured." }, 503) };
  const secret = env.BETTER_AUTH_SECRET || (typeof process !== "undefined" ? process.env?.BETTER_AUTH_SECRET : undefined);
  if (!secret || secret.length < 32) return { error: json({ error: "Authentication is not configured." }, 503) };
  const origin = new URL(request.url).origin;
  const auth = betterAuth({ appName: "PDF Market", baseURL: origin, secret, database: env.DB,
    emailAndPassword: { enabled: true, minPasswordLength: 10, maxPasswordLength: 128 },
    user: { additionalFields: { role: { type: "string", required: false, defaultValue: "buyer", input: false }, preferredLanguage: { type: "string", required: false, defaultValue: "lv", input: false } } },
    advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] }, database: { generateId: "uuid" } },
    trustedOrigins: [origin, "https://pdf-market.pages.dev"]
  });
  const session = await auth.api.getSession({ headers: request.headers });
  return session?.user?.id ? { user: session.user } : { error: json({ error: "Authentication required." }, 401) };
}
