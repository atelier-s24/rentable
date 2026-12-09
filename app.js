"use strict";
// Rentable ? v2 : est-ce le bon moment pour livrer, et cette offre est-elle bonne à prendre.
// - La bulle (AssistiveTouch) lance un raccourci qui lit l'offre à l'écran et ouvre bulle.html par-dessus Uber.
// - Aucune donnée personnelle ne quitte le téléphone : seules la météo, les prix des carburants et la base
//   de consommation des voitures (ADEME) sont demandés, sans rien envoyer de toi.
// - Le texte n'est jamais injecté en HTML (éléments créés un par un).

const VERSION = "3.1.1";
const KEY = "rentable.data";
const LILLE = { lat: 50.6292, lon: 3.0573 };
const BULLE_URL = new URL("bulle.html", location.href).href.split("#")[0].split("?")[0];

// ---------- Outils ----------
const PROPS = ["value", "checked", "disabled", "selected", "type", "name", "inputMode"];
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (PROPS.includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
const eur = (x, d = 2) => (x == null || !isFinite(x) ? "–" : (x < 0 ? "−" : "") + Math.abs(x).toFixed(d).replace(".", ",") + " €");
const nb = (x, d = 1) => (x == null || !isFinite(x) ? "–" : x.toFixed(d).replace(".", ","));
const pad = (n) => String(n).padStart(2, "0");
const majuscule = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const heure = (t) => { const d = new Date(t); return pad(d.getHours()) + "h" + pad(d.getMinutes()); };
const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const dateCourte = (t) => { const d = new Date(t); return JOURS[d.getDay()].slice(0, 3) + ". " + d.getDate() + " " + MOIS[d.getMonth()]; };
const duree = (min) => { const m = Math.round(min); return m >= 60 ? Math.floor(m / 60) + " h " + pad(m % 60) : m + " min"; };
function uid() { try { return crypto.randomUUID(); } catch (e) { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); } }
const lireNombre = (v) => { const x = parseFloat(String(v).replace(/\s/g, "").replace(",", ".")); return isFinite(x) ? x : null; };
const unite = (veh, st) => (MOTORISES.includes(veh) && st[veh].carbu === "electrique" ? "kWh/100 km" : "L/100 km");

// ---------- Données ----------
function neuf() { return { v: 2, veh: "voiture", pret: false, reglages: JSON.parse(JSON.stringify(REGLAGES_DEFAUT)), sessions: [], dernierExport: 0, bulleCopiee: "", bulleCfg: null }; }
function fusion(base, x) {
  if (!x || typeof x !== "object") return base;
  for (const k of Object.keys(base)) {
    if (!(k in x)) continue;
    if (base[k] && typeof base[k] === "object" && !Array.isArray(base[k])) base[k] = fusion(base[k], x[k]);
    else if (typeof base[k] === typeof x[k]) base[k] = x[k];
  }
  return base;
}
function nettoyer(x) {
  const d = neuf();
  if (!x || typeof x !== "object") return d;
  if (VEHICULES[x.veh]) d.veh = x.veh;
  d.pret = x.v === 2 && !!x.pret;
  d.reglages = fusion(d.reglages, x.reglages);
  d.dernierExport = +x.dernierExport || 0;
  d.bulleCopiee = typeof x.bulleCopiee === "string" ? x.bulleCopiee : "";
  d.bulleCfg = x.bulleCfg && typeof x.bulleCfg === "object" ? x.bulleCfg : (d.bulleCopiee ? cfgDepuisAdresse(d.bulleCopiee) : null);
  if (Array.isArray(x.sessions)) {
    for (const s of x.sessions) {
      if (!s || !(+s.debut > 0)) continue;
      d.sessions.push({ id: String(s.id || uid()), veh: VEHICULES[s.veh] ? s.veh : d.veh, debut: +s.debut, fin: +s.fin || null,
        pauses: Array.isArray(s.pauses) ? s.pauses.filter((p) => p && +p.debut > 0).map((p) => ({ debut: +p.debut, fin: +p.fin || null })) : [],
        gains: +s.gains > 0 ? +s.gains : 0, km: +s.km > 0 ? +s.km : 0 });
    }
  }
  return d;
}
let data, sauvegardeOk = true;
function charger() {
  let brut = null;
  try { brut = localStorage.getItem(KEY); return nettoyer(JSON.parse(brut)); }
  catch (e) { try { if (brut) localStorage.setItem(KEY + ".secours", brut); } catch (e2) {} return neuf(); }
}
function sauver() { try { localStorage.setItem(KEY, JSON.stringify(data)); sauvegardeOk = true; } catch (e) { sauvegardeOk = false; } }
data = charger();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
const R = () => data.reglages;
const enCours = () => data.sessions.find((s) => !s.fin) || null;
const enPause = (s) => s && s.pauses.some((p) => !p.fin);

