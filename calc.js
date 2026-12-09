"use strict";
// Rentable ? : tous les calculs, sans aucun affichage.
// Ce fichier est chargé par la page (avant app.js) et par tests.js (node) pour vérifier les résultats.

// Chiffres officiels Uber Eats France 2025 (indicateurs publiés par Uber, article L. 1326-3 du code des transports).
const UBER = {
  prixMoyen: 4.90,      // € par course, jour comme nuit
  dureeMoy: 13.7,       // minutes par course
  attenteMoy: 14.1,     // minutes d'attente entre deux courses, en moyenne
  attenteJour: 13.3,    // 6h-22h
  attenteNuit: 17.2,    // 22h-6h
  attenteSemaine: 14.9, // lundi-vendredi
  attenteWE: 12.3,      // samedi-dimanche
  garantie: 19,         // € brut par heure d'activité (depuis le 1er septembre 2026)
};
const KM_MOYEN = 3.4;   // km par course : estimation, pas un chiffre officiel
const PERIMETRE_KM = 25;

// Demande relative selon l'heure (0 = minuit). Supposition construite sur les pics des repas,
// calée pour retrouver à peu près les attentes moyennes d'Uber le jour et la nuit.
const PROFIL_HEURE = [0.85, 0.45, 0.25, 0.2, 0.2, 0.2, 0.25, 0.3, 0.35, 0.4, 0.5, 0.85,
                      1.25, 1.2, 0.6, 0.5, 0.5, 0.6, 0.95, 1.35, 1.35, 1.1, 0.95, 0.85];
// Selon le jour (0 = dimanche). Supposition : week-end meilleur (attente Uber 12,3 min contre 14,9 en semaine).
const PROFIL_JOUR = [1.15, 0.85, 0.85, 0.95, 1.0, 1.15, 1.1];

const VEHICULES = { velo: "Vélo", vae: "Vélo électrique", scooter: "Scooter", voiture: "Voiture" };
const VEHICULES_COURT = { velo: "Vélo", vae: "Vélo élec.", scooter: "Scooter", voiture: "Voiture" };
const MOTORISES = ["scooter", "voiture"];
// Vitesse moyenne en ville par défaut (km/h), pour estimer un retour à vide.
const VITESSES = { velo: 13, vae: 16, scooter: 22, voiture: 18 };

const REGLAGES_DEFAUT = {
  urssaf: 21.2,        // % du chiffre d'affaires (micro-entreprise, livraison)
  S: 10,               // seuil : € net par heure connectée que tu vises
  attenteLimite: 10,   // minutes d'attente après lesquelles on accepte une offre LIMITE
  soireeMorte: 20,     // minutes : deux attentes plus longues après 23h = soirée morte
  heuresMois: 100,     // heures connectées par mois (pour répartir les frais fixes)
  domicile: "centre",
  velo: { usure: 0.04, fixe: 40, vitesse: 13 },
  vae: { usure: 0.06, kwh: 1.2, prixKwh: 0.25, fixe: 130, vitesse: 16 },
  scooter: { modele: "sc125", nom: "Scooter 125 cm³", carbu: "essence", conso: 3.0, prixL: 1.90, prixKwh: 0.25, usure: 0.06, fixe: 250, vitesse: 22, prixDate: 0 },
  voiture: { modele: "clio4-dci90", nom: "Renault Clio IV 1.5 dCi 90", carbu: "diesel", conso: 5.5, prixL: 2.00, prixKwh: 0.30, usure: 0.12, fixe: 100, vitesse: 18, prixDate: 0 },
  regles: { velo: 1.7, vae: 1.5, scooter: 1.3, voiture: 1.8, kmax: 10, pmin: 4 }, // € par km minimum, km maximum, prix minimum
  marge: 20,          // % ajoutés à la durée annoncée par Uber (bouchons, attente au restaurant) : supposition, réglable
};

// Consommation en ville : estimations à remplacer par ta conso réelle (ordinateur de bord).
// Essence, diesel, hybride et GPL en L/100 km ; électrique en kWh/100 km.
// Modèles courants, y compris anciens (absents de la base ADEME qui ne liste que les voitures vendues aujourd'hui).
// Consommation en ville en conduite de livraison : estimations, à remplacer par ta conso réelle (ordinateur de bord).
// Essence, diesel, hybride et GPL en L/100 km ; électrique en kWh/100 km.
const MODELES = [
  ["clio4-dci90", "Renault Clio IV 1.5 dCi 90", "diesel", 5.5],
  ["clio4-dci75", "Renault Clio IV 1.5 dCi 75", "diesel", 5.4],
  ["clio4-dci110", "Renault Clio IV 1.5 dCi 110", "diesel", 5.7],
  ["clio4-tce90", "Renault Clio IV 0.9 TCe 90", "essence", 7.0],
  ["clio3-dci", "Renault Clio III 1.5 dCi", "diesel", 5.8],
  ["clio5-tce", "Renault Clio V 1.0 TCe", "essence", 6.5],
  ["clio5-etech", "Renault Clio V E-Tech hybride", "hybride", 4.6],
  ["megane3-dci", "Renault Mégane III 1.5 dCi", "diesel", 6.0],
  ["megane4-dci", "Renault Mégane IV 1.5 Blue dCi", "diesel", 5.8],
  ["captur-dci", "Renault Captur 1.5 dCi", "diesel", 5.9],
  ["twingo3", "Renault Twingo III 1.0", "essence", 6.2],
  ["zoe", "Renault Zoe (électrique)", "electrique", 15],
  ["p207-hdi", "Peugeot 207 1.4 / 1.6 HDi", "diesel", 5.9],
  ["p208-hdi", "Peugeot 208 1.6 HDi / BlueHDi", "diesel", 5.3],
  ["p208-pt", "Peugeot 208 1.2 PureTech", "essence", 6.5],
  ["p308-hdi", "Peugeot 308 1.6 BlueHDi", "diesel", 5.8],
  ["p2008-pt", "Peugeot 2008 1.2 PureTech", "essence", 7.0],
  ["c3-hdi", "Citroën C3 1.4 / 1.6 HDi", "diesel", 5.6],
  ["c3-pt", "Citroën C3 1.2 PureTech", "essence", 6.6],
  ["c4-hdi", "Citroën C4 1.6 HDi", "diesel", 6.0],
  ["sandero-dci", "Dacia Sandero 1.5 dCi", "diesel", 5.4],
  ["sandero-tce", "Dacia Sandero 1.0 TCe", "essence", 6.6],
  ["sandero-gpl", "Dacia Sandero 1.0 ECO-G (GPL)", "gpl", 8.0],
  ["logan-dci", "Dacia Logan 1.5 dCi", "diesel", 5.5],
  ["duster-dci", "Dacia Duster 1.5 dCi", "diesel", 6.2],
  ["polo-tdi", "Volkswagen Polo 1.4 / 1.6 TDI", "diesel", 5.5],
  ["polo-tsi", "Volkswagen Polo 1.0 TSI", "essence", 6.4],
  ["golf6-tdi", "Volkswagen Golf 6 1.6 TDI", "diesel", 6.0],
  ["golf7-tdi", "Volkswagen Golf 7 1.6 / 2.0 TDI", "diesel", 5.8],
  ["corsa-cdti", "Opel Corsa D/E 1.3 CDTI", "diesel", 5.6],
  ["fiesta-tdci", "Ford Fiesta 1.4 / 1.5 TDCi", "diesel", 5.4],
  ["yaris-hyb", "Toyota Yaris hybride", "hybride", 4.2],
  ["auris-hyb", "Toyota Auris hybride", "hybride", 4.8],
  ["fiat500", "Fiat 500 1.2", "essence", 6.6],
  ["i20-crdi", "Hyundai i20 1.1 / 1.4 CRDi", "diesel", 5.4],
];
// Scooters courants chez les livreurs : estimations en ville, à remplacer par ta conso réelle.
const MODELES_SCOOTER = [
  ["sc50", "Scooter 50 cm³", "essence", 3.0],
  ["sc125", "Scooter 125 cm³", "essence", 3.0],
  ["pcx125", "Honda PCX 125", "essence", 2.3],
  ["nmax125", "Yamaha NMAX 125", "essence", 2.4],
  ["sym-sym", "Sym Symphony 125", "essence", 2.6],
  ["kymco-agility", "Kymco Agility 50 / 125", "essence", 2.8],
  ["piaggio-liberty", "Piaggio Liberty 50 / 125", "essence", 2.7],
  ["peugeot-kisbee", "Peugeot Kisbee 50", "essence", 2.6],
  ["niu", "Niu N1S / NQi (électrique)", "electrique", 3.5],
  ["silence-s01", "Silence S01 (électrique)", "electrique", 6.0],
  ["yadea", "Yadea G5 (électrique)", "electrique", 3.8],
];
const CARBURANTS = { essence: "Essence (SP95-E10)", diesel: "Diesel (gazole)", hybride: "Hybride essence", gpl: "GPL", e85: "Éthanol E85", electrique: "Électrique" };

