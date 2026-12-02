import { NextResponse } from "next/server";
import { supabase } from "../_lib";

// Painel da equipe (Jonei, Vini, Coradini): tarefas, prazos e histórico. Só com a senha do link.
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const k = new URL(req.url).searchParams.get("k") || "";
  if (!k) return NextResponse.json({ ok: false }, { status: 401 });
  const { data, error } = await supabase.rpc("cg_painel_equipe", { p_token: k });
  if (error) {
    console.error("CG painel equipe", error);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
  if (!data || !(data as { ok?: boolean }).ok) return NextResponse.json({ ok: false }, { status: 401 });
  // Comprovantes ficam em bucket privado: gera links temporários (1 hora) só para quem tem o link do painel
  const fin = (data as { financeiro?: { ultimos?: { comprovante?: string | null; comprovante_url?: string }[] } }).financeiro;
  if (fin?.ultimos?.length) {
    await Promise.all(
      fin.ultimos.map(async (g) => {
        if (!g.comprovante) return;
        const { data: s } = await supabase.storage.from("cg-comprovantes").createSignedUrl(g.comprovante, 3600);
        if (s?.signedUrl) g.comprovante_url = s.signedUrl;
        delete g.comprovante;
      })
    );
  }
  return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
}
