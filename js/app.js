import * as db from "./db.js?v=6";
import { loadData, loadComps, decodeTeam, parseCode, recognize } from "./tft.js?v=6";

const $ = (s) => document.querySelector(s);
const PAGE = 24;
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const LS = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const state = { teams: [], data: null, comps: [], q: "", comp: "", sort: "new", favOnly: false, shown: PAGE, edit: null, del: null };
let tokens = LS.get("tftlobby.tokens", {});
let favs = new Set(LS.get("tftlobby.favs", []));

/* ---------- pomocnicze ---------- */
let toastTimer;
function toast(msg, bad = false) {
  const t = $("#toast");
  t.textContent = msg; t.className = "toast show" + (bad ? " bad" : "");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.className = "toast"), 2400);
}
function ago(iso) {
  const s = (Date.now() - new Date(iso)) / 1000;
  const rtf = new Intl.RelativeTimeFormat("pl", { numeric: "auto" });
  for (const [u, n] of [["day", 86400], ["hour", 3600], ["minute", 60]]) if (s >= n) return rtf.format(-Math.floor(s / n), u);
  return "przed chwilą";
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); }
  catch {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; document.body.append(ta); ta.select();
    const ok = document.execCommand("copy"); ta.remove();
    if (!ok) return toast("Nie udało się skopiować kodu", true);
  }
  toast("Kod skopiowany!");
}
const decorate = (t) => { const dec = decodeTeam(t.code, state.data); return { t, dec, comp: recognize(dec, state.comps) }; };

