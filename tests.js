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

// ---------- 3.1 : adresses, quartiers, Waze, bouchons, retour à vide ----------
const nomQ = (q) => (q ? q.nom : null);
// Distances : Grand'Place → Fives ≈ 1,8 km, → Villeneuve-d'Ascq ≈ 5,7 km (ligne droite).
egal("distance centre-fives", C.distanceKm(C.quartierParId("centre"), C.quartierParId("fives")), 1.8, 0.2);
egal("distance centre-vda", C.distanceKm(C.quartierParId("centre"), C.quartierParId("vda")), 5.7, 0.3);
egal("distance nulle", C.distanceKm({ lat: 50.6, lon: 3 }, { lat: 50.6, lon: 3 }), 0, 0.0001);
same("distance sans point", C.distanceKm(null, { lat: 1, lon: 1 }), null);
// Chaque quartier : nom unique, coordonnées dans la métropole, zone connue.
const idsZones = new Set(C.ZONES.map((z) => z.id));
for (const x of C.QUARTIERS) {
  same("quartier coord " + x.id, C.distanceKm(x, C.GRAND_PLACE) < 25, true);
  same("quartier zone " + x.id, idsZones.has(x.zone), true);
  same("quartier proche de lui-même " + x.id, C.quartierProche(x).id, x.id);
}
same("ids quartiers uniques", new Set(C.QUARTIERS.map((x) => x.id)).size, C.QUARTIERS.length);
for (const [nom, id] of C.NOMS_LIEUX) same("nom → quartier " + nom, !!C.quartierParId(id), true);
// Noms lus sur l'écran.
const noms = [
  ["32 rue Gambetta, Lille", "Wazemmes"], ["Rue Nationale, Lille", "Lille-Centre"], ["12 av. de la République, Lomme", "Lomme"],
  ["Allée des Tilleuls, 59650 Villeneuve-d Ascq", "Villeneuve-d'Ascq"], ["15 rue de Lille, La Madeleine", "La Madeleine"],
  ["chemin du Hem, Croix", "Croix"], ["Place du Concert, Vieux-Lille", "Vieux-Lille"], ["rue de Paris, Marcq-en-Barœul", "Marcq-en-Barœul"],
  ["Rue Pierre Legrand, Fives", "Fives"], ["Bd de la Liberté, Lille", null], ["Villeneuve-d’Ascq", "Villeneuve-d'Ascq"],
  ["MONS-EN-BAROEUL", "Mons-en-Barœul"], ["Faches-Thumesnil", "Faches-Thumesnil"], ["Saint-André-lez-Lille", "Saint-André-lez-Lille"],
  ["Gare Lille Flandres", "Euralille"], ["Euratechnologies", "Bois-Blancs"], ["Hellemmes-Lille", "Hellemmes"], ["Revenus du jour", null],
  ["Chemin vert", null], ["Haubourdin", "Haubourdin"],
];
for (const [t, attendu] of noms) same("quartier de « " + t + " »", nomQ(C.quartierDansTexte(t)), attendu);
// Lecture du trajet dans des captures typiques.
const captures = [
  ["21:42\n12,40 € aujourd'hui\nLivraison\n7,45 €\n25 min (6,2 km) au total\nMcDonald's Lille Grand Place\n4 Place Rihour, 59000 Lille\nLivraison\n32 rue Gambetta\n59000 Lille\nAccepter",
    "4 Place Rihour, 59000 Lille", "32 rue Gambetta, 59000 Lille", "Wazemmes", "Lille-Centre", 7.45],
  ["Uber Eats\n6,80 €\n18 min · 4,1 km\nRetrait : Burger King Euralille\nLivraison : Rue Pierre Legrand, Lille", null, "Rue Pierre Legrand, Lille", null, null, 6.8],
  ["5,20 €\n12 min 2,3 km\nKFC\nWazemmes\nVers Villeneuve-d’Ascq", null, null, "Villeneuve-d'Ascq", "Wazemmes", 5.2],
  ["9,10 €\nTotal 32 min 9,4 km\nO'Tacos\n12 av. de la République, Lomme", null, "12 av. de la République, Lomme", "Lomme", null, 9.1],
  ["Course en cours\n4,90 €\n14 min 3 km\nLivraison dans Fives", null, null, "Fives", null, 4.9],
  ["7 €\n20 min\n5 km\nBd de la Liberté\nAllée des Tilleuls, 59650 Villeneuve-d Ascq", "Bd de la Liberté", "Allée des Tilleuls, 59650 Villeneuve-d Ascq", "Villeneuve-d'Ascq", null, 7],
  ["8,30 €\n22 min\n6 km\nLivraison : 5 Rue du Molinel\nRetrait : 2 Rue de Béthune", "2 Rue de Béthune", "5 Rue du Molinel", null, null, 8.3],
  ["6 €\n15 min 3,2 km", null, null, null, null, 6],
  ["", null, null, null, null, null],
  ["4,50 €\n9 min\n1,8 km\nA : 10 quai du Wault, Lille", null, "10 quai du Wault, Lille", null, null, 4.5],
];
for (const [t, resto, client, qc, qr, p] of captures) {
  const tr = C.lireTrajet(t), o = C.lireTexteOffre(t);
  same("resto de " + t.slice(0, 18), tr.resto, resto);
  same("client de " + t.slice(0, 18), tr.client, client);
  same("quartier client de " + t.slice(0, 18), nomQ(tr.quartierClient), qc);
  same("quartier resto de " + t.slice(0, 18), nomQ(tr.quartierResto), qr);
  same("prix toujours lu " + t.slice(0, 18), o.p, p);
}
// Une ligne avec un prix ou des minutes n'est pas une adresse ; « Course en cours » non plus.
same("pas d'adresse dans les montants", C.lireAdresses("Place 7,50 € 20 min").length, 0);
same("pas d'adresse « en cours »", C.lireAdresses("Course en cours\nCours de la journée 12 €").length, 0);
same("code postal seul", C.lireAdresses("59000 Lille")[0].texte, "59000 Lille");
same("doublons fusionnés", C.lireAdresses("Rue Solférino\nrue solferino").length, 1);
// Heures de pointe (mercredi 9 décembre 2026 = jour de semaine ; samedi 12 ; dimanche 13).
const d = (j, hh, mm) => new Date(2026, 11, j, hh, mm || 0);
egal("midi voiture centre", C.heurePointe(d(9, 12, 30), "voiture", true).facteur, 1.5);
egal("midi voiture hors centre", C.heurePointe(d(9, 12, 30), "voiture", false).facteur, 1.25);
egal("midi scooter centre", C.heurePointe(d(9, 12, 30), "scooter", true).facteur, 1.15);
egal("midi vélo", C.heurePointe(d(9, 12, 30), "velo", true).facteur, 1);
egal("midi VAE", C.heurePointe(d(9, 12, 30), "vae", true).facteur, 1);
egal("11h30 pas encore", C.heurePointe(d(9, 11, 30), "voiture", true).facteur, 1);
egal("11h45 début", C.heurePointe(d(9, 11, 45), "voiture", true).facteur, 1.5);
egal("14h fin", C.heurePointe(d(9, 14, 0), "voiture", true).facteur, 1);
egal("18h soir", C.heurePointe(d(9, 18, 0), "voiture", false).facteur, 1.25);
egal("21h30 rien", C.heurePointe(d(9, 21, 30), "voiture", true).facteur, 1);
egal("samedi 15h centre", C.heurePointe(d(12, 15, 0), "voiture", true).facteur, 1.3);
egal("samedi 15h hors centre", C.heurePointe(d(12, 15, 0), "voiture", false).facteur, 1);
egal("dimanche midi", C.heurePointe(d(13, 12, 30), "voiture", true).facteur, 1);
same("centre : Grand'Place", C.dansCentre(C.quartierParId("centre")), true);
same("centre : Wazemmes", C.dansCentre(C.quartierParId("wazemmes")), true);
same("centre : Villeneuve-d'Ascq", C.dansCentre(C.quartierParId("vda")), false);
same("centre : Lomme", C.dansCentre(C.quartierParId("lomme")), false);
// Retour à vide calculé depuis le quartier du client.
const rv = C.retourVers(C.quartierParId("vda"), C.quartierParId("centre"), "voiture");
egal("retour VdA km", rv.km, 6.1, 0.2); egal("retour VdA min", rv.min, rv.km / 18 * 60, 0.01);
egal("retour Wazemmes court", C.retourVers(C.quartierParId("wazemmes"), C.quartierParId("centre"), "voiture").km, 0.5, 0.2);
egal("retour même quartier", C.retourVers(C.quartierParId("fives"), C.quartierParId("fives"), "velo").km, 0);
same("retour sans client", C.retourVers(null, C.quartierParId("centre"), "velo"), null);
egal("retour vélo plus long en min", C.retourVers(C.quartierParId("vda"), C.quartierParId("centre"), "velo").min, rv.km / 13 * 60, 0.05);
// Le verdict tient compte des bouchons et du retour.
const cfgV = { v: "voiture", u: 21.2, ck: 0.25, s: 10, f: 1.2 };
const sansT = C.verdictBulle(7.45, 6.2, 25, cfgV), avecT = C.verdictBulle(7.45, 6.2, 25, { ...cfgV, trafic: 1.5 });
egal("bouchons rallongent T", avecT.T, sansT.T * 1.5, 0.01);
egal("minBouchons", avecT.minBouchons, 25 * 1.2 * 0.5, 0.01);
same("bouchons ne changent pas le net", avecT.N, sansT.N);
const avecR = C.verdictBulle(7.45, 6.2, 25, { ...cfgV, kmRetour: 6.1 });
egal("retour km pris", avecR.kmRetour, 6.1); egal("retour coût", sansT.N - avecR.N, 0.25 * 6.1, 0.001);
egal("retour minutes", avecR.T - sansT.T, 6.1 / 18 * 60, 0.01);
const avecRT = C.verdictBulle(7.45, 6.2, 25, { ...cfgV, kmRetour: 6.1, trafic: 1.25 });
egal("retour aussi dans les bouchons", avecRT.minRetour, 6.1 / 18 * 60 * 1.25, 0.01);
egal("ancien retour estimé", C.verdictBulle(7.45, 6.2, 25, { ...cfgV, retour: true }).kmRetour, 3.7);
egal("kmRetour prioritaire", C.verdictBulle(7.45, 6.2, 25, { ...cfgV, retour: true, kmRetour: 2 }).kmRetour, 2);
egal("trafic < 1 ignoré", C.verdictBulle(7.45, 6.2, 25, { ...cfgV, trafic: 0.5 }).T, sansT.T, 0.001);
// Centre-ville à l'heure de pointe : un cran de moins, seulement si tu l'as demandé.
const bon = C.verdictBulle(12, 3, 15, cfgV);
same("offre bonne", bon.verdict, "ok");
same("centre évité → limite", C.verdictBulle(12, 3, 15, { ...cfgV, centrePointe: true, eviterCentre: true }).verdict, "lim");
same("centre non évité → ok", C.verdictBulle(12, 3, 15, { ...cfgV, centrePointe: true, eviterCentre: false }).verdict, "ok");
same("raison centre", C.verdictBulle(12, 3, 15, { ...cfgV, centrePointe: true, eviterCentre: true }).raisons.some((r) => /Centre-ville/.test(r.t)), true);
// Le prix mini remonte avec bouchons et retour.
same("prix mini avec retour", avecR.prixMini > sansT.prixMini, true);
same("prix mini avec bouchons", avecT.prixMini > sansT.prixMini, true);
// Pourboire + retour : le calcul sans pourboire garde le retour.
const pbR = C.verdictBulle(9, 4, 20, { ...cfgV, kmRetour: 3, pourboire: 2 });
egal("sans pourboire garde le retour", pbR.Nsans, (9 - 2) * (1 - 0.212) - 0.25 * 7, 0.001);
// Liens Waze.
same("Waze coordonnées", C.lienWaze({ lat: 50.629528, lon: 3.058029 }), "https://waze.com/ul?ll=50.629528,3.058029&navigate=yes");
same("Waze adresse", C.lienWaze(null, "32 rue Gambetta, 59000 Lille"), "https://waze.com/ul?q=32%20rue%20Gambetta%2C%2059000%20Lille&navigate=yes");
same("Waze rien", C.lienWaze(null, null), null);
same("Waze coord invalides → adresse", C.lienWaze({ lat: NaN, lon: 3 }, "x"), "https://waze.com/ul?q=x&navigate=yes");
// Réponses du géocodeur public (format réel relevé le 9/12/2026).
const rep = (props, coord) => ({ features: [{ properties: props, geometry: { coordinates: coord } }] });
const g1 = C.lireGeocodage(rep({ label: "Rue de Solférino 59800 Lille", score: 0.8, city: "Lille", oldcity: "Lille" }, [3.058029, 50.629528]));
same("géo Solférino commune", g1.commune, "Lille"); same("géo Solférino quartier dans Lille", ["Lille-Centre", "Wazemmes", "Vauban-Esquermes"].includes(g1.quartier), true);
const g2 = C.lireGeocodage(rep({ label: "12 Avenue de la République (Lomme) 59160 Lille", score: 0.98, city: "Lille", oldcity: "Lomme" }, [2.987, 50.643]));
same("géo Lomme", g2.quartier, "Lomme");
const g3 = C.lireGeocodage(rep({ label: "Rue Pierre Legrand 59000 Lille", score: 0.9, city: "Lille", oldcity: "Lille" }, [3.0950218, 50.6313326]));
same("géo Fives", g3.quartier, "Fives");
const g7 = C.lireGeocodage(rep({ label: "Rue X 59000 Lille", score: 0.9, city: "Lille", oldcity: "Lille" }, [3.066, 50.6505]));
same("géo Lille au bord de La Madeleine reste à Lille", g7.commune === "Lille" && g7.quartier !== "La Madeleine", true); same("géo Fives zone", g3.zone, "fives");
const g4 = C.lireGeocodage(rep({ label: "Rue X 59650 Villeneuve-d'Ascq", score: 0.9, city: "Villeneuve-d'Ascq" }, [3.14, 50.62]));
same("géo VdA", g4.quartier, "Villeneuve-d'Ascq");
const g5 = C.lireGeocodage(rep({ label: "Rue X 59120 Loos", score: 0.9, city: "Loos" }, [3.015, 50.613]));
same("géo Loos", g5.quartier, "Loos");
const g6 = C.lireGeocodage(rep({ label: "Rue X 59139 Noyelles", score: 0.9, city: "Noyelles-lès-Seclin" }, [3.01, 50.57]));
same("géo commune inconnue", g6.quartier, "Noyelles-lès-Seclin"); same("géo commune inconnue zone", g6.zone, "autre");
same("géo score faible refusé", C.lireGeocodage(rep({ label: "x", score: 0.3, city: "Lille" }, [3.06, 50.63])), null);
same("géo trop loin refusé (Paris)", C.lireGeocodage(rep({ label: "x", score: 0.9, city: "Paris" }, [2.35, 48.85])), null);
same("géo vide", C.lireGeocodage({ features: [] }), null);
same("géo null", C.lireGeocodage(null), null);
// L'estimation du moment tient compte des bouchons en voiture, pas à vélo.
const stM = JSON.parse(JSON.stringify(C.REGLAGES_DEFAUT));
const mVoit = C.estimerMoment(d(9, 12, 30), "voiture", stM, null, null, 1), mVoitDim = C.estimerMoment(d(13, 12, 30), "voiture", stM, null, null, 1);
same("midi semaine voiture : moins de courses/h qu'en l'absence de bouchons", mVoit.coursesH < 60 / (C.UBER.dureeMoy + mVoit.attente), true);
const mVelo = C.estimerMoment(d(9, 12, 30), "velo", stM, null, null, 1);
egal("vélo midi : pas de bouchons", mVelo.coursesH, 60 / (C.UBER.dureeMoy + mVelo.attente), 0.0001);
same("dimanche midi voiture : pas de bouchons", Math.abs(mVoitDim.coursesH - 60 / (C.UBER.dureeMoy + mVoitDim.attente)) < 1e-9, true);

