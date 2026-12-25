import { getCurrentUser, json } from "../seller/_auth.js";

export async function onRequest({ request, env }) {
  if (request.method !== "GET") return json({ error: "Method not allowed." }, 405);
  try {
    const auth = await getCurrentUser(request, env);
    if (auth.error) return auth.error;
    const user = await env.DB.prepare("SELECT role FROM user WHERE id = ?").bind(auth.user.id).first();
    if (!user || !["seller", "admin"].includes(user.role)) return json({ error: "Seller access required." }, 403);

    const products = await env.DB.prepare(`
      SELECT p.id, p.status, p.created_at, t.title
      FROM products p
      LEFT JOIN product_translations t ON t.product_id = p.id
      WHERE p.seller_user_id = ?
      ORDER BY p.created_at DESC
    `).bind(auth.user.id).all();

    const sales = await env.DB.prepare(`
      SELECT oi.id, oi.product_id, oi.unit_price_cents, o.created_at, t.title
      FROM order_items oi
      INNER JOIN orders o ON o.id = oi.order_id
      LEFT JOIN product_translations t ON t.product_id = oi.product_id
      WHERE oi.seller_user_id = ? AND o.status = 'paid'
      ORDER BY o.created_at DESC
    `).bind(auth.user.id).all();

    const notifications = [];
    for (const p of products.results || []) {
      const title = p.title || "Produkts";
      const status = p.status;
      if (status === "pending") notifications.push({ id: "product-" + p.id, type: "pending", title: "Produkts gaida izskatīšanu", message: title + " ir saņemts un gaida administratora pārbaudi.", date: p.created_at });
      else if (status === "approved") notifications.push({ id: "product-" + p.id, type: "approved", title: "Produkts apstiprināts", message: title + " ir apstiprināts un publicēts katalogā.", date: p.created_at });
      else if (status === "rejected") notifications.push({ id: "product-" + p.id, type: "rejected", title: "Produkts noraidīts", message: title + " netika apstiprināts. Sazinies ar atbalstu, ja nepieciešams skaidrojums.", date: p.created_at });
    }
    for (const sale of sales.results || []) notifications.push({ id: "sale-" + sale.id, type: "sale", title: "Pārdots produkts!", message: (sale.title || "Tavs produkts") + " ir nopirkts. Summa: €" + (Number(sale.unit_price_cents || 0) / 100).toFixed(2) + ".", date: sale.created_at });
    notifications.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    return json({ notifications });
  } catch (error) {
    console.error("Seller notifications API error:", error);
    return json({ error: "Neizdevās ielādēt pārdevēja paziņojumus." }, 500);
  }
}
