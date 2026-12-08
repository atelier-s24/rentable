"use strict";
// Rentable ? : est-ce que ça vaut le coup de livrer maintenant, et est-ce que cette course est bonne à prendre.
// Règles :
// - aucune donnée personnelle ne quitte le téléphone (seules la météo et les prix du carburant sont demandés, sans rien envoyer de toi) ;
// - aucune lecture ni action sur l'appli Uber Eats : tu saisis l'offre, ou un raccourci iPhone t'envoie le texte d'une capture ;
// - le texte n'est jamais injecté en HTML (éléments créés un par un).

const VERSION = "1.0.0";
const KEY = "rentable.data";
const LILLE = { lat: 50.6292, lon: 3.0573 };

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
const majuscule = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const pad = (n) => String(n).padStart(2, "0");
const heure = (t) => { const d = new Date(t); return pad(d.getHours()) + "h" + pad(d.getMinutes()); };
const JOURS = ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"];
const MOIS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
const dateCourte = (t) => { const d = new Date(t); return JOURS[d.getDay()].slice(0, 3) + ". " + d.getDate() + " " + MOIS[d.getMonth()]; };
const duree = (min) => { const m = Math.round(min); return m >= 60 ? Math.floor(m / 60) + " h " + pad(m % 60) : m + " min"; };
function uid() { try { return crypto.randomUUID(); } catch (e) { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); } }
const lireNombre = (v) => { const x = parseFloat(String(v).replace(/\s/g, "").replace(",", ".")); return isFinite(x) ? x : null; };

// ---------- Données ----------
function neuf() { return { v: 1, veh: "vae", reglages: JSON.parse(JSON.stringify(REGLAGES_DEFAUT)), sessions: [], dernierExport: 0, vuIntro: false }; }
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
  d.reglages = fusion(d.reglages, x.reglages);
  d.dernierExport = +x.dernierExport || 0;
  d.vuIntro = !!x.vuIntro;
  if (Array.isArray(x.sessions)) {
    for (const s of x.sessions) {
      if (!s || !(+s.debut > 0)) continue;
      const ses = { id: String(s.id || uid()), veh: VEHICULES[s.veh] ? s.veh : "vae", debut: +s.debut, fin: +s.fin || null,
        pauses: Array.isArray(s.pauses) ? s.pauses.filter((p) => p && +p.debut > 0).map((p) => ({ debut: +p.debut, fin: +p.fin || null })) : [],
        offres: [] };
      for (const o of Array.isArray(s.offres) ? s.offres : []) {
        if (!o || !(+o.p > 0) || !(+o.min > 0) || !(+o.t > 0)) continue;
        ses.offres.push({ id: String(o.id || uid()), t: +o.t, p: +o.p, km: +o.km || 0, min: +o.min, retKm: +o.retKm || 0,
          zone: ZONES.some((z) => z.id === o.zone) ? o.zone : "autre", verdict: String(o.verdict || ""),
          dec: o.dec === "ref" ? "ref" : "acc", livree: +o.livree || null, pourboire: +o.pourboire || 0 });
      }
      d.sessions.push(ses);
    }
  }
  return d;
}
let data;
let sauvegardeOk = true;
function charger() {
  let brut = null;
  try { brut = localStorage.getItem(KEY); return nettoyer(JSON.parse(brut)); }
  catch (e) { try { if (brut) localStorage.setItem(KEY + ".secours", brut); } catch (e2) {} return neuf(); }
}
function sauver() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); sauvegardeOk = true; }
  catch (e) { sauvegardeOk = false; }
}
data = charger();
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
const R = () => data.reglages;
const enCours = () => data.sessions.find((s) => !s.fin) || null;
const enPause = (s) => s && s.pauses.some((p) => !p.fin);

// Réglages envoyés par le raccourci (Safari n'a pas les mêmes données que l'appli de l'écran d'accueil).
let reglagesRaccourci = null;

// ---------- Météo (Open-Meteo, gratuit, sans clé) ----------
let meteo = null, meteoErreur = false, meteoCharge = false;
async function chargerMeteo(forcer) {
  try {
    const cache = JSON.parse(localStorage.getItem("rentable.meteo") || "null");
    if (!forcer && cache && Date.now() - cache.t < 15 * 60000) { meteo = cache.m; return; }
  } catch (e) {}
  if (meteoCharge) return;
  meteoCharge = true;
  try {
    const url = "https://api.open-meteo.com/v1/forecast?latitude=" + LILLE.lat + "&longitude=" + LILLE.lon +
      "&current=temperature_2m,precipitation,wind_speed_10m,wind_gusts_10m,weather_code&hourly=precipitation_probability,precipitation,temperature_2m&timezone=Europe%2FParis&forecast_days=2";
    const r = await fetch(url, { cache: "no-store", referrerPolicy: "no-referrer" });
    if (!r.ok) throw new Error("http " + r.status);
    const j = await r.json();
    const c = j.current || {};
    const maintenant = new Date();
    const prochaines = [];
    for (let i = 0; i < (j.hourly && j.hourly.time ? j.hourly.time.length : 0); i++) {
      const t = new Date(j.hourly.time[i]);
      if (t > maintenant - 3600000 && prochaines.length < 4) prochaines.push({ t: t.getTime(), proba: j.hourly.precipitation_probability[i], pluie: j.hourly.precipitation[i], temp: j.hourly.temperature_2m[i] });
    }
    meteo = { t: Date.now(), temp: c.temperature_2m, pluie: c.precipitation || 0, vent: c.wind_speed_10m, rafales: c.wind_gusts_10m, code: c.weather_code, prochaines };
    localStorage.setItem("rentable.meteo", JSON.stringify({ t: Date.now(), m: meteo }));
    meteoErreur = false;
  } catch (e) { meteoErreur = true; }
  finally { meteoCharge = false; if (onglet === "moment") afficher(); }
}
function libelleMeteo(code) {
  if (code == null) return "";
  if (code === 0) return "Ciel dégagé";
  if (code <= 3) return "Nuageux";
  if (code <= 48) return "Brouillard";
  if (code <= 57) return "Bruine";
  if (code <= 67) return "Pluie";
  if (code <= 77) return "Neige";
  if (code <= 82) return "Averses";
  if (code <= 86) return "Averses de neige";
  return "Orage";
}

// ---------- Prix du carburant du jour (données publiques de l'État) ----------
const CHAMP_CARBU = { essence: ["e10_prix", "sp95_prix", "sp98_prix"], hybride: ["e10_prix", "sp95_prix", "sp98_prix"], diesel: ["gazole_prix"], gpl: ["gplc_prix"], e85: ["e85_prix"] };
async function prixCarburantLille(carbu) {
  const champs = CHAMP_CARBU[carbu];
  if (!champs) return null;
  const url = "https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/records?select=" +
    champs.join(",") + "&where=" + encodeURIComponent('ville in ("Lille","Villeneuve-d\'Ascq","Lomme","La Madeleine","Lambersart","Marcq-en-Barœul","Ronchin","Faches-Thumesnil")') + "&limit=100";
  const r = await fetch(url, { cache: "no-store", referrerPolicy: "no-referrer" });
  if (!r.ok) throw new Error("http " + r.status);
  const j = await r.json();
  const prix = [];
  for (const s of j.results || []) for (const c of champs) if (s[c] > 0.5 && s[c] < 4) { prix.push(s[c]); break; }
  if (!prix.length) return null;
  prix.sort((a, b) => a - b);
  return { moyenne: prix.reduce((a, b) => a + b, 0) / prix.length, mini: prix[0], stations: prix.length };
}