// ---------- Sources en ligne ----------
let meteo = null, meteoErreur = false, meteoCharge = false, meteoEssai = 0;
async function chargerMeteo(forcer) {
  try {
    const cache = JSON.parse(localStorage.getItem("rentable.meteo") || "null");
    if (!forcer && cache && Date.now() - cache.t < 15 * 60000) { meteo = cache.m; return; }
  } catch (e) {}
  // Sans réseau : un essai toutes les 2 minutes au plus (sinon l'écran se redessine en boucle et vide la batterie).
  if (meteoCharge || (!forcer && Date.now() - meteoEssai < 2 * 60000)) return;
  meteoCharge = true; meteoEssai = Date.now();
  try {
    const r = await fetch("https://api.open-meteo.com/v1/forecast?latitude=" + LILLE.lat + "&longitude=" + LILLE.lon +
      "&current=temperature_2m,precipitation,wind_speed_10m,wind_gusts_10m,weather_code&hourly=precipitation_probability&timezone=Europe%2FParis&forecast_days=2",
      { cache: "no-store", referrerPolicy: "no-referrer" });
    if (!r.ok) throw new Error("http " + r.status);
    const j = await r.json(), c = j.current || {};
    let pluieBientot = 0;
    const now = Date.now();
    (j.hourly && j.hourly.time || []).forEach((t, i) => { const x = new Date(t).getTime(); if (x > now - 3600000 && x < now + 3 * 3600000) pluieBientot = Math.max(pluieBientot, j.hourly.precipitation_probability[i] || 0); });
    meteo = { t: now, temp: c.temperature_2m, pluie: c.precipitation || 0, vent: c.wind_speed_10m, rafales: c.wind_gusts_10m, code: c.weather_code, pluieBientot };
    localStorage.setItem("rentable.meteo", JSON.stringify({ t: now, m: meteo }));
    meteoErreur = false;
  } catch (e) { meteoErreur = true; }
  finally { meteoCharge = false; if (onglet === "accueil" && data.pret) afficher(); }
}
function libelleMeteo(code) {
  if (code == null) return "";
  if (code === 0) return "Ciel dégagé"; if (code <= 3) return "Nuageux"; if (code <= 48) return "Brouillard";
  if (code <= 57) return "Bruine"; if (code <= 67) return "Pluie"; if (code <= 77) return "Neige"; if (code <= 82) return "Averses"; return "Orage";
}
const CHAMP_CARBU = { essence: ["e10_prix", "sp95_prix", "sp98_prix"], hybride: ["e10_prix", "sp95_prix", "sp98_prix"], diesel: ["gazole_prix"], gpl: ["gplc_prix"], e85: ["e85_prix"] };
async function prixCarburantLille(carbu) {
  const champs = CHAMP_CARBU[carbu];
  if (!champs) return null;
  const url = "https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/records?select=" +
    champs.join(",") + "&where=" + encodeURIComponent('ville in ("Lille","Villeneuve-d\'Ascq","Lomme","La Madeleine","Lambersart","Marcq-en-Barœul","Ronchin","Faches-Thumesnil","Hellemmes")') + "&limit=100";
  const r = await fetch(url, { cache: "no-store", referrerPolicy: "no-referrer" });
  if (!r.ok) throw new Error("http " + r.status);
  const j = await r.json(), prix = [];
  for (const s of j.results || []) for (const c of champs) if (s[c] > 0.5 && s[c] < 4) { prix.push(s[c]); break; }
  if (!prix.length) return null;
  prix.sort((a, b) => a - b);
  return { moyenne: prix.reduce((a, b) => a + b, 0) / prix.length, mini: prix[0], stations: prix.length };
}
async function majPrixCarburant(silencieux, veh) {
  veh = veh || (MOTORISES.includes(data.veh) ? data.veh : "voiture");
  const v = R()[veh];
  if (v.carbu === "electrique") return;
  try {
    const r = await prixCarburantLille(v.carbu);
    if (r) { v.prixL = Math.round(r.moyenne * 1000) / 1000; v.prixDate = Date.now(); sauver(); if (!silencieux) toast("Prix moyen du jour à Lille : " + nb(r.moyenne, 3) + " €/L (" + r.stations + " stations)."); afficher(); }
  } catch (e) { if (!silencieux) toast("Prix du carburant indisponible (réseau ?)."); }
}
// Base officielle ADEME : voitures vendues aujourd'hui, consommation « basse vitesse » (ville). Classement des énergies : energieAdeme (calc.js).
async function chercherAdeme(q) {
  const url = "https://data.ademe.fr/data-fair/api/v1/datasets/ademe-car-labelling/lines?size=12&q=" + encodeURIComponent(q) +
    "&select=Marque,Libell%C3%A9_mod%C3%A8le,Description_Commerciale,Energie,Conso_basse_vitesse_Max,Conso_vitesse_mixte_Max,Conso_elec_Max";
  const r = await fetch(url, { cache: "no-store", referrerPolicy: "no-referrer" });
  if (!r.ok) throw new Error("http " + r.status);
  const j = await r.json(), vus = new Set(), res = [];
  for (const x of j.results || []) {
    const en = energieAdeme(x.Energie), carbu = en.carbu;
    let conso = carbu === "electrique" ? x.Conso_elec_Max : (x.Conso_basse_vitesse_Max || x.Conso_vitesse_mixte_Max);
    if (!(conso > 0)) continue;
    if (carbu === "electrique" && conso > 60) conso = conso / 10; // Wh/km → kWh/100 km
    const nom = majuscule(String(x.Marque || "").toLowerCase()) + " " + (x.Description_Commerciale || x["Libellé_modèle"] || "");
    const cle = nom + carbu + conso.toFixed(1);
    if (vus.has(cle)) continue; vus.add(cle);
    res.push({ id: "ademe", nom: nom.trim(), carbu, conso: Math.round(conso * 10) / 10,
      src: "ADEME" + (en.hyb && carbu === "diesel" ? " · diesel hybride" : "") + (en.rech ? " · rechargeable : conso plus haute si tu ne recharges pas" : "") });
  }
  return res;
}

// ---------- Interface ----------
const app = document.getElementById("app");
const feuille = document.getElementById("sheet");
let onglet = "accueil";

function afficher() {
  if (!data.pret) { app.replaceChildren(assistant()); return; }
  const actif = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.k : null;
  app.replaceChildren(enTete(), ECRANS[onglet](), navigation());
  if (actif) { const el = app.querySelector('[data-k="' + actif + '"]'); if (el) el.focus(); }
}
function enTete() {
  return h("header", { class: "top" },
    h("div", { class: "veh", role: "tablist", "aria-label": "Véhicule" },
      Object.entries(VEHICULES_COURT).map(([k, lib]) => h("button", {
        class: "veh-b" + (data.veh === k ? " on" : ""), role: "tab", "aria-selected": data.veh === k ? "true" : "false",
        onclick: () => { data.veh = k; const s = enCours(); if (s) s.veh = k; sauver(); afficher(); },
      }, lib))),
    h("button", { class: "reg-b" + (onglet === "reglages" ? " on" : ""), "aria-label": "Réglages", onclick: () => { onglet = "reglages"; afficher(); window.scrollTo(0, 0); } }, icone("reglages")));
}
const ONGLETS = [["accueil", "Accueil"], ["bulle", "Bulle"], ["historique", "Historique"]];
function navigation() {
  const s = enCours();
  return h("nav", { class: "nav" }, ONGLETS.map(([k, lib]) => h("button", {
    class: "nav-b" + (onglet === k ? " on" : ""), "aria-current": onglet === k ? "page" : null,
    onclick: () => { onglet = k; afficher(); window.scrollTo(0, 0); },
  }, icone(k), lib, k === "accueil" && s ? h("span", { class: "pastille", "aria-label": "en ligne" }) : null)));
}
const ICONES = {
  accueil: "M3 11l9-7 9 7M5 9.5V20h5v-6h4v6h5V9.5",
  bulle: "M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8z",
  historique: "M5 19V11M10 19V6M15 19v-5M20 19V9",
  reglages: "M12 9a3 3 0 100 6 3 3 0 000-6zM19 12l2-1-1-3-2 .2-1.3-1.3.2-2-3-1-1 2h-1.8l-1-2-3 1 .2 2L7 7.2 5 7 4 10l2 1v1.8l-2 1 1 3 2-.2 1.3 1.3-.2 2 3 1 1-2h1.8l1 2 3-1-.2-2 1.3-1.3 2 .2 1-3-2-1z",
};
function icone(k) {
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  for (const [a, v] of [["viewBox", "0 0 24 24"], ["width", "22"], ["height", "22"], ["aria-hidden", "true"], ["class", "nav-ic"]]) svg.setAttribute(a, v);
  const p = document.createElementNS(NS, "path");
  for (const [a, v] of [["d", ICONES[k]], ["fill", "none"], ["stroke", "currentColor"], ["stroke-width", "1.8"], ["stroke-linecap", "round"], ["stroke-linejoin", "round"]]) p.setAttribute(a, v);
  svg.append(p); return svg;
}
const carte = (...kids) => h("section", { class: "card" }, ...kids);
const ligne = (lib, val, cls) => h("div", { class: "row" }, h("span", { class: "muted" }, lib), h("span", { class: "num " + (cls || "") }, val));
const note = (t) => h("p", { class: "note" }, t);

