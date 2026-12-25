import { json } from "./seller/_auth.js";

const categories = new Set([
  "children-learning",
  "money-budget",
  "planners-organization",
  "weddings-celebrations",
  "home-family"
]);
const languages = new Set(["lv", "en", "ru"]);

export async function onRequest({ request, env }) {
  if (request.method !== "GET") return json({ error: "Method not allowed." }, 405);
  if (!env.DB) return json({ error: "Database is not configured." }, 503);

  try {
    const url = new URL(request.url);
    const category = url.searchParams.get("category");
    const language = url.searchParams.get("language") || "lv";
    const search = (url.searchParams.get("q") || "").trim().slice(0, 100);

    if (category && !categories.has(category)) {
      return json({ error: "Invalid category." }, 400);
    }
    if (!languages.has(language)) {
      return json({ error: "Invalid language." }, 400);
    }

    const conditions = ["p.status = 'approved'"];
    const values = [];

    if (category) {
      conditions.push("p.category = ?");
      values.push(category);
    }
    if (search) {
      conditions.push("(LOWER(t.title) LIKE ? OR LOWER(t.description) LIKE ?)");
      const term = "%" + search.toLowerCase() + "%";
      values.push(term, term);
    }

    const result = await env.DB.prepare(`
      SELECT p.id, p.category, p.price_cents, p.currency, p.created_at,
        t.title, t.description, t.language,
        sp.display_name AS seller_name
      FROM products p
      INNER JOIN product_translations t ON t.product_id = p.id
        AND t.language = (
          SELECT t2.language FROM product_translations t2
          WHERE t2.product_id = p.id AND t2.language IN (?, 'lv')
          ORDER BY CASE WHEN t2.language = ? THEN 0 ELSE 1 END
          LIMIT 1
        )
      LEFT JOIN seller_profiles sp ON sp.user_id = p.seller_user_id
      WHERE ${conditions.join(" AND ")}
      ORDER BY p.created_at DESC
      LIMIT 100
    `).bind(language, language, ...values).all();

    return json({
      products: result.results || [],
      count: (result.results || []).length,
      language
    });
  } catch (error) {
    console.error("Public products API error:", error);
    return json({ error: "Unable to load products." }, 500);
  }
}