// ---------- Interface ----------
const app = document.getElementById("app");
const feuille = document.getElementById("sheet");
let onglet = "moment";
let brouillon = { p: "", km: "", min: "", retKm: "", horsZone: false, zone: "" };
let lectureRaccourci = null;

function enTete() {
  return h("header", { class: "top" },
    h("div", { class: "veh", role: "tablist", "aria-label": "Véhicule" },
      Object.entries(VEHICULES_COURT).map(([k, lib]) => h("button", {
        class: "veh-b" + (data.veh === k ? " on" : ""), role: "tab", "aria-selected": data.veh === k ? "true" : "false",
        onclick: () => { data.veh = k; const s = enCours(); if (s && !s.offres.length) s.veh = k; sauver(); afficher(); },
      }, lib))));
}

const ONGLETS = [["moment", "Maintenant"], ["course", "Course"], ["soiree", "Soirée"], ["bilan", "Bilan"], ["reglages", "Réglages"]];
function navigation() {
  const s = enCours();
  return h("nav", { class: "nav" }, ONGLETS.map(([k, lib]) => h("button", {
    class: "nav-b" + (onglet === k ? " on" : ""), "aria-current": onglet === k ? "page" : null,
    onclick: () => { onglet = k; afficher(); window.scrollTo(0, 0); },
  }, icone(k), lib, k === "soiree" && s ? h("span", { class: "pastille", "aria-label": "soirée en cours" }) : null)));
}
const ICONES = {
  moment: "M12 3v2M12 19v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M3 12h2M19 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4M12 8a4 4 0 100 8 4 4 0 000-8z",
  course: "M15.5 7.5A5 5 0 007 12a5 5 0 008.5 4.5M5 10.5h7M5 13.5h7",
  soiree: "M8 5.5v13l10-6.5z",
  bilan: "M5 19V11M10 19V6M15 19v-5M20 19V9",
  reglages: "M12 9a3 3 0 100 6 3 3 0 000-6zM19 12l2-1-1-3-2 .2-1.3-1.3.2-2-3-1-1 2h-1.8l-1-2-3 1 .2 2L7 7.2 5 7 4 10l2 1v1.8l-2 1 1 3 2-.2 1.3 1.3-.2 2 3 1 1-2h1.8l1 2 3-1-.2-2 1.3-1.3 2 .2 1-3-2-1z",
};
function icone(k) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("width", "22"); svg.setAttribute("height", "22"); svg.setAttribute("aria-hidden", "true"); svg.setAttribute("class", "nav-ic");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
  p.setAttribute("d", ICONES[k]); p.setAttribute("fill", k === "soiree" ? "currentColor" : "none"); p.setAttribute("stroke", "currentColor");
  p.setAttribute("stroke-width", "1.8"); p.setAttribute("stroke-linecap", "round"); p.setAttribute("stroke-linejoin", "round");
  svg.append(p); return svg;
}

function carte(...kids) { return h("section", { class: "card" }, ...kids); }
function ligne(lib, val, cls) { return h("div", { class: "row" }, h("span", { class: "muted" }, lib), h("span", { class: "num " + (cls || "") }, val)); }
function badge(niveau, texte) { return h("span", { class: "badge " + niveau }, texte); }
function note(texte) { return h("p", { class: "note" }, texte); }

function afficher() {
  const garderFocus = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.k : null;
  app.replaceChildren(enTete(), ECRANS[onglet](), navigation());
  if (garderFocus) { const el = app.querySelector('[data-k="' + garderFocus + '"]'); if (el) el.focus(); }
}

