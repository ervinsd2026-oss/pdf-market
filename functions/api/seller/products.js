import { getCurrentUser, json } from "./_auth.js";

const categories = new Set(["children-learning","money-budget","planners-organization","weddings-celebrations","home-family"]);
const MAX_PDF_BYTES = 25 * 1024 * 1024;

export async function onRequest({request,env}) {
  if (request.method !== "GET" && request.method !== "POST" && request.method !== "DELETE") return json({error:"Method not allowed."},405);
  try {
    const auth = await getCurrentUser(request,env); if (auth.error) return auth.error;
    const user = await env.DB.prepare("SELECT role FROM user WHERE id = ?").bind(auth.user.id).first();
    if (!user) return json({error:"Lietotājs nav atrasts."},404);
    if (request.method !== "DELETE" && request.method === "GET" && !["seller","admin"].includes(user.role)) return json({error:"Pārdevēja profils vēl nav izveidots."},403);
    const seller = await env.DB.prepare("SELECT status FROM seller_profiles WHERE user_id = ?").bind(auth.user.id).first();
    if (seller?.status === "suspended" && user.role !== "admin") return json({error:"Pārdevēja konts ir apturēts."},403);
    if (request.method === "DELETE") {
      const id = new URL(request.url).searchParams.get("id");
      if (!id) return json({error:"Nav norādīts produkts."},400);
      const product = await env.DB.prepare("SELECT id,seller_user_id FROM products WHERE id=?").bind(id).first();
      if (!product) return json({error:"Produkts nav atrasts."},404);
      if (user.role !== "admin" && product.seller_user_id !== auth.user.id) return json({error:"Vari dzēst tikai savus produktus."},403);
      const files = await env.DB.prepare("SELECT pdf_object_key FROM product_translations WHERE product_id=?").bind(id).all();
      if (env.PRODUCTS_BUCKET) for (const file of (files.results || [])) if (file.pdf_object_key) await env.PRODUCTS_BUCKET.delete(file.pdf_object_key);
      await env.DB.batch([
        env.DB.prepare("DELETE FROM product_translations WHERE product_id=?").bind(id),
        env.DB.prepare("DELETE FROM products WHERE id=?").bind(id)
      ]);
      return json({ok:true,id});
    }
    if (request.method === "GET") {
      const rows = await env.DB.prepare("SELECT p.id,p.category,p.price_cents,p.status,p.created_at,t.title,t.description,t.language FROM products p LEFT JOIN product_translations t ON t.product_id=p.id WHERE p.seller_user_id=? ORDER BY p.created_at DESC").bind(auth.user.id).all();
      return json({sellerStatus:seller?.status || "approved",products:rows.results || []});
    }
    if (!env.PRODUCTS_BUCKET) return json({error:"PDF failu glabātuve nav konfigurēta."},503);
    let form; try { form = await request.formData(); } catch { return json({error:"Invalid multipart form."},400); }
    const displayName = String(form.get("displayName") || auth.user.name || "").trim();
    const bio = String(form.get("bio") || "").trim();
    const title = String(form.get("title") || "").trim();
    const description = String(form.get("description") || "").trim();
    const category = String(form.get("category") || "");
    const priceRaw = String(form.get("price") ?? "").trim();
    const priceValue = Number(priceRaw);
    const file = form.get("pdf");
    if (displayName.length < 2 || displayName.length > 80) return json({error:"Veikala nosaukumam jābūt 2–80 rakstzīmes garam."},400);
    if (bio.length > 500) return json({error:"Apraksts nedrīkst pārsniegt 500 rakstzīmes."},400);
    if (title.length < 3 || title.length > 120) return json({error:"Produkta nosaukumam jābūt 3–120 rakstzīmes garam."},400);
    if (description.length < 20 || description.length > 4000) return json({error:"Aprakstam jābūt 20–4000 rakstzīmes garam."},400);
    if (!categories.has(category)) return json({error:"Izvēlēta nederīga kategorija."},400);
    if (!/^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,2})?$/.test(priceRaw) || !Number.isFinite(priceValue) || priceValue < 0 || priceValue > 500) return json({error:"Cena jānorāda no 0 līdz 500 EUR ar ne vairāk kā 2 zīmēm aiz komata."},400);
    if (!file || typeof file.arrayBuffer !== "function" || file.size < 8 || file.size > MAX_PDF_BYTES) return json({error:"PDF faila izmēram jābūt no 8 baitiem līdz 25 MB."},400);
    const bytes = await file.arrayBuffer();
    const signature = new Uint8Array(bytes.slice(0,5));
    if (String.fromCharCode(...signature) !== "%PDF-") return json({error:"Fails nav derīgs PDF dokuments."},400);
    const productId = crypto.randomUUID();
    const translationId = crypto.randomUUID();
    const objectKey = "products/" + auth.user.id + "/" + productId + ".pdf";
    await env.PRODUCTS_BUCKET.put(objectKey,bytes,{httpMetadata:{contentType:"application/pdf",cacheControl:"private, no-store"},customMetadata:{productId,sellerId:auth.user.id}});
    try {
      await env.DB.batch([
        env.DB.prepare("UPDATE user SET role = CASE WHEN role = 'admin' THEN role ELSE 'seller' END, updatedAt = ? WHERE id = ?").bind(Date.now(),auth.user.id),
        env.DB.prepare("INSERT INTO seller_profiles (user_id,display_name,bio,status,updated_at) VALUES (?,?,?,'pending',datetime('now')) ON CONFLICT(user_id) DO UPDATE SET display_name=excluded.display_name,bio=excluded.bio,updated_at=datetime('now')").bind(auth.user.id,displayName,bio),
        env.DB.prepare("INSERT INTO products (id,seller_user_id,category,price_cents,currency,status) VALUES (?,?,?,?,'EUR','pending')").bind(productId,auth.user.id,category,Math.round(priceValue*100)),
        env.DB.prepare("INSERT INTO product_translations (id,product_id,language,title,description,pdf_object_key) VALUES (?,?,?,?,?,?)").bind(translationId,productId,auth.user.preferredLanguage || "lv",title,description,objectKey)
      ]);
    } catch (error) { await env.PRODUCTS_BUCKET.delete(objectKey); throw error; }
    return json({product:{id:productId,title,status:"pending"}},201);
  } catch(error) { console.error("Seller products API error:",error); return json({error:"Neizdevās apstrādāt produkta pieprasījumu."},500); }
}
