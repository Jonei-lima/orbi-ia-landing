import { createHmac, timingSafeEqual } from "crypto";
import QRCode from "qrcode";
import { createClient } from "@supabase/supabase-js";

export const supabase = createClient(
  process.env.SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

export function whatsBR(raw: string): string {
  const d = (raw || "").replace(/\D/g, "");
  // DDD + número: 10 ou 11 dígitos; com o 55 na frente, 12 ou 13
  const n = d.startsWith("55") && d.length >= 12 ? d : `55${d}`;
  return n.length === 12 || n.length === 13 ? n : "";
}

export function insta(raw: string): string {
  const v = (raw || "").trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/[/?#].*$/, "").replace(/^@/, "");
  return v ? `@${v}` : "";
}

export async function getEvento(slug: string) {
  const q = supabase.from("cg_eventos").select("*");
  const { data } = slug
    ? await q.eq("slug", slug).maybeSingle()
    : await q.eq("ativo", true).order("data_hora", { ascending: true }).limit(1).maybeSingle();
  return data as null | { id: string; slug: string; titulo: string; data_hora: string; local: string; endereco: string; maps_url: string | null };
}

// Envia WhatsApp pela instância da Clara (Evolution). Se faltar configuração, apenas ignora.
export async function sendWhats(number: string, text: string) {
  const url = process.env.EVOLUTION_URL;
  const key = process.env.EVOLUTION_API_KEY;
  const inst = process.env.CG_EVOLUTION_INSTANCE;
  if (!url || !key || !inst) return;
  try {
    const r = await fetch(`${url}/message/sendText/${inst}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key },
      body: JSON.stringify({ number, text }),
    });
    if (!r.ok) { console.error("CG sendWhats falhou", number, r.status, (await r.text()).slice(0, 300)); return; }
    // Registra no histórico para a Clara saber o que já foi dito
    await supabase.from("cg_mensagens").insert({ whatsapp: number, direcao: "out", tipo: "texto", conteudo: text });
  } catch (e) {
    console.error("CG sendWhats", e);
  }
}

export function quando(iso: string) {
  const d = new Date(iso);
  const dia = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "long", timeZone: "America/Sao_Paulo" });
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" }).replace(":", "h");
  return `${dia}, às ${hora}`;
}

// Perfil de quem confirma (lista do formulário)
const PERFIS: Record<string, string> = {
  arquiteto: "Arquiteto(a)",
  designer_interiores: "Designer de interiores",
  decorador: "Decorador(a)",
  paisagista: "Paisagista",
  engenheiro: "Engenheiro(a)",
  construtora: "Construtora ou incorporadora",
  imobiliaria: "Imobiliária ou corretor(a)",
  empresario: "Empresário(a)",
  patrocinador: "Patrocinador",
  influenciador: "Influenciador(a)",
  imprensa: "Imprensa",
  chef: "Chef",
  fornecedor: "Fornecedor ou parceiro",
  equipe: "Equipe do projeto",
  equipe_lar: "Equipe Lar Brasileiro",
  acompanhante: "Acompanhante de convidado",
  outro: "Outro",
};
export function perfilDe(raw: unknown, outro: unknown): { perfil: string | null; tipo: string | null } {
  const v = String(raw || "");
  if (!PERFIS[v]) return { perfil: null, tipo: null };
  const perfil = v === "outro" ? `Outro: ${String(outro || "").trim().slice(0, 60) || "não informado"}` : PERFIS[v];
  const tipo = v === "patrocinador" ? "patrocinador" : v === "imprensa" ? "imprensa" : null;
  return { perfil, tipo };
}

// Grava mesmo se a coluna "perfil" ainda não existir no banco
export function semColunaPerfil(e: unknown) {
  const m = String((e as { message?: string })?.message || "");
  return m.includes("perfil");
}

// Restrição alimentar (lista do formulário)
const RESTRICOES: Record<string, string> = {
  nenhuma: "Nenhuma",
  celiaco: "Doença celíaca (sem glúten)",
  lactose: "Intolerância à lactose",
  frutos_do_mar: "Alergia a frutos do mar",
  amendoim_castanhas: "Alergia a amendoim ou castanhas",
  vegetariano: "Vegetariano(a)",
  vegano: "Vegano(a)",
  outra: "Outra",
};
export function restricaoDe(raw: unknown): string | null {
  const v = String(raw || "");
  return RESTRICOES[v] && v !== "nenhuma" ? RESTRICOES[v] : null;
}

// ---- QR Code de entrada (assinado; não precisa de coluna nova no banco) ----

function qrSegredo() {
  return process.env.CG_QR_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || "";
}
export function qrToken(slug: string, whatsapp: string) {
  const sig = createHmac("sha256", qrSegredo()).update(`${slug}:${whatsapp}`).digest("base64url").slice(0, 16);
  return `CG1.${slug}.${whatsapp}.${sig}`;
}
export function qrLer(raw: string): { slug: string; whatsapp: string } | null {
  const t = String(raw || "").trim();
  const m = /^CG1\.([a-z0-9-]{1,40})\.(\d{12,13})\.([A-Za-z0-9_-]{16})$/.exec(t);
  if (!m) return null;
  const a = Buffer.from(qrToken(m[1], m[2])), b = Buffer.from(t);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return { slug: m[1], whatsapp: m[2] };
}
export async function qrPng(token: string) {
  return QRCode.toBuffer(token, { type: "png", width: 720, margin: 2, errorCorrectionLevel: "M", color: { dark: "#0E2A1EFF", light: "#FFFFFFFF" } });
}

// Envia uma imagem (PNG) pela instância da Clara
export async function sendWhatsImagem(number: string, png: Buffer, caption: string) {
  const url = process.env.EVOLUTION_URL;
  const key = process.env.EVOLUTION_API_KEY;
  const inst = process.env.CG_EVOLUTION_INSTANCE;
  if (!url || !key || !inst) return;
  try {
    const r = await fetch(`${url}/message/sendMedia/${inst}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key },
      body: JSON.stringify({ number, mediatype: "image", mimetype: "image/png", fileName: "qrcode-cozinha-gourmet.png", caption, media: png.toString("base64") }),
    });
    if (!r.ok) { console.error("CG sendWhatsImagem falhou", number, r.status, (await r.text()).slice(0, 300)); return; }
    await supabase.from("cg_mensagens").insert({ whatsapp: number, direcao: "out", tipo: "imagem", conteudo: caption });
  } catch (e) {
    console.error("CG sendWhatsImagem", e);
  }
}