// ---------- Écran Maintenant ----------
function persoMoyennes() {
  let n = 0, somme = 0;
  for (const s of data.sessions) for (const o of s.offres) if (o.dec === "acc") { n++; somme += o.p; }
  return n >= 10 ? { prixMoyen: somme / n, n } : null;
}
const NIVEAUX = {
  top: ["Excellent moment", "Lance-toi : c'est un des meilleurs créneaux."],
  bon: ["Bon moment", "Ça vaut le coup de livrer."],
  moyen: ["Moment moyen", "Ça peut valoir le coup en restant près des restaurants ; sinon, attends un meilleur créneau."],
  non: ["Pas rentable maintenant", "Peu de commandes attendues : ton heure risque de rapporter peu."],
};
function ecranMoment() {
  const maintenant = new Date();
  const st = R(), veh = data.veh;
  const fd = facteurDuree(data.sessions, maintenant.getHours());
  const m = meteo ? { pluie: meteo.pluie, temp: meteo.temp } : null;
  const est = estimerMoment(maintenant, veh, st, m, persoMoyennes(), fd.f);
  const parHeure = statsParHeure(data.sessions, st, Date.now());
  const perso = parHeure[maintenant.getHours()];
  const persoOk = perso.soirs >= 3 && perso.minutes >= 90 && perso.netH != null;
  const netRef = persoOk ? perso.netH : est.netH;
  const niveau = persoOk ? (netRef >= st.S ? "top" : netRef >= 0.75 * st.S ? "bon" : netRef >= 0.55 * st.S ? "moyen" : "non") : est.niveau;
  const [titre, conseil] = NIVEAUX[niveau];

  const bloc = [];
  bloc.push(h("section", { class: "hero " + niveau },
    h("p", { class: "hero-k" }, majuscule(JOURS[maintenant.getDay()]) + " " + heure(maintenant) + " · " + VEHICULES[veh]),
    h("h1", { class: "hero-t" }, titre),
    h("p", { class: "hero-big num" }, eur(netRef, 2), h("small", {}, " net / heure")),
    h("p", { class: "hero-s" }, conseil),
    h("div", { class: "jauge", "aria-hidden": "true" }, h("i", { style: "width:" + Math.max(4, persoOk ? Math.round(Math.min(100, (netRef / (1.5 * st.S)) * 100)) : est.score) + "%" })),
    h("p", { class: "hero-src" }, persoOk ? "Ta moyenne réelle à cette heure (" + perso.soirs + " soirées)." : "Estimation : moyennes Uber 2025, heure, jour et météo. Ton historique la remplacera après 3 soirées à cette heure.")));

  bloc.push(carte(h("h2", {}, "Ce que tu peux attendre"),
    ligne("Attente entre deux courses", "≈ " + Math.round(est.attente) + " min"),
    ligne("Courses par heure", "≈ " + nb(est.coursesH, 1)),
    ligne("Brut par heure connectée", eur(est.brutH)),
    ligne("Net par heure (URSSAF, usure, frais fixes)", eur(est.netH), est.netH >= st.S ? "gain" : ""),
    ligne("Ton objectif (réglable)", eur(st.S) + " / h"),
    fd.src !== "defaut" ? note("Tes courses durent en moyenne " + Math.round((fd.f - 1) * 100) + " % " + (fd.f >= 1 ? "de plus" : "de moins") + " que ce qu'Uber annonce" + (fd.src === "heure" ? " à cette heure" : "") + " : c'est pris en compte.") : null,
    note("L'appli ne voit pas la demande Uber en direct : personne ne la publie. Elle l'estime.")));

  // Météo
  const mt = [];
  if (meteo) {
    const pluieBientot = (meteo.prochaines || []).reduce((a, x) => Math.max(a, x.proba || 0), 0);
    mt.push(h("div", { class: "meteo" },
      h("span", { class: "meteo-t num" }, nb(meteo.temp, 0) + "°"),
      h("span", {}, libelleMeteo(meteo.code), h("br"), h("span", { class: "muted" }, "Vent " + nb(meteo.vent, 0) + " km/h · pluie dans les 3 h : " + pluieBientot + " %"))));
    const avis = [];
    const deuxRoues = veh !== "voiture";
    if (meteo.pluie >= 0.3) avis.push(["bon", "Il pleut : souvent plus de commandes (supposition)" + (deuxRoues ? ", mais roule équipé, freinage plus long sur les pavés." : ".")]);
    else if (pluieBientot >= 60) avis.push(["moyen", "Pluie probable dans les 3 h : prévois l'équipement."]);
    else avis.push(["bon", "Pas de pluie annoncée dans les 3 h."]);
    if (deuxRoues && (meteo.rafales || 0) >= 50) avis.push(["non", "Rafales de " + nb(meteo.rafales, 0) + " km/h : dangereux à vélo."]);
    if (deuxRoues && meteo.temp != null && meteo.temp <= 1) avis.push(["moyen", "Risque de verglas : prudence dans les virages et sur les pavés."]);
    mt.push(h("ul", { class: "avis" }, avis.map(([n, t]) => h("li", { class: n }, t))));
  } else if (meteoErreur) mt.push(note("Météo indisponible (pas de réseau ?)."));
  else mt.push(note("Chargement de la météo…"));
  bloc.push(carte(h("h2", {}, "Météo à Lille"), mt));

  // Zones
  const zones = zonesMaintenant(maintenant, statsParZone(data.sessions, st));
  const hFrac = maintenant.getHours() + maintenant.getMinutes() / 60;
  const tard = hFrac >= 0.5 && hFrac < 6;
  bloc.push(carte(h("h2", {}, "Où te placer maintenant"),
    zones.length ? h("ol", { class: "zones" }, zones.slice(0, 4).map((z) => h("li", {},
      h("strong", {}, z.nom),
      h("span", { class: "muted" }, z.perso ? "Ta moyenne : " + eur(z.perso.netH) + " net/h sur " + z.perso.courses + " courses" + (z.actif ? " · " + z.pourquoi : "") : z.pourquoi),
      h("span", { class: "tag" }, z.perso ? "Ton historique" : z.statut)))) : note("Aucune zone n'est vraiment active à cette heure : la demande est faible partout."),
    tard ? note("Après minuit et demi : accepte surtout des courses qui finissent près de chez toi, le retour n'est pas payé.") : null,
    note("À éviter : Roubaix ou Tourcoing en destination depuis Lille (retour à vide)" + (hFrac >= 22.5 || hFrac < 6 ? ", la gare Lille-Flandres après 22h30." : "."))));

  // Les 24 prochaines heures
  const suite = [];
  for (let i = 1; i <= 24; i++) {
    const d = new Date(maintenant.getTime() + i * 3600000); d.setMinutes(0, 0, 0);
    suite.push({ d, e: estimerMoment(d, veh, st, null, persoMoyennes(), fd.f) });
  }
  const meilleurs = suite.slice().sort((a, b) => b.e.netH - a.e.netH).slice(0, 3).sort((a, b) => a.d - b.d);
  const quand = (d) => (d.getDate() !== maintenant.getDate() ? (d.getDate() === new Date(maintenant.getTime() + 86400000).getDate() ? "demain " : JOURS[d.getDay()] + " ") : "") + d.getHours() + "h";
  bloc.push(carte(h("h2", {}, "Les 24 prochaines heures"),
    h("div", { class: "barres" }, suite.map(({ d, e }, i) => h("div", { class: "barre" },
      h("i", { class: e.niveau, style: "height:" + Math.max(4, Math.min(100, (e.netH / (1.5 * st.S)) * 100)) + "%" }),
      h("span", {}, i % 3 === 0 ? d.getHours() + "h" : "")))),
    note("Meilleurs créneaux : " + meilleurs.map((x) => quand(x.d) + " (≈ " + eur(x.e.netH, 0) + " net/h)").join(", ") + ". Estimation hors météo.")));

  const s = enCours();
  bloc.push(h("button", { class: "btn big " + (s ? "" : "go"), onclick: () => { if (!s) demarrer(); onglet = s ? "soiree" : "course"; afficher(); } },
    s ? "Voir ma soirée en cours" : "Démarrer la soirée"));
  if (Date.now() - (meteo ? meteo.t : 0) > 15 * 60000) chargerMeteo();
  return h("main", { class: "screen" }, bloc);
}

