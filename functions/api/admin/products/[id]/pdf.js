import { getCurrentUser, json } from "../../../seller/_auth.js";

export async function onRequest({ request, env, params }) {
  try {
    const auth = await getCurrentUser(request, env);
    if (auth.error) return auth.error;
    const user = await env.DB.prepare("SELECT role FROM user WHERE id = ?").bind(auth.user.id).first();
    if (user?.role !== "admin") return json({ error: "Administrator access required." }, 403);
    const row = await env.DB.prepare("SELECT t.pdf_object_key, t.title FROM product_translations t WHERE t.product_id = ? LIMIT 1").bind(params.id).first();
    if (!row?.pdf_object_key) return json({ error: "PDF fails nav atrasts." }, 404);
    const object = await env.PRODUCTS_BUCKET.get(row.pdf_object_key);
    if (!object) return json({ error: "PDF fails nav atrasts krātuvē." }, 404);
    const safeName = String(row.title || "produkts").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 80);
    return new Response(object.body, { headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": 'inline; filename="' + safeName + '.pdf"',
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff"
    }});
  } catch (error) {
    console.error("Admin PDF preview error:", error);
    return json({ error: "Neizdevās atvērt PDF failu." }, 500);
  }
}