// Zones de Lille et alentours (25 km max). Ce sont des suppositions : aucune donnée publique par quartier.
// Les heures après minuit s'écrivent 24, 25... (25 = 1h du matin).
const ZONES = [
  { id: "centre", nom: "Grand'Place, Rihour, Vieux-Lille", creneaux: [[11.5, 14], [18.5, 22.5]], pourquoi: "Plus forte densité de restaurants", statut: "Source commerciale + supposition" },
  { id: "solferino", nom: "Solférino, Masséna, Gambetta, Wazemmes", creneaux: [[11.5, 14], [18.5, 25]], pourquoi: "Bars, étudiants, fast-foods ouverts tard", statut: "Supposition" },
  { id: "republique", nom: "République, rue Nationale", creneaux: [[19, 25]], pourquoi: "Fast-foods et kebabs de nuit, courses courtes", statut: "Supposition" },
  { id: "euralille", nom: "Euralille, gares", creneaux: [[11.5, 14], [18.5, 22.5]], pourquoi: "Centre commercial et chaînes ; calme après 22h30", statut: "Annuaire + supposition" },
  { id: "fives", nom: "Fives", creneaux: [[19, 25]], pourquoi: "Fast-foods ouverts tard", statut: "Annuaire + supposition" },
  { id: "moulins", nom: "Moulins, Vauban (campus)", creneaux: [[11.5, 14], [18.5, 23]], pourquoi: "Étudiants ; creux pendant les vacances", statut: "Supposition" },
  { id: "vda", nom: "Villeneuve-d'Ascq (V2, Cité scientifique)", creneaux: [[11.5, 14], [18.5, 22]], pourquoi: "Grand campus, moins de livreurs ; distances plus longues", statut: "Supposition" },
  { id: "madeleine", nom: "La Madeleine, Lambersart, Marcq", creneaux: [[18.5, 21.5]], pourquoi: "Familles, commandes du dîner", statut: "Supposition" },
  { id: "sud", nom: "Faches, Ronchin, Lezennes", creneaux: [[18.5, 21.5]], pourquoi: "Résidentiel, commandes du dîner ; retour vers le centre", statut: "Supposition" },
  { id: "autre", nom: "Autre", creneaux: [], pourquoi: "", statut: "" },
];

const num = (x) => (typeof x === "number" ? x : parseFloat(String(x == null ? "" : x).replace(",", ".")));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

function coutKm(veh, st) {
  if (veh === "velo") return st.velo.usure;
  if (veh === "vae") return st.vae.usure + (st.vae.kwh * st.vae.prixKwh) / 100;
  const v = st[veh] || st.voiture;
  const energie = v.carbu === "electrique" ? (v.conso * v.prixKwh) / 100 : (v.conso * v.prixL) / 100;
  return energie + v.usure;
}
const vitesse = (veh, st) => Math.max(5, st[veh].vitesse);
const fixeParHeure = (veh, st) => st[veh].fixe / Math.max(1, st.heuresMois);

// Verdict d'une offre. Le net marginal N ne compte pas les frais fixes (payés que tu acceptes ou non).
// R = N par heure de course, comparé à S (ton net par heure connectée, attente comprise).
function evaluer(o, veh, st, facteur) {
  const p = num(o.p), km = num(o.km), min = num(o.min), ret = num(o.retKm) || 0;
  if (!(p > 0 && km >= 0 && min > 0)) return null;
  const f = facteur > 0 ? facteur : 1;
  const u = st.urssaf / 100, c = coutKm(veh, st);
  const minCorr = min * f;
  const retMin = ret > 0 ? (ret / vitesse(veh, st)) * 60 : 0;
  const totMin = minCorr + retMin;
  const kmTot = km + ret;
  const N = p * (1 - u) - c * kmTot;
  const R = N / (totMin / 60);
  const verdict = R >= 1.5 * st.S ? "ok" : R >= st.S ? "lim" : "ko";
  return {
    p, km, min, ret, f, minCorr, retMin, totMin, kmTot, N, R, verdict,
    urssaf: p * u, frais: c * kmTot,
    poche: N - (fixeParHeure(veh, st) * totMin) / 60,
    parKm: p / Math.max(0.1, kmTot), parMin: p / min,
    prixMini: ((1.5 * st.S * totMin) / 60 + c * kmTot) / (1 - u),
    garantie: (UBER.garantie * minCorr) / 60,
    horsPerimetre: kmTot > PERIMETRE_KM,
  };
}