// ---------- Écran Course ----------
let zoneChoisie = "";
function ecranCourse() {
  const st = reglagesRaccourci || R();
  const veh = reglagesRaccourci ? reglagesRaccourci.veh : data.veh;
  const champ = (k, lib, unite, aide) => h("label", { class: "champ" },
    h("span", { class: "champ-l" }, lib),
    h("span", { class: "champ-i" },
      h("input", { "data-k": k, inputMode: "decimal", autocomplete: "off", enterkeyhint: "next", value: brouillon[k], placeholder: aide,
        oninput: (e) => { brouillon[k] = e.target.value; majResultat(); } }),
      h("span", { class: "unite" }, unite)));
  const resultat = h("div", { id: "resultat", "aria-live": "polite" });
  const zoneSel = h("select", { "aria-label": "Zone de départ", onchange: (e) => { zoneChoisie = e.target.value; } },
    h("option", { value: "", selected: !zoneChoisie }, "Zone du restaurant…"),
    ZONES.map((z) => h("option", { value: z.id, selected: zoneChoisie === z.id }, z.nom)));
  const corps = [
    h("h1", { class: "titre" }, "Cette course est-elle bonne ?"),
    lectureRaccourci ? h("p", { class: "info" }, "Valeurs lues sur ta capture : vérifie-les avant de décider.") : null,
    reglagesRaccourci ? h("p", { class: "info" }, "Ouvert depuis le raccourci, avec tes réglages. Ouvre l'appli Rentable pour enregistrer la course.") : null,
    h("div", { class: "champs" },
      champ("p", "Prix affiché", "€", "6,50"),
      champ("km", "Distance totale", "km", "3,2"),
      champ("min", "Durée annoncée", "min", "15")),
    h("label", { class: "bascule" },
      h("input", { type: "checkbox", checked: brouillon.horsZone, onchange: (e) => { brouillon.horsZone = e.target.checked; afficher(); } }),
      h("span", {}, "La course m'emmène hors de ma zone (retour à vide)")),
    brouillon.horsZone ? h("div", { class: "champs un" }, champ("retKm", "Km pour revenir", "km", "5")) : null,
    resultat,
    reglagesRaccourci ? null : h("div", { class: "champs un" }, zoneSel),
    reglagesRaccourci ? null : h("div", { class: "actions" },
      h("button", { class: "btn ok", onclick: () => enregistrer("acc") }, "J'accepte"),
      h("button", { class: "btn ko", onclick: () => enregistrer("ref") }, "Je refuse")),
    h("button", { class: "btn lien", onclick: () => { brouillon = { p: "", km: "", min: "", retKm: "", horsZone: false }; lectureRaccourci = null; afficher(); } }, "Effacer"),
    carte(h("h2", {}, "Prix minimum pour une course RENTABLE"),
      h("table", { class: "tab" }, h("thead", {}, h("tr", {}, h("th", {}, "Distance"), h("th", {}, "Durée"), h("th", {}, "Prix mini"))),
        h("tbody", {}, [[1.5, 9], [2, 12], [3, 15], [4, 19], [5, 22], [6, 26], [8, 34]].map(([k, m]) =>
          h("tr", {}, h("td", {}, nb(k, 1) + " km"), h("td", {}, m + " min"), h("td", { class: "num" }, eur(prixMini(k, m * facteurDuree(data.sessions, new Date().getHours()).f, veh, st))))))),
      note("À apprendre par cœur si l'offre disparaît trop vite. Calculée avec tes réglages et l'écart réel de tes durées.")),
  ];
  setTimeout(majResultat, 0);
  return h("main", { class: "screen" }, corps);

  function majResultat() {
    const box = document.getElementById("resultat");
    if (!box) return;
    const fd = facteurDuree(data.sessions, new Date().getHours());
    const o = { p: lireNombre(brouillon.p), km: lireNombre(brouillon.km), min: lireNombre(brouillon.min), retKm: brouillon.horsZone ? lireNombre(brouillon.retKm) || 0 : 0 };
    const e = evaluer(o, veh, st, fd.f);
    if (!e) { box.replaceChildren(h("div", { class: "verdict vide" }, "Tape le prix, les km et les minutes : le verdict s'affiche tout seul.")); return; }
    const TXT = { ok: "RENTABLE", lim: "LIMITE", ko: "PAS RENTABLE" };
    const s = enCours();
    let attenteActuelle = null;
    if (s) { const der = s.offres.filter((x) => x.dec === "acc").pop(); const rep = der ? der.livree || der.t + der.min * 60000 : s.debut; attenteActuelle = (Date.now() - rep) / 60000; }
    let conseil = "";
    if (e.verdict === "ok") conseil = "Accepte : elle rapporte plus que ton objectif, même en comptant l'attente.";
    else if (e.verdict === "ko") conseil = "Refuse : il faudrait au moins " + eur(e.prixMini) + " pour qu'elle soit rentable.";
    else conseil = attenteActuelle != null && attenteActuelle >= st.attenteLimite
      ? "Tu attends depuis " + Math.round(attenteActuelle) + " min : accepte-la."
      : "Accepte seulement si tu attends depuis " + st.attenteLimite + " min ou plus, ou si elle te rapproche de chez toi.";
    box.replaceChildren(
      h("div", { class: "verdict " + e.verdict },
        h("p", { class: "v-t" }, TXT[e.verdict]),
        h("p", { class: "v-big num" }, eur(e.N), h("small", {}, " net dans ta poche")),
        h("p", { class: "v-s num" }, eur(e.R) + " net par heure de course · objectif " + eur(1.5 * st.S, 0) + "/h"),
        h("p", { class: "v-c" }, conseil)),
      carte(
        ligne("Prix affiché", eur(e.p)),
        ligne("URSSAF (" + nb(st.urssaf, 1) + " %)", "− " + eur(e.urssaf)),
        ligne((veh === "voiture" ? "Carburant et usure" : veh === "vae" ? "Électricité et usure" : "Usure") + " (" + nb(e.kmTot, 1) + " km)", "− " + eur(e.frais)),
        ligne("Net de la course", eur(e.N), e.N > 0 ? "gain" : "loss"),
        ligne("Après part des frais fixes", eur(e.poche)),
        ligne("Durée comptée", duree(e.totMin) + (e.f !== 1 ? " (annoncé " + duree(e.min) + ")" : "") + (e.retMin ? ", dont retour " + duree(e.retMin) : "")),
        ligne("€ par km · € par minute", nb(e.parKm, 2) + " · " + nb(e.parMin, 2)),
        e.horsPerimetre ? note("Plus de 25 km au total : hors du périmètre Lille de l'appli.") : null,
        veh === "voiture" ? note("Rappel : livrer en voiture exige une licence de transport.") : null));
  }
}
function demarrer() {
  if (enCours()) return;
  data.sessions.push({ id: uid(), veh: data.veh, debut: Date.now(), fin: null, pauses: [], offres: [] });
  sauver();
}
function enregistrer(dec) {
  const o = { p: lireNombre(brouillon.p), km: lireNombre(brouillon.km), min: lireNombre(brouillon.min), retKm: brouillon.horsZone ? lireNombre(brouillon.retKm) || 0 : 0 };
  const fd = facteurDuree(data.sessions, new Date().getHours());
  const e = evaluer(o, data.veh, R(), fd.f);
  if (!e) { toast("Remplis le prix, les km et les minutes."); return; }
  if (!enCours()) demarrer();
  const s = enCours();
  s.offres.push({ id: uid(), t: Date.now(), p: e.p, km: e.km, min: e.min, retKm: e.ret, zone: zoneChoisie || "autre", verdict: e.verdict, dec, livree: null, pourboire: 0 });
  sauver();
  brouillon = { p: "", km: "", min: "", retKm: "", horsZone: false };
  lectureRaccourci = null;
  toast(dec === "acc" ? "Course enregistrée. Appuie sur « Livrée » dans Soirée à la remise." : "Refus enregistré.");
  afficher();
}

