import type { Drug, FactoryLink, Tier } from "@/lib/types";

export const site = (o: Partial<FactoryLink> & { tier: Tier; fei: string }): FactoryLink => ({
  name: `Factory ${o.fei}`, country: "IN", city: "Hyderabad", region: "Telangana", api_mfr: false,
  linkage_method: "SPL_DUNS_FEI", bsi_certified: o.tier === "bsi_certified", epa_violation_flag: o.tier === "epa_flagged",
  hotspot_id: o.tier === "hotspot_undisclosed" ? "patancheru_bollaram" : null, ...o,
});

export const drug = (o: Partial<Drug> & { ndc: string; best_tier: Tier }): Drug => ({
  generic_name: "amoxicillin", brand_or_product_name: null, labeler: `Labeler ${o.ndc}`, dosage_form: "CAPSULE",
  strength: "500 mg", is_antibiotic: true, pnec_ng_l: 250, te_code: "AB", anda: null,
  factories: [site({ fei: `f-${o.ndc}`, tier: o.best_tier })], ...o,
});
