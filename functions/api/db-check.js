export async function onRequest({ env }) {
  try {
    const result = await env.DB.prepare(
      "SELECT COUNT(*) AS table_count FROM sqlite_master WHERE type = ? AND name NOT LIKE ?"
    ).bind("table", "sqlite_%").first();

    return Response.json({
      ok: true,
      database: "connected",
      tables: result?.table_count ?? 0
    }, {
      headers: { "Cache-Control": "no-store" }
    });
  } catch (error) {
    return Response.json({
      ok: false,
      error: "Database connection failed"
    }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
