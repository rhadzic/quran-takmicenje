import { createPublicKey, verify as verifySignature } from "node:crypto";

// Javna oznaka ove stranice kod Googlea (OAuth Client ID). Nije tajna: vidi se
// u svakom linku za prijavu. Dok je prazna, prijave preko Googlea nema. Može
// se zadati i varijablom GOOGLE_CLIENT_ID.
export const GOOGLE_CLIENT_ID = "";

const ISSUERS = ["https://accounts.google.com", "accounts.google.com"];
const KEYS_URL = "https://www.googleapis.com/oauth2/v3/certs";

// Googleovi javni ključevi. Pamte se onoliko koliko Google kaže; za nepoznat
// ključ lista se učita ponovo, ali najviše jednom u minuti.
export function googleKeys({ url = KEYS_URL, fetcher = fetch, clock = Date.now } = {}) {
  let keys = new Map();
  let until = 0;
  let tried = -Infinity;
  let loading = null;
  async function load() {
    tried = clock();
    const res = await fetcher(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error("google keys " + res.status);
    const body = await res.json();
    const age = /max-age=(\d+)/.exec(res.headers.get("cache-control") ?? "");
    keys = new Map(
      body.keys.filter((k) => k.kty === "RSA" && typeof k.kid === "string").map((k) => [k.kid, k]),
    );
    until = clock() + Math.min(age ? age[1] * 1000 : 3600000, 86400000);
  }
  return async (kid) => {
    if ((clock() >= until || !keys.has(kid)) && clock() - tried >= 60000) {
      loading ??= load().finally(() => (loading = null));
      try {
        await loading;
      } catch (error) {
        // Bez ijednog ključa prijava se ne može provjeriti.
        if (!keys.size) throw Object.assign(error, { unavailable: true });
      }
    }
    return keys.get(kid);
  };
}

const json = (part) => {
  try {
    const value = JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
    return value && typeof value === "object" ? value : {};
  } catch {
    return {};
  }
};

// Googleova potvrda prijave (ID token) vrijedi samo ako ju je potpisao Google,
// ako je izdana ovoj stranici, ako nije istekla i ako nosi oznaku koju je
// preglednik poslao uz zahtjev. Vraća potvrđeni email. Jedna potvrda otvara
// najviše jednu prijavu: spend() je troši i drugi put vraća false.
export function googleSignIn({ clientId, keys = googleKeys(), clock = Date.now }) {
  const fail = () => new Error("google token");
  const spent = new Map();
  async function verify(token, nonce) {
    const parts = typeof token === "string" && token.length <= 4096 ? token.split(".") : [];
    if (parts.length !== 3 || typeof nonce !== "string" || nonce.length < 16) throw fail();
    const [head, body, signature] = parts;
    const header = json(head);
    if (header.alg !== "RS256" || typeof header.kid !== "string" || header.kid.length > 200)
      throw fail();
    const key = await keys(header.kid);
    if (!key) throw fail();
    const signed = verifySignature(
      "RSA-SHA256",
      Buffer.from(head + "." + body),
      createPublicKey({ key, format: "jwk" }),
      Buffer.from(signature, "base64url"),
    );
    if (!signed) throw fail();
    const claims = json(body);
    const now = clock() / 1000;
    const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
    if (
      !ISSUERS.includes(claims.iss) ||
      claims.aud !== clientId ||
      !(claims.exp > now) ||
      !(claims.iat < now + 300) ||
      claims.nonce !== nonce ||
      claims.email_verified !== true ||
      email.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    )
      throw fail();
    for (const [id, exp] of spent) if (!(exp > now)) spent.delete(id);
    if (spent.has(signature)) throw fail();
    return {
      email,
      spend: () => !spent.has(signature) && !!spent.set(signature, claims.exp),
    };
  }
  return { clientId, verify };
}