// ---------- Écran Soirée ----------
function ecranSoiree() {
  const s = enCours();
  const st = R();
  if (!s) {
    const der = data.sessions.filter((x) => x.fin).slice(-1)[0];
    return h("main", { class: "screen" },
      h("h1", { class: "titre" }, "Soirée"),
      carte(h("p", {}, "Démarre ta soirée quand tu te connectes à Uber Eats : l'appli compte ton temps, tes courses et ton vrai net par heure."),
        h("button", { class: "btn big go", onclick: () => { demarrer(); afficher(); } }, "Démarrer la soirée (" + VEHICULES[data.veh] + ")")),
      der ? resumeSession(der, "Dernière soirée") : null);
  }
  const b = bilan([s], st, Date.now());
  const acc = s.offres.filter((o) => o.dec === "acc");
  const der = acc[acc.length - 1];
  const repere = der ? der.livree || der.t + der.min * 60000 : s.debut;
  const attente = Math.max(0, (Date.now() - repere) / 60000);
  const pause = enPause(s);
  // Soirée morte : après 23h, les deux dernières attentes dépassent le seuil.
  const attentes = [];
  let rep = s.debut;
  for (const o of acc) { attentes.push({ t: o.t, a: (o.t - rep) / 60000 }); rep = o.livree || o.t + o.min * 60000; }
  attentes.push({ t: Date.now(), a: attente });
  const hNow = new Date().getHours();
  const morte = (hNow >= 23 || hNow < 6) && attentes.slice(-2).length === 2 && attentes.slice(-2).every((x) => x.a >= st.soireeMorte);

  return h("main", { class: "screen" },
    h("h1", { class: "titre" }, pause ? "Soirée en pause" : "Soirée en cours"),
    h("section", { class: "hero " + (b.netH == null ? "" : b.netH >= st.S ? "top" : b.netH >= 0.75 * st.S ? "bon" : b.netH >= 0.55 * st.S ? "moyen" : "non") },
      h("p", { class: "hero-k" }, "Depuis " + heure(s.debut) + " · " + duree(b.minutes) + " connecté · " + VEHICULES[s.veh]),
      h("p", { class: "hero-big num" }, eur(b.net), h("small", {}, " net dans ta poche")),
      h("p", { class: "hero-s num" }, (b.netH == null ? "Net par heure après 15 min" : eur(b.netH) + " net / heure") + " · " + eur(b.ca) + " brut · " + b.acc + " course" + (b.acc > 1 ? "s" : ""))),
    morte ? h("p", { class: "alerte" }, "Deux attentes de plus de " + st.soireeMorte + " min après 23h : la soirée est peut-être morte. Rentrer ?") : null,
    carte(
      ligne("Attente actuelle", pause ? "en pause" : duree(attente), !pause && attente >= st.attenteLimite ? "warn" : ""),
      ligne("Attente moyenne", b.attente == null ? "–" : duree(b.attente)),
      ligne("Offres acceptées / refusées", b.acc + " / " + b.ref),
      !pause && attente >= st.attenteLimite ? note("Plus de " + st.attenteLimite + " min sans course : accepte les offres LIMITE.") : null),
    h("div", { class: "actions" },
      h("button", { class: "btn", onclick: () => { if (pause) s.pauses.find((p) => !p.fin).fin = Date.now(); else s.pauses.push({ debut: Date.now(), fin: null }); sauver(); afficher(); } }, pause ? "Reprendre" : "Pause"),
      h("button", { class: "btn ko", onclick: confirmerFin }, "Terminer")),
    h("button", { class: "btn big go", onclick: () => { onglet = "course"; afficher(); } }, "Nouvelle offre"),
    acc.length ? carte(h("h2", {}, "Courses de la soirée"), h("ul", { class: "liste" }, acc.slice().reverse().map((o) => ligneCourse(s, o)))) : null);
}
function ligneCourse(s, o) {
  const e = evaluer(o, s.veh, R(), 1);
  return h("li", {},
    h("div", { class: "lc" },
      h("span", { class: "lc-v " + o.verdict }, ""),
      h("span", {}, heure(o.t) + " · " + eur(o.p) + " · " + nb(o.km + o.retKm, 1) + " km · " + o.min + " min", h("br"),
        h("span", { class: "muted" }, "Net " + eur(e ? e.N : null) + (o.pourboire ? " + pourboire " + eur(o.pourboire) : "") + (o.livree ? " · livrée en " + duree((o.livree - o.t) / 60000) : ""))),
      o.livree ? null : h("button", { class: "btn mini", onclick: () => { o.livree = Date.now(); sauver(); toast("Durée réelle enregistrée : " + duree((o.livree - o.t) / 60000) + "."); afficher(); } }, "Livrée")),
    h("div", { class: "lc-plus" },
      h("button", { class: "btn lien", onclick: () => demanderPourboire(o) }, o.pourboire ? "Modifier le pourboire" : "+ Pourboire"),
      h("button", { class: "btn lien", onclick: () => confirmer("Supprimer cette course ?", "Elle disparaît de tes calculs.", "Supprimer", () => { s.offres = s.offres.filter((x) => x !== o); sauver(); afficher(); }) }, "Supprimer")));
}
function confirmerFin() {
  confirmer("Êtes-vous sûr de terminer la soirée ?", "L'appli arrête de compter ton temps et tes courses.", "Terminer", () => {
    const s = enCours(); if (!s) return;
    s.fin = Date.now();
    for (const p of s.pauses) if (!p.fin) p.fin = s.fin;
    if (!s.offres.length && (s.fin - s.debut) < 2 * 60000) data.sessions = data.sessions.filter((x) => x !== s);
    sauver(); onglet = "bilan"; afficher();
  });
}
function resumeSession(s, titre) {
  const b = bilan([s], R(), Date.now());
  return carte(h("h2", {}, titre),
    ligne(dateCourte(s.debut) + ", " + heure(s.debut) + " – " + (s.fin ? heure(s.fin) : "…"), duree(b.minutes)),
    ligne("Net dans ta poche", eur(b.net), b.net >= 0 ? "gain" : "loss"),
    ligne("Net par heure connectée", eur(b.netH)),
    ligne("Brut (avec pourboires)", eur(b.ca)),
    ligne("Courses", b.acc + (b.attente != null ? " · attente moyenne " + duree(b.attente) : "")));
}

