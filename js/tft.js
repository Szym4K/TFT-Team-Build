// Dekodowanie kodów TFT + dane jednostek + rozpoznawanie kompozycji.
// Dwa oddzielne mechanizmy: parseCode/decodeTeam (kod -> jednostki) oraz recognize (jednostki -> kompozycja).
const CD = "https://raw.communitydragon.org/latest";
export const URLS = {
  tft: `${CD}/cdragon/tft/en_us.json`,
  planner: `${CD}/plugins/rcp-be-lol-game-data/global/default/v1/tftchampions-teamplanner.json`,
  assets: `${CD}/game/`,
  ddVersions: "https://ddragon.leagueoflegends.com/api/versions.json",
  ddChamps: (v) => `https://ddragon.leagueoflegends.com/cdn/${v}/data/en_US/tft-champion.json`,
  ddImg: (v, f) => `https://ddragon.leagueoflegends.com/cdn/${v}/img/tft-champion/${f}`,
};
const CACHE_KEY = "tftlobby.data.v5";
const CACHE_TTL = 6 * 3600 * 1000;

/* ---------- 1. Dekodowanie kodu ---------- */
// Format v2 (od Setu 18): "02" + 10 x 3 znaki hex (000 = puste pole) + "TFTSet<N>".
// Wartość hex = team_planner_code z tftchampions-teamplanner.json (CommunityDragon).
export function parseCode(raw) {
  const code = String(raw || "").trim();
  const m = /^(\d{2})([0-9a-fA-F]+)TFTSet([0-9A-Za-z_]{1,10})$/.exec(code);
  if (!m) return { ok: false, error: "Nieprawidłowy format. Kod musi mieć postać 02…TFTSetXX." };
  const [, ver, body, set] = m;
  if (ver !== "02") return { ok: false, error: `Nieobsługiwana wersja kodu (${ver}). Obsługiwany jest format 02 (Set 18 i nowsze).` };
  if (body.length !== 30) return { ok: false, error: "Zła długość kodu – oczekiwano 10 pól po 3 znaki." };
  const codes = [];
  for (let i = 0; i < 30; i += 3) {
    const n = parseInt(body.slice(i, i + 3), 16);
    if (n > 0) codes.push(n);
  }
  if (!codes.length) return { ok: false, error: "Kod nie zawiera żadnych jednostek." };
  return { ok: true, code: `${ver}${body.toLowerCase()}TFTSet${set}`, set, setKey: `TFTSet${set}`, codes };
}

export const normKey = (s) =>
  String(s || "").toLowerCase().replace(/^(tft\d+[a-z]*_|da_\d+_)/, "").replace(/[^a-z0-9]/g, "");

function iconUrl(p) {
  if (!p) return "";
  if (/^https?:/.test(p)) return p;
  return URLS.assets + p.toLowerCase().replace(/\.tex$/, ".png");
}

function indexSet(data, set) {
  data._idx ||= {};
  if (data._idx[set]) return data._idx[set];
  const map = new Map();
  for (const c of data.sets?.[set]?.champions || []) map.set(normKey(c.apiName), c);
  return (data._idx[set] = map);
}

function resolveUnit(id, set, data, entry) {
  const idx = indexSet(data, set);
  const key = normKey(id);
  let champ = idx.get(key);
  if (!champ) {
    let best = "";
    for (const k of idx.keys()) if (k && key.startsWith(k) && k.length > best.length) best = k;
    if (best) champ = idx.get(best);
  }
  const dd = data.dd?.[champ ? normKey(champ.apiName) : key] || null;
  const icons = [champ && iconUrl(champ.icon), dd && dd.img].filter(Boolean);
  const name = champ?.name || dd?.name || entry?.display_name || String(id).replace(/^(TFT\d+[A-Za-z]*_|DA_\d+_)/, "").replace(/_/g, " ");
  return { id, name, cost: champ?.cost || 0, traits: champ?.traits || [], icons, resolved: !!champ };
}

