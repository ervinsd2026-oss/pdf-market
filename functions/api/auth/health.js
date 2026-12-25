export async function onRequest({ env }) {
  const secret = env?.BETTER_AUTH_SECRET;
  const processSecret =
    typeof process !== "undefined" ? process.env?.BETTER_AUTH_SECRET : undefined;

  return Response.json({
    ok: Boolean((secret || processSecret) && (secret || processSecret).length >= 32),
    databasePresent: Boolean(env?.DB)
  }, {
    headers: {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}