// ---------- Écran Bilan ----------
function lundi(t) { const d = new Date(t); const j = (d.getDay() + 6) % 7; d.setHours(0, 0, 0, 0); return d.getTime() - j * 86400000; }
function ecranBilan() {
  const st = R();
  const debutSemaine = lundi(Date.now());
  const semaine = data.sessions.filter((s) => s.debut >= debutSemaine);
  const b = bilan(semaine, st, Date.now());
  const tout = bilan(data.sessions, st, Date.now());
  const parHeure = statsParHeure(data.sessions, st, Date.now()).filter((x) => x.soirs >= 1 && x.netH != null);
  const zones = statsParZone(data.sessions, st);
  const parJour = Array.from({ length: 7 }, () => []);
  for (const s of data.sessions) parJour[new Date(s.debut).getDay()].push(s);
  const fd = facteurDuree(data.sessions, -1);
  const blocs = [h("h1", { class: "titre" }, "Bilan")];
  blocs.push(carte(h("h2", {}, "Cette semaine (depuis lundi)"),
    ligne("Net dans ta poche", eur(b.net), b.net >= 0 ? "gain" : "loss"),
    ligne("Chiffre d'affaires (avec pourboires)", eur(b.ca)),
    ligne("Heures connectées", nb(b.heures, 1) + " h"),
    ligne("Net par heure connectée", eur(b.netH)),
    ligne("Courses · taux d'acceptation", b.acc + " · " + (b.tauxAcc == null ? "–" : Math.round(b.tauxAcc * 100) + " %")),
    ligne("Offres reçues par heure", b.offresH == null ? "–" : nb(b.offresH, 1)),
    b.minActivite > 0 ? (b.complement > 0.5
      ? h("p", { class: "alerte" }, "Garantie 19 €/h : ton activité estimée (" + duree(b.minActivite) + ") donne droit à " + eur(b.garantieDue) + " ; tu as touché " + eur(b.brut) + ". Uber devrait verser environ " + eur(b.complement) + " sous 7 jours. Vérifie ton relevé : il fait foi.")
      : note("Garantie 19 €/h : tes courses paient déjà plus que le minimum (" + eur(b.brut) + " pour " + eur(b.garantieDue) + " garantis).")) : null,
    b.heures >= 24 ? note("Plus de 24 h de livraison cette semaine : garde au moins une soirée de repos.") : null));
  if (!data.sessions.length) { blocs.push(note("Aucune soirée enregistrée pour l'instant. Après 10 soirées, ce bilan te dira tes meilleures heures et zones à Lille.")); }
  else {
    blocs.push(carte(h("h2", {}, "Depuis le début"),
      ligne("Net total", eur(tout.net), tout.net >= 0 ? "gain" : "loss"),
      ligne("Heures connectées", nb(tout.heures, 1) + " h"),
      ligne("Net par heure connectée", eur(tout.netH)),
      ligne("Attente moyenne", tout.attente == null ? "–" : duree(tout.attente)),
      fd.src !== "defaut" ? ligne("Durée réelle / durée annoncée", "× " + nb(fd.f, 2) + " (" + fd.n + " courses)") : note("Appuie sur « Livrée » à chaque remise : l'appli apprendra de combien Uber sous-estime les durées.")));
    if (parHeure.length) blocs.push(carte(h("h2", {}, "Ton net par heure, selon l'heure"),
      h("table", { class: "tab" }, h("tbody", {}, parHeure.map((x) => h("tr", {},
        h("td", {}, x.h + "h – " + ((x.h + 1) % 24) + "h"),
        h("td", { class: "num " + (x.netH >= st.S ? "gain" : x.netH < 0.55 * st.S ? "loss" : "") }, eur(x.netH)),
        h("td", { class: "muted" }, x.soirs + " soir" + (x.soirs > 1 ? "s" : "")))))),
      note("Fiable à partir de 3 soirs par ligne.")));
    const zl = Object.entries(zones).filter(([, z]) => z.courses >= 1 && z.netH != null).sort((a, c) => (c[1].netH || 0) - (a[1].netH || 0));
    if (zl.length) blocs.push(carte(h("h2", {}, "Ton net par heure, selon la zone"),
      h("table", { class: "tab" }, h("tbody", {}, zl.map(([id, z]) => h("tr", {},
        h("td", {}, (ZONES.find((x) => x.id === id) || { nom: id }).nom),
        h("td", { class: "num" }, eur(z.netH)),
        h("td", { class: "muted" }, z.courses + " c.")))))));
    blocs.push(carte(h("h2", {}, "Selon le jour"),
      h("table", { class: "tab" }, h("tbody", {}, [1, 2, 3, 4, 5, 6, 0].filter((j) => parJour[j].length).map((j) => { const bj = bilan(parJour[j], st, Date.now()); return h("tr", {}, h("td", {}, majuscule(JOURS[j])), h("td", { class: "num" }, bj.netH == null ? "–" : eur(bj.netH) + "/h"), h("td", { class: "muted" }, parJour[j].length + " soir" + (parJour[j].length > 1 ? "s" : ""))); })))));
    blocs.push(carte(h("h2", {}, "Soirées"), h("ul", { class: "liste" }, data.sessions.slice().reverse().slice(0, 30).map((s) => {
      const bs = bilan([s], st, Date.now());
      return h("li", {}, h("div", { class: "lc" },
        h("span", {}, dateCourte(s.debut) + " · " + heure(s.debut) + "–" + (s.fin ? heure(s.fin) : "en cours"), h("br"),
          h("span", { class: "muted" }, VEHICULES[s.veh] + " · " + bs.acc + " course" + (bs.acc > 1 ? "s" : "") + " · " + duree(bs.minutes))),
        h("span", { class: "num " + (bs.net >= 0 ? "gain" : "loss") }, eur(bs.net)),
        s.fin ? h("button", { class: "btn lien", onclick: () => confirmer("Supprimer cette soirée ?", "Ses courses disparaissent aussi de tes calculs.", "Supprimer", () => { data.sessions = data.sessions.filter((x) => x !== s); sauver(); afficher(); }) }, "×") : null));
    }))));
  }
  return h("main", { class: "screen" }, blocs);
}

