import { createDecipheriv, scryptSync } from "crypto";
import { supabase } from "../../api/cg/_lib";
import { DESENHOS, type Desenho } from "../_conteudo";

// Página protegida por senha + registro de acessos.
// Acessos ficam na tabela desenho_acessos (Supabase) e cada visita avisa o Jonei no WhatsApp.
// Painel de acessos: /desenho/<slug>?k=<chave do sistema de contratos ORBI (cg_config.docs_chave_orbi)>

export const dynamic = "force-dynamic";

const COOKIE_CHAVE = (s: string) => `dz_${s.replace(/\W/g, "")}`;
const COOKIE_VISITA = (s: string) => `dv_${s.replace(/\W/g, "")}`;
const HEADERS = {
  "Content-Type": "text/html; charset=utf-8",
  "Cache-Control": "no-store, private",
  "X-Robots-Tag": "noindex, nofollow, noarchive",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
};

function derivar(senha: string, d: Desenho) {
  return scryptSync(senha, Buffer.from(d.salt, "base64"), 32, { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
}
function abrir(chave: Buffer, d: Desenho): string | null {
  try {
    const dc = createDecipheriv("aes-256-gcm", chave, Buffer.from(d.iv, "base64"));
    dc.setAuthTag(Buffer.from(d.tag, "base64"));
    return Buffer.concat([dc.update(Buffer.from(d.data, "base64")), dc.final()]).toString("utf8");
  } catch {
    return null;
  }
}

function lerCookie(req: Request, nome: string) {
  const m = (req.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)${nome}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
}

function origem(req: Request) {
  const h = req.headers;
  const ua = (h.get("user-agent") || "").slice(0, 300);
  const cidade = [h.get("x-vercel-ip-city"), h.get("x-vercel-ip-country-region")].filter(Boolean).map(v => decodeURIComponent(v!)).join("/");
  const ip = (h.get("x-forwarded-for") || "").split(",")[0].trim();
  const dispositivo = /iPhone|iPad/.test(ua) ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Mobi/.test(ua) ? "celular" : /Mac OS/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : "computador";
  return { ua, cidade: cidade || null, ip: ip || null, dispositivo };
}

const hora = (d = new Date()) =>
  d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });

async function registrar(req: Request, slug: string, d: Desenho, tipo: "login" | "visita" | "senha_errada") {
  const o = origem(req);
  let total: number | null = null;
  try {
    await supabase.from("desenho_acessos").insert({ slug, tipo, ip: o.ip, cidade: o.cidade, dispositivo: o.dispositivo, user_agent: o.ua });
    const { count } = await supabase.from("desenho_acessos").select("id", { count: "exact", head: true }).eq("slug", slug).in("tipo", ["login", "visita"]);
    total = count ?? null;
  } catch (e) {
    console.error("desenho registrar", e);
  }
  const titulo = d.titulo.replace(/^Desenho de solução · /, "");
  const onde = `${hora()} · ${o.dispositivo}${o.cidade ? ` · ${o.cidade}` : ""}`;
  const texto =
    tipo === "senha_errada"
      ? `⚠️ Alguém tentou abrir o desenho "${titulo}" com a senha errada.\n${onde}`
      : `👀 ${d.para} abriu o desenho "${titulo}"${total ? ` (acesso nº ${total})` : ""}.\n${onde}`;
  await avisar(texto);
}