// ---------- Mise en route (premier lancement) ----------
let etape = 1;
function assistant() {
  const st = R();
  const corps = [h("p", { class: "etape-k" }, "Mise en route · étape " + etape + " sur 3")];
  if (etape === 1) {
    corps.push(h("h1", { class: "titre" }, "Tu livres avec quoi ?"),
      h("div", { class: "choix" }, Object.entries(VEHICULES).map(([k, lib]) => h("button", {
        class: "choix-b" + (data.veh === k ? " on" : ""), onclick: () => { data.veh = k; sauver(); afficher(); } }, lib))),
      note("Tu pourras changer à tout moment avec l'onglet en haut de l'appli."),
      h("button", { class: "btn big go", onclick: () => { etape = 2; afficher(); } }, "Continuer"));
  } else if (etape === 2) {
    if (MOTORISES.includes(data.veh)) {
      corps.push(h("h1", { class: "titre" }, data.veh === "voiture" ? "Ta voiture" : "Ton scooter"), blocMoteur(data.veh, true),
        h("p", { class: "alerte" }, "Rappel : livrer en " + (data.veh === "voiture" ? "voiture" : "scooter") + " exige une licence de transport (inscription au registre, formation, 1 800 € de capacité financière)."));
    } else if (data.veh === "vae") {
      corps.push(h("h1", { class: "titre" }, "Ton vélo électrique"), champReglage(st.vae, "fixe", "Location, assurance et téléphone", "€/mois"),
        note("130 € par mois correspond à une location chez Zoomo. Mets 0 si le vélo est à toi et déjà payé."));
    } else {
      corps.push(h("h1", { class: "titre" }, "Ton vélo"), champReglage(st.velo, "fixe", "Assurance et téléphone", "€/mois"));
    }
    corps.push(h("div", { class: "actions" },
      h("button", { class: "btn", onclick: () => { etape = 1; afficher(); } }, "Retour"),
      h("button", { class: "btn go", onclick: () => { etape = 3; afficher(); } }, "Continuer")));
  } else {
    corps.push(h("h1", { class: "titre" }, "Ton objectif"),
      champReglage(st, "S", "Net que tu veux gagner par heure connectée", "€/h"),
      note("La moyenne nationale est de 6 à 8 € net de l'heure. Une offre est RENTABLE si elle rapporte au moins 1,5 fois ce montant pendant la course, parce que l'attente entre deux courses ne rapporte rien."),
      h("p", { class: "champ-l" }, "Tes cotisations URSSAF"),
      h("div", { class: "choix deux" },
        h("button", { class: "choix-b" + (st.urssaf === 21.2 ? " on" : ""), onclick: () => { st.urssaf = 21.2; sauver(); afficher(); } }, "21,2 %", h("small", {}, "cas normal")),
        h("button", { class: "choix-b" + (st.urssaf === 10.6 ? " on" : ""), onclick: () => { st.urssaf = 10.6; sauver(); afficher(); } }, "10,6 %", h("small", {}, "1re année avec l'ACRE"))),
      h("div", { class: "actions" },
        h("button", { class: "btn", onclick: () => { etape = 2; afficher(); } }, "Retour"),
        h("button", { class: "btn go", onclick: () => { data.pret = true; onglet = "bulle"; sauver(); afficher(); window.scrollTo(0, 0); } }, "Terminer")));
  }
  return h("main", { class: "screen assistant" }, corps);
}

function champReglage(obj, k, lib, u, apres) {
  return h("label", { class: "reg" }, h("span", {}, lib),
    h("span", { class: "champ-i" },
      h("input", { inputMode: "decimal", value: String(obj[k]).replace(".", ","), "data-k": "r-" + lib,
        onchange: (e) => { const x = lireNombre(e.target.value); if (x != null && x >= 0) { obj[k] = x; sauver(); if (apres) apres(); toast("Enregistré."); afficher(); } else e.target.value = String(obj[k]).replace(".", ","); } }),
      h("span", { class: "unite" }, u)));
}

// Choix du véhicule à moteur. Voiture : liste intégrée (anciens modèles compris) + base officielle ADEME + saisie libre.
// Scooter : liste intégrée + saisie libre (la base ADEME ne contient que des voitures).
let rechercheTexte = "", rechercheRes = null, rechercheEtat = "", rechercheTimer = null;
function blocMoteur(veh, assistantMode) {
  const v = R()[veh], voiture = veh === "voiture";
  const res = h("div", { class: "res" });
  const champ = h("input", { "data-k": "rech-" + veh, placeholder: voiture ? "Ex. : Clio 4 dCi, 208, Yaris…" : "Ex. : 125, PCX, Niu…", value: rechercheTexte, autocomplete: "off",
    oninput: (e) => { rechercheTexte = e.target.value; clearTimeout(rechercheTimer); rechercheTimer = setTimeout(lancerRecherche, 450); remplir(); } });
  function choisir(m) {
    v.modele = m.id; v.nom = m.nom; v.carbu = m.carbu; v.conso = m.conso; sauver();
    rechercheTexte = ""; rechercheRes = null; rechercheEtat = "";
    toast(m.nom + " : " + nb(m.conso, 1) + " " + (m.carbu === "electrique" ? "kWh" : "L") + "/100 km en ville.");
    if (m.carbu !== "electrique") majPrixCarburant(true, veh);
    afficher();
  }
  function remplir() {
    const q = rechercheTexte.trim().toLowerCase();
    const items = [];
    if (q.length >= 2) {
      const mots = q.replace(/clio 4/g, "clio iv").replace(/clio 3/g, "clio iii").replace(/clio 5/g, "clio v").split(/\s+/);
      for (const m of voiture ? MODELES : MODELES_SCOOTER) if (mots.every((w) => m[1].toLowerCase().includes(w) || m[0].includes(w))) items.push({ id: m[0], nom: m[1], carbu: m[2], conso: m[3], src: "Liste Rentable" });
      if (voiture) for (const x of rechercheRes || []) items.push(x);
    }
    res.replaceChildren(
      ...items.slice(0, 12).map((m) => h("button", { class: "res-b", onclick: () => choisir(m) },
        h("span", {}, m.nom, h("br"), h("span", { class: "muted" }, CARBURANTS[m.carbu] + " · " + m.src)),
        h("span", { class: "num" }, nb(m.conso, 1) + (m.carbu === "electrique" ? " kWh" : " L")))),
      q.length >= 2 && rechercheEtat ? note(rechercheEtat) : null,
      q.length >= 2 && !items.length && !rechercheEtat ? note("Aucun modèle trouvé. Saisis ta consommation à la main ci-dessous.") : null);
    for (const n of [...res.childNodes]) if (n.nodeType === 3) n.remove();
  }
  remplir();
  return h("div", { class: "card" },
    h("p", { class: "voiture-act" }, h("span", { class: "muted" }, voiture ? "Voiture choisie" : "Scooter choisi"), h("br"), h("strong", {}, v.nom || "Aucun"),
      h("br"), h("span", { class: "num" }, CARBURANTS[v.carbu] + " · " + nb(v.conso, 1) + " " + unite(veh, R()) + " en ville")),
    h("label", { class: "reg" }, h("span", {}, "Changer de modèle"), h("span", { class: "champ-i" }, champ)),
    res,
    note(voiture ? "Recherche dans une liste de modèles courants (anciens compris) et dans la base officielle ADEME des voitures vendues aujourd'hui. Les chiffres sont des consommations en ville : remplace-les par celle de ton ordinateur de bord si tu la connais."
      : "Choisis dans la liste ou tape ta consommation. Les chiffres sont des estimations en ville."),
    h("label", { class: "reg" }, h("span", {}, "Énergie"), h("select", { onchange: (e) => { v.carbu = e.target.value; sauver(); if (v.carbu !== "electrique") majPrixCarburant(true, veh); afficher(); } },
      Object.entries(CARBURANTS).filter(([k]) => voiture || ["essence", "electrique"].includes(k)).map(([k, lib]) => h("option", { value: k, selected: v.carbu === k }, lib)))),
    champReglage(v, "conso", "Je connais ma consommation", unite(veh, R()), () => { v.modele = "perso"; v.nom = (voiture ? "Ma voiture" : "Mon scooter") + " (" + nb(v.conso, 1) + " " + (v.carbu === "electrique" ? "kWh" : "L") + ")"; }),
    v.carbu === "electrique" ? champReglage(v, "prixKwh", "Prix de la recharge", "€/kWh")
      : h("div", {}, champReglage(v, "prixL", "Prix du " + (v.carbu === "diesel" ? "gazole" : "carburant"), "€/L"),
        h("button", { class: "btn", onclick: () => majPrixCarburant(false, veh) }, "Prendre le prix du jour à Lille")),
    assistantMode ? null : champReglage(v, "usure", "Usure (pneus, freins, vidange, décote)", "€/km"),
    champReglage(v, "fixe", "Assurance pro, licence, téléphone" + (veh === "scooter" ? ", location" : ""), "€/mois"));

  async function lancerRecherche() {
    const q = rechercheTexte.trim();
    if (!voiture || q.length < 3) { rechercheRes = null; rechercheEtat = ""; remplir(); return; }
    rechercheEtat = "Recherche dans la base ADEME…"; remplir();
    try { rechercheRes = await chercherAdeme(q); rechercheEtat = ""; }
    catch (e) { rechercheRes = []; rechercheEtat = "Base ADEME indisponible (réseau ?) : seule la liste intégrée est affichée."; }
    if (rechercheTexte.trim() === q) remplir();
  }
}