/* ---------- renderowanie ---------- */
function unitHTML(u) {
  const ini = esc(u.name.slice(0, 2));
  const img = u.icons.length ? `<img src="${esc(u.icons[0])}" data-alt="${esc(u.icons.slice(1).join("|"))}" alt="" loading="lazy" decoding="async">` : ini;
  return `<span class="unit cost${u.cost}" tabindex="0" data-tip="${esc(u.name)}" data-ini="${ini}">${img}</span>`;
}
function cardHTML({ t, dec, comp }) {
  const mine = !!tokens[t.id];
  let body;
  if (dec.status === "ok" || dec.status === "partial") {
    body = `<div class="units">${dec.units.map(unitHTML).join("")}</div>` +
      (dec.status === "partial" ? `<p class="warn">Część jednostek nie została rozpoznana (${dec.missing.length}).</p>` : "");
  } else {
    body = `<p class="warn">${esc(dec.error)} Kod nadal można skopiować.</p>`;
  }
  const traits = comp.traits.filter((x) => !x.unique).slice(0, 5).map((x) => `${esc(x.name)} ${x.count}`).join(" · ");
  const label = comp.name ? esc(comp.name) : "Nieznana kompozycja";
  return `<article class="card${favs.has(t.id) ? " fav" : ""}" data-id="${t.id}">
    <div class="c-head"><h3 class="c-name">${esc(t.name)}</h3>
      <button class="star" data-act="fav" aria-pressed="${favs.has(t.id)}" aria-label="Ulubiona" title="Ulubiona">★</button></div>
    <span class="comp ${comp.source === "known" ? "known" : comp.name ? "" : "none"}">${label}</span>
    ${body}
    ${traits ? `<div class="c-traits">${traits}</div>` : ""}
    ${t.note ? `<p class="c-note">${esc(t.note)}</p>` : ""}
    <div class="c-foot">
      <span class="c-meta">${t.author ? esc(t.author) + " · " : ""}${ago(t.created_at)}</span>
      <div class="c-actions">
        ${mine ? `<button class="link" data-act="edit">Edytuj</button><button class="link del" data-act="del">Usuń</button>` : ""}
        <button class="btn secondary sm" data-act="copy">Kopiuj kod</button>
      </div></div></article>`;
}
function render() {
  $("#count").textContent = state.teams.length;
  const items = state.teams.map(decorate);
  const names = [...new Set(items.map((i) => i.comp.name).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pl"));
  const sel = $("#comp");
  sel.innerHTML = `<option value="">Wszystkie kompozycje</option>` + names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("");
  if (!names.includes(state.comp)) state.comp = "";
  sel.value = state.comp;

  const q = state.q.trim().toLowerCase();
  let list = items.filter((i) => {
    if (state.favOnly && !favs.has(i.t.id)) return false;
    if (state.comp && i.comp.name !== state.comp) return false;
    if (!q) return true;
    return [i.t.name, i.t.author, i.t.note, ...i.dec.units.map((u) => u.name)].some((s) => (s || "").toLowerCase().includes(q));
  });
  list.sort((a, b) => (state.sort === "new" ? 1 : -1) * (new Date(b.t.created_at) - new Date(a.t.created_at)));
  const shown = list.slice(0, state.shown);
  $("#grid").innerHTML = shown.length ? shown.map(cardHTML).join("")
    : `<div class="empty">${state.teams.length ? "Brak drużyn pasujących do filtrów." : "Lobby jest puste. Dodaj pierwszą drużynę!"}</div>`;
  $("#more").hidden = list.length <= state.shown;
}

/* ---------- dane ---------- */
async function reload() {
  try { state.teams = await db.fetchTeams(); state.err = ""; }
  catch (e) { state.err = "Nie udało się pobrać drużyn. Sprawdź połączenie i kliknij Odśwież."; }
  syncNotice(); render();
}
function syncNotice() {
  const msg = state.fatal || state.err || state.setNote || "";
  const n = $("#notice"); n.textContent = msg; n.hidden = !msg;
}
function showNotice(msg) { state.fatal = msg; syncNotice(); }
function setInfo() {
  const d = state.data;
  if (!d) return ($("#setInfo").textContent = "brak danych");
  state.setNote = d.currentSet !== d.plannerSet && d.plannerSet
    ? `Trwa Set ${d.currentSet}, ale CommunityDragon nie opublikował jeszcze danych do dekodowania kodów Setu ${d.currentSet}. Takie kody można zapisać i skopiować – ikony pojawią się automatycznie po publikacji danych.` : "";
  syncNotice();
  $("#fCode").placeholder = `02…TFTSet${d.currentSet}`;
  const nm = d.sets?.[d.currentSet]?.name;
  $("#setInfo").textContent = "Set " + d.currentSet + (nm && !/^set ?\d+$/i.test(nm) && !/^tftset/i.test(nm) ? ` · ${nm}` : "");
}
async function loadStatic(force = false) {
  try { state.data = await loadData({ force }); }
  catch { showNotice("Nie udało się pobrać danych jednostek z CommunityDragon. Kody można nadal zapisywać i kopiować."); }
  state.comps = await loadComps();
  setInfo(); render();
}

/* ---------- modal ---------- */
const modal = $("#modal");
let prevTimer;
function openModal(team) {
  state.edit = team || null;
  $("#mTitle").textContent = team ? "Edytuj drużynę" : "Dodaj drużynę";
  $("#fCode").value = team ? team.code : ""; $("#fCode").disabled = !!team;
  $("#fName").value = team ? team.name : ""; $("#fNote").value = team?.note || "";
  $("#fAuthor").value = team ? team.author || "" : LS.get("tftlobby.author", "");
  $("#authorRow").hidden = !!team;
  $("#mSave").textContent = team ? "Zapisz zmiany" : "Zapisz drużynę";
  $("#fErr").hidden = true; $("#website").value = "";
  updatePreview(); modal.showModal();
  (team ? $("#fName") : $("#fCode")).focus();
}
function updatePreview() {
  const raw = $("#fCode").value.trim(), box = $("#preview");
  if (!raw) return (box.innerHTML = "");
  const p = parseCode(raw);
  if (!p.ok) return (box.innerHTML = `<span class="err">${esc(p.error)}</span>`);
  const dec = decodeTeam(raw, state.data);
  if (dec.status === "nodata") return (box.innerHTML = `<span class="warn">${esc(dec.error)} Zapis jest możliwy – skład pojawi się, gdy dane będą dostępne.</span>`);
  const comp = recognize(dec, state.comps);
  box.innerHTML = `<div class="units">${dec.units.map(unitHTML).join("")}</div>` +
    `<span class="${dec.status === "ok" ? "ok" : "err"}">${dec.status === "ok" ? `Rozpoznano ${dec.units.length} jednostek · ${esc(comp.name || "nieznana kompozycja")}` : `Nie rozpoznano ${dec.missing.length} jednostek – sprawdź kod.`}</span>`;
}
$("#fCode").addEventListener("input", () => { clearTimeout(prevTimer); prevTimer = setTimeout(updatePreview, 150); });

$("#form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const err = (m) => { const el = $("#fErr"); el.textContent = m; el.hidden = false; };
  $("#fErr").hidden = true;
  const name = $("#fName").value.trim(), note = $("#fNote").value.trim();
  if (!name) return err("Podaj nazwę drużyny.");
  const btn = $("#mSave"); btn.disabled = true;
  try {
    if (state.edit) {
      await db.updateTeam(state.edit.id, tokens[state.edit.id], name, note);
      toast("Zapisano zmiany");
    } else {
      const p = parseCode($("#fCode").value);
      if (!p.ok) return err(p.error);
      const dec = decodeTeam(p.code, state.data);
      if (dec.status === "partial") return err("Kod zawiera nieznane jednostki – sprawdź, czy skopiowałeś go w całości.");
      if ($("#website").value) { modal.close(); return; } // honeypot – boty
      const last = LS.get("tftlobby.last", 0);
      if (Date.now() - last < 15000) return err("Odczekaj chwilę przed dodaniem kolejnej drużyny.");
      const author = $("#fAuthor").value.trim();
      const token = crypto.randomUUID() + crypto.randomUUID();
      const row = await db.addTeam({ code: p.code, name, note, author }, token);
      tokens[row.id] = token; LS.set("tftlobby.tokens", tokens);
      LS.set("tftlobby.last", Date.now()); LS.set("tftlobby.author", author);
      toast("Drużyna dodana!");
    }
    modal.close(); await reload();
  } catch (ex) { err(ex.message); } finally { btn.disabled = false; }
});
$("#mClose").onclick = $("#mCancel").onclick = () => modal.close();

/* ---------- zdarzenia ---------- */
$("#addBtn").onclick = () => openModal();
$("#refresh").onclick = async () => { await Promise.all([reload(), loadStatic(true)]); toast("Dane odświeżone"); };
$("#q").oninput = (e) => { state.q = e.target.value; state.shown = PAGE; render(); };
$("#comp").onchange = (e) => { state.comp = e.target.value; state.shown = PAGE; render(); };
$("#sort").onchange = (e) => { state.sort = e.target.value; render(); };
$("#favOnly").onclick = (e) => { state.favOnly = !state.favOnly; e.currentTarget.setAttribute("aria-pressed", state.favOnly); state.shown = PAGE; render(); };
$("#more").onclick = () => { state.shown += PAGE; render(); };

$("#grid").addEventListener("click", (e) => {
  const b = e.target.closest("[data-act]"); if (!b) return;
  const id = b.closest(".card").dataset.id, t = state.teams.find((x) => x.id === id); if (!t) return;
  const act = b.dataset.act;
  if (act === "copy") copy(t.code);
  else if (act === "fav") { favs.has(id) ? favs.delete(id) : favs.add(id); LS.set("tftlobby.favs", [...favs]); render(); }
  else if (act === "edit") openModal(t);
  else if (act === "del") { state.del = t; $("#cText").textContent = `„${t.name}” zostanie usunięta dla wszystkich użytkowników.`; $("#confirm").showModal(); }
});
$("#cNo").onclick = () => $("#confirm").close();
$("#cYes").onclick = async () => {
  const t = state.del; if (!t) return;
  try { await db.deleteTeam(t.id, tokens[t.id]); delete tokens[t.id]; LS.set("tftlobby.tokens", tokens); toast("Drużyna usunięta"); }
  catch (ex) { toast(ex.message, true); }
  $("#confirm").close(); reload();
};
// Ikona, która się nie wczytała: kolejny adres zapasowy, a na końcu inicjały.
document.addEventListener("error", (e) => {
  const img = e.target;
  if (!(img instanceof HTMLImageElement) || !img.closest(".unit")) return;
  const next = (img.dataset.alt || "").split("|").filter(Boolean);
  if (next.length) { img.src = next.shift(); img.dataset.alt = next.join("|"); }
  else img.replaceWith(document.createTextNode(img.parentElement?.dataset.ini || "?"));
}, true);

/* ---------- start ---------- */
(async function init() {
  if (!db.configured) {
    showNotice(db.configError + " (patrz README)");
    $("#liveText").textContent = "offline"; $("#addBtn").disabled = true;
    await loadStatic(); return;
  }
  let t;
  db.subscribe(() => { clearTimeout(t); t = setTimeout(reload, 300); }, (on) => {
    $("#live").classList.toggle("on", on); $("#liveText").textContent = on ? "na żywo" : "łączenie…";
  });
  await Promise.all([reload(), loadStatic()]);
  setInterval(render, 60000); // odświeża "x minut temu"
})();
