import { betterAuth } from "better-auth";

export async function onRequest(context) {
  const { request, env } = context;
  const origin = new URL(request.url).origin;

  if (!env.DB) {
    return Response.json({ error: "Authentication database is not configured." }, { status: 503 });
  }
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32) {
    return Response.json({ error: "Authentication secret is not configured." }, { status: 503 });
  }

  const auth = betterAuth({
    appName: "PDF Market",
    baseURL: origin,
    secret: env.BETTER_AUTH_SECRET,
    database: env.DB,
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      autoSignIn: true
    },
    user: {
      additionalFields: {
        role: {
          type: "string",
          required: false,
          defaultValue: "buyer",
          input: false
        },
        preferredLanguage: {
          type: "string",
          required: false,
          defaultValue: "lv",
          input: false
        }
      }
    },
    advanced: {
      ipAddress: {
        ipAddressHeaders: ["cf-connecting-ip"]
      },
      database: {
        generateId: "uuid"
      }
    },
    trustedOrigins: [origin, "https://pdf-market.pages.dev"]
  });

  return auth.handler(request);
}
