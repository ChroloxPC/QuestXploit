/*
 * QuestXploit v1.0 — Region & US State reference dataset for Quest Home inspector
 * Copyright (c) 2026 Chrolo (https://github.com/ChroloxPC) | MIT
 */
import type { RegionItem, UsStateItem } from "../shared/types";

export const REGIONS: RegionItem[] = [
  { code: "us", name: "United States" },
  { code: "ca", name: "Canada" },
  { code: "gb", name: "United Kingdom" },
  { code: "de", name: "Germany" },
  { code: "fr", name: "France" },
  { code: "jp", name: "Japan" },
  { code: "kr", name: "South Korea" },
  { code: "au", name: "Australia" },
  { code: "br", name: "Brazil" },
  { code: "mx", name: "Mexico" },
  { code: "in", name: "India" },
  { code: "sg", name: "Singapore" },
  { code: "nl", name: "Netherlands" },
  { code: "se", name: "Sweden" },
  { code: "no", name: "Norway" },
  { code: "fi", name: "Finland" },
  { code: "dk", name: "Denmark" },
  { code: "pl", name: "Poland" },
  { code: "es", name: "Spain" },
  { code: "it", name: "Italy" },
  { code: "pt", name: "Portugal" },
  { code: "tr", name: "Turkey" },
  { code: "sa", name: "Saudi Arabia" },
  { code: "ae", name: "United Arab Emirates" },
  { code: "eg", name: "Egypt" },
  { code: "id", name: "Indonesia" },
  { code: "th", name: "Thailand" },
  { code: "ph", name: "Philippines" },
  { code: "vn", name: "Vietnam" },
  { code: "my", name: "Malaysia" },
  { code: "tw", name: "Taiwan" },
  { code: "hk", name: "Hong Kong" },
  { code: "nz", name: "New Zealand" },
  { code: "ar", name: "Argentina" },
  { code: "cl", name: "Chile" },
  { code: "co", name: "Colombia" },
  { code: "za", name: "South Africa" },
  { code: "ch", name: "Switzerland" },
  { code: "at", name: "Austria" },
  { code: "be", name: "Belgium" },
  { code: "ie", name: "Ireland" },
  { code: "cz", name: "Czechia" },
  { code: "ro", name: "Romania" },
  { code: "ua", name: "Ukraine" }
];

export const US_STATES: UsStateItem[] = [
  { code: "CA", name: "California" },
  { code: "NY", name: "New York" },
  { code: "TX", name: "Texas" },
  { code: "FL", name: "Florida" },
  { code: "IL", name: "Illinois" },
  { code: "WA", name: "Washington" },
  { code: "GA", name: "Georgia" },
  { code: "VA", name: "Virginia" },
  { code: "CO", name: "Colorado" },
  { code: "NJ", name: "New Jersey" },
  { code: "PA", name: "Pennsylvania" },
  { code: "OH", name: "Ohio" },
  { code: "AZ", name: "Arizona" },
  { code: "NC", name: "North Carolina" },
  { code: "MI", name: "Michigan" }
];

export function flagAssetUrl(code: string): string {
  const base = document.documentElement.dataset?.qxExtensionUrl ?? "";
  return base ? `${base}assets/flags/${code.toLowerCase()}.svg` : "";
}
