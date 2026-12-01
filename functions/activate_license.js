/**
 * Aktivera en licens med en aktiveringskod (skapas i pgp_admin under
 * Aktiveringskoder, collection `activationCodes`).
 *
 * Kunden får varken läsa `activationCodes` eller skriva `licenses` direkt
 * (Firestore-reglerna), så kassan anropar den här funktionen. Den kör med
 * Admin SDK, markerar koden som använd och skriver `licenses/{uid}` i en
 * transaktion.
 *
 * Masterkoder (type == 'master') konsumeras inte — de kan aktiveras av hur
 * många kunder som helst och kopplas till en återförsäljare (reseller).
 *
 * Auth: `Authorization: Bearer <Firebase ID-token>` (vilken inloggad användare
 * som helst; licensen skrivs alltid till token-ägarens uid).
 * POST-body (JSON): {code: "XXXX-XXXX"}
 */

const admin = require("firebase-admin");
const {onRequest} = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");

// Funktioner per artikel. Ändra här när produkterna ändras.
const ARTICLE_FEATURES = {
  PGP_STANDARD: {
    pos: true,
    cardPayment: true,
    customerRegister: true,
    advancedReports: true,
    fakturaorder: true,
    verifikat: true,
    users: true,
  },
  PGP_PREMIUM: {
    pos: true,
    cardPayment: true,
    customerRegister: true,
    advancedReports: true,
    fakturaorder: true,
    verifikat: true,
    users: true,
    aiAssistent: true,
    talk: true,
    fiscalBox: true,
    booking: true,
    webshop: true,
  },
  VERIFONE_STANDARD: {cardPayment: true},
  VERIFONE_PREMIUM: {cardPayment: true, pos: true},
};

function httpError(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

/** "uw47uhrm" / "UW47-UHRM" -> "UW47-UHRM". Kastar 400 om det inte går. */
function normalizeCode(input) {
  const raw = String(input || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (raw.length !== 8) throw httpError(400, "Ange en giltig kod (XXXX-XXXX).");
  return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/** Licensdokumentet som koden ger. Exporteras för test. */
function licenseFromCode(codeData, uid, code) {
  const isMaster = codeData.type === "master";
  if (!isMaster && codeData.status !== "ledig") {
    throw httpError(409, "Koden är redan använd.");
  }
  const features = ARTICLE_FEATURES[codeData.articleId];
  if (!features) throw httpError(422, "Koden saknar giltig artikel.");
  return {
    licenseId: `PGP-${uid.slice(0, 7).toUpperCase()}`,
    status: "active",
    product: "tiny_pos",
    features: {...features},
    activatedWithCode: code,
    ...(codeData.reseller ? {reseller: codeData.reseller} : {}),
  };
}

async function verifiedUser(req) {
  const m = /^Bearer (.+)$/.exec(req.header("authorization") || "");
  if (!m) throw httpError(401, "Missing bearer token");
  try {
    return await admin.auth().verifyIdToken(m[1]);
  } catch (e) {
    throw httpError(401, "Invalid token");
  }
}

async function activate(uid, code) {
  const db = admin.firestore();
  const found = await db.collection("activationCodes")
      .where("code", "==", code).limit(1).get();
  if (found.empty) throw httpError(404, "Koden finns inte.");
  const codeRef = found.docs[0].ref;

  return db.runTransaction(async (tx) => {
    const snap = await tx.get(codeRef);
    const data = snap.data() || {};
    const license = licenseFromCode(data, uid, code);
    const now = admin.firestore.FieldValue.serverTimestamp();

    if (data.type === "master") {
      // Masterkoder förbrukas inte — räkna aktiveringarna och logga senaste.
      tx.update(codeRef, {
        activationCount: admin.firestore.FieldValue.increment(1),
        lastActivatedByUid: uid,
        lastActivatedAt: now,
      });
    } else {
      tx.update(codeRef, {
        status: "använd",
        activatedByUid: uid,
        activatedAt: now,
      });
    }
    tx.set(db.collection("licenses").doc(uid),
        {...license, activatedAt: now, updatedAt: now,
          updatedBy: `activation:${code}`},
        {merge: true});
    return license;
  });
}

exports.activateLicense = onRequest({cors: true}, async (req, res) => {
  try {
    if (req.method !== "POST") throw httpError(405, "Use POST");
    const user = await verifiedUser(req);
    const code = normalizeCode((req.body || {}).code);
    const license = await activate(user.uid, code);
    logger.info("license activated", {uid: user.uid, code,
      licenseId: license.licenseId});
    return res.status(200).json({ok: true});
  } catch (e) {
    const status = Number(e.status) || 500;
    if (status >= 500) logger.error("activateLicense failed", e);
    return res.status(status).json({
      ok: false,
      status,
      error: status >= 500 ? "Internal error" : String(e.message),
    });
  }
});

exports.normalizeCode = normalizeCode;
exports.licenseFromCode = licenseFromCode;
exports.ARTICLE_FEATURES = ARTICLE_FEATURES;
