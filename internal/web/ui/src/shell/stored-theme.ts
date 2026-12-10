// Shell, run as a classic script from the page's head: it applies the stored
// theme before the first paint, which app.js, a module, runs after. Without
// imports to stay a script, so it repeats theme.ts's rule: the stored value
// is untrusted, only an exact known theme counts.
// A browser may refuse the page its storage: then the system's theme.
const storedTheme = ((): string | null => {
  try {
    return localStorage.getItem("graefik-theme");
  } catch {
    return null;
  }
})();
document.documentElement.setAttribute("data-theme", storedTheme === "light" || storedTheme === "dark" ? storedTheme : "system");
