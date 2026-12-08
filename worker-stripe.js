// Lucky Cuck — activation automatique des achats Stripe
// À coller dans un Cloudflare Worker. Secrets à créer dans le Worker (Paramètres → Variables et secrets) :
//   STRIPE_WEBHOOK_SECRET : la clé de signature du webhook Stripe (commence par whsec_)
//   FIREBASE_SA           : le contenu complet du fichier JSON de clé privée Firebase (compte de service)

const DB = "https://lucky-felt-default-rtdb.europe-west1.firebasedatabase.app";

// Prix attendus en centimes : un paiement trop faible n'active rien.
const ITEMS = {
  p_pack: 999, p_b_vip: 299, p_f_diamond: 199, p_n_rainbow: 149,
  p_t_gold: 199, p_k_holo: 99, p_ti_roi: 299, p_ti_reine: 299,
  p_f_galaxy: 249, p_f_royal: 299, p_n_goldsh: 199, p_n_glitch: 199, p_b_fire: 99, p_b_crown: 199,
  p_ti_boss: 249, p_ti_legende: 299, p_t_galaxy: 249, p_t_neon: 199, p_k_gold: 149, p_k_galaxy: 149,
  p_ti_parrain: 249, p_ti_hr: 299
};
const PACK = ["p_b_vip", "p_f_diamond", "p_n_rainbow", "p_t_gold", "p_k_holo", "p_ti_roi", "p_ti_reine"];

export default {
  async fetch(req, env) {
    if (req.method !== "POST") return new Response("Lucky Cuck webhook OK");
    const body = await req.text();
    if (!(await verifyStripe(body, req.headers.get("stripe-signature") || "", env.STRIPE_WEBHOOK_SECRET)))
      return new Response("Signature invalide", { status: 400 });

    const ev = JSON.parse(body);
    if (ev.type !== "checkout.session.completed" && ev.type !== "checkout.session.async_payment_succeeded")
      return new Response("Ignoré");
    const s = ev.data.object;
    if (s.payment_status !== "paid") return new Response("Pas encore payé");

    const ref = String(s.client_reference_id || "");
    const i = ref.indexOf("__");
    const uid = i > 0 ? ref.slice(0, i) : "", item = i > 0 ? ref.slice(i + 2) : "";
    if (!/^[A-Za-z0-9]{10,64}$/.test(uid) || !(item in ITEMS))
      return new Response("Référence inconnue : " + ref); // 200 pour que Stripe ne réessaie pas
    if (String(s.currency).toLowerCase() !== "eur" || Number(s.amount_total) < ITEMS[item])
      return new Response("Montant insuffisant pour " + item);

    const grant = Object.fromEntries((item === "p_pack" ? PACK : [item]).map(k => [k, true]));
    const auth = await dbAuth(env);
    const r = await fetch(`${DB}/owned/${uid}.json?${auth}`, { method: "PATCH", body: JSON.stringify(grant) });
    if (!r.ok) return new Response("Erreur Firebase " + r.status + " " + (await r.text()), { status: 500 });
    await fetch(`${DB}/orders/${uid}/${item}.json?${auth}`, { method: "DELETE" });
    return new Response("Activé : " + item + " pour " + uid);
  }
};

async function verifyStripe(payload, header, secret) {
  if (!secret) return false;
  const parts = Object.fromEntries(header.split(",").map(p => p.split("=")).filter(p => p.length === 2).map(([k, v]) => [k, v]));
  const sigs = header.split(",").filter(p => p.startsWith("v1=")).map(p => p.slice(3));
  const t = parts.t;
  if (!t || !sigs.length || Math.abs(Date.now() / 1000 - Number(t)) > 600) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(t + "." + payload)));
  const hex = [...mac].map(b => b.toString(16).padStart(2, "0")).join("");
  return sigs.some(s => s.length === hex.length && [...s].reduce((d, c, k) => d | (c.charCodeAt(0) ^ hex.charCodeAt(k)), 0) === 0);
}

// Jeton d'accès Google à partir du compte de service Firebase
async function dbAuth(env) {
  const sa = JSON.parse(env.FIREBASE_SA);
  const now = Math.floor(Date.now() / 1000);
  const b64 = x => btoa(typeof x === "string" ? x : String.fromCharCode(...new Uint8Array(x))).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
  const head = b64(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64(JSON.stringify({
    iss: sa.client_email, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
    scope: "https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email"
  }));
  const pem = sa.private_key.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", der, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(head + "." + claim));
  const tok = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: "grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=" + head + "." + claim + "." + b64(sig)
  }).then(r => r.json());
  if (!tok.access_token) throw new Error("Jeton Google refusé : " + JSON.stringify(tok));
  return "access_token=" + tok.access_token;
}