async function avisar(text: string) {
  const url = process.env.EVOLUTION_URL, key = process.env.EVOLUTION_API_KEY;
  const inst = process.env.ORBI_EVOLUTION_INSTANCE || process.env.CG_EVOLUTION_INSTANCE;
  const number = process.env.CG_ADMIN_NUMBER;
  if (!url || !key || !inst || !number) return;
  try {
    await fetch(`${url}/message/sendText/${inst}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: key },
      body: JSON.stringify({ number, text }),
    });
  } catch (e) {
    console.error("desenho avisar", e);
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));

function telaSenha(d: Desenho, erro: boolean) {
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow"><title>ORBI IA · Documento confidencial</title><link rel="icon" href="/favicon.png">
<link href="https://fonts.googleapis.com/css2?family=Poppins:wght@600&family=Inter:wght@400;500&display=swap" rel="stylesheet">
<style>*{box-sizing:border-box;margin:0}body{min-height:100vh;display:flex;align-items:center;justify-content:center;background:#262E36;font-family:Inter,sans-serif;color:#262E36;padding:24px}
.box{background:#fff;border-radius:12px;padding:36px 32px;width:100%;max-width:400px}.logo{background:#262E36;border-radius:8px;padding:14px;margin:-8px -4px 26px;text-align:center}
.logo img{height:30px}h1{font-family:Poppins;font-size:20px;margin-bottom:6px}p{color:#5d6670;font-size:14px;line-height:1.5;margin-bottom:22px}
label{font-size:13px;font-weight:500;display:block;margin-bottom:6px}input{width:100%;padding:13px 14px;border:1px solid #cfd5db;border-radius:8px;font-size:16px}
input:focus{outline:none;border-color:#5473B8}button{width:100%;margin-top:14px;padding:14px;border:0;border-radius:8px;background:#64BE71;color:#262E36;font-family:Poppins;font-size:15px;cursor:pointer}
.erro{background:#fbe9e7;color:#c0392b;font-size:13px;padding:10px 12px;border-radius:6px;margin-bottom:14px}.rodape{font-size:11px;color:#8a949c;margin-top:22px;text-align:center}</style></head>
<body><form class="box" method="POST"><div class="logo"><img src="/logo-orbi-white.png" alt="ORBI IA"></div>
<h1>Documento confidencial</h1><p>${esc(d.titulo)}<br>Preparado para ${esc(d.para)}. Digite a senha que você recebeu para acessar.</p>
${erro ? '<div class="erro">Senha incorreta. Confira e tente de novo.</div>' : ""}
<label for="s">Senha</label><input id="s" name="senha" type="password" autocomplete="current-password" required autofocus>
<button type="submit">Acessar</button><div class="rodape">ORBI IA · J. MARCELIO LIMA LTDA · CNPJ 68.308.327/0001-69</div></form></body></html>`;
}

async function painel(slug: string, d: Desenho) {
  const { data, error } = await supabase.from("desenho_acessos").select("tipo,cidade,dispositivo,ip,created_at").eq("slug", slug).order("created_at", { ascending: false }).limit(300);
  const linhas = (data || []) as { tipo: string; cidade: string | null; dispositivo: string | null; ip: string | null; created_at: string }[];
  const n = (t: string) => linhas.filter(l => l.tipo === t).length;
  const nomes: Record<string, string> = { login: "Entrou com a senha", visita: "Voltou a abrir", senha_errada: "Senha errada" };
  const ult = linhas.find(l => l.tipo !== "senha_errada");
  return `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Acessos · ${esc(d.titulo)}</title><style>body{font-family:Inter,system-ui,sans-serif;color:#262E36;max-width:860px;margin:0 auto;padding:28px 20px}h1{font-size:20px;margin-bottom:4px}
.sub{color:#5d6670;font-size:14px;margin-bottom:22px}.k{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;margin-bottom:24px}.k div{border:1px solid #e3e7eb;border-radius:8px;padding:14px}
.k span{font-size:12px;color:#5d6670}.k b{display:block;font-size:22px;margin-top:4px}table{width:100%;border-collapse:collapse;font-size:14px}th,td{text-align:left;padding:9px 8px;border-bottom:1px solid #e3e7eb}
th{font-size:12px;color:#5d6670;font-weight:600}.e{color:#c0392b}@media(max-width:600px){.k{grid-template-columns:1fr 1fr}}</style></head><body>
<h1>Acessos ao desenho</h1><div class="sub">${esc(d.titulo)} · enviado para ${esc(d.para)}</div>
${error ? `<p class="e">A tabela desenho_acessos ainda não existe no Supabase. Rode o SQL de criação para começar a registrar.</p>` : ""}
<div class="k"><div><span>Acessos (total)</span><b>${n("login") + n("visita")}</b></div><div><span>Entradas com senha</span><b>${n("login")}</b></div>
<div><span>Senha errada</span><b>${n("senha_errada")}</b></div><div><span>Último acesso</span><b style="font-size:15px">${ult ? hora(new Date(ult.created_at)) : "—"}</b></div></div>
<table><tr><th>Quando</th><th>O quê</th><th>Dispositivo</th><th>Local</th></tr>
${linhas.map(l => `<tr><td>${hora(new Date(l.created_at))}</td><td${l.tipo === "senha_errada" ? ' class="e"' : ""}>${nomes[l.tipo] || l.tipo}</td><td>${esc(l.dispositivo || "")}</td><td>${esc(l.cidade || "")}</td></tr>`).join("") || '<tr><td colspan="4">Nenhum acesso ainda.</td></tr>'}
</table></body></html>`;
}

type Ctx = { params: Promise<{ slug: string }> };

export async function GET(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const d = DESENHOS[slug];
  if (!d) return new Response("Não encontrado.", { status: 404, headers: HEADERS });
  const u = new URL(req.url);

  // Painel do Jonei
  const k = u.searchParams.get("k");
  if (k) {
    const { data } = await supabase.from("cg_config").select("valor").eq("chave", "docs_chave_orbi").maybeSingle();
    if (!data?.valor || k !== data.valor) return new Response("Acesso negado.", { status: 403, headers: HEADERS });
    return new Response(await painel(slug, d), { headers: HEADERS });
  }

  const c = lerCookie(req, COOKIE_CHAVE(slug));
  const html = c ? abrir(Buffer.from(c, "base64"), d) : null;
  if (!html) return new Response(telaSenha(d, u.searchParams.has("erro")), { status: 401, headers: HEADERS });

  const h = new Headers(HEADERS);
  // Nova visita = sem atividade nos últimos 30 minutos (recarregar a página não conta de novo)
  if (!lerCookie(req, COOKIE_VISITA(slug))) await registrar(req, slug, d, "visita");
  h.append("Set-Cookie", `${COOKIE_VISITA(slug)}=1; Path=/desenho/${slug}; Max-Age=1800; HttpOnly; Secure; SameSite=Lax`);
  return new Response(html, { headers: h });
}

export async function POST(req: Request, { params }: Ctx) {
  const { slug } = await params;
  const d = DESENHOS[slug];
  if (!d) return new Response("Não encontrado.", { status: 404, headers: HEADERS });
  const form = await req.formData().catch(() => null);
  const senha = String(form?.get("senha") || "").trim().slice(0, 200);
  const chave = senha ? derivar(senha, d) : null;
  const base = `/desenho/${slug}`;

  if (!chave || !abrir(chave, d)) {
    await registrar(req, slug, d, "senha_errada");
    return new Response(null, { status: 303, headers: { Location: `${base}?erro=1`, "Cache-Control": "no-store" } });
  }
  await registrar(req, slug, d, "login");
  const h = new Headers({ Location: base, "Cache-Control": "no-store" });
  h.append("Set-Cookie", `${COOKIE_CHAVE(slug)}=${encodeURIComponent(chave.toString("base64"))}; Path=${base}; Max-Age=${60 * 60 * 24 * 30}; HttpOnly; Secure; SameSite=Lax`);
  h.append("Set-Cookie", `${COOKIE_VISITA(slug)}=1; Path=${base}; Max-Age=1800; HttpOnly; Secure; SameSite=Lax`);
  return new Response(null, { status: 303, headers: h });
}
