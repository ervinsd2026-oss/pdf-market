export async function onRequest({ env }) {
  const secret = env?.BETTER_AUTH_SECRET;
  const processSecret =
    typeof process !== "undefined" ? process.env?.BETTER_AUTH_SECRET : undefined;

  return Response.json({
    ok: Boolean(secret && secret.length >= 32),
    envSecretPresent: Boolean(secret),
    envSecretLength: typeof secret === "string" ? secret.length : 0,
    processSecretPresent: Boolean(processSecret),
    processSecretLength:
      typeof processSecret === "string" ? processSecret.length : 0,
    databasePresent: Boolean(env?.DB)
  });
}