// ---------- Accueil ----------
const NIVEAUX = {
  top: ["Excellent moment", "C'est un des meilleurs créneaux : vas-y."],
  bon: ["Bon moment", "Ça vaut le coup de livrer."],
  moyen: ["Moment moyen", "Peut valoir le coup près des restaurants ; sinon, attends un meilleur créneau."],
  non: ["Pas rentable maintenant", "Peu de commandes attendues : ton heure risque de rapporter peu."],
};
const niveauDe = (net, S) => (net >= S ? "top" : net >= 0.75 * S ? "bon" : net >= 0.55 * S ? "moyen" : "non");
function ecranAccueil() {
  const maintenant = new Date(), st = R(), veh = data.veh, s = enCours();
  const f = 1 + st.marge / 100;
  const est = estimerMoment(maintenant, veh, st, meteo ? { pluie: meteo.pluie, temp: meteo.temp } : null, null, f);
  const perso = netParHeure(data.sessions, st, Date.now())[maintenant.getHours()];
  const persoOk = perso.soirs >= 3 && perso.netH != null;
  const net = persoOk ? perso.netH : est.netH;
  const niveau = niveauDe(net, st.S);
  const bloc = [];

  // Bloc « en ligne »
  if (s) {
    const n = netSoiree(s, st, Date.now()), pause = enPause(s);
    bloc.push(h("section", { class: "online" + (pause ? " pause" : "") },
      h("p", { class: "online-k" }, h("span", { class: "dot" }), pause ? "En pause" : "En ligne", " · depuis " + heure(s.debut) + " · " + duree(n.minutes)),
      h("p", { class: "online-s" }, pause ? "Tu peux cacher la bulle : ton icône « Bulle » ou triple-clic sur le bouton latéral." : "Bulle affichée ? Touche-la sur chaque offre Uber. Sinon : ton icône « Bulle » ou triple-clic sur le bouton latéral."),
      h("div", { class: "actions" },
        h("button", { class: "btn", onclick: () => { if (pause) s.pauses.find((p) => !p.fin).fin = Date.now(); else s.pauses.push({ debut: Date.now(), fin: null }); sauver(); afficher(); } }, pause ? "Reprendre" : "Pause"),
        h("button", { class: "btn ko", onclick: horsLigne }, "Passer hors ligne"))));
  } else {
    bloc.push(h("button", { class: "btn big go", onclick: enLigne }, "Passer en ligne"),
      note("Démarre le chrono de ta soirée. Ensuite, touche ton icône « Bulle » (ou triple-clic sur le bouton latéral) : la bulle apparaît par-dessus Uber."));
  }

  // Le moment
  bloc.push(h("section", { class: "hero " + niveau },
    h("p", { class: "hero-k" }, majuscule(JOURS[maintenant.getDay()]) + " " + heure(maintenant) + " · " + VEHICULES[veh]),
    h("h1", { class: "hero-t" }, NIVEAUX[niveau][0]),
    h("p", { class: "hero-big num" }, "≈ " + eur(net, 0), h("small", {}, " net / heure")),
    h("p", { class: "hero-s" }, (niveau === "non" || niveau === "moyen") && !persoOk && est.demande >= 1
      ? "Il y a des commandes, mais " + (heurePointe(maintenant, veh, false).facteur > 1 ? "les bouchons et " : "") + "tes coûts mangent le gain : n'accepte que ce que la bulle valide."
      : NIVEAUX[niveau][1]),
    h("p", { class: "hero-src" }, persoOk ? "Ta moyenne réelle à cette heure (" + perso.soirs + " soirées)."
      : "Estimation : moyennes Uber 2025, heure, jour, météo et tes coûts. Attente ≈ " + Math.round(est.attente) + " min entre deux courses.")));

  if (meteo) {
    const deuxRoues = veh !== "voiture";
    const avis = meteo.pluie >= 0.3 ? "Il pleut : souvent plus de commandes" + (deuxRoues ? ", mais freinage plus long sur les pavés." : ".")
      : meteo.pluieBientot >= 60 ? "Pluie probable dans les 3 h." : "Pas de pluie annoncée dans les 3 h.";
    const alerte = deuxRoues && (meteo.rafales || 0) >= 50 ? "Rafales de " + nb(meteo.rafales, 0) + " km/h : dangereux à vélo." : deuxRoues && meteo.temp <= 1 ? "Risque de verglas." : null;
    bloc.push(carte(h("div", { class: "meteo" }, h("span", { class: "meteo-t num" }, nb(meteo.temp, 0) + "°"),
      h("span", {}, libelleMeteo(meteo.code) + " à Lille", h("br"), h("span", { class: "muted" }, avis))),
      alerte ? h("p", { class: "alerte" }, alerte) : null));
  } else if (meteoErreur) bloc.push(note("Météo indisponible (pas de réseau ?)."));

  const pointe = heurePointe(maintenant, veh, true);
  if (pointe.facteur > 1) bloc.push(carte(h("p", { class: "alerte" }, "Heure de pointe : " + (veh === "voiture" ? "en voiture" : "en scooter") + ", le centre-ville peut rallonger tes courses de " + Math.round((pointe.facteur - 1) * 100) + " %."),
    note("Attends plutôt hors de l'hyper-centre (Moulins, Fives, Vauban, La Madeleine) et touche la bulle : elle compte les bouchons et te dit si la course passe par le centre. Estimation selon l'heure, pas du trafic en direct.")));

  const zones = zonesMaintenant(maintenant, null).slice(0, 3);
  const hFrac = maintenant.getHours() + maintenant.getMinutes() / 60;
  bloc.push(carte(h("h2", {}, "Où te placer"),
    zones.length ? h("ol", { class: "zones" }, zones.map((z) => h("li", {}, h("strong", {}, z.nom), h("span", { class: "muted" }, z.pourquoi)))) : note("Aucune zone vraiment active à cette heure."),
    note((hFrac >= 0.5 && hFrac < 6 ? "Après minuit et demi, prends surtout des courses qui finissent près de chez toi. " : "") + "Évite Roubaix ou Tourcoing en destination : retour non payé. Zones : suppositions, pas de données publiques.")));

  const suite = [];
  for (let i = 1; i <= 24; i++) { const d = new Date(maintenant.getTime() + i * 3600000); d.setMinutes(0, 0, 0); suite.push({ d, e: estimerMoment(d, veh, st, null, null, f) }); }
  const meilleurs = suite.slice().sort((a, b) => b.e.netH - a.e.netH).slice(0, 3).sort((a, b) => a.d - b.d);
  const demain = new Date(maintenant.getTime() + 86400000).getDate();
  const quand = (d) => (d.getDate() === maintenant.getDate() ? "" : d.getDate() === demain ? "demain " : "") + d.getHours() + "h";
  bloc.push(carte(h("h2", {}, "Les 24 prochaines heures"),
    h("div", { class: "barres" }, suite.map(({ d, e }, i) => h("div", { class: "barre" },
      h("i", { class: e.niveau, style: "height:" + Math.max(4, Math.min(100, (e.netH / (1.5 * st.S)) * 100)) + "%" }),
      h("span", {}, i % 3 === 0 ? d.getHours() + "h" : "")))),
    note("Meilleurs créneaux : " + meilleurs.map((x) => quand(x.d) + " (≈ " + eur(x.e.netH, 0) + "/h)").join(", ") + ".")));

  if (Date.now() - (meteo ? meteo.t : 0) > 15 * 60000) chargerMeteo();
  return h("main", { class: "screen" }, bloc);
}
function enLigne() {
  if (enCours()) return;
  data.sessions.push({ id: uid(), veh: data.veh, debut: Date.now(), fin: null, pauses: [], gains: 0, km: 0 });
  sauver(); afficher();
  toast("En ligne. Affiche la bulle : ton icône « Bulle » ou triple-clic sur le bouton latéral.");
}
function horsLigne() {
  const s = enCours(); if (!s) return;
  const gains = h("input", { inputMode: "decimal", placeholder: "45,30" });
  const km = h("input", { inputMode: "decimal", placeholder: "facultatif" });
  feuille.replaceChildren(h("div", { class: "sheet" },
    h("h2", { id: "sheet-title" }, "Êtes-vous sûr de passer hors ligne ?"),
    h("p", {}, "L'appli arrête de compter ton temps. Pour connaître ton vrai net de la soirée :"),
    h("label", { class: "champ" }, h("span", { class: "champ-l" }, "Total versé par Uber ce soir (écran Revenus, pourboires compris)"), h("span", { class: "champ-i" }, gains, h("span", { class: "unite" }, "€"))),
    h("label", { class: "champ" }, h("span", { class: "champ-l" }, "Km parcourus (compteur), sinon estimés"), h("span", { class: "champ-i" }, km, h("span", { class: "unite" }, "km"))),
    h("div", { class: "actions" },
      h("button", { class: "btn", onclick: () => feuille.close() }, "Annuler"),
      h("button", { class: "btn ko", onclick: () => {
        s.fin = Date.now(); for (const p of s.pauses) if (!p.fin) p.fin = s.fin;
        const g = lireNombre(gains.value), k = lireNombre(km.value);
        s.gains = g > 0 && g < 2000 ? g : 0; s.km = k > 0 && k < 1000 ? k : 0;
        if (!s.gains && s.fin - s.debut < 2 * 60000) data.sessions = data.sessions.filter((x) => x !== s);
        sauver(); feuille.close(); onglet = "historique"; afficher();
        toast("Hors ligne. Cache la bulle : ton icône « Bulle » ou triple-clic sur le bouton latéral.");
      } }, "Hors ligne"))));
  feuille.showModal();
}