// Types d'énergie de la base ADEME (ESSENCE, GAZOLE, GAZ+ELEC HNR, ESS+ELEC HNR, ELEC+ESSENC HR, ELEC+GAZOLE HR, ELECTRIC, SUPERETHANOL, ESS+G.P.L.).
function energieAdeme(e) {
  const s = String(e || "").toUpperCase().replace(/\./g, "");
  const rech = /\bHR\b/.test(s);
  if (s.includes("ELEC") && !s.includes("ESS") && !s.includes("GAZ")) return { carbu: "electrique", rech: false, hyb: false };
  if (s.includes("GAZOLE") || s.startsWith("GAZ")) return { carbu: "diesel", rech, hyb: s.includes("ELEC") };
  if (s.includes("GPL")) return { carbu: "gpl", rech: false, hyb: false };
  if (s.includes("ETHANOL") || s.includes("E85")) return { carbu: "e85", rech: false, hyb: false };
  if (s.includes("ELEC")) return { carbu: "hybride", rech, hyb: true };
  return { carbu: "essence", rech: false, hyb: false };
}

// Prix minimum pour qu'une offre soit RENTABLE, selon la distance et la durée.
function prixMini(km, min, veh, st) {
  const u = st.urssaf / 100, c = coutKm(veh, st);
  return ((1.5 * st.S * min) / 60 + c * km) / (1 - u);
}

const mediane = (arr) => { const a = arr.slice().sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; };

// Écart entre la durée annoncée par Uber et la vraie durée (bouton « Livrée »), à cette heure-là si possible.
function facteurDuree(sessions, heure) {
  const tous = [];
  for (const s of sessions) for (const o of s.offres || []) {
    if (o.dec !== "acc" || !o.livree || !(o.min > 0)) continue;
    const reel = (o.livree - o.t) / 60000;
    if (reel > 1 && reel < 180) tous.push({ h: new Date(o.t).getHours(), r: reel / o.min });
  }
  const creneau = tous.filter((x) => x.h === heure);
  const choix = creneau.length >= 3 ? creneau : tous.length >= 5 ? tous : null;
  if (!choix) return { f: 1, n: tous.length, src: "defaut" };
  return { f: clamp(mediane(choix.map((x) => x.r)), 0.6, 3), n: choix.length, src: creneau.length >= 3 ? "heure" : "global" };
}

// Temps connecté d'une session, pauses retirées, en minutes.
function minutesConnecte(s, maintenant) {
  const fin = s.fin || maintenant;
  let t = fin - s.debut;
  for (const p of s.pauses || []) t -= (p.fin || fin) - p.debut;
  return Math.max(0, t / 60000);
}

// Km parcourus par heure connectée, quand tu ne donnes pas ton compteur (supposition).
const KM_PAR_HEURE = { velo: 8, vae: 10, scooter: 14, voiture: 12 };

// Net d'une soirée à partir de ce qu'Uber t'a versé (pourboires compris) et des km.
function netSoiree(s, st, maintenant) {
  const minutes = minutesConnecte(s, maintenant), heures = minutes / 60;
  const gains = s.gains > 0 ? s.gains : 0;
  const kmEstime = !(s.km > 0);
  const km = kmEstime ? heures * KM_PAR_HEURE[s.veh] : s.km;
  const urssaf = gains * st.urssaf / 100;
  const frais = km * coutKm(s.veh, st);
  const fixes = fixeParHeure(s.veh, st) * heures;
  const net = gains - urssaf - frais - fixes;
  return { minutes, heures, gains, km, kmEstime, urssaf, frais, fixes, net, netH: heures >= 0.25 ? net / heures : null, brutH: heures >= 0.25 ? gains / heures : null };
}
function bilanSoirees(sessions, st, maintenant) {
  const t = { soirees: 0, minutes: 0, gains: 0, km: 0, net: 0, sansGains: 0 };
  for (const s of sessions) {
    if (!s.fin) continue;
    if (!(s.gains > 0)) { t.sansGains++; continue; }
    const n = netSoiree(s, st, maintenant);
    t.soirees++; t.minutes += n.minutes; t.gains += n.gains; t.km += n.km; t.net += n.net;
  }
  t.heures = t.minutes / 60;
  t.netH = t.heures >= 0.25 ? t.net / t.heures : null;
  t.brutH = t.heures >= 0.25 ? t.gains / t.heures : null;
  return t;
}
// Net par heure selon l'heure de la journée : le net de chaque soirée est réparti sur ses minutes connectées.
function netParHeure(sessions, st, maintenant) {
  const b = Array.from({ length: 24 }, () => ({ min: 0, net: 0, soirs: new Set() }));
  for (const s of sessions) {
    if (!s.fin || !(s.gains > 0)) continue;
    const n = netSoiree(s, st, maintenant);
    if (n.minutes < 15) continue;
    const parMin = n.net / n.minutes;
    for (let t = s.debut; t < s.fin; t += 60000) {
      if ((s.pauses || []).some((p) => t >= p.debut && t < (p.fin || s.fin))) continue;
      const x = b[new Date(t).getHours()]; x.min++; x.net += parMin; x.soirs.add(s.id);
    }
  }
  return b.map((x, h) => ({ h, minutes: x.min, soirs: x.soirs.size, netH: x.min >= 15 ? x.net / (x.min / 60) : null }));
}

