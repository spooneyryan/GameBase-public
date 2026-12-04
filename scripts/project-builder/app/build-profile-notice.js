/** Describe only transitions that cross the builder's Vite boundary. */
export function buildProfileNotice(previousShell, nextShell) {
  if (!previousShell || !nextShell || previousShell.id === nextShell.id) return null;

  if (nextShell.id === "vite-ts") {
    return {
      title: "Vite is now required",
      message: `Your feature choices switched the project from ${previousShell.label} to ${nextShell.label}.`,
    };
  }

  if (previousShell.id === "vite-ts") {
    return {
      title: "Vite is no longer needed",
      message: `Your feature choices switched the project from ${previousShell.label} to ${nextShell.label}.`,
    };
  }

  return null;
}
