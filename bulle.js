"use strict";
// Page ouverte par le raccourci « Rentable » (bulle AssistiveTouch) :
// #v=…&u=…&ck=…&s=…&f=…[&pkm=…&kmax=…&pmin=…]&t=<texte de la capture>.
// Elle lit l'offre, affiche le verdict et garde les 20 dernières offres lues.
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "value" || k === "inputMode") el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}
const eur = (x, d = 2) => (x == null || !isFinite(x) ? "–" : (x < 0 ? "−" : "") + Math.abs(x).toFixed(d).replace(".", ",") + " €");
const nb = (x, d = 1) => (x == null || !isFinite(x) ? "–" : x.toFixed(d).replace(".", ","));
const lireNombre = (v) => { const x = parseFloat(String(v == null ? "" : v).replace(/\s/g, "").replace(",", ".")); return isFinite(x) ? x : null; };
const TXT = { ok: "RENTABLE", lim: "LIMITE", ko: "À REFUSER" };
const CONSEIL = { ok: "Accepte-la.", lim: "Seulement si tu attends depuis un moment ou si elle te rapproche de chez toi.", ko: "Refuse-la." };

const app = document.getElementById("app");
const q = new URLSearchParams(location.hash.slice(1));
const cfg = {
  v: VEHICULES[q.get("v")] ? q.get("v") : "voiture",
  u: lireNombre(q.get("u")), ck: lireNombre(q.get("ck")), s: lireNombre(q.get("s")), f: lireNombre(q.get("f")) || 1,
  pkm: lireNombre(q.get("pkm")), kmax: lireNombre(q.get("kmax")), pmin: lireNombre(q.get("pmin")),
};
const cfgOk = cfg.u != null && cfg.ck != null && cfg.s > 0;
const pkm = cfg.pkm > 0 ? cfg.pkm : REGLES_DEFAUT[cfg.v];
const texte = q.get("t") || "";
const lu = lireTexteOffre(texte);
let val = { p: lu.p, km: lu.km, min: lu.min };
// Retour à vide : "auto" (calculé depuis l'adresse du client), "on" (forcé), "off" (je reste là-bas).
let retourMode = "auto";
const trajet = lireTrajet(texte);
const pt = (q) => (q ? { lat: q.lat, lon: q.lon, quartier: q.nom, commune: q.commune, zone: q.zone, approx: true } : null);
let client = pt(trajet.quartierClient), resto = pt(trajet.quartierResto);
let adresseClient = trajet.client, adresseResto = trajet.resto;
const lsGet = (k, d) => { try { const x = localStorage.getItem(k); return x == null ? d : x; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
let baseId = quartierParId(q.get("b")) ? q.get("b") : lsGet("rentable.base", "centre");
if (!quartierParId(baseId)) baseId = "centre";
let eviterCentre = lsGet("rentable.eviterCentre", MOTORISES.includes(cfg.v) ? "1" : "0") === "1";
// Le texte de la capture ne reste pas dans l'adresse.
try { history.replaceState(null, "", location.pathname); } catch (e) {}

function historique() { try { return JSON.parse(localStorage.getItem("rentable.bulle") || "[]"); } catch (e) { return []; } }
const idOffre = Date.now();
function memoriser(v, q) {
  try {
    const l = historique().filter((x) => x.t !== idOffre);
    l.unshift({ t: idOffre, p: v.p, km: v.km, min: v.min, verdict: v.verdict, N: Math.round(v.N * 100) / 100, R: Math.round(v.R * 10) / 10, q: q || undefined });
    localStorage.setItem("rentable.bulle", JSON.stringify(l.slice(0, 20)));
  } catch (e) {}
}

// Géocodage : service public d'adresses (Géoplateforme IGN, Base Adresse Nationale), gratuit, sans compte.
// Seule l'adresse lue part sur le réseau ; les réponses sont gardées sur le téléphone.
function cacheGeo() { try { return JSON.parse(localStorage.getItem("rentable.geo") || "{}"); } catch (e) { return {}; } }
async function geocoder(adresse) {
  const cle = sansAccents(adresse).trim();
  const c = cacheGeo();
  if (c[cle]) return c[cle];
  const urls = ["https://data.geopf.fr/geocodage/search?limit=5&lat=50.63&lon=3.06&q=", "https://api-adresse.data.gouv.fr/search/?limit=5&lat=50.63&lon=3.06&q="];
  // Un code postal mal lu fait parfois répondre une autre rue : 2e essai sans le code postal.
  const essais = [adresse];
  const sansCp = adresse.replace(/\b59\d{3}\b\s*/g, "").replace(/,\s*,/g, ",").trim();
  if (sansCp !== adresse) essais.push(/lille|,/i.test(sansCp) ? sansCp : sansCp + " Lille");
  for (const u of urls) {
    try {
      let g = null, repondu = false;
      for (const a of essais) {
        const ctl = new AbortController(); const minuteur = setTimeout(() => ctl.abort(), 5000);
        const r = await fetch(u + encodeURIComponent(a.slice(0, 180)), { signal: ctl.signal, referrerPolicy: "no-referrer" });
        clearTimeout(minuteur);
        if (!r.ok) break;
        repondu = true;
        g = lireGeocodage(await r.json(), adresse);
        if (g) break;
      }
      if (!repondu) continue;
      if (!g) return null;
      const c2 = cacheGeo(); const cles = Object.keys(c2); if (cles.length > 60) delete c2[cles[0]];
      c2[cle] = g; lsSet("rentable.geo", JSON.stringify(c2));
      return g;
    } catch (e) { /* hors réseau ou service lent : on garde l'approximation */ }
  }
  return null;
}
let geoEtat = "";
async function localiser() {
  const taches = [];
  if (adresseClient) taches.push(geocoder(adresseClient).then((g) => { if (g) client = { ...g, approx: false }; }));
  if (adresseResto) taches.push(geocoder(adresseResto).then((g) => { if (g) resto = { ...g, approx: false }; }));
  if (!taches.length) return;
  geoEtat = "Recherche du quartier…"; rendu(false);
  await Promise.all(taches);
  geoEtat = ""; rendu(false);
}
const tuile = (lib, valeur, cls) => h("div", { class: "tuile " + (cls || "") }, h("span", { class: "tuile-v num" }, valeur), h("span", { class: "tuile-l" }, lib));

const nomVoie = (pt0) => (pt0 ? pt0.quartier + (pt0.commune && pt0.commune !== pt0.quartier && pt0.commune !== "Lille" ? " (" + pt0.commune + ")" : "") : "");
function contexte() {
  const base = quartierParId(baseId);
  const maintenant = new Date();
  const actives = zonesMaintenant(maintenant, null).map((z) => z.id);
  const centre = dansCentre(resto || base) || dansCentre(client);
  const hp = heurePointe(maintenant, cfg.v, centre);
  let r = client ? retourVers(client, base, cfg.v) : null;
  const zoneActive = !!(client && client.zone && client.zone !== "autre" && actives.includes(client.zone));
  // Auto : on compte le retour s'il dépasse 1 km et que le quartier du client n'est pas une zone active à cette heure.
  let compte = false;
  if (retourMode === "on") compte = true;
  else if (retourMode === "auto") compte = !!(r && r.km >= 1 && !zoneActive);
  return { base, hp, r, zoneActive, compte, centre };
}
function rendu(premier) {
  const cx = contexte();
  const v = cfgOk ? verdictBulle(val.p, val.km, val.min, { ...cfg,
    kmRetour: cx.compte && cx.r ? cx.r.km : 0, retour: cx.compte && !cx.r,
    trafic: cx.hp.facteur, centrePointe: !!(cx.hp.periode && cx.hp.centre && MOTORISES.includes(cfg.v)), eviterCentre,
    pourboire: val.p === lu.p ? lu.pourboire : null }) : null;
  if (v) memoriser(v, client ? client.quartier : null);
  const champ = (k, lib, u) => h("label", { class: "champ" }, h("span", { class: "champ-l" }, lib),
    h("span", { class: "champ-i" }, h("input", { inputMode: "decimal", value: val[k] == null ? "" : String(val[k]).replace(".", ","),
      onchange: (e) => { val[k] = lireNombre(e.target.value); rendu(false); } }), h("span", { class: "unite" }, u)));
  const blocs = [];
  if (!cfgOk) blocs.push(h("p", { class: "alerte" }, "Adresse de bulle incomplète : dans l'appli Rentable, onglet Bulle, copie l'adresse et colle-la dans le 4e bloc du raccourci."));
  if (v) {
    const seuil = 1.5 * cfg.s;
    blocs.push(h("section", { class: "carte-offre " + v.verdict },
      h("div", { class: "co-haut" },
        h("span", { class: "co-verdict" }, h("i", {}), TXT[v.verdict]),
        h("span", { class: "co-prix num" }, eur(v.p))),
      h("p", { class: "co-net num" }, eur(v.N), h("small", {}, " net dans ta poche")),
      h("div", { class: "tuiles" },
        tuile("€ par km", v.parKm == null ? "–" : nb(v.parKm, 2), v.parKm >= pkm ? "bon" : "mauvais"),
        tuile("€ net par heure", nb(v.R, 1), v.R >= seuil ? "bon" : v.R >= cfg.s ? "moyen" : "mauvais"),
        tuile("min comptées", String(Math.round(v.T)), ""),
        tuile("km", nb(v.km, 1), v.km > (cfg.kmax > 0 ? cfg.kmax : REGLES_DEFAUT.kmax) ? "mauvais" : "")),
      v.raisons.length ? h("div", { class: "chips" }, v.raisons.map((r) => h("span", { class: "chip" + (r.grave ? " grave" : "") }, r.t))) : null,
      v.pourboire ? h("p", { class: "co-pb" }, "Dont " + eur(v.pourboire) + " de pourboire annoncé, pas garanti. Sans lui : " + eur(v.Nsans) + " net, " + TXT[v.verdictSans] + ".") : null,
      h("p", { class: "co-conseil" }, CONSEIL[v.verdict] + (v.verdict === "ok" ? "" : " Rentable à partir de " + eur(v.prixMini) + "."))));
    blocs.push(blocTrajet(v, cx));
    blocs.push(h("p", { class: "lu" }, "Lu sur ton écran : " + eur(v.p) + " · " + nb(v.km, 1) + " km" + (lu.kmSomme ? " (additionnés)" : "") + " · " + v.min + " min annoncées, comptées " + Math.round(v.T) + " min (marge " + Math.round((cfg.f - 1) * 100) + " %" +
      (v.trafic > 1 ? ", bouchons +" + Math.round((v.trafic - 1) * 100) + " %" : "") + (v.kmRetour ? ", retour " + Math.round(v.minRetour) + " min" : "") + ")."));
  } else if (cfgOk) {
    blocs.push(h("section", { class: "carte-offre vide" }, h("div", { class: "co-haut" }, h("span", { class: "co-verdict" }, "Offre non lue")),
      h("p", { class: "co-conseil" }, "Je n'ai pas trouvé le prix, les km et les minutes. Touche la bulle quand l'offre est bien affichée, ou corrige ci-dessous.")));
    if (texte) blocs.push(h("p", { class: "code" }, "Texte lu : " + texte.slice(0, 220)));
  }
  blocs.push(h("div", { class: "champs" }, champ("p", "Prix", "€"), champ("km", "Km", "km"), champ("min", "Durée", "min")));
  if (!v && cfgOk && (adresseClient || client)) blocs.push(blocTrajet(null, cx));
  blocs.push(h("p", { class: "note" }, "Ferme avec « OK » en haut à gauche, puis accepte ou refuse dans Uber."));
  blocs.push(blocReglages());
  const l = historique().filter((x) => x.t !== idOffre).slice(0, 5);
  if (l.length) blocs.push(h("section", { class: "card" }, h("h2", {}, "Offres précédentes"),
    h("ul", { class: "liste" }, l.map((x) => h("li", {}, h("div", { class: "lc" }, h("span", { class: "lc-v " + x.verdict }, ""),
      h("span", {}, new Date(x.t).toTimeString().slice(0, 5) + " · " + eur(x.p) + " · " + nb(x.km, 1) + " km · " + x.min + " min" + (x.q ? " · " + x.q : "")),
      h("span", { class: "num" }, eur(x.N))))))));
  app.replaceChildren(h("main", { class: "screen" }, blocs));
}
function blocTrajet(v, cx) {
  const lignes = [];
  const lien = (pt0, adr, lib) => { const u = lienWaze(pt0 && !pt0.approx ? pt0 : null, adr || (pt0 && pt0.approx ? pt0.quartier + ", " + pt0.commune : null)); return u ? h("a", { class: "btn waze", href: u, rel: "noreferrer" }, lib) : null; };
  if (client) lignes.push(h("p", { class: "tr-l" }, h("b", {}, "Client : "), nomVoie(client) + (client.approx ? " (d'après le nom lu)" : "") +
    (cx.r ? " · " + nb(cx.r.distBase, 1) + " km de ta base" : "")));
  else if (adresseClient) lignes.push(h("p", { class: "tr-l" }, h("b", {}, "Client : "), adresseClient));
  if (resto) lignes.push(h("p", { class: "tr-l" }, h("b", {}, "Restaurant : "), nomVoie(resto) + (resto.approx ? " (d'après le nom lu)" : "")));
  if (geoEtat) lignes.push(h("p", { class: "tr-l muted" }, geoEtat));
  // Bouchons
  if (cx.hp.facteur > 1 && v) lignes.push(h("p", { class: "tr-l alerte-l" }, "Heure de pointe" + (cx.hp.centre ? " dans le centre" : "") + " : +" + Math.round(v.minBouchons) + " min de bouchons comptés (estimation)."));
  else if (cx.hp.periode && cx.hp.centre && cfg.v === "voiture") lignes.push(h("p", { class: "tr-l alerte-l" }, "Centre-ville à l'heure de pointe : stationnement difficile."));
  // Retour à vide
  if (v && cx.r) {
    if (cx.compte) lignes.push(h("p", { class: "tr-l" }, "Retour à vide compté : +" + nb(v.kmRetour, 1) + " km, +" + Math.round(v.minRetour) + " min pour revenir vers " + cx.base.nom + "."));
    else if (retourMode === "off") lignes.push(h("p", { class: "tr-l" }, "Retour non compté : tu restes vers " + nomVoie(client) + " (+" + nb(cx.r.km, 1) + " km si tu reviens)."));
    else if (cx.zoneActive && cx.r.km >= 1) lignes.push(h("p", { class: "tr-l bon-l" }, nomVoie(client) + " est une zone active à cette heure : reste là-bas, retour non compté."));
    else lignes.push(h("p", { class: "tr-l bon-l" }, "Le client est près de ta base : pas de retour à vide."));
    blocs2(lignes, [["auto", "Retour auto"], ["on", "Je reviens"], ["off", "J'y reste"]]);
  } else if (v && !client) {
    lignes.push(h("p", { class: "tr-l muted" }, "Adresse du client pas lue sur cet écran. Elle s'affiche souvent après acceptation : touche la bulle à ce moment-là pour le quartier et Waze."));
    lignes.push(h("button", { class: "btn" + (retourMode === "on" ? " ko" : ""), onclick: () => { retourMode = retourMode === "on" ? "auto" : "on"; rendu(false); } },
      retourMode === "on" ? "Retour estimé compté (+" + nb(v.kmRetour, 1) + " km) : annuler" : "La course m'éloigne de ma zone ? Compter le retour"));
  }
  const boutons = [lien(resto, adresseResto, "Waze : resto"), lien(client, adresseClient, "Waze : client")].filter(Boolean);
  if (boutons.length) lignes.push(h("div", { class: "tr-b" }, boutons));
  // Saisie à la main de l'adresse du client (si la capture ne l'a pas lue).
  lignes.push(h("form", { class: "tr-f", onsubmit: (e) => { e.preventDefault(); const x = e.target.elements.a.value.trim(); if (x.length >= 4) { adresseClient = /lille|59\d{3}|,/i.test(x) ? x : x + ", Lille"; client = pt(quartierDansTexte(x)); localiser(); rendu(false); } } },
    h("input", { name: "a", placeholder: client ? "Corriger l'adresse du client" : "Adresse du client (si tu la vois)", autocomplete: "off", enterkeyhint: "go" }),
    h("button", { class: "btn mini", type: "submit" }, "OK")));
  return h("section", { class: "card trajet" }, h("h2", {}, "Trajet"), lignes);
}
function blocs2(lignes, choix) {
  lignes.push(h("div", { class: "seg" }, choix.map(([k, lib]) => h("button", { class: "seg-b" + (retourMode === k ? " on" : ""), onclick: () => { retourMode = k; rendu(false); } }, lib))));
}
let reglagesOuverts = false;
function blocReglages() {
  const d = h("details", { class: "card reg-bulle", ontoggle: (e) => { reglagesOuverts = e.target.open; } }, h("summary", {}, "Réglages de la bulle"),
    h("label", { class: "champ" }, h("span", { class: "champ-l" }, "Ta base (là où tu attends les commandes)"),
      h("select", { onchange: (e) => { baseId = e.target.value; lsSet("rentable.base", baseId); rendu(false); } },
        QUARTIERS.map((x) => { const o = h("option", { value: x.id }, x.nom + (x.commune !== "Lille" || x.id === "lomme" || x.id === "hellemmes" ? "" : " (Lille)")); if (x.id === baseId) o.selected = true; return o; }))),
    h("label", { class: "case" }, (() => { const c = h("input", { type: "checkbox", onchange: (e) => { eviterCentre = e.target.checked; lsSet("rentable.eviterCentre", eviterCentre ? "1" : "0"); rendu(false); } }); c.checked = eviterCentre; return c; })(),
      h("span", {}, "Éviter le centre-ville aux heures de pointe (baisse le verdict d'un cran)")),
    h("p", { class: "note" }, "Bouchons : estimation selon l'heure (midi et soir en semaine, samedi après-midi), pas du trafic en direct. L'adresse lue est envoyée au service public d'adresses (IGN) pour trouver le quartier, rien d'autre."));
  d.open = reglagesOuverts;
  return d;
}
rendu(true);
localiser();
// Garde la page sur le téléphone : la prochaine bulle s'affiche sans attendre le réseau.
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js", { scope: "./", updateViaCache: "none" }).catch(() => {});
