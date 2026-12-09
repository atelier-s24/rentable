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
let retour = false;
// Le texte de la capture ne reste pas dans l'adresse.
try { history.replaceState(null, "", location.pathname); } catch (e) {}

function historique() { try { return JSON.parse(localStorage.getItem("rentable.bulle") || "[]"); } catch (e) { return []; } }
function memoriser(v) {
  try {
    const l = historique();
    l.unshift({ t: Date.now(), p: v.p, km: v.km, min: v.min, verdict: v.verdict, N: Math.round(v.N * 100) / 100, R: Math.round(v.R * 10) / 10 });
    localStorage.setItem("rentable.bulle", JSON.stringify(l.slice(0, 20)));
  } catch (e) {}
}
const tuile = (lib, valeur, cls) => h("div", { class: "tuile " + (cls || "") }, h("span", { class: "tuile-v num" }, valeur), h("span", { class: "tuile-l" }, lib));

function rendu(premier) {
  const v = cfgOk ? verdictBulle(val.p, val.km, val.min, { ...cfg, retour, pourboire: val.p === lu.p ? lu.pourboire : null }) : null;
  if (premier && v) memoriser(v);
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
    blocs.push(h("button", { class: "btn" + (retour ? " ko" : ""), onclick: () => { retour = !retour; rendu(false); } },
      retour ? "Retour à vide compté (+" + nb(v.kmRetour, 1) + " km, +" + Math.round(v.minRetour) + " min) : annuler" : "La course m'emmène hors de ma zone ? Compter le retour à vide"));
    blocs.push(h("p", { class: "lu" }, "Lu sur ton écran : " + eur(v.p) + " · " + nb(v.km, 1) + " km" + (lu.kmSomme ? " (additionnés)" : "") + " · " + v.min + " min annoncées, comptées " + Math.round(v.T) + " min (marge " + Math.round((cfg.f - 1) * 100) + " %)."));
  } else if (cfgOk) {
    blocs.push(h("section", { class: "carte-offre vide" }, h("div", { class: "co-haut" }, h("span", { class: "co-verdict" }, "Offre non lue")),
      h("p", { class: "co-conseil" }, "Je n'ai pas trouvé le prix, les km et les minutes. Touche la bulle quand l'offre est bien affichée, ou corrige ci-dessous.")));
    if (texte) blocs.push(h("p", { class: "code" }, "Texte lu : " + texte.slice(0, 220)));
  }
  blocs.push(h("div", { class: "champs" }, champ("p", "Prix", "€"), champ("km", "Km", "km"), champ("min", "Durée", "min")));
  blocs.push(h("p", { class: "note" }, "Ferme avec « OK » en haut à gauche, puis accepte ou refuse dans Uber."));
  const l = historique().slice(premier && v ? 1 : 0, 6);
  if (l.length) blocs.push(h("section", { class: "card" }, h("h2", {}, "Offres précédentes"),
    h("ul", { class: "liste" }, l.map((x) => h("li", {}, h("div", { class: "lc" }, h("span", { class: "lc-v " + x.verdict }, ""),
      h("span", {}, new Date(x.t).toTimeString().slice(0, 5) + " · " + eur(x.p) + " · " + nb(x.km, 1) + " km · " + x.min + " min"),
      h("span", { class: "num" }, eur(x.N))))))));
  app.replaceChildren(h("main", { class: "screen" }, blocs));
}
rendu(true);
// Garde la page sur le téléphone : la prochaine bulle s'affiche sans attendre le réseau.
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js", { scope: "./", updateViaCache: "none" }).catch(() => {});