// Verdict rapide pour la bulle : u en %, ck en €/km, S en €/h, f = marge sur la durée annoncée (1,2 = +20 %).
// Règles en plus du calcul horaire, comme les filtres des applis du marché (€/km minimum, distance maximum, prix minimum).
const REGLES_DEFAUT = { velo: 1.7, vae: 1.5, scooter: 1.3, voiture: 1.8, kmax: 10, pmin: 4 };
function verdictBulle(p, km, min, cfg) {
  if (!(p > 0 && km >= 0 && min > 0)) return null;
  const u = cfg.u / 100, f = cfg.f > 0 ? cfg.f : 1;
  const veh = VEHICULES[cfg.v] ? cfg.v : "voiture";
  const pkm = cfg.pkm > 0 ? cfg.pkm : REGLES_DEFAUT[veh];
  const kmax = cfg.kmax > 0 ? cfg.kmax : REGLES_DEFAUT.kmax;
  const pmin = cfg.pmin >= 0 && cfg.pmin != null ? cfg.pmin : REGLES_DEFAUT.pmin;
  // Retour à vide : en km calculés depuis l'adresse du client (cfg.kmRetour),
  // sinon estimé à 60 % de la livraison quand tu dis que la course t'emmène hors de ta zone.
  const kmRetour = cfg.kmRetour > 0 ? Math.round(cfg.kmRetour * 10) / 10 : cfg.retour ? Math.round(km * 0.6 * 10) / 10 : 0;
  // Bouchons : la durée annoncée est multipliée aux heures de pointe (1 = pas de correction).
  const tr = cfg.trafic > 1 ? cfg.trafic : 1;
  const minRetour = kmRetour ? (kmRetour / (VITESSES[veh] || 18)) * 60 * tr : 0;
  const T = min * f * tr + minRetour;
  const N = p * (1 - u) - cfg.ck * (km + kmRetour);
  const R = N / (T / 60);
  const parKm = km > 0 ? p / (km + kmRetour) : null;
  let niveau = R >= 1.5 * cfg.s ? 2 : R >= cfg.s ? 1 : 0;
  const raisons = [];
  if (R < cfg.s) raisons.push({ t: "Moins de " + cfg.s + " €/h", grave: true });
  else if (R < 1.5 * cfg.s) raisons.push({ t: "Moins de " + 1.5 * cfg.s + " €/h", grave: false });
  const regles = [];
  if (parKm != null && parKm < pkm) regles.push("€/km sous " + String(pkm).replace(".", ","));
  if (km > kmax) regles.push("Plus de " + kmax + " km");
  if (p < pmin) regles.push("Prix sous " + String(pmin).replace(".", ",") + " €");
  if (cfg.eviterCentre && cfg.centrePointe) regles.push("Centre-ville à l'heure de pointe");
  if (regles.length) niveau = Math.max(0, niveau - 1);
  for (const r of regles) raisons.push({ t: r, grave: false });
  const verdict = ["ko", "lim", "ok"][niveau];
  const res = { p, km, min, T, N, R, verdict, parKm, raisons, kmRetour, minRetour, trafic: tr, minBouchons: min * f * (tr - 1),
    prixMini: Math.max(((1.5 * cfg.s * T) / 60 + cfg.ck * (km + kmRetour)) / (1 - u), pkm * (km + kmRetour), pmin) };
  // Pourboire annoncé mais pas garanti : verdict sans lui.
  if (cfg.pourboire > 0 && cfg.pourboire < p) {
    const sans = verdictBulle(p - cfg.pourboire, km, min, { ...cfg, pourboire: 0 });
    res.pourboire = cfg.pourboire; res.verdictSans = sans.verdict; res.Nsans = sans.N;
    if (sans.verdict !== verdict) raisons.push({ t: "Rentable seulement avec le pourboire", grave: false });
  }
  return res;
}

// Bilan d'une liste de sessions.
function bilan(sessions, st, maintenant) {
  let minutes = 0, brut = 0, pourboires = 0, net = 0, minActivite = 0, acc = 0, ref = 0, fixes = 0;
  for (const s of sessions) {
    const m = minutesConnecte(s, maintenant);
    minutes += m;
    fixes += (fixeParHeure(s.veh, st) * m) / 60;
    for (const o of s.offres || []) {
      if (o.dec === "acc") {
        acc++; brut += o.p; pourboires += o.pourboire || 0; minActivite += o.min;
        const e = evaluer(o, s.veh, st, 1);
        if (e) net += e.N + (o.pourboire || 0) * (1 - st.urssaf / 100);
      } else if (o.dec === "ref") ref++;
    }
  }
  const h = minutes / 60;
  const netApresFixes = net - fixes;
  const attente = acc ? Math.max(0, (minutes - minActivite) / acc) : null;
  const garantieDue = (UBER.garantie * minActivite) / 60;
  return {
    minutes, heures: h, brut, pourboires, ca: brut + pourboires, net: netApresFixes, acc, ref,
    minActivite, attente,
    // Par heure : seulement après 15 min connectées, sinon le chiffre ne veut rien dire.
    brutH: h >= 0.25 ? (brut + pourboires) / h : null,
    netH: h >= 0.25 ? netApresFixes / h : null,
    tauxAcc: acc + ref ? acc / (acc + ref) : null,
    offresH: h >= 0.25 ? (acc + ref) / h : null,
    garantieDue, complement: Math.max(0, garantieDue - brut),
  };
}

// Net par heure connectée que tu as réellement fait à une heure donnée de la journée.
function statsParHeure(sessions, st, maintenant) {
  const parH = Array.from({ length: 24 }, () => ({ min: 0, net: 0, soirs: new Set() }));
  for (const s of sessions) {
    const fin = s.fin || maintenant;
    const pas = 5 * 60000;
    for (let t = s.debut; t < fin; t += pas) {
      if ((s.pauses || []).some((p) => t >= p.debut && t < (p.fin || fin))) continue;
      const d = new Date(t); const b = parH[d.getHours()];
      b.min += Math.min(5, (fin - t) / 60000);
      b.soirs.add(s.id);
      b.net -= (fixeParHeure(s.veh, st) * Math.min(5, (fin - t) / 60000)) / 60;
    }
    for (const o of s.offres || []) if (o.dec === "acc") {
      const e = evaluer(o, s.veh, st, 1);
      if (e) parH[new Date(o.t).getHours()].net += e.N + (o.pourboire || 0) * (1 - st.urssaf / 100);
    }
  }
  return parH.map((b, h) => ({ h, minutes: b.min, soirs: b.soirs.size, netH: b.min >= 15 ? b.net / (b.min / 60) : null }));
}

// Net par heure par zone de départ : chaque course compte son attente avant elle et sa durée.
function statsParZone(sessions, st) {
  const z = {};
  for (const s of sessions) {
    let repere = s.debut;
    const offres = (s.offres || []).filter((o) => o.dec === "acc").sort((a, b) => a.t - b.t);
    for (const o of offres) {
      const e = evaluer(o, s.veh, st, 1); if (!e) continue;
      const attente = clamp((o.t - repere) / 60000, 0, 60);
      const duree = o.livree ? (o.livree - o.t) / 60000 : e.totMin;
      const k = o.zone || "autre";
      z[k] = z[k] || { courses: 0, net: 0, min: 0 };
      z[k].courses++; z[k].net += e.N + (o.pourboire || 0) * (1 - st.urssaf / 100); z[k].min += attente + duree;
      repere = o.t + duree * 60000;
    }
  }
  for (const k of Object.keys(z)) z[k].netH = z[k].min >= 15 ? z[k].net / (z[k].min / 60) : null;
  return z;
}

