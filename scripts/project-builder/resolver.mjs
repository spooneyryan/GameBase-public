// Pure selection resolution for the GameBase Project Builder.
//
// Nothing here reads files or knows about a UI. A browser, CLI, test, or future
// generator gives it the validated catalog plus user choices and receives the
// complete, stable consequence model.

export class SelectionError extends Error {
  constructor(message) {
    super(message);
    this.name = "SelectionError";
  }
}

const featureRef = (value) => value.startsWith("feature:") ? value.slice("feature:".length) : null;

function catalogOrder(items) {
  return new Map(items.map((item, index) => [item.id, index]));
}

function stableIds(ids, order) {
  return [...new Set(ids)].sort((left, right) => order.get(left) - order.get(right));
}

function resolveForShell(catalog, { shellId, featureIds, packagesFrom }) {
  const shell = catalog.shells.find((item) => item.id === shellId);
  if (!shell) throw new SelectionError("Unknown project shell " + shellId);
  const origin = catalog.packageOrigins.find((item) => item.id === packagesFrom);
  if (!origin) throw new SelectionError("Unknown package origin " + packagesFrom);

  const featuresById = new Map(catalog.features.map((feature) => [feature.id, feature]));
  const featureOrder = catalogOrder(catalog.features);
  const directIds = stableIds(featureIds, featureOrder);
  for (const id of directIds) {
    if (!featuresById.has(id)) throw new SelectionError("Unknown feature " + id);
  }

  const selected = new Set();
  const resolving = new Set();
  const selectedBy = new Map();
  const addReason = (id, reason) => {
    if (!selectedBy.has(id)) selectedBy.set(id, new Set());
    selectedBy.get(id).add(reason);
  };

  function include(id, reason) {
    if (reason) addReason(id, reason);
    if (selected.has(id)) return;
    if (resolving.has(id)) throw new SelectionError("Feature dependency cycle reached at " + id);
    resolving.add(id);
    const feature = featuresById.get(id);
    for (const required of feature.requires) {
      const dependency = featureRef(required);
      if (dependency) include(dependency, id);
    }
    resolving.delete(id);
    selected.add(id);
  }

  for (const id of directIds) include(id);

  const selectedFeatures = [...selected].map((id) => featuresById.get(id));
  const direct = new Set(directIds);
  const automaticFeatures = selectedFeatures
    .filter((feature) => !direct.has(feature.id))
    .map((feature) => ({
      id: feature.id,
      label: feature.label,
      requiredBy: stableIds([...(selectedBy.get(feature.id) ?? [])], featureOrder),
    }));

  const conflicts = [];
  for (const feature of selectedFeatures) {
    if (!feature.supportedShells.includes(shellId)) {
      conflicts.push({
        id: "unsupported-shell:" + feature.id,
        featureId: feature.id,
        message: feature.label + " does not have a verified " + shell.label + " recipe.",
      });
      continue;
    }
    const rejected = feature.incompatibleWith.filter((requirement) => shell.provides.includes(requirement));
    for (const requirement of rejected) {
      conflicts.push({
        id: "incompatible:" + feature.id + ":" + requirement,
        featureId: feature.id,
        message: feature.label + " is incompatible with " + requirement + ".",
      });
    }
  }

  const requirementIds = new Set();
  for (const feature of selectedFeatures) {
    for (const required of feature.requires) {
      if (!featureRef(required)) requirementIds.add(required);
    }
  }
  const requirements = catalog.requirements
    .filter((requirement) => requirementIds.has(requirement.id))
    .map((requirement) => ({
      ...requirement,
      status: shell.provides.includes(requirement.id)
        ? "provided-by-shell"
        : requirement.kind === "dependency"
          ? "add-to-project"
          : "required-on-machine",
    }));

  for (const requirement of requirements) {
    if (
      requirement.status === "required-on-machine" &&
      !["tool"].includes(requirement.kind)
    ) {
      conflicts.push({
        id: "unsatisfied:" + requirement.id,
        requirementId: requirement.id,
        message: shell.label + " does not satisfy " + requirement.label + ".",
      });
    }
  }

  const packageUses = new Map();
  const packageFloors = new Map();
  const newerVersion = (left, right) => {
    const parse = (value) => String(value).split(".").map((part) => Number.parseInt(part, 10) || 0);
    const [leftParts, rightParts] = [parse(left), parse(right)];
    for (let index = 0; index < 3; index += 1) {
      const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
      if (difference !== 0) return difference > 0 ? left : right;
    }
    return left;
  };
  for (const feature of selectedFeatures) {
    for (const selectedPackage of feature.packages) {
      const key = selectedPackage.id + "|" + selectedPackage.role;
      if (!packageUses.has(key)) packageUses.set(key, new Set());
      packageUses.get(key).add(feature.id);
      if (selectedPackage.minVersion) {
        // Several features may raise the floor; the highest demand wins.
        const current = packageFloors.get(key);
        packageFloors.set(key, current ? newerVersion(current, selectedPackage.minVersion) : selectedPackage.minVersion);
      }
    }
  }
  const packages = [];
  for (const pkg of catalog.packages) {
    for (const role of pkg.allowedInstallRoles) {
      const selectedFor = packageUses.get(pkg.id + "|" + role);
      if (!selectedFor) continue;
      const minVersion = packageFloors.get(pkg.id + "|" + role);
      packages.push({
        id: pkg.id,
        name: pkg.name,
        version: pkg.version,
        ecosystem: pkg.ecosystem,
        role,
        ...(minVersion ? { minVersion } : {}),
        selectedBy: stableIds([...selectedFor], featureOrder),
      });
    }
  }

  const externalDependencies = [];
  for (const requirement of requirements) {
    for (const dependency of requirement.npm ?? []) {
      if (externalDependencies.some((item) => item.name === dependency.name)) continue;
      externalDependencies.push({ ...dependency, role: "runtime", requiredBy: requirement.id });
    }
  }

  const caveatSources = new Map();
  const addCaveat = (id, source) => {
    const caveat = catalog.caveats.find((item) => item.id === id);
    if (caveat.when?.shell && caveat.when.shell !== shellId) return;
    if (caveat.when?.packagesFrom && caveat.when.packagesFrom !== origin.id) return;
    if (!caveatSources.has(id)) caveatSources.set(id, new Set());
    caveatSources.get(id).add(source);
  };
  for (const selectedPackage of packages) {
    const pkg = catalog.packages.find((item) => item.id === selectedPackage.id);
    for (const id of pkg.caveats) addCaveat(id, selectedPackage.id);
  }
  for (const feature of selectedFeatures) {
    for (const id of feature.caveats) addCaveat(id, feature.id);
  }

  const levelOrder = new Map([
    ["required", 0],
    ["important", 1],
    ["informational", 2],
  ]);
  const caveatOrder = catalogOrder(catalog.caveats);
  const caveats = [...caveatSources.entries()]
    .map(([id, sources]) => ({
      ...catalog.caveats.find((item) => item.id === id),
      selectedBy: [...sources].sort(),
    }))
    .sort((left, right) =>
      levelOrder.get(left.level) - levelOrder.get(right.level) ||
      caveatOrder.get(left.id) - caveatOrder.get(right.id),
    );

  return {
    schemaVersion: 1,
    shell: {
      id: shell.id,
      label: shell.label,
      status: shell.status,
      automatic: false,
      reason: "Chosen explicitly.",
    },
    packagesFrom: { id: origin.id, label: origin.label },
    requestedFeatures: directIds.map((id) => ({
      id,
      label: featuresById.get(id).label,
    })),
    automaticFeatures,
    features: selectedFeatures.map((feature) => ({
      id: feature.id,
      label: feature.label,
      direct: direct.has(feature.id),
    })),
    packages,
    externalDependencies,
    requirements,
    caveats,
    recipes: selectedFeatures.map((feature) => ({ featureId: feature.id, ...feature.recipe })),
    demos: directIds.map((id) => ({ featureId: id, ...featuresById.get(id).demo })),
    conflicts,
    canGenerate: conflicts.length === 0,
  };
}

