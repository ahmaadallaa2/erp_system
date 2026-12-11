/*
 * Shared helpers. Classic script (no modules). Exposes window.Wethaq.
 *   Wethaq.i18n.current()          -> "en" | "ar"
 *   Wethaq.i18n.save(lang)
 *   Wethaq.i18n.apply(lang, dict)  -> sets <html lang/dir>, fills [data-i18n*] nodes
 *   Wethaq.api.login({email, password}) -> Promise<{access, refresh, user}>
 *   Wethaq.session.save(data, remember) / .clear()
 * Set window.WETHAQ_API_BASE before this file to use another server.
 */
(function () {
  "use strict";

  var W = (window.Wethaq = window.Wethaq || {});
  var LANG_KEY = "wethaq.lang";

  W.i18n = {
    current: function () {
      try {
        var v = localStorage.getItem(LANG_KEY);
        if (v === "en" || v === "ar") return v;
      } catch (e) {}
      return "ar";
    },
    save: function (lang) {
      try { localStorage.setItem(LANG_KEY, lang); } catch (e) {}
    },
    apply: function (lang, dict) {
      var root = document.documentElement;
      root.lang = lang;
      root.dir = lang === "ar" ? "rtl" : "ltr";
      var pick = function (k) { return dict[k] !== undefined ? dict[k] : k; };
      document.querySelectorAll("[data-i18n]").forEach(function (n) {
        n.textContent = pick(n.getAttribute("data-i18n"));
      });
      document.querySelectorAll("[data-i18n-placeholder]").forEach(function (n) {
        n.setAttribute("placeholder", pick(n.getAttribute("data-i18n-placeholder")));
      });
      document.querySelectorAll("[data-i18n-aria-label]").forEach(function (n) {
        n.setAttribute("aria-label", pick(n.getAttribute("data-i18n-aria-label")));
      });
    },
  };

  var BASE = window.WETHAQ_API_BASE || "http://localhost:9000/api";

  W.api = {
    base: BASE,
    login: function (c) {
      return fetch(BASE + "/auth/login/", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ email: c.email, password: c.password }),
      }).then(
        function (res) {
          return res.json().catch(function () { return {}; }).then(function (body) {
            if (!res.ok) {
              var err = new Error("login_failed");
              err.status = res.status;
              throw err;
            }
            return body;
          });
        },
        function () {
          var e = new Error("network");
          e.status = 0;
          throw e;
        }
      );
    },
  };

  /* Tokens go to localStorage when "remember me" is on, else sessionStorage. */
  W.session = {
    save: function (data, remember) {
      var store = remember ? localStorage : sessionStorage;
      try {
        localStorage.removeItem("wethaq.auth");
        sessionStorage.removeItem("wethaq.auth");
        store.setItem("wethaq.auth", JSON.stringify({ access: data.access, refresh: data.refresh, user: data.user }));
      } catch (e) {}
    },
    /* Returns { access, refresh, user } or null when nobody is signed in. */
    get: function () {
      try {
        var raw = localStorage.getItem("wethaq.auth") || sessionStorage.getItem("wethaq.auth");
        return raw ? JSON.parse(raw) : null;
      } catch (e) {
        return null;
      }
    },
    clear: function () {
      try {
        localStorage.removeItem("wethaq.auth");
        sessionStorage.removeItem("wethaq.auth");
      } catch (e) {}
    },
  };
})();