// Estimation du moment : attente, courses par heure, brut et net par heure connectée.
// meteo : { pluie (mm), temp (°C), vent (km/h) } ou null. perso : { prixMoyen } ou null.
function estimerMoment(date, veh, st, meteo, perso, facteur) {
  const h = date.getHours(), jour = date.getDay();
  let demande = PROFIL_HEURE[h] * PROFIL_JOUR[jour];
  // Nuit du vendredi au samedi et du samedi au dimanche : plus de commandes après minuit (supposition).
  if (h < 2 && (jour === 6 || jour === 0)) demande *= 1.25;
  if (meteo) {
    if (meteo.pluie >= 0.3) demande *= 1.15;   // la pluie fait commander (supposition)
    if (meteo.temp != null && meteo.temp < 3) demande *= 1.05;
  }
  const attente = clamp(UBER.attenteMoy / Math.max(0.05, demande), 5, 60);
  // Aux heures de pointe, voiture et scooter perdent du temps dans les bouchons (hors centre : facteur le plus doux).
  const f = (facteur > 0 ? facteur : 1) * heurePointe(date, veh, false).facteur;
  const coursesH = 60 / (UBER.dureeMoy * f + attente);
  const prix = perso && perso.prixMoyen ? perso.prixMoyen : UBER.prixMoyen;
  const brutH = coursesH * prix;
  const netH = brutH * (1 - st.urssaf / 100) - coursesH * KM_MOYEN * coutKm(veh, st) - fixeParHeure(veh, st);
  const S = st.S;
  const niveau = netH >= S ? "top" : netH >= 0.75 * S ? "bon" : netH >= 0.55 * S ? "moyen" : "non";
  return { h, jour, demande, attente, coursesH, brutH, netH, niveau, score: Math.round(clamp((netH / (1.5 * S)) * 100, 0, 100)) };
}

// Zones conseillées à cette heure, les meilleures en premier.
function zonesMaintenant(date, statsZones) {
  let h = date.getHours() + date.getMinutes() / 60;
  if (h < 6) h += 24;
  const res = [];
  for (const z of ZONES) {
    if (z.id === "autre") continue;
    const actif = z.creneaux.some(([a, b]) => h >= a && h < b);
    const perso = statsZones && statsZones[z.id] && statsZones[z.id].courses >= 3 ? statsZones[z.id] : null;
    if (!actif && !perso) continue;
    res.push({ ...z, actif, perso, rang: (perso && perso.netH != null ? perso.netH : 0) + (actif ? 100 : 0) });
  }
  return res.sort((a, b) => b.rang - a.rang);
}