function automaticReason(catalog, selection) {
  if (selection.shell.id === "plain-esm") {
    return "Every selected module runs directly in the browser, so no bundler is necessary.";
  }
  const plainOnly = catalog.features.filter((feature) =>
    selection.features.some((selected) => selected.id === feature.id) &&
    !feature.supportedShells.includes("plain-esm"),
  );
  const labels = plainOnly.map((feature) => feature.label);
  if (labels.length === 0) return "This is the least-complex build compatible with the selected modules.";
  const subject = labels.length === 1 ? labels[0] : labels.slice(0, 2).join(" and ") + (labels.length > 2 ? ` plus ${labels.length - 2} more` : "");
  return subject + (labels.length === 1 ? " requires" : " require") + " TypeScript, a bundler, or a host process, so Vite was added automatically.";
}

/** Pick the least-complex shell that satisfies the complete feature graph. */
export function resolveSelection(catalog, { shellId = "auto", featureIds = [], packagesFrom = "feed" } = {}) {
  if (shellId !== "auto") return resolveForShell(catalog, { shellId, featureIds, packagesFrom });

  const candidates = [...catalog.shells].sort((left, right) =>
    (left.automaticPriority ?? 100) - (right.automaticPriority ?? 100),
  );
  const attempts = candidates.map((shell) => resolveForShell(catalog, { shellId: shell.id, featureIds, packagesFrom }));
  const selection = attempts.find((attempt) => attempt.canGenerate) ?? attempts[0];
  selection.shell.automatic = true;
  selection.shell.reason = automaticReason(catalog, selection);
  return selection;
}

