import * as fs from "fs";
import * as path from "path";

interface TerritoryRule {
  name: string;
  zip_prefixes: string[];
  cities: string[];
}

interface ZipGroup {
  name: string;
  prefix: string;
}

interface TerritoryRules {
  city_groups: Record<string, string[]>;
  territories: TerritoryRule[];
  zip_groups: ZipGroup[];
}

interface LabelResult {
  territory: string;
  city_group: string;
  zip_group: string;
  county: string;
  state: string;
  label_source: string;
  label_confidence: number;
}

function normalizeZip(z: string): string {
  z = (z || "").trim();
  if (z.length >= 5 && /^\d{5}/.test(z)) return z.slice(0, 5);
  return "";
}

function normalizeCity(c: string): string {
  return (c || "").trim().toLowerCase();
}

let rulesCache: TerritoryRules | null = null;

function loadRules(): TerritoryRules {
  if (rulesCache) return rulesCache;
  const rulesPath = path.join(process.cwd(), "data", "territory_rules.json");
  if (fs.existsSync(rulesPath)) {
    rulesCache = JSON.parse(fs.readFileSync(rulesPath, "utf-8"));
    return rulesCache!;
  }
  return { city_groups: {}, territories: [], zip_groups: [] };
}

export function labelLead(city: string, zipCode: string, state: string = ""): LabelResult {
  const rules = loadRules();
  const zip5 = normalizeZip(zipCode);
  const cityL = normalizeCity(city);

  const result: LabelResult = {
    territory: "",
    city_group: "",
    zip_group: "",
    county: "",
    state: state || "",
    label_source: "",
    label_confidence: 0,
  };

  for (const zg of rules.zip_groups) {
    if (zg.prefix && zip5.startsWith(zg.prefix)) {
      result.zip_group = zg.name;
      result.label_source = result.label_source || "rules";
      result.label_confidence = Math.max(result.label_confidence, 0.65);
    }
  }

  for (const [groupName, cities] of Object.entries(rules.city_groups)) {
    if (cityL && cities.map(c => c.toLowerCase()).includes(cityL)) {
      result.city_group = groupName;
      result.label_source = result.label_source || "rules";
      result.label_confidence = Math.max(result.label_confidence, 0.75);
      break;
    }
  }

  for (const t of rules.territories) {
    const zlist = t.zip_prefixes.map(z => normalizeZip(z));
    const clist = t.cities.map(c => c.toLowerCase());

    if (zip5 && zlist.includes(zip5)) {
      result.territory = t.name;
      result.label_source = result.label_source || "rules";
      result.label_confidence = Math.max(result.label_confidence, 0.85);
      break;
    }
    if (cityL && clist.includes(cityL)) {
      result.territory = t.name;
      result.label_source = result.label_source || "rules";
      result.label_confidence = Math.max(result.label_confidence, 0.80);
      break;
    }
  }

  if (zip5.startsWith("92")) {
    result.state = result.state || "CA";
    result.county = result.county || "San Diego";
  }

  return result;
}

export function applyLabels(lead: Record<string, any>): Record<string, any> {
  const labels = labelLead(
    lead.city || "",
    lead.zip || "",
    lead.state || "",
  );

  return {
    ...lead,
    county: lead.county || labels.county,
    state: lead.state || labels.state,
    territory: lead.territory || labels.territory,
    city_group: lead.city_group || labels.city_group,
    zip_group: lead.zip_group || labels.zip_group,
    label_source: labels.label_source || lead.label_source || "",
    label_confidence: labels.label_confidence || lead.label_confidence || 0,
  };
}