export function decodeTeam(code, data) {
  const p = parseCode(code);
  if (!p.ok) return { status: "invalid", error: p.error, units: [] };
  const list = data?.planner?.[p.setKey];
  if (!list) return { status: "nodata", set: p.set, units: [], error: `Brak danych dla ${p.setKey} w CommunityDragon.` };
  const byCode = new Map(list.map((e) => [e.team_planner_code, e]));
  const units = [], missing = [];
  for (const n of p.codes) {
    const e = byCode.get(n);
    if (e) units.push(resolveUnit(e.character_id, p.set, data, e)); else missing.push(n);
  }
  return { status: missing.length ? "partial" : "ok", set: p.set, units, missing, setInfo: data.sets?.[p.set] || null };
}

/* ---------- 2. Rozpoznawanie kompozycji ---------- */
export function recognize(dec, comps = []) {
  if (!dec.units?.length) return { name: null, source: null, traits: [] };
  const keys = new Set(dec.units.map((u) => normKey(u.name)));
  // a) znane kompozycje z data/comps.json
  let best = null;
  for (const c of comps) {
    if (String(c.set) !== String(dec.set)) continue;
    const core = (c.units || []).map(normKey);
    const hit = core.filter((k) => keys.has(k)).length;
    if (hit >= Math.max(3, Math.ceil(core.length * 0.7)) && (!best || hit / core.length > best.score)) best = { name: c.name, score: hit / core.length };
  }
  const traits = activeTraits(dec);
  if (best) return { name: best.name, source: "known", traits };
  // b) nazwa z dwóch najsilniejszych aktywnych cech
  const main = traits.filter((t) => !t.unique).slice(0, 2);
  const pick = main.length ? main : traits.slice(0, 1);
  return { name: pick.length ? pick.map((t) => t.name).join(" / ") : null, source: pick.length ? "traits" : null, traits };
}

export function activeTraits(dec) {
  const defs = dec.setInfo?.traits || [];
  if (!defs.length) return [];
  const byKey = new Map();
  for (const t of defs) { byKey.set(String(t.name).toLowerCase(), t); byKey.set(String(t.apiName).toLowerCase(), t); }
  const counts = new Map();
  const seen = new Set();
  for (const u of dec.units) {
    if (seen.has(u.name)) continue;
    seen.add(u.name);
    for (const tn of u.traits) {
      const d = byKey.get(String(tn).toLowerCase());
      if (d) counts.set(d, (counts.get(d) || 0) + 1);
    }
  }
  const out = [];
  for (const [d, count] of counts) {
    const tier = d.steps.filter((s) => s <= count).length;
    if (tier < 1) continue;
    out.push({ name: d.name, count, tier, unique: d.steps.length === 1 && d.steps[0] === 1 });
  }
  return out.sort((a, b) => b.tier - a.tier || b.count - a.count);
}

/* ---------- 3. Dane (CommunityDragon + Data Dragon jako zapas) ---------- */
async function getJSON(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.json();
}

function collectSets(cd, wanted) {
  const out = {};
  const put = (num, s) => {
    if (!(wanted === null || wanted.has(num)) || !s || out[num] || !(s.champions || []).length) return;
    out[num] = {
      name: s.name || "",
      champions: s.champions.map((c) => ({ apiName: c.apiName, name: c.name, cost: c.cost, traits: c.traits || [], icon: c.tileIcon || c.squareIcon || c.icon || "" })),
      traits: (s.traits || []).map((t) => ({ apiName: t.apiName, name: t.name, steps: (t.effects || []).map((e) => e.minUnits).filter(Number.isFinite) })),
    };
  };
  if (cd.sets && !Array.isArray(cd.sets)) for (const [k, v] of Object.entries(cd.sets)) put(/\d+/.exec(k)?.[0], v);
  if (Array.isArray(cd.setData)) for (const s of cd.setData) put(String(s.number ?? /\d+/.exec(s.mutator || "")?.[0]), s);
  return out;
}

