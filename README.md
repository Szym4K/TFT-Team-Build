# TFT Team Lobby

Jedno publiczne lobby kompozycji drużyn Teamfight Tactics. Bez kont i bez pokojów – każdy z linkiem widzi te same drużyny i może dodawać własne.

**Stos:** czysty HTML/CSS/JS (ES modules, bez budowania) · GitHub Pages (hosting) · Supabase (baza + Realtime) · CommunityDragon / Data Dragon (jednostki i ikony).

## Jak to działa
- **Dekodowanie kodu** (`js/tft.js`): format `02` + 10×3 znaki hex + `TFTSetXX`. Wartość hex to `team_planner_code` z `tftchampions-teamplanner.json` (CommunityDragon). Zapisywany jest tylko kod – skład jest dekodowany w przeglądarce, więc wpisy „same się naprawiają”, gdy pojawią się nowe dane.
- **Rozpoznawanie kompozycji** (osobny mechanizm): najpierw dopasowanie do `data/comps.json` (min. 70% rdzenia, tylko ten sam set), a gdy brak – nazwa z dwóch najsilniejszych aktywnych cech (np. „Bruiser / Dragon”).
- **Ikony:** `tileIcon` z CommunityDragon, zapas: Data Dragon, na końcu inicjały.
- **Edycja/usuwanie:** bez kont – przeglądarka, która dodała drużynę, dostaje sekretny token (w `localStorage`; w bazie tylko jego hash). Przyciski Edytuj/Usuń widzi tylko autor. Moderacja: Supabase → Table Editor.
- **Ulubione** są zapisywane lokalnie, per przeglądarka.

## 1. Supabase
1. Załóż projekt na https://supabase.com.
2. **SQL Editor** → wklej całość `supabase/schema.sql` → Run. (Tworzy tabelę, RLS, funkcje `add_team/update_team/delete_team`, limity antyspamowe i Realtime.)
3. **Project Settings → API**: skopiuj *Project URL* i klucz **anon public**.
4. Wpisz je w `js/config.js`. Klucz anon jest publiczny z założenia; dane chroni RLS (klient może tylko czytać, zapis idzie przez funkcje). **Nigdy nie wpisuj klucza `service_role`.**

## 2. Uruchomienie lokalnie
```
python3 -m http.server 8000     # potem http://localhost:8000
npm test                        # testy dekodera i rozpoznawania (Node 18+)
```
(Nie otwieraj `index.html` z dysku – moduły ES wymagają serwera.)

## 3. GitHub Pages
1. Wrzuć repo na GitHub (z uzupełnionym `js/config.js`).
2. **Settings → Pages** → Source: *Deploy from a branch* → `main` / `(root)`.
3. Link: `https://<login>.github.io/<repo>/` – to jest publiczne lobby.

## Antyspam
Max 5 dodań / 10 min na IP, 60 / min globalnie, limit 3000 wpisów, blokada duplikatów, ukryte pole-pułapka, cooldown 15 s w przeglądarce, ograniczenia długości (CHECK w bazie).

## Znane ograniczenia
- Obsługiwany jest tylko format kodu `02` (Set 18+). Starszy format `01` jest odrzucany.
- Gdy CommunityDragon nie ma danych danego setu (np. świeżo wydany Set 19), kod da się zapisać i skopiować, ale ikony pojawią się dopiero po publikacji danych.
- `data/comps.json` jest pusty – nie ma oficjalnego, darmowego źródła meta-kompozycji (MetaTFT nie udostępnia API). Dopisuj kompozycje ręcznie albo polegaj na nazwach z cech.