// ---------- Écran Réglages ----------
function ecranReglages() {
  const st = R();
  const nombre = (obj, k, lib, unite, pas) => h("label", { class: "reg" },
    h("span", {}, lib),
    h("span", { class: "champ-i" },
      h("input", { inputMode: "decimal", value: String(obj[k]).replace(".", ","), "data-k": "reg-" + lib,
        onchange: (e) => { const x = lireNombre(e.target.value); if (x != null && x >= 0) { obj[k] = x; sauver(); toast("Enregistré."); } else { e.target.value = String(obj[k]).replace(".", ","); } } }),
      h("span", { class: "unite" }, unite)));
  const v = st.voiture;
  const modeleSel = h("select", { onchange: (e) => {
    const m = MODELES.find((x) => x[0] === e.target.value); v.modele = e.target.value;
    if (m && m[2]) { v.carbu = m[2]; v.conso = m[3]; }
    sauver(); afficher();
  } }, MODELES.map((m) => h("option", { value: m[0], selected: v.modele === m[0] }, m[1] + (m[3] ? " · " + nb(m[3], 1) + (m[2] === "electrique" ? " kWh" : " L") : ""))));
  const carbuSel = h("select", { onchange: (e) => { v.carbu = e.target.value; sauver(); afficher(); } },
    Object.entries(CARBURANTS).map(([k, lib]) => h("option", { value: k, selected: v.carbu === k }, lib)));
  const elec = v.carbu === "electrique";
  const blocs = [h("h1", { class: "titre" }, "Réglages")];
  blocs.push(carte(h("h2", {}, "Ton objectif"),
    nombre(st, "S", "Net visé par heure connectée", "€/h"),
    note("Sert au verdict : RENTABLE si la course rapporte au moins 1,5 fois ce montant par heure de course, LIMITE entre 1 et 1,5 fois, PAS RENTABLE en dessous."),
    nombre(st, "urssaf", "Cotisations URSSAF", "%"),
    note("21,2 % en micro-entreprise ; environ moitié moins la première année avec l'ACRE ; 22,9 % avec le versement libératoire."),
    nombre(st, "heuresMois", "Heures connectées par mois", "h"),
    nombre(st, "attenteLimite", "Accepter une offre LIMITE après", "min d'attente"),
    nombre(st, "soireeMorte", "Alerte soirée morte (après 23h)", "min"),
    h("label", { class: "reg" }, h("span", {}, "Zone de ton domicile"),
      h("select", { onchange: (e) => { st.domicile = e.target.value; sauver(); } }, ZONES.map((z) => h("option", { value: z.id, selected: st.domicile === z.id }, z.nom))))));
  if (data.veh === "velo") blocs.push(carte(h("h2", {}, "Vélo"),
    nombre(st.velo, "usure", "Usure (chaîne, pneus, freins)", "€/km"),
    nombre(st.velo, "fixe", "Frais fixes (assurance, téléphone…)", "€/mois"),
    nombre(st.velo, "vitesse", "Vitesse moyenne", "km/h")));
  if (data.veh === "vae") blocs.push(carte(h("h2", {}, "Vélo électrique"),
    nombre(st.vae, "usure", "Usure", "€/km"),
    nombre(st.vae, "kwh", "Consommation", "kWh/100 km"),
    nombre(st.vae, "prixKwh", "Prix de l'électricité", "€/kWh"),
    nombre(st.vae, "fixe", "Location, assurance, téléphone", "€/mois"),
    nombre(st.vae, "vitesse", "Vitesse moyenne", "km/h"),
    note("Coût par km actuel : " + nb(coutKm("vae", st), 3) + " €.")));
  if (data.veh === "voiture") {
    const prixBox = h("p", { class: "note" });
    blocs.push(carte(h("h2", {}, "Voiture"),
      h("p", { class: "alerte" }, "Livrer en voiture exige une licence de transport (inscription au registre, formation, capacité financière de 1 800 €). Sans elle : jusqu'à 15 000 € d'amende."),
      h("label", { class: "reg" }, h("span", {}, "Modèle"), modeleSel),
      h("label", { class: "reg" }, h("span", {}, "Énergie"), carbuSel),
      nombre(v, "conso", "Consommation en ville", elec ? "kWh/100 km" : "L/100 km"),
      note("Les consommations proposées sont des estimations en ville : remplace-les par celle de ton ordinateur de bord."),
      elec ? nombre(v, "prixKwh", "Prix de la recharge", "€/kWh") : nombre(v, "prixL", "Prix du litre", "€/L"),
      elec ? null : h("button", { class: "btn", onclick: async (e) => {
        e.target.disabled = true; prixBox.textContent = "Recherche des prix dans les stations de Lille…";
        try {
          const r = await prixCarburantLille(v.carbu);
          if (!r) { prixBox.textContent = "Aucun prix trouvé pour ce carburant."; }
          else { v.prixL = Math.round(r.moyenne * 1000) / 1000; sauver(); afficher(); toast("Prix moyen à Lille : " + nb(r.moyenne, 3) + " €/L (" + r.stations + " stations, le moins cher " + nb(r.mini, 3) + " €)."); }
        } catch (err) { prixBox.textContent = "Prix indisponibles (pas de réseau ?)."; }
        e.target.disabled = false;
      } }, "Prendre le prix du jour à Lille"),
      prixBox,
      nombre(v, "usure", "Usure (pneus, freins, vidange, décote)", "€/km"),
      nombre(v, "fixe", "Assurance pro, licence, téléphone", "€/mois"),
      nombre(v, "vitesse", "Vitesse moyenne en ville", "km/h"),
      note("Coût par km actuel : " + nb(coutKm("voiture", st), 3) + " € (énergie + usure).")));
  }
  blocs.push(carte(h("h2", {}, "Lire une offre sans la taper (iPhone)"),
    h("p", {}, "iOS interdit toute bulle par-dessus Uber Eats. À la place : tape deux fois au dos de l'iPhone, un raccourci prend une capture, en lit le texte et ouvre le verdict."),
    h("ol", { class: "etapes" },
      h("li", {}, "Ouvre l'appli Raccourcis, touche +, nomme-le « Rentable »."),
      h("li", {}, "Ajoute l'action « Prendre une capture d'écran »."),
      h("li", {}, "Ajoute « Extraire le texte de l'image » (entrée : la capture)."),
      h("li", {}, "Ajoute « Encoder en URL » (entrée : le texte extrait)."),
      h("li", {}, "Ajoute « Ouvrir les URL » avec l'adresse ci-dessous, suivie de la variable « Texte encodé »."),
      h("li", {}, "Réglages de l'iPhone › Accessibilité › Toucher › Toucher le dos › Toucher deux fois › Rentable.")),
    h("p", { class: "code" }, adresseRaccourci()),
    h("button", { class: "btn", onclick: () => copier(adresseRaccourci()) }, "Copier l'adresse"),
    note("Le raccourci ouvre Safari, qui n'a pas tes données : l'adresse contient donc tes réglages actuels. Recopie-la si tu les changes."),
    note("Ce que tu fais là est une capture d'écran déclenchée par toi ; rien ne touche l'appli Uber. Risque faible mais pas nul : iOS signale à l'appli affichée qu'une capture a été prise. À tester d'abord sur une offre réelle.")));
  blocs.push(carte(h("h2", {}, "Sauvegarde"),
    note(data.dernierExport ? "Dernière sauvegarde : " + dateCourte(data.dernierExport) + "." : "Aucune sauvegarde pour l'instant."),
    note("Sur iPhone, les données d'une appli de l'écran d'accueil peuvent parfois être effacées : sauvegarde chaque semaine."),
    h("div", { class: "actions" },
      h("button", { class: "btn", onclick: exporterJSON }, "Sauvegarder"),
      h("button", { class: "btn", onclick: () => fichierImport.click() }, "Restaurer")),
    h("button", { class: "btn", onclick: exporterCSV }, "Exporter les courses (tableur)"),
    h("button", { class: "btn lien ko-t", onclick: () => confirmer("Tout effacer ?", "Soirées, courses et réglages seront supprimés de ce téléphone. Sauvegarde d'abord si tu veux les garder.", "Tout effacer", () => { data = neuf(); data.vuIntro = true; sauver(); afficher(); }) }, "Tout effacer")));
  blocs.push(note("Rentable ? version " + VERSION + ". Chiffres officiels : indicateurs Uber Eats France 2025. Zones et profils horaires : suppositions, remplacées par ton historique."));
  return h("main", { class: "screen" }, blocs);
}
function adresseRaccourci() {
  const st = R();
  const cfg = { veh: data.veh, urssaf: st.urssaf, S: st.S, heuresMois: st.heuresMois, attenteLimite: st.attenteLimite };
  cfg[data.veh] = st[data.veh];
  const base = location.origin + location.pathname;
  return base + "#cfg=" + encodeURIComponent(btoa(unescape(encodeURIComponent(JSON.stringify(cfg))))) + "&t=";
}
async function copier(t) {
  try { await navigator.clipboard.writeText(t); toast("Adresse copiée."); }
  catch (e) { toast("Copie impossible : sélectionne le texte à la main."); }
}

