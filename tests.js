// Vérifie les calculs : node tests.js
"use strict";
const C = require("./calc.js");
const st = JSON.parse(JSON.stringify(C.REGLAGES_DEFAUT));
let ok = 0, ko = 0;
function egal(nom, obtenu, attendu, tol = 0.006) {
  if (Math.abs(obtenu - attendu) <= tol) ok++;
  else { ko++; console.log("ÉCHEC", nom, "obtenu", obtenu, "attendu", attendu); }
}
function same(nom, a, b) { if (a === b) ok++; else { ko++; console.log("ÉCHEC", nom, a, "≠", b); } }

// Les 5 exemples de référence du cahier des charges (vélo électrique, URSSAF 21,2 %, S = 10).
egal("coût km VAE", C.coutKm("vae", st), 0.063);
const cas = [
  [{ p: 6.5, km: 3, min: 15 }, 4.93, 19.73, "ok"],
  [{ p: 4.9, km: 3.5, min: 18 }, 3.64, 12.14, "lim"],
  [{ p: 4, km: 5, min: 25 }, 2.84, 6.81, "ko"],
  [{ p: 3, km: 1.2, min: 8 }, 2.29, 17.16, "ok"],
  [{ p: 7.5, km: 6, min: 25, retKm: 6 }, 5.15, 6.51, "ko"],
];
for (const [o, N, R, v] of cas) {
  const e = C.evaluer(o, "vae", st, 1);
  egal("N " + o.p, e.N, N); egal("R " + o.p, e.R, R); same("verdict " + o.p, e.verdict, v);
}
// Carte des prix minimum (durées de la recherche).
egal("prix mini 2 km", C.prixMini(2, 12, "vae", st), 3.97);
egal("prix mini 8 km", C.prixMini(8, 34, "vae", st), 11.43);
// Correction des durées : une course annoncée 15 min qui en prend 30 divise R par 2.
const e2 = C.evaluer({ p: 6.5, km: 3, min: 15 }, "vae", st, 2);
egal("R corrigé x2", e2.R, 19.73 / 2, 0.01);
// Voiture : 6,5 L à 1,95 € + 0,15 €/km d'usure.
egal("coût km Clio IV dCi", C.coutKm("voiture", st), 5.5 * 2.00 / 100 + 0.12);
// Lecture d'un texte d'offre.
const t = C.lireTexteOffre("Livraison\n6,48 €\nInclut le pourboire estimé\n18 min (4,2 km) au total\nMcDonald's");
egal("texte prix", t.p, 6.48); egal("texte km", t.km, 4.2); egal("texte min", t.min, 18);
// Facteur de durée : 5 courses qui prennent 1,5 fois le temps annoncé.
const base = new Date(2026, 11, 10, 21, 0).getTime();
const offres = [0, 1, 2, 3, 4].map((i) => ({ dec: "acc", p: 5, km: 3, min: 10, t: base + i * 30 * 60000, livree: base + i * 30 * 60000 + 15 * 60000 }));
const fd = C.facteurDuree([{ id: "a", veh: "vae", debut: base, fin: base + 3 * 3600000, pauses: [], offres }], 21);
egal("facteur durée", fd.f, 1.5);
// Bilan : 3 h connectées, 5 courses de 5 €.
const b = C.bilan([{ id: "a", veh: "vae", debut: base, fin: base + 3 * 3600000, pauses: [], offres }], st, Date.now());
egal("bilan brut", b.brut, 25); egal("bilan heures", b.heures, 3); egal("bilan attente", b.attente, (180 - 50) / 5);
// Moment : vendredi 20h meilleur que mardi 23h30, et 3h du matin déconseillé.
const ven = C.estimerMoment(new Date(2026, 11, 11, 20, 0), "vae", st, null, null, 1);
const mar = C.estimerMoment(new Date(2026, 11, 8, 23, 30), "vae", st, null, null, 1);
const nuit = C.estimerMoment(new Date(2026, 11, 9, 3, 0), "vae", st, null, null, 1);
same("vendredi > mardi", ven.netH > mar.netH, true); same("3h = non", nuit.niveau, "non");
console.log("vendredi 20h", ven.netH.toFixed(2), ven.niveau, "| mardi 23h30", mar.netH.toFixed(2), mar.niveau, "| 3h", nuit.netH.toFixed(2));
// Bulle : même verdict que l'écran, marge de durée comprise.
const vb = C.verdictBulle(6.5, 3, 15, { u: 21.2, ck: 0.063, s: 10, f: 1 });
egal("bulle N", vb.N, 4.93); egal("bulle R", vb.R, 19.73); same("bulle verdict", vb.verdict, "ok");
const vb2 = C.verdictBulle(6.5, 3, 15, { u: 21.2, ck: 0.063, s: 10, f: 1.2 });
egal("bulle R marge 20 %", vb2.R, 19.73 / 1.2, 0.01);
// Soirée : 3 h en ligne, 45 € versés, 30 km en Clio IV dCi.
const soir = { id: "s", veh: "voiture", debut: base, fin: base + 3 * 3600000, pauses: [], gains: 45, km: 30 };
const ns = C.netSoiree(soir, st, Date.now());
egal("soirée net", ns.net, 45 - 45 * 0.212 - 30 * C.coutKm("voiture", st) - 3 * 100 / 100);
const bs = C.bilanSoirees([soir], st, Date.now()); egal("bilan soirées net/h", bs.netH, ns.net / 3);
const ph = C.netParHeure([soir], st, Date.now()); egal("net par heure 21h", ph[21].netH, ns.net / 3, 0.01);
// Lecture : les gains du jour en haut d'Uber ne doivent pas être pris pour le prix de l'offre.
const t2 = C.lireTexteOffre("En ligne\n45,20 €\nAujourd'hui\nLivraison\n6,80 €\nInclut un pourboire de 1,50 €\n19 min (4,6 km) au total\nMcDonald's - Lille Gare");
egal("gains ignorés : prix", t2.p, 6.80); egal("gains ignorés : km", t2.km, 4.6); egal("gains ignorés : min", t2.min, 19);
// Distances en morceaux sans total : on additionne.
const t3 = C.lireTexteOffre("8,40 €\nRécupération 6 min (2,1 km)\nLivraison 14 min (3,4 km)");
egal("morceaux km", t3.km, 5.5); egal("morceaux min", t3.min, 20); egal("morceaux prix", t3.p, 8.40);
// Règles : €/km trop bas fait descendre d'un cran.
const r1 = C.verdictBulle(9, 6, 12, { v: "voiture", u: 21.2, ck: 0.23, s: 10, f: 1 });
same("€/km bas → LIMITE", r1.verdict, "lim"); same("raison €/km", r1.raisons.some((r) => r.t.includes("€/km")), true);
const r2 = C.verdictBulle(3.5, 1, 6, { v: "voiture", u: 21.2, ck: 0.23, s: 10, f: 1 });
same("prix sous 4 € → LIMITE", r2.verdict, "lim");
// Total affiché avec ses morceaux (format des offres VTC) : on garde le total.
const t4 = C.lireTexteOffre("16,58 €\n5.2 km\n7 min (1.5 km)\nCourse de 3.7 km");
egal("total + morceaux", t4.km, 5.2);
// Formats d'offre : heures, mètres, pourboire.
const t5 = C.lireTexteOffre("14,90 €\nInclut 3,00 € de pourboire estimé\n1 h 05 min (12,4 km) au total");
egal("heures → min", t5.min, 65); egal("heures km", t5.km, 12.4); egal("prix avec pourboire", t5.p, 14.90); egal("pourboire lu", t5.pourboire, 3);
const t6 = C.lireTexteOffre("4,20 €\nRécupération 800 m\nLivraison 1,6 km\n11 min");
egal("mètres additionnés", t6.km, 2.4); egal("mètres prix", t6.p, 4.2);
// Pourboire : 8 € dont 3 € de pourboire, verdict sans pourboire plus bas.
const vp = C.verdictBulle(8, 3, 15, { v: "voiture", u: 21.2, ck: 0.23, s: 10, f: 1, pourboire: 3 });
same("pourboire : verdict sans", vp.verdictSans !== undefined, true);
egal("pourboire : net sans", vp.Nsans, 5 * 0.788 - 0.23 * 3);
// Retour à vide : 60 % de la distance, à la vitesse du véhicule, non payé.
const vr = C.verdictBulle(8, 5, 15, { v: "voiture", u: 21.2, ck: 0.23, s: 10, f: 1, retour: true });
egal("retour km", vr.kmRetour, 3); egal("retour min", vr.minRetour, 10); egal("retour net", vr.N, 8 * 0.788 - 0.23 * 8);
// Scooter : 3 L/100 à 1,90 € + 0,06 €/km.
egal("coût km scooter", C.coutKm("scooter", st), 3 * 1.9 / 100 + 0.06);
same("règle scooter", C.REGLES_DEFAUT.scooter, 1.3);
// Énergies ADEME.
same("ADEME diesel hybride", C.energieAdeme("GAZ+ELEC HNR").carbu, "diesel");
same("ADEME GPL", C.energieAdeme("ESS+G.P.L.").carbu, "gpl");
same("ADEME hybride essence", C.energieAdeme("ESS+ELEC HNR").carbu, "hybride");
same("ADEME rechargeable", C.energieAdeme("ELEC+ESSENC HR").rech, true);
same("ADEME électrique", C.energieAdeme("ELECTRIC").carbu, "electrique");
same("ADEME éthanol", C.energieAdeme("SUPERETHANOL").carbu, "e85");
same("ADEME gazole", C.energieAdeme("GAZOLE").carbu, "diesel");
same("ADEME essence", C.energieAdeme("ESSENCE").carbu, "essence");
// Chaque véhicule a ses réglages, son coût et sa règle.
for (const v of Object.keys(C.VEHICULES)) { same("coût " + v, C.coutKm(v, st) > 0, true); same("règle " + v, C.REGLES_DEFAUT[v] > 0, true); same("km/h " + v, C.KM_PAR_HEURE[v] > 0, true); }
console.log(ok + " tests réussis, " + ko + " échec(s)");
process.exit(ko ? 1 : 0);
