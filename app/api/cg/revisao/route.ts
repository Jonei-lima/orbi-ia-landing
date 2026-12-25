import { NextResponse } from "next/server";
import { pbkdf2Sync, timingSafeEqual } from "crypto";
import { supabase, sendWhats } from "../_lib";

// Revisão interna da competição (temporada 2027): Coradini e Vini leem a página protegida
// e enviam sugestões. A senha de cada um é conferida aqui (PBKDF2) antes de gravar.
const ITER = 210000;
const PESSOAS: Record<string, { nome: string; salt: string; hash: string }> = {
  coradini: { nome: "Coradini", salt: "074hzksEK65oh4cDG+sObw==", hash: "NZSAl3xpB/ClpGzdv9EgfRDvwu9yV5gc4VMrDqdpWMQ=" },
  vini: { nome: "Vini", salt: "wV/VaeeWdNWswviewAQ++w==", hash: "RaA3GAMTfmE1hJUdNI8/rqbuxCIuqtjaAA+Non8my7k=" },
  jonei: { nome: "Jonei", salt: "dnsxxj/V7etprqpHcGRFKw==", hash: "yRyj2Df2qxm40odIGkymRm66TH420D88BplsZFlvwzA=" },
};
const AVISAR = "5519981410667"; // Jonei

function quem(senha: string): { id: string; nome: string } | null {
  for (const [id, p] of Object.entries(PESSOAS)) {
    const h = pbkdf2Sync(senha, Buffer.from(p.salt, "base64"), ITER, 32, "sha256");
    const esperado = Buffer.from(p.hash, "base64");
    if (h.length === esperado.length && timingSafeEqual(h, esperado)) return { id, nome: p.nome };
  }
  return null;
}

export async function POST(req: Request) {
  try {
    const b = await req.json();
    const senha = String(b?.senha || "").trim().slice(0, 60);
    const autor = senha ? quem(senha) : null;
    if (!autor) return NextResponse.json({ ok: false, error: "Senha não reconhecida. Abra a página de novo." }, { status: 401 });

    const lista = (Array.isArray(b?.sugestoes) ? b.sugestoes : [])
      .map((s: { secao?: unknown; titulo?: unknown; texto?: unknown }) => ({
        secao: String(s?.secao || "").slice(0, 60),
        titulo: String(s?.titulo || "").slice(0, 120),
        texto: String(s?.texto || "").trim().slice(0, 5000),
      }))
      .filter((s: { secao: string; texto: string }) => s.secao && s.texto)
      .slice(0, 30);
    if (!lista.length) return NextResponse.json({ ok: false, error: "Escreva ao menos uma sugestão." }, { status: 400 });

    const { error } = await supabase.from("cg_sugestoes").insert(
      lista.map((s: { secao: string; titulo: string; texto: string }) => ({ autor: autor.nome, secao: s.secao, titulo: s.titulo, texto: s.texto }))
    );
    if (error) throw error;

    // Aviso para o Jonei pela Clara (não envia aviso dos testes do próprio Jonei)
    if (autor.id !== "jonei") {
      let msg = `📝 *${autor.nome}* enviou ${lista.length} ${lista.length > 1 ? "sugestões" : "sugestão"} sobre a temporada 2027:\n`;
      for (const s of lista) {
        const t = s.texto.length > 600 ? s.texto.slice(0, 600) + "…" : s.texto;
        msg += `\n*${s.titulo}*\n${t}\n`;
      }
      msg += `\nTudo fica guardado no Supabase, tabela cg_sugestoes.`;
      await sendWhats(AVISAR, msg.slice(0, 3800));
    }

    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("CG revisao", e);
    return NextResponse.json({ ok: false, error: "Não foi possível enviar agora. Tente de novo em instantes." }, { status: 500 });
  }
}