// ---------- Sauvegarde ----------
const fichierImport = h("input", { type: "file", accept: "application/json,.json", class: "cache", onchange: async (e) => {
  const f = e.target.files && e.target.files[0]; e.target.value = "";
  if (!f) return;
  if (f.size > 5 * 1024 * 1024) { toast("Fichier trop gros."); return; }
  try {
    const x = JSON.parse(await f.text());
    if (!x || x.app !== "rentable") throw new Error("format");
    confirmer("Restaurer cette sauvegarde ?", "Elle remplace les données actuelles de ce téléphone.", "Restaurer", () => { data = nettoyer(x.data); data.vuIntro = true; sauver(); afficher(); toast("Sauvegarde restaurée."); });
  } catch (err) { toast("Ce fichier n'est pas une sauvegarde Rentable."); }
} });
document.body.append(fichierImport);
async function partager(nom, contenu, type) {
  const blob = new Blob([contenu], { type });
  try {
    const fichier = new File([blob], nom, { type });
    if (navigator.canShare && navigator.canShare({ files: [fichier] })) { await navigator.share({ files: [fichier], title: nom }); return true; }
  } catch (e) { if (e && e.name === "AbortError") return false; }
  const a = h("a", { href: URL.createObjectURL(blob), download: nom });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  return true;
}
async function exporterJSON() {
  const d = new Date();
  const ok = await partager("rentable-" + d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + ".json", JSON.stringify({ app: "rentable", version: VERSION, data }), "application/json");
  if (ok) { data.dernierExport = Date.now(); sauver(); afficher(); }
}
function exporterCSV() {
  const st = R();
  const lignes = [["date", "heure", "vehicule", "prix", "km", "km_retour", "minutes", "zone", "verdict", "decision", "net", "pourboire", "duree_reelle_min"].join(";")];
  for (const s of data.sessions) for (const o of s.offres) {
    const e = evaluer(o, s.veh, st, 1); const d = new Date(o.t);
    lignes.push([d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()), heure(o.t), s.veh, o.p, o.km, o.retKm, o.min, o.zone, o.verdict, o.dec === "acc" ? "acceptee" : "refusee",
      e ? e.N.toFixed(2) : "", o.pourboire || 0, o.livree ? Math.round((o.livree - o.t) / 60000) : ""].map((x) => String(x).replace(".", ",")).join(";"));
  }
  partager("rentable-courses.csv", "﻿" + lignes.join("\n"), "text/csv");
}

// ---------- Fenêtres ----------
function confirmer(titre, texte, bouton, action) {
  feuille.replaceChildren(h("div", { class: "sheet" },
    h("h2", { id: "sheet-title" }, titre), h("p", {}, texte),
    h("div", { class: "actions" },
      h("button", { class: "btn", onclick: () => feuille.close() }, "Annuler"),
      h("button", { class: "btn ko", onclick: () => { feuille.close(); action(); } }, bouton))));
  feuille.showModal();
}
function demanderPourboire(o) {
  const champ = h("input", { inputMode: "decimal", value: o.pourboire ? String(o.pourboire).replace(".", ",") : "", placeholder: "2,00" });
  feuille.replaceChildren(h("div", { class: "sheet" },
    h("h2", { id: "sheet-title" }, "Pourboire de cette course"),
    h("label", { class: "champ" }, h("span", { class: "champ-i" }, champ, h("span", { class: "unite" }, "€"))),
    h("div", { class: "actions" },
      h("button", { class: "btn", onclick: () => feuille.close() }, "Annuler"),
      h("button", { class: "btn ok", onclick: () => { const x = lireNombre(champ.value); o.pourboire = x && x > 0 && x < 200 ? x : 0; sauver(); feuille.close(); afficher(); } }, "Enregistrer"))));
  feuille.showModal();
  setTimeout(() => champ.focus(), 50);
}
let toastTimer = null;
function toast(t) {
  let el = document.getElementById("toast");
  if (!el) { el = h("div", { id: "toast", role: "status" }); document.body.append(el); }
  el.textContent = t; el.classList.add("on");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove("on"), 3200);
}

// ---------- Introduction (premier lancement) ----------
function intro() {
  feuille.replaceChildren(h("div", { class: "sheet" },
    h("h2", { id: "sheet-title" }, "Avant de rouler"),
    h("p", {}, "Saisis une offre seulement à l'arrêt : tenir son téléphone en roulant est interdit, à vélo aussi."),
    h("p", {}, "L'appli ne lit pas et ne touche pas l'appli Uber Eats : tu restes seul à accepter ou refuser."),
    h("p", {}, "Tes données restent sur ce téléphone. Pense à sauvegarder chaque semaine (Réglages)."),
    h("button", { class: "btn big go", onclick: () => { data.vuIntro = true; sauver(); feuille.close(); } }, "Compris")));
  feuille.showModal();
}

// ---------- Ouverture depuis le raccourci (#cfg=…&t=…) ou avec ?p=&km=&min= ----------
function lireAdresse() {
  try {
    const hash = new URLSearchParams(location.hash.slice(1));
    const q = new URLSearchParams(location.search);
    if (hash.has("cfg")) {
      const cfg = JSON.parse(decodeURIComponent(escape(atob(hash.get("cfg")))));
      const base = JSON.parse(JSON.stringify(REGLAGES_DEFAUT));
      for (const k of ["urssaf", "S", "heuresMois", "attenteLimite"]) if (typeof cfg[k] === "number") base[k] = cfg[k];
      const veh = VEHICULES[cfg.veh] ? cfg.veh : "vae";
      if (cfg[veh]) base[veh] = fusion(base[veh], cfg[veh]);
      // Dans l'appli de l'écran d'accueil, on garde ses propres réglages ; dans Safari, on prend ceux du raccourci.
      const standalone = window.navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
      if (!standalone) { reglagesRaccourci = base; reglagesRaccourci.veh = veh; }
    }
    const texte = hash.get("t") || q.get("t");
    if (texte) {
      const l = lireTexteOffre(texte);
      lectureRaccourci = l;
      brouillon = { p: l.p != null ? String(l.p).replace(".", ",") : "", km: l.km != null ? String(l.km).replace(".", ",") : "", min: l.min != null ? String(l.min) : "", retKm: "", horsZone: false };
      onglet = "course";
    } else if (q.has("p") || q.has("km") || q.has("min")) {
      brouillon = { p: q.get("p") || "", km: q.get("km") || "", min: q.get("min") || "", retKm: "", horsZone: false };
      onglet = "course";
    }
    if (location.hash || location.search) history.replaceState(null, "", location.pathname);
  } catch (e) {}
}

const ECRANS = { moment: ecranMoment, course: ecranCourse, soiree: ecranSoiree, bilan: ecranBilan, reglages: ecranReglages };
lireAdresse();
afficher();
chargerMeteo();
if (!data.vuIntro && !reglagesRaccourci) intro();
if (!sauvegardeOk) toast("Attention : impossible d'enregistrer sur ce téléphone.");
if (data.sessions.length >= 3 && Date.now() - data.dernierExport > 7 * 86400000) setTimeout(() => toast("Pense à sauvegarder tes données (Réglages › Sauvegarder)."), 1500);

// Rafraîchit les chronos et l'écran Maintenant, sans gêner une saisie.
setInterval(() => {
  if (document.visibilityState !== "visible" || feuille.open) return;
  const a = document.activeElement;
  if (a && (a.tagName === "INPUT" || a.tagName === "SELECT")) return;
  if (onglet === "soiree" || onglet === "moment") afficher();
}, 30000);
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && !feuille.open) { if (onglet !== "course") afficher(); chargerMeteo(); } });

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js", { scope: "./", updateViaCache: "none" })
    .then((reg) => document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") reg.update().catch(() => {}); }))
    .catch(() => {});
}
