#!/usr/bin/env node

// The first visible surface of the Project Builder: an inspectable catalog
// report generated from the same validated model the wizard and generator will
// consume. --json exists for tools; the default is deliberately human-readable.

import { loadCatalog, renderCatalogReport } from "./catalog.mjs";
import { renderSelectionReport, resolveSelection } from "./resolver.mjs";

try {
  const catalog = await loadCatalog();
  const valueAfter = (flag) => {
    const index = process.argv.indexOf(flag);
    return index >= 0 ? process.argv[index + 1] : undefined;
  };
  const selected = valueAfter("--select");
  const shellId = valueAfter("--shell") ?? "vite-ts";
  const selection = selected
    ? resolveSelection(catalog, {
        shellId,
        packagesFrom: process.argv.includes("--local") ? "clone" : "feed",
        featureIds: selected.split(",").map((id) => id.trim()).filter(Boolean),
      })
    : null;

  if (process.argv.includes("--json")) {
    console.log(JSON.stringify(selection ?? catalog, null, 2));
  } else if (selection) {
    console.log(renderSelectionReport(selection));
  } else {
    console.log(renderCatalogReport(catalog));
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