// ---------- Adresses, quartiers, bouchons, retour à vide ----------
// Centres approximatifs des quartiers de Lille et des communes autour (coordonnées arrondies : suppositions à ±500 m).
// zone = la zone de ZONES qui couvre ce quartier (pour savoir si tu peux rester là-bas à cette heure).
const QUARTIERS = [
  { id: "centre", nom: "Lille-Centre", commune: "Lille", lat: 50.6369, lon: 3.0635, zone: "centre" },
  { id: "vieux", nom: "Vieux-Lille", commune: "Lille", lat: 50.6420, lon: 3.0620, zone: "centre" },
  { id: "euralille", nom: "Euralille", commune: "Lille", lat: 50.6370, lon: 3.0750, zone: "euralille" },
  { id: "wazemmes", nom: "Wazemmes", commune: "Lille", lat: 50.6265, lon: 3.0490, zone: "solferino" },
  { id: "vauban", nom: "Vauban-Esquermes", commune: "Lille", lat: 50.6330, lon: 3.0420, zone: "solferino" },
  { id: "moulins", nom: "Moulins", commune: "Lille", lat: 50.6200, lon: 3.0700, zone: "moulins" },
  { id: "fives", nom: "Fives", commune: "Lille", lat: 50.6330, lon: 3.0890, zone: "fives" },
  { id: "stmaurice", nom: "Saint-Maurice Pellevoisin", commune: "Lille", lat: 50.6420, lon: 3.0850, zone: "fives" },
  { id: "lillesud", nom: "Lille-Sud", commune: "Lille", lat: 50.6085, lon: 3.0560, zone: "moulins" },
  { id: "bethune", nom: "Faubourg de Béthune", commune: "Lille", lat: 50.6170, lon: 3.0330, zone: "moulins" },
  { id: "boisblancs", nom: "Bois-Blancs", commune: "Lille", lat: 50.6370, lon: 3.0240, zone: "autre" },
  { id: "hellemmes", nom: "Hellemmes", commune: "Lille", lat: 50.6270, lon: 3.1100, zone: "fives" },
  { id: "lomme", nom: "Lomme", commune: "Lille", lat: 50.6430, lon: 2.9870, zone: "autre" },
  { id: "madeleine", nom: "La Madeleine", commune: "La Madeleine", lat: 50.6550, lon: 3.0720, zone: "madeleine" },
  { id: "lambersart", nom: "Lambersart", commune: "Lambersart", lat: 50.6500, lon: 3.0250, zone: "madeleine" },
  { id: "marcq", nom: "Marcq-en-Barœul", commune: "Marcq-en-Barœul", lat: 50.6700, lon: 3.0970, zone: "madeleine" },
  { id: "standre", nom: "Saint-André-lez-Lille", commune: "Saint-André-lez-Lille", lat: 50.6570, lon: 3.0450, zone: "madeleine" },
  { id: "marquette", nom: "Marquette-lez-Lille", commune: "Marquette-lez-Lille", lat: 50.6760, lon: 3.0670, zone: "madeleine" },
  { id: "mons", nom: "Mons-en-Barœul", commune: "Mons-en-Barœul", lat: 50.6420, lon: 3.1080, zone: "autre" },
  { id: "vda", nom: "Villeneuve-d'Ascq", commune: "Villeneuve-d'Ascq", lat: 50.6230, lon: 3.1440, zone: "vda" },
  { id: "ronchin", nom: "Ronchin", commune: "Ronchin", lat: 50.6010, lon: 3.0880, zone: "sud" },
  { id: "faches", nom: "Faches-Thumesnil", commune: "Faches-Thumesnil", lat: 50.5900, lon: 3.0700, zone: "sud" },
  { id: "lezennes", nom: "Lezennes", commune: "Lezennes", lat: 50.6130, lon: 3.1150, zone: "sud" },
  { id: "wattignies", nom: "Wattignies", commune: "Wattignies", lat: 50.5860, lon: 3.0430, zone: "sud" },
  { id: "loos", nom: "Loos", commune: "Loos", lat: 50.6130, lon: 3.0150, zone: "autre" },
  { id: "haubourdin", nom: "Haubourdin", commune: "Haubourdin", lat: 50.6090, lon: 2.9890, zone: "autre" },
  { id: "lesquin", nom: "Lesquin", commune: "Lesquin", lat: 50.5890, lon: 3.1110, zone: "autre" },
  { id: "seclin", nom: "Seclin", commune: "Seclin", lat: 50.5480, lon: 3.0290, zone: "autre" },
  { id: "wambrechies", nom: "Wambrechies", commune: "Wambrechies", lat: 50.6860, lon: 3.0490, zone: "autre" },
  { id: "wasquehal", nom: "Wasquehal", commune: "Wasquehal", lat: 50.6700, lon: 3.1300, zone: "autre" },
  { id: "croix", nom: "Croix", commune: "Croix", lat: 50.6780, lon: 3.1500, zone: "autre" },
  { id: "hem", nom: "Hem", commune: "Hem", lat: 50.6560, lon: 3.1880, zone: "autre" },
  { id: "mouvaux", nom: "Mouvaux", commune: "Mouvaux", lat: 50.7030, lon: 3.1380, zone: "autre" },
  { id: "roubaix", nom: "Roubaix", commune: "Roubaix", lat: 50.6900, lon: 3.1810, zone: "autre" },
  { id: "tourcoing", nom: "Tourcoing", commune: "Tourcoing", lat: 50.7240, lon: 3.1610, zone: "autre" },
];
// Noms qu'on peut lire sur l'écran → quartier (minuscules, sans accents ni tirets).
const NOMS_LIEUX = [
  ["vieux lille", "vieux"], ["grand place", "centre"], ["grand'place", "centre"], ["rihour", "centre"], ["lille centre", "centre"],
  ["republique", "centre"], ["rue nationale", "centre"], ["massena", "centre"], ["solferino", "centre"], ["saint sauveur", "centre"],
  ["euralille", "euralille"], ["lille flandres", "euralille"], ["lille europe", "euralille"], ["gare lille", "euralille"],
  ["wazemmes", "wazemmes"], ["gambetta", "wazemmes"], ["vauban", "vauban"], ["esquermes", "vauban"], ["catho", "vauban"],
  ["moulins", "moulins"], ["porte de douai", "moulins"], ["porte des postes", "lillesud"], ["lille sud", "lillesud"], ["chu", "lillesud"],
  ["faubourg de bethune", "bethune"], ["bois blancs", "boisblancs"], ["euratechnologies", "boisblancs"], ["saint maurice", "stmaurice"], ["pellevoisin", "stmaurice"],
  ["fives", "fives"], ["hellemmes", "hellemmes"], ["lomme", "lomme"], ["la madeleine", "madeleine"], ["lambersart", "lambersart"],
  ["marcq en baroeul", "marcq"], ["marcq", "marcq"], ["saint andre", "standre"], ["marquette", "marquette"], ["mons en baroeul", "mons"],
  ["villeneuve d ascq", "vda"], ["villeneuve d'ascq", "vda"], ["cite scientifique", "vda"], ["v2", "vda"], ["pont de bois", "vda"],
  ["ronchin", "ronchin"], ["faches", "faches"], ["thumesnil", "faches"], ["lezennes", "lezennes"], ["wattignies", "wattignies"],
  ["loos", "loos"], ["haubourdin", "haubourdin"], ["lesquin", "lesquin"], ["seclin", "seclin"], ["wambrechies", "wambrechies"],
  ["wasquehal", "wasquehal"], ["croix", "croix"], ["hem", "hem"], ["mouvaux", "mouvaux"], ["roubaix", "roubaix"], ["tourcoing", "tourcoing"],
];
const GRAND_PLACE = { lat: 50.6369, lon: 3.0635 };
const RAYON_CENTRE = 1.8;      // km autour de la Grand'Place : la partie qui bouchonne (supposition)
const DETOUR_ROUTE = 1.3;      // la route fait environ 30 % de plus que la ligne droite (moyenne urbaine, supposition)
const RAYON_BASE = 1.5;        // dans ce rayon autour de ta base, pas de retour compté