async function loadDD() {
  try {
    const v = (await getJSON(URLS.ddVersions))[0];
    const j = await getJSON(URLS.ddChamps(v));
    const dd = {};
    let max = 0;
    for (const c of Object.values(j.data || {})) {
      dd[normKey(c.id)] = { name: c.name, img: URLS.ddImg(v, c.image.full) };
      max = Math.max(max, Number(/^TFT(\d+)_/i.exec(c.id)?.[1] || 0));
    }
    return { dd, max };
  } catch { return { dd: {}, max: 0 }; }
}

const maxSet = (keys) => Math.max(0, ...keys.map((k) => Number(/(\d+)$/.exec(k)?.[1] || 0)));

export async function loadData({ force = false } = {}) {
  if (!force) {
    try {
      const c = JSON.parse(localStorage.getItem(CACHE_KEY));
      if (c && Date.now() - c.t < CACHE_TTL) return c.data;
    } catch {}
  }
  const pbe = (u) => u.replace("/latest/", "/pbe/");
  const planner = await getJSON(URLS.planner); // wymagane: bez tego nie da się zdekodować kodu
  const [cd, ddr, pbePlanner] = await Promise.all([
    getJSON(URLS.tft).catch(() => ({})), loadDD(), getJSON(pbe(URLS.planner)).catch(() => null),
  ]);
  const all = collectSets(cd, null);
  const plannerMax = maxSet(Object.keys(planner));
  // Gdy "latest" nie ma jeszcze indeksów nowego setu, a PBE je ma, bierzemy je stamtąd
  // (ale nie dalej niż o jeden set do przodu względem "latest" i danych z innych źródeł).
  const limit = Math.max(ddr.max, maxSet(Object.keys(all)), plannerMax + 1);
  let fromPbe = false;
  for (const [k, v] of Object.entries(pbePlanner || {})) {
    const n = Number(/^TFTSet(\d+)$/.exec(k)?.[1] || 0);
    if (n && n <= limit && !planner[k]) { planner[k] = v; fromPbe = true; }
  }
  // Ręczny plik z indeksami (np. wyciągnięty z lokalnego klienta gry) – ma pierwszeństwo.
  const extra = await getJSON("data/planner-extra.json").catch(() => null);
  for (const [k, v] of Object.entries(extra || {})) if (/^TFTSet\d+$/.test(k) && Array.isArray(v)) planner[k] = v;
  const nums = Object.keys(planner).map((k) => Number(/^TFTSet(\d+)$/.exec(k)?.[1] || 0)).filter(Boolean).sort((a, b) => b - a);
  if (nums.slice(0, 2).some((n) => !all[n])) {
    const pc = await getJSON(pbe(URLS.tft)).catch(() => null);
    if (pc) for (const [n, v] of Object.entries(collectSets(pc, null))) if (!all[n]) all[n] = v;
  }
  // Aktualny set = najnowszy znany w którymkolwiek źródle (planer bywa opóźniony względem gry).
  const latest = Math.max(nums[0] || 0, ddr.max, maxSet(Object.keys(all)));
  const wanted = new Set([...nums.slice(0, 2), latest].map(String));
  const sets = {};
  for (const n of wanted) if (all[n]) sets[n] = all[n];
  const data = { currentSet: String(latest || ""), plannerSet: String(nums[0] || ""), fromPbe, planner: {}, sets, dd: ddr.dd };
  for (const n of nums.slice(0, 2)) data.planner[`TFTSet${n}`] = planner[`TFTSet${n}`];
  try { localStorage.setItem(CACHE_KEY, JSON.stringify({ t: Date.now(), data })); } catch {}
  return data;
}

export async function loadComps() {
  try { return (await getJSON("data/comps.json")).comps || []; } catch { return []; }
}
