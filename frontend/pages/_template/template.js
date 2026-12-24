/* Page-only behaviour. Shared helpers: ../../shared/js/wethaq.js */
(function () {
  "use strict";
  var DICT = {
    en: { "page.title": "Page title" },
    ar: { "page.title": "عنوان الصفحة" }
  };
  var lang = window.Wethaq.i18n.current();
  window.Wethaq.i18n.apply(lang, DICT[lang]);
})();
