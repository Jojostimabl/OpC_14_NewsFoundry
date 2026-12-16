const noCache = { "Cache-Control": "no-store" };
type Context = { params: Promise<{ path?: string[] }> };

async function forward(request: Request, context: Context) {
  const { path = [] } = await context.params;
  const suffix = path.join("/");
  const isReview = /^\d+\/reviews$/.test(suffix);
  const allowed = request.method === "GET"
    ? suffix === "" || suffix === "reviews" || /^\d+$/.test(suffix)
    : suffix === "" || /^\d+\/messages$/.test(suffix) || isReview;
  if (!allowed) return Response.json({ detail: "Route inconnue." }, { status: 404, headers: noCache });
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ") || authorization.length > 4096)
    return Response.json({ detail: "Authentification requise." }, { status: 401, headers: noCache });
  let body: string | undefined;
  if (request.method === "POST") {
    try {
      const data = await request.json();
      const field = suffix ? "content" : "title";
      const maximum = isReview ? 160 : suffix ? 10000 : 100;
      if (!data || typeof data[field] !== "string" || !data[field].trim() || data[field].length > maximum)
        return Response.json({ detail: "Données invalides." }, { status: 422, headers: noCache });
      body = JSON.stringify({ [field]: data[field].trim() });
    } catch {
      return Response.json({ detail: "Données invalides." }, { status: 422, headers: noCache });
    }
  }
  const base = process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8014";
  try {
    const path = suffix === "reviews" ? "/reviews" : "/chats" + (suffix ? "/" + suffix : "");
    const response = await fetch(base + path, {
      method: request.method, headers: { Authorization: authorization, "Content-Type": "application/json" },
      body, cache: "no-store", signal: AbortSignal.timeout(55000),
    });
    return Response.json(await response.json(), { status: response.status, headers: noCache });
  } catch {
    return Response.json({ detail: "Service indisponible." }, { status: 503, headers: noCache });
  }
}
export const GET = forward;
export const POST = forward;