// ---------- Bulle ----------
function cfgBulle() {
  const st = R(), veh = data.veh;
  return { v: veh, u: st.urssaf, ck: Math.round(coutKm(veh, st) * 1000) / 1000, s: st.S, f: Math.round((1 + st.marge / 100) * 100) / 100,
    pkm: st.regles[veh], kmax: st.regles.kmax, pmin: st.regles.pmin };
}
// Réglages contenus dans une adresse de bulle (pour savoir si celle du raccourci est encore bonne).
function cfgDepuisAdresse(adr) {
  try { const q = new URLSearchParams(String(adr).split("#")[1] || ""); const n = (k) => (q.has(k) ? parseFloat(q.get(k)) : null);
    return { v: q.get("v"), u: n("u"), ck: n("ck"), s: n("s"), f: n("f"), pkm: n("pkm"), kmax: n("kmax"), pmin: n("pmin") }; } catch (e) { return null; }
}
// L'adresse copiée reste bonne si seul le prix du carburant a un peu bougé (moins de 2 centimes par km).
function bulleAJour(adr) {
  const a = data.bulleCfg, b = cfgDepuisAdresse(adr);
  if (!a || !b) return false;
  return a.v === b.v && a.u === b.u && a.s === b.s && a.f === b.f && a.pkm === b.pkm && a.kmax === b.kmax && a.pmin === b.pmin && Math.abs((a.ck || 0) - (b.ck || 0)) <= 0.02;
}
function adresseBulle() {
  const c = cfgBulle(), rg = R().regles, veh = data.veh;
  // Les règles ne sont ajoutées que si elles diffèrent des valeurs par défaut : une adresse déjà copiée reste valable.
  let regles = "";
  if (rg[veh] !== REGLES_DEFAUT[veh]) regles += "&pkm=" + rg[veh];
  if (rg.kmax !== REGLES_DEFAUT.kmax) regles += "&kmax=" + rg.kmax;
  if (rg.pmin !== REGLES_DEFAUT.pmin) regles += "&pmin=" + rg.pmin;
  return BULLE_URL + "#v=" + c.v + "&u=" + c.u + "&ck=" + c.ck + "&s=" + c.s + "&f=" + c.f + regles + "&t=";
}
let saisieOuverte = false, saisie = { p: "", km: "", min: "" };
function ecranBulle() {
  const st = R(), adr = adresseBulle(), aJour = bulleAJour(adr), c = cfgBulle();
  const etapes = [
    ["Avant de commencer", "Touche « Copier l'adresse » ci-dessus. Elle reste en mémoire pendant que tu crées le raccourci."],
    ["Créer le raccourci", "Ouvre l'appli Raccourcis. En bas, onglet « Raccourcis ». Touche + en haut à droite. Touche le titre « Nouveau raccourci » tout en haut › Renommer › tape Rentable › OK."],
    ["Action 1 : la capture", "Touche la barre « Rechercher des actions » en bas, tape capture, touche « Prendre une capture d'écran ». Un bloc apparaît : rien à régler."],
    ["Action 2 : lire le texte", "Touche à nouveau la barre de recherche en bas, tape extraire, touche « Extraire le texte de l'image ». Le bloc affiche « Extraire le texte de Capture d'écran » : c'est bon, rien à changer."],
    ["Action 3 : préparer le texte", "Recherche encoder, touche « Encoder en URL ». Le bloc affiche « URL Encoder Texte de l'image » : c'est bon. Sinon, touche le mot bleu et choisis le texte de l'image."],
    ["Action 4 : l'adresse", "Recherche URL, touche l'action qui s'appelle simplement « URL ». Touche le champ gris du bloc, appui long › Coller : l'adresse finit par « &t= ». Touche juste après « &t= » (pas sur le +, qui ajoute une 2e adresse). Dans la barre au-dessus du clavier, touche la variable qui vient du bloc « URL Encoder » (sinon : « Sélectionner une variable », puis touche le 3e bloc). Une petite bulle bleue doit être collée au bout de l'adresse."],
    ["Action 5 : afficher le verdict", "Recherche afficher, touche « Afficher la vue web » (ou « Afficher la page web » selon iOS). Le bloc affiche « … à URL » : rien à changer. Reviens en arrière (flèche en haut à gauche) : le raccourci est enregistré."],
    ["Premier essai", "Touche le raccourci Rentable dans la liste. iOS demande des autorisations : touche « Toujours autoriser » à chaque fois. Le verdict dira « Offre non lue » (il a lu l'écran de Raccourcis) : c'est normal, ça marche."],
    ["Brancher la bulle", "Réglages de l'iPhone › Accessibilité › Toucher › AssistiveTouch › active AssistiveTouch : une bulle grise apparaît. Dans le même écran, « Actions personnalisées » › « Simple toucher » › descends jusqu'à « Raccourcis » › choisis Rentable."],
    ["Mode en ligne", "Réglages › Accessibilité › tout en bas « Raccourci Accessibilité » › coche AssistiveTouch. Désormais : triple-clic sur le bouton latéral = bulle affichée (en ligne) ou cachée (hors ligne)."],
    ["Bouton sur l'écran d'accueil", "Raccourcis › + › nomme-le Bulle › action « Définir AssistiveTouch » › touche « Activer » et choisis « Basculer ». Puis touche le nom en haut › « Ajouter à l'écran d'accueil ». Un toucher sur l'icône = bulle affichée ou cachée."],
  ];

  return h("main", { class: "screen" },
    h("h1", { class: "titre" }, "La bulle"),
    h("p", { class: "intro" }, "Quand une offre Uber s'affiche, touche la bulle : en 2 secondes, le verdict apparaît par-dessus Uber, sans rien taper. Ferme-le avec « OK » et accepte ou refuse dans Uber."),
    carte(h("h2", {}, "Ton adresse de bulle"),
      ligne("Véhicule", VEHICULES[c.v]),
      ligne("Coût par km (énergie + usure)", nb(c.ck, 3) + " €"),
      ligne("URSSAF · objectif", nb(c.u, 1) + " % · " + eur(c.s, 0) + "/h"),
      ligne("Marge bouchons et attente resto", "+ " + nb(st.marge, 0) + " %"),
      ligne("Règles : €/km mini · km maxi · prix mini", nb(st.regles[c.v], 2) + " · " + nb(st.regles.kmax, 0) + " km · " + eur(st.regles.pmin, 0)),
      h("p", { class: "code" }, adr),
      h("button", { class: "btn go", onclick: async () => { if (await copier(adr)) { data.bulleCopiee = adr; data.bulleCfg = cfgDepuisAdresse(adr); sauver(); afficher(); } } }, "Copier l'adresse"),
      data.bulleCfg && !aJour ? h("p", { class: "alerte" }, "Tu as changé de véhicule ou de réglages : copie l'adresse, puis dans le raccourci, 4e bloc, remplace le texte bleu avant « Texte d'URL encodée »." ) : null,
      h("button", { class: "btn", onclick: () => { location.href = adr + encodeURIComponent("Livraison\n7,20 €\n22 min (5,1 km) au total\nBurger King\n4 Place Rihour, 59000 Lille\nLivraison\n15 rue Pierre Legrand, 59000 Lille"); } }, "Voir un exemple de verdict")),
    carte(h("h2", {}, "Trajet, Waze et bouchons"),
      note("Si l'adresse du client est à l'écran quand tu touches la bulle, le verdict affiche son quartier et deux boutons « Waze → restaurant » et « Waze → client »."),
      note("Uber montre souvent l'adresse complète seulement après acceptation : touche la bulle à ce moment-là pour avoir Waze. Tu peux aussi régler Waze comme GPS dans l'appli Uber (Compte › Paramètres de l'application › Navigation)."),
      note("Retour à vide : calculé depuis le quartier du client jusqu'à ta base. Choisis ta base en bas de la page de verdict (« Réglages de la bulle »), une seule fois."),
      note("En voiture, en semaine de 11h45 à 14h et de 16h30 à 19h30, la bulle ajoute des bouchons (+25 %, +50 % si la course touche le centre) et peut baisser le verdict d'un cran. Estimation selon l'heure, pas du trafic en direct.")),
    carte(h("h2", {}, "Installer la bulle (une seule fois, 10 min)"),
      h("ol", { class: "etapes" }, etapes.map(([t, d]) => h("li", {}, h("strong", {}, t), h("br"), h("span", { class: "muted" }, d))))),
    carte(h("h2", {}, "Bon à savoir"),
      note("Uber sous-estime souvent la durée (bouchons, attente au restaurant) : la bulle ajoute ta marge (+" + nb(st.marge, 0) + " %, réglable dans Réglages)."),
      note("La bulle lit une capture d'écran que tu déclenches toi-même ; elle n'agit jamais dans Uber. Risque faible mais pas nul pour ton compte : iOS signale à l'appli affichée qu'une capture a été prise."),
      note("iOS ne laisse aucune appli lire les notifications d'Uber ni filmer l'écran en continu sans une vraie appli de l'App Store.")),
    carte(h("h2", {}, "Sans la bulle"),
      saisieOuverte ? saisieManuelle(c) : h("button", { class: "btn", onclick: () => { saisieOuverte = true; afficher(); } }, "Saisir une offre à la main")));
}
function saisieManuelle(c) {
  const box = h("div", { "aria-live": "polite" });
  const champ = (k, lib, u) => h("label", { class: "champ" }, h("span", { class: "champ-l" }, lib),
    h("span", { class: "champ-i" }, h("input", { "data-k": "m-" + k, inputMode: "decimal", value: saisie[k], oninput: (e) => { saisie[k] = e.target.value; maj(); } }), h("span", { class: "unite" }, u)));
  function maj() {
    const v = verdictBulle(lireNombre(saisie.p), lireNombre(saisie.km), lireNombre(saisie.min), c);
    box.replaceChildren(v ? verdictCarte(v, c) : note("Prix, km totaux et minutes annoncées : le verdict s'affiche tout seul."));
  }
  setTimeout(maj, 0);
  return h("div", {}, h("div", { class: "champs" }, champ("p", "Prix", "€"), champ("km", "Km", "km"), champ("min", "Durée", "min")), box);
}
const TXT = { ok: "RENTABLE", lim: "LIMITE", ko: "À REFUSER" };
function verdictCarte(v, c) {
  return h("div", { class: "verdict " + v.verdict },
    h("p", { class: "v-t" }, TXT[v.verdict]),
    h("p", { class: "v-big num" }, eur(v.N), h("small", {}, " net")),
    h("p", { class: "v-s num" }, eur(v.R, 1) + " par heure de course · " + (v.parKm ? nb(v.parKm, 2) + " €/km" : "")),
    h("p", { class: "v-s" }, "Durée comptée " + Math.round(v.T) + " min (annoncé " + v.min + ")"),
    v.raisons && v.raisons.length ? h("p", { class: "v-s" }, v.raisons.map((r) => r.t).join(" · ")) : null,
    v.verdict === "ok" ? null : h("p", { class: "v-c" }, "Rentable à partir de " + eur(v.prixMini) + "."));
}

