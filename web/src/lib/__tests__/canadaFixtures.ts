import type { CanadaDrugRecord, CanadaIngredient } from "../canada/types";
import type { Pnec } from "../types";

export const ingredient = (name: string, strength: string, unit: string, per = "", pnec_key: string | null = name.toLowerCase().split(" (")[0]!): CanadaIngredient => ({
  name, strength, strength_unit: unit, dosage_value: "", dosage_unit: per, pnec_key,
});

export const din = (o: Partial<CanadaDrugRecord> & { din: string }): CanadaDrugRecord => {
  const ingredients = o.ingredients ?? [ingredient("CEFTRIAXONE (CEFTRIAXONE SODIUM)", "1", "G", "VIAL")];
  return {
    drug_code: 1, brand_name: `BRAND ${o.din}`, din_owner: "SANDOZ CANADA INCORPORATED", din_owner_city: "SAINT-HUBERT", din_owner_province: "QUEBEC", din_owner_country: "CANADA",
    atc_code: "J01DD04", atc_name: o.ingredients ? null : "CEFTRIAXONE", schedule: "Prescription", dosage_form: "POWDER FOR SOLUTION", route: "INTRAVENOUS", ingredients,
    pnec_keys: ingredients.flatMap((i) => i.pnec_key ?? []), is_systemic_j01: true, critical_vulnerable: false, critical_vulnerable_note: null,
    site_link_status: "not_public_in_canada", dpd_url: "https://health-products.canada.ca/dpd-bdpp/info?lang=eng&code=1", ...o,
  };
};

export const DRUGS: CanadaDrugRecord[] = [
  din({ din: "02292270", drug_code: 77763, brand_name: "CEFTRIAXONE SODIUM FOR INJECTION BP", critical_vulnerable: true, dpd_url: "https://health-products.canada.ca/dpd-bdpp/info?lang=eng&code=77763" }),
  din({ din: "02250276", brand_name: "CEFTRIAXONE FOR INJECTION", din_owner: "APOTEX INC", ingredients: [ingredient("CEFTRIAXONE (CEFTRIAXONE SODIUM)", "2", "G", "VIAL")] }),
  din({
    din: "02238830", brand_name: "CLAVULIN 400", din_owner: "GLAXOSMITHKLINE INC", dosage_form: "POWDER FOR SUSPENSION", route: "ORAL", atc_code: "J01CR02",
    ingredients: [
      { ...ingredient("AMOXICILLIN (AMOXICILLIN TRIHYDRATE)", "400", "MG", "ML"), dosage_value: "5" },
      { ...ingredient("CLAVULANIC ACID (CLAVULANATE POTASSIUM)", "57", "MG", "ML", null), dosage_value: "5" },
    ],
  }),
  din({ din: "00406716", brand_name: "NOVAMOXIN", din_owner: "TEVA CANADA LIMITED", dosage_form: "CAPSULE", route: "ORAL", ingredients: [ingredient("AMOXICILLIN (AMOXICILLIN TRIHYDRATE)", "500", "MG")] }),
  din({
    din: "02402084", brand_name: "PIPERACILLIN AND TAZOBACTAM FOR INJECTION", din_owner: "STERIMAX INC", critical_vulnerable: true,
    ingredients: [ingredient("PIPERACILLIN (PIPERACILLIN SODIUM)", "4", "G", "VIAL"), ingredient("TAZOBACTAM (TAZOBACTAM SODIUM)", "0.5", "G", "VIAL", null)],
  }),
  din({ din: "00545066", brand_name: "METRONIDAZOLE", din_owner: "AA PHARMA INC", dosage_form: "TABLET", route: "ORAL", ingredients: [ingredient("METRONIDAZOLE", "250", "MG")] }),
  din({ din: "00015547", brand_name: "OLD PRODUCT", din_owner: "AA PHARMA INC", dosage_form: "OINTMENT", route: "TOPICAL", is_systemic_j01: false, atc_code: "D06AX", ingredients: [ingredient("FUSIDATE SODIUM", "2", "%", "", null)] }),
];

const pnec = (generic_name: string, res: number | null, eco: number | null, mic: number | null, env: number | null) =>
  ({ generic_name, who_pnec_res_ng_l: res, who_pnec_eco_ng_l: eco, pnec_mic_ng_l: mic, pnec_env_ng_l: env, lowest_pnec_ng_l: mic }) as Pnec;
export const PNECS: Pnec[] = [pnec("ceftriaxone", 30, null, 30, 110), pnec("amoxicillin", 250, 570, 250, 570), pnec("piperacillin", 500, 3200, 500, 3200), pnec("metronidazole", 125, null, 125, 250000)];
