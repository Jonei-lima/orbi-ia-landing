import { qrLer, qrPng } from "../_lib";

// Imagem do QR Code de entrada (só gera para códigos válidos, assinados pelo sistema)
export async function GET(req: Request) {
  const t = new URL(req.url).searchParams.get("t") || "";
  if (!qrLer(t)) return new Response("QR inválido", { status: 400 });
  const png = await qrPng(t);
  return new Response(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "private, max-age=86400" } });
}