// ---------- Historique ----------
function lundi(t) { const d = new Date(t); const j = (d.getDay() + 6) % 7; d.setHours(0, 0, 0, 0); return d.getTime() - j * 86400000; }
function ecranHistorique() {
  const st = R();
  const sem = bilanSoirees(data.sessions.filter((s) => s.debut >= lundi(Date.now())), st, Date.now());
  const tout = bilanSoirees(data.sessions, st, Date.now());
  const parH = netParHeure(data.sessions, st, Date.now()).filter((x) => x.netH != null);
  const blocs = [h("h1", { class: "titre" }, "Historique")];
  blocs.push(carte(h("h2", {}, "Cette semaine"),
    ligne("Net dans ta poche", eur(sem.net), sem.net >= 0 ? "gain" : "loss"),
    ligne("Versé par Uber", eur(sem.gains)),
    ligne("Heures en ligne", nb(sem.heures, 1) + " h"),
    ligne("Net par heure", eur(sem.netH), sem.netH >= st.S ? "gain" : ""),
    sem.heures >= 24 ? note("Plus de 24 h cette semaine : garde au moins une soirée de repos.") : null));
  if (!data.sessions.length) blocs.push(note("Passe en ligne depuis l'Accueil et donne le total Uber en fin de soirée : ici apparaîtra ton vrai net par heure, puis tes meilleures heures."));
  else {
    blocs.push(carte(h("h2", {}, "Depuis le début"),
      ligne("Net total", eur(tout.net), tout.net >= 0 ? "gain" : "loss"),
      ligne("Net par heure", eur(tout.netH)),
      ligne("Soirées comptées", String(tout.soirees) + (tout.sansGains ? " (" + tout.sansGains + " sans total Uber)" : ""))));
    if (parH.length) blocs.push(carte(h("h2", {}, "Ton net par heure, selon l'heure"),
      h("table", { class: "tab" }, h("tbody", {}, parH.map((x) => h("tr", {}, h("td", {}, x.h + "h – " + ((x.h + 1) % 24) + "h"),
        h("td", { class: "num " + (x.netH >= st.S ? "gain" : x.netH < 0.55 * st.S ? "loss" : "") }, eur(x.netH)),
        h("td", { class: "muted" }, x.soirs + " soir" + (x.soirs > 1 ? "s" : "")))))),
      note("Fiable à partir de 3 soirs par ligne ; l'écran Accueil s'en sert alors à la place des estimations.")));
    blocs.push(carte(h("h2", {}, "Soirées"), h("ul", { class: "liste" }, data.sessions.slice().reverse().slice(0, 40).map((s) => {
      const n = netSoiree(s, st, Date.now());
      return h("li", {}, h("div", { class: "lc" },
        h("span", {}, dateCourte(s.debut) + " · " + heure(s.debut) + "–" + (s.fin ? heure(s.fin) : "en cours"), h("br"),
          h("span", { class: "muted" }, VEHICULES[s.veh] + " · " + duree(n.minutes) + (s.gains ? " · " + eur(s.gains) + " versés" + (n.kmEstime ? " · km estimés" : "") : ""))),
        s.fin ? (s.gains ? h("span", { class: "num " + (n.net >= 0 ? "gain" : "loss") }, eur(n.net), h("br"), h("span", { class: "muted" }, eur(n.netH, 1) + "/h"))
          : h("button", { class: "btn mini", onclick: () => modifierSoiree(s) }, "Ajouter le total")) : h("span", { class: "muted" }, "en ligne")),
        s.fin ? h("div", { class: "lc-plus" },
          h("button", { class: "btn lien", onclick: () => modifierSoiree(s) }, "Modifier"),
          h("button", { class: "btn lien", onclick: () => confirmer("Supprimer cette soirée ?", "Elle disparaît de tes calculs.", "Supprimer", () => { data.sessions = data.sessions.filter((x) => x !== s); sauver(); afficher(); }) }, "Supprimer")) : null);
    }))));
  }
  return h("main", { class: "screen" }, blocs);
}
function modifierSoiree(s) {
  const gains = h("input", { inputMode: "decimal", value: s.gains ? String(s.gains).replace(".", ",") : "" });
  const km = h("input", { inputMode: "decimal", value: s.km ? String(s.km).replace(".", ",") : "", placeholder: "facultatif" });
  feuille.replaceChildren(h("div", { class: "sheet" },
    h("h2", { id: "sheet-title" }, "Soirée du " + dateCourte(s.debut)),
    h("label", { class: "champ" }, h("span", { class: "champ-l" }, "Total versé par Uber (pourboires compris)"), h("span", { class: "champ-i" }, gains, h("span", { class: "unite" }, "€"))),
    h("label", { class: "champ" }, h("span", { class: "champ-l" }, "Km parcourus"), h("span", { class: "champ-i" }, km, h("span", { class: "unite" }, "km"))),
    h("div", { class: "actions" },
      h("button", { class: "btn", onclick: () => feuille.close() }, "Annuler"),
      h("button", { class: "btn go", onclick: () => { const g = lireNombre(gains.value), k = lireNombre(km.value); s.gains = g > 0 ? g : 0; s.km = k > 0 ? k : 0; sauver(); feuille.close(); afficher(); } }, "Enregistrer"))));
  feuille.showModal();
}

