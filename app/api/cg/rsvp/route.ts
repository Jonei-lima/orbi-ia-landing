import { NextResponse } from "next/server";
import { supabase, whatsBR, insta, getEvento, sendWhats, quando, perfilDe, semColunaPerfil, restricaoDe, qrToken, qrPng, sendWhatsImagem } from "../_lib";

// Grupos com limite de lugares por jantar (o limite vem do banco)
const GRUPOS: Record<string, string> = { profissionais: "profissionais de arquitetura, design e engenharia", influenciadores: "influenciadores", equipe_lar: "a equipe da Lar Brasileiro" };
function textoEspera(primeiro: string, data: string, motivo?: string, limite?: number) {
  const g = GRUPOS[motivo || ""];
  const pergunta = "Se houver alguma desistência, você quer que eu te avise para decidir se ainda quer ir? É só me responder por aqui.";
  if (g && limite) {
    return `Oi, ${primeiro}! Aqui é a Clara, do *Projeto Cozinha Gourmet*. Obrigada pelo carinho em confirmar! Para manter a mesa equilibrada, o jantar de ${data} tem ${limite} lugares para ${g}, e eles já foram preenchidos.\n\n${pergunta}`;
  }
  return `Oi, ${primeiro}! Aqui é a Clara, do *Projeto Cozinha Gourmet*. Obrigada pelo carinho em confirmar! Os lugares do jantar de ${data} já foram preenchidos.\n\n${pergunta}`;
}

