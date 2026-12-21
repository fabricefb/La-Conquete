/* Initialisation du thème avant le premier rendu (évite le flash).
   Script externe pour permettre une CSP sans 'unsafe-inline'. */
(function () {
  try {
    var theme = localStorage.getItem('la-conquete-theme');
    if (theme !== 'light') theme = 'dark';
    document.documentElement.className = 'fr ' + theme;
  } catch (error) {
    document.documentElement.className = 'fr dark';
  }
})();