// ---------- Réglages ----------
function ecranReglages() {
  const st = R(), veh = data.veh;
  const blocs = [h("h1", { class: "titre" }, "Réglages")];
  if (MOTORISES.includes(veh)) blocs.push(h("h2", { class: "sous" }, VEHICULES[veh]), blocMoteur(veh, false),
    h("p", { class: "alerte" }, "Livrer en " + VEHICULES[veh].toLowerCase() + " exige une licence de transport. Sans elle : jusqu'à 15 000 € d'amende."));
  if (veh === "vae") blocs.push(carte(h("h2", {}, "Vélo électrique"),
    champReglage(st.vae, "fixe", "Location, assurance, téléphone", "€/mois"), champReglage(st.vae, "usure", "Usure", "€/km"),
    champReglage(st.vae, "kwh", "Consommation", "kWh/100 km"), champReglage(st.vae, "prixKwh", "Prix de l'électricité", "€/kWh")));
  if (veh === "velo") blocs.push(carte(h("h2", {}, "Vélo"),
    champReglage(st.velo, "fixe", "Assurance, téléphone", "€/mois"), champReglage(st.velo, "usure", "Usure", "€/km")));
  blocs.push(note("Coût par km actuel (" + VEHICULES[veh].toLowerCase() + ") : " + nb(coutKm(veh, st), 3) + " €."));
  blocs.push(carte(h("h2", {}, "Calcul"),
    champReglage(st, "S", "Objectif : net par heure connectée", "€/h"),
    champReglage(st, "urssaf", "Cotisations URSSAF", "%"),
    champReglage(st, "marge", "Marge sur la durée annoncée par Uber", "%"),
    note("La marge couvre les bouchons et l'attente au restaurant qu'Uber sous-estime. Si tes courses durent souvent 20 % de plus que prévu, mets 20."),
    champReglage(st, "heuresMois", "Heures en ligne par mois", "h"),
    note("Sert à répartir les frais fixes (assurance, location) sur tes heures.")));
  blocs.push(carte(h("h2", {}, "Règles de la bulle"),
    note("En plus du calcul par heure, comme les filtres des applis pour chauffeurs : si une règle n'est pas respectée, le verdict descend d'un cran et la raison s'affiche."),
    champReglage(st.regles, veh, "€ par km minimum (" + VEHICULES[veh].toLowerCase() + ")", "€/km"),
    champReglage(st.regles, "kmax", "Distance maximum", "km"),
    champReglage(st.regles, "pmin", "Prix minimum d'une offre", "€"),
    note("Repères de la recherche : 1,50 €/km en vélo électrique, 1,70 en vélo, 1,30 en scooter, 1,80 en voiture.")));
  blocs.push(carte(h("h2", {}, "Sauvegarde"),
    note(data.dernierExport ? "Dernière sauvegarde : " + dateCourte(data.dernierExport) + "." : "Aucune sauvegarde pour l'instant. Sur iPhone, les données d'une appli de l'écran d'accueil peuvent parfois être effacées."),
    h("div", { class: "actions" }, h("button", { class: "btn", onclick: exporterJSON }, "Sauvegarder"), h("button", { class: "btn", onclick: () => fichierImport.click() }, "Restaurer")),
    h("button", { class: "btn", onclick: () => { data.pret = false; etape = 1; sauver(); afficher(); } }, "Refaire la mise en route"),
    h("button", { class: "btn lien ko-t", onclick: () => confirmer("Tout effacer ?", "Soirées et réglages seront supprimés de ce téléphone.", "Tout effacer", () => { data = neuf(); sauver(); etape = 1; afficher(); }) }, "Tout effacer")));
  blocs.push(note("Rentable ? version " + VERSION + ". Chiffres officiels : indicateurs Uber Eats France 2025, ADEME, prix des carburants (data.economie.gouv.fr), Open-Meteo. Zones et profils horaires : suppositions."));
  return h("main", { class: "screen" }, blocs);
}

