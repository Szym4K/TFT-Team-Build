import assert from "node:assert/strict";
import { parseCode, decodeTeam, recognize, normKey } from "../js/tft.js";

// kod z realnego przykładu Setu 18 (format 02, wartości = team_planner_code)
const CODE = "023fc3fb4154044" + "0b4303ed428000000TFTSet18";
const p = parseCode(CODE);
assert.ok(p.ok, p.error);
assert.deepEqual(p.codes, [0x3fc, 0x3fb, 0x415, 0x404, 0x40b, 0x430, 0x3ed, 0x428]);
assert.equal(p.setKey, "TFTSet18");

assert.ok(!parseCode("abc").ok);
assert.ok(!parseCode("01010203TFTSet13").ok);
assert.ok(!parseCode("02000000000000000000000000000000TFTSet18").ok); // pusty
assert.ok(!parseCode("023fc3fbTFTSet18").ok); // za krótki

const names = ["Akali","Karma","Leona","Ornn","Rakan","Varus","Veigar","Xayah"];
const planner = names.map((n, i) => ({ character_id: i ? `TFT18_${n}` : "DA_18_Akali_AD", team_planner_code: p.codes[i] }));
const data = {
  planner: { TFTSet18: planner },
  sets: { 18: {
    champions: names.map((n, i) => ({ apiName: `TFT18_${n}`, name: n, cost: 1 + (i % 5), traits: i < 5 ? ["Bruiser", "Dragon"] : ["Mage"], icon: `ASSETS/Characters/TFT18_${n}/Skins/Base/Images/${n}.TFT_Set18.tex` })),
    traits: [{ apiName: "TFT18_Bruiser", name: "Bruiser", steps: [2, 4, 6] }, { apiName: "TFT18_Dragon", name: "Dragon", steps: [2, 3] }, { apiName: "TFT18_Mage", name: "Mage", steps: [2, 4] }],
  } },
  dd: {},
};
const dec = decodeTeam(CODE, data);
assert.equal(dec.status, "ok");
assert.equal(dec.units.length, 8);
assert.equal(dec.units[0].name, "Akali");                       // DA_18_Akali_AD -> Akali
assert.ok(dec.units[1].icons[0].endsWith("/assets/characters/tft18_karma/skins/base/images/karma.tft_set18.png"));
assert.equal(recognize(dec).name, "Bruiser / Dragon");
assert.equal(recognize(dec, [{ set: 18, name: "Test Comp", units: ["Akali","Karma","Leona","Ornn"] }]).name, "Test Comp");
assert.equal(recognize(dec, [{ set: 17, name: "Inny set", units: ["Akali","Karma","Leona"] }]).source, "traits"); // sety się nie mieszają

assert.equal(decodeTeam(CODE.replace("Set18", "Set19"), data).status, "nodata");
data.planner.TFTSet18 = planner.slice(1);
assert.equal(decodeTeam(CODE, data).status, "partial");
assert.equal(normKey("TFT18_Kai'Sa"), "kaisa");
console.log("OK – wszystkie testy przeszły");
