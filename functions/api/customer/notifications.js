import { getCurrentUser, json } from "../seller/_auth.js";

export async function onRequest({ request, env }) {
  if (request.method !== "GET") return json({ error: "Method not allowed." }, 405);
  try {
    const auth = await getCurrentUser(request, env);
    if (auth.error) return auth.error;

    const result = await env.DB.prepare(`
      SELECT o.id AS order_id, o.created_at, o.total_cents,
        oi.id AS item_id, oi.unit_price_cents, t.title
      FROM orders o
      INNER JOIN order_items oi ON oi.order_id = o.id
      LEFT JOIN product_translations t
        ON t.product_id = oi.product_id AND t.language = oi.language
      WHERE o.buyer_user_id = ? AND o.status = 'paid'
      ORDER BY o.created_at DESC
      LIMIT 50
    `).bind(auth.user.id).all();

    const notifications = (result.results || []).map((row) => ({
      id: "purchase-" + row.item_id,
      type: "purchase",
      title: "Pirkums apstiprināts",
      message: (row.title || "Tavs PDF produkts") + " ir apmaksāts un pieejams tavā pirkumu vēsturē.",
      date: row.created_at
    }));

    return json({ notifications });
  } catch (error) {
    console.error("Customer notifications API error:", error);
    return json({ error: "Neizdevās ielādēt klienta paziņojumus." }, 500);
  }
}