// Le géocodeur peut répondre une autre rue au nom proche (cas réel du 9/12/2026) : refusée.
const piege = { features: [
  { properties: { label: "Quai Géry Legrand 59000 Lille", score: 0.51, city: "Lille", oldcity: "Lille" }, geometry: { coordinates: [3.034121, 50.638053] } },
  { properties: { label: "Rue Pierre Legrand 59800 Lille", score: 0.48, city: "Lille", oldcity: "Lille" }, geometry: { coordinates: [3.0950218, 50.6313326] } }] };
same("mauvaise rue écartée, bonne rue gardée", C.lireGeocodage(piege, "15 rue Pierre Legrand, 59000 Lille").quartier, "Fives");
same("aucune rue qui colle", C.lireGeocodage({ features: [piege.features[0]] }, "15 rue Pierre Legrand, 59000 Lille"), null);
same("sans demande : premier résultat", C.lireGeocodage(piege).quartier, "Bois-Blancs");
same("Léon Gambetta colle à « rue Gambetta »", !!C.lireGeocodage({ features: [{ properties: { label: "32 Rue Léon Gambetta (Lille) 59000 Lille", score: 0.74, city: "Lille", oldcity: "Lille" }, geometry: { coordinates: [3.058674, 50.631174] } }] }, "32 rue Gambetta, 59000 Lille"), true);
same("mots de rue Pierre Legrand", C.motsRue("15 rue Pierre Legrand, 59000 Lille").join(" "), "pierre legrand");
same("mots av. République", C.motsRue("12 av. de la République, Lomme").join(" "), "republique");
same("mots code postal seul", C.motsRue("59000 Lille").length, 0);
same("mots rond-point", C.motsRue("Rond-point Thiers").includes("thiers"), true);
same("mots bd", C.motsRue("Bd de la Liberté").join(" "), "liberte");
console.log(ok + " tests réussis, " + ko + " échec(s)");
process.exit(ko ? 1 : 0);