export function renderSelectionReport(selection) {
  const lines = [
    "GameBase Project Builder selection",
    "Build: " + selection.shell.label + " (" + selection.shell.id + ")" + (selection.shell.automatic ? " — automatic" : ""),
    "Why: " + selection.shell.reason,
    "Packages from: " + selection.packagesFrom.label + " (" + selection.packagesFrom.id + ")",
    "Can generate: " + (selection.canGenerate ? "yes" : "no"),
    "",
    "Requested",
  ];

  if (selection.requestedFeatures.length === 0) {
    lines.push("- none");
  } else {
    for (const feature of selection.requestedFeatures) lines.push("- " + feature.id + " — " + feature.label);
  }

  lines.push("", "Added automatically");
  if (selection.automaticFeatures.length === 0) {
    lines.push("- none");
  } else {
    for (const feature of selection.automaticFeatures) {
      lines.push("- " + feature.id + " — required by " + feature.requiredBy.join(", "));
    }
  }

  lines.push("", "GameBase packages");
  if (selection.packages.length === 0) {
    lines.push("- none");
  } else {
    for (const pkg of selection.packages) {
      lines.push("- " + pkg.name + " " + pkg.version + " [" + pkg.role + "] — " + pkg.selectedBy.join(", "));
    }
  }

  if (selection.externalDependencies.length > 0) {
    lines.push("", "External dependencies");
    for (const dependency of selection.externalDependencies) {
      lines.push("- " + dependency.name + " " + dependency.range + " [" + dependency.role + "]");
    }
  }

  lines.push("", "Requirements");
  if (selection.requirements.length === 0) {
    lines.push("- none");
  } else {
    for (const requirement of selection.requirements) {
      lines.push("- " + requirement.label + " [" + requirement.status + "]");
    }
  }

  lines.push("", "Caveats");
  if (selection.caveats.length === 0) {
    lines.push("- none");
  } else {
    for (const caveat of selection.caveats) {
      lines.push("- [" + caveat.level + "/" + caveat.kind + "] " + caveat.text);
    }
  }

  lines.push("", "Generated demos");
  if (selection.demos.length === 0) {
    lines.push("- none");
  } else {
    for (const item of selection.demos) lines.push("- demos/" + item.id + " — " + item.featureId);
  }

  if (selection.conflicts.length > 0) {
    lines.push("", "Conflicts");
    for (const conflict of selection.conflicts) lines.push("- " + conflict.message);
  }

  return lines.join("\n");
}