// Dados públicos do jantar para a página de confirmação (?e=slug; sem slug, o próximo jantar ativo)
export async function GET(req: Request) {
  const slug = new URL(req.url).searchParams.get("e") || "";
  const ev = await getEvento(slug.slice(0, 40));
  if (!ev) return NextResponse.json({ ok: false }, { status: 404 });
  const { titulo, data_hora, local, endereco, maps_url } = ev;
  return NextResponse.json({ ok: true, evento: { titulo, data_hora, local, endereco, maps_url } }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  try {
    const b = await req.json();
    if (b?.site) return NextResponse.json({ ok: true }); // honeypot anti-spam

    const nome = String(b?.nome || "").trim().slice(0, 120);
    const instagram = insta(String(b?.instagram || "")).slice(0, 60);
    const whatsapp = whatsBR(String(b?.whatsapp || ""));
    const email = String(b?.email || "").trim().slice(0, 160);
    const consent = !!b?.consentimento;
    const status = b?.status === "recusado" ? "recusado" : "confirmado";

    if (String(b?.whatsapp || "").trim() && !whatsapp) {
      return NextResponse.json({ ok: false, error: "Confira o WhatsApp: digite o DDD e o número completo, por exemplo (19) 99999-9999." }, { status: 400 });
    }
    if (!nome || !instagram || !whatsapp || !consent) {
      return NextResponse.json({ ok: false, error: "Preencha nome, Instagram, WhatsApp e aceite os termos." }, { status: 400 });
    }

    const evento = await getEvento(String(b?.evento || ""));
    if (!evento) return NextResponse.json({ ok: false, error: "Evento não encontrado." }, { status: 404 });

    const { perfil, tipo } = perfilDe(b?.perfil, b?.perfil_outro);
    const base: Record<string, unknown> = { whatsapp, nome, instagram, email: email || null, origem: "formulario", consentimento_lgpd: true, consentimento_imagem: true };
    if (tipo) base.tipo = tipo;
    const salvar = (dados: Record<string, unknown>) =>
      supabase.from("cg_contatos").upsert(dados, { onConflict: "whatsapp" }).select("id").single();
    let { data: contato, error: e1 } = await salvar(perfil ? { ...base, perfil } : base);
    if (e1 && semColunaPerfil(e1)) ({ data: contato, error: e1 } = await salvar(base));
    if (e1 || !contato) throw e1;

    // Restrição alimentar (ignora se as colunas ainda não existirem no banco)
    const restricao = restricaoDe(b?.restricao);
    const restricaoObs = String(b?.restricao_obs || "").trim().slice(0, 200) || null;
    if (status === "confirmado") {
      await supabase.from("cg_contatos").update({ restricao, restricao_obs: restricaoObs }).eq("id", contato.id);
    }

    // Presença com lotação (função do banco); se ainda não existir, grava do jeito antigo
    let statusFinal: string = status;
    let vaga: { whatsapp?: string; texto?: string } = {};
    let motivo: string | undefined; let limite: number | undefined;
    const { data: antes } = await supabase.from("cg_presencas").select("status").eq("evento_id", evento.id).eq("contato_id", contato.id).maybeSingle();
    const { data: pres, error: ep } = await supabase.rpc("cg_presenca_site", { p_whatsapp: whatsapp, p_slug: evento.slug, p_status: status });
    if (!ep && pres && !pres.erro) {
      statusFinal = pres.status || status;
      vaga = { whatsapp: pres.vaga_whatsapp || undefined, texto: pres.vaga_texto || undefined };
      motivo = pres.motivo || undefined; limite = pres.limite || undefined;
    } else {
      const { error: e2 } = await supabase.from("cg_presencas").upsert(
        { evento_id: evento.id, contato_id: contato.id, status, confirmado_em: status === "confirmado" ? new Date().toISOString() : null },
        { onConflict: "evento_id,contato_id" }
      );
      if (e2) throw e2;
    }

    const primeiro = nome.split(" ")[0];
    if (statusFinal === "confirmado") {
      await sendWhats(
        whatsapp,
        `Oi, ${primeiro}! Aqui é a Clara, do *Projeto Cozinha Gourmet*. Sua presença está confirmada.\n\n${quando(evento.data_hora)}\n${evento.local} · ${evento.endereco}\n${evento.maps_url || ""}\n\nTraje: esporte fino. Logo abaixo vai o seu *QR Code de entrada*: no dia, é só mostrar na recepção.\n\nSalve este número: é por aqui que mando os lembretes. E siga o programa no Instagram para acompanhar os bastidores: instagram.com/programacozinhagourmet\n\nTe esperamos!`
      );
      await sendWhatsImagem(whatsapp, await qrPng(qrToken(evento.slug, whatsapp)),
        `${primeiro}, este é o seu QR Code de entrada do *Cozinha Gourmet*. Mostre na recepção no dia do jantar.`);
    } else if (statusFinal === "lista_espera") {
      await sendWhats(whatsapp, textoEspera(primeiro, quando(evento.data_hora), motivo, limite));
    }
    if (vaga.whatsapp && vaga.texto) await sendWhats(vaga.whatsapp, vaga.texto);

    const admin = process.env.CG_ADMIN_NUMBER;
    const rotulo = statusFinal === "confirmado" ? "nova confirmação"
      : statusFinal === "lista_espera" ? (GRUPOS[motivo || ""] ? `lista de espera (${limite} lugares para ${GRUPOS[motivo || ""]} já preenchidos)` : "lista de espera (lotado)")
      : "recusa";
    const rest = statusFinal === "confirmado" && (restricao || restricaoObs) ? `\nRestrição alimentar: ${[restricao, restricaoObs].filter(Boolean).join(" · ")}` : "";
    const repetida = !!antes && antes.status === statusFinal;
    const diaEv = new Date(evento.data_hora).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
    const jantar = `${diaEv} · ${evento.local || evento.titulo || evento.slug}`;
    if (admin) await sendWhats(admin, `Cozinha Gourmet · ${repetida ? rotulo + " (repetida: já constava assim)" : rotulo}\nJantar: ${jantar}\n${nome}${perfil ? " · " + perfil : ""}\n${instagram} · wa.me/${whatsapp}${rest}`);

    const aviso = statusFinal === "lista_espera" && GRUPOS[motivo || ""]
      ? `Este jantar tem ${limite} lugares para ${GRUPOS[motivo || ""]}, e eles já foram preenchidos. A Clara vai te perguntar no WhatsApp se você quer ser avisado(a) caso alguém desista.`
      : undefined;
    const qr = statusFinal === "confirmado" ? qrToken(evento.slug, whatsapp) : undefined;
    return NextResponse.json({ ok: true, nome: primeiro, status: statusFinal, aviso, qr });
  } catch (e) {
    console.error("CG rsvp", e);
    return NextResponse.json({ ok: false, error: "Não foi possível salvar agora. Tente de novo em instantes." }, { status: 500 });
  }
}