// ---------- Sauvegarde ----------
const fichierImport = h("input", { type: "file", accept: "application/json,.json", class: "cache", onchange: async (e) => {
  const f = e.target.files && e.target.files[0]; e.target.value = "";
  if (!f) return;
  if (f.size > 5 * 1024 * 1024) { toast("Fichier trop gros."); return; }
  try {
    const x = JSON.parse(await f.text());
    if (!x || x.app !== "rentable") throw new Error("format");
    confirmer("Restaurer cette sauvegarde ?", "Elle remplace les données actuelles de ce téléphone.", "Restaurer", () => { data = nettoyer(x.data); data.pret = true; sauver(); afficher(); toast("Sauvegarde restaurée."); });
  } catch (err) { toast("Ce fichier n'est pas une sauvegarde Rentable."); }
} });
document.body.append(fichierImport);
async function exporterJSON() {
  const d = new Date(), nom = "rentable-" + d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + ".json";
  const blob = new Blob([JSON.stringify({ app: "rentable", version: VERSION, data })], { type: "application/json" });
  try {
    const fichier = new File([blob], nom, { type: "application/json" });
    if (navigator.canShare && navigator.canShare({ files: [fichier] })) { await navigator.share({ files: [fichier], title: nom }); data.dernierExport = Date.now(); sauver(); afficher(); return; }
  } catch (e) { if (e && e.name === "AbortError") return; }
  const a = h("a", { href: URL.createObjectURL(blob), download: nom });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  data.dernierExport = Date.now(); sauver(); afficher();
}
async function copier(t) {
  try { await navigator.clipboard.writeText(t); toast("Adresse copiée."); return true; }
  catch (e) { toast("Copie impossible : sélectionne l'adresse à la main."); return false; }
}

// ---------- Fenêtres ----------
function confirmer(titre, texte, bouton, action) {
  feuille.replaceChildren(h("div", { class: "sheet" }, h("h2", { id: "sheet-title" }, titre), h("p", {}, texte),
    h("div", { class: "actions" }, h("button", { class: "btn", onclick: () => feuille.close() }, "Annuler"),
      h("button", { class: "btn ko", onclick: () => { feuille.close(); action(); } }, bouton))));
  feuille.showModal();
}
let toastTimer = null;
function toast(t) {
  let el = document.getElementById("toast");
  if (!el) { el = h("div", { id: "toast", role: "status" }); document.body.append(el); }
  el.textContent = t; el.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("on"), 3500);
}

const ECRANS = { accueil: ecranAccueil, bulle: ecranBulle, historique: ecranHistorique, reglages: ecranReglages };
afficher();
chargerMeteo();
for (const veh of MOTORISES) { const v = R()[veh]; if (data.pret && (data.veh === veh || veh === "voiture") && v.carbu !== "electrique" && Date.now() - (v.prixDate || 0) > 24 * 3600000) majPrixCarburant(true, veh); }
if (!sauvegardeOk) toast("Attention : impossible d'enregistrer sur ce téléphone.");
if (data.sessions.length >= 3 && Date.now() - data.dernierExport > 7 * 86400000) setTimeout(() => toast("Pense à sauvegarder tes données (Réglages › Sauvegarder)."), 1500);

setInterval(() => {
  if (document.visibilityState !== "visible" || feuille.open || !data.pret) return;
  const a = document.activeElement;
  if (a && (a.tagName === "INPUT" || a.tagName === "SELECT")) return;
  if (onglet === "accueil") afficher();
}, 30000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && !feuille.open && data.pret) { afficher(); chargerMeteo(); } });
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js", { scope: "./", updateViaCache: "none" })
    .then((reg) => document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); }))
    .catch(() => {});
}
