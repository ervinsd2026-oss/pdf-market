import { getCurrentUser, json } from "./_auth.js";

export async function onRequest({request,env}) {
  if (request.method !== "POST") return json({error:"Method not allowed."},405);
  try {
    const auth = await getCurrentUser(request,env); if (auth.error) return auth.error;
    let body; try { body = await request.json(); } catch { return json({error:"Invalid JSON body."},400); }
    const displayName = typeof body?.displayName === "string" ? body.displayName.trim() : "";
    const bio = typeof body?.bio === "string" ? body.bio.trim() : "";
    if (displayName.length < 2 || displayName.length > 80) return json({error:"Veikala nosaukumam jābūt 2–80 rakstzīmes garam."},400);
    if (bio.length > 500) return json({error:"Apraksts nedrīkst pārsniegt 500 rakstzīmes."},400);
    const existing = await env.DB.prepare("SELECT role FROM user WHERE id = ?").bind(auth.user.id).first();
    if (!existing) return json({error:"User not found."},404);
    if (existing.role === "admin") return json({seller:{status:"approved",displayName}});
    await env.DB.batch([
      env.DB.prepare("UPDATE user SET role = 'seller', updatedAt = ? WHERE id = ?").bind(Date.now(),auth.user.id),
      env.DB.prepare("INSERT INTO seller_profiles (user_id,display_name,bio,status,updated_at) VALUES (?,?,?,'pending',datetime('now')) ON CONFLICT(user_id) DO UPDATE SET display_name=excluded.display_name,bio=excluded.bio,updated_at=datetime('now')").bind(auth.user.id,displayName,bio)
    ]);
    return json({seller:{status:"pending",displayName}},201);
  } catch(error) { console.error("Seller application error:",error); return json({error:"Neizdevās izveidot pārdevēja kontu."},500); }
}
