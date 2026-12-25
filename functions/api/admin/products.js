import { getCurrentUser, json } from "../seller/_auth.js";

async function requireAdmin(request, env) {
  const auth = await getCurrentUser(request, env);
  if (auth.error) return { response: auth.error };
  const user = await env.DB.prepare("SELECT role FROM user WHERE id = ?").bind(auth.user.id).first();
  if (user?.role !== "admin") return { response: json({ error: "Administrator access required." }, 403) };
  return { user: auth.user };
}

export async function onRequest({ request, env }) {
  if (!["GET", "POST", "DELETE"].includes(request.method)) return json({ error: "Method not allowed." }, 405);
  try {
    const access = await requireAdmin(request, env);
    if (access.response) return access.response;
    if (request.method === "DELETE") {\n      let body; try { body = await request.json(); } catch { return json({ error: "Invalid JSON." }, 400); }\n      const id = String(body?.id || "");\n      if (!id) return json({ error: "Nav norādīts produkts." }, 400);\n      const files = await env.DB.prepare("SELECT pdf_object_key FROM product_translations WHERE product_id=?").bind(id).all();\n      const exists = await env.DB.prepare("SELECT id FROM products WHERE id=?").bind(id).first();\n      if (!exists) return json({ error: "Produkts nav atrasts." }, 404);\n      if (env.PRODUCTS_BUCKET) for (const file of (files.results || [])) if (file.pdf_object_key) await env.PRODUCTS_BUCKET.delete(file.pdf_object_key);\n      await env.DB.batch([env.DB.prepare("DELETE FROM product_translations WHERE product_id=?").bind(id),env.DB.prepare("DELETE FROM products WHERE id=?").bind(id)]);\n      return json({ ok: true, id });\n    }\n    if (request.method === "GET") {
      const result = await env.DB.prepare(`
        SELECT p.id, p.category, p.price_cents, p.currency, p.status, p.created_at,
          t.title, t.description, t.language,
          sp.display_name AS seller_name, sp.bio AS seller_bio,
          u.email AS seller_email, t.pdf_object_key
        FROM products p
        LEFT JOIN product_translations t ON t.product_id = p.id
        LEFT JOIN seller_profiles sp ON sp.user_id = p.seller_user_id
        LEFT JOIN user u ON u.id = p.seller_user_id
        ORDER BY CASE p.status WHEN 'pending' THEN 0 ELSE 1 END, p.created_at DESC
      `).all();
      return json({ products: (result.results || []).map(({pdf_object_key, ...p}) => ({...p, pdfUrl: "/api/admin/products/" + encodeURIComponent(p.id) + "/pdf"})) });
    }
    let body;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON." }, 400); }
    const id = String(body?.id || "");
    const status = String(body?.status || "");
    if (!id || !["approved", "rejected"].includes(status)) return json({ error: "Invalid product review action." }, 400);
    const product = await env.DB.prepare("SELECT id, seller_user_id, status FROM products WHERE id = ?").bind(id).first();
    if (!product) return json({ error: "Produkts nav atrasts." }, 404);
    if (product.status !== "pending") return json({ error: "Šis produkts vairs negaida pārbaudi." }, 409);
    await env.DB.prepare("UPDATE products SET status = ? WHERE id = ? AND status = 'pending'").bind(status, id).run();
    if (status === "approved") {
      await env.DB.prepare("UPDATE seller_profiles SET status = 'approved', updated_at = datetime('now') WHERE user_id = ? AND status = 'pending'").bind(product.seller_user_id).run();
    }
    return json({ ok: true, id, status });
  } catch (error) {
    console.error("Admin products API error:", error);
    return json({ error: "Neizdevās apstrādāt administrācijas pieprasījumu." }, 500);
  }
}