const sansAccents = (x) => String(x || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/œ/g, "oe").replace(/[-’]/g, " ").replace(/\s+/g, " ");
function distanceKm(a, b) {
  if (!a || !b) return null;
  const R = 6371, rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const quartierParId = (id) => QUARTIERS.find((x) => x.id === id) || null;
function quartierProche(pt, filtre) {
  if (!pt) return null;
  let best = null, dmin = Infinity;
  for (const x of QUARTIERS) {
    if (filtre && !filtre(x)) continue; const d = distanceKm(pt, x); if (d < dmin) { dmin = d; best = x; } }
  return best ? { ...best, dist: dmin } : null;
}
// Quartier cité dans un bout de texte (« Rue Solférino, Lille », « Villeneuve-d'Ascq »…). Le nom le plus long gagne.
// Un nom de commune (Lomme, Roubaix…) passe avant un nom de rue (« av. de la République, Lomme » = Lomme).
const COMMUNES_IDS = new Set(QUARTIERS.filter((x) => x.commune !== "Lille" || x.id === "lomme" || x.id === "hellemmes").map((x) => x.id));
function quartierDansTexte(t) {
  const s = " " + sansAccents(t).replace(/[^a-z0-9' ]/g, " ").replace(/\s+/g, " ") + " ";
  let best = null;
  for (const [nom, id] of NOMS_LIEUX) {
    const n = sansAccents(nom).replace(/[^a-z0-9' ]/g, " ");
    const i = s.lastIndexOf(" " + n + " ");
    if (i < 0) continue;
    const c = { n, id, i, commune: COMMUNES_IDS.has(id) };
    if (!best || (c.commune && !best.commune) || (c.commune === best.commune && (c.commune ? c.i > best.i : n.length > best.n.length))) best = c;
  }
  return best ? quartierParId(best.id) : null;
}
// Adresses dans le texte de la capture : lignes qui commencent par un type de voie ou contiennent un code postal du Nord.
const VOIES = "rue|r\\.|avenue|av\\.?|boulevard|bd|bld|place|pl\\.|quai|all[ée]e|chemin|impasse|chauss[ée]e|cours|square|r[ée]sidence|parvis|route|rte|sentier|voie|rond[- ]point|faubourg|fbg|mail|cit[ée]|passage|esplanade|promenade|clos|hameau|sq\\.";
const RE_ADRESSE = new RegExp("^(?:\\d{1,4}\\s?(?:bis|ter|[a-c])?\\s?,?\\s+)?(?:" + VOIES + ")\\s+\\S", "i");
function lireAdresses(t) {
  const lignes = String(t || "").replace(/ | /g, " ").split(/\n/).map((x) => x.trim()).filter(Boolean);
  const res = [];
  for (let i = 0; i < lignes.length; i++) {
    let l = lignes[i];
    // Une adresse peut commencer après « Livraison : », « Client : », « Retrait - »…
    const m = l.match(/^(?:livraison|livrer|client|d[ée]p[ôo]t|retrait|r[ée]cup[ée]ration|restaurant|collecte|vers|[àa])(?:\s*[:\-–]\s*|\s+)(.+)$/i);
    const corps = m ? m[1] : l;
    const cp = /\b59\d{3}\b/.test(corps);
    if (!RE_ADRESSE.test(corps) && !cp) continue;
    if (/€|\bmin\b|\bkm\b/i.test(corps) && !cp) continue;
    let texte = corps.replace(/\s+/g, " ").replace(/[•·]+/g, " ").trim();
    // Code postal + commune sur la ligne suivante.
    if (!cp && lignes[i + 1] && /^\d{5}\s+\D/.test(lignes[i + 1])) { texte += ", " + lignes[i + 1]; i++; }
    if (texte.length < 6 || texte.length > 120) continue;
    res.push({ texte, ligne: i, avant: m ? m[0].slice(0, m[0].length - m[1].length).toLowerCase() : "" });
  }
  // Fusionne les doublons (même texte).
  return res.filter((x, k) => res.findIndex((y) => sansAccents(y.texte) === sansAccents(x.texte)) === k);
}
// Restaurant et client : la ligne précédée de « retrait/restaurant » est le restaurant, de « livraison/client » le client ;
// sinon la première adresse est le restaurant et la dernière le client (ordre d'affichage des applis de livraison).
function lireTrajet(t) {
  const adr = lireAdresses(t);
  let resto = adr.find((x) => /retrait|r[ée]cup|restaurant|collecte/.test(x.avant)) || null;
  let client = adr.find((x) => /livr|client|d[ée]p[ôo]t|vers|^[àa]/.test(x.avant)) || null;
  if (!client && adr.length) client = adr[adr.length - 1];
  if (!resto && adr.length >= 2 && adr[0] !== client) resto = adr[0];
  if (resto === client) resto = null;
  // Sans rue, on se contente d'un nom de quartier lu sur l'écran (le dernier cité = le client).
  const lignes = String(t || "").split(/\n/);
  const cites = lignes.map((l) => quartierDansTexte(l)).filter(Boolean);
  return {
    resto: resto ? resto.texte : null, client: client ? client.texte : null,
    quartierClient: client ? quartierDansTexte(client.texte) : cites.length ? cites[cites.length - 1] : null,
    quartierResto: resto ? quartierDansTexte(resto.texte) : cites.length >= 2 ? cites[0] : null,
  };
}
const dansCentre = (pt) => !!pt && distanceKm(pt, GRAND_PLACE) <= RAYON_CENTRE;
// Heures de pointe à Lille (suppositions : pas de données trafic en direct sans clé payante).
// Renvoie le facteur appliqué à la durée annoncée selon le véhicule et si la course touche le centre.
function heurePointe(date, veh, centre) {
  const j = date.getDay(), h = date.getHours() + date.getMinutes() / 60;
  let periode = null;
  if (j >= 1 && j <= 5) {
    if (h >= 7.5 && h < 9.5) periode = "matin";
    else if (h >= 11.75 && h < 14) periode = "midi";
    else if (h >= 16.5 && h < 19.5) periode = "soir";
  } else if (j === 6 && h >= 11.5 && h < 19) periode = "samedi";
  const base = { voiture: [1.25, 1.5], scooter: [1.1, 1.15] }[veh];
  if (!periode || !base) return { periode, facteur: 1, centre: !!centre };
  let f = centre ? base[1] : base[0];
  if (periode === "samedi") f = centre ? (veh === "voiture" ? 1.3 : 1.1) : 1;
  return { periode, facteur: f, centre: !!centre };
}
// Retour à vide : du client jusqu'au bord de ta zone (rayon 1,5 km autour de ta base), par la route.
function retourVers(client, base, veh) {
  if (!client || !base) return null;
  const d = distanceKm(client, base) * DETOUR_ROUTE;
  const km = Math.max(0, Math.round((d - RAYON_BASE) * 10) / 10);
  return { km, min: (km / (VITESSES[veh] || 18)) * 60, distBase: Math.round(d * 10) / 10 };
}
// Liens Waze : coordonnées si on les a (plus fiable), sinon l'adresse en texte.
function lienWaze(pt, adresse) {
  if (pt && isFinite(pt.lat) && isFinite(pt.lon)) return "https://waze.com/ul?ll=" + pt.lat.toFixed(6) + "," + pt.lon.toFixed(6) + "&navigate=yes";
  if (adresse) return "https://waze.com/ul?q=" + encodeURIComponent(adresse) + "&navigate=yes";
  return null;
}
// Réponse du géocodeur public (Géoplateforme IGN / Base Adresse Nationale) → point + quartier.
// Mots qui doivent se retrouver dans la réponse (« 15 rue Pierre Legrand » → pierre, legrand) :
// le géocodeur renvoie parfois une autre rue au nom proche (vu en vrai : « Quai Géry Legrand »).
const MOTS_VIDES = new Set(["de", "la", "du", "des", "le", "les", "l", "d", "et", "au", "aux", "en", "sur", "lez", "les", "bis", "ter", "lille"]);
function motsRue(adresse) {
  const rue = sansAccents(String(adresse || "").split(",")[0]).replace(/[^a-z0-9 ]/g, " ");
  const voies = new RegExp("^(?:" + VOIES.replace(/\\\./g, "").replace(/\[ée\]/g, "e") + ")$");
  return rue.split(" ").filter((m) => m.length >= 3 && !/^\d/.test(m) && !MOTS_VIDES.has(m) && !voies.test(m) && !/^59\d{3}$/.test(m));
}
function lireGeocodage(j, demande) {
  const mots = demande ? motsRue(demande) : [];
  const ok = (f) => {
    if (!f || !f.geometry || !f.properties || !(f.properties.score >= 0.45)) return false;
    const [lon, lat] = f.geometry.coordinates;
    if (distanceKm({ lat, lon }, GRAND_PLACE) > 30) return false;
    const lab = " " + sansAccents(f.properties.label).replace(/[^a-z0-9 ]/g, " ") + " ";
    return mots.every((m) => lab.includes(" " + m + " "));
  };
  const f = ((j && j.features) || []).find(ok);
  if (!f) return null;
  const [lon, lat] = f.geometry.coordinates, p = f.properties;
  const pt = { lat, lon };
  const ancienne = p.oldcity && p.oldcity !== p.city ? p.oldcity : null;
  let q;
  const pareil = (a, b) => sansAccents(a).replace(/[^a-z0-9]/g, "") === sansAccents(b).replace(/[^a-z0-9]/g, "");
  if (ancienne) q = QUARTIERS.find((x) => pareil(x.nom, ancienne)) || { nom: ancienne, commune: p.city };
  else if (p.city === "Lille") q = quartierProche(pt, (x) => x.commune === "Lille" && x.id !== "lomme" && x.id !== "hellemmes");
  else q = QUARTIERS.find((x) => x.commune !== "Lille" && pareil(x.commune, p.city)) || { nom: p.city, commune: p.city };
  return { lat, lon, label: p.label, commune: p.city, quartier: q ? q.nom : p.city, zone: q && q.zone ? q.zone : "autre", score: p.score };
}

// Lecture d'un texte d'offre (capture lue par le raccourci iPhone). À vérifier à l'écran : c'est une lecture approximative.
function lireTexteOffre(t) {
  const s = String(t || "").replace(/ | /g, " ");
  const trouver = (re, mini, maxi, conv) => [...s.matchAll(re)]
    .map((m) => ({ v: conv ? conv(m) : parseFloat((m[1] || m[2]).replace(",", ".")), i: m.index, n: m[0].length }))
    .filter((x) => isFinite(x.v) && x.v > mini && x.v < maxi);
  const euros = trouver(/(\d{1,3}(?:[.,]\d{1,2})?)\s?€|€\s?(\d{1,3}(?:[.,]\d{1,2})?)/g, 0, 150);
  // Distances en km, ou en mètres pour les petits trajets (« 800 m »).
  const kms = trouver(/(\d{1,2}(?:[.,]\d{1,2})?)\s?km\b/gi, 0, 80)
    .concat(trouver(/(\d{2,4})\s?m\b(?!in)/gi, 0, 5, (m) => parseInt(m[1], 10) / 1000))
    .sort((a, b) => a.i - b.i);
  // Durées en minutes, ou « 1 h 05 » / « 1 h 05 min ».
  const heuresMin = trouver(/(\d)\s?h\s?(\d{1,2})(?:\s?min)?\b/gi, 0, 300, (m) => parseInt(m[1], 10) * 60 + parseInt(m[2], 10));
  const mins = trouver(/(\d{1,3})\s?(?:min|mn)\b/gi, 0, 240)
    .filter((x) => !heuresMin.some((hh) => x.i >= hh.i && x.i < hh.i + hh.n))
    .concat(heuresMin).sort((a, b) => a.i - b.i);
  const autour = (x, avant, apres) => s.slice(Math.max(0, x.i - avant), x.i + x.n + apres);
  // Une distance ou une durée « au total » gagne ; sinon la plus grande si elle vaut la somme des autres (total + morceaux) ; sinon la somme des morceaux.
  function total(liste) {
    if (!liste.length) return null;
    const tot = liste.filter((x) => /total/i.test(autour(x, 25, 25)));
    if (tot.length) return tot[0];
    if (liste.length === 1) return liste[0];
    const vals = liste.map((x) => x.v), max = Math.max(...vals), somme = vals.reduce((a, b) => a + b, 0);
    if (liste.length >= 3 && Math.abs(max - (somme - max)) <= 0.15 * max) return liste.find((x) => x.v === max);
    return { v: Math.round(somme * 10) / 10, i: liste[0].i, n: 0, somme: true };
  }
  const km = total(kms), min = total(mins);
  const ligneDe = (x) => s.slice(s.lastIndexOf("\n", x.i) + 1, (s.indexOf("\n", x.i) + 1 || s.length + 1) - 1);
  // Pourboire annoncé : un montant sur une ligne qui parle de pourboire.
  const pb = euros.find((x) => /pourboire/i.test(ligneDe(x)));
  // Prix : le montant le plus proche de la distance ou de la durée (la carte de l'offre),
  // pas les gains du jour affichés en haut d'Uber, ni un pourboire ou un bonus.
  const debutLigne = (x) => s.lastIndexOf("\n", x.i) + 1;
  const candidats = euros.filter((x) => x !== pb && !/pourboire|bonus|inclu|dont|suppl|\+\s*$/i.test(s.slice(Math.max(debutLigne(x), x.i - 30), x.i)));
  const liste = candidats.length ? candidats : euros;
  const ancre = km ? km.i : min ? min.i : null;
  let p = null;
  if (liste.length) {
    if (ancre == null) p = Math.max(...liste.map((x) => x.v));
    else p = liste.slice().sort((a, b) => ((a.i <= ancre ? ancre - a.i : (a.i - ancre) * 1.5) - (b.i <= ancre ? ancre - b.i : (b.i - ancre) * 1.5)))[0].v;
  }
  const pourboire = pb && p != null && pb.v < p ? pb.v : null;
  return { p, km: km ? Math.round(km.v * 10) / 10 : null, min: min ? min.v : null, kmSomme: !!(km && km.somme), pourboire };
}

if (typeof module !== "undefined") {
  module.exports = { energieAdeme, MOTORISES, VITESSES, MODELES_SCOOTER, REGLES_DEFAUT, KM_PAR_HEURE, netSoiree, bilanSoirees, netParHeure, verdictBulle, VEHICULES_COURT, UBER, KM_MOYEN, PROFIL_HEURE, PROFIL_JOUR, REGLAGES_DEFAUT, MODELES, ZONES, CARBURANTS, VEHICULES,
    QUARTIERS, NOMS_LIEUX, GRAND_PLACE, distanceKm, quartierProche, quartierParId, quartierDansTexte, lireAdresses, lireTrajet, dansCentre, heurePointe, retourVers, lienWaze, lireGeocodage, motsRue, sansAccents,
    coutKm, evaluer, prixMini, facteurDuree, minutesConnecte, bilan, statsParHeure, statsParZone, estimerMoment, zonesMaintenant, lireTexteOffre };
}
