const BUCKETS: [string, RegExp[]][] = [
  ["Auto Detailing", [
    /\bauto detail/i, /\bcar detail/i, /\bceramic coating/i, /\bpaint correction/i,
    /\bmobil(e)? detail/i, /\bvehicle detailing/i,
  ]],
  ["Plumbing", [/\bplumb/i, /\bdrain/i, /\bsewer/i, /\bwater heater/i]],
  ["HVAC", [/\bhvac\b/i, /\bheating/i, /\bair conditioning/i, /\bac repair/i, /\bfurnace/i]],
  ["Roofing", [/\broof/i, /\bgutter/i]],
  ["Landscaping", [/\blandscap/i, /\blawn/i, /\bturf/i, /\birrigation/i, /\btree service/i]],
  ["Solar", [/\bsolar\b/i, /\bphotovoltaic/i, /\bpv\b/i]],
  ["Electrical", [/\belectric/i, /\belectrician/i, /\bpanel upgrade/i, /\bwiring/i]],
  ["General Contractor", [/\bgeneral contractor/i, /\bremodel/i, /\brenovation/i, /\bconstruction/i, /\bbuilding contractor/i]],
  ["Pest Control", [/\bpest/i, /\btermite/i, /\bexterminat/i]],
  ["Cleaning", [/\bcleaning\b/i, /\bjanitorial/i, /\bmaid/i, /\bcarpet cleaning/i]],
  ["Med Spa", [/\bmed spa/i, /\baesthetic/i, /\bbotox/i, /\bfillers/i, /\blaser/i]],
  ["Dental", [/\bdentist/i, /\bdental/i]],
  ["Chiropractic", [/\bchiropract/i]],
  ["Legal", [/\blaw firm/i, /\battorney/i, /\blawyer/i]],
  ["Real Estate", [/\breal estate/i, /\brealtor/i, /\bbrokerage/i]],
  ["Insurance", [/\binsurance/i]],
  ["Marketing Agency", [/\bmarketing\b/i, /\bad agency/i, /\bseo\b/i, /\bppc\b/i]],
  ["Restaurant", [/\brestaurant/i, /\bcafe/i, /\bcoffee/i, /\bpizzeria/i]],
  ["Painting", [/\bpaint(er|ing)\b/i]],
  ["Flooring", [/\bfloor/i, /\bcarpet\b/i, /\btile\b/i, /\bhardwood/i]],
  ["Windows & Doors", [/\bwindow/i, /\bdoor\b/i, /\bglass\b/i]],
  ["Moving", [/\bmoving/i, /\bmover/i, /\brelocation/i]],
  ["Pool & Spa", [/\bpool/i, /\bspa\b/i, /\bhot tub/i]],
  ["Garage Door", [/\bgarage door/i]],
  ["Locksmith", [/\blocksmith/i]],
  ["Fencing", [/\bfenc(e|ing)\b/i]],
  ["Concrete", [/\bconcrete/i, /\bmasonry/i, /\bbrick/i]],
  ["Appliance Repair", [/\bappliance/i]],
  ["Plumbing Fixtures", [/\bfixture/i, /\bfaucet/i, /\btoilet/i, /\bsink\b/i]],
  ["Home Services", [/\bhome repair/i, /\bhandyman/i, /\bhome improvement/i, /\bhome maintenance/i]],
];

export function normalizeIndustry(raw: string | null | undefined): string {
  const s = (raw || "").toLowerCase().replace(/\s+/g, " ").trim();
  if (!s) return "Unknown";

  for (const [name, patterns] of BUCKETS) {
    for (const p of patterns) {
      if (p.test(s)) return name;
    }
  }

  if (/contractor/i.test(s)) return "General Contractor";
  if (/repair/i.test(s)) return "Home Services";
  if (/service/i.test(s)) return "Services";

  return "Other";
}
