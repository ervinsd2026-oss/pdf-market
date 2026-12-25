import { json } from "../../seller/_auth.js";

export async function onRequest({ request, env, params }) {
  if (request.method !== "GET") return json({ error: "Method not allowed." }, 405);
  if (!env.DB || !env.PRODUCTS_BUCKET) return json({ error: "PDF priekšskatījums nav pieejams." }, 503);
  try {
    const row = await env.DB.prepare(`
      SELECT t.pdf_object_key, t.title
      FROM products p
      INNER JOIN product_translations t ON t.product_id = p.id
      WHERE p.id = ? AND p.status = 'approved' AND t.pdf_object_key IS NOT NULL
      ORDER BY CASE WHEN t.language = 'lv' THEN 0 ELSE 1 END
      LIMIT 1
    `).bind(params.id).first();
    if (!row?.pdf_object_key) return json({ error: "PDF priekšskatījums nav atrasts." }, 404);
    const object = await env.PRODUCTS_BUCKET.get(row.pdf_object_key);
    if (!object) return json({ error: "PDF fails nav atrasts krātuvē." }, 404);
    const safeName = String(row.title || "produkts").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
    return new Response(object.body, { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="' + safeName + '-prieksskatijums.pdf"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "frame-ancestors 'self'"
    }});
  } catch (error) {
    console.error("Public PDF preview error:", error);
    return json({ error: "Neizdevās atvērt PDF priekšskatījumu." }, 500);
  }
}
