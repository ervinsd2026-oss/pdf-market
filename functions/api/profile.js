import { betterAuth } from "better-auth";

const json = (data, status = 200) =>
  Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });

async function getCurrentUser(request, env) {
  if (!env.DB) return { error: json({ error: "Database is not configured." }, 503) };

  const secret =
    env.BETTER_AUTH_SECRET ||
    (typeof process !== "undefined" ? process.env?.BETTER_AUTH_SECRET : undefined);

  if (!secret || secret.length < 32) {
    return { error: json({ error: "Authentication is not configured." }, 503) };
  }

  const origin = new URL(request.url).origin;
  const auth = betterAuth({
    appName: "PDF Market",
    baseURL: origin,
    secret,
    database: env.DB,
    emailAndPassword: { enabled: true, minPasswordLength: 10, maxPasswordLength: 128 },
    user: {
      additionalFields: {
        role: { type: "string", required: false, defaultValue: "buyer", input: false },
        preferredLanguage: { type: "string", required: false, defaultValue: "lv", input: false }
      }
    },
    advanced: {
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      database: { generateId: "uuid" }
    },
    trustedOrigins: [origin, "https://pdf-market.pages.dev"]
  });

  const result = await auth.api.getSession({ headers: request.headers });
  if (!result?.user?.id) {
    return { error: json({ error: "Authentication required." }, 401) };
  }

  return { user: result.user };
}

export async function onRequest({ request, env }) {
  if (request.method !== "GET" && request.method !== "PATCH") {
    return json({ error: "Method not allowed." }, 405);
  }

  try {
    const session = await getCurrentUser(request, env);
    if (session.error) return session.error;

    if (request.method === "GET") {
      const user = await env.DB.prepare(
        "SELECT id, name, email, role, preferredLanguage, createdAt FROM user WHERE id = ?"
      ).bind(session.user.id).first();

      if (!user) return json({ error: "User not found." }, 404);
      return json({ user });
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return json({ error: "Invalid JSON body." }, 400);
    }

    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return json({ error: "Profile data must be a JSON object." }, 400);
    }

    const fields = [];
    const values = [];

    if (Object.hasOwn(payload, "name")) {
      if (typeof payload.name !== "string" || payload.name.trim().length < 1 || payload.name.trim().length > 80) {
        return json({ error: "Name must contain 1–80 characters." }, 400);
      }
      fields.push("name = ?");
      values.push(payload.name.trim());
    }

    if (Object.hasOwn(payload, "preferredLanguage")) {
      if (!["lv", "en", "ru"].includes(payload.preferredLanguage)) {
        return json({ error: "Language must be lv, en or ru." }, 400);
      }
      fields.push("preferredLanguage = ?");
      values.push(payload.preferredLanguage);
    }

    if (!fields.length) {
      return json({ error: "No supported profile fields were provided." }, 400);
    }

    fields.push("updatedAt = ?");
    values.push(Date.now(), session.user.id);

    await env.DB.prepare(
      `UPDATE user SET ${fields.join(", ")} WHERE id = ?`
    ).bind(...values).run();

    const user = await env.DB.prepare(
      "SELECT id, name, email, role, preferredLanguage, createdAt FROM user WHERE id = ?"
    ).bind(session.user.id).first();

    return json({ user });
  } catch (error) {
    console.error("Profile API error:", error);
    return json({ error: "Unable to process profile request." }, 500);
  }
}
