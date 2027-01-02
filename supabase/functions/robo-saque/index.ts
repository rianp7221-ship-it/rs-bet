// robo-saque — chamado pelo celular-robô (app robo-android) que paga os saques pelo app da Efí.
//   GET  ?t=ROBO_TOKEN                      → próximo saque da fila automática (ou {"id":0} se não houver)
//   POST ?t=ROBO_TOKEN&id=123&ok=1&info=... → resultado do pagamento (ok=0 pausa o robô e avisa no WhatsApp)
// Publicar com --no-verify-jwt. Secret: ROBO_TOKEN.
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const json = (b: unknown, status = 200) => Response.json(b, { status });

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const token = Deno.env.get("ROBO_TOKEN");
  if (!token || (u.searchParams.get("t") ?? req.headers.get("x-robo-token")) !== token) return json({ error: "token" }, 403);
  if (req.method === "GET") {
    const { data, error } = await sb.rpc("robo_saque_proximo");
    if (error) return json({ error: error.message }, 500);
    const s = data?.[0];
    if (!s) return json({ id: 0 });
    return json({ ...s, valor: Number(s.valor).toFixed(2), valor_br: "R$ " + Number(s.valor).toFixed(2).replace(".", ",") });
  }
  if (req.method === "POST") {
    const id = Number(u.searchParams.get("id"));
    if (!id) return json({ error: "id" }, 400);
    const ok = u.searchParams.get("ok") === "1";
    const { data, error } = await sb.rpc("robo_saque_resultado", { p_tx: id, p_ok: ok, p_info: (u.searchParams.get("info") ?? "").slice(0, 300) });
    if (error) return json({ error: error.message }, 500);
    return json({ result: data });
  }
  return json({ error: "method" }, 405);
});
