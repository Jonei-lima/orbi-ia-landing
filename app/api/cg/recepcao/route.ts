import { NextResponse } from "next/server";
import { supabase, getEvento, sendWhats, qrLer } from "../_lib";

// Recepção: lê o QR Code de entrada do convidado e registra a presença
export async function POST(req: Request) {
  try {
    const b = await req.json();
    const q = qrLer(String(b?.t || ""));
    if (!q) return NextResponse.json({ ok: false, error: "QR Code não reconhecido. Peça para a pessoa abrir o QR Code enviado pela Clara no WhatsApp." }, { status: 400 });

    const evento = await getEvento(q.slug);
    if (!evento) return NextResponse.json({ ok: false, error: "Este QR Code é de um jantar que não existe mais." }, { status: 404 });

    const { data: c } = await supabase.from("cg_contatos").select("*").eq("whatsapp", q.whatsapp).maybeSingle();
    if (!c) return NextResponse.json({ ok: false, error: "Convidado não encontrado na lista." }, { status: 404 });

    const { data: pres } = await supabase.from("cg_presencas").select("status,checkin_em").eq("evento_id", evento.id).eq("contato_id", c.id).maybeSingle();
    const jaEntrou = pres?.status === "presente" && pres?.checkin_em ? pres.checkin_em : null;

    if (!jaEntrou) {
      const { error } = await supabase.from("cg_presencas").upsert(
        { evento_id: evento.id, contato_id: c.id, status: "presente", checkin_em: new Date().toISOString() },
        { onConflict: "evento_id,contato_id" }
      );
      if (error) throw error;
      const primeiro = String(c.nome || "").split(" ")[0];
      await sendWhats(q.whatsapp,
        `${primeiro ? "Que bom ter você aqui, " + primeiro + "!" : "Que bom ter você aqui!"} Aqui é a Clara, do *Projeto Cozinha Gourmet*. Sua chegada está registrada.\n\n` +
        `Aproveite a noite: boa comida, boas conversas e novas conexões. 🥂` +
        (c.consentimento_imagem === false ? `` : `\n\nLembrando que a noite está sendo gravada para a websérie do programa.`));
    }

    const { count } = await supabase.from("cg_presencas").select("id", { count: "exact", head: true }).eq("evento_id", evento.id).eq("status", "presente");

    return NextResponse.json({
      ok: true, jaEntrou,
      nome: c.nome || "", perfil: c.perfil || null, instagram: c.instagram || null,
      restricao: c.restricao || null, restricao_obs: c.restricao_obs || null,
      semImagem: c.consentimento_imagem === false,
      evento: evento.titulo, presentes: count ?? null,
    });
  } catch (e) {
    console.error("CG recepcao", e);
    return NextResponse.json({ ok: false, error: "Não foi possível registrar agora. Tente de novo." }, { status: 500 });
  }
}
