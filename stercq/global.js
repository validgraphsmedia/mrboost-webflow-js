// ==========================================================
// STERCQ — global.js
// Stack: GSAP (+ ScrollTrigger, CustomEase, SplitText), Lenis, Barba.
// Draggable en matter-js laden we zelf, alleen op pagina's die ze nodig hebben.
// Doel: licht, snel, smooth — Lenis bijna native, korte Barba-transities
// ==========================================================

if ("scrollRestoration" in history) {
  history.scrollRestoration = "manual";
}

gsap.registerPlugin(ScrollTrigger, CustomEase);
// ScrollTrigger zet scrollRestoration bij elke refresh terug op wat hij onthouden heeft ("auto"). Dan sprong bij terug
// of vooruit de oude pagina eerst naar de scrollplek van de volgende, midden in zijn uitgang.
ScrollTrigger.clearScrollMemory("manual");
if (window.Draggable) gsap.registerPlugin(Draggable);

// SplitText is nodig voor data-tr="lines|chars" — laat een ontbrekende plugin global.js niet breken
if (window.SplitText) gsap.registerPlugin(SplitText);

// Tijdens het splitsen haalt SplitText de tekst even weg en meet dan. De pagina is op dat moment korter, en Safari zet
// de scroll meteen terug als je onderaan staat: de Durfladder (begint onderaan) zakte daardoor na een paar seconden in
// stappen weg. Dus houdt de pagina in het laatste stuk zijn hoogte vast tot de tekst weer terug is.
function keepPageHeight(run) {
  const body = document.body;
  const root = document.documentElement;
  if (!body || body._keepHeight || root.scrollHeight - window.scrollY - window.innerHeight > window.innerHeight) return run();
  const before = body.style.minHeight;
  body._keepHeight = true;
  body.style.minHeight = `${body.offsetHeight}px`;
  try { return run(); } finally {
    body.style.minHeight = before;
    body._keepHeight = false;
  }
}
if (window.SplitText) ["split", "revert"].forEach((name) => {
  const original = SplitText.prototype[name];
  if (original) SplitText.prototype[name] = function (...args) { return keepPageHeight(() => original.apply(this, args)); };
});

// ==========================================================
// GLOBAL STATE
// ==========================================================

let lenis = null;

const rmMQ = window.matchMedia("(prefers-reduced-motion: reduce)");
let reducedMotion = rmMQ.matches;
rmMQ.addEventListener?.("change", (e) => (reducedMotion = e.matches));

CustomEase.create("osmo", "0.625, 0.05, 0, 1");
gsap.defaults({ ease: "osmo", duration: 0.6 });

// ==========================================================
// LENIS SCROLL
// Hoge lerp = korte nasleep, voelt bijna native (Bodak draait op 0.2).
// Touch blijft native scroll.
// ==========================================================

function initLenis() {
  if (lenis) return;
  if (reducedMotion) return;

  lenis = new Lenis({
    lerp: 0.2,
    wheelMultiplier: 1,
    smoothWheel: true,
    syncTouch: false,
    stopInertiaOnNavigate: true,
  });

  lenis.on("scroll", ScrollTrigger.update);
  gsap.ticker.add((time) => lenis.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);
}

// Vooruitpinnen (anticipatePin). Met muis/trackpad scrolt Lenis in dezelfde frame als ScrollTrigger:
// dan is het niet nodig, en 1 zette de pin bij snel scrollen 100 tot 200px te vroeg vast (sprong).
// Op touch scrolt de browser zelf en loopt de pin een frame achter: daar een klein beetje (ongeveer één frame).
const fineMQ = window.matchMedia("(hover: hover) and (pointer: fine)");
const pinAhead = () => (lenis && fineMQ.matches ? 0 : 0.35);

function lockScroll() {
  lenis?.stop();
  document.documentElement.classList.add("is-scroll-locked");
}

function unlockScroll() {
  lenis?.start();
  document.documentElement.classList.remove("is-scroll-locked");
}

// Een pagina die je van onder naar boven leest (de Durfladder): begint onderaan, en alles komt van boven in beeld
const isUpPage = (c) => !!(c && c.querySelector && c.querySelector("[data-durf]"));
const isUpEl = (el) => isUpPage(el?.closest?.('[data-barba="container"]'));

function resetScroll(c) {
  const up = isUpPage(c);
  if (lenis) {
    // Lenis kent de hoogte van de nieuwe pagina nog niet: eerst opnieuw meten
    if (up) lenis.resize();
    lenis.scrollTo(up ? lenis.limit : 0, { immediate: true, force: true });
  } else window.scrollTo(0, up ? document.documentElement.scrollHeight : 0);
}

// Terug/vooruit: weer op de plek waar je was. De scenes (pins) maken de pagina langer, dus die staan er eerst,
// dan pas de scroll. Wat de binnenkomst daarna in beeld vindt, komt op die plek binnen.
function restoreScroll(c, y) {
  initDarkScenes(c);
  initColorScenes(c);
  initStatePins(c);
  initCaseStories(c);
  initDurf(c);
  ScrollTrigger.refresh();
  lenis?.resize();
  const max = lenis ? lenis.limit : document.documentElement.scrollHeight - window.innerHeight;
  // y mag ook een functie zijn: dan pas meten als alles op zijn plek staat (zie hashTop)
  const to = Math.max(0, Math.min(typeof y === "function" ? y() : y, max));
  if (lenis) lenis.scrollTo(to, { immediate: true, force: true });
  else window.scrollTo(0, to);
  ScrollTrigger.update();
}

// Een link met een anker (het menu: "Diensten" is /#diensten): het blok met die ID op de pagina.
// Hash zonder zo'n blok (of "#cookies"): null, dan gebeurt er niets bijzonders.
function hashTarget(c, hash) {
  const raw = String(hash || "").replace(/^#/, "");
  if (!raw || !c?.querySelector) return null;
  let id = raw;
  try { id = decodeURIComponent(raw); } catch (e) { /* dan zoals hij er staat */ }
  return c.querySelector(`[id="${CSS.escape(id)}"]`);
}
// Net onder de menubalk, anders valt de kop van het blok erachter. De ondergrens is voor als de balk
// tijdens een paginawissel even niet te meten is.
function hashTop(el) {
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const bar = Math.max(headerBottomPx(), 4.5 * rem);
  return Math.max(0, Math.round(el.getBoundingClientRect().top + window.scrollY - bar - 1.5 * rem));
}

// ==========================================================
// VOLGENDE CASE — het kleine kaartje ("Naar volgende case") maakt zich los van de pagina en groeit door naar de
// plek van de grote kaart. Terwijl de oude case weggaat en de nieuwe binnenkomt, landt hij als de nieuwe
// hero-kaart (zelfde sjabloon, dus dezelfde plek). [data-case-morph] op een link en [data-case-morph-target]
// op het doel werken ook. Met "minder beweging": een gewone wissel.
// ==========================================================
// De grote kaart in het paneel "Volgende case" (.case_next) doet iets anders: zie startCaseCover.
const MORPH_FROM = ".case_next_mini, .case_next, [data-case-morph]";
const MORPH_TO = "[data-case-morph-target], .case_card.is--hero";
let caseMorph = null;

// Hoe schuin iets op het scherm staat: zijn eigen draai plus die van alles eromheen (de kaart in
// "Volgende case" staat zelf recht, de link eromheen is gedraaid)
function screenRotation(el) {
  let deg = 0;
  for (let e = el; e && e !== document.body; e = e.parentElement) {
    const cs = getComputedStyle(e);
    if (cs.transform && cs.transform !== "none") {
      const m = new DOMMatrix(cs.transform);
      deg += (Math.atan2(m.b, m.a) * 180) / Math.PI;
    }
    if (cs.rotate && cs.rotate !== "none") deg += parseFloat(cs.rotate) || 0;
  }
  return deg;
}

function morphBox(el, dy = 0) {
  const r = el.getBoundingClientRect();
  const w = el.offsetWidth, h = el.offsetHeight;
  return {
    x: r.left + r.width / 2 - w / 2,
    y: r.top + r.height / 2 - h / 2 + dy,
    width: w,
    height: h,
    rotation: screenRotation(el),
    borderRadius: getComputedStyle(el).borderRadius,
  };
}

function startCaseMorph(trigger, old) {
  caseMorph?.clone.remove();
  caseMorph = null;
  if (reducedMotion || !trigger?.closest) return;
  const link = trigger.closest(MORPH_FROM);
  if (link?.matches(".case_next")) return startCaseCover(link);
  const card = link?.querySelector(".case_card") || link?.querySelector("img");
  const hero = old.querySelector(MORPH_TO);
  if (!card || !hero || !card.offsetWidth) return;
  const from = morphBox(card);
  if (from.y + from.height < 0 || from.y > vh()) return;
  const clone = card.cloneNode(true);
  clone.classList.add("case-morph");
  clone.removeAttribute("data-tr");
  clone.setAttribute("aria-hidden", "true");
  clone.querySelectorAll("[data-tr]").forEach((el) => el.removeAttribute("data-tr"));
  document.body.appendChild(clone);
  gsap.set(clone, { position: "fixed", left: 0, top: 0, margin: 0, zIndex: 150, pointerEvents: "none", transformOrigin: "50% 50%", ...from });
  // Het origineel verdwijnt meteen: wat vliegt is de kopie
  card.style.visibility = "hidden";
  // Doel: waar de grote kaart staat als de nieuwe pagina bovenaan begint (zelfde sjabloon)
  const to = morphBox(hero, window.scrollY);
  const tl = gsap.timeline();
  tl.to(clone, { scale: 1.06, rotation: from.rotation - 4, duration: 0.18, ease: "power2.out" })
    .to(clone, { ...to, scale: 1, duration: 0.95, ease: "expo.inOut" }, 0.08);
  caseMorph = { clone, tl, target: null };
}

// De grote kaart "Volgende case": de paarse kaart trekt recht en groeit tot hij het hele scherm vult (de inhoud
// vervaagt meteen). Daarachter wisselt de pagina; daarna trekt het paarse vlak zich naar boven terug en komt de
// nieuwe case binnen. Eén rustige beweging in plaats van een foto die van vorm verandert.
const COVER_GROW = 0.75;
const COVER_OPEN = 0.7;
function startCaseCover(link) {
  if (!link.offsetWidth) return;
  const from = morphBox(link);
  if (from.y + from.height < 0 || from.y > vh()) return;
  const clone = link.cloneNode(true);
  clone.classList.add("case-morph", "case-cover");
  clone.removeAttribute("href");
  clone.removeAttribute("data-tr");
  clone.setAttribute("aria-hidden", "true");
  clone.querySelectorAll("[data-tr]").forEach((el) => el.removeAttribute("data-tr"));
  document.body.appendChild(clone);
  // Boven de header (die is op paars toch niet te lezen); die staat er weer als het vlak weg is
  gsap.set(clone, { position: "fixed", left: 0, top: 0, margin: 0, zIndex: 1001, pointerEvents: "none", overflow: "hidden", transformOrigin: "50% 50%", ...from });
  link.style.visibility = "hidden";
  const tl = gsap.timeline();
  tl.to([...clone.children], { autoAlpha: 0, duration: 0.18, ease: "power1.out" }, 0)
    .to(clone, { x: 0, y: 0, width: window.innerWidth, height: window.innerHeight, rotation: 0, borderRadius: 0, duration: COVER_GROW, ease: "expo.inOut" }, 0.04);
  caseMorph = { clone, tl, target: null, cover: true };
}

// Wacht de leave hierop (het vlak moet het scherm dicht hebben voor de oude pagina verdwijnt)
// Niet met isActive(): die is nog onwaar zolang de beweging niet begonnen is, en dan sprong de kaart ineens op vol scherm.
// Het laatste stukje van de groei is op een paar pixels na stil: daar niet op wachten, anders blijft het scherm lang paars.
const COVER_SHUT = 0.86;
const caseCoverClosed = () => {
  const tl = caseMorph?.cover ? caseMorph.tl : null;
  const at = tl ? tl.duration() * COVER_SHUT : 0;
  return tl && tl.time() < at ? new Promise((resolve) => tl.call(resolve, null, at)) : null;
};

// Beginstand van de nieuwe pagina: de echte grote kaart wacht onzichtbaar tot de kopie erop landt
function prepareCaseMorph(c) {
  if (!caseMorph || caseMorph.cover) return;
  const target = c.querySelector(MORPH_TO);
  caseMorph.target = target;
  if (!target) return;
  target._entered = true;
  if (c._enter) c._enter.media = c._enter.media.filter((el) => el !== target && !el.contains(target));
  gsap.set(target, { autoAlpha: 0 });
}

function landCaseMorph() {
  const m = caseMorph;
  caseMorph = null;
  if (!m) return;
  if (m.cover) {
    m.tl.progress(1);
    gsap.fromTo(m.clone, { clipPath: "inset(0% 0% 0% 0%)" }, { clipPath: "inset(0% 0% 100% 0%)", duration: COVER_OPEN, ease: "power3.inOut", onComplete: () => m.clone.remove() });
    return;
  }
  const t = m.target;
  const done = () => gsap.to(m.clone, { autoAlpha: 0, duration: 0.3, delay: 0.05, onComplete: () => m.clone.remove() });
  if (!t) {
    m.tl.kill();
    gsap.to(m.clone, { scale: 0, rotation: "+=20", duration: 0.35, ease: "back.in(1.6)", onComplete: () => m.clone.remove() });
    return;
  }
  // De echte plek opmeten en de vlucht daarheen afmaken (meestal ligt hij er al precies boven)
  const left = Math.max(0, m.tl.duration() - m.tl.time());
  m.tl.kill();
  gsap.to(m.clone, { ...morphBox(t), scale: 1, duration: Math.max(0.3, left), ease: left > 0.3 ? "expo.out" : "power3.out",
    onComplete: () => { gsap.set(t, { autoAlpha: 1 }); done(); } });
}

function cancelCaseMorph() {
  if (!caseMorph) return;
  caseMorph.tl.kill();
  caseMorph.clone.remove();
  if (caseMorph.target) gsap.set(caseMorph.target, { autoAlpha: 1 });
  caseMorph = null;
}

// Na een wissel: schermlezers horen de nieuwe pagina, en de focus begint bovenaan de nieuwe pagina
// (met de muis zie je daar niets van: :focus-visible gaat alleen aan na het toetsenbord)
let pageAnnouncer = null;
function announcePage(c) {
  if (!pageAnnouncer) {
    pageAnnouncer = document.createElement("div");
    pageAnnouncer.className = "sr-announcer";
    pageAnnouncer.setAttribute("aria-live", "polite");
    pageAnnouncer.setAttribute("aria-atomic", "true");
    document.body.appendChild(pageAnnouncer);
  }
  pageAnnouncer.textContent = document.title;
  // De eerste zichtbare h1 (een verborgen mobiele variant kan geen focus krijgen), anders de pagina zelf
  const target = [...(c?.querySelectorAll("h1") || [])].find((el) => el.getClientRects().length) || c;
  if (!target) return;
  const focus = (el) => {
    if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
    // focusVisible: false: geen focusrand (Safari liet hier een blauwe lijn zien)
    el.focus({ preventScroll: true, focusVisible: false });
    return document.activeElement === el;
  };
  // Een h1 die nog op zijn scroll-reveal wacht (terug midden op een pagina) is verborgen en pakt geen focus:
  // dan de pagina zelf
  if (!focus(target) && target !== c && c) focus(c);
}

// ==========================================================
// WEBFLOW REINIT
// Webflow koppelt IX2/forms aan data-wf-page — na een Barba-swap overnemen.
// ==========================================================

function reinitWebflow(nextHtml) {
  if (nextHtml) {
    const nextDoc = new DOMParser().parseFromString(nextHtml, "text/html");
    const pageId = nextDoc.documentElement.getAttribute("data-wf-page");
    if (pageId) document.documentElement.setAttribute("data-wf-page", pageId);
  }

  if (!window.Webflow) return;
  window.Webflow.destroy?.();
  window.Webflow.ready?.();
  window.Webflow.require?.("ix2")?.init();
  // Webflow zet de verzendknoppen weer uit tot er een spamcheck-token is: een token dat er al is er weer in
  document.querySelectorAll("form").forEach((form) => applyTurnstileToken(form));
}

function updateCurrentNav() {
  const path = window.location.pathname;
  document.querySelectorAll("a[href]").forEach((link) => {
    const href = link.getAttribute("href");
    // Een anker (/#diensten) is een plek op een pagina, niet de pagina waar je bent
    if (!href || href.startsWith("#") || link.hash || link.origin !== window.location.origin) return;
    const linkPath = new URL(link.href, window.location.origin).pathname;
    const isCurrent = linkPath === path;
    link.classList.toggle("w--current", isCurrent);
    if (isCurrent) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
}

// ==========================================================
// BOLD FULL SCREEN NAVIGATION
// Staat buiten de Barba-container → één keer initten, niet per pagina.
// data-navigation-status="not-active|active" op de nav-wrapper
// data-navigation-toggle="toggle|close" op de knoppen
// "leaving": je koos een pagina in het menu. Het vlak blijft als doek staan, de links gaan al weg;
// de nieuwe pagina wordt erachter klaargezet en komt binnen terwijl het vlak wegtrekt (zie initBarba).
// ==========================================================

const isNavigationOpen = () => document.querySelector("[data-navigation-status]")?.getAttribute("data-navigation-status") === "active";

function setNavigationStatus(isActive, { scroll = true } = {}) {
  const navStatusEl = document.querySelector("[data-navigation-status]");
  if (!navStatusEl) return;

  const target = isActive ? "active" : "not-active";
  if (navStatusEl.getAttribute("data-navigation-status") === target) return;

  navStatusEl.setAttribute("data-navigation-status", target);
  labelMenuButton(isActive);
  if (!scroll) return;
  if (isActive) lockScroll();
  else unlockScroll();
}

function closeNavigation() {
  setNavigationStatus(false);
}

// De menuknop (drie streepjes) vertelt een schermlezer wat hij doet en of het menu open is
function labelMenuButton(open) {
  document.querySelectorAll('[data-navigation-toggle="toggle"]').forEach((btn) => {
    btn.setAttribute("aria-label", open ? "Menu sluiten" : "Menu openen");
    btn.setAttribute("aria-expanded", open ? "true" : "false");
  });
}

// Namen voor links die alleen uit een logo bestaan, en een link om het menu over te slaan
function initAccessNames() {
  labelMenuButton(false);
  document.querySelectorAll("a:has(> .logo_stercq):not([aria-label])").forEach((a) => a.setAttribute("aria-label", "Stercq, naar home"));
  if (document.querySelector(".skip-link")) return;
  const skip = document.createElement("a");
  skip.className = "skip-link text_main";
  skip.href = "#inhoud";
  skip.textContent = "Naar de inhoud";
  skip.setAttribute("data-barba-prevent", "");
  skip.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const c = document.querySelector('[data-barba="container"]');
    if (!c) return;
    c.setAttribute("tabindex", "-1");
    c.focus({ preventScroll: true });
  });
  document.body.prepend(skip);
}

// Telefoon: de menubalk krijgt een rand zodra je van het begin van de pagina weg bent (CSS: html[data-scrolled])
let syncScrolled = () => {};
function initScrolledState() {
  let raf = 0;
  const sync = () => {
    raf = 0;
    // Tijdens een wissel staan er twee pagina's: pas daarna weer kijken (zie de aanroep na de wissel)
    if (document.documentElement.classList.contains("is-transitioning")) return;
    const y = window.scrollY;
    const up = isUpPage(document.querySelector('[data-barba="container"]'));
    const dist = up ? document.documentElement.scrollHeight - window.innerHeight - y : y;
    document.documentElement.toggleAttribute("data-scrolled", dist > 24);
  };
  window.addEventListener("scroll", () => { if (!raf) raf = requestAnimationFrame(sync); }, { passive: true });
  syncScrolled = sync;
  sync();
}

// Een link naar de pagina waar je al bent (het logo op home, "Werk" op Werk): Barba doet dan niets.
// Dan rustig terug naar het begin van de pagina (op de Durfladder is dat onderaan), en het menu dicht.
let sameLinkBound = false;
function initSamePageLinks() {
  if (sameLinkBound) return;
  sameLinkBound = true;
  document.addEventListener("click", (e) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest("a[href]");
    if (!a || a.target === "_blank" || a.hasAttribute("download")) return;
    // "#" (een knop als link, zoals de shuffle) en knoppen met een eigen taak: niet naar boven scrollen
    const raw = a.getAttribute("href").trim();
    if (!raw || raw.startsWith("#") || raw.startsWith("javascript:")) return;
    if (a.matches("[data-stacked-cards-control], [data-navigation-toggle], [role='button'], [data-no-scrolltop]")) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || url.pathname !== location.pathname || url.search !== location.search) return;
    const c = document.querySelector('[data-barba="container"]');
    // Een anker op deze pagina ("Diensten" in het menu, op home): er rustig naartoe
    const anchor = hashTarget(c, url.hash);
    if (url.hash && !anchor) return;
    e.preventDefault();
    if (anchor) {
      // Webflow scrolt zelf ook naar ankers, naar een andere hoogte: die klik niet doorgeven.
      // Het menu op mobiel sluit normaal op diezelfde klik, dus dat hier doen.
      e.stopPropagation();
      closeNavigation();
    }
    if (document.documentElement.classList.contains("is-transitioning")) return;
    const top = anchor ? hashTop(anchor) : isUpPage(c) ? (lenis ? lenis.limit : document.documentElement.scrollHeight) : 0;
    if (Math.abs(window.scrollY - top) < 2) { bounceHeaderDot(); return; }
    if (lenis) lenis.scrollTo(top, { duration: Math.min(1.6, 0.6 + Math.abs(window.scrollY - top) / 4000), easing: (t) => 1 - Math.pow(1 - t, 4), force: true });
    else window.scrollTo({ top, behavior: reducedMotion ? "auto" : "smooth" });
  }, true);   // vangfase: vóór de klik van Webflow
}

// De hoofdpagina's alvast ophalen als de browser niets te doen heeft: dan is ook de eerste tik op een
// telefoon (waar geen hover is om op te prefetchen) meteen raak
function prefetchMainPages() {
  if (!window.barba?.prefetch || navigator.connection?.saveData) return;
  const seen = new Set([location.pathname]);
  const links = [...document.querySelectorAll("[data-header] a[href], [data-navigation-status] a[href]")].filter((a) => {
    const u = new URL(a.href, location.href);
    if (u.origin !== location.origin || seen.has(u.pathname)) return false;
    seen.add(u.pathname);
    return true;
  });
  const next = () => { const a = links.shift(); if (!a) return; try { barba.prefetch(a.href); } catch (e) { /* niet erg */ } whenIdle(next); };
  setTimeout(() => whenIdle(next), 2500);
}

function initBoldFullScreenNavigation() {
  const navStatusEl = document.querySelector("[data-navigation-status]");
  if (!navStatusEl || navStatusEl._navInit) return;
  navStatusEl._navInit = true;

  // Altijd dicht starten, ook als hij in de Designer op "active" staat
  navStatusEl.setAttribute("data-navigation-status", "not-active");

  // Een link naar de pagina waar je al bent: geen transitie, dus het menu gewoon dicht.
  // In de capture-fase: Barba zet de url bij een echte navigatie al om voordat dit zou draaien.
  document.addEventListener("click", (e) => {
    const link = e.target.closest("[data-navigation-status] a[href]");
    if (link && new URL(link.href, location.href).pathname === location.pathname) closeNavigation();
  }, true);

  document.addEventListener("click", (e) => {
    const toggleBtn = e.target.closest("[data-navigation-toggle]");
    if (!toggleBtn) return;

    if (toggleBtn.getAttribute("data-navigation-toggle") === "close") {
      closeNavigation();
    } else {
      const isActive = navStatusEl.getAttribute("data-navigation-status") === "active";
      setNavigationStatus(!isActive);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeNavigation();
  });
}

// ==========================================================
// HEADER (desktop, vanaf 992) — één crème balk met twee standen: groot en compact
// Groot = zoals hij in Webflow staat. Compact = de balk trekt strak om de inhoud heen.
// - Automatisch: verder dan HDR_ENTER px van het begin van de pagina wordt hij compact, terug binnen
//   HDR_LEAVE px weer groot. Ertussen gebeurt niets, dus hij flippert niet. Het begin is boven,
//   op een up-pagina (Durfladder) onder.
// - Handmatig: klik op de lege balk. De JS maakt die balk als echte knop aan (.header_bar), dus hij
//   werkt ook met toetsenbord en schermlezer. De keuze blijft staan tot je terug bent bij het begin
//   of van pagina wisselt.
// - Maatvoering compact (measureHeaderBar): de knop heeft boven, onder en links evenveel lucht (P).
//   De links staan rechts in hetzelfde onzichtbare knopvak (P + de binnenmarge van de knop). Tussen
//   de groepen en het logo zit twee keer de ruimte tussen de links, aan beide kanten even veel.
// - Beweging: inklappen = de inhoud gaat eerst naar binnen en de randen volgen; uitklappen = de randen
//   gaan eerst naar buiten en de inhoud volgt. Zo steekt er nooit iets buiten de balk.
// - Alles via transforms op de drie wrappers en een clip-path op de balk: niets in de layout verschuift.
//   Het streepje zit in de linkwrapper en schuift dus vanzelf mee.
// - Hover op de compacte balk: hij ademt een klein stukje open (hint dat je erop kunt klikken).
// Hover op het logo: de letters golven. Bij een nieuwe pagina stuitert de punt.
// ==========================================================

let headerEl = null;
const HDR_ENTER = 80;
const HDR_LEAVE = 40;
// Zoveel rem gaat er compact boven en onder af
const HDR_INSET_Y = 0.5;
const HDR_BTN_SCALE = 0.8;
const HDR_LOGO_SCALE = 0.86;
// Zoveel rem ademt de compacte balk per kant open bij hover
const HDR_PEEK = 0.375;
const HDR_DUR = 0.75;
// De randen lopen zoveel achter op de inhoud (of andersom)
const HDR_LAG = 0.06;
CustomEase.create("hdr", "0.4, 0, 0, 1");
const hdrMQ = window.matchMedia("(min-width: 992px)");
const hdr = { desktop: false, parts: null, bar: null, geo: null, compact: false, manual: false, away: false, up: false, hover: false, tl: null };

// Hoe ver je van het begin van de pagina bent (op de Durfladder van onder geteld)
function headerDist() {
  const y = window.scrollY;
  if (!hdr.up) return y;
  const limit = lenis ? lenis.limit : document.documentElement.scrollHeight - window.innerHeight;
  return Math.max(0, limit - y);
}

// Doelen voor compact. Gemeten op subpixels in de groot-stand: de wrappers gaan heel even terug
// naar hun plek (zonder dat er een frame tussen zit) en daarna weer waar ze waren.
function measureHeaderBar() {
  if (!headerEl || !hdr.desktop || !hdr.parts) return;
  const { btnWrap, btn, logoWrap, logo, nav } = hdr.parts;
  const wraps = [btnWrap, logoWrap, nav].filter(Boolean);
  const was = wraps.map((w) => ({ x: gsap.getProperty(w, "x"), scale: gsap.getProperty(w, "scale") }));
  gsap.set(wraps, { x: 0, scale: 1 });
  const hr = headerEl.getBoundingClientRect();
  const W = hr.width;
  const H = hr.height;
  const box = (el) => { const r = el.getBoundingClientRect(); return { l: r.left - hr.left, r: r.right - hr.left, w: r.width, h: r.height }; };
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;

  const links = nav ? [...nav.children].filter((n) => !n.matches("[data-nav-indicator]") && n.offsetWidth).map(box) : [];
  const navX0 = links.length ? Math.min(...links.map((b) => b.l)) : W;
  const navX1 = links.length ? Math.max(...links.map((b) => b.r)) : W;
  const gap = (nav && parseFloat(getComputedStyle(nav).columnGap)) || rem;
  const b = btn ? box(btn) : { l: 0, r: 0, w: 0, h: 0 };
  const textWrap = btn?.querySelector(".button-052__text-wrap");
  const padX = (textWrap && parseFloat(getComputedStyle(textWrap).paddingRight)) || 0;
  const lg = logo ? box(logo) : { l: W / 2, r: W / 2, w: 0, h: 0 };
  const btnW = b.w, btnH = b.h, btnX = b.l;
  const logoW = lg.w, logoC = lg.l + lg.w / 2;
  // Schaalpunt: linkerrand van de knop, midden van het logo
  if (btnWrap && btn) gsap.set(btnWrap, { transformOrigin: `${b.l - box(btnWrap).l}px 50%` });
  if (logoWrap && logo) gsap.set(logoWrap, { transformOrigin: `${logoC - box(logoWrap).l}px 50%` });
  wraps.forEach((w, i) => gsap.set(w, was[i]));
  if (!W || !H) return;

  const y = HDR_INSET_Y * rem;
  // Evenveel lucht naast de knop als erboven en eronder
  const P = Math.max(0.375 * rem, (H - 2 * y - btnH * HDR_BTN_SCALE) / 2);
  const padR = P + padX * HDR_BTN_SCALE;
  const left = P + btnW * HDR_BTN_SCALE;
  const right = navX1 - navX0 + padR;
  const logoS = logoW * HDR_LOGO_SCALE;
  // Twee keer de linkafstand tussen groep en logo; past dat niet, dan wat minder
  const G = Math.max(0, Math.min(2 * gap, (W - left - logoS - right) / 2));
  const Wc = Math.min(W, left + G + logoS + G + right);
  const x = (W - Wc) / 2;

  hdr.geo = {
    x, y, peek: HDR_PEEK * rem,
    btn: x + P - btnX,
    logo: x + left + G + logoS / 2 - logoC,
    nav: x + Wc - padR - navX1,
  };
}

function headerTo(compact, { instant = false } = {}) {
  hdr.compact = compact;
  headerEl.setAttribute("data-header-state", compact ? "compact" : "groot");
  hdr.bar?.setAttribute("aria-pressed", compact ? "true" : "false");
  hdr.bar?.setAttribute("aria-label", compact ? "Menubalk groter maken" : "Menubalk kleiner maken");
  if (!hdr.geo) return;
  const { btnWrap, logoWrap, nav } = hdr.parts;
  const g = hdr.geo;
  const k = compact ? 1 : 0;
  const to = {
    x: { "--hdr-x": `${(g.x * k).toFixed(1)}px` },
    y: { "--hdr-y": `${(g.y * k).toFixed(1)}px` },
    btn: { x: g.btn * k, scale: 1 - (1 - HDR_BTN_SCALE) * k },
    logo: { x: g.logo * k, scale: 1 - (1 - HDR_LOGO_SCALE) * k },
    nav: { x: g.nav * k },
  };
  hdr.tl?.kill();
  hdr.tl = null;
  // Klap je hem in terwijl de muis erop staat, dan ademt hij meteen open
  const peek = compact && hdr.hover && !reducedMotion ? g.peek : 0;
  gsap.to(headerEl, { "--hdr-peek": `${peek}px`, duration: instant ? 0 : 0.35, ease: "power3.out", overwrite: "auto" });
  if (instant || reducedMotion) {
    gsap.set(headerEl, { ...to.x, ...to.y });
    if (btnWrap) gsap.set(btnWrap, to.btn);
    if (logoWrap) gsap.set(logoWrap, to.logo);
    if (nav) gsap.set(nav, to.nav);
    return;
  }
  // Inklappen: inhoud eerst, randen volgen. Uitklappen: randen eerst, inhoud volgt.
  const edges = compact ? HDR_LAG : 0;
  const inner = compact ? 0 : HDR_LAG;
  const tl = gsap.timeline({ defaults: { duration: HDR_DUR, ease: "hdr" } });
  tl.to(headerEl, to.x, edges)
    .to(headerEl, { ...to.y, duration: HDR_DUR * 0.8 }, edges + (compact ? 0.08 : 0));
  if (btnWrap) tl.to(btnWrap, to.btn, inner);
  if (nav) tl.to(nav, to.nav, inner);
  if (logoWrap) tl.to(logoWrap, to.logo, inner);
  hdr.tl = tl;
}

// Na het meten (fonts, resize): de huidige stand op de nieuwe maten. Loopt er een beweging, dan die opnieuw.
function refreshHeaderBar() {
  if (!headerEl || !hdr.desktop) return;
  const moving = !!hdr.tl?.isActive();
  measureHeaderBar();
  headerTo(hdr.compact, { instant: !moving });
}

let headerRaf = 0;
function updateHeaderState() {
  if (headerRaf || !hdr.desktop) return;
  headerRaf = requestAnimationFrame(() => {
    headerRaf = 0;
    // Tijdens een paginawissel springt de scroll; resetHeaderState regelt de stand voor de nieuwe pagina
    if (document.documentElement.classList.contains("is-transitioning")) return;
    const d = headerDist();
    if (hdr.manual) {
      if (d > HDR_LEAVE) hdr.away = true;
      else if (hdr.away) hdr.manual = false;
      if (hdr.manual) return;
    }
    if (!hdr.compact && d > HDR_ENTER) headerTo(true);
    else if (hdr.compact && d < HDR_LEAVE) headerTo(false);
  });
}

// Nieuwe pagina (begint bij zijn begin): handmatige keuze vervalt, rustig terug naar groot
function resetHeaderState(c) {
  hdr.up = isUpPage(c);
  hdr.manual = false;
  hdr.away = false;
  if (hdr.desktop && hdr.compact) headerTo(false);
}

// Logo: letters golven bij hover; de punt stuitert bij een nieuwe pagina
function headerLogos() {
  const wrap = headerEl?.querySelector(".logo_stercq, .header_logo_wrapper");
  const wm = wrap && wordmarkLetters(wrap);
  return wm ? [wm] : [];
}
function headerLogoUnits(wm) {
  const r = wm.svg.getBoundingClientRect();
  const vb = wm.svg.viewBox.baseVal;
  return vb && vb.width && r.width ? vb.width / r.width : 1;
}
function initHeaderLogo() {
  if (reducedMotion) return;
  const wave = () => headerLogos().forEach((wm) => {
    const u = headerLogoUnits(wm);
    wm.letters.forEach((l, i) => gsap.to(l, { keyframes: [
      { y: l._y0 - 5 * u, duration: 0.16, ease: "power2.out" },
      { y: l._y0, duration: 0.45, ease: "back.out(2)" },
    ], delay: i * 0.035, overwrite: "auto" }));
  });
  headerEl?.querySelector(".header_logo_wrapper a, .header_logo_wrapper")?.addEventListener("mouseenter", wave);
}
function bounceHeaderDot() {
  if (reducedMotion) return;
  headerLogos().forEach((wm) => {
    const dot = wm.letters[wm.letters.length - 1];
    const u = headerLogoUnits(wm);
    gsap.to(dot, { keyframes: [
      { y: dot._y0 - 12 * u, duration: 0.18, ease: "power2.out" },
      { y: dot._y0, duration: 0.6, ease: "bounce.out" },
    ], overwrite: "auto" });
  });
}

function initHeaderStates() {
  headerEl = [...document.querySelectorAll("[data-header]")].find((el) => el.querySelector(".header_nav_items_wrapper")) || null;
  if (!headerEl) return;
  const navWrap = headerEl.querySelector(".header_nav_items_wrapper");
  if (navWrap && !document.querySelector("[data-nav-indicator]")) {
    const indicator = document.createElement("span");
    indicator.className = "nav-indicator";
    indicator.setAttribute("data-nav-indicator", "");
    indicator.setAttribute("aria-hidden", "true");
    navWrap.appendChild(indicator);
  }
  // Hover op de menulinks: de tekst rolt naar een kopie eronder, net als in het mobiele menu (zie CSS)
  navWrap?.querySelectorAll(":scope > a").forEach(wrapRollText);
  const btnWrap = headerEl.querySelector(".header_btn_wrapper");
  hdr.parts = {
    btnWrap,
    btn: btnWrap ? [...btnWrap.children][0] || null : null,
    logoWrap: headerEl.querySelector(".header_logo_wrapper"),
    logo: headerEl.querySelector(".logo_stercq"),
    nav: navWrap,
  };

  // De balk zelf: een echte knop achter de inhoud. Zijn clip-path is ook zijn klikvlak.
  const bar = document.createElement("button");
  bar.type = "button";
  bar.className = "header_bar";
  headerEl.appendChild(bar);
  hdr.bar = bar;
  headerEl.setAttribute("data-header-bar", "");
  gsap.set(headerEl, { "--hdr-x": "0px", "--hdr-y": "0px", "--hdr-peek": "0px" });

  bar.addEventListener("click", () => {
    if (!hdr.desktop) return;
    hdr.manual = true;
    hdr.away = headerDist() > HDR_LEAVE;
    headerTo(!hdr.compact);
  });
  // De header zelf laat klikken door (CSS); alleen de balk en de inhoud vangen ze. Dus hover = op de balk.
  bar.addEventListener("pointerenter", (e) => {
    if (e.pointerType !== "mouse") return;
    hdr.hover = true;
    if (!hdr.desktop || !hdr.compact || reducedMotion || !hdr.geo) return;
    gsap.to(headerEl, { "--hdr-peek": `${hdr.geo.peek}px`, duration: 0.35, ease: "power3.out", overwrite: "auto" });
  });
  headerEl.addEventListener("pointerleave", (e) => {
    if (e.pointerType !== "mouse") return;
    hdr.hover = false;
    gsap.to(headerEl, { "--hdr-peek": "0px", duration: 0.35, ease: "power3.out", overwrite: "auto" });
  });

  hdr.up = isUpPage(document.querySelector('[data-barba="container"]'));
  let first = true;
  const sync = () => {
    hdr.desktop = hdrMQ.matches;
    if (!hdr.desktop) {
      hdr.tl?.kill();
      hdr.tl = null;
      hdr.compact = false;
      hdr.manual = false;
      headerEl.setAttribute("data-header-state", "groot");
      gsap.set([hdr.parts.btnWrap, hdr.parts.logoWrap, hdr.parts.nav].filter(Boolean), { clearProps: "transform,transformOrigin" });
      gsap.set(headerEl, { "--hdr-x": "0px", "--hdr-y": "0px", "--hdr-peek": "0px" });
      return;
    }
    measureHeaderBar();
    // Een up-pagina wordt bij de eerste load zo meteen onderaan gezet (resetScroll): die begint dus groot
    const d = first && hdr.up ? 0 : headerDist();
    first = false;
    headerTo(d > HDR_ENTER, { instant: true });
  };
  sync();
  hdrMQ.addEventListener?.("change", sync);
  window.addEventListener("scroll", updateHeaderState, { passive: true });
  let t;
  window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(refreshHeaderBar, 150); });
  initHeaderLogo();
}

// Ligt er bovenaan een donker of paars vlak achter de header? Dan "dark": de balk blijft staan.
// Een eigen data-header-theme op de container wint.
function detectHeaderTheme(c) {
  if (!headerEl) return "light";
  const band = headerEl.getBoundingClientRect();
  const luminance = (color) => {
    const m = color.match(/[\d.]+/g);
    if (!m || (m[3] !== undefined && Number(m[3]) < 0.5)) return null;
    const [r, g, b] = m.slice(0, 3).map((v) => {
      const x = v / 255;
      return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  for (const el of c.querySelectorAll(":scope > *, :scope > * > *")) {
    const r = el.getBoundingClientRect();
    if (r.bottom <= band.top || r.top >= band.bottom || r.right <= band.left || r.left >= band.right) continue;
    const l = luminance(getComputedStyle(el).backgroundColor);
    if (l !== null && l < 0.4) return "dark";
  }
  return "light";
}

// ==========================================================
// REVEAL — data-reveal (fade-up bij in beeld komen)
// data-reveal-delay="0.1" optioneel
// ==========================================================

function initReveal(scope = document) {
  const items = scope.querySelectorAll("[data-reveal]");
  if (!items.length) return;

  if (reducedMotion) {
    gsap.set(items, { autoAlpha: 1, y: 0 });
    return;
  }

  items.forEach((el) => {
    gsap.fromTo(
      el,
      { autoAlpha: 0, y: "2rem" },
      {
        autoAlpha: 1,
        y: 0,
        duration: 0.9,
        ease: "expo.out",
        delay: parseFloat(el.getAttribute("data-reveal-delay")) || 0,
        scrollTrigger: { trigger: el, start: "clamp(top 90%)", once: true },
      }
    );
  });
}

// ==========================================================
// MARQUEE — scroll-richting en scroll-snelheid
// data-marquee-scroll-direction-target op de wrapper
// ==========================================================

function initMarqueeScrollDirection(scope = document) {
  const marquees = [
    ...(scope.nodeType === 1 && scope.matches("[data-marquee-scroll-direction-target]") ? [scope] : []),
    ...scope.querySelectorAll("[data-marquee-scroll-direction-target]"),
  ].filter((marquee) => !marquee._marqueeScrollDirectionDestroy);
  if (!marquees.length) return;

  // In drie rondes: eerst alles meten, dan alles schrijven, dan pas animaties en triggers.
  // Per marquee meten-schrijven-meten liet de hele pagina een paar keer opnieuw layouten (de haper bij de wissel).
  const speedMultiplier = window.innerWidth < 479 ? 0.25 : window.innerWidth < 991 ? 0.5 : 1;
  const setups = marquees.map((marquee) => {
    const marqueeContent = marquee.querySelector("[data-marquee-collection-target]");
    const marqueeScroll = marquee.querySelector("[data-marquee-scroll-target]");
    if (!marqueeContent || !marqueeScroll) return null;
    const { marqueeSpeed: speed, marqueeDirection: direction, marqueeDuplicate: duplicate, marqueeScrollSpeed: scrollSpeed } = marquee.dataset;
    const marqueeSpeed = parseFloat(speed) * (marqueeContent.offsetWidth / Math.max(1, window.innerWidth)) * speedMultiplier;
    if (!Number.isFinite(marqueeSpeed) || marqueeSpeed <= 0) return null;
    return {
      marquee,
      marqueeContent,
      marqueeScroll,
      marqueeSpeed,
      marqueeDirectionAttr: direction === "right" ? 1 : -1,
      duplicateAmount: Math.max(0, parseInt(duplicate || 0, 10) || 0),
      scrollSpeedAttr: parseFloat(scrollSpeed) || 0,
    };
  }).filter(Boolean);

  setups.forEach((m) => {
    m.originalMarginLeft = m.marqueeScroll.style.marginLeft;
    m.originalWidth = m.marqueeScroll.style.width;
    m.originalScrollTransform = m.marqueeScroll.style.transform;
    m.originalStatus = m.marquee.getAttribute("data-marquee-status");
    m.clones = [];
    m.marqueeScroll.style.marginLeft = `${m.scrollSpeedAttr * -1}%`;
    m.marqueeScroll.style.width = `${(m.scrollSpeedAttr * 2) + 100}%`;
    if (m.duplicateAmount > 0) {
      const fragment = document.createDocumentFragment();
      for (let i = 0; i < m.duplicateAmount; i++) {
        const clone = m.marqueeContent.cloneNode(true);
        clone.setAttribute("data-marquee-generated-clone", "");
        clone.setAttribute("aria-hidden", "true");
        m.clones.push(clone);
        fragment.appendChild(clone);
      }
      m.marqueeScroll.appendChild(fragment);
    }
    m.marquee.setAttribute("data-marquee-status", "normal");
  });

  setups.forEach((m) => {
    const { marquee, marqueeScroll, marqueeSpeed, marqueeDirectionAttr, scrollSpeedAttr } = m;
    const marqueeItems = [...marquee.querySelectorAll("[data-marquee-collection-target]")];
    const originalTransforms = marqueeItems.map((item) => item.style.transform);
    const animation = gsap.to(marqueeItems, {
      xPercent: -100,
      repeat: -1,
      duration: marqueeSpeed,
      ease: "linear",
    }).totalProgress(0.5);

    gsap.set(marqueeItems, { xPercent: marqueeDirectionAttr === 1 ? 100 : -100 });
    animation.timeScale(marqueeDirectionAttr);
    animation.play();

    const directionTrigger = ScrollTrigger.create({
      trigger: marquee,
      start: "top bottom",
      end: "bottom top",
      onUpdate: (self) => {
        const isInverted = self.direction === 1;
        const currentDirection = isInverted ? -marqueeDirectionAttr : marqueeDirectionAttr;
        animation.timeScale(currentDirection);
        marquee.setAttribute("data-marquee-status", isInverted ? "normal" : "inverted");
      },
      // Buiten beeld stil: anders rekent elke marquee elke frame door
      onToggle: (self) => animation.paused(!self.isActive),
    });
    animation.paused(!directionTrigger.isActive);

    const timeline = gsap.timeline({
      scrollTrigger: {
        trigger: marquee,
        start: "0% 100%",
        end: "100% 0%",
        scrub: 0,
      },
    });

    const scrollStart = marqueeDirectionAttr === -1 ? scrollSpeedAttr : -scrollSpeedAttr;
    const scrollEnd = -scrollStart;
    timeline.fromTo(marqueeScroll, { x: `${scrollStart}vw` }, { x: `${scrollEnd}vw`, ease: "none" });

    marquee._marqueeScrollDirectionDestroy = () => {
      animation.kill();
      directionTrigger.kill();
      timeline.scrollTrigger?.kill();
      timeline.kill();
      marqueeItems.forEach((item, index) => { item.style.transform = originalTransforms[index]; });
      marqueeScroll.style.marginLeft = m.originalMarginLeft;
      marqueeScroll.style.width = m.originalWidth;
      marqueeScroll.style.transform = m.originalScrollTransform;
      m.clones.forEach((clone) => clone.remove());
      if (m.originalStatus == null) marquee.removeAttribute("data-marquee-status");
      else marquee.setAttribute("data-marquee-status", m.originalStatus);
      marquee._marqueeScrollDirectionDestroy = null;
    };
  });
}

function destroyMarqueeScrollDirection(scope = document) {
  const marquees = [
    ...(scope.nodeType === 1 && scope.matches("[data-marquee-scroll-direction-target]") ? [scope] : []),
    ...scope.querySelectorAll("[data-marquee-scroll-direction-target]"),
  ];
  marquees.forEach((marquee) => marquee._marqueeScrollDirectionDestroy?.());
}

// ==========================================================
// CSS-ANIMATIES BUITEN BEELD PAUZEREN
// De radial marquee draait oneindig in CSS; buiten beeld zetten we hem stil.
// ==========================================================

function initOffscreenPause(scope = document) {
  scope.querySelectorAll("[data-radial-cards-marquee-list]").forEach((el) => {
    if (el._offscreenPauseDestroy || !("IntersectionObserver" in window)) return;
    // Kijk naar de kaarten zelf, niet naar de lijst: die draaien op een straal van ~52em en staan dus ook in
    // beeld als de lijst (bovenaan de boog) dat niet meer is. Anders stond de boog stil boven de footer.
    const seen = new Set();
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => (entry.isIntersecting ? seen.add(entry.target) : seen.delete(entry.target)));
      el.style.animationPlayState = seen.size ? "" : "paused";
    });
    [...el.children].forEach((card) => io.observe(card));
    el._offscreenPauseDestroy = () => {
      io.disconnect();
      el.style.animationPlayState = "";
      el._offscreenPauseDestroy = null;
    };
  });
}

function destroyOffscreenPause(scope = document) {
  scope.querySelectorAll("[data-radial-cards-marquee-list]").forEach((el) => el._offscreenPauseDestroy?.());
}

// ==========================================================
// LOOPS (de gifjes): korte mp4's zonder geluid die alleen in beeld spelen.
// 1. Webflow Background Video: speelt zoals altijd, buiten beeld staat hij stil.
// 2. Een wrapper met data-loop-src="<mp4-link>" en een <img> erin (de stilstaande versie). Vlak voor hij
//    in beeld komt zet de JS er een <video> over; de foto blijft eronder tot de video echt speelt.
//    Leeg veld, "minder beweging" of databesparing: alleen de foto.
// ==========================================================

const LOOP_SELECTOR = ".w-background-video > video, [data-loop-src]";
const LOOP_AHEAD = "100% 0px";   // zo ver voor het scherm uit alvast laden
const LOOPS = new Set();
let loopNear = null, loopSeen = null;

// Nooit te veel video's tegelijk: Safari hapert als er een stuk of tien tegelijk decoderen (de boog bij de
// nieuwsbrief heeft er twaalf, de footer vijf). Alleen de grootst zichtbare spelen, de rest staat stil op
// zijn beeld. Draait de boog door, dan schuift het mee (elke 300 ms opnieuw kiezen, alleen als het nodig is).
const LOOP_MAX = () => (window.innerWidth < 768 ? 3 : 4);
let loopRankTimer = 0;

// Safari (en alles op een iPhone) hapert op de boog bij de nieuwsbrief: twaalf video's van ruim een seconde die elk
// los decoderen, steeds opnieuw beginnen en ondertussen ronddraaien. Daar draait de boog met stilstaande beelden
// (de poster uit Webflow). Op true zetten = ook in Safari weer bewegend.
const ARC_VIDEO_SAFARI = false;
const isWebKit = /^Apple/.test(navigator.vendor || "");
const isArcStill = (video) => !ARC_VIDEO_SAFARI && isWebKit && !!video.closest("[data-radial-cards-marquee-list]");
function makeArcStill(video) {
  if (video._still) return;
  video._still = true;
  video.pause();
  video.removeAttribute("autoplay");
  video.removeAttribute("src");
  video.querySelectorAll("source").forEach((s) => s.remove());
  video.load();   // geeft de decoder vrij; daarna toont de video zijn achtergrond: de poster
}
function loopRank() {
  const live = [...LOOPS].filter((l) => l.live());
  const max = LOOP_MAX();
  if (live.length <= max) {
    live.forEach((l) => l.grant(true));
    clearInterval(loopRankTimer);
    loopRankTimer = 0;
    return;
  }
  const vw = window.innerWidth, vh = window.innerHeight;
  const area = (el) => {
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
  };
  live.map((l) => [l, area(l.el)]).sort((a, b) => b[1] - a[1]).forEach(([l], i) => l.grant(i < max));
  if (!loopRankTimer) loopRankTimer = setInterval(loopRank, 300);
}

function loopObservers() {
  if (loopSeen) return;
  loopNear = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) e.target._loop?.load(); });
  }, { rootMargin: LOOP_AHEAD });
  loopSeen = new IntersectionObserver((entries) => {
    entries.forEach((e) => e.target._loop?.view(e.isIntersecting));
  });
  rmMQ.addEventListener?.("change", () => LOOPS.forEach((l) => l.sync()));
}

function initLoops(scope = document) {
  if (!("IntersectionObserver" in window)) return;
  const els = [
    ...(scope.nodeType === 1 && scope.matches(LOOP_SELECTOR) ? [scope] : []),
    ...scope.querySelectorAll(LOOP_SELECTOR),
  ];
  els.forEach((el) => {
    if (el._loop) return;
    if (el.tagName === "VIDEO" && isArcStill(el)) { makeArcStill(el); return; }
    const own = el.hasAttribute("data-loop-src");
    const src = own ? (el.getAttribute("data-loop-src") || "").trim() : "";
    if (own && !src) return;
    // Een HLS-link van Bunny Stream (playlist.m3u8): de mp4 ernaast. Welke maten er zijn hangt van het
    // bronbestand af, dus de grootste die bestaat (bij een fout de volgende)
    const tries = /\/playlist\.m3u8(\?.*)?$/i.test(src)
      ? ["720", "480", "360", "240"].map((q) => src.replace(/\/playlist\.m3u8(\?.*)?$/i, `/play_${q}p.mp4`))
      : [src];
    loopObservers();
    const saveData = !!navigator.connection?.saveData;
    let video = own ? null : el, inView = false, held = false;

    const onPlaying = () => el.classList.add("is--looping");
    const load = () => {
      if (video || reducedMotion || saveData) return;
      video = document.createElement("video");
      video.muted = true;
      video.defaultMuted = true;
      video.loop = true;
      video.playsInline = true;
      ["muted", "loop", "playsinline", "disablepictureinpicture", "disableremoteplayback"].forEach((a) => video.setAttribute(a, ""));
      video.setAttribute("aria-hidden", "true");
      video.tabIndex = -1;
      video.preload = "auto";
      video.addEventListener("playing", onPlaying);
      let t = 0;
      video.addEventListener("error", () => { if (++t < tries.length) { video.src = tries[t]; sync(); } });
      video.src = tries[0];
      el.appendChild(video);
      sync();
    };
    let granted = true;
    const sync = () => {
      if (inView && granted && !held && !reducedMotion) {
        if (!video) { load(); return; }
        if (video.paused) video.play()?.catch?.(() => {});
      } else if (video && !video.paused) {
        video.pause();
      }
    };
    const view = (on) => { inView = on; sync(); loopRank(); };

    // De pauzeknop van Webflow (als die aan staat): wie pauzeert, houdt hem stil, ook na wegscrollen
    const btn = own ? null : el.parentElement?.querySelector(".w-backgroundvideo-backgroundvideoplaypausebutton");
    const onBtn = () => setTimeout(() => { held = video.paused; }, 0);
    btn?.addEventListener("click", onBtn);
    if (!own && reducedMotion) { video.removeAttribute("autoplay"); video.pause(); }

    const api = { load, view, sync, el, live: () => inView && !held && !reducedMotion, grant: (on) => { if (on !== granted) { granted = on; sync(); } } };
    api.destroy = () => {
      loopNear.unobserve(el);
      loopSeen.unobserve(el);
      LOOPS.delete(api);
      btn?.removeEventListener("click", onBtn);
      if (own && video) {
        video.removeEventListener("playing", onPlaying);
        video.pause();
        video.removeAttribute("src");
        video.load();   // geeft de decoder vrij (iOS heeft er maar een paar)
        video.remove();
        el.classList.remove("is--looping");
      } else if (video && !video.paused) {
        video.pause();
      }
      el._loop = null;
      loopRank();
    };
    el._loop = api;
    LOOPS.add(api);
    if (own) loopNear.observe(el);
    loopSeen.observe(el);
  });
}

function destroyLoops(scope = document) {
  const els = [
    ...(scope.nodeType === 1 && scope.matches(LOOP_SELECTOR) ? [scope] : []),
    ...scope.querySelectorAll(LOOP_SELECTOR),
  ];
  els.forEach((el) => el._loop?.destroy());
}

// ==========================================================
// BRANDFILM: het brede blok met 3 hooks. Klik en je wordt de film in gezogen:
// stickers en blok trekken naar je klik, paars vult het scherm, stickers knallen eruit,
// de staande film gaat open met geluid. Eruit: stickers vallen, paars trekt terug.
// Webflow: data-brandfilm op het blok (brand_movie) met een Background Video (stercq-hooks-breed.mp4),
// en data-film-1 t/m data-film-6: de links naar de films met geluid. Het nummer is de hook.
// De scene maakt deze code zelf; stijl in global.css (BRANDFILM).
// ==========================================================

// De brede loop: 3 kolommen van elk 2 hooks van 2,4 s; kolom 2 en 3 lopen 0,8 en 1,6 s verschoven
const BF_COLS = [{ off: 0, hooks: [6, 1] }, { off: 0.8, hooks: [5, 2] }, { off: 1.6, hooks: [4, 3] }];
const BF_LOOP = 4.8;
// Scenewissels per film in seconden: daar popt een sticker
const BF_CUTS = {
  1: [2.6, 4.16, 6.12, 9.76, 12.72, 14.08, 19.32, 22.44, 24.48, 26.64, 28.56, 31.24, 32.88, 36.8, 38.72, 39.96, 41.2, 43.4, 46, 48.64, 52.6, 54.12, 56.72, 58.2, 59.8, 63.04],
  2: [4.84, 6.76, 10.4, 11.68, 13.36, 14.72, 19.96, 23.08, 25.12, 27.28, 29.2, 31.88, 33.52, 37.44, 39.36, 40.6, 41.84, 44.04, 46.64, 49.28, 53.24, 54.76, 57.36, 58.84, 60.4, 63.68],
  3: [4, 7.6, 11.24, 14.2, 15.56, 20.8, 23.92, 25.96, 28.12, 30.04, 32.72, 34.36, 38.28, 40.2, 41.44, 42.68, 44.88, 47.48, 50.12, 54.08, 55.6, 58.2, 59.68, 61.28, 64.52],
  4: [2.08, 5.4, 7.36, 11, 12.28, 13.96, 15.32, 20.56, 23.68, 25.72, 27.88, 29.8, 32.48, 34.12, 38.04, 39.96, 41.2, 42.44, 44.64, 47.24, 49.88, 53.84, 55.36, 57.96, 59.44, 61.04, 64.28],
  5: [1.56, 4.28, 6.28, 9.92, 12.88, 14.24, 19.48, 22.6, 24.64, 26.8, 31.4, 33.04, 36.96, 38.88, 40.12, 41.36, 43.56, 46.2, 48.8, 52.76, 54.28, 56.88, 58.36, 59.96, 63.2],
  6: [2.76, 4.72, 8.36, 11.32, 12.68, 17.92, 21.04, 23.08, 25.24, 27.16, 29.84, 31.48, 35.4, 37.32, 38.56, 39.8, 42, 44.6, 47.24, 51.2, 52.72, 55.32, 56.8, 58.4, 61.64],
};
// Wat er bij de klik mee naar binnen wordt gezogen (alleen wat in beeld is)
const BF_PULL = ".brand_movie_sticker, [data-sticker-zone] .sticker-board__sticker";
const BF_ICON = {
  pause: '<path d="M7 5h3v14H7zM14 5h3v14h-3z" fill="currentColor"/>',
  play: '<path d="M7 4l13 8-13 8z" fill="currentColor"/>',
  sound: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>',
  mute: '<path d="M4 9h4l5-4v14l-5-4H4z" fill="currentColor"/><path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  close: '<path d="M5 5l14 14M19 5L5 19" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>',
};
const bfSvg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${BF_ICON[k]}</svg>`;
const bfTime = (s) => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
let bf = null;

// Bunny Stream geeft een HLS-link (playlist.m3u8); speel de mp4 (play_720p.mp4): scherp vanaf het eerste beeld, en werkt ook in Firefox
const bfUrl = (url) => url.replace(/\/playlist\.m3u8(\?.*)?$/i, "/play_720p.mp4");
// Heeft Bunny geen 720p (kleine bron, of die maat staat uit in de bibliotheek), dan een maat lager.
// Wat niet bestond onthouden we, dan probeert hij het de volgende keer meteen goed.
const BF_RES = [720, 480, 360, 240];
const bfMissing = new Map();
const bfResolve = (url) => { let u = url; while (bfMissing.has(u)) u = bfMissing.get(u); return u; };

function bfFilms(block) {
  const films = {};
  for (let n = 1; n <= 6; n++) {
    const url = (block.getAttribute(`data-film-${n}`) || "").trim();
    if (url) films[n] = bfResolve(bfUrl(url));
  }
  return films;
}

// Welke hook zie je op de plek van de klik (zonder film op die plek: de eerste die er is)
function bfHookAt(block, clientX) {
  const films = bfFilms(block);
  const r = block.getBoundingClientRect();
  const col = BF_COLS[Math.min(2, Math.max(0, Math.floor(((clientX - r.left) / r.width) * 3)))];
  const t = ((block.querySelector("video")?.currentTime || 0) + col.off) % BF_LOOP;
  const hook = col.hooks[t < BF_LOOP / 2 ? 0 : 1];
  return films[hook] ? hook : Number(Object.keys(films)[0]);
}

// De knoppen van de site (button-052, de creme variant) als voorbeeld, zodat sluiten en bediening er precies zo uitzien
function bfButtonTemplate() {
  return document.querySelector('[data-button-052][data-wf--button-primary--variant="variant"]')
    || document.querySelector("[data-button-052]");
}

function bfIconPart(tpl, icon) {
  const src = tpl?.querySelector(".button-052__icon-wrap.is--default");
  const part = src ? src.cloneNode(true) : Object.assign(document.createElement("span"), {
    className: "button-052__icon-wrap bf-fallback",
    innerHTML: '<span class="button-052__icon-bg"></span><span class="button-052__icon"></span>',
  });
  part.querySelector(".button-052__icon").innerHTML = bfSvg(icon);
  return part;
}

function bfCloseButton(tpl) {
  const b = document.createElement("button");
  b.type = "button";
  if (tpl) {
    [...tpl.attributes].forEach((a) => { if (/^(class|data-button-052|data-wf--)/.test(a.name)) b.setAttribute(a.name, a.value); });
    b.innerHTML = tpl.innerHTML;
    b.classList.remove("w-inline-block");
    // De maat van de knop hangt aan de lettergrootte (4.25em hoog): neem die van het voorbeeld over
    b.style.fontSize = getComputedStyle(tpl).fontSize;
  } else {
    b.className = "button-052 bf-fallback";
    b.innerHTML = '<span class="button-052__icon-wrap is--default"><span class="button-052__icon-bg"></span><span class="button-052__icon"></span></span>'
      + '<span class="button-052__text-wrap"><span class="button-052__text"></span></span>';
  }
  b.classList.add("bf_close");
  b.querySelectorAll(".button-052__text").forEach((t) => { t.textContent = "Sluiten"; });
  b.querySelectorAll(".button-052__icon").forEach((i) => { i.innerHTML = bfSvg("close"); });
  b.setAttribute("aria-label", "Sluiten");
  return b;
}

// De scene staat één keer op de body, buiten Barba
function bfScene() {
  if (bf) return bf;
  const tpl = bfButtonTemplate();
  const el = document.createElement("div");
  el.className = "bf_scene";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-label", "Brandfilm");
  el.innerHTML = '<div class="bf_bg"></div><div class="bf_stickers"></div>'
    + '<div class="bf_player"><div class="bf_screen"><video class="bf_video" playsinline preload="none"></video></div>'
    + '<div class="bf_bar"><button class="bf_ctl bf_play" type="button" aria-label="Pauze"></button>'
    + '<div class="bf_meter"><div class="bf_track" aria-hidden="true"><span><i></i></span></div><span class="bf_time">0:00</span></div>'
    + '<button class="bf_ctl bf_mute" type="button" aria-label="Geluid uit"></button></div></div>';
  document.body.appendChild(el);
  const q = (s) => el.querySelector(s);
  const close = bfCloseButton(tpl);
  el.appendChild(close);
  // Bediening van dezelfde onderdelen als de knoppen: icoonvlakken en een tekstvlak ertussen
  const meter = q(".bf_meter"), time = q(".bf_time");
  // De tijd is lopende tekst (Helvetica, global.css), geen knoptekst
  const tw = tpl?.querySelector(".button-052__text-wrap");
  if (tw) meter.className = `${tw.className} bf_meter`;
  else meter.classList.add("button-052__text-wrap", "bf-fallback");
  bf = {
    el, bg: q(".bf_bg"), layer: q(".bf_stickers"), player: q(".bf_player"), screen: q(".bf_screen"), video: q(".bf_video"),
    bar: q(".bf_bar"), fill: q(".bf_track i"), track: q(".bf_track"), time, play: q(".bf_play"), mute: q(".bf_mute"), close, tpl,
    open: false, busy: false, stickers: [], drags: [], pulled: [], ramp: 0, cut: 0, tl: null, warm: null,
  };
  const s = bf, v = s.video;
  const setIcon = (btn, icon) => { btn.replaceChildren(bfIconPart(s.tpl, icon)); };
  const setPause = () => { setIcon(s.play, v.paused ? "play" : "pause"); s.play.setAttribute("aria-label", v.paused ? "Verder spelen" : "Pauze"); };
  s.setMute = () => { setIcon(s.mute, v.muted ? "mute" : "sound"); s.mute.setAttribute("aria-label", v.muted ? "Geluid aan" : "Geluid uit"); };
  setPause();
  s.setMute();
  const toggle = () => (v.paused ? v.play().catch(() => {}) : v.pause());
  v.addEventListener("play", setPause);
  v.addEventListener("pause", setPause);
  v.addEventListener("ended", () => bfClose());
  v.addEventListener("canplay", () => bfReveal());
  // Deze maat bestaat niet bij Bunny (404): een maat lager. Zelfde moment, en speelt door als hij al speelde.
  v.addEventListener("error", () => {
    const src = v.getAttribute("src") || "";
    const m = src.match(/\/play_(\d+)p\.mp4(\?.*)?$/i);
    const lower = m && BF_RES.find((r) => r < +m[1]);
    if (!lower) return;
    const next = src.replace(/play_\d+p\.mp4/i, `play_${lower}p.mp4`);
    bfMissing.set(src, next);
    if (s.warm === src) s.warm = next;
    v.src = next;
    if (s.open && s.revealed) v.play().catch(() => {});
  });
  s.close.addEventListener("click", () => bfClose());
  s.play.addEventListener("click", toggle);
  s.mute.addEventListener("click", () => { v.muted = !v.muted; if (!v.muted) bfFadeIn(); s.setMute(); });
  s.screen.addEventListener("click", () => { if (s.revealed && !s.busy) toggle(); });
  s.track.addEventListener("click", (e) => {
    if (!v.duration) return;
    const r = s.track.getBoundingClientRect();
    v.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * v.duration;
    const cuts = BF_CUTS[s.hook] || [];
    s.cut = cuts.findIndex((c) => c > v.currentTime);
    if (s.cut < 0) s.cut = cuts.length;
  });
  // Esc sluit; Tab blijft binnen de scene; pijltjes en page up/down tellen als scrollen
  const SCROLL_KEYS = { ArrowDown: 1, PageDown: 3, End: 3, ArrowUp: -1, PageUp: -3, Home: -3 };
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); bfClose(); }
    if (e.key === "Tab") {
      const f = [s.close, s.play, s.mute];
      e.preventDefault();
      f[(f.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
    }
    if (SCROLL_KEYS[e.key]) { e.preventDefault(); bfNudge(SCROLL_KEYS[e.key] * 120); }
  });
  // Proberen te scrollen terwijl de film open staat (muis, trackpad, vinger)
  el.addEventListener("wheel", (e) => {
    e.preventDefault();
    bfNudge(e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1), e.clientX, e.clientY);
  }, { passive: false });
  let touchY = null;
  el.addEventListener("touchstart", (e) => {
    touchY = e.target.closest(".bf_sticker, .bf_bar, .bf_close") ? null : e.touches[0].clientY;
  }, { passive: true });
  el.addEventListener("touchmove", (e) => {
    if (touchY == null) return;
    const y = e.touches[0].clientY;
    bfNudge((touchY - y) * 2, e.touches[0].clientX, y);
    touchY = y;
  }, { passive: true });
  el.addEventListener("touchend", () => { touchY = null; }, { passive: true });
  return bf;
}

// Scrollen kan niet als de film open staat: alles veert mee (stickers verschillend diep) en schiet terug.
// Blijf je scrollen, dan plakt "Wij stoppen de scroll" erop (hooguit 3 keer per keer openen).
function bfNudge(dy, x, y) {
  const s = bf;
  if (!s || !s.open || !s.revealed || reducedMotion || !dy) return;
  const now = performance.now();
  if (now - (s.lastNudge || 0) > 450) s.acc = 0;
  s.lastNudge = now;
  s.acc = (s.acc || 0) + Math.abs(dy);
  const to = gsap.utils.clamp(-1, 1, s.push.p - dy / 500);
  gsap.to(s.push, { p: to, duration: 0.25, ease: "power2.out", overwrite: true, onUpdate: bfPushRender });
  s.release?.kill();
  s.release = gsap.delayedCall(0.14, () => gsap.to(s.push, { p: 0, duration: 1.1, ease: "elastic.out(1, 0.4)", overwrite: true, onUpdate: bfPushRender }));
  // De ogen kijken waar je naartoe wilt
  s.stickers.forEach((st) => st.eyes?.lookAt(window.innerWidth / 2, dy > 0 ? window.innerHeight + 400 : -400));
  if (s.acc > 320 && s.stamps < 3 && now - (s.lastStamp || 0) > 1300) {
    s.acc = 0;
    s.lastStamp = now;
    s.stamps++;
    bfStamp(dy, x, y);
  }
}

function bfPushRender() {
  const s = bf, p = s.push.p;
  s.stickers.forEach((st) => gsap.set(st.face, { y: p * 30 * st.depth }));
}

// "Wij stoppen de scroll" (of een andere sticker als die er niet is) slaat de sticker het dichtst bij je cursor
// weg en plakt op zijn plek. Zo blijft alles gelijk verdeeld en overlapt er niets.
async function bfStamp(dy, x, y) {
  const s = bf;
  const sources = getStickerSources();
  const cands = s.stickers.filter((st) => !st.eyes && !st.stamp && st.p.cell);
  if (!sources.length || !cands.length) return;
  const source = sources.find((src) => /wij-stoppen-de-scroll/i.test(src.src || "")) || gsap.utils.random(sources.filter((src) => !src.eyes));
  const px = x ?? window.innerWidth / 2, py = y ?? window.innerHeight / 2;
  const dist = (st) => Math.hypot(st.p.cell.l + st.p.cell.w / 2 - px, st.p.cell.t + st.p.cell.h / 2 - py);
  const victim = cands.reduce((a, b) => (dist(b) < dist(a) ? b : a));
  const cell = victim.p.cell;
  s.stickers = s.stickers.filter((st) => st !== victim);
  s.drags = s.drags.filter((d) => { if (d.target === victim.wrap) { d.kill(); return false; } return true; });
  // Weggeslagen: van de speler af en uit beeld
  const away = cell.l + cell.w / 2 < window.innerWidth / 2 ? -1 : 1;
  const R = gsap.utils.random;
  gsap.to(victim.wrap, {
    x: `+=${away * R(160, 260)}`, y: `+=${(dy > 0 ? -1 : 1) * R(80, 180)}`, rotation: `+=${away * R(200, 340)}`, autoAlpha: 0,
    duration: 0.55, ease: "power2.in", onComplete: () => { victim.eyes?.destroy(); victim.wrap.remove(); },
  });
  const small = window.innerWidth < 768;
  const p = bfFit(source, cell, small ? [64, 80] : [120, 145]);
  const st = await bfMakeSticker(s, p);
  if (!st || !s.open) { st?.wrap.remove(); st?.eyes?.destroy(); return; }
  st.stamp = true;
  s.stickers.push(st);
  gsap.set(st.wrap, { x: p.x, y: p.y, rotation: p.rot });
  gsap.fromTo(st.face, { scale: 1.9, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: 0.5, ease: "back.out(2.6)", delay: 0.08 });
  if (!s.busy && window.Draggable) s.drags.push(...Draggable.create(st.wrap, {
    type: "x,y", bounds: s.el, zIndexBoost: false,
    onPress() { gsap.to(this.target.firstElementChild, { scale: 1.08, duration: 0.2, overwrite: "auto" }); },
    onRelease() { gsap.to(this.target.firstElementChild, { scale: 1, duration: 0.4, ease: "back.out(2.5)", overwrite: "auto" }); },
  }));
}

// Alvast laden waar de cursor (of vinger) op het blok staat: bij de klik staat het eerste beeld er al
function bfWarm(block, clientX) {
  const s = bfScene();
  if (s.open) return;
  const url = bfFilms(block)[bfHookAt(block, clientX)];
  if (!url || s.warm === url) return;
  s.warm = url;
  s.video.preload = "auto";
  s.video.src = url;
}

// Geluid zacht erin; iOS negeert volume, daar staat het meteen aan
function bfFadeIn() {
  const s = bf, v = s.video;
  cancelAnimationFrame(s.ramp);
  if (v.muted) return;
  const t0 = performance.now();
  const step = (t) => { const p = Math.min(1, (t - t0) / 600); try { v.volume = p; } catch (e) { /* iOS */ } if (p < 1) s.ramp = requestAnimationFrame(step); };
  try { v.volume = 0; } catch (e) { /* iOS */ }
  s.ramp = requestAnimationFrame(step);
}

// De speler gaat pas open als de film echt kan spelen (na het paars en de knal). Zo zie je nooit een laadmoment.
function bfReveal() {
  const s = bf;
  if (!s || !s.open || !s.due || s.revealed) return;
  const v = s.video;
  const ready = v.readyState >= 3;
  if (!ready && performance.now() - s.due < 5000) return;
  s.revealed = true;
  v.muted = false;
  v.play().then(bfFadeIn).catch(() => { v.muted = true; s.setMute(); v.play().catch(() => {}); });
  s.setMute();
  if (reducedMotion) { gsap.set(s.player, { clipPath: "none", scale: 1 }); s.shown = true; return bfMaybeReady(); }
  gsap.fromTo(s.player, { clipPath: "inset(50% 0% 50% 0% round 4px)", scale: 0.96 }, {
    clipPath: "inset(0% 0% 0% 0% round 4px)", scale: 1, duration: 0.55, ease: "expo.out",
    onComplete: () => { s.shown = true; bfMaybeReady(); },
  });
}

// Voortgang, de sticker-pops op de scenewissels, en wachten tot de film kan spelen
function bfTick() {
  const s = bf, v = s?.video;
  if (!s || !s.open) return;
  if (!s.revealed) { bfReveal(); return; }
  if (!v.duration) return;
  s.fill.style.transform = `scaleX(${v.currentTime / v.duration})`;
  s.time.textContent = bfTime(v.currentTime);
  // De scenewissels kennen we alleen van de 6 hooks; een losse film (een case) popt niet
  const cuts = s.multi ? BF_CUTS[s.hook] || [] : [];
  while (s.cut < cuts.length && v.currentTime >= cuts[s.cut]) {
    s.cut++;
    const st = s.stickers[Math.floor(Math.random() * s.stickers.length)];
    if (st && !reducedMotion) gsap.fromTo(st.face, { scale: 1 }, { scale: 1.14, duration: 0.14, yoyo: true, repeat: 1, ease: "power2.out", overwrite: "auto" });
  }
}

// Past een sticker in een vak: grootte uit de library (soort en verhouding), scheef, en met de draaiing erbij
// nooit groter dan het vak (zo overlappen ze nooit). Speling in het vak, zodat het geen strak raster wordt.
function bfFit(source, cell, base) {
  const R = gsap.utils.random;
  const rot = R(-12, 12), rad = Math.abs(rot) * Math.PI / 180;
  let w = R(base[0], base[1]) * stickerSizeFactor(source), h = w * stickerRatio(source);
  const bw = w * Math.cos(rad) + h * Math.sin(rad), bh = w * Math.sin(rad) + h * Math.cos(rad);
  const k = Math.min(1, (cell.w * 0.8) / bw, (cell.h * 0.8) / bh);
  w *= k; h *= k;
  const cx = cell.l + (bw * k) / 2 + R(0, cell.w - bw * k), cy = cell.t + (bh * k) / 2 + R(0, cell.h - bh * k);
  return { source, cell, w, h, x: cx - w / 2, y: cy - h / 2, rot };
}

// Speler (met de bediening eronder) in het midden. De ruimte ernaast (op mobiel erboven en eronder) gaat in
// gelijke vakken, één sticker per vak: gelijk verdeeld en nooit over elkaar.
async function bfLayout(s) {
  const vw = window.innerWidth, vh = window.innerHeight, small = vw < 768;
  const barH = Math.round(s.tpl?.offsetHeight || (small ? 48 : 60));
  s.bar.style.height = `${barH}px`;
  const room = small ? vh * 0.66 : vh * 0.88;
  const h = Math.min(room - barH - 4, small ? (vw - 48) * 16 / 9 : 900);
  const w = h * 9 / 16, total = h + 4 + barH, gap = small ? 12 : 28, m = small ? 10 : 24;
  gsap.set(s.screen, { width: w, height: h });
  gsap.set(s.player, { width: w, x: -w / 2, y: -total / 2 });
  const P = { l: vw / 2 - w / 2 - gap, r: vw / 2 + w / 2 + gap, t: vh / 2 - total / 2 - gap, b: vh / 2 + total / 2 + gap };
  const cb = s.close.getBoundingClientRect();
  const C = { l: cb.left - 12, r: cb.right + 12, t: cb.top - 12, b: cb.bottom + 12 };
  const zones = small
    ? [{ l: m, r: vw - m, t: m, b: P.t }, { l: m, r: vw - m, t: P.b, b: vh - m }]
    : [{ l: m, r: P.l, t: m, b: vh - m }, { l: P.r, r: vw - m, t: m, b: vh - m }];
  // Vakmaat groeit mee met het scherm, zodat een groot scherm niet vol stickers komt
  const size = small ? 90 : Math.max(190, Math.min(280, vh * 0.26));
  const hit = (a, b) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
  const cells = [];
  zones.forEach((z) => {
    const zw = z.r - z.l, zh = z.b - z.t;
    if (zw < size * 0.55 || zh < size * 0.55) return;
    // Op mobiel één rij boven en één onder; op desktop zo veel vakken als er passen
    const cols = Math.max(1, Math.round(zw / size)), rows = Math.max(1, small ? Math.floor(zh / size) : Math.round(zh / size));
    const cw = zw / cols, ch = zh / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cell = { l: z.l + c * cw, t: z.t + r * ch, w: cw, h: ch };
        cell.r = cell.l + cw; cell.b = cell.t + ch;
        if (!hit(cell, C)) cells.push(cell);
      }
    }
  });
  const sources = getStickerSources();
  if (!sources.length || !cells.length) return [];
  await loadStickerRatios(sources);
  // Elk vak een andere sticker; de ogen één keer, op een willekeurige plek
  const others = gsap.utils.shuffle(sources.filter((x, i) => !x.eyes && sources.findIndex((y) => stickerName(y.src) === stickerName(x.src)) === i));
  const eyes = sources.find((x) => x.eyes);
  const order = gsap.utils.shuffle(cells.slice());
  // Stickergrootte schaalt mee met het vak
  const base = small ? [size * 0.66, size * 0.84] : [size * 0.48, size * 0.64];
  // Meer vakken dan stickers: die blijven leeg, liever wat lucht dan twee keer dezelfde naast elkaar
  return order.map((cell, i) => {
    const source = eyes && i === 0 ? eyes : others[i - (eyes ? 1 : 0)];
    return source && bfFit(source, cell, base);
  }).filter(Boolean);
}

async function bfMakeSticker(s, p) {
  let made;
  try { made = await createStickerFace(p.source); } catch (e) { return null; }
  const wrap = document.createElement("div");
  wrap.className = "bf_sticker";
  wrap.style.width = `${p.w}px`;
  wrap.style.height = `${p.h}px`;
  wrap.appendChild(made.face);
  s.layer.appendChild(wrap);
  return { wrap, face: made.face, eyes: made.eyes, p, depth: gsap.utils.random(0.6, 1.4) };
}

// Elementen op de pagina meetrekken zonder hun eigen transform aan te raken (losse translate/scale)
function bfPull(el, to, dur, ease, delay = 0) {
  if (!el._bfPrev) el._bfPrev = { translate: el.style.translate, scale: el.style.scale, now: { x: 0, y: 0, s: 1 } };
  return gsap.to(el._bfPrev.now, {
    ...to, duration: dur, ease, delay,
    onUpdate() { const n = el._bfPrev.now; el.style.translate = `${n.x.toFixed(1)}px ${n.y.toFixed(1)}px`; el.style.scale = n.s.toFixed(3); },
  });
}
function bfUnpull(el) {
  if (!el._bfPrev) return;
  el.style.translate = el._bfPrev.translate;
  el.style.scale = el._bfPrev.scale;
  el._bfPrev = null;
}

async function bfOpen(block, event) {
  const s = bfScene();
  if (s.open || s.busy) return;
  const films = bfFilms(block);
  if (!Object.keys(films).length) return;
  const r = block.getBoundingClientRect();
  const byPointer = event && event.detail !== 0 && event.clientX != null;
  const at = byPointer ? { x: event.clientX, y: event.clientY } : { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  const hook = bfHookAt(block, at.x);
  Object.assign(s, { open: true, busy: true, block, at, hook, multi: Object.keys(films).length > 1, cut: 0, due: 0, revealed: false, shown: false, intro: false, back: document.activeElement, stamps: 0, acc: 0, push: { p: 0 } });
  s.player.style.translate = "";

  // Al aan het laden van het hoveren? Dan houden we die buffer. Binnen de klik geluid vrijgeven (play + meteen pauze):
  // zo mag de film straks met geluid starten, zonder dat er nu al iets klinkt of doorloopt.
  const v = s.video;
  if (v.getAttribute("src") !== films[hook]) { v.preload = "auto"; v.src = films[hook]; }
  s.warm = films[hook];
  v.muted = false;
  try { v.volume = 0; } catch (e) { /* iOS */ }
  v.play().catch(() => {});
  v.pause();
  if (v.currentTime > 0.05) v.currentTime = 0;
  s.fill.style.transform = "scaleX(0)";
  s.time.textContent = "0:00";
  s.setMute();

  loadDraggable().catch(() => {});
  hideCursorSticker();
  lockScroll();
  block.querySelector("video")?.pause();
  s.el.style.visibility = "hidden";
  s.el.classList.add("is-open");
  gsap.set(s.player, { clipPath: "inset(50% 0% 50% 0% round 4px)" });
  const places = await bfLayout(s);
  s.stickers = (await Promise.all(places.map((p) => bfMakeSticker(s, p)))).filter(Boolean);
  s.el.style.visibility = "";
  gsap.ticker.add(bfTick);
  const R = gsap.utils.random;
  const reach = Math.hypot(Math.max(at.x, window.innerWidth - at.x), Math.max(at.y, window.innerHeight - at.y)) + 20;

  if (reducedMotion) {
    gsap.set(s.bg, { clipPath: "none" });
    gsap.set(s.close, { scale: 1, autoAlpha: 1 });
    s.stickers.forEach((st) => gsap.set(st.wrap, { x: st.p.x, y: st.p.y, rotation: st.p.rot }));
    s.intro = true;
    s.due = performance.now();
    return bfReveal();
  }

  const tl = gsap.timeline({ onComplete: () => { s.intro = true; bfMaybeReady(); } });
  s.tl = tl;
  // 1. Zuigen: stickers in beeld en het blok worden naar de klik getrokken
  s.pulled = [...document.querySelectorAll(BF_PULL)].filter((el) => {
    const b = el.getBoundingClientRect();
    return b.width && b.bottom > 0 && b.top < window.innerHeight;
  });
  s.pulled.forEach((el) => {
    const b = el.getBoundingClientRect();
    tl.add(bfPull(el, { x: at.x - (b.left + b.width / 2), y: at.y - (b.top + b.height / 2), s: 0.2 }, 0.45, "power3.in"), R(0, 0.08));
  });
  // Krimpen naar de klik toe met een verschuiving, niet met een ander draaipunt: een schuine kaart versprong daardoor
  tl.add(bfPull(block, { x: (at.x - (r.left + r.width / 2)) * 0.1, y: (at.y - (r.top + r.height / 2)) * 0.1, s: 0.9 }, 0.45, "power3.in"), 0);
  // 2. Kleur: paars vanuit dat punt
  tl.fromTo(s.bg, { clipPath: `circle(0px at ${at.x}px ${at.y}px)` }, { clipPath: `circle(${reach}px at ${at.x}px ${at.y}px)`, duration: 0.55, ease: "power3.inOut" }, 0.25);
  // 3. Knal: de stickers schieten vanuit de klik naar hun plek
  s.stickers.forEach((st, i) => {
    tl.fromTo(st.wrap, { x: at.x - st.p.w / 2, y: at.y - st.p.h / 2, scale: 0.15, rotation: R(-180, 180) },
      { x: st.p.x, y: st.p.y, scale: 1, rotation: st.p.rot, duration: R(0.6, 0.8), ease: "back.out(2)" }, 0.62 + i * 0.022);
  });
  // De speler mag vanaf hier open, zodra de film kan spelen (bfReveal)
  tl.call(() => { s.due = performance.now(); bfReveal(); }, null, 0.72);
  tl.fromTo(s.close, { scale: 0.6, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: 0.45, ease: "back.out(2)" }, 0.9);
}

// Pas als het intro klaar is en de speler open staat: stickers oppakbaar, focus op sluiten
function bfMaybeReady() {
  const s = bf;
  if (!s.open || !s.intro || !s.shown || !s.busy) return;
  s.busy = false;
  s.tl = null;
  // Draggable komt pas binnen als je een film opent; zonder werkt alles verder gewoon
  loadDraggable().then((D) => {
    if (!D || !s.open || s.busy || s.drags.length) return;
    s.drags = D.create(s.stickers.map((st) => st.wrap), {
      type: "x,y", bounds: s.el, zIndexBoost: false,
      onPress() { gsap.to(this.target.firstElementChild, { scale: 1.08, duration: 0.2, overwrite: "auto" }); },
      onRelease() { gsap.to(this.target.firstElementChild, { scale: 1, duration: 0.4, ease: "back.out(2.5)", overwrite: "auto" }); },
    });
  }).catch(() => {});
  // De ogen kijken eerst naar de film
  s.stickers.forEach((st) => st.eyes?.lookAt(window.innerWidth / 2, window.innerHeight / 2));
  s.close.focus({ preventScroll: true });
}

// instant: zonder animatie, bv. als Barba naar een andere pagina gaat
function bfClose(instant = false) {
  const s = bf;
  if (!s || !s.open || (s.busy && !instant)) return;
  s.busy = true;
  s.tl?.kill();
  s.tl = null;
  cancelAnimationFrame(s.ramp);
  gsap.ticker.remove(bfTick);
  s.release?.kill();
  gsap.killTweensOf(s.push);
  s.video.pause();
  s.drags.forEach((d) => d.kill());
  s.drags = [];
  const block = s.block;
  const done = () => {
    s.stickers.forEach((st) => { st.eyes?.destroy(); st.wrap.remove(); });
    s.stickers = [];
    s.pulled.forEach(bfUnpull);
    s.pulled = [];
    bfUnpull(block);
    s.player.style.translate = "";
    gsap.set(s.screen, { clearProps: "transform" });
    s.el.classList.remove("is-open");
    s.video.removeAttribute("src");
    s.video.load();
    s.warm = null;
    s.open = s.busy = false;
    if (!instant) {
      unlockScroll();
      block.querySelector("video")?._loop?.sync();
      (s.back?.isConnected ? s.back : block).focus?.({ preventScroll: true });
    }
  };
  if (instant || reducedMotion) return done();
  const R = gsap.utils.random;
  const vh = window.innerHeight, at = s.at;
  const tl = gsap.timeline({ onComplete: done });
  // Eruit: stickers vallen, de speler gaat dicht, het paars trekt terug naar de klik
  s.stickers.forEach((st) => tl.to(st.wrap, { y: vh + 260, x: `+=${R(-80, 80)}`, rotation: `+=${R(-120, 120)}`, duration: R(0.6, 0.85), ease: "power2.in" }, R(0, 0.15)));
  tl.to(s.close, { scale: 0.6, autoAlpha: 0, duration: 0.25, ease: "power2.in" }, 0);
  tl.to(s.player, { clipPath: "inset(50% 0% 50% 0% round 4px)", scale: 0.96, duration: 0.4, ease: "power3.in" }, 0.1);
  tl.to(s.bg, { clipPath: `circle(0px at ${at.x}px ${at.y}px)`, duration: 0.5, ease: "power3.inOut" }, 0.45);
  tl.add(bfPull(block, { x: 0, y: 0, s: 1 }, 0.55, "power3.out"), 0.8);
  s.pulled.forEach((el, i) => tl.add(bfPull(el, { x: 0, y: 0, s: 1 }, 0.6, "back.out(1.6)"), 0.8 + i * 0.03));
}

function initBrandfilm(scope = document) {
  scope.querySelectorAll("[data-brandfilm]").forEach((block) => {
    if (block._bfDestroy || !Object.keys(bfFilms(block)).length) return;
    // Een echte link of knop in het blok doet zijn eigen ding. Een link zonder bestemming (href="#", zoals de
    // play-knop open_vid op de casekaart) opent de film, zonder naar boven te springen.
    const onClick = (e) => {
      const a = e.target.closest("a, button");
      if (a && !(a.tagName === "A" && /^(#.*)?$/.test((a.getAttribute("href") || "").trim()))) return;
      if (a) { e.preventDefault(); e.stopPropagation(); }
      bfOpen(block, e);
    };
    const onKey = (e) => { if (e.target === block && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); bfOpen(block); } };
    // Alvast laden: muis op het blok (hooguit een paar keer per seconde), vinger erop, of toetsenbord-focus
    let last = 0;
    const onMove = (e) => { const t = performance.now(); if (t - last < 150) return; last = t; bfWarm(block, e.clientX); };
    const onTouch = (e) => bfWarm(block, e.touches[0].clientX);
    const onFocus = () => { const r = block.getBoundingClientRect(); bfWarm(block, r.left + r.width / 2); };
    block.addEventListener("click", onClick);
    block.addEventListener("keydown", onKey);
    block.addEventListener("pointermove", onMove, { passive: true });
    block.addEventListener("touchstart", onTouch, { passive: true });
    block.addEventListener("focus", onFocus);
    // Een sticker naast de kaart (in dezelfde case_card_wrap, zoals "check case-video") opent de film ook
    const extras = [...(block.closest(".case_card_wrap")?.querySelectorAll(":scope > .case_sticker") || [])];
    extras.forEach((el) => {
      el.addEventListener("click", onClick);
      el.addEventListener("pointermove", onMove, { passive: true });
      el.addEventListener("touchstart", onTouch, { passive: true });
      el.classList.add("bf-trigger");
    });
    block.classList.add("bf-ready");
    block.setAttribute("role", "button");
    block.setAttribute("tabindex", "0");
    if (!block.hasAttribute("aria-label")) block.setAttribute("aria-label", block.matches(".brand_movie") ? `${SHOWREEL_LABEL} met geluid` : "Bekijk de film met geluid");
    block._bfDestroy = () => {
      block.removeEventListener("click", onClick);
      block.removeEventListener("keydown", onKey);
      block.removeEventListener("pointermove", onMove);
      block.removeEventListener("touchstart", onTouch);
      block.removeEventListener("focus", onFocus);
      extras.forEach((el) => {
        el.removeEventListener("click", onClick);
        el.removeEventListener("pointermove", onMove);
        el.removeEventListener("touchstart", onTouch);
        el.classList.remove("bf-trigger");
      });
      block.classList.remove("bf-ready");
      block._bfDestroy = null;
    };
  });
}

function destroyBrandfilm(scope = document) {
  scope.querySelectorAll("[data-brandfilm]").forEach((block) => {
    if (bf?.block === block) bfClose(true);
    block._bfDestroy?.();
  });
}

// ==========================================================
// CASE CIJFERS
// De cijferkaarten op de case (.case_stats > .result) hebben een vaste maat (collage). Een lang
// cijfer of label ("34 nieuwe sollicitaties", "+120%") past dan niet. Hier krimpen het cijfer en
// het label tot alles binnen de kaart past, met de witruimte (padding) eromheen. Alleen kleiner,
// nooit groter dan in Webflow. Opnieuw bij een andere schermmaat en als het font binnen is.
// ==========================================================

const STAT_ROOM_W = 0.92; // deel van de binnenbreedte dat het cijfer of het langste woord mag vullen
const STAT_ROOM_H = 0.9; // deel van de binnenhoogte dat cijfer en label samen mogen vullen
const STAT_NUM_MIN = 0.4; // cijfer mag tot 40% van zijn maat
const STAT_LABEL_MIN = 0.6; // label tot 60%

function fitStat(card) {
  const num = card.querySelector("h1, h2, h3, h4, .case_stat_number");
  if (!num || num.style.minWidth) return; // telt nog op
  const label = card.querySelector("h5, h6, .case_stat_label");
  const parts = [num, label].filter(Boolean);
  const reset = (el) => { el.style.fontSize = ""; el.style.lineHeight = ""; };
  parts.forEach(reset);
  const cs = getComputedStyle(card);
  const w = (card.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)) * STAT_ROOM_W;
  const h = (card.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom)) * STAT_ROOM_H;
  const gap = parseFloat(cs.rowGap) || 0;
  if (w <= 0 || h <= 0) return;
  // Breedte: het cijfer (één regel) en het langste woord van het label (min-content)
  const base = parts.map((el) => {
    const s = getComputedStyle(el);
    const fs = parseFloat(s.fontSize);
    el.style.width = "min-content";
    const wide = el.offsetWidth;
    el.style.width = "";
    return {
      el, fs, k: 1,
      lh: (parseFloat(s.lineHeight) || fs * 1.05) / fs,
      min: el === num ? STAT_NUM_MIN : STAT_LABEL_MIN,
      cap: wide > w ? w / wide : 1,
    };
  });
  const apply = (scale) => base.forEach((b) => {
    b.k = Math.max(b.min, b.cap * scale);
    if (b.k >= 1) return reset(b.el);
    b.el.style.fontSize = (b.fs * b.k).toFixed(2) + "px";
    b.el.style.lineHeight = b.lh.toFixed(3);
  });
  const tall = () => parts.reduce((sum, el) => sum + el.offsetHeight, 0) + gap * (parts.length - 1);
  // Hoogte: alles samen kleiner (verhouding cijfer/label blijft) tot het past
  let scale = 1;
  apply(scale);
  for (let i = 0; i < 20 && tall() > h && base.some((b) => b.k > b.min); i++) apply((scale *= 0.95));
}

let statObserver = null;
let statFrame = 0;
const statCards = new Set();

function fitStats() {
  statFrame = 0;
  statCards.forEach((card) => card.isConnected ? fitStat(card) : statCards.delete(card));
}

function initCaseStats(scope = document) {
  const cards = scope.querySelectorAll(".case_stats > .result");
  if (!cards.length) return;
  statObserver ??= new ResizeObserver(() => { if (!statFrame) statFrame = requestAnimationFrame(fitStats); });
  cards.forEach((card) => {
    statCards.add(card);
    statObserver.observe(card);
    fitStat(card);
  });
  document.fonts?.ready.then(() => { if (!statFrame) statFrame = requestAnimationFrame(fitStats); });
}

function destroyCaseStats(scope = document) {
  scope.querySelectorAll(".case_stats > .result").forEach((card) => {
    statObserver?.unobserve(card);
    statCards.delete(card);
  });
}

// ==========================================================
// CSS ACCORDION
// [data-accordion-css-init] op de wrapper; toggle/status via data-attributen.
// ==========================================================

function initAccordionCSS(scope = document) {
  const accordions = [
    ...(scope.nodeType === 1 && scope.matches("[data-accordion-css-init]") ? [scope] : []),
    ...scope.querySelectorAll("[data-accordion-css-init]"),
  ];

  accordions.forEach((accordion) => {
    if (accordion._accordionCssDestroy) return;

    const closeSiblings = accordion.getAttribute("data-accordion-close-siblings") === "true";
    const onClick = (event) => {
      const toggle = event.target.closest?.("[data-accordion-toggle]");
      if (!toggle || toggle.closest("[data-accordion-css-init]") !== accordion) return;

      const item = toggle.closest("[data-accordion-status]");
      if (!item || !accordion.contains(item)) return;

      const isActive = item.getAttribute("data-accordion-status") === "active";
      item.setAttribute("data-accordion-status", isActive ? "not-active" : "active");

      if (closeSiblings && !isActive) {
        accordion.querySelectorAll('[data-accordion-status="active"]').forEach((sibling) => {
          if (sibling !== item && sibling.closest("[data-accordion-css-init]") === accordion) {
            sibling.setAttribute("data-accordion-status", "not-active");
          }
        });
      }
    };

    accordion.addEventListener("click", onClick);
    accordion._accordionCssDestroy = () => {
      accordion.removeEventListener("click", onClick);
      accordion._accordionCssDestroy = null;
    };
  });
}

function destroyAccordionCSS(scope = document) {
  const accordions = [
    ...(scope.nodeType === 1 && scope.matches("[data-accordion-css-init]") ? [scope] : []),
    ...scope.querySelectorAll("[data-accordion-css-init]"),
  ];
  accordions.forEach((accordion) => accordion._accordionCssDestroy?.());
}

// ==========================================================
// FORMULIER — Osmo-opmaak met [data-form-validate]
// De echte submit (input.form-submit) is onzichtbaar, dus een klik op de knop
// bereikt hem niet. [data-submit] valideert en verstuurt via requestSubmit,
// zodat Webflow het formulier gewoon afhandelt (succes/fout-states).
// [data-validate] op een veldgroep krijgt is--error / is--success.
// ==========================================================

// Regels bovenop de browser-validatie, als foutmelding op het veld (dan werkt checkValidity overal):
// min="2" op tekst of textarea = minimale lengte; data-validate-type="contact" = e-mail of telefoonnummer;
// bij een select telt de lege eerste optie niet als keuze.
const FORM_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
function applyFieldRules(field) {
  const v = (field.value || "").trim();
  let msg = "";
  if (field.required && !v) msg = field.tagName === "SELECT" ? "Kies een onderwerp" : "Vul dit in";
  else if (v && field.tagName !== "SELECT") {
    const min = parseInt(field.getAttribute("min"), 10);
    if (field.type !== "number" && min && v.length < min) msg = `Minimaal ${min} tekens`;
    if (field.getAttribute("data-validate-type") === "contact") {
      const phone = /^[+\d\s\-().]+$/.test(v) && v.replace(/\D/g, "").length >= 9;
      if (!FORM_EMAIL.test(v) && !phone) msg = "Een e-mailadres of telefoonnummer";
    }
  }
  field.setCustomValidity(msg);
  return !msg && field.checkValidity();
}

function showFormNote(form, text) {
  let note = form.querySelector(".form-note");
  if (!note) {
    note = document.createElement("p");
    note.className = "form-note";
    note.setAttribute("role", "status");
    (form.querySelector("[data-submit]") || form.lastElementChild)?.after(note);
  }
  note.textContent = text;
  clearTimeout(note._t);
  note._t = setTimeout(() => { note.textContent = ""; }, 5000);
}

function initFormValidate(scope = document) {
  scope.querySelectorAll("[data-form-validate] form").forEach((form) => {
    if (form._formValidateDestroy) return;

    let tried = false;
    // Spam: een mens vult nooit binnen 5 seconden een formulier in
    const startedAt = Date.now();
    const fieldsOf = (group) => [...group.querySelectorAll("input, textarea, select")]
      .filter((field) => !["submit", "hidden", "button"].includes(field.type));
    const check = (group) => {
      const ok = fieldsOf(group).map(applyFieldRules).every(Boolean);
      group._touched = true;
      group.classList.toggle("is--error", !ok);
      group.classList.toggle("is--success", ok);
      return ok;
    };
    const submit = () => {
      tried = true;
      const ok = [...form.querySelectorAll("[data-validate]")].map(check).every(Boolean);
      if (!ok) {
        form.querySelector("[data-validate].is--error input, [data-validate].is--error textarea, [data-validate].is--error select")?.focus();
        form._onInvalidSubmit?.();
        return;
      }
      if (Date.now() - startedAt < 5000) {
        showFormNote(form, "Dat ging wel heel snel. Probeer het over een paar seconden nog eens.");
        return;
      }
      if (form._onValidSubmit?.() === false) return;
      applyTurnstileToken(form);
      const submitter = form.querySelector('[type="submit"]');
      if (form.requestSubmit) form.requestSubmit(submitter || undefined);
      else if (submitter) submitter.click();
      else form.submit();
    };

    const onClick = (event) => {
      if (!event.target.closest("[data-submit]")) return;
      event.preventDefault();
      submit();
    };
    // Enter in een veld volgt dezelfde route als de knop
    const onKeyDown = (event) => {
      if (event.key !== "Enter" || event.target.tagName === "TEXTAREA" || event.target.closest("[data-submit]")) return;
      event.preventDefault();
      submit();
    };
    // Tijdens het typen: een veld dat al eens gecontroleerd is meteen terugkoppelen; een veld dat
    // klopt mag ook al groen worden. Een fout komt pas bij het verlaten of bij versturen.
    const onInput = (event) => {
      const group = event.target.closest("[data-validate]");
      if (!group) return;
      if (tried || group._touched) check(group);
      else if (fieldsOf(group).map(applyFieldRules).every(Boolean)) check(group);
    };
    const onLeave = (event) => {
      const group = event.target.closest("[data-validate]");
      if (!group || group.contains(event.relatedTarget)) return;
      if (tried || group._touched || (event.target.value || "").trim()) check(group);
    };

    form.addEventListener("click", onClick);
    form.addEventListener("keydown", onKeyDown);
    form.addEventListener("input", onInput);
    form.addEventListener("change", onInput);
    form.addEventListener("focusout", onLeave);
    form._formValidateDestroy = () => {
      form.removeEventListener("click", onClick);
      form.removeEventListener("keydown", onKeyDown);
      form.removeEventListener("input", onInput);
      form.removeEventListener("change", onInput);
      form.removeEventListener("focusout", onLeave);
      form._formValidateDestroy = null;
    };
  });
}

function destroyFormValidate(scope = document) {
  scope.querySelectorAll("[data-form-validate] form").forEach((form) => form._formValidateDestroy?.());
  destroyContactForm(scope);
  destroyFormTurnstiles(scope);
}

// ==========================================================
// CONTACTFORMULIER — een formulier met [data-form-step]'s, zoals het prototype
// Per stap wisselt de kop links (met een andere sticker) en schuift dat blok op desktop mee naar de stap.
// De ogen in de kop kijken naar waar je typt. Alles goed en op de knop: "Druk maar. Let op de klok."
// Versturen: confetti uit de knop, het formulier gaat weg en Binnen! (de success-staat van Webflow)
// komt binnen. De stickers [data-success-sticker] spatten uit de knop en landen rond de video
// [data-success-video], Remi praat en de klok [data-clock] loopt tot hij begint.
// Mislukt het, dan terug naar het formulier met "Hij kwam niet aan."
// Eigen teksten per stap (optioneel): data-step-title="Regel<br>regel" en data-step-sticker="megafoon".
// Video's per onderwerp: window.STERCQ_VIDEOS = { Branding: "https://…mp4", … } (labels: CONTACT_REPLIES).
// Op desktop krijgt de select een eigen lijst (.contact_dropdown); de select blijft het echte veld.
// ==========================================================

const CONTACT_STEPS = [
  { title: null, sticker: ["shit-geregeld-blok"] },                          // 0: begin (de kop uit Webflow)
  { title: "Eerst even<br>kennismaken.", sticker: ["stercq-he", "smiley"] },
  { title: "Wij bellen<br>gewoon terug.", sticker: ["megafoon"] },
  { title: "Wat mag<br>het worden?", sticker: ["doe-eens-gek"] },
  { title: "Vertel maar,<br>we luisteren.", sticker: ["waargebeurd"] },
  { title: "Druk maar.<br>Let op de klok.", sticker: ["tijd-om-te-knallen"] }, // 5: klaar, op de knop
  { title: "Hij kwam<br>niet aan.", sticker: ["megafoon"] },                   // 6: niet verstuurd
];

// Per onderwerp (gezocht in de gekozen optie): het label op de video, en de sleutel voor STERCQ_VIDEOS
const CONTACT_REPLIES = [
  { test: /brand|merk/i, label: "Branding" },
  { test: /campagne|video/i, label: "Campagne" },
  { test: /web|shop/i, label: "Website" },
  { test: /social/i, label: "Social media" },
  { test: /./, label: "Vraag" },
];

// Waar de stickers van Binnen! landen: [x, y, breedte] als deel van de video, vanuit het midden van de video
const BINNEN_SPOTS = {
  desk: { stickers: [[-0.82, -0.67, 0.44], [-1.02, -0.14, 0.51], [-0.94, 0.28, 0.48], [1.0, 0.03, 0.49]], eyes: [0.79, -0.4, 0.28] },
  mob: { stickers: [[-0.47, -0.9, 0.32], [-0.57, -0.05, 0.38], [-0.55, 0.22, 0.34], [0.57, 0.15, 0.36]], eyes: [0.55, -0.39, 0.23] },
};
// Staat er nog een placeholder in Webflow, dan deze stickers uit de bibliotheek
const BINNEN_FILL = [["shit-geregeld-blok"], ["megafoon"], ["wereldbol"], ["durf-je-wel"]];

const contactFieldOf = (step) => step.querySelector("input:not([type=submit]):not([type=hidden]), textarea, select");
const whenIdle = (fn) => ("requestIdleCallback" in window ? window.requestIdleCallback(fn, { timeout: 1200 }) : setTimeout(fn, 250));
const COPY_ROT = -6;   // de sticker bij de kop staat iets scheef

// Alle teksten die de kop kan krijgen
function contactTitles(startTitle, steps) {
  return CONTACT_STEPS.map((s, i) => (i === 0 ? startTitle : (i <= 4 && steps[i - 1]?.getAttribute("data-step-title")) || s.title));
}
// De kop krijgt de hoogte van de hoogste tekst die hij kan krijgen: zo schuift er niets als hij wisselt.
// Alle varianten tegelijk in één onzichtbaar blok: één keer meten.
function lockContactHeading(heading, hero, titles) {
  const headWrap = heading?.parentElement;
  if (!heading || !headWrap) return;
  heading.style.minHeight = "";
  // Zo breed als de kop maximaal mag worden (de kolom), niet zo breed als hij nu is
  const room = (hero || headWrap.parentElement || headWrap).clientWidth;
  const box = document.createElement("div");
  box.setAttribute("aria-hidden", "true");
  Object.assign(box.style, { position: "absolute", left: "0px", top: "0px", width: `${room}px`, visibility: "hidden", pointerEvents: "none" });
  titles.forEach((t) => {
    const probe = heading.cloneNode(false);
    probe.removeAttribute("data-tr");
    probe.removeAttribute("id");
    Object.assign(probe.style, { margin: "0px", minHeight: "", position: "static" });
    probe.innerHTML = t;
    box.appendChild(probe);
  });
  headWrap.appendChild(box);
  const max = Math.max(heading.offsetHeight, ...[...box.children].map((p) => p.offsetHeight));
  box.remove();
  heading.style.minHeight = `${Math.ceil(max)}px`;
}
function contactParts(wrap) {
  const grid = wrap.closest(".contact_grid");
  const col = grid ? [...grid.children].find((el) => el.contains(wrap)) || null : null;
  const hero = grid ? [...grid.children].find((el) => el !== col) || null : null;
  const heading = hero?.querySelector("h1, h2, .h1, .h2") || null;
  return { grid, col, hero, heading };
}

// Vóór de binnenkomst (paginawissel of eerste load): alleen wat je ziet. Kleuren van de stappen en de knop,
// en de vaste hoogte van de kop. Al het andere komt pas als de pagina er staat (initContactForm).
function prepareContactForm(scope = document) {
  scope.querySelectorAll("[data-form-validate]").forEach((wrap) => {
    const form = wrap.querySelector("form");
    const steps = form ? [...form.querySelectorAll("[data-form-step]")] : [];
    if (!steps.length || wrap._contactDestroy || wrap.classList.contains("has-steps")) return;
    wrap.classList.add("has-steps");
    steps.forEach((s, i) => s.classList.toggle("is--active", i === 0));
    wrap.classList.toggle("is--complete", steps.map(contactFieldOf).every((f) => !f || applyFieldRules(f)));
    const { hero, heading } = contactParts(wrap);
    if (heading) {
      heading._contactStart = heading.innerHTML;
      lockContactHeading(heading, hero, contactTitles(heading._contactStart, steps));
    }
  });
}

function initContactForm(scope = document) {
  scope.querySelectorAll("[data-form-validate]").forEach((wrap) => {
    const form = wrap.querySelector("form");
    const steps = form ? [...form.querySelectorAll("[data-form-step]")] : [];
    if (!steps.length || wrap._contactDestroy) return;
    dtInBericht(form);
    wrap.classList.add("has-steps");
    const cleanups = [];
    const on = (el, type, fn, opts) => { el.addEventListener(type, fn, opts); cleanups.push(() => el.removeEventListener(type, fn, opts)); };

    const fields = steps.map(contactFieldOf);
    const done = wrap.querySelector(".w-form-done");
    const fail = wrap.querySelector(".w-form-fail");
    const { grid, col, hero, heading } = contactParts(wrap);
    const headWrap = heading?.parentElement || null;
    let stickerSources = null;
    const srcFor = (names) => stickerSrcFor(names, stickerSources || (stickerSources = getStickerSources()));
    const eyesSlot = hero?.querySelector("[data-eyes]") || null;
    const eyesBox = eyesSlot && eyesSlot.parentElement !== headWrap && eyesSlot.parentElement?.children.length === 1
      ? eyesSlot.parentElement : eyesSlot;
    const heroEyes = () => eyesSlot?._eyes || null;
    const submitBox = form.querySelector("[data-submit]");
    const button = submitBox?.querySelector("a, button") || submitBox;
    const btnText = button?.querySelector(".button-052__text") || null;
    const btnLabel = btnText ? btnText.textContent : "";
    const topic = fields.find((f) => f?.tagName === "SELECT") || null;
    const contactField = fields.find((f) => f?.getAttribute("data-validate-type") === "contact") || null;
    const narrow = window.matchMedia("(max-width: 767px)");
    const ctx = document.createElement("canvas").getContext("2d");
    const valid = (f) => !f || applyFieldRules(f);
    const missing = () => fields.filter((f) => !valid(f)).length;
    const ready = () => missing() === 0;
    const sideBySide = () => !!(grid && hero) && getComputedStyle(grid).gridTemplateColumns.trim().split(/\s+/).length > 1;

    let step = 0, token = 0, sent = false, error = false, busy = false, view = "form", lateFail = false;
    let target = null, origin = { x: innerWidth / 2, y: innerHeight / 2 };
    let alive = true, copyStk = null, watching = false, resolveResult = null, resultP = null, binnenTl = null, cancelBinnen = null;

    const bursts = done ? [...done.querySelectorAll("[data-success-sticker]")] : [];
    const doneEyes = done?.querySelector("[data-eyes]") || null;
    const burstEls = () => [...bursts, doneEyes].filter(Boolean);

    // Binnen! komt binnen zoals een pagina: zonder eigen data-tr krijgt het de standaard
    if (done) {
      const setTr = (el, v, extra = {}) => {
        if (!el || el.hasAttribute("data-tr")) return;
        el.setAttribute("data-tr", v);
        Object.entries(extra).forEach(([k, val]) => el.setAttribute(k, val));
      };
      done.querySelectorAll("h1, h2, h3, p").forEach((el) => setTr(el, "lines"));
      const media = done.querySelector("[data-success-video]");
      setTr(media && (media.tagName === "IMG" || media.tagName === "VIDEO") ? media.parentElement : media, "media", { "data-in": "slap", "data-out": "pop" });
      done.querySelectorAll(".button-052").forEach((el) => setTr(el, "pop"));
    }
    // Wat pas bij versturen nodig is (de video, de stickers van Binnen!, de eigen uitklaplijst) komt
    // als de browser even niets te doen heeft, niet tijdens de binnenkomst
    let reply = null, extrasDone = false;
    const extras = () => {
      if (extrasDone || !alive) return;
      extrasDone = true;
      bursts.forEach((st, i) => {
        if (isPlaceholderImg(st) && BINNEN_FILL[i]) { const s = srcFor(BINNEN_FILL[i]); if (s) st.src = s; }
      });
      reply = contactReply(done);
      if (topic?.value) reply?.prepare(topic.value);
      if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
        form.querySelectorAll("[data-form-step] select").forEach((select) => cleanups.push(enhanceSelect(select)));
      }
    };
    cleanups.push(() => reply?.destroy());

    // De klok in Binnen!: loopt vanaf de klik tot Remi begint te praten
    // (opnieuw zoeken als de regels van de tekst gesplitst zijn: dan is het een ander element)
    let clockEl = null, clockOn = false, t0 = 0;
    const clockTick = () => {
      if (!clockEl?.isConnected) clockEl = done?.querySelector("[data-clock]") || null;
      if (clockEl) clockEl.textContent = ((performance.now() - t0) / 1000).toFixed(2).replace(".", ",");
    };
    const startClock = () => { t0 = performance.now(); clockTick(); if (!clockOn) { clockOn = true; gsap.ticker.add(clockTick); } };
    const stopClock = () => { if (!clockOn) return; clockOn = false; gsap.ticker.remove(clockTick); clockTick(); };
    cleanups.push(() => { if (clockOn) gsap.ticker.remove(clockTick); });


    // De kop: per stap een andere tekst, regel voor regel
    // De oorspronkelijke kop (bewaard in de voorbereiding, vóór de transitie hem in regels zette)
    const startTitle = heading ? heading._contactStart ?? heading.innerHTML : "";
    const titles = contactTitles(startTitle, steps);
    const titleFor = (idx) => titles[idx];
    const stickerFor = (idx) => {
      const own = idx >= 1 && idx <= 4 ? steps[idx - 1]?.getAttribute("data-step-sticker") : null;
      return own ? [own] : CONTACT_STEPS[idx].sticker;
    };
    const split = () => {
      if (!heading || !window.SplitText) return;
      heading._split?.revert();
      heading._split = SplitText.create(heading, { type: "lines", mask: "lines", linesClass: "tr-line" });
    };

    // De ogen: geen muis volgen, maar kijken naar waar je typt
    const takeEyes = () => { const e = heroEyes(); if (e) eyesFollowers.delete(e); };
    takeEyes();
    cleanups.push(() => { const e = heroEyes(); if (e) eyesFollowers.add(e); });
    if (eyesBox) {
      const old = eyesBox.getAttribute("style");
      Object.assign(eyesBox.style, { position: "absolute", left: "0px", top: "0px", right: "auto", bottom: "auto", margin: "0px" });
      cleanups.push(() => {
        gsap.killTweensOf(eyesBox);
        if (old == null) eyesBox.removeAttribute("style"); else eyesBox.setAttribute("style", old);
      });
    }

    // De ogen staan verborgen (CSS) tot ze op hun plek staan, dan springen ze erop
    let eyesShown = false;
    function showEyes() {
      if (!alive || eyesShown || !eyesSlot) return;
      eyesShown = true;
      if (reducedMotion) gsap.set(eyesSlot, { autoAlpha: 1 });
      else gsap.fromTo(eyesSlot, { autoAlpha: 0, scale: 0 }, { autoAlpha: 1, scale: 1, duration: 0.5, ease: POP_EASE });
    }
    if (eyesSlot) cleanups.push(() => { gsap.killTweensOf(eyesSlot); gsap.set(eyesSlot, { clearProps: "opacity,visibility,transform" }); });

    // De kop houdt de hoogte van zijn hoogste tekst (zie lockContactHeading)
    const lockHeading = () => lockContactHeading(heading, hero, titles);
    if (heading) cleanups.push(() => { heading.style.minHeight = ""; });

    // Vlak achter de laatste regel van de kop
    function placeEyes(instant) {
      const lines = heading?._split?.lines;
      const op = eyesBox?.offsetParent;
      if (!eyesBox || !op || !lines?.length) return;
      const or = op.getBoundingClientRect();
      const colRight = (hero || headWrap).getBoundingClientRect().right;
      const fs = parseFloat(getComputedStyle(heading).fontSize);
      const w = eyesBox.offsetWidth, h = eyesBox.offsetHeight;
      const desk = sideBySide();
      const gap = fs * (desk ? 0.22 : 0.15);
      const maxRight = desk ? colRight + 24 + w : colRight;
      // Achter de laatste regel; past dat niet, dan achter een regel erboven met ruimte; anders rechtsboven de kop
      const spots = [...lines].map((line) => {
        const range = document.createRange();
        range.selectNodeContents(line);
        return { tr: range.getBoundingClientRect(), mr: line.parentElement.getBoundingClientRect() };
      });
      // Een plek is goed als de ogen erin passen en over geen enkele regel tekst vallen
      const clear = (left, top) => spots.every(({ tr, mr }) => left + 4 >= tr.right || left + w - 4 <= tr.left || top + 4 >= mr.bottom || top + h - 4 <= mr.top);
      // Achter een regel erboven: niet lager dan de regel eronder begint, zodat ze naast de kop passen en niet onder het menu vallen
      const fit = spots.map(({ tr, mr }, i) => ({
        left: tr.right + gap,
        top: Math.min(mr.top + (mr.height - h) / 2 + fs * 0.1, i < spots.length - 1 ? spots[i + 1].mr.top - h + 2 : Infinity),
      })).reverse().find((c) => c.left + w <= maxRight && clear(c.left, c.top));
      let x, y;
      if (fit) {
        x = fit.left - or.left;
        y = fit.top - or.top;
      } else {
        // Rechtsboven, helemaal boven de eerste regel
        x = colRight - w - or.left;
        y = Math.min(...spots.map(({ tr }) => tr.top)) - h - 2 - or.top;
      }
      if (instant || reducedMotion) { gsap.killTweensOf(eyesBox, "x,y"); gsap.set(eyesBox, { x, y }); }
      else gsap.to(eyesBox, { x, y, duration: 0.7, ease: "power3.inOut", overwrite: "auto", onUpdate: look });
    }

    function caretPoint(input) {
      const r = input.getBoundingClientRect();
      const cs = getComputedStyle(input);
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const pos = input.selectionStart == null ? input.value.length : input.selectionStart;
      const w = Math.min(r.width, (parseFloat(cs.paddingLeft) || 0) + ctx.measureText(input.value.slice(0, pos)).width);
      return [r.left + w, r.top + r.height * 0.45];
    }

    function look() {
      const e = heroEyes();
      if (!e || !alive || view !== "form") return;
      if (sent) { e.lookAtYou(); return; }
      if (!target) { if (heading) e.lookAtEl(heading, 0.3, 0.55); return; }
      if (target === button) { e.lookAtEl(button, 0.25, 0.5); return; }
      if (target.tagName === "INPUT") { const [x, y] = caretPoint(target); e.lookAt(x, y); return; }
      e.lookAtEl(target, 0.12, 0.4);
    }


    // Desktop: het blok links blijft in beeld terwijl je door het formulier scrolt (sticky), zonder zelf te bewegen
    if (hero) {
      const old = hero.getAttribute("style");
      const stick = () => {
        if (sideBySide()) Object.assign(hero.style, { position: "sticky", top: `${Math.max(headerEl?.offsetHeight || 0, 80) + 72}px`, alignSelf: "start" });
        else Object.assign(hero.style, { position: "", top: "", alignSelf: "" });
      };
      stick();
      on(window, "resize", stick);
      cleanups.push(() => { if (old == null) hero.removeAttribute("style"); else hero.setAttribute("style", old); });
    }



    // Sticker bij de kop: de oude springt eraf, de nieuwe wordt erop geplakt
    function makeSticker(names) {
      const src = srcFor(names);
      if (!src || !headWrap) return null;
      const el = document.createElement("img");
      el.className = "contact_copy_sticker";
      el.src = src;
      el.alt = "";
      el.draggable = false;
      el.setAttribute("aria-hidden", "true");
      headWrap.appendChild(el);
      return el;
    }
    function popIn(el, delay = 0) {
      if (!el) return;
      if (reducedMotion) { gsap.set(el, { autoAlpha: 1 }); return; }
      gsap.fromTo(el, { scale: 1.6, autoAlpha: 0, rotation: rnd(-28, 28) },
        { scale: 1, autoAlpha: 1, rotation: COPY_ROT, duration: 0.55, ease: "back.out(2.4)", delay });
    }
    function swapSticker(names) {
      const old = copyStk;
      copyStk = makeSticker(names);
      if (copyStk) gsap.set(copyStk, { autoAlpha: 0 });
      if (old) {
        gsap.killTweensOf(old);
        if (reducedMotion) old.remove();
        else gsap.to(old, { keyframes: [
          { scale: 1.12, duration: 0.1, ease: "power2.out" },
          { scale: 0, rotation: "+=" + rnd(-35, 35), duration: 0.28, ease: "back.in(2.4)" },
        ], onComplete: () => old.remove() });
      }
      if (!heading) popIn(copyStk);              // anders springt hij erop als de nieuwe kop er staat (swapText)
    }
    cleanups.push(() => headWrap?.querySelectorAll(".contact_copy_sticker").forEach((el) => { gsap.killTweensOf(el); el.remove(); }));

    function swapText(markup) {
      if (!heading) return;
      const my = ++token;
      const replace = () => {
        if (my !== token || !alive) return;
        heading._split?.revert();
        heading._split = null;
        heading.innerHTML = markup;
        split();
        placeEyes(false);
        if (heading._split && !reducedMotion) gsap.fromTo(heading._split.lines, { yPercent: -112 }, { yPercent: 0, duration: 0.75, ease: "power4.out", stagger: 0.06 });
        popIn(copyStk, reducedMotion ? 0 : 0.3);
      };
      const cur = heading._split?.lines || [];
      if (!cur.length || reducedMotion) { replace(); return; }
      gsap.killTweensOf(cur);
      gsap.to(cur, { yPercent: 112, duration: 0.32, ease: "power3.in", stagger: 0.04, onComplete: replace });
    }

    function applyActive() {
      steps.forEach((s, i) => {
        s.classList.toggle("is--active", step <= 4 && i === Math.max(1, step) - 1);
        s.classList.remove("is--done");
      });
    }
    // Alles goed ingevuld: de knop wordt paars
    function updateStatus() { wrap.classList.toggle("is--complete", ready()); }
    function setStep(idx) {
      if (idx < 6 && error) error = false;
      if (idx === step) { look(); return; }
      step = idx;
      applyActive();
      swapSticker(stickerFor(idx));
      swapText(titleFor(idx));
      look();
    }

    // Versturen terwijl er nog iets mist: initFormValidate springt naar het veld, de knop schudt even nee
    form._onInvalidSubmit = () => {
      if (reducedMotion || !button) return;
      gsap.fromTo(button, { x: -8 }, { x: 0, duration: 0.6, ease: "elastic.out(1.4, 0.25)", clearProps: "x" });
    };

    on(form, "focusin", (event) => {
      if (sent) return;
      const s = event.target.closest("[data-form-step]");
      if (s) { target = event.target; setStep(steps.indexOf(s) + 1); }
      else if (submitBox?.contains(event.target) && ready()) { target = button; setStep(5); }
    });
    on(form, "focusout", () => {
      setTimeout(() => { if (alive && !form.contains(document.activeElement)) { target = null; look(); } }, 0);
    });
    ["input", "change", "keyup", "click"].forEach((type) => on(form, type, (event) => {
      if (sent) return;
      if (event.target.closest?.("[data-form-step]")) { target = event.target; look(); }
      if (type === "input" || type === "change") updateStatus();
      if (type === "change" && event.target === topic) reply?.prepare(topic.value);   // video alvast laden
    }));
    if (submitBox) on(submitBox, "pointerenter", () => { if (!sent && ready()) { target = button; setStep(5); } });
    on(window, "scroll", () => {
      look();
      if (watching && reply) doneEyes?._eyes?.lookAtEl(reply.fig, 0.5, 0.45);
    }, { passive: true });
    let rz = 0, lastW = window.innerWidth;
    on(window, "resize", () => {
      if (window.innerWidth === lastW) return;
      lastW = window.innerWidth;
      cancelAnimationFrame(rz);
      rz = requestAnimationFrame(() => {
        if (!alive) return;
        if (view === "binnen") { placeBursts(); return; }
        split();
        lockHeading();
        placeEyes(true);
        look();
      });
    });

    // Na een paginawissel zet Webflow de spamcheck (Turnstile) niet opnieuw goed neer: dat doen we zelf
    if (document.documentElement.classList.contains("is-transitioning")) contactTurnstile(form, cleanups);

    whenIdle(extras);

    // Na een paginawissel staat de kop al in regels (de transitie deed dat): die houden we
    if (!heading?._split) split();
    applyActive();
    updateStatus();
    if (heading && !heading.style.minHeight) lockHeading();
    // Ogen en sticker pas als de kop in beeld staat: dan meten, plaatsen en erop. Zo doet het begin
    // (en het einde van een paginawissel) zo min mogelijk tegelijk.
    if (headWrap) {
      const io2 = new IntersectionObserver(([entry]) => {
        if (!entry.isIntersecting) return;
        io2.disconnect();
        gsap.delayedCall(0.05, () => { if (!alive) return; placeEyes(true); showEyes(); look(); });
        // De sticker eerst laden en dan pas laten springen: anders is de sprong al voorbij als hij binnen is
        if (step !== 0 || sent || copyStk) return;
        const first = copyStk = makeSticker(stickerFor(0));
        if (!first) return;
        gsap.set(first, { autoAlpha: 0 });
        const pop = () => gsap.delayedCall(0.12, () => { if (alive && copyStk === first) popIn(first); });
        (first.decode ? first.decode() : Promise.resolve()).then(pop, pop);
      }, { threshold: 0.3 });
      io2.observe(headWrap);
      cleanups.push(() => io2.disconnect());
    } else showEyes();
    // Lettertype nog niet binnen: als het er is, de regels en de hoogte opnieuw meten
    if (document.fonts && document.fonts.status !== "loaded") {
      document.fonts.ready.then(() => { if (alive && view === "form") { split(); lockHeading(); if (eyesShown) placeEyes(true); } });
    }

    // ---------- Versturen ----------
    const moving = () => [...steps, submitBox].filter(Boolean);
    const shown = (el) => !!el && getComputedStyle(el).display !== "none";
    const settle = (r) => { if (resolveResult) { resolveResult(r); resolveResult = null; } };
    // Webflow laat de success- of fout-staat zien; Binnen! tonen we zelf, als het formulier weg is
    const mo = new MutationObserver(() => {
      if (view === "form" && sent) {
        if (shown(done)) { done.style.display = "none"; form.style.display = ""; settle("ok"); }
        else if (shown(fail)) settle("fail");
      } else if (view === "binnen" && shown(fail) && !lateFail) {
        // Webflow verbergt Binnen! en toont het formulier al: dat terugdraaien, wij gaan zelf netjes terug
        lateFail = true;
        done.style.display = "block";
        form.style.display = "none";
        if (busy) { binnenTl?.kill(); cancelBinnen?.(); }
        else backToForm(true);
      }
    });
    [done, fail].filter(Boolean).forEach((el) => mo.observe(el, { attributes: true, attributeFilter: ["style", "class"] }));
    cleanups.push(() => mo.disconnect());

    form._onValidSubmit = () => {
      if (sent || busy) return false;
      sent = true; busy = true; lateFail = false; target = null;
      extras();
      applyTurnstileToken(form);
      if (fail) fail.style.display = "none";     // een oude foutmelding van een vorige poging telt niet meer
      token++;                                   // een kop- of stickerwissel die nog loopt (muis op de knop) niet meer afmaken
      wrap.classList.add("is--sent");
      if (btnText) btnText.textContent = "Verstuurd";
      heroEyes()?.lookAtYou();
      const r = (button || form).getBoundingClientRect();
      origin = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      startClock();
      reply?.prepare(topic?.value);
      reply?.unlock();                                        // nog in de klik: dan mag de video straks met geluid
      contactConfetti(origin.x, origin.y);
      resultP = new Promise((res) => { resolveResult = res; });
      run();
      return true;
    };

    async function run() {
      lenis?.stop();
      // Tegelijk met het weggaan rustig naar boven, waar Binnen! komt (dan schuift ook de footer uit beeld)
      await Promise.all([leaveForm(), scrollUp()]);
      // Niet op Webflow wachten: Binnen! komt meteen. Mislukt het alsnog, dan terug naar het formulier.
      const first = await Promise.race([resultP, Promise.resolve("pending")]);
      resolveResult = null;
      if (!alive) return;
      if (first === "fail") { await backToForm(true, true); return; }
      await showBinnen();
      busy = false;
      if (lateFail) backToForm(true);
    }

    function leaveForm() {
      const tl = gsap.timeline();
      if (reducedMotion) return tl;
      if (hero) tl.add(pageOut(hero), 0);
      const lines = heading?._split?.lines || [];
      if (lines.length) { gsap.killTweensOf(lines); tl.to(lines, { yPercent: 140, duration: 0.42, ease: "power3.in", stagger: 0.035 }, 0.04); }
      // Ook een sticker die net wisselde (de nieuwe kan nog wachten om erop te springen)
      const stks = headWrap ? [...headWrap.querySelectorAll(".contact_copy_sticker")] : [];
      gsap.killTweensOf(stks);
      if (stks.length) tl.to(stks, { scale: 0, autoAlpha: 0, duration: 0.3, ease: "back.in(2)" }, 0);
      if (eyesBox) tl.to(eyesBox, { scale: 0, duration: 0.3, ease: "back.in(2)", overwrite: "auto" }, 0);
      tl.to(moving(), { clipPath: "inset(0% 0% 100% 0%)", duration: 0.45, ease: "power3.in", stagger: 0.05, overwrite: "auto" }, 0);
      return tl;
    }

    // Waar Binnen! komt: staat het formulier in het eerste scherm, dan de bovenkant van de pagina
    function topTarget() {
      const gTop = (grid || wrap).getBoundingClientRect().top + window.scrollY;
      return gTop < window.innerHeight * 0.8 ? 0 : Math.max(0, gTop - (headerEl?.offsetHeight || 0) - 24);
    }
    function scrollUp() {
      const top = topTarget();
      if (reducedMotion || Math.abs(window.scrollY - top) < 2) return Promise.resolve();
      return new Promise((resolve) => {
        if (lenis) lenis.scrollTo(top, { duration: 0.75, easing: (t) => 1 - Math.pow(1 - t, 3), force: true, lock: true, onComplete: resolve });
        else { window.scrollTo({ top, behavior: "smooth" }); setTimeout(resolve, 750); }
        setTimeout(resolve, 1000);   // vangnet
      });
    }
    // Het laatste stukje (of alles, zonder animatie) meteen
    function toTop() {
      const top = topTarget();
      if (Math.abs(window.scrollY - top) < 2) return;
      if (lenis) lenis.scrollTo(top, { immediate: true, force: true });
      window.scrollTo(0, top);
    }
    const clearTr = (c) => {
      const els = [...c.querySelectorAll("[data-tr], .tr-line")];
      gsap.killTweensOf(els);
      gsap.set(els, { clearProps: "opacity,visibility,transform,clipPath" });
    };

    // Stickers rond de video: plek en maat ten opzichte van de video
    function placeBursts() {
      const media = reply?.fig || done?.querySelector("[data-success-video]");
      if (!media || !done || !shown(done)) return;
      const set = narrow.matches ? BINNEN_SPOTS.mob : BINNEN_SPOTS.desk;
      const mr = media.getBoundingClientRect();
      const title = done.querySelector("h1, h2, h3");
      const put = (el, spot) => {
        const op = el.offsetParent;
        if (!op || !spot) return;
        const [fx, fy, fw] = spot;
        const or = op.getBoundingClientRect();
        const w = fw * mr.width;
        const cx = gsap.utils.clamp(8 + w / 2, window.innerWidth - 8 - w / 2, mr.left + mr.width / 2 + fx * mr.width);
        Object.assign(el.style, {
          left: `${cx - or.left}px`,
          top: `${mr.top + mr.height / 2 + fy * mr.height - or.top}px`,
          right: "auto", bottom: "auto", width: `${w}px`,
        });
        gsap.set(el, { xPercent: -50, yPercent: -50 });
      };
      bursts.forEach((el, i) => {
        if (i === 0 && title) {
          // Op de kop, linksboven: half eroverheen, zoals in het ontwerp
          const tr = title.getBoundingClientRect();
          const w = set.stickers[0][2] * mr.width;
          const op = el.offsetParent;
          if (!op) return;
          const or = op.getBoundingClientRect();
          const cx = gsap.utils.clamp(8 + w / 2, window.innerWidth - 8 - w / 2, tr.left + w * 0.1);
          Object.assign(el.style, { left: `${cx - or.left}px`, top: `${tr.top - or.top - w * 0.22}px`, right: "auto", bottom: "auto", width: `${w}px` });
          gsap.set(el, { xPercent: -50, yPercent: -50 });
          return;
        }
        put(el, set.stickers[i]);
      });
      if (doneEyes) put(doneEyes, set.eyes);
    }
    function burstPrep() {
      burstEls().forEach((el) => {
        const rest = base(el);
        gsap.set(el, { x: 0, y: 0, scale: 1, rotation: rest, autoAlpha: 1 });
        const r = el.getBoundingClientRect();
        gsap.set(el, { x: origin.x - (r.left + r.width / 2), y: origin.y - (r.top + r.height / 2), scale: 0.15, rotation: rest + rnd(-120, 120), autoAlpha: 0 });
      });
    }
    function burstIn(tl, at) {
      burstEls().forEach((el, i) => {
        const d = rnd(0.9, 1.15), t = at + i * 0.05, rest = base(el);
        tl.set(el, { autoAlpha: 1 }, t)
          .to(el, { x: 0, duration: d, ease: "power3.out" }, t)
          .to(el, { y: 0, duration: d, ease: "back.out(1.5)" }, t)
          .to(el, { scale: 1, duration: d * 0.55, ease: "back.out(2.4)" }, t)
          .to(el, { rotation: rest, duration: d * 1.2, ease: "elastic.out(1, 0.5)" }, t);
      });
    }
    // De ogen in Binnen! kijken naar de video zolang Remi praat
    function watch(onn) {
      const e = doneEyes?._eyes;
      if (!e || !reply) return;
      watching = onn;
      if (onn) { eyesFollowers.delete(e); e.lookAtEl(reply.fig, 0.5, 0.45); }
      else { eyesFollowers.add(e); e.lookAtYou(); }
    }

    async function showBinnen() {
      if (!done) return;
      view = "binnen";
      // Niets mag springen. Is Binnen! korter dan het formulier, dan blijft de oude hoogte staan (anders
      // schuift de footer omhoog in beeld). Is hij hoger, dan groeit het blok vanaf de oude hoogte rustig
      // mee met de binnenkomst, in plaats van in één frame (dan sprong alles eronder omlaag).
      const fromH = grid ? grid.offsetHeight : 0;
      if (hero) hero.style.display = "none";
      form.style.display = "none";
      if (col) col.style.gridColumn = "1 / -1";
      grid?.classList.add("is--sent");
      done.style.display = "block";
      gsap.set(done, { autoAlpha: 1 });
      if (grid) {
        gsap.killTweensOf(grid, "height");
        grid.style.minHeight = "";
        grid.style.height = "";
        const toH = grid.offsetHeight;
        if (toH <= fromH + 1) grid.style.minHeight = `${fromH}px`;
        else if (!reducedMotion) {
          gsap.fromTo(grid, { height: fromH }, {
            height: toH, duration: 0.9, ease: "power3.inOut", clearProps: "height",
            onComplete: () => { if (alive) whenIdle(() => ScrollTrigger.refresh()); },
          });
        }
      }
      toTop();
      clearTr(done);
      unsplitAll(done);
      splitAll(done, { near: false });
      placeBursts();
      setInitialStates(done);
      // De rest van de pagina (footer) is verschoven: de scrollposities opnieuw meten als het rustig is
      whenIdle(() => ScrollTrigger.refresh());
      const tl = pageIn(done);
      binnenTl = tl;
      if (reducedMotion) gsap.set(burstEls(), { x: 0, y: 0, scale: 1, autoAlpha: 1 });
      else { burstPrep(); burstIn(tl, 0.1); }
      const title = done.querySelector("h1, h2, h3");
      if (title) { title.setAttribute("tabindex", "-1"); title.focus({ preventScroll: true }); }
      tl.call(() => {
        if (reply) reply.play({ start: () => { stopClock(); watch(true); }, end: () => watch(false) });
        else stopClock();
      }, null, reducedMotion ? 0 : 0.4);
      tl.call(() => lenis?.start(), null, Math.min(0.6, tl.duration()));
      await new Promise((resolve) => { cancelBinnen = resolve; tl.then(resolve); });
      binnenTl = null;
      cancelBinnen = null;
      lenis?.start();
    }

    async function backToForm(err, skipOut) {
      busy = true;
      lenis?.stop();
      stopClock();
      if (view === "binnen" && !skipOut && done) {
        reply?.stop();
        watch(false);
        done.style.display = "block";              // Webflow verbergt hem bij een fout al: eerst netjes weg laten gaan
        const out = pageOut(done);
        out.to(burstEls(), { scale: 0, duration: 0.3, ease: "back.in(2)", overwrite: "auto" }, 0);
        await out;
      }
      reply?.stop();
      watch(false);
      if (done) done.style.display = "none";
      view = "form";
      form.style.display = "";
      if (hero) { hero.style.display = ""; clearTr(hero); }
      if (col) col.style.gridColumn = "";
      if (grid) {
        gsap.killTweensOf(grid, "height");
        grid.style.minHeight = "";
        grid.style.height = "";
      }
      grid?.classList.remove("is--sent");
      gsap.set(moving(), { clearProps: "clipPath" });
      toTop();
      reset(err);
      if (!reducedMotion) {
        if (hero) setInitialStates(hero);
        const tl = hero ? pageIn(hero) : gsap.timeline();
        const lines = heading?._split?.lines || [];
        if (lines.length) tl.fromTo(lines, { yPercent: -112 }, { yPercent: 0, duration: 0.85, ease: "power4.out", stagger: 0.06 }, 0);
        if (eyesBox) tl.fromTo(eyesBox, { scale: 0 }, { scale: 1, duration: 0.5, ease: POP_EASE }, 0.3);
        if (copyStk) tl.fromTo(copyStk, { scale: 1.6, autoAlpha: 0, rotation: rnd(-28, 28) }, { scale: 1, autoAlpha: 1, rotation: COPY_ROT, duration: 0.55, ease: "back.out(2.4)" }, 0.35);
        tl.fromTo(moving(), { clipPath: "inset(0% 0% 100% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: 0.6, ease: REVEAL_EASE, stagger: 0.05, clearProps: "clipPath" }, 0.1);
        await tl;
      } else {
        gsap.set([eyesBox, copyStk].filter(Boolean), { scale: 1, autoAlpha: 1 });
      }
      lenis?.start();
      look();
      busy = false;
    }

    // Terug naar het formulier: wat je had ingevuld blijft staan
    function reset(err) {
      sent = false; error = !!err; target = null; token++;
      gsap.killTweensOf([hero, eyesBox].filter(Boolean));
      wrap.classList.remove("is--sent");
      if (btnText) btnText.textContent = err ? "Opnieuw versturen" : btnLabel;
      step = err ? 6 : 0;
      applyActive();
      if (heading) {
        heading._split?.revert();
        heading._split = null;
        heading.innerHTML = titleFor(step);
        split();
      }
      headWrap?.querySelectorAll(".contact_copy_sticker").forEach((el) => el.remove());
      copyStk = makeSticker(stickerFor(step));
      placeEyes(true);
      updateStatus();
    }

    wrap._contactDestroy = () => {
      alive = false;
      if (grid) {
        gsap.killTweensOf(grid, "height");
        grid.style.minHeight = "";
        grid.style.height = "";
      }
      cleanups.forEach((fn) => fn());
      if (heading?._split) { gsap.killTweensOf(heading._split.lines); heading._split.revert(); heading._split = null; heading.innerHTML = startTitle; }
      form._onValidSubmit = null;
      form._onInvalidSubmit = null;
      wrap.classList.remove("has-steps", "is--complete", "is--sent");
      wrap._contactDestroy = null;
    };
  });
}

function destroyContactForm(scope = document) {
  scope.querySelectorAll("[data-form-validate]").forEach((wrap) => wrap._contactDestroy?.());
}

// Select met een eigen lijst eroverheen. Muis, pijltjes, Enter, spatie, Escape en Tab werken.
function enhanceSelect(select) {
  const host = select.parentElement;
  const opts = [...select.options].filter((o) => o.value !== "");
  const list = document.createElement("div");
  list.className = "contact_dropdown";
  list.setAttribute("role", "listbox");
  list.id = `${select.id || "keuze"}-lijst`;
  list.hidden = true;
  opts.forEach((o, i) => {
    const item = document.createElement("div");
    item.className = "contact_dropdown_option";
    item.setAttribute("role", "option");
    item.id = `${list.id}-${i}`;
    item.textContent = o.text;
    list.appendChild(item);
  });
  host.appendChild(list);
  const items = [...list.children];
  select.setAttribute("aria-haspopup", "listbox");
  select.setAttribute("aria-controls", list.id);
  let hover = -1;
  const mark = (i) => {
    hover = i;
    // Eigen classnaam: een losse .is--hover uit Webflow (van de knoppen) zette de optie anders absoluut
    items.forEach((item, j) => item.classList.toggle("is--marked", j === i));
    if (i >= 0) select.setAttribute("aria-activedescendant", items[i].id);
  };
  const open = () => {
    if (!list.hidden) return;
    list.hidden = false;
    host.classList.add("is--open");
    select.setAttribute("aria-expanded", "true");
    mark(Math.max(0, opts.findIndex((o) => o.value === select.value)));
    if (!reducedMotion) gsap.fromTo(list, { clipPath: "inset(0% 0% 100% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: 0.35, ease: REVEAL_EASE, clearProps: "clipPath" });
    // Valt de lijst onder het scherm, dan schuift de pagina zo ver mee dat hij helemaal te zien is
    const over = list.getBoundingClientRect().bottom - (window.innerHeight - 16);
    if (over > 0) {
      const top = window.scrollY + over;
      if (lenis) lenis.scrollTo(top, { duration: 0.45, easing: (t) => 1 - Math.pow(1 - t, 3) });
      else window.scrollTo({ top, behavior: reducedMotion ? "auto" : "smooth" });
    }
  };
  const close = () => {
    if (list.hidden) return;
    list.hidden = true;
    host.classList.remove("is--open");
    select.setAttribute("aria-expanded", "false");
  };
  const choose = (i) => {
    const o = opts[i];
    if (!o) return;
    select.value = o.value;
    items.forEach((item, j) => item.setAttribute("aria-selected", String(j === i)));
    select.dispatchEvent(new Event("input", { bubbles: true }));
    select.dispatchEvent(new Event("change", { bubbles: true }));
    close();
  };
  const onDown = (e) => { e.preventDefault(); select.focus(); if (list.hidden) open(); else close(); };
  const onKey = (e) => {
    if (list.hidden) {
      if (["ArrowDown", "ArrowUp", " ", "Enter"].includes(e.key)) { e.preventDefault(); e.stopPropagation(); open(); }
      return;
    }
    if (e.key === "ArrowDown") { e.preventDefault(); mark(Math.min(items.length - 1, hover + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); mark(Math.max(0, hover - 1)); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.stopPropagation(); choose(hover); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Tab") close();
  };
  const onMove = (e) => { const item = e.target.closest(".contact_dropdown_option"); if (item) mark(items.indexOf(item)); };
  const keep = (e) => e.preventDefault();
  const onPick = (e) => { const item = e.target.closest(".contact_dropdown_option"); if (item) choose(items.indexOf(item)); };
  select.addEventListener("mousedown", onDown);
  select.addEventListener("keydown", onKey);
  select.addEventListener("blur", close);
  list.addEventListener("mousemove", onMove);
  list.addEventListener("mousedown", keep);
  list.addEventListener("click", onPick);
  return () => {
    select.removeEventListener("mousedown", onDown);
    select.removeEventListener("keydown", onKey);
    select.removeEventListener("blur", close);
    list.remove();
    host.classList.remove("is--open");
  };
}

const isPlaceholderImg = (img) => img?.tagName === "IMG" && /placeholder/i.test(img.getAttribute("src") || "");
// Eerste sticker uit de bibliotheek waarvan de bestandsnaam een van deze namen bevat
function stickerSrcFor(names, sources = getStickerSources()) {
  for (const name of names) {
    const hit = sources.find((s) => s.src && s.src.split("/").pop().includes(name));
    if (hit) return hit.src;
  }
  return null;
}

// Turnstile (de spamcheck van Webflow) na een paginawissel: Webflow kijkt maar één keer bij het laden van de
// site of er een formulier met spamcheck is, en tekent het vakje daarna niet meer (hij wacht op een jQuery-"ready"
// die in jQuery 3 nooit meer komt). Gevolg: de verzendknop bleef uit. Dus: script laden (één keer), zelf het
// vakje in het formulier tekenen en het token aan Webflow geven. Het token gaat als veld mee.
// lazy: pas tekenen als het formulier bijna in beeld is (zoals Webflow zelf doet), voor de nieuwsbrief onderaan.
const TS_SRC = "challenges.cloudflare.com/turnstile";
function ownTurnstile(form, cleanups, { lazy = false } = {}) {
  const key = form.closest("[data-turnstile-sitekey]")?.getAttribute("data-turnstile-sitekey");
  if (!key || form._ownTurnstile) return;
  form._ownTurnstile = true;
  form.setAttribute("data-wf-no-turnstile", "");          // Webflow's eigen (kapotte) poging overslaan
  const box = document.createElement("div");
  box.className = "contact_turnstile";
  form.appendChild(box);
  let id = null;
  let io = null;
  let poll = null;
  const render = () => {
    if (!box.isConnected || id != null || !window.turnstile?.render) return;
    id = window.turnstile.render(box, {
      sitekey: key,
      callback: (token) => {
        form._turnstileToken = token;
        applyTurnstileToken(form);
      },
      // Een token verloopt na een paar minuten: dan een nieuwe halen
      "expired-callback": () => {
        form._turnstileToken = null;
        try { window.turnstile.reset(id); } catch (e) { /* al weg */ }
      },
    });
  };
  const load = () => whenIdle(() => {
    if (!box.isConnected) return;
    if (window.turnstile?.render) { render(); return; }
    let script = document.querySelector(`script[src*="${TS_SRC}"]`);
    if (!script) {
      script = document.createElement("script");
      script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      script.async = true;
      document.head.appendChild(script);
    }
    script.addEventListener("load", render, { once: true });
    poll = setInterval(() => { if (window.turnstile?.render || !box.isConnected) { clearInterval(poll); render(); } }, 300);
  });
  // lazy (de nieuwsbrief): pas laden als iemand het formulier aanraakt. Turnstile rekent bij het tekenen even
  // flink (in Safari op dezelfde draad als de pagina): bij het binnenscrollen haperde dan de boog en de footer.
  // Een e-mailadres typen duurt langer dan de check, dus de knop staat op tijd aan.
  const wake = () => { unwake(); load(); };
  const unwake = () => ["focusin", "pointerdown", "touchstart", "keydown"].forEach((t) => form.removeEventListener(t, wake));
  if (lazy) ["focusin", "pointerdown", "touchstart", "keydown"].forEach((t) => form.addEventListener(t, wake, { passive: true }));
  else load();
  cleanups.push(() => {
    unwake();
    io?.disconnect();
    clearInterval(poll);
    // Staat de pagina al niet meer in beeld, dan heeft releaseTurnstiles hem al afgemeld
    try { if (id != null && box.isConnected) window.turnstile?.remove(id); } catch (e) { /* al weg */ }
    box.remove();
    form._ownTurnstile = false;
  });
}

// Bij het weggaan van een pagina: de spamcheck-vakjes (van Webflow en van ons) bij Turnstile afmelden terwijl
// ze nog in de pagina staan. Later, als de oude pagina al weg was, gaf Turnstile "Cannot find widget".
function releaseTurnstiles(container) {
  const ts = window.turnstile;
  if (!ts?.remove || !container) return;
  container.querySelectorAll('input[name="cf-turnstile-response"]').forEach((input) => {
    const id = (input.id || "").replace(/_response$/, "");
    if (!id || !input.isConnected) return;
    try { ts.remove(id); } catch (e) { /* al weg */ }
  });
}
const contactTurnstile = (form, cleanups) => ownTurnstile(form, cleanups);

// Alle andere formulieren met spamcheck (de nieuwsbrief) na een paginawissel: hetzelfde, maar pas tekenen als
// iemand het formulier aanraakt. Bij de eerste load doet Webflow het zelf goed.
function initFormTurnstiles(scope = document) {
  if (!document.documentElement.classList.contains("is-transitioning")) return;
  scope.querySelectorAll("form").forEach((form) => {
    if (form._ownTurnstile || form.hasAttribute("data-wf-no-turnstile")) return;
    if (!form.closest("[data-turnstile-sitekey]")) return;
    form._tsCleanups = [];
    ownTurnstile(form, form._tsCleanups, { lazy: true });
  });
}
function destroyFormTurnstiles(scope = document) {
  scope.querySelectorAll("form").forEach((form) => {
    form._tsCleanups?.splice(0).forEach((fn) => fn());
    form._tsCleanups = null;
  });
}

// Bij de eerste load tekent Webflow de spamcheck van de nieuwsbrief zelf, precies als je daar aankomt (200px ervoor).
// Dat is zwaar en gaf in Safari een haper op de boog. Dus ook hier: pas tekenen als iemand het formulier aanraakt.
// Ook voor het bordspel op de Durfladder: die spamcheck begon precies tijdens de confetti van de kop eronder.
function lazyTurnstile() {
  const ts = window.turnstile;
  if (!ts?.render || ts._lazy) return;
  const render = ts.render;
  const lazy = function (box, options) {
    const form = box?.closest?.("form");
    if (!form || form._ownTurnstile || form._tsTouched || !(form.closest("#bordspel") || form.closest("section")?.querySelector(".radial_marquee"))) {
      return render.call(ts, box, options);
    }
    const wrap = form.closest(".w-form");
    wrap?.classList.remove("w-form-loading");
    form._tsWake = () => { form._tsWake = null; if (box.isConnected) render.call(ts, box, options); };
    return undefined;
  };
  try { ts.render = lazy; ts._lazy = true; } catch (e) { /* dan zoals Webflow het doet */ }
}

// Webflow laadt bij elke herstart (na elke paginawissel) het Turnstile-script opnieuw: na een rondje stond het er
// negen keer, met waarschuwingen in de console. Staat het er al, dan voegen we het niet nog eens toe en krijgt
// Webflow meteen zijn "geladen".
function guardTurnstileScript() {
  const head = document.head;
  if (!head || head._tsGuard) return;
  head._tsGuard = true;
  ["focusin", "pointerdown"].forEach((t) => document.addEventListener(t, (e) => {
    const form = e.target?.closest?.("form");
    if (!form || form._tsTouched) return;
    form._tsTouched = true;
    form._tsWake?.();
  }, { capture: true, passive: true }));
  document.querySelector(`script[src*="${TS_SRC}"]`)?.addEventListener("load", lazyTurnstile);
  lazyTurnstile();
  const append = head.appendChild;
  head.appendChild = function (node) {
    const src = node?.tagName === "SCRIPT" ? node.getAttribute("src") || "" : "";
    const existing = src.includes(TS_SRC) ? document.querySelector(`script[src*="${TS_SRC}"]`) : null;
    if (existing) {
      const fire = () => { try { node.onload?.(new Event("load")); } catch (e) { /* niet erg */ } };
      if (window.turnstile) setTimeout(fire, 0);
      else existing.addEventListener("load", fire, { once: true });
      return node;
    }
    if (src.includes(TS_SRC)) node.addEventListener("load", lazyTurnstile);
    return append.call(this, node);
  };
}

// Webflow maakt bij het opnieuw starten (na de paginawissel) nieuwe formulierdata aan: token er (weer) in zetten
function applyTurnstileToken(form) {
  if (!form._turnstileToken) return;
  const d = window.jQuery?.data(form, ".w-form");
  if (d) d.turnstileToken = form._turnstileToken;
  form.querySelectorAll('input[type="submit"]').forEach((b) => { b.disabled = false; b.classList.remove("w-form-loading"); });
}

// Klaar zodra er geen confetti (meer) vliegt, hooguit 2 seconden later
const confettiGone = () => new Promise((resolve) => {
  const until = performance.now() + 2000;
  const look = () => (document.querySelector(".contact_confetti") && performance.now() < until ? setTimeout(look, 120) : resolve());
  look();
});

// Confetti: papiersnippers in de huiskleuren, vanuit de knop
function contactConfetti(x, y) {
  if (reducedMotion) return;
  const layer = document.createElement("div");
  layer.className = "contact_confetti";
  layer.setAttribute("aria-hidden", "true");
  document.body.appendChild(layer);
  const colors = ["#5800ff", "#cb94ff", "#f2c0ff", "#111111"];
  const bits = Array.from({ length: 36 }, (_, i) => {
    const el = document.createElement("i");
    const w = rnd(7, 15), h = rnd(4, 8);
    el.style.cssText = `width:${w}px;height:${h}px;margin:${-h / 2}px 0 0 ${-w / 2}px;background:${colors[i % colors.length]}`;
    layer.appendChild(el);
    const a = (rnd(-165, -15) * Math.PI) / 180, sp = rnd(380, 1050);
    return { el, x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, r: rnd(0, 360), vr: rnd(-760, 760), f: rnd(0, 6) };
  });
  let t = 0;
  const tick = () => {
    const dt = Math.min(1 / 30, gsap.ticker.deltaRatio(60) / 60);
    t += dt;
    bits.forEach((b) => {
      b.vx *= 0.986; b.vy = b.vy * 0.988 + 2300 * dt;
      b.x += b.vx * dt; b.y += b.vy * dt; b.r += b.vr * dt;
      b.el.style.transform = `translate3d(${b.x.toFixed(1)}px,${b.y.toFixed(1)}px,0) rotate(${b.r.toFixed(1)}deg) scaleY(${Math.cos(t * 9 + b.f).toFixed(2)})`;
    });
    if (t > 0.95) layer.style.opacity = Math.max(0, 1 - (t - 0.95) / 0.55).toFixed(2);
    if (t > 1.5) { gsap.ticker.remove(tick); layer.remove(); }
  };
  gsap.ticker.add(tick);
}

// De video van Remi in Binnen!: één per onderwerp, met een voortgangsbalk.
// Laden zodra iemand een onderwerp kiest; het geluid ontgrendelen in de klik op Versturen. Lukt geluid niet,
// dan zonder geluid met de knop "Geluid aan". Geen video (nog): de foto blijft staan.
function contactReply(done) {
  const media = done?.querySelector("[data-success-video]");
  if (!media) return null;
  const fig = media.tagName === "IMG" || media.tagName === "VIDEO" ? media.parentElement : media;
  fig.classList.add("contact_reply");
  let video = media.tagName === "VIDEO" ? media : fig.querySelector("video");
  const own = !video;
  if (own) {
    video = document.createElement("video");
    video.className = "contact_reply_video";
    video.hidden = true;
    fig.appendChild(video);
  }
  video.playsInline = true;
  video.setAttribute("playsinline", "");
  video.preload = "none";
  const baseSrc = own ? "" : video.currentSrc || video.getAttribute("src") || "";
  const ui = document.createElement("div");
  ui.className = "contact_reply_ui";
  ui.innerHTML = '<span class="contact_reply_tag" aria-hidden="true">Remi · <span></span></span>'
    + '<span class="contact_reply_bar" aria-hidden="true" hidden><i></i></span>'
    + '<button type="button" class="contact_sound" hidden>Geluid aan</button>';
  fig.appendChild(ui);
  const labelEl = ui.querySelector(".contact_reply_tag span");
  const bar = ui.querySelector(".contact_reply_bar");
  const barEl = bar.querySelector("i");
  const btn = ui.querySelector(".contact_sound");
  let cur = CONTACT_REPLIES[CONTACT_REPLIES.length - 1], src = "", started = false, unlocking = false, cb = {}, guard = 0;
  labelEl.textContent = cur.label;

  function prepare(value) {
    cur = CONTACT_REPLIES.find((r) => r.test.test(value || "")) || cur;
    labelEl.textContent = cur.label;
    src = (window.STERCQ_VIDEOS || {})[cur.label] || baseSrc;
    if (src) {
      if (video.dataset.src !== src) { video.dataset.src = src; video.src = src; video.preload = "auto"; video.load(); }
    } else if (own && video.dataset.src) {
      video.removeAttribute("src"); delete video.dataset.src; video.load();
    }
  }
  function unlock() {
    if (!src) return;
    unlocking = true;
    video.muted = false;
    video.volume = 0;
    const p = video.play();
    if (p) p.then(() => { if (unlocking) { video.pause(); video.currentTime = 0; } video.volume = 1; unlocking = false; })
      .catch(() => { video.volume = 1; unlocking = false; });
  }
  function onStarted() {
    if (started) return;
    started = true;
    clearTimeout(guard);
    fig.classList.add("is--playing");
    cb.start?.();
  }
  function onEnded() {
    fig.classList.remove("is--playing");
    btn.textContent = "Nog een keer";
    btn.dataset.mode = "replay";
    btn.hidden = false;
    cb.end?.();
  }
  // Geen video (nog): de foto blijft staan, de klok stopt meteen
  function still() {
    if (own) video.hidden = true;
    bar.hidden = true;
    started = true;
    cb.start?.();
    cb.end?.();
  }
  function play(callbacks) {
    if (callbacks) cb = callbacks;
    stop();
    started = false;
    btn.hidden = true;
    barEl.style.transform = "scaleX(0)";
    if (!src) { still(); return; }
    if (own) video.hidden = false;
    bar.hidden = false;
    unlocking = false;
    video.currentTime = 0;
    video.muted = false;
    video.volume = 1;
    guard = setTimeout(() => { if (!started) { video.pause(); still(); } }, 2500);   // laadt niet: dan de foto
    const p = video.play();
    if (p) p.catch(() => {
      video.muted = true;
      video.play().then(() => { btn.textContent = "Geluid aan"; btn.dataset.mode = "sound"; btn.hidden = false; }).catch(() => {});
    });
  }
  function stop() {
    clearTimeout(guard);
    if (!video.paused) video.pause();
    fig.classList.remove("is--playing");
  }
  const onPlaying = () => { if (!unlocking) onStarted(); };
  const onTime = () => {
    if (unlocking || !started || !video.duration) return;
    barEl.style.transform = `scaleX(${video.currentTime / video.duration})`;
  };
  const onBtn = () => {
    if (btn.dataset.mode === "sound") { video.muted = false; btn.hidden = true; return; }
    play();
  };
  video.addEventListener("playing", onPlaying);
  video.addEventListener("timeupdate", onTime);
  video.addEventListener("ended", onEnded);
  btn.addEventListener("click", onBtn);
  function destroy() {
    stop();
    video.removeEventListener("playing", onPlaying);
    video.removeEventListener("timeupdate", onTime);
    video.removeEventListener("ended", onEnded);
    btn.removeEventListener("click", onBtn);
    ui.remove();
    if (own) video.remove();
    fig.classList.remove("contact_reply", "is--playing");
  }
  return { prepare, unlock, play, stop, destroy, fig };
}

// ==========================================================
// TAGS UIT HET CMS
// Eén CMS-veld met komma's ("Brand Strategy, Logo Design") wordt losse regels.
// [data-tags-split] op het tekstelement; elke tag krijgt een kopie van dat element (zelfde klassen).
// Draait vóór de kaartenstapel, zodat de kopieën van de stapel de losse regels al hebben.
// ==========================================================

function splitTags(scope = document) {
  const els = [
    ...(scope.nodeType === 1 && scope.matches("[data-tags-split]") ? [scope] : []),
    ...scope.querySelectorAll("[data-tags-split]"),
  ];
  els.forEach((el) => {
    // Komma's of enters: in het CMS staan ze vaak onder elkaar
    const tags = el.textContent.split(/[,\n]+/).map((t) => t.trim()).filter(Boolean);
    if (!tags.length) {
      el.remove();
      return;
    }
    const frag = document.createDocumentFragment();
    tags.forEach((tag) => {
      const line = el.cloneNode(false);
      line.removeAttribute("data-tags-split");
      line.textContent = tag;
      frag.appendChild(line);
    });
    el.replaceWith(frag);
  });
}

let draggablePromise = null;

// Zelfde versie als de GSAP-core die Webflow laadt
// Werk dat niet tijdens een paginawissel mag gebeuren (een script laden en uitvoeren, iets zwaars opbouwen):
// dan pas als de wissel klaar is (zie barba.hooks.after), anders hapert de binnenkomst
const afterTransitionQueue = [];
function afterTransition(fn) {
  if (!document.documentElement.classList.contains("is-transitioning")) return fn();
  afterTransitionQueue.push(fn);
}

function loadDraggable() {
  if (window.Draggable) return Promise.resolve(window.Draggable);
  if (draggablePromise) return draggablePromise;
  draggablePromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = `https://cdn.jsdelivr.net/npm/gsap@${gsap.version}/dist/Draggable.min.js`;
    script.onload = () => {
      gsap.registerPlugin(window.Draggable);
      resolve(window.Draggable);
    };
    script.onerror = () => {
      draggablePromise = null;
      reject();
    };
    document.head.appendChild(script);
  });
  return draggablePromise;
}

// ==========================================================
// SCROLLSTAPEL (home) — de diensten (.card-stack) en de cases uit het CMS (.dropping-stack) bewegen hetzelfde:
// elke kaart blijft staan (sticky, zie global.css), de volgende schuift eroverheen en de vorige kantelt naar
// achteren weg en wordt donker. Eén GSAP-tijdlijn per kaart, aan de scroll. Eerst deed de browser dit zelf
// (animation-timeline in de embed), los van Lenis: dat liep in Safari niet gelijk met de rest van de pagina.
// ==========================================================
const STACKS = ".card-stack, [data-card-stack], .dropping-stack.is--stapel";
const STACK_AWAY = { rotationX: 25, scale: 0.85, dim: 0.55, perspective: 960 };
const stackItems = (stack) => [...stack.querySelectorAll(".card-stack__item, [data-card-stack-item], [data-dropping-stack-item]")];

// De cases: van losse CMS-lijst naar scrollstapel. Vóór het meten, want de pagina wordt er langer van.
function prepareCaseStack(scope = document) {
  scope.querySelectorAll("[data-dropping-stack-init]").forEach((stack) => stack.classList.add("is--stapel"));
}

// In een kaart krijgt de foto de ruimte die de tekst overlaat, dus een regel tekst meer gaf een lagere foto. De langste
// tekst van de stapel bepaalt nu voor alle kaarten de teksthoogte (--kaart-tekst, zie global.css): elke foto even hoog.
const STACK_TEXT = ".card-stack__item-top, .dropping-stack-card__words";
function initStackText(c) {
  c?.querySelectorAll(STACKS).forEach((stack) => {
    const texts = [...stack.querySelectorAll(STACK_TEXT)];
    if (stack._text || texts.length < 2) return;
    let width = 0;
    const fit = () => {
      stack.style.removeProperty("--kaart-tekst");
      const high = Math.max(...texts.map((el) => el.offsetHeight));
      if (high) stack.style.setProperty("--kaart-tekst", `${high}px`);
      width = stack.offsetWidth;
    };
    fit();
    document.fonts?.ready.then(() => { if (stack._text) fit(); });
    const ro = window.ResizeObserver ? new ResizeObserver(() => { if (stack.offsetWidth !== width) fit(); }) : null;
    ro?.observe(stack);
    stack._text = () => { ro?.disconnect(); stack._text = null; };
  });
}

function destroyStackText(c) {
  c?.querySelectorAll(STACKS).forEach((stack) => stack._text?.());
}

function initStackAway(c) {
  if (reducedMotion || !c) return;
  c.querySelectorAll(STACKS).forEach((stack) => {
    if (stack._away) return;
    const items = stackItems(stack);
    if (items.length < 2) return;
    // Het raster waar de kaarten in liggen: per kaart één rij van een schermhoogte
    const grid = items[0].parentElement;
    const row = () => grid.offsetHeight / items.length;
    const stick = () => parseFloat(getComputedStyle(items[0]).top) || 0;
    const tls = items.slice(0, -1).map((item, i) => {
      const dim = document.createElement("div");
      dim.className = "stapel_dim";
      dim.setAttribute("aria-hidden", "true");
      item.append(dim);
      // Meten aan de stapel zelf: een kaart die al vaststaat geeft zijn echte plek niet meer
      const nextTop = () => layoutTop(grid) + row() * (i + 1);
      return gsap.timeline({
        defaults: { ease: "none", duration: 1 },
        scrollTrigger: {
          trigger: grid,
          start: () => nextTop() - vh(),
          end: () => nextTop() - stick(),
          scrub: true,
          invalidateOnRefresh: true,
          refreshPriority: -1,
        },
      })
        .fromTo(item, { rotationX: 0, scale: 1, transformPerspective: STACK_AWAY.perspective, transformOrigin: "50% 100%" },
          { rotationX: STACK_AWAY.rotationX, scale: STACK_AWAY.scale, immediateRender: false }, 0)
        .fromTo(dim, { opacity: 0 }, { opacity: STACK_AWAY.dim, immediateRender: false }, 0);
    });
    stack._away = () => {
      tls.forEach((tl) => { tl.scrollTrigger?.kill(); tl.kill(); });
      items.forEach((item) => { gsap.set(item, { clearProps: "transform" }); item.querySelector(":scope > .stapel_dim")?.remove(); });
      stack._away = null;
    };
  });
}

function destroyStackAway(c) {
  c?.querySelectorAll(STACKS).forEach((stack) => stack._away?.());
}

// ==========================================================
// STACKED CARDS SLIDER (namen-shuffle, "Maak kennis met ...")
// [data-stacked-cards] wrapper, [data-stacked-cards-list] lijst, [data-stacked-cards-item] kaarten,
// [data-stacked-cards-control="next"] de shuffleknop. De naam komt uit data-stacked-cards-name op de img
// (of data-name) en landt in .name_rotate in dezelfde .gtn_wrap.
// Schudden: de bovenste kaart zwiept opzij en omhoog, gaat op het verste punt achter de stapel en schuift
// eronder terug; de rest schuift een plek op. Tegelijk wordt het naamlabel opnieuw geplakt: de oude
// letters schieten er bovenuit, de nieuwe stuiteren erin, het label groeit of krimpt mee met de naam
// en kantelt om en om de andere kant op.
// Slepen kan ook (bovenste kaart, links of rechts); Draggable wordt pas na de paginawissel geladen.
// ==========================================================

const SHUFFLE_SWING = 82;   // xPercent: zo ver zwiept de kaart opzij (bijna los van de stapel, dan valt de wissel niet op)
const SHUFFLE_TILTS = [-3.5, 3];

function stackSlot(index, baseRot) {
  const dir = index % 2 === 0 ? 1 : -1;
  return {
    xPercent: index === 0 ? 0 : dir * Math.min(index * 1.5, 4),
    yPercent: index * 1.5,
    rotation: baseRot,
  };
}

// Naamlabel: de naam als één regel. Hij wisselt zoals elke regel op de site: de oude schuift omhoog uit het
// label (dat knipt af, zie global.css), de nieuwe schuift er van onder in. Geen letter-voor-letter: dat is
// alleen voor het logo.
function nameWord(text) {
  const word = document.createElement("span");
  word.className = "name_rotate__word";
  word.textContent = text;
  return word;
}

function swapName(label, text) {
  if (!label) return null;
  const current = label.querySelector(":scope > .name_rotate__word:not(.is--out)");
  if (current && current.textContent === text) return null;
  if (reducedMotion || !current) {
    label.textContent = "";
    label.appendChild(nameWord(text));
    return null;
  }
  // Oude naam los uit de flow, op precies dezelfde plek; de nieuwe bepaalt de breedte
  label.querySelectorAll(":scope > .name_rotate__word.is--out").forEach((w) => w.remove());
  const from = label.offsetWidth;
  Object.assign(current.style, { position: "absolute", left: `${current.offsetLeft}px`, top: `${current.offsetTop}px` });
  current.classList.add("is--out");
  const next = nameWord(text);
  label.appendChild(next);
  // Zo ver weg dat hij helemaal buiten het label staat: het label heeft ruimte boven en onder de naam,
  // en de letters steken iets buiten hun regel. Met 110% van de regel piepte de volgende naam onderin al mee.
  const spare = parseFloat(getComputedStyle(label).fontSize) * 0.2;
  const above = -(current.offsetTop + current.offsetHeight + spare);
  const below = label.offsetHeight - current.offsetTop + spare;
  gsap.set(next, { y: below });
  label.style.width = "";
  const to = label.offsetWidth;
  label.style.width = `${from}px`;

  const i = (label._tilt = ((label._tilt ?? 0) + 1) % SHUFFLE_TILTS.length);
  const tl = gsap.timeline({ onComplete: () => { current.remove(); label.style.width = ""; } });
  tl.to(current, { y: above, duration: 0.3, ease: "power3.in" }, 0)
    .to(label, { width: to, duration: 0.55, ease: "power3.inOut" }, 0.05)
    // Het label wordt opnieuw geplakt: een tikje groter en de andere kant op gekanteld
    .to(label, { keyframes: [
      { scale: 1.06, duration: 0.14, ease: "power2.out" },
      { scale: 1, duration: 0.45, ease: "back.out(2)" },
    ] }, 0.1)
    .to(label, { rotation: SHUFFLE_TILTS[i], duration: 0.6, ease: "back.out(2.2)" }, 0.1)
    .fromTo(next, { y: below }, { y: 0, duration: 0.7, ease: REVEAL_EASE }, 0.18);
  return tl;
}

function initStackedCardsSlider(scope = document) {
  const sliders = [
    ...(scope.nodeType === 1 && scope.matches("[data-stacked-cards]") ? [scope] : []),
    ...scope.querySelectorAll("[data-stacked-cards]"),
  ];

  sliders.forEach((container) => {
    if (container._stackedCardsDestroy) return;
    const list = container.querySelector("[data-stacked-cards-list]");
    if (!list) return;
    const initialItems = [...list.querySelectorAll(":scope > [data-stacked-cards-item]")];
    if (initialItems.length < 2) return;

    // De kop kan door SplitText opnieuw opgebouwd worden: het label dus elke keer opnieuw zoeken
    const nameLabel = () => container.closest(".gtn_wrap")?.querySelector(".name_rotate") || null;
    const nameOf = (item) => {
      const img = item.querySelector("img");
      return img?.getAttribute("data-stacked-cards-name") || img?.getAttribute("data-name") || item.getAttribute("data-stacked-cards-name") || "";
    };
    const itemStyles = new Map(initialItems.map((item) => [item, item.getAttribute("style")]));
    const baseRot = new Map(initialItems.map((item, i) => [item, i === 0 ? 4 : (i % 2 === 0 ? 1 : -1) * (6 + i * 3)]));
    const order = [...initialItems];
    const listeners = [];
    const on = (el, type, fn) => { el.addEventListener(type, fn); listeners.push(() => el.removeEventListener(type, fn)); };
    let tl = null;
    let drag = null;
    let destroyed = false;
    let swing = 1;

    const setZ = () => order.forEach((item, i) => {
      item.style.zIndex = String(order.length - i);
      item.style.pointerEvents = i === 0 ? "auto" : "none";
      item.classList.toggle("is--active", i === 0);
      item.classList.toggle("is--second", i === 1);
    });
    const rest = () => {
      order.forEach((item, i) => gsap.set(item, { ...stackSlot(i, baseRot.get(item)), x: 0, y: 0 }));
      setZ();
    };

    // Beginstand: label in letters met de naam van de bovenste kaart
    rest();
    const label0 = nameLabel();
    if (label0 && nameOf(order[0])) {
      label0.textContent = "";
      label0.appendChild(nameWord(nameOf(order[0])));
    }

    function shuffle(dir = swing) {
      if (destroyed) return;
      // Snel achter elkaar klikken: de vorige meteen afmaken, dan de volgende
      if (tl?.isActive()) tl.progress(1);
      swing = -dir;
      const top = order.shift();
      order.push(top);
      if (reducedMotion) {
        rest();
        swapName(nameLabel(), nameOf(order[0]));
        return;
      }
      const n = order.length;
      tl = gsap.timeline({ onComplete: () => { tl = null; } });
      // 1. Opzij en omhoog
      tl.to(top, { xPercent: dir * SHUFFLE_SWING, yPercent: -9, x: 0, y: 0, rotation: baseRot.get(top) + dir * 14, duration: 0.32, ease: "power3.out" }, 0)
      // 2. Op het verste punt achter de stapel
        .add(setZ, 0.27)
      // 3. Eronder terug naar de achterste plek
        .to(top, { ...stackSlot(n - 1, baseRot.get(top)), duration: 0.6, ease: "power3.inOut" }, 0.3);
      // De rest schuift een plek op; de nieuwe bovenste landt met een tikje
      order.slice(0, n - 1).forEach((item, i) => {
        tl.to(item, { ...stackSlot(i, baseRot.get(item)), duration: 0.55, ease: i === 0 ? "back.out(2.2)" : "power3.out" }, 0.1 + i * 0.04);
      });
      const nameTl = swapName(nameLabel(), nameOf(order[0]));
      if (nameTl) tl.add(nameTl, 0.04);
      bindDrag();
    }

    container.querySelectorAll('[data-stacked-cards-control="next"]').forEach((button) => {
      on(button, "click", (e) => { e.preventDefault(); shuffle(); });
    });

    // Slepen: de bovenste kaart volgt de vinger en kantelt mee; ver genoeg = schudden in die richting.
    // Na elke shuffle hangt hij aan de nieuwe bovenste kaart.
    function bindDrag() {
      if (destroyed || !window.Draggable) return;
      drag?.kill();
      drag = Draggable.create(order[0], {
        type: "x",
        zIndexBoost: false,
        // De eigen handen (global.css): open als je erboven bent, dicht terwijl je sleept
        cursor: "var(--cursor-grab, grab)",
        activeCursor: "var(--cursor-grabbing, grabbing)",
        onPress() {
          if (tl?.isActive()) tl.progress(1);
          this.update();
        },
        onDrag() {
          const w = this.target.offsetWidth || 1;
          gsap.set(this.target, { rotation: baseRot.get(this.target) + (this.x / w) * 18 });
        },
        onRelease() {
          const item = this.target;
          const w = item.offsetWidth || 1;
          if (Math.abs(this.x) > w * 0.18) shuffle(this.x > 0 ? 1 : -1);
          else gsap.to(item, { x: 0, rotation: baseRot.get(item), duration: 0.8, ease: "elastic.out(1, 0.6)" });
        },
      })[0];
    }
    afterTransition(() => loadDraggable()
      .then(() => { if (container.isConnected && !destroyed) bindDrag(); })
      .catch(() => {}));

    container._stackedCardsDestroy = () => {
      destroyed = true;
      listeners.forEach((remove) => remove());
      drag?.kill();
      tl?.kill();
      gsap.killTweensOf(initialItems);
      initialItems.forEach((item) => {
        const style = itemStyles.get(item);
        if (style == null) item.removeAttribute("style");
        else item.setAttribute("style", style);
        item.classList.remove("is--active", "is--second");
      });
      container._stackedCardsDestroy = null;
    };
  });
}

function destroyStackedCardsSlider(scope = document) {
  const sliders = [
    ...(scope.nodeType === 1 && scope.matches("[data-stacked-cards]") ? [scope] : []),
    ...scope.querySelectorAll("[data-stacked-cards]"),
  ];
  sliders.forEach((container) => container._stackedCardsDestroy?.());
}

// ==========================================================
// REVIEWS — om de beurt praten
// Elke ballon plopt vanuit zijn staartje open als hij in beeld komt en de vorige krimpt iets
// terug, alsof ze tegen elkaar in praten. Terugscrollen draait het om.
// Wrapper: [data-review-talk] of .review_wrapper. Ballonnen: [data-review-talk-item] of .review.
// Een gespiegelde ballon (.mirrored erin, of data-review-talk-item="right") heeft zijn staartje links.
// De zigzag (links/rechts) zit in de opmaak in Webflow, niet hier.
// ==========================================================

function initReviewTalk(scope = document) {
  scope.querySelectorAll("[data-review-talk], .review_wrapper").forEach((wrap) => {
    if (wrap._reviewTalkDestroy) return;
    const items = [...wrap.querySelectorAll(":scope > [data-review-talk-item], :scope > .review")];
    // Ook bij één ballon (dienstpagina's): die plopt dan gewoon open als hij in beeld komt
    if (!items.length) return;

    // Stickers niet neerleggen waar een ballon openklapt
    items.forEach((item) => item.setAttribute("data-sticker-block", ""));
    const cleanup = () => items.forEach((item) => item.removeAttribute("data-sticker-block"));
    if (reducedMotion) {
      wrap._reviewTalkDestroy = () => { cleanup(); wrap._reviewTalkDestroy = null; };
      return;
    }

    const inners = items.map((item) => item.querySelector(".review_inner") || item.firstElementChild);
    // 1 = staartje rechtsonder (gewone ballon), -1 = linksonder (gespiegeld)
    const sides = items.map((item) => (item.getAttribute("data-review-talk-item") === "right" || item.querySelector(".mirrored") ? -1 : 1));
    items.forEach((item, i) => gsap.set(item, { transformOrigin: sides[i] === 1 ? "80% 100%" : "20% 100%", scale: 0.7, rotation: 0, autoAlpha: 0 }));
    gsap.set(inners, { autoAlpha: 0 });

    let active = -1;
    const setActive = (index) => {
      if (index === active) return;
      const previous = active;
      active = index;
      items.forEach((item, i) => {
        if (i > index) {
          // Nog niet aan de beurt (of teruggescrold): klapt dicht naar zijn staartje
          gsap.to(item, { scale: 0.7, rotation: 0, autoAlpha: 0, duration: 0.25, ease: "power2.in", overwrite: "auto" });
          gsap.to(inners[i], { autoAlpha: 0, duration: 0.15, overwrite: "auto" });
        } else if (i === index && i > previous) {
          // Nieuwe beurt: groeit rustig uit zijn staartje, daarna de tekst
          gsap.to(item, { scale: 1, rotation: 0, autoAlpha: 1, duration: 0.7, ease: REVEAL_EASE, overwrite: "auto" });
          gsap.fromTo(inners[i], { y: 14, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.35, delay: 0.15, ease: "power3.out", overwrite: "auto" });
        } else if (i === index) {
          // Weer aan de beurt na terugscrollen: komt naar voren
          gsap.to(item, { scale: 1, rotation: 0, autoAlpha: 1, duration: 0.45, ease: "power3.out", overwrite: "auto" });
          gsap.to(inners[i], { y: 0, autoAlpha: 1, duration: 0.25, overwrite: "auto" });
        } else {
          // Heeft al gepraat: krimpt iets terug en blijft recht, zodat je hem kunt lezen
          gsap.to(item, { scale: 0.9, rotation: 0, autoAlpha: 1, duration: 0.5, ease: "power3.out", overwrite: "auto" });
          gsap.to(inners[i], { y: 0, autoAlpha: 1, duration: 0.25, overwrite: "auto" });
        }
      });
    };

    // Meten op de wrapper plus de layoutpositie van de ballon (offsetTop telt geen transforms mee).
    // Op de ballon zelf meten gaat mis: die is verkleind en dan komen ze te laat.
    const offsetIn = (el) => {
      if (el.offsetParent === wrap) return el.offsetTop;
      if (el.offsetParent === wrap.offsetParent) return el.offsetTop - wrap.offsetTop;
      return gsap.getProperty(el, "scale") === 1 ? el.getBoundingClientRect().top - wrap.getBoundingClientRect().top : 0;
    };
    const triggers = items.map((item, i) => ScrollTrigger.create({
      trigger: wrap,
      start: () => `top+=${Math.round(offsetIn(item))} 72%`,
      onEnter: () => setActive(Math.max(active, i)),
      onLeaveBack: () => setActive(i - 1),
    }));
    // Al voorbij gescrold bij het laden (terugknop, herladen halverwege): meteen goed zetten
    const sync = requestAnimationFrame(() => {
      const passed = triggers.reduce((last, trigger, i) => (trigger.scroll() >= trigger.start ? i : last), -1);
      if (passed !== active) setActive(passed);
    });

    wrap._reviewTalkDestroy = () => {
      cancelAnimationFrame(sync);
      triggers.forEach((trigger) => trigger.kill());
      gsap.killTweensOf([...items, ...inners]);
      gsap.set(items, { clearProps: "transform,transformOrigin,opacity,visibility" });
      gsap.set(inners, { clearProps: "transform,opacity,visibility" });
      cleanup();
      wrap._reviewTalkDestroy = null;
    };
  });
}

function destroyReviewTalk(scope = document) {
  scope.querySelectorAll("[data-review-talk], .review_wrapper").forEach((wrap) => wrap._reviewTalkDestroy?.());
}

// ==========================================================
// OGEN — levende ogen: kijken naar je cursor, knipperen, en schrikken (WAAA!) als je ze oppakt.
// In een stickerzone wordt de ogen-sticker uit je CMS vanzelf levend: herkend aan "ogen" in de
// bestandsnaam of alt, of zet data-sticker-kind="ogen" op dat item.
// Zelf plaatsen: een lege div met data-eyes. data-eyes="controlled": volgt de muis niet,
// je stuurt hem zelf aan via el._eyes.lookAt(x, y) / lookAtEl(el) / lookAtYou().
// Buiten beeld rekenen ze niet.
// ==========================================================

// De definitieve ogen-sticker in lagen: crème rand, per pupil een crème randje, oogwit + inktlijn, pupillen
const EYE = {"rim":["M28.03,99.41c-6.63,0-12.66-2.91-17-8.2-.04-.05-.08-.1-.11-.14C2.61,80.16.65,64.22,5.08,43.69c0-.03.05-.22.05-.22,1.74-7.12,5.07-17.35,11.14-25.88,6.55-9.21,14.97-14.33,24.36-14.81.07,0,.15,0,.22,0h.18c16.57,0,26.92,16.26,28.28,31.6,1.38,11.71-1.48,26.07-7.66,38.44-7.13,14.27-17.48,23.56-29.14,26.16-.06.01-.12.03-.18.04-1.44.27-2.89.4-4.31.4h0Z","M28.03,102.19h0c-7.48,0-14.28-3.27-19.15-9.21-.06-.08-.12-.15-.18-.22C-.11,81.17-2.24,64.46,2.37,43.1l.06-.27c1.8-7.36,5.26-17.97,11.58-26.85C21.07,6.06,30.23.54,40.49.01c.12,0,.23,0,.35-.01h.19c18.21,0,29.58,17.56,31.05,34.09,1.43,12.22-1.53,27.16-7.94,39.97-7.51,15.03-18.53,24.84-31.02,27.63-.1.02-.19.04-.28.06-1.61.3-3.23.45-4.81.45ZM28.03,96.64h0c1.25,0,2.53-.12,3.8-.35l.09-.02c10.81-2.42,20.49-11.18,27.24-24.69,5.95-11.9,8.71-25.68,7.39-36.87v-.08c-1.25-14.09-10.61-29.06-25.52-29.06h-.27c-8.5.44-16.19,5.16-22.23,13.65-5.81,8.17-9.03,18.06-10.71,24.93l-.04.16c-4.25,19.69-2.46,34.87,5.33,45.1l.05.07c3.79,4.63,9.07,7.18,14.85,7.18Z","M69.57,101.64c-6.63,0-12.66-2.91-17-8.2-.04-.05-.08-.1-.11-.14-8.3-10.91-10.26-26.86-5.83-47.39,0-.03.06-.24.06-.26,1.73-7.08,5.06-17.31,11.13-25.84,6.55-9.21,14.97-14.33,24.36-14.81.07,0,.15,0,.22,0h.18c16.57,0,26.92,16.26,28.28,31.6,1.38,11.71-1.48,26.07-7.66,38.44-7.13,14.27-17.48,23.56-29.14,26.16-.06.01-.12.03-.18.04-1.44.27-2.89.4-4.31.4h0Z","M69.57,104.41h0c-7.48,0-14.28-3.27-19.15-9.21-.06-.08-.12-.15-.18-.22-8.82-11.59-10.95-28.29-6.34-49.66l.07-.32c1.79-7.33,5.25-17.92,11.57-26.8,7.06-9.92,16.22-15.44,26.48-15.97.12,0,.23,0,.35-.01h.19c18.2,0,29.58,17.56,31.05,34.09,1.43,12.22-1.53,27.16-7.94,39.97-7.51,15.03-18.53,24.84-31.02,27.63-.1.02-.19.04-.29.06-1.6.3-3.22.45-4.81.45ZM69.57,98.86h0c1.25,0,2.53-.12,3.8-.35l.09-.02c10.81-2.42,20.49-11.18,27.25-24.69,5.95-11.9,8.71-25.68,7.39-36.87v-.08c-1.25-14.09-10.61-29.06-25.52-29.06h-.27c-8.5.44-16.19,5.16-22.23,13.65-5.81,8.17-9.03,18.04-10.7,24.89l-.05.21c-4.25,19.68-2.46,34.86,5.33,45.09l.05.07c3.79,4.63,9.07,7.18,14.85,7.18Z"],"prim":[["M16.64,77.96c-.67,0-1.33-.06-1.97-.17-3.46-.61-6.57-2.84-9-6.45-3.88-5.76-5.42-14.03-3.92-21.07,1.93-9.08,8.92-18.74,18.08-18.74.29,0,.59.01.89.03,4.44.3,8.58,2.9,11.65,7.32,2.41,3.46,4.02,7.82,4.43,11.95.68,7-2.06,14.64-7.32,20.43-3.92,4.32-8.48,6.7-12.83,6.7h0Z","M16.64,78.21h0c-.68,0-1.36-.06-2.02-.18-3.53-.63-6.7-2.89-9.17-6.56C1.54,65.66-.02,57.32,1.49,50.21c2.02-9.47,9.52-19.56,19.23-18.9,4.52.31,8.72,2.95,11.84,7.43,2.44,3.5,4.06,7.9,4.47,12.07.69,7.07-2.07,14.78-7.38,20.63-3.97,4.37-8.59,6.78-13.01,6.78ZM19.82,31.78c-9.02,0-15.92,9.55-17.83,18.54-1.48,6.98.04,15.18,3.88,20.88,2.39,3.55,5.45,5.74,8.84,6.34.63.11,1.28.17,1.93.17h0c4.28,0,8.77-2.35,12.64-6.62,5.21-5.74,7.92-13.31,7.25-20.24-.4-4.09-1.99-8.4-4.38-11.83-3.03-4.35-7.1-6.91-11.46-7.21-.29-.02-.58-.03-.87-.03Z"],["M59.8,77.96c-.67,0-1.33-.06-1.97-.17-3.46-.61-6.57-2.84-9-6.45-3.88-5.76-5.42-14.03-3.92-21.07,1.93-9.08,8.92-18.74,18.08-18.74.29,0,.59.01.89.03,4.44.3,8.58,2.9,11.65,7.32,2.41,3.46,4.02,7.82,4.43,11.95.68,7-2.06,14.64-7.32,20.43-3.92,4.32-8.48,6.7-12.83,6.7h0Z","M59.81,78.21h0c-.68,0-1.36-.06-2.02-.18-3.53-.63-6.7-2.89-9.17-6.56-3.92-5.81-5.47-14.16-3.96-21.27,2.01-9.47,9.53-19.56,19.23-18.9,4.52.31,8.72,2.95,11.84,7.43,2.44,3.5,4.06,7.9,4.47,12.07.69,7.07-2.07,14.78-7.38,20.63-3.97,4.37-8.59,6.78-13.01,6.78ZM62.98,31.78c-9.02,0-15.92,9.55-17.83,18.54-1.48,6.98.04,15.18,3.88,20.88,2.39,3.55,5.45,5.74,8.84,6.34.63.11,1.28.17,1.93.17h0c4.28,0,8.77-2.35,12.64-6.62,5.21-5.74,7.92-13.31,7.25-20.24-.4-4.09-1.99-8.4-4.38-11.83-3.03-4.35-7.1-6.91-11.46-7.21-.29-.02-.58-.03-.87-.03Z"]],"white":["M10.02,45.87c-3.23,14.96-3.8,31.81,4.91,43.26,4.18,5.1,10.12,7.2,16.48,6.03,22.21-4.96,35.42-37.96,32.87-59.15-1.09-12.7-9.51-27.17-23.4-27.06-17.48.9-26.9,20.68-30.84,36.8l-.03.12Z","M51.57,48.09c-3.23,14.96-3.8,31.81,4.91,43.26,4.18,5.1,10.12,7.2,16.48,6.03,22.21-4.96,35.42-37.96,32.87-59.15-1.09-12.7-9.51-27.17-23.4-27.06-17.48.9-26.9,20.68-30.84,36.8l-.03.12Z"],"line":["M28.05,98.25c-5.92,0-11.34-2.58-15.26-7.36l-.06-.08c-7.88-10.36-9.7-25.68-5.42-45.53l.04-.17c1.69-6.91,4.92-16.85,10.78-25.09,6.22-8.74,13.83-13.4,22.62-13.85h.12c.06,0,.11,0,.17,0,7.22,0,13.63,3.39,18.55,9.82,4.12,5.37,6.83,12.56,7.46,19.74,1.34,11.29-1.43,25.19-7.43,37.19-6.82,13.64-16.62,22.51-27.6,24.96l-.1.02c-1.31.24-2.6.36-3.88.36ZM17.12,87.4c3.48,4.22,8.36,6.01,13.75,5.03,9.29-2.1,17.74-9.91,23.79-22.01,5.46-10.91,8.09-23.98,6.88-34.09v-.09c-.54-6.16-2.85-12.31-6.35-16.88-2.68-3.49-7.3-7.64-14.14-7.64h-.06c-6.98.38-13.14,4.26-18.32,11.52-5.35,7.52-8.34,16.74-9.91,23.16l-.02.07c-2.69,12.49-4.11,29.72,4.38,40.93Z","M69.59,100.47c-5.92,0-11.34-2.58-15.26-7.36l-.06-.08c-7.88-10.36-9.7-25.68-5.42-45.53l.04-.17c1.69-6.91,4.92-16.85,10.78-25.09,6.22-8.74,13.83-13.4,22.62-13.85h.12c.06,0,.11,0,.17,0,7.22,0,13.63,3.39,18.55,9.82,4.12,5.37,6.83,12.56,7.46,19.74,1.34,11.29-1.43,25.19-7.43,37.19-6.82,13.64-16.62,22.51-27.6,24.96l-.1.02c-1.31.24-2.6.36-3.88.36ZM58.67,89.62c3.48,4.22,8.36,6.01,13.75,5.03,9.29-2.1,17.74-9.91,23.79-22.01,5.46-10.91,8.09-23.98,6.88-34.09v-.09c-.54-6.16-2.85-12.31-6.35-16.88-2.68-3.49-7.3-7.64-14.14-7.64h-.07c-6.98.38-13.14,4.26-18.32,11.52-5.35,7.52-8.34,16.74-9.91,23.16l-.02.07c-2.69,12.49-4.11,29.72,4.38,40.93Z"],"pupil":["M6.68,52.42c-1.93,9.08,2.57,20.38,8.86,21.5,7.14,1.27,17.28-10.46,16.21-21.5-.61-6.28-5.04-14.28-11.4-14.72-6.89-.47-12.29,8.2-13.68,14.72Z","M49.85,52.42c-1.93,9.08,2.57,20.38,8.86,21.5,7.14,1.27,17.28-10.46,16.21-21.5-.61-6.28-5.04-14.28-11.4-14.72-6.89-.47-12.29,8.2-13.68,14.72Z"]};
const EYE_W = 113.98;
const EYE_H = 104.41;
const SVG_NS = "http://www.w3.org/2000/svg";

function eyesSVG() {
  const P = (d, cls, fill) => `<path class="${cls}" d="${d}" fill="${fill}"/>`;
  return `<svg class="eyes-svg" viewBox="0 0 ${EYE_W} ${EYE_H}" aria-hidden="true" focusable="false">`
    + `<g>${EYE.rim.map((d) => P(d, "rim", "#eeeae1")).join("")}</g>`
    + EYE.prim.map((ds) => `<g class="prim">${ds.map((d) => P(d, "rim", "#eeeae1")).join("")}</g>`).join("")
    // Het rechteroog ligt over het linker, dus de linkerpupil schuift eronder door
    + [0, 1].map((i) => `<g class="eye"><g class="white">${P(EYE.white[i], "wh", "#fff")}</g>${P(EYE.line[i], "ink", "#1d1d1b")}</g>`
      + `<g class="pupil">${P(EYE.pupil[i], "ink", "#1d1d1b")}</g>`).join("")
    + `</svg>`;
}

function isEyesSource(img) {
  return !!img && (img.closest?.('[data-sticker-kind="ogen"]') || /ogen/i.test(`${img.getAttribute?.("src") || ""} ${img.getAttribute?.("alt") || ""}`));
}

const eyesFollowers = new Set();
let eyesPointer = null;
let eyesRaf = 0;
const eyesIO = "IntersectionObserver" in window
  ? new IntersectionObserver((entries) => entries.forEach((entry) => {
      const eyes = entry.target._eyes;
      if (eyes) eyes.visible = entry.isIntersecting;
    }))
  : null;

let eyesFromScroll = false;
function eyesUpdate() {
  eyesRaf = 0;
  if (!eyesPointer) return;
  const cached = eyesFromScroll;
  eyesFromScroll = false;
  eyesFollowers.forEach((eyes) => { if (eyes.visible) eyes.lookAt(eyesPointer.x, eyesPointer.y, cached); });
}
function eyesSchedule() {
  if (!eyesRaf && eyesFollowers.size) eyesRaf = requestAnimationFrame(eyesUpdate);
}
window.addEventListener("pointermove", (event) => {
  if (event.pointerType === "touch") return;
  eyesPointer = { x: event.clientX, y: event.clientY };
  eyesFromScroll = false;
  eyesSchedule();
}, { passive: true });
// Scrollt de pagina onder een stilstaande muis door, dan blijven ze je volgen.
// Dan rekenen we met de laatst gemeten positie plus de scroll, zonder layout op te vragen.
window.addEventListener("scroll", () => {
  if (!eyesRaf) eyesFromScroll = true;
  eyesSchedule();
}, { passive: true });

class Eyes {
  constructor(svg, host, { follow = true } = {}) {
    this.svg = svg;
    this.host = host;
    this.eyes = [...svg.querySelectorAll(".eye")];
    this.pupils = [...svg.querySelectorAll(".pupil")];
    this.prims = [...svg.querySelectorAll(".prim")];
    this.held = false;
    this.visible = !eyesIO;
    // Pupil en zijn randje bewegen samen
    const both = (i) => [this.pupils[i], this.prims[i]].filter(Boolean);
    this.qx = this.pupils.map((p, i) => gsap.quickTo(both(i), "x", { duration: 0.5, ease: "power3.out" }));
    this.qy = this.pupils.map((p, i) => gsap.quickTo(both(i), "y", { duration: 0.5, ease: "power3.out" }));
    svg._eyes = this;
    eyesIO?.observe(svg);
    if (follow) {
      eyesFollowers.add(this);
      this.blinkLoop();
    }
  }

  parts(i) { return [this.eyes[i], this.pupils[i], this.prims[i]].filter(Boolean); }
  get all() { return [...this.eyes, ...this.pupils, ...this.prims]; }

  // Oogwit, pupil en randje van één oog knijpen samen rond hetzelfde punt
  squash(vars, fy) {
    this.eyes.forEach((eye, i) => {
      const w = eye.querySelector(".white").getBBox();
      gsap.to(this.parts(i), { ...vars, svgOrigin: `${w.x + w.width / 2} ${w.y + w.height * fy}` });
    });
  }

  // Maten pas meten als de ogen zichtbaar zijn (in een verborgen element is alles 0)
  get geo() {
    if (this._geo) return this._geo;
    const g = this.eyes.map((eye, i) => {
      const w = eye.querySelector(".white").getBBox();
      const p = this.pupils[i].getBBox();
      const cx = w.x + w.width / 2;
      const cy = w.y + w.height / 2;
      return { cx, cy, dx: p.x + p.width / 2 - cx, dy: p.y + p.height / 2 - cy, rx: Math.max(4, (w.width - p.width) / 2 - 1), ry: Math.max(6, (w.height - p.height) / 2 - 3) };
    });
    if (g[0] && g[0].rx > 4) this._geo = g;
    return g;
  }

  // In de eigen coördinaten van de SVG, zodat het ook klopt als de sticker scheef of op zijn kop ligt.
  // cached: alleen gescrold, dus de vorige meting plus de scrollafstand gebruiken
  lookAt(px, py, cached = false) {
    if (this.held) return;
    let dy = 0;
    if (cached && this.inv) {
      dy = window.scrollY - this.invScroll;
    } else {
      const m = this.svg.getScreenCTM();
      // Nog niet zichtbaar of op schaal 0 (net aan het ploppen): niets te meten
      if (!m || Math.abs(m.a * m.d - m.b * m.c) < 1e-6) return;
      this.inv = m.inverse();
      this.invScroll = window.scrollY;
    }
    const p = new DOMPoint(px, py + dy).matrixTransform(this.inv);
    this.geo.forEach((g, i) => {
      const dx = p.x - g.cx;
      const dy = p.y - g.cy;
      const a = Math.atan2(dy, dx);
      const k = Math.min(1, Math.hypot(dx, dy) / 70);
      this.qx[i](Math.cos(a) * g.rx * k - g.dx);
      this.qy[i](Math.sin(a) * g.ry * k - g.dy);
    });
  }
  lookAtEl(el, fx = 0.5, fy = 0.5) {
    const r = el.getBoundingClientRect();
    this.lookAt(r.left + r.width * fx, r.top + r.height * fy);
  }
  lookAtYou() {
    if (this.held) return;
    this.geo.forEach((g, i) => { this.qx[i](-g.dx); this.qy[i](2 - g.dy); });
  }

  blink() {
    if (reducedMotion || this.held || !this.visible) return;
    this.squash({ scaleY: 0.1, duration: 0.07, ease: "power2.in", yoyo: true, repeat: 1, overwrite: "auto" }, 0.55);
  }
  blinkLoop() {
    const go = () => { this.blink(); this.timer = gsap.delayedCall(rnd(2.6, 6), go); };
    this.timer = gsap.delayedCall(rnd(1.4, 3.5), go);
  }

  // Eén extra laag om elke pupil, voor het heen en weer schieten
  get darts() {
    if (!this._darts) this._darts = this.pupils.map((p) => {
      const d = document.createElementNS(SVG_NS, "g");
      d.setAttribute("class", "dart");
      while (p.firstChild) d.appendChild(p.firstChild);
      p.appendChild(d);
      return d;
    });
    return this._darts;
  }

  // Oppakken: ogen springen open, pupillen krimpen en schieten heen en weer, de gil groeit zolang je vasthoudt
  shock() {
    if (this.held || reducedMotion) return;
    const D = this.darts;
    this.lookAtYou();
    this.held = true;
    this.calmCall?.kill();
    gsap.killTweensOf(this.all, "scaleX,scaleY");
    gsap.set(this.all, { scaleX: 1, scaleY: 1 });
    this.squash({ scaleX: 1.12, scaleY: 1.26, duration: 0.22, ease: "back.out(3.5)" }, 0.62);
    gsap.to(D, { scale: 0.48, transformOrigin: "50% 50%", duration: 0.18, ease: "back.out(3)" });
    const dart = () => {
      const ax = rnd(-6, 6);
      const ay = rnd(-7, 7);
      D.forEach((d) => gsap.to(d, { x: ax + rnd(-1.5, 1.5), y: ay + rnd(-1.5, 1.5), duration: 0.07, ease: "power2.out", overwrite: "auto" }));
      this.dartCall = gsap.delayedCall(rnd(0.08, 0.17), dart);
    };
    dart();
    this.shake = gsap.fromTo(this.svg, { x: -1.2, y: 0.6 }, { x: 1.2, y: -0.6, duration: 0.045, repeat: -1, yoyo: true, ease: "none" });

    let b = this.host.querySelector(":scope > .waaa");
    if (!b) {
      b = document.createElement("span");
      b.className = "waaa";
      b.setAttribute("aria-hidden", "true");
      this.host.appendChild(b);
    }
    let n = 3;
    b.textContent = "WAAA!";
    b.style.fontSize = `${Math.min(34, Math.max(14, this.host.offsetWidth * 0.22))}px`;
    gsap.killTweensOf(b);
    gsap.fromTo(b, { scale: 0, rotation: -26, autoAlpha: 1 }, { scale: 1, rotation: -7, duration: 0.42, ease: "back.out(3)" });
    clearInterval(this.waaaTimer);
    this.waaaTimer = setInterval(() => { if (n < 10) b.textContent = `W${"A".repeat(++n)}!`; }, 110);
  }

  // Loslaten: pupillen terug, ballon popt weg, twee keer knipperen en weer meekijken
  calm() {
    if (!this.held) return;
    this.dartCall?.kill();
    this.shake?.kill();
    clearInterval(this.waaaTimer);
    gsap.to(this.svg, { x: 0, y: 0, duration: 0.2 });
    gsap.to(this.darts, { x: 0, y: 0, scale: 1, duration: 0.5, ease: "back.out(2)", overwrite: "auto" });
    this.squash({ scaleX: 1, scaleY: 1, duration: 0.6, ease: "elastic.out(1, 0.45)" }, 0.62);
    const b = this.host.querySelector(":scope > .waaa");
    if (b) gsap.to(b, { scale: 0, rotation: 8, duration: 0.2, ease: "back.in(2)", delay: 0.06, onComplete: () => gsap.set(b, { autoAlpha: 0 }) });
    this.calmCall = gsap.delayedCall(0.6, () => {
      this.held = false;
      this.blink();
      gsap.delayedCall(0.24, () => this.blink());
      if (eyesPointer) this.lookAt(eyesPointer.x, eyesPointer.y);
    });
  }

  // Weggeslagen in een zwaartekrachtzone: kort schrikken
  startle() {
    if (this.held) return;
    this.shock();
    this.startleCall = gsap.delayedCall(0.7, () => this.calm());
  }

  destroy() {
    this.timer?.kill();
    this.dartCall?.kill();
    this.calmCall?.kill();
    this.startleCall?.kill();
    this.shake?.kill();
    clearInterval(this.waaaTimer);
    gsap.killTweensOf([...this.all, ...(this._darts || []), this.svg]);
    eyesFollowers.delete(this);
    eyesIO?.unobserve(this.svg);
    this.svg._eyes = null;
  }
}

// Losse ogen die je zelf in Webflow plaatst: <div data-eyes></div>
function initEyes(scope = document) {
  scope.querySelectorAll("[data-eyes]").forEach((slot) => {
    if (slot._eyes) return;
    // Een afbeelding met data-eyes (zoals in Webflow neergezet) kan geen SVG bevatten: vervang hem door een div
    if (slot.tagName === "IMG") {
      const div = document.createElement("div");
      [...slot.attributes].forEach((a) => { if (!/^(src|srcset|sizes|loading|alt|width|height|decoding)$/.test(a.name)) div.setAttribute(a.name, a.value); });
      div.setAttribute("aria-hidden", "true");
      div.style.width = "100%";
      slot.replaceWith(div);
      slot = div;
    }
    if (!slot.querySelector(".eyes-svg")) slot.innerHTML = eyesSVG();
    slot._eyes = new Eyes(slot.querySelector(".eyes-svg"), slot, { follow: slot.dataset.eyes !== "controlled" });
  });
}

function destroyEyes(scope = document) {
  scope.querySelectorAll("[data-eyes]").forEach((slot) => {
    slot._eyes?.destroy();
    slot._eyes = null;
  });
}

// Inhoud van een sticker: een <img>, of levende ogen als het de ogen-sticker is
async function createStickerFace(source) {
  if (source.eyes) {
    const face = document.createElement("div");
    face.className = "sticker-face sticker-eyes";
    face.innerHTML = eyesSVG();
    return { face, ratio: EYE_H / EYE_W, eyes: new Eyes(face.firstElementChild, face) };
  }
  const img = new Image();
  img.src = source.src;
  img.alt = "";
  img.draggable = false;
  img.className = "sticker-face";
  await img.decode();
  return { face: img, ratio: img.naturalWidth && img.naturalHeight ? img.naturalHeight / img.naturalWidth : 1, eyes: null };
}

// ==========================================================
// STICKER COMPOSITIE
// Stickers liggen niet los in de ruimte maar plakken aan de typografie, zoals in het ontwerp:
// op de hoek van de eerste regel, aan het einde ervan, naast de laatste regel, eronder.
// Welke sticker waar komt wisselt per bezoek; de plekken, draaiing en maat blijven.
//
// Soort per sticker: data-sticker-kind="tekst|icoon|foto|ogen" op de img of het CMS-item,
// anders uit de bestandsnaam (tekst-…, icoon-…, ogen), een foto (avif/jpg/png/webp) is "foto".
// ==========================================================

const stickerRatios = new Map();
const stickerClamp = (value, min, max) => Math.min(max, Math.max(min, value));

function stickerKindOf(img, src) {
  const own = img.getAttribute?.("data-sticker-kind") || img.closest?.("[data-sticker-kind]")?.getAttribute("data-sticker-kind");
  if (own) return own.trim().toLowerCase();
  let name = String(src || "").split("?")[0].split("/").pop().toLowerCase();
  try { name = decodeURIComponent(name); } catch (e) { /* laat staan */ }
  if (/(^|[_-])tekst[-_]/.test(name)) return "tekst";
  if (/(^|[_-])icoon[-_]/.test(name)) return "icoon";
  if (/\.(avif|jpe?g|png|webp)$/.test(name)) return "foto";
  return "icoon";
}

// Verhouding (hoogte/breedte) per bron, eenmalig gemeten: die bepaalt vorm en maat
function loadStickerRatios(sources) {
  return Promise.all(sources.map((source) => {
    if (source.eyes || stickerRatios.has(source.src)) return null;
    const img = new Image();
    img.src = source.src;
    return img.decode()
      .then(() => stickerRatios.set(source.src, img.naturalWidth && img.naturalHeight ? img.naturalHeight / img.naturalWidth : 1))
      .catch(() => stickerRatios.set(source.src, 1));
  }));
}
const stickerRatio = (source) => (source.eyes ? EYE_H / EYE_W : stickerRatios.get(source.src) || 1);
const stickerShape = (source) => {
  const r = stickerRatio(source);
  return r < 0.8 ? "wide" : r > 1.25 ? "tall" : "round";
};

// Maat: tekststickers groter, icoontjes kleiner. Brede stickers worden breder, hoge smaller,
// zodat ze ongeveer even zwaar ogen.
const STICKER_KIND_SIZE = { tekst: 1.15, foto: 0.95, ogen: 0.85, icoon: 0.8 };
// Eén knop voor de maat van alle stickers op de site (zones, case, scenes, brandfilm). 1 = de oude maat.
const STICKER_SCALE = 0.8;
// Eén basismaat voor alle stickers op de site, in rem: zones, footer, 404 en case gelijk. data-sticker-size
// in Webflow telt niet meer mee. Alleen de treden van de durfladder (klein tekstblok) zijn kleiner.
const STICKER_REM = 7;
const STICKER_REM_SMALL = 5;
const stickerRemFor = (el) => (el?.closest?.("[data-sticker-small]") ? STICKER_REM_SMALL : STICKER_REM);
function stickerSizeFactor(source) {
  const r = stickerRatio(source);
  const shape = r < 1 ? Math.pow(r, -0.3) : Math.pow(r, -0.25);
  return stickerClamp((STICKER_KIND_SIZE[source.kind] ?? 1) * shape, 0.65, 1.8) * STICKER_SCALE;
}

// Per pagina bijhouden wat er al hangt, zodat de hero en de reviews niet dezelfde krijgen
let stickerPageUse = new Map();

// Welke sticker komt er. Voorkeuren: "round"/"wide" (tekststickers in die vorm), of een soort
// ("tekst", "icoon", "foto", "ogen"). Ogen alleen in een zone met een h1 (de hero), één keer;
// data-sticker-eyes="always" | "never" op de zone overschrijft dat.
function createStickerPicker(zone, sources) {
  const setting = zone.getAttribute("data-sticker-eyes");
  const eyesOk = setting === "always" || (setting !== "never" && !!zone.querySelector("h1"));
  const taken = new Set();
  // Geen sticker die de kop van de zone herhaalt ("wij stoppen de scroll" naast WIJ STOPPEN DE SCROLL)
  const slug = (t) => String(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const headSlug = slug(stickerAnchorHeading(zone)?.textContent || "");
  const echoes = (source) => headSlug.length > 5 && slug(String(source.src).split("?")[0].split("/").pop()).includes(headSlug);
  // Varianten van dezelfde tekst (tekst-shit-geregeld-blok en -ster) niet samen in één zone
  const stem = (source) => String(source.src).split("?")[0].split("/").pop().replace(/\.[a-z0-9]+$/i, "").replace(/-[^-]+$/, "");
  const family = new Map(sources.map((source) => {
    const st = stem(source);
    return [source, st.includes("-") && sources.some((o) => o !== source && stem(o) === st) ? st : source.src];
  }));
  const familyTaken = (source) => [...taken].some((t) => family.get(t) === family.get(source));
  const matches = (source, token) => {
    if (token === "any") return true;
    if (token === "round" || token === "wide") return source.kind === "tekst" && stickerShape(source) === token;
    if (token === "flat") return source.kind === "tekst" && stickerRatio(source) < 0.5;
    return source.kind === token;
  };
  const leastUsed = (pool) => {
    const use = (source) => stickerPageUse.get(source.src) || 0;
    const least = Math.min(...pool.map(use));
    const best = pool.filter((source) => use(source) === least);
    return best[Math.floor(Math.random() * best.length)];
  };
  return {
    pick(prefs = ["any"]) {
      const free = sources.filter((source) => !taken.has(source) && !familyTaken(source) && !echoes(source) && (!source.eyes || eyesOk));
      let choice = null;
      for (const token of [...prefs, "tekst", "foto", "icoon", "any"]) {
        const pool = free.filter((source) => matches(source, token));
        if (pool.length) { choice = leastUsed(pool); break; }
      }
      // Alles hangt al: dan mag er een dubbele, maar nooit tweemaal ogen
      if (!choice) {
        const rest = sources.filter((source) => !source.eyes);
        if (!rest.length) return null;
        choice = leastUsed(rest);
      }
      taken.add(choice);
      stickerPageUse.set(choice.src, (stickerPageUse.get(choice.src) || 0) + 1);
      return choice;
    },
    // Kwam er niet (geen plek) of is weg: mag weer gekozen worden
    release(source) {
      if (!source || !taken.has(source)) return;
      taken.delete(source);
      stickerPageUse.set(source.src, Math.max(0, (stickerPageUse.get(source.src) || 1) - 1));
    },
  };
}

// Tekstregels van een element in zone-coördinaten, op hun rustpositie: regels of letters die nog
// inschuiven (SplitText) tellen op de plek waar ze straks staan. Boven en onder gaat de lucht van het
// lettertype eraf, zodat "de bovenkant van de regel" de bovenkant van de kapitalen is.
function stickerTextLines(el, zoneRect) {
  const boxes = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let node;
  while ((node = walker.nextNode())) {
    if (!node.textContent.trim()) continue;
    let dx = 0;
    let dy = 0;
    for (let p = node.parentElement; p && p !== el; p = p.parentElement) {
      const t = getComputedStyle(p).transform;
      if (t && t !== "none") {
        const m = new DOMMatrixReadOnly(t);
        dx += m.e;
        dy += m.f;
      }
    }
    range.selectNodeContents(node);
    [...range.getClientRects()].forEach((r) => {
      if (r.width < 1 || r.height < 1) return;
      boxes.push({
        left: r.left - dx - zoneRect.left,
        right: r.right - dx - zoneRect.left,
        top: r.top - dy - zoneRect.top,
        bottom: r.bottom - dy - zoneRect.top,
      });
    });
  }
  range.detach?.();
  boxes.sort((a, b) => a.top - b.top);
  const lines = [];
  boxes.forEach((b) => {
    const cy = (b.top + b.bottom) / 2;
    const line = lines.find((l) => Math.abs((l.top + l.bottom) / 2 - cy) < Math.min(l.bottom - l.top, b.bottom - b.top) * 0.5);
    if (line) {
      line.left = Math.min(line.left, b.left);
      line.right = Math.max(line.right, b.right);
      line.top = Math.min(line.top, b.top);
      line.bottom = Math.max(line.bottom, b.bottom);
    } else lines.push({ ...b });
  });
  return lines.map((l) => {
    const h = l.bottom - l.top;
    const top = l.top + h * STICKER_LINE_TRIM[0];
    const bottom = l.bottom - h * STICKER_LINE_TRIM[1];
    return { left: l.left, right: l.right, top, bottom, w: l.right - l.left, h: bottom - top };
  });
}
const STICKER_LINE_TRIM = [0.16, 0.14];

function stickerTextBox(lines) {
  return {
    left: Math.min(...lines.map((l) => l.left)),
    right: Math.max(...lines.map((l) => l.right)),
    top: lines[0].top,
    bottom: lines[lines.length - 1].bottom,
  };
}

// De plekken rond een kop, in volgorde van belangrijkheid (bij minder stickers vallen de laatste af).
// at() geeft het midden van de sticker, uitgaand van zijn breedte w en hoogte h.
const STICKER_HEADING_SPOTS = [
  // Over de linkerbovenhoek van de eerste regel (in het ontwerp: het hoofd op de W)
  { prefs: ["foto", "ogen", "round"], rot: -7, at: (m, w, h) => ({ x: m.first.left + w * 0.05, y: m.first.top + h * 0.08 }) },
  // Over het einde van de eerste regel (de badge op de N)
  { prefs: ["round", "tekst"], rot: 9, at: (m, w, h) => ({ x: m.first.right + w * 0.12, y: m.first.top + h * 0.04 }) },
  // Rechts naast de laatste regel, iets lager (de spreekballon)
  { prefs: ["wide", "tekst"], rot: 4, multiline: true, at: (m, w, h) => ({ x: m.last.right + w * 0.58, y: m.last.top + m.last.h * 0.8 }) },
  // Kop van één regel: rechts eronder, half onder het einde
  { prefs: ["wide", "tekst"], rot: 5, singleline: true, at: (m, w, h) => ({ x: m.last.right - w * 0.25, y: m.last.bottom + h * 0.5 }) },
  // Links bij de regelovergang, onder de eerste regel weggestopt ("ook qua marketing")
  { prefs: ["wide", "tekst"], rot: -4, multiline: true, at: (m, w, h) => ({ x: Math.min(m.last.left, m.box.left + w * 0.3) - w * 0.55, y: m.last.top + m.last.h * 0.3 }) },
  // Linksonder, schuin onder de kop (de ster)
  { prefs: ["round", "tekst"], rot: -9, at: (m, w, h) => ({ x: m.box.left - w * 0.1, y: m.last.bottom + h * 0.55 }) },
  // Rechtsonder, schuin onder het einde van de kop (spiegel van de ster)
  { prefs: ["icoon", "round"], rot: 8, at: (m, w, h) => ({ x: m.box.right + w * 0.15, y: m.last.bottom + h * 0.75 }) },
  // Kop van één regel: links ernaast, half op de hoogte van de letters
  { prefs: ["icoon", "round"], rot: -8, singleline: true, at: (m, w, h) => ({ x: m.first.left - w * 0.7, y: m.first.top + m.first.h * 0.55 }) },
];

// Zones zonder kop: verdeeld over de hoogte, om en om links en rechts in de marge
const STICKER_BAND_LOOKS = [
  { prefs: ["round", "tekst"], rot: -6 },
  { prefs: ["icoon"], rot: 7 },
  { prefs: ["wide", "tekst"], rot: -3 },
  { prefs: ["icoon"], rot: 9 },
];

// Zwaartekracht: waar ze op landen, in volgorde
const STICKER_DROP_LOOKS = [
  { prefs: ["round", "tekst"], rot: -8 },
  { prefs: ["foto", "wide", "tekst"], rot: 6 },
  { prefs: ["round", "tekst"], rot: 10 },
  { prefs: ["icoon"], rot: -5 },
];

const stickerJitter = (amount) => (Math.random() * 2 - 1) * amount;

// De kop van een board-zone: [data-sticker-anchor], anders de h1, anders de eerste h2
function stickerAnchorHeading(zone) {
  // Reviews: de kop staat midden tussen de ballonnen, dus daar niet omheen maar over de hele sectie verdeeld
  if (zone.querySelector(".review_wrapper") && !zone.querySelector("[data-sticker-anchor]")) return null;
  const candidates = [zone.querySelector("[data-sticker-anchor]"), zone.querySelector("h1"), zone.querySelector("h2")];
  return candidates.find((el) => el && el.getClientRects().length && !el.closest("[data-sticker-library]")) || null;
}

// Wacht tot de kop is uitgeschoven, dan pas plakken (max 2,5 s)
function stickerHeadingSettled(el) {
  return new Promise((resolve) => {
    const started = performance.now();
    const targets = () => [el, ...(el._split?.lines || []), ...(el._split?.chars || []), ...(el._split?.words || [])];
    const busy = () => gsap.getTweensOf(targets()).some((t) => t.progress() < 1 && !t.paused() && t.timeScale());
    const check = () => {
      if (!el.isConnected || !busy() || performance.now() - started > 2500) resolve();
      else gsap.delayedCall(0.1, check);
    };
    check();
  });
}

// ==========================================================
// STICKER ZONES
// Standaard: stickers vallen met zwaartekracht. data-sticker-mode="board":
// stickers blijven liggen en zijn binnen hun zone versleepbaar.
// Matter.js wordt alleen geladen als een zwaartekrachtzone op de pagina staat.
//
// data-sticker-library        wrapper met sticker-<img>'s, bv. CMS Collection List
// .sticker_list                statische fallback-library voor pagina's zonder CMS Collection, zoals 404
// data-sticker-zone           de sectie voor een van beide sticker-modi
//   data-sticker-mode="board" geen zwaartekracht, stickers blijven liggen en zijn versleepbaar
// Plaatsing (zie STICKER COMPOSITIE): een board plakt ze rond zijn kop ([data-sticker-anchor], h1 of h2),
// zonder kop verdeeld over de hoogte. Zwaartekracht laat ze bovenin starten en richting de vloer vallen,
// verdeeld over de breedte; staan er kaarten als colliders (resultaten), dan landen ze op de kaarten.
// Een bezoeker kan ze pakken, gooien en verplaatsen, niet bijmaken.
//   data-sticker-drop="floor|on"  optioneel: naar de vloer, of erop (kaarten, woordmerk, kop)
//   data-sticker-count="6"    aantal. Rond een kop max 6; zonder kop 2 per schermhoogte (max 8, bij reviews 3); vallend
//                             naar de vloer standaard 8 (max 12); op een woordmerk max 6; op kaarten max 4
//   (maat)                    overal STICKER_REM (7 rem); data-sticker-size telt niet meer mee
//   data-sticker-edge-inset="1rem" zijmarge in px of rem; standaard 1rem
//   data-sticker-floor-inset="0px" boardmarge onder; standaard 0 zodat stickers de vloer raken
//   data-sticker-swat="false"     optioneel: muisduw in gravity uitschakelen
//   data-sticker-spawn="cursor"   optioneel: bezoeker strooit stickers met de muis (of "click": klik plakt er een)
//   data-sticker-max="24"         alleen met spawn: max aantal tegelijk, de oudste popt weg
//   data-sticker-spawn-distance="180"  alleen met spawn="cursor": minimale cursorafstand in px
//   data-sticker-field="true"     optioneel: alle stickers schuiven mee met de muis
//   data-sticker-idle="true"      optioneel: stickers wiebelen in rust
// data-sticker-collider       elementen in de zone waar stickers op landen. Koppen en alinea's tellen per regel.
// ==========================================================

let matterPromise = null;
let stickerSourceWarningShown = false;
// Muis of touch bepaalt het gedrag per aanraking (event.pointerType), niet de schermbreedte.
// Kleiner en minder op kleinere schermen: de tekst neemt daar het meeste plek in
const stickerSizeScale = () => (window.innerWidth < 768 ? 0.62 : window.innerWidth < 992 ? 0.8 : 1);
const stickerCount = (n) => (n > 0 ? Math.max(1, Math.round(n * (window.innerWidth < 768 ? 0.6 : window.innerWidth < 992 ? 0.8 : 1))) : n);

function loadMatter() {
  if (window.Matter) return Promise.resolve(window.Matter);
  if (matterPromise) return matterPromise;
  matterPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/matter-js@0.20.0/build/matter.min.js";
    script.onload = () => resolve(window.Matter);
    script.onerror = reject;
    document.head.appendChild(script);
  });
  return matterPromise;
}

// Elke bron: { src, eyes, kind }. eyes = de ogen-sticker, die wordt levend. kind: zie STICKER COMPOSITIE.
function getStickerSources() {
  const toSource = (img) => {
    const src = img.currentSrc || img.getAttribute("src") || img.getAttribute("data-src");
    const eyes = isEyesSource(img);
    return { src, eyes, kind: eyes ? "ogen" : stickerKindOf(img, src) };
  };
  const librarySources = [...document.querySelectorAll("[data-sticker-library] img")]
    .map(toSource)
    .filter((source) => source.src);
  const fallbackSources = librarySources.length ? [] : [...document.querySelectorAll(".sticker_list img")]
    .map(toSource)
    .filter((source) => source.src);
  const sources = librarySources.length ? librarySources : fallbackSources;

  if (sources.length) {
    stickerSourceWarningShown = false;
  } else if (!stickerSourceWarningShown) {
    stickerSourceWarningShown = true;
    console.warn("Stercq: geen stickerafbeeldingen gevonden. Gebruik [data-sticker-library] of plaats statische afbeeldingen in .sticker_list.");
  }

  return sources;
}

// De naam van het plaatje zonder id van Webflow: twee keer geüpload is nog steeds dezelfde sticker
const stickerName = (src) => decodeURIComponent(src).split("/").pop().replace(/^[0-9a-f]{24}_/, "").replace(/-p-\d+(?=\.)/, "").toLowerCase();

// Draaiing + schaal van een element: transform (Webflow) én de losse rotate-property
function getElementRotation(el) {
  const style = getComputedStyle(el);
  let angle = 0;
  let scale = 1;
  if (style.transform && style.transform !== "none") {
    const m = new DOMMatrixReadOnly(style.transform);
    angle = Math.atan2(m.b, m.a);
    scale = Math.hypot(m.a, m.b) || 1;
  }
  if (style.rotate && style.rotate !== "none") {
    const deg = parseFloat(style.rotate.split(" ").pop());
    if (!Number.isNaN(deg)) angle += (deg * Math.PI) / 180;
  }
  return { angle, scale };
}

const stickerBlockedSelector ="[data-sticker-collider], a, button, input, textarea, select, label, h1, h2, h3, h4, h5, h6, p, blockquote, li, dt, dd, figcaption";
// Klein scherm: koppen en alinea's vullen daar de hele breedte. Dan ontwijken stickers alleen de echte
// tekstregels (naast een korte regel mag wel), houden ze minder afstand en mogen ze een stuk over de rand steken.
const stickerCompact = () => window.innerWidth < 992;
const stickerBlockedSelectorCompact = "[data-sticker-collider], a, button, input, textarea, select, label";
// Stickers blijven binnen hun zone (vroeger mochten ze op een telefoon een stuk over de rand: dan werden ze
// afgesneden of ontstond er horizontale scroll)
const stickerBleed = () => 0;

function stickerLengthToPx(value, fallback) {
  if (value == null || !value.trim()) return fallback;
  const amount = parseFloat(value);
  if (!Number.isFinite(amount)) return fallback;
  return value.trim().toLowerCase().endsWith("rem")
    ? amount * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16)
    : amount;
}

function getStickerEdgeInset(zone) {
  // Op een smal scherm een kleinere marge, anders is er rond een kop geen plek meer
  const defaultInset = (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16) * (stickerCompact() ? 0.625 : 1);
  return Math.max(0, stickerLengthToPx(zone.getAttribute("data-sticker-edge-inset"), defaultInset));
}

function getStickerFloorInset(zone) {
  return Math.max(0, stickerLengthToPx(zone.getAttribute("data-sticker-floor-inset"), 0));
}

// except: een element (de kop waar stickers aan plakken) dat niet meetelt
function getStickerBlockedRects(zone, zoneRect, except = null) {
  const rects = [];
  const skip = (el) => except && (el === except || except.contains(el));
  const addRect = (rect) => {
    if (!rect.width || !rect.height) return;
    rects.push({
      left: rect.left - zoneRect.left,
      right: rect.right - zoneRect.left,
      top: rect.top - zoneRect.top,
      bottom: rect.bottom - zoneRect.top,
    });
  };

  zone.querySelectorAll(stickerCompact() ? stickerBlockedSelectorCompact : stickerBlockedSelector).forEach((el) => {
    if (skip(el)) return;
    const style = getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden" || Number(style.opacity) < 0.05) return;
    addRect(el.getBoundingClientRect());
  });

  const walker = document.createTreeWalker(zone, NodeFilter.SHOW_TEXT);
  let textNode;
  while ((textNode = walker.nextNode())) {
    if (!textNode.textContent.trim()) continue;
    const parent = textNode.parentElement;
    if (!parent || skip(parent) || parent.closest("[data-sticker-library], [data-sticker-board-item], .sticker-zone__sticker, [data-sticker-collider]")) continue;

    const range = document.createRange();
    range.selectNodeContents(textNode);
    // Een regel die nog boven zijn masker klaarstaat (komt nog binnen): meten waar hij straks staat,
    // anders leggen we stickers over tekst die er zo aankomt
    const line = parent.closest(".tr-line");
    const dy = line ? gsap.getProperty(line, "yPercent") * line.offsetHeight / 100 + gsap.getProperty(line, "y") : 0;
    [...range.getClientRects()].forEach((r) => addRect(Math.abs(dy) < 1 ? r
      : { left: r.left, right: r.right, top: r.top - dy, bottom: r.bottom - dy, width: r.width, height: r.height }));
    range.detach?.();
  }

  // [data-sticker-block]: hier nooit stickers, op de layout-positie (ook als het vlak nog dichtgeklapt staat)
  zone.querySelectorAll("[data-sticker-block]").forEach((el) => {
    let x = 0;
    let y = 0;
    let node = el;
    while (node && node !== zone) {
      x += node.offsetLeft;
      y += node.offsetTop;
      node = node.offsetParent;
    }
    if (node === zone) rects.push({ left: x, top: y, right: x + el.offsetWidth, bottom: y + el.offsetHeight });
  });

  // Board: een vaste header ligt over de zone heen, daar geen stickers neerleggen of naartoe slepen.
  // (Bij zwaartekracht vallen ze er toch onder vandaan.)
  if (zone.getAttribute("data-sticker-mode") !== "board") return rects;
  // Ook een header die zelf absolute staat binnen een vaste nav (de mobiele balk)
  const pinnedToScreen = (el) => {
    for (let node = el; node && node !== document.body; node = node.parentElement) {
      const position = getComputedStyle(node).position;
      if (position === "fixed" || position === "sticky") return true;
    }
    return false;
  };
  document.querySelectorAll("[data-header]").forEach((el) => {
    if (zone.contains(el)) return;
    if (pinnedToScreen(el)) addRect(el.getBoundingClientRect());
  });

  return rects;
}

function isStickerTextPoint(zone, clientX, clientY) {
  const zoneRect = zone.getBoundingClientRect();
  const x = clientX - zoneRect.left;
  const y = clientY - zoneRect.top;
  return getStickerBlockedRects(zone, zoneRect).some((rect) =>
    x >= rect.left - 4 && x <= rect.right + 4 && y >= rect.top - 4 && y <= rect.bottom + 4
  );
}

function findStickerSpawnPosition(zone, w, h, {
  x,
  y,
  automatic = false,
  autoTopRatio = 1,
  maxRotation = 0.4,
  minimumClearance = 0,
  ignoreElement = null,
  cachedBlockedRects = null,
  ignoreText = false,
} = {}) {
  const zoneRect = zone.getBoundingClientRect();
  const compact = stickerCompact();
  const edgeInset = getStickerEdgeInset(zone);
  const clearance = compact ? Math.max(8, Math.min(minimumClearance, 10)) : Math.max(18, Math.min(w, h) * 0.12, minimumClearance);
  const cos = Math.cos(maxRotation);
  const sin = Math.sin(maxRotation);
  const footprintW = Math.abs(w * cos) + Math.abs(h * sin);
  const footprintH = Math.abs(h * cos) + Math.abs(w * sin);
  const bleed = stickerBleed() * w;
  const minX = footprintW / 2 + (bleed ? -bleed : edgeInset);
  const maxX = zoneRect.width - footprintW / 2 - (bleed ? -bleed : edgeInset);
  const minY = footprintH / 2 + edgeInset;
  const maxY = zoneRect.height - footprintH / 2 - edgeInset;
  if (maxX <= minX || maxY <= minY) return null;

  const blockedRects = ignoreText ? [] : cachedBlockedRects || getStickerBlockedRects(zone, zoneRect);
  const occupiedRects = [...zone.querySelectorAll("[data-sticker-board-item], .sticker-zone__sticker")]
    .filter((el) => el !== ignoreElement)
    .map((el) => {
      const rect = el.getBoundingClientRect();
      return {
        left: rect.left - zoneRect.left,
        right: rect.right - zoneRect.left,
        top: rect.top - zoneRect.top,
        bottom: rect.bottom - zoneRect.top,
      };
    })
    .filter((rect) => rect.right > rect.left && rect.bottom > rect.top);
  const allBlockers = [...blockedRects, ...occupiedRects];

  function isOpen(centerX, centerY) {
    if (centerX < minX || centerX > maxX || centerY < minY || centerY > maxY) return false;
    const left = centerX - footprintW / 2 - clearance;
    const right = centerX + footprintW / 2 + clearance;
    const top = centerY - footprintH / 2 - clearance;
    const bottom = centerY + footprintH / 2 + clearance;
    return !allBlockers.some((rect) =>
      right > rect.left && left < rect.right && bottom > rect.top && top < rect.bottom
    );
  }

  if (!automatic) return Number.isFinite(x) && Number.isFinite(y) && isOpen(x, y) ? { x, y } : null;

  const upperLimit = Math.min(maxY, Math.max(minY, zoneRect.height * autoTopRatio));
  const searchRanges = upperLimit < maxY ? [upperLimit, maxY] : [maxY];
  for (const searchMaxY of searchRanges) {
    if (searchMaxY <= minY) continue;
    // Klein scherm: weinig vrije plekken, dus vaker proberen (goedkoop: alleen rechthoeken vergelijken)
    for (let attempt = 0, tries = compact ? 160 : 48; attempt < tries; attempt++) {
      const candidateX = minX + Math.random() * (maxX - minX);
      const candidateY = minY + Math.random() * (searchMaxY - minY);
      if (isOpen(candidateX, candidateY)) return { x: candidateX, y: candidateY };
    }
  }

  return null;
}

// Ruimte die een gedraaide sticker inneemt, als rechthoek rond zijn midden
function stickerFootprint(x, y, w, h, rotDeg) {
  const a = Math.abs(rotDeg) * Math.PI / 180;
  const fw = w * Math.cos(a) + h * Math.sin(a);
  const fh = h * Math.cos(a) + w * Math.sin(a);
  return { left: x - fw / 2, right: x + fw / 2, top: y - fh / 2, bottom: y + fh / 2 };
}

const stickerFree = (zone, w, h, x, y, rotDeg, blocked) =>
  !!findStickerSpawnPosition(zone, w, h, { x, y, maxRotation: Math.abs(rotDeg) * Math.PI / 180, cachedBlockedRects: blocked });

// Colliders als rechthoeken in zone-coördinaten; een tekst-collider per regel
const STICKER_TEXT_COLLIDER = "h1, h2, h3, h4, h5, h6, p, [data-sticker-collider='lines']";
function stickerColliderRects(zone, zr) {
  const out = [];
  zone.querySelectorAll("[data-sticker-collider]").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    // Een woordmerk telt per plek (zie svgTopAt), niet als één groot blok
    if (stickerIsWordmark(el)) return;
    if (el.matches(STICKER_TEXT_COLLIDER) && !el.querySelector("svg") && Math.abs(getElementRotation(el).angle) < 0.01) {
      out.push(...stickerTextLines(el, zr));
    } else out.push({ left: r.left - zr.left, right: r.right - zr.left, top: r.top - zr.top, bottom: r.bottom - zr.top });
  });
  return out;
}

// Board met kop: de plekken uit STICKER_HEADING_SPOTS. Ligt er iets onder (knop, alinea, header, een
// andere sticker), dan schuift hij een stukje: eerst van de kop af, dan er juist verder overheen.
async function planHeadingStickers(zone, heading, picker, baseW, count) {
  const zr = zone.getBoundingClientRect();
  const lines = stickerTextLines(heading, zr);
  if (!lines.length) return [];
  const m = { lines, first: lines[0], last: lines[lines.length - 1], box: stickerTextBox(lines) };
  const mid = { x: (m.box.left + m.box.right) / 2, y: (m.box.top + m.box.bottom) / 2 };
  const blocked = getStickerBlockedRects(zone, zr, heading);
  // Een sticker raakt de kop hooguit met een hoekje: de letters blijven leesbaar, maar hij hoort er wel bij.
  const compact = stickerCompact();
  const light = (x, y, w, h, rot) => {
    const fp = stickerFootprint(x, y, w, h, rot);
    return lines.every((l) => {
      const ix = Math.min(fp.right, l.right) - Math.max(fp.left, l.left);
      const iy = Math.min(fp.bottom, l.bottom) - Math.max(fp.top, l.top);
      return ix <= 0 || iy <= 0 || (ix <= l.h * (compact ? 0.4 : 0.35) && iy <= l.h * (compact ? 0.24 : 0.12));
    });
  };
  const forced = zone._stickerForce || [];
  const plan = [];
  for (const spot of STICKER_HEADING_SPOTS) {
    if (plan.length >= count) break;
    if (spot.multiline && lines.length < 2) continue;
    if (spot.singleline && lines.length > 1) continue;
    // Een vaste sticker (zie initDurf: Remi's kop) gaat voor
    const own = forced.length ? forced.shift() : null;
    const source = own || picker.pick(spot.prefs);
    if (!source) break;
    await loadStickerRatios([source]);
    const factor = stickerSizeFactor(source);
    const w = baseW * factor;
    const h = w * stickerRatio(source);
    const rot = spot.rot + stickerJitter(1.5);
    const p = spot.at(m, w, h);
    p.x += stickerJitter(w * 0.04);
    p.y += stickerJitter(h * 0.04);
    const len = Math.hypot(p.x - mid.x, p.y - mid.y) || 1;
    const away = { x: (p.x - mid.x) / len, y: (p.y - mid.y) / len };
    const base = spot.at(m, w, h);
    let fit = null;
    for (const k of [0, 0.15, -0.12, 0.3, -0.25, 0.45, 0.6, 0.75, 0.9, 1.1]) {
      const x = p.x + away.x * k * w;
      const y = p.y + away.y * k * h;
      if (stickerFree(zone, w, h, x, y, rot, blocked) && light(x, y, w, h, rot)) { fit = { x, y }; break; }
    }
    if (!fit) {
      if (own) forced.unshift(own);
      else picker.release(source);
      continue;
    }
    plan.push({ source, factor, w, h, x: fit.x, y: fit.y, rot, spot, nudge: { x: (fit.x - base.x) / w, y: (fit.y - base.y) / h } });
    blocked.push(stickerFootprint(fit.x, fit.y, w, h, rot));
  }
  // Vangnet: lukten de vaste plekken niet (smal scherm, een kop over de hele breedte), dan net boven of
  // onder de kop, eerst bij de uiteinden. Ze raken de kop hooguit, en staan altijd helemaal in beeld.
  // Tot het gevraagde aantal (op een smal scherm hooguit 3, daar staat de kop al bijna vol)
  const want = compact ? Math.min(count, 3) : count;
  const AROUND = [[0.18, -1, -6], [0.82, -1, 7], [0.82, 1, -5], [0.18, 1, 6], [0.5, -1, 4], [0.5, 1, -4]];
  for (const [fx, side, tilt] of AROUND) {
    if (plan.length >= want) break;
    const own = forced.length ? forced.shift() : null;
    const source = own || picker.pick(["round", "tekst", "icoon"]);
    if (!source) break;
    await loadStickerRatios([source]);
    const factor = stickerSizeFactor(source);
    const w = baseW * factor;
    const h = w * stickerRatio(source);
    const rot = tilt + stickerJitter(1.5);
    let fit = null;
    for (const k of [0.42, 0.55, 0.7]) {
      const at = (mm, ww, hh) => ({
        x: mm.box.left + (mm.box.right - mm.box.left) * fx,
        y: side < 0 ? mm.box.top - hh * k : mm.box.bottom + hh * k,
      });
      const p = at(m, w, h);
      if (stickerFree(zone, w, h, p.x, p.y, rot, blocked) && light(p.x, p.y, w, h, rot)) { fit = { ...p, at }; break; }
    }
    if (!fit) {
      if (own) forced.unshift(own);
      else picker.release(source);
      continue;
    }
    plan.push({ source, factor, w, h, x: fit.x, y: fit.y, rot, spot: { at: fit.at, rot }, nudge: { x: 0, y: 0 } });
    blocked.push(stickerFootprint(fit.x, fit.y, w, h, rot));
  }
  // Nog steeds te weinig (kop klem tussen de header en de tekst eronder): de dichtstbijzijnde vrije plek rond de
  // kop, in ringen naar buiten. Liever naast de tekst of bij de knoppen dan helemaal geen sticker.
  for (let tries = 0; plan.length < want && tries < 3; tries++) {
    const source = picker.pick(["round", "icoon", "tekst"]);
    if (!source) break;
    await loadStickerRatios([source]);
    const factor = stickerSizeFactor(source);
    const w = baseW * factor;
    const h = w * stickerRatio(source);
    const rot = (plan.length % 2 ? 7 : -7) + stickerJitter(1.5);
    let fit = null;
    for (let ring = 1; ring <= 10 && !fit; ring++) {
      for (let k = 0; k < 16 && !fit; k++) {
        const a = (k / 16) * Math.PI * 2 + ring * 0.4;
        const x = mid.x + Math.cos(a) * ((m.box.right - m.box.left) / 2 + ring * w * 0.3);
        const y = mid.y + Math.sin(a) * ((m.box.bottom - m.box.top) / 2 + ring * h * 0.3);
        if (stickerFree(zone, w, h, x, y, rot, blocked) && light(x, y, w, h, rot)) fit = { x, y };
      }
    }
    if (!fit) { picker.release(source); continue; }
    plan.push({ source, factor, w, h, x: fit.x, y: fit.y, rot });
    blocked.push(stickerFootprint(fit.x, fit.y, w, h, rot));
  }
  return plan;
}

// Board zonder kop: één per schermhoogte, om en om links en rechts, op de vrije plek die het dichtst
// bij dat punt ligt
async function planBandStickers(zone, picker, baseW, count) {
  const zr = zone.getBoundingClientRect();
  // Twee per schermhoogte (om en om links en rechts), tot 8. Tussen de reviews drie: daar is de sectie lang
  const perScreen = zone.querySelector(".review_wrapper") ? 3 : 2;
  const n = Math.min(count, 8, Math.max(1, Math.round((zr.height / Math.max(1, window.innerHeight)) * perScreen)));
  const blocked = getStickerBlockedRects(zone, zr);
  // Hier ook niet over beelden en kaarten. Zweeft een kaart (parallax), dan de hele baan die hij aflegt.
  const drift = Math.min(window.innerHeight, 1000) * 0.25;
  zone.querySelectorAll("img, video, .werk_card, [data-depth], .review").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    const d = el.closest(".werk_card, [data-depth]") ? drift : 0;
    blocked.push({ left: r.left - zr.left, right: r.right - zr.left, top: r.top - zr.top - d, bottom: r.bottom - zr.top + d });
  });
  const plan = [];
  for (let i = 0; i < n; i++) {
    const look = STICKER_BAND_LOOKS[i % STICKER_BAND_LOOKS.length];
    const source = picker.pick(look.prefs);
    if (!source) break;
    await loadStickerRatios([source]);
    const factor = stickerSizeFactor(source);
    const w = baseW * factor;
    const h = w * stickerRatio(source);
    const rot = look.rot + stickerJitter(1.5);
    const tx = zr.width * (i % 2 ? 0.9 : 0.1);
    const ty = zr.height * (i + 0.5) / n;
    let fit = null;
    for (let ring = 0; ring <= 8 && !fit; ring++) {
      const steps = ring ? 12 : 1;
      for (let s = 0; s < steps && !fit; s++) {
        const a = (s / steps) * Math.PI * 2;
        const x = tx + Math.cos(a) * ring * w * 0.35;
        const y = ty + Math.sin(a) * ring * h * 0.35;
        if (stickerFree(zone, w, h, x, y, rot, blocked)) fit = { x, y };
      }
    }
    if (!fit) { picker.release(source); continue; }
    plan.push({ source, factor, w, h, x: fit.x, y: fit.y, rot });
    blocked.push(stickerFootprint(fit.x, fit.y, w, h, rot));
  }
  return plan;
}

// Zwaartekracht: waar ze op moeten landen. Een woordmerk (SVG-collider): boven de s, de r en de q,
// zoals in het ontwerp. Een kop: op de schouders waar een regel uitsteekt, dan op de eerste regel.
// Anders de kaarten, om en om zodat ze over de breedte verdeeld liggen.
function stickerDropTargets(zone, baseW, count = 3) {
  const zr = zone.getBoundingClientRect();
  const cols = [...zone.querySelectorAll("[data-sticker-collider]")].filter((el) => el.getClientRects().length && el.getBoundingClientRect().width > 1);
  const rel = (el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left - zr.left, top: r.top - zr.top, w: r.width, area: r.width * r.height };
  };
  // room: hoe breed het vlak is waar hij op moet blijven liggen; past hij niet, dan valt die plek af
  const svgEl = cols.filter(stickerIsWordmark).sort((a, b) => rel(b).area - rel(a).area)[0];
  if (svgEl) {
    const svg = rel(svgEl);
    // Gelijk verdeeld over het woordmerk, van de eerste tot de laatste letter
    const n = Math.max(1, count);
    return Array.from({ length: n }, (_, i) => (n === 1 ? 0.5 : 0.07 + (0.86 * i) / (n - 1)))
      .map((f) => ({ x: svg.left + svg.w * f, top: svg.top, room: Infinity, svg: svgEl }));
  }
  const head = cols.find((el) => el.matches("h1, h2, h3"));
  const lines = head ? stickerTextLines(head, zr) : [];
  if (lines.length) {
    const out = [];
    lines.forEach((l, i) => {
      const prev = lines[i - 1];
      if (!prev) return;
      if (prev.left - l.left > baseW * 0.8) out.push({ x: (l.left + prev.left) / 2, top: l.top, room: prev.left - l.left });
      if (l.right - prev.right > baseW * 0.8) out.push({ x: (l.right + prev.right) / 2, top: l.top, room: l.right - prev.right });
    });
    // Op de eerste regel: twee als hij breed genoeg is, anders één in het midden
    const f = lines[0];
    if (f.w >= baseW * 2.6) out.push({ x: f.left + f.w * 0.22, top: f.top, room: f.w * 0.44 }, { x: f.right - f.w * 0.22, top: f.top, room: f.w * 0.44 });
    else out.push({ x: f.left + f.w / 2, top: f.top, room: f.w });
    return out;
  }
  const cards = cols.map(rel).sort((a, b) => a.left - b.left);
  return [...cards.filter((c, i) => i % 2 === 0), ...cards.filter((c, i) => i % 2 === 1)]
    .map((c) => ({ x: c.left + c.w * (0.5 + stickerJitter(0.12)), top: c.top, room: c.w * 0.8 }));
}

// Hoogste punt van een SVG-woordmerk tussen x0 en x1 (zone-coördinaten): boven een c of q ligt
// dat lager dan boven de t
function svgTopAt(el, zr, x0, x1) {
  const plan = svgColliderPlan(el);
  if (!plan) return null;
  let top = Infinity;
  plan.prepared.forEach(({ path, length, matrix, scale }) => {
    const pts = samplePath(path, length, plan.samplePx / scale);
    for (let i = 0; i < pts.length; i += 2) {
      const x = pts[i] * matrix.a + pts[i + 1] * matrix.c + matrix.e - zr.left;
      if (x < x0 || x > x1) continue;
      const y = pts[i] * matrix.b + pts[i + 1] * matrix.d + matrix.f - zr.top;
      if (y < top) top = y;
    }
  });
  return Number.isFinite(top) ? top : null;
}

// Vlak boven het landingspunt beginnen, zodat hij kort valt en niet wild stuitert
// Zwaartekracht met een kop of woordmerk: de stickers vallen richting de vloer. Ze starten bovenin,
// verdeeld over de breedte, het liefst boven een plek waar niets onder ligt; komen ze toch op de
// tekst terecht, dan is dat zo. Kaarten (resultaten): zie planDropStickers, die landen erop.
// data-sticker-drop="floor" (naar de vloer) | "on" (erop: kaarten, woordmerk, kop) op de zone kiest zelf.
function stickerDropMode(zone) {
  const own = zone.getAttribute("data-sticker-drop");
  if (own === "floor" || own === "on") return own;
  const cols = [...zone.querySelectorAll("[data-sticker-collider]")];
  if (!cols.length || cols.some(stickerIsWordmark) || cols.some((el) => el.matches("h1, h2, h3"))) return "floor";
  return "on";
}

const FLOOR_WAVES = 1;
async function planFloorStickers(zone, picker, baseW, count) {
  const zr = zone.getBoundingClientRect();
  const base = getStickerBlockedRects(zone, zr);
  // Een vaste header ligt over de bovenkant van de zone: daar niet beginnen
  document.querySelectorAll("[data-header]").forEach((el) => {
    if (zone.contains(el) || getComputedStyle(el).position !== "fixed") return;
    const r = el.getBoundingClientRect();
    if (r.width && r.height) base.push({ left: r.left - zr.left, right: r.right - zr.left, top: r.top - zr.top, bottom: r.bottom - zr.top });
  });
  // Wat eronder ligt (colliders, per regel; een woordmerk als blok) bepaalt of een baan vrij is tot de vloer
  const below = [...stickerColliderRects(zone, zr), ...[...zone.querySelectorAll("[data-sticker-collider]")].filter(stickerIsWordmark).map((el) => {
    const r = el.getBoundingClientRect();
    return { left: r.left - zr.left, right: r.right - zr.left, top: r.top - zr.top, bottom: r.bottom - zr.top };
  })];
  // Fijne banen, zodat er ook bij een brede kop genoeg plekken zijn om er zes uit elkaar te kiezen
  const n = 15;
  const lanes = Array.from({ length: n }, (_, i) => {
    const x = zr.width * (i + 0.5) / n;
    const half = baseW * 0.4;
    return { x, clear: !below.some((r) => r.right > x - half && r.left < x + half) };
  });
  // Eerst de vrije banen, zo ver mogelijk uit elkaar; dan pas banen boven tekst
  const minGap = Math.max(baseW * 1.15, zr.width / (Math.min(count, 6) + 2));
  const chosen = [];
  for (const pass of [true, false]) {
    for (const lane of lanes.filter((l) => l.clear === pass).sort(() => Math.random() - 0.5)) {
      if (chosen.every((c) => Math.abs(c.x - lane.x) >= minGap)) chosen.push(lane);
    }
  }
  // Eén golf: één sticker per vrije baan, kort na elkaar (binnen ~0,6 s). Eerst kwamen er bij meer stickers
  // dan banen nog twee golven achteraan, elk 0,9 s later: dan druppelden ze na de paginawissel nog seconden
  // binnen terwijl je al zat te lezen.
  const plan = [];
  for (let wave = 0; wave < FLOOR_WAVES && plan.length < count; wave++) {
    const blocked = [...base];
    let placed = 0;
    // Eerst de gekozen banen (ver uit elkaar). Te weinig? Dan steeds de baan die het verst van de al
    // geplaatste stickers ligt, zodat ze over de hele breedte verdeeld blijven en niet op een kluitje
    const rest = lanes.filter((l) => !chosen.includes(l));
    const farthest = () => {
      const free = rest.filter((l) => !l.tried);
      if (!free.length) return null;
      const d = (l) => Math.min(Infinity, ...plan.map((p) => Math.abs(p.x - l.x)));
      return free.sort((a, b) => d(b) - d(a))[0];
    };
    const queue = [...chosen].sort(() => Math.random() - 0.5);
    for (let lane = queue.shift() || farthest(); lane; lane = queue.shift() || farthest()) {
      lane.tried = true;
      if (plan.length >= count) break;
      const look = STICKER_DROP_LOOKS[plan.length % STICKER_DROP_LOOKS.length];
      const source = picker.pick(look.prefs);
      if (!source) break;
      await loadStickerRatios([source]);
      const factor = stickerSizeFactor(source);
      const w = baseW * factor;
      const h = w * stickerRatio(source);
      const rot = look.rot + stickerJitter(2);
      // Bovenin een vrije plek, in de buurt van de baan
      let fit = null;
      // Bovenin het liefst; is daar geen plek (een kop over de hele breedte), dan onder de tekst, vlak boven de vloer
      for (let y = h * 0.6 + 8; y < zr.height - h * 0.6 && !fit; y += h * 0.2) {
        for (const dx of [0, 0.3, -0.3, 0.6, -0.6]) {
          const x = lane.x + dx * w + stickerJitter(w * 0.05);
          if (stickerFree(zone, w, h, x, y, rot, blocked)) { fit = { x, y }; break; }
        }
      }
      if (!fit) { picker.release(source); continue; }
      plan.push({ source, factor, w, h, x: fit.x, y: fit.y, rot, delay: wave * 0.9 + placed * 0.1 });
      blocked.push(stickerFootprint(fit.x, fit.y, w, h, rot));
      placed++;
    }
    if (!placed) break;
  }
  return plan;
}

async function planDropStickers(zone, picker, baseW, count) {
  const zr = zone.getBoundingClientRect();
  const blocked = stickerColliderRects(zone, zr);
  const plan = [];
  // Past de gekozen sticker niet (te hoog voor de ruimte erboven), dan een brede proberen
  const tryPlace = (t, source, look) => {
    const factor = stickerSizeFactor(source);
    const w = baseW * factor;
    const h = w * stickerRatio(source);
    const rot = look.rot + stickerJitter(2);
    if (t.room < w * 0.95) return null;
    const x = t.x + stickerJitter(w * 0.06);
    let top = t.top;
    const local = [];
    if (t.svg) {
      const fp = stickerFootprint(x, 0, w, h, rot);
      top = svgTopAt(t.svg, zr, fp.left - 4, fp.right + 4) ?? t.top;
      // Vlak boven de letters mag (de vrije-plek-check houdt anders nog een marge aan)
      local.push({ left: fp.left, right: fp.right, top: top + 14, bottom: top + h });
    }
    for (const lift of [0.62, 0.9, 1.3, 1.8]) {
      const y = top - h * lift;
      if (y < h / 2) break;
      if (stickerFree(zone, w, h, x, y, rot, [...blocked, ...local])) return { source, factor, w, h, x, y, rot };
    }
    return null;
  };
  for (const t of stickerDropTargets(zone, baseW, count)) {
    if (plan.length >= count) break;
    const look = STICKER_DROP_LOOKS[plan.length % STICKER_DROP_LOOKS.length];
    let placed = null;
    for (const prefs of [look.prefs, ["wide"], ["flat"]]) {
      const source = picker.pick(prefs);
      if (!source) break;
      await loadStickerRatios([source]);
      placed = tryPlace(t, source, look);
      if (placed) break;
      picker.release(source);
    }
    if (!placed) continue;
    plan.push(placed);
    blocked.push(stickerFootprint(placed.x, placed.y, placed.w, placed.h, placed.rot));
  }
  return plan;
}

function initStickerZones(scope = document) {
  const zones = [...scope.querySelectorAll("[data-sticker-zone]")];
  if (!zones.length) return;

  if (!getStickerSources().length) return;
  // Nieuwe pagina: wat er hing telt niet meer
  if (scope === document) stickerPageUse = new Map();

  const boardZones = zones.filter((zone) => zone.getAttribute("data-sticker-mode") === "board");
  boardZones.forEach(initStickerBoard);

  // Vallende zones: Matter.js (±25 KB) pas laden als zo'n zone binnen een scherm afstand komt.
  // Staat hij al in beeld (404, korte pagina), dan meteen.
  const gravityZones = zones.filter((zone) => !boardZones.includes(zone));
  gravityZones.forEach((zone) => {
    if (zone._stickerDestroy || zone._stickerPending) return;
    const io = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      io.disconnect();
      zone._stickerPending = null;
      afterTransition(() => loadMatter()
        .then(async (Matter) => {
          await warmZoneColliders(zone);
          // Vliegt er confetti (Durfladder)? Dan even wachten: het opbouwen kost een paar frames
          await confettiGone();
          if (zone.isConnected) initStickerZone(zone, Matter);
        })
        .catch(() => console.warn("Stercq: matter-js kon niet laden")));
    }, { rootMargin: "100% 0px" });
    io.observe(zone);
    zone._stickerPending = io;
  });
  // Matter alvast laden als er even niets gebeurt, niet pas onderweg: dan hapert het scrollen één frame
  if (gravityZones.length && !window.Matter) setTimeout(() => whenIdle(() => afterTransition(() => loadMatter().catch(() => {}))), 2500);
}

function initStickerBoard(zone) {
  if (zone._stickerDestroy || !zone.isConnected) return;

  const sources = getStickerSources();
  if (!sources.length) return;

  const startCount = stickerCount(parseInt(zone.getAttribute("data-sticker-count"), 10));
  const maxCount = stickerCount(parseInt(zone.getAttribute("data-sticker-max"), 10) || 24);
  const sizeRem = stickerRemFor(zone);
  // Bezoekers verplaatsen en gooien, ze maken er geen bij (tenzij de zone dat met data-sticker-spawn vraagt)
  const spawnMode = zone.getAttribute("data-sticker-spawn") || "none";
  const spawnDistance = parseFloat(zone.getAttribute("data-sticker-spawn-distance"));
  const stickers = [];
  const picker = createStickerPicker(zone, sources);
  const heading = stickerAnchorHeading(zone);
  let nextZIndex = 3;
  let activeDrag = null;
  let spawnedStart = false;
  let suppressNextClick = false;
  let pointerInside = false;
  let pointerPosition = null;
  let lastCursorSpawn = null;
  let lastCursorSpawnAt = 0;
  let cursorSpawnPending = false;
  let zoneSize = { width: 0, height: 0 };
  let introCalls = [];
  let zoneVisible = true;
  // Rust: alleen de sticker onder de muis komt los. Meeschuiven met de muis en wiebelen zijn opt-in.
  const pointerField = zone.getAttribute("data-sticker-field") === "true";
  const idleOn = zone.getAttribute("data-sticker-idle") === "true";

  const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const stickerWidth = () => sizeRem * remPx() * stickerSizeScale();
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const edgeInset = getStickerEdgeInset(zone);
  const floorInset = getStickerFloorInset(zone);

  function getPositionBounds(sticker, rect) {
    const radians = Math.abs(sticker.angle * Math.PI / 180);
    const footprintW = sticker.w * Math.cos(radians) + sticker.h * Math.sin(radians);
    const footprintH = sticker.h * Math.cos(radians) + sticker.w * Math.sin(radians);
    const xExtra = Math.max(0, (footprintW - sticker.w) / 2);
    const yExtra = Math.max(0, (footprintH - sticker.h) / 2);
    const bleed = stickerBleed() * sticker.w;
    const xInset = bleed ? xExtra - bleed : Math.min(edgeInset, Math.max(0, (rect.width - footprintW) / 2)) + xExtra;
    const topInset = Math.min(edgeInset, Math.max(0, (rect.height - footprintH) / 2)) + yExtra;

    return {
      minX: xInset,
      maxX: Math.max(xInset, rect.width - sticker.w - xInset),
      minY: topInset,
      maxY: Math.max(topInset, rect.height - sticker.h - yExtra - floorInset),
    };
  }

  // Wiebel in rust. Staat de zone buiten beeld, dan pauzeert hij (zie io hieronder).
  function startIdle(sticker) {
    if (!idleOn || reducedMotion || pointerInside || !sticker.el.isConnected || leaving()) return;
    sticker.idleTween?.kill();
    sticker.idleTween = gsap.to(sticker.img, {
      y: rnd(-2.4, -1.4),
      rotation: rnd(-0.7, 0.7),
      duration: rnd(3.8, 5.4),
      repeat: -1,
      yoyo: true,
      ease: "sine.inOut",
      delay: rnd(0, 1.1),
      paused: !zoneVisible,
    });
  }

  // Wrapper: plek + draai, plus wat de hand doet (optillen, kantelen, slingeren) en een schok van een buur.
  // De schaduw ligt op tafel: kantelt niet mee, schuift verder weg en wordt donkerder naarmate hij hoger hangt.
  function render(sticker) {
    const lift = sticker.lift;
    const x = sticker.x + sticker.jx;
    const y = sticker.y + sticker.jy;
    const rot = sticker.angle + sticker.swing + sticker.jr;
    const tiltX = sticker.tiltX + sticker.mtX;
    const tiltY = sticker.tiltY + sticker.mtY;
    let t = `translate3d(${x}px, ${y}px, 0) rotate(${rot}deg)`;
    if (lift !== 1 || tiltX || tiltY) t += ` perspective(700px) rotateX(${tiltX}deg) rotateY(${tiltY}deg) scale(${lift})`;
    sticker.el.style.transform = t;
    if (sticker.shadow) {
      const k = Math.max(0, lift - 1);
      sticker.shadow.style.transform = `translate3d(${x + k * 90}px, ${y + k * 170}px, 0) rotate(${rot}deg) scale(${1 + k * 0.5})`;
      sticker.shadow.style.opacity = String(Math.min(0.3, k * 2.5));
    }
  }

  function ensureShadow(sticker) {
    if (sticker.shadow) return sticker.shadow;
    const shadow = document.createElement("div");
    shadow.className = "sticker-shadow";
    shadow.setAttribute("aria-hidden", "true");
    shadow.style.width = `${sticker.w}px`;
    shadow.style.height = `${sticker.h}px`;
    if (sticker.img.tagName === "IMG") {
      const img = new Image();
      img.src = sticker.img.currentSrc || sticker.img.src;
      img.alt = "";
      img.draggable = false;
      shadow.appendChild(img);
    } else shadow.classList.add("is-blob");
    shadow.style.zIndex = sticker.el.style.zIndex;
    zone.insertBefore(shadow, sticker.el);
    sticker.shadow = shadow;
    return shadow;
  }

  function toTop(sticker) {
    const z = String(nextZIndex++);
    sticker.el.style.zIndex = z;
    if (sticker.shadow) sticker.shadow.style.zIndex = z;
  }

  function liftTo(sticker, value, duration = 0.3) {
    sticker.liftTween?.kill();
    sticker.liftTween = gsap.to(sticker, { lift: value, duration, ease: "power3.out", onUpdate: () => render(sticker) });
  }

  // Muis boven een sticker: hij komt een klein stukje los van het papier, als uitnodiging om te pakken
  let hovered = null;
  function setHover(sticker) {
    if (hovered === sticker || reducedMotion) return;
    if (hovered && !hovered.flying && activeDrag?.sticker !== hovered && hovered.el.isConnected) liftTo(hovered, 1, 0.35);
    hovered = sticker;
    if (sticker && !sticker.flying && activeDrag?.sticker !== sticker) {
      ensureShadow(sticker);
      liftTo(sticker, 1.035, 0.28);
    }
  }

  // Valt er een sticker naast je neer, dan schrik je even op
  function thud(source) {
    const cx = source.x + source.w / 2;
    const cy = source.y + source.h / 2;
    const radius = source.w * 2;
    stickers.forEach((sticker) => {
      if (sticker === source || sticker.flying || activeDrag?.sticker === sticker) return;
      const dx = sticker.x + sticker.w / 2 - cx;
      const dy = sticker.y + sticker.h / 2 - cy;
      const distance = Math.hypot(dx, dy) || 1;
      if (distance > radius) return;
      const p = 1 - distance / radius;
      sticker.joltTween?.kill();
      sticker.joltTween = gsap.fromTo(sticker,
        { jx: (dx / distance) * 7 * p, jy: -9 * p, jr: rnd(-7, 7) * p },
        { jx: 0, jy: 0, jr: 0, duration: 0.7, ease: "elastic.out(1, 0.32)", onUpdate: () => render(sticker) });
      sticker.eyes?.startle();
    });
  }

  // Slepen: de sticker hangt iets achter de cursor aan en slingert mee met hoe hard je trekt
  function dragTick() {
    const d = activeDrag;
    if (!d) { gsap.ticker.remove(dragTick); return; }
    const sticker = d.sticker;
    const r = Math.min(gsap.ticker.deltaRatio(60), 3);
    const follow = 1 - Math.pow(0.62, r);
    const px = sticker.x;
    const py = sticker.y;
    sticker.x += (d.tx - sticker.x) * follow;
    sticker.y += (d.ty - sticker.y) * follow;
    const vx = (sticker.x - px) / r;
    const vy = (sticker.y - py) / r;
    d.swingV += (clamp(vx * 0.85, -24, 24) - sticker.swing) * 0.2 * r;
    d.swingV *= Math.pow(0.72, r);
    sticker.swing += d.swingV * r;
    sticker.mtX += (clamp(vy * 0.5, -9, 9) - sticker.mtX) * follow;
    sticker.mtY += (clamp(-vx * 0.5, -9, 9) - sticker.mtY) * follow;
    render(sticker);
  }

  // Loslaten: wie gooit, ziet hem doorglijden en uitdraaien; daarna slaat hij plat op een vrije plek.
  // Lag hij boven tekst, dan glijdt hij naar de dichtstbijzijnde vrije plek in de gooirichting.
  function land(sticker, vx, vy, home) {
    sticker.moved = true;
    const rect = zone.getBoundingClientRect();
    const speed = Math.hypot(vx, vy);
    const thrown = speed > 0.35;
    const dirX = thrown ? vx / speed : 0;
    const dirY = thrown ? vy / speed : 0;
    const glide = thrown ? Math.min(speed * 230, rect.width * 0.35) : 0;
    const spin = thrown ? clamp(vx * 12, -30, 30) : 0;
    const angle = clamp(sticker.angle + sticker.swing * 0.6 + spin, -26, 26);
    const probe = { w: sticker.w, h: sticker.h, angle };
    const bounds = getPositionBounds(probe, rect);
    // Klein scherm: daar staat bijna overal tekst. Wat je zelf neerlegt mag over tekst liggen,
    // alleen niet over knoppen en links (anders schiet hij weg en voelt het alsof hij niet wil).
    const blockedRects = stickerCompact()
      ? [...zone.querySelectorAll("a, button, input, textarea, select, label, [data-sticker-collider]")].map((el) => {
          const r = el.getBoundingClientRect();
          return { left: r.left - rect.left, right: r.right - rect.left, top: r.top - rect.top, bottom: r.bottom - rect.top };
        }).filter((r) => r.right > r.left && r.bottom > r.top)
      : getStickerBlockedRects(zone, rect, heading);
    const free = (x, y) => findStickerSpawnPosition(zone, sticker.w, sticker.h, {
      x: x + sticker.w / 2,
      y: y + sticker.h / 2,
      maxRotation: Math.abs(angle * Math.PI / 180),
      minimumClearance: 24,
      ignoreElement: sticker.el,
      cachedBlockedRects: blockedRects,
    });
    let target = null;
    const ex = clamp(sticker.x + dirX * glide, bounds.minX, bounds.maxX);
    const ey = clamp(sticker.y + dirY * glide, bounds.minY, bounds.maxY);
    // Eerst het eindpunt, dan in ringen eromheen
    for (let ring = 0; ring <= 6 && !target; ring++) {
      const steps = ring ? 10 : 1;
      for (let i = 0; i < steps && !target; i++) {
        const a = (i / steps) * Math.PI * 2;
        const x = clamp(ex + Math.cos(a) * ring * 40, bounds.minX, bounds.maxX);
        const y = clamp(ey + Math.sin(a) * ring * 40, bounds.minY, bounds.maxY);
        if (free(x, y)) target = { x, y, angle };
      }
    }
    if (!target) target = { x: home.x, y: home.y, angle: home.angle };

    const distance = Math.hypot(target.x - sticker.x, target.y - sticker.y);
    const duration = clamp(0.16 + distance / 1300, 0.18, 0.75);
    const impact = duration * 0.72;
    sticker.flying = true;
    sticker.flight?.kill();
    sticker.liftTween?.kill();
    sticker.flight = gsap.timeline({
      onUpdate: () => render(sticker),
      onComplete: () => {
        sticker.flying = false;
        sticker.flight = null;
        sticker.rest = { x: target.x, y: target.y, angle: target.angle };
        if (pointerInside && pointerPosition) applyPointerField(pointerPosition.x, pointerPosition.y);
        else startIdle(sticker);
      },
    })
      .to(sticker, { x: target.x, y: target.y, angle: target.angle, swing: 0, mtX: 0, mtY: 0, tiltX: 0, tiltY: 0, duration, ease: "power3.out" }, 0)
      .to(sticker, { lift: 0.94, duration: 0.09, ease: "power2.in" }, Math.max(0, impact - 0.09))
      .call(() => thud(sticker), null, impact)
      .to(sticker, { lift: 1, duration: 0.55, ease: "elastic.out(1, 0.42)" }, impact);
  }

  // Pagina gaat weg: niet meer op de muis reageren (anders blies dat een sticker na het eraf poppen weer op)
  const leaving = () => !!zone.closest('[data-barba="container"]')?._leaving;

  function applyPointerField(clientX, clientY) {
    if (!pointerField || reducedMotion || leaving()) return;

    pointerInside = true;
    pointerPosition = { x: clientX, y: clientY };

    const rect = zone.getBoundingClientRect();
    const normalizedX = clamp((clientX - rect.left - rect.width / 2) / Math.max(1, rect.width / 2), -1, 1);
    const normalizedY = clamp((clientY - rect.top - rect.height / 2) / Math.max(1, rect.height / 2), -1, 1);
    const sharedX = -normalizedX * 9;
    const sharedY = -normalizedY * 7;
    const radius = Math.max(240, Math.hypot(rect.width, rect.height) * 0.55);

    stickers.forEach((sticker) => {
      if (activeDrag?.sticker === sticker) return;

      sticker.idleRestartCall?.kill();
      sticker.idleTween?.kill();
      sticker.idleTween = null;

      const stickerRect = sticker.el.getBoundingClientRect();
      const dx = stickerRect.left + stickerRect.width / 2 - clientX;
      const dy = stickerRect.top + stickerRect.height / 2 - clientY;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const proximity = 1 - clamp(distance / radius, 0, 1);
      const localPush = proximity * 10;

      sticker.pointerToX?.(clamp(sharedX + (dx / distance) * localPush, -16, 16));
      sticker.pointerToY?.(clamp(sharedY + (dy / distance) * localPush, -14, 14));
      sticker.pointerToRotation?.(clamp(normalizedX * 3.5 + (dx / radius) * proximity * 2.5, -6, 6));
      sticker.pointerToScale?.(1 + proximity * 0.04);
    });
  }

  function resetPointerField() {
    pointerInside = false;
    pointerPosition = null;

    stickers.forEach((sticker) => {
      sticker.pointerToX?.(0);
      sticker.pointerToY?.(0);
      sticker.pointerToRotation?.(0);
      sticker.pointerToScale?.(1);
      sticker.idleRestartCall?.kill();
      sticker.idleRestartCall = gsap.delayedCall(0.55, () => startIdle(sticker));
    });
  }

  // Andere breedte: wat nog op zijn plek aan de kop zit, gaat mee met de regels; wat de bezoeker
  // verplaatst heeft, schuift naar verhouding mee
  function updateZoneSize() {
    const rect = zone.getBoundingClientRect();
    const scaleX = zoneSize.width ? rect.width / zoneSize.width : 1;
    const scaleY = zoneSize.height ? rect.height / zoneSize.height : 1;
    let measured = null;
    const measure = () => {
      if (measured || !heading) return measured;
      const lines = stickerTextLines(heading, rect);
      if (lines.length) measured = { lines, first: lines[0], last: lines[lines.length - 1], box: stickerTextBox(lines) };
      return measured;
    };

    stickers.forEach((sticker) => {
      sticker.w = stickerWidth() * (sticker.factor || 1);
      sticker.h = sticker.w * sticker.ratio;
      const bounds = getPositionBounds(sticker, rect);
      const m = sticker.spot && !sticker.moved && !sticker.flying ? measure() : null;
      if (m) {
        const p = sticker.spot.at(m, sticker.w, sticker.h);
        sticker.x = clamp(p.x + sticker.nudge.x * sticker.w - sticker.w / 2, bounds.minX, bounds.maxX);
        sticker.y = clamp(p.y + sticker.nudge.y * sticker.h - sticker.h / 2, bounds.minY, bounds.maxY);
      } else {
        sticker.x = clamp(sticker.x * scaleX, bounds.minX, bounds.maxX);
        sticker.y = clamp(sticker.y * scaleY, bounds.minY, bounds.maxY);
      }
      sticker.el.style.width = `${sticker.w}px`;
      sticker.el.style.height = `${sticker.h}px`;
      if (sticker.shadow) {
        sticker.shadow.style.width = `${sticker.w}px`;
        sticker.shadow.style.height = `${sticker.h}px`;
      }
      render(sticker);
    });

    zoneSize = { width: rect.width, height: rect.height };
  }

  function removeSticker(sticker) {
    const index = stickers.indexOf(sticker);
    if (index === -1) return;
    stickers.splice(index, 1);
    sticker.idleTween?.kill();
    sticker.idleRestartCall?.kill();
    sticker.popTween?.kill();
    sticker.flight?.kill();
    sticker.liftTween?.kill();
    sticker.joltTween?.kill();
    sticker.shadow?.remove();
    if (hovered === sticker) hovered = null;
    gsap.killTweensOf(sticker.img);
    sticker.eyes?.destroy();
    picker.release(sticker.source);
    if (activeDrag?.sticker === sticker) activeDrag = null;

    if (reducedMotion) {
      sticker.el.remove();
      return;
    }

    gsap.to(sticker.img, {
      scale: 0.6,
      opacity: 0,
      duration: 0.2,
      ease: "power2.in",
      onComplete: () => sticker.el.remove(),
    });
  }

  // Sticker in de zone zetten: midden (x, y), draaiing in graden. extra: factor (maat), spot/nudge (plek aan de kop)
  function addSticker(source, made, w, x, y, angle, extra = {}) {
    // img heet zo omdat het meestal een <img> is; bij de ogen is het een div met de SVG
    const { face: img, ratio, eyes } = made;
    const h = w * ratio;
    const sticker = {
      el: document.createElement("div"),
      img,
      eyes,
      source,
      x: x - w / 2,
      y: y - h / 2,
      w,
      h,
      ratio,
      angle,
      factor: extra.factor || 1,
      spot: extra.spot || null,
      nudge: extra.nudge || { x: 0, y: 0 },
      moved: false,
      lift: 1, tiltX: 0, tiltY: 0, mtX: 0, mtY: 0, swing: 0, jx: 0, jy: 0, jr: 0,
      shadow: null,
      flying: false,
      rest: null,
    };
    if (pointerField) {
      sticker.pointerToX = gsap.quickTo(img, "x", { duration: 0.48, ease: "power3.out" });
      sticker.pointerToY = gsap.quickTo(img, "y", { duration: 0.48, ease: "power3.out" });
      sticker.pointerToRotation = gsap.quickTo(img, "rotation", { duration: 0.48, ease: "power3.out" });
      // quickTo kan "scale" niet resetten (GSAP splitst die in scaleX/scaleY), dus beide apart
      const pointerToScaleX = gsap.quickTo(img, "scaleX", { duration: 0.48, ease: "power3.out" });
      const pointerToScaleY = gsap.quickTo(img, "scaleY", { duration: 0.48, ease: "power3.out" });
      sticker.pointerToScale = (value) => { pointerToScaleX(value); pointerToScaleY(value); };
    }

    sticker.el.className = "sticker-board__sticker";
    sticker.el.setAttribute("data-sticker-board-item", "");
    sticker.el.setAttribute("role", "button");
    sticker.el.setAttribute("aria-label", "Sticker verplaatsen met de pijltjestoetsen");
    sticker.el.tabIndex = 0;
    sticker.el.style.width = `${w}px`;
    sticker.el.style.height = `${h}px`;
    sticker.el.style.zIndex = String(nextZIndex++);
    sticker.el.appendChild(img);
    zone.appendChild(sticker.el);

    stickers.push(sticker);
    render(sticker);

    if (!reducedMotion) {
      // Dezelfde binnenkomst als elke sticker op de site (IN.sticker): erop geplakt
      sticker.popTween = gsap.fromTo(img, { scale: 1.5, autoAlpha: 0, rotate: rnd(-20, 20) }, {
        scale: 1,
        autoAlpha: 1,
        rotate: 0,
        duration: 0.5,
        ease: "back.out(2.2)",
        onComplete: () => {
          sticker.popTween = null;
          if (pointerInside && pointerPosition) applyPointerField(pointerPosition.x, pointerPosition.y);
          else startIdle(sticker);
        },
      });
    }
    return sticker;
  }

  async function makeFace(source) {
    let made;
    try { made = await createStickerFace(source); } catch (error) { picker.release(source); return null; }
    if (!zone._stickerDestroy) { made.eyes?.destroy(); picker.release(source); return null; }
    return made;
  }

  // Uit het plan (zie planHeadingStickers / planBandStickers)
  async function spawnPlanned(p) {
    if (!zone._stickerDestroy) return;
    const made = await makeFace(p.source);
    if (made) addSticker(p.source, made, p.w, p.x, p.y, p.rot, p);
  }

  // Alleen met data-sticker-spawn: een bezoeker plakt er zelf een (icoontjes eerst)
  async function spawn(centerX, centerY, automatic = false) {
    if (!zone._stickerDestroy) return;
    const source = picker.pick(["icoon", "any"]);
    if (!source) return;
    const made = await makeFace(source);
    if (!made) return;
    const factor = stickerSizeFactor(source);
    const w = stickerWidth() * factor;
    const h = w * made.ratio;
    const position = findStickerSpawnPosition(zone, w, h, {
      x: centerX,
      y: centerY,
      automatic,
      maxRotation: Math.PI / 15,
      minimumClearance: 24,
    });
    if (!position) { made.eyes?.destroy(); picker.release(source); return; }
    addSticker(source, made, w, position.x, position.y, STICKER_BAND_LOOKS[stickers.length % STICKER_BAND_LOOKS.length].rot + stickerJitter(2), { factor });
    // De oudste popt weg, maar de ogen blijven
    if (stickers.length > maxCount) removeSticker(stickers.find((item) => !item.eyes) || stickers[0]);
  }

  function maybeSpawnFromCursor(event) {
    if (spawnMode !== "cursor" || event.pointerType !== "mouse" || event.buttons || activeDrag) return;
    if (event.target.closest("[data-sticker-board-item], a, button, input, textarea, select, label")) return;
    if (cursorSpawnPending) return;

    const rect = zone.getBoundingClientRect();
    const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    const minimumDistance = Number.isFinite(spawnDistance) && spawnDistance > 0
      ? spawnDistance
      : stickerWidth() * 1.8;
    const now = performance.now();
    if (lastCursorSpawn && Math.hypot(point.x - lastCursorSpawn.x, point.y - lastCursorSpawn.y) < minimumDistance) return;
    if (now - lastCursorSpawnAt < 360) return;
    if (isStickerTextPoint(zone, event.clientX, event.clientY)) return;

    lastCursorSpawn = point;
    lastCursorSpawnAt = now;
    cursorSpawnPending = true;
    spawn(point.x, point.y).finally(() => { cursorSpawnPending = false; });
  }

  function onClick(event) {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    // Touch heeft geen cursor om stickers mee te strooien: daar plakt een tik op een lege plek er een
    if (spawnMode !== "click" && !(spawnMode === "cursor" && lastPointerType !== "mouse")) return;
    if (event.target.closest("[data-sticker-board-item], a, button, input, textarea, select, label") || isStickerTextPoint(zone, event.clientX, event.clientY)) return;
    const rect = zone.getBoundingClientRect();
    spawn(event.clientX - rect.left, event.clientY - rect.top);
  }

  // Touch: tikken = opspringen, vasthouden (0,3 s) = oppakken, vegen = gewoon scrollen.
  // Zo blokkeert een duim die op een sticker begint nooit het scrollen.
  let lastPointerType = "mouse";
  let press = null;
  const PRESS_SLOP = 10;

  function hop(sticker) {
    if (reducedMotion) return;
    sticker.flight?.kill();
    sticker.liftTween?.kill();
    sticker.idleTween?.kill();
    sticker.idleTween = null;
    ensureShadow(sticker);
    toTop(sticker);
    sticker.flying = true;
    const side = Math.random() < 0.5 ? -1 : 1;
    sticker.eyes?.startle();
    sticker.flight = gsap.timeline({
      onUpdate: () => render(sticker),
      onComplete: () => {
        sticker.flying = false;
        sticker.flight = null;
        startIdle(sticker);
      },
    })
      .to(sticker, { lift: 1.16, swing: side * 9, duration: 0.18, ease: "power2.out" })
      .to(sticker, { lift: 0.94, swing: 0, duration: 0.12, ease: "power2.in" })
      .call(() => thud(sticker))
      .to(sticker, { lift: 1, duration: 0.5, ease: "elastic.out(1, 0.42)" });
  }

  function cancelPress() {
    press?.timer.kill();
    press = null;
  }

  function onPointerDown(event) {
    lastPointerType = event.pointerType;
    const el = event.target.closest("[data-sticker-board-item]");
    if (!el || event.button !== 0) return;
    const sticker = stickers.find((item) => item.el === el);
    if (!sticker) return;

    suppressNextClick = true;
    if (event.pointerType !== "mouse") {
      cancelPress();
      press = {
        sticker,
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        last: event,
        timer: gsap.delayedCall(0.3, () => {
          if (!press) return;
          const { last } = press;
          press = null;
          navigator.vibrate?.(8);
          beginDrag(sticker, last);
        }),
      };
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    beginDrag(sticker, event);
  }

  function beginDrag(sticker, event) {
    if (!sticker.el.isConnected) return;
    sticker.idleTween?.kill();
    sticker.idleTween = null;
    sticker.idleRestartCall?.kill();
    sticker.popTween?.kill();
    sticker.popTween = null;
    sticker.pointerToX?.(0);
    sticker.pointerToY?.(0);
    sticker.pointerToRotation?.(0);
    sticker.pointerToScale?.(1);
    // Halverwege een worp weer gepakt: vanaf waar hij nu is
    const wasFlying = sticker.flying;
    sticker.flight?.kill();
    sticker.flight = null;
    sticker.flying = false;
    sticker.liftTween?.kill();
    sticker.joltTween?.kill();
    sticker.jx = sticker.jy = sticker.jr = 0;
    ensureShadow(sticker);
    toTop(sticker);
    sticker.el.classList.add("is-dragging");

    const rect = zone.getBoundingClientRect();
    const cx = rect.left + sticker.x + sticker.w / 2;
    const cy = rect.top + sticker.y + sticker.h / 2;
    // Waar je hem vastpakt, -1 tot 1: die kant komt los van het papier
    const nx = clamp((event.clientX - cx) / (sticker.w / 2), -1, 1);
    const ny = clamp((event.clientY - cy) / (sticker.h / 2), -1, 1);
    activeDrag = {
      sticker,
      pointerId: event.pointerId,
      offsetX: event.clientX - cx,
      offsetY: event.clientY - cy,
      tx: sticker.x,
      ty: sticker.y,
      swingV: 0,
      samples: [{ x: event.clientX, y: event.clientY, t: performance.now() }],
      // Laatste plek waar hij vrij lag, voor als er bij het loslaten nergens plek is
      home: wasFlying && sticker.rest ? sticker.rest : { x: sticker.x, y: sticker.y, angle: sticker.angle },
    };
    try { zone.setPointerCapture(event.pointerId); } catch (e) { /* vinger al los */ }

    if (!reducedMotion) {
      sticker.liftTween = gsap.to(sticker, {
        lift: 1.12,
        tiltX: ny * 16,
        tiltY: -nx * 16,
        duration: 0.34,
        ease: "back.out(2.2)",
        onUpdate: () => render(sticker),
      });
      gsap.ticker.add(dragTick);
    }
    sticker.eyes?.shock();
  }

  function onPointerMove(event) {
    if (press && press.pointerId === event.pointerId) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > PRESS_SLOP) cancelPress();
      else press.last = event;
      return;
    }
    if (activeDrag && activeDrag.pointerId === event.pointerId) {
      event.preventDefault();

      // In de lucht mag hij over tekst heen; pas bij het neerleggen moet hij vrij liggen
      const d = activeDrag;
      const rect = zone.getBoundingClientRect();
      const sticker = d.sticker;
      const bounds = getPositionBounds(sticker, rect);
      d.tx = clamp(event.clientX - rect.left - d.offsetX - sticker.w / 2, bounds.minX, bounds.maxX);
      d.ty = clamp(event.clientY - rect.top - d.offsetY - sticker.h / 2, bounds.minY, bounds.maxY);
      d.samples.push({ x: event.clientX, y: event.clientY, t: performance.now() });
      if (d.samples.length > 8) d.samples.shift();
      if (reducedMotion) {
        sticker.x = d.tx;
        sticker.y = d.ty;
        render(sticker);
      }
    } else if (event.pointerType === "mouse" && !event.buttons) {
      const over = event.target.closest?.("[data-sticker-board-item]");
      setHover(over ? stickers.find((item) => item.el === over) || null : null);
    }

    if (event.pointerType === "mouse") {
      applyPointerField(event.clientX, event.clientY);
      maybeSpawnFromCursor(event);
    }
  }

  function onPointerLeave() {
    if (!activeDrag) setHover(null);
    if (!activeDrag && pointerInside) resetPointerField();
  }

  function finishDrag(event) {
    if (press && press.pointerId === event.pointerId) {
      const { sticker } = press;
      cancelPress();
      if (event.type === "pointerup") hop(sticker);
      return;
    }
    if (!activeDrag || activeDrag.pointerId !== event.pointerId) return;
    const d = activeDrag;
    const sticker = d.sticker;
    activeDrag = null;
    gsap.ticker.remove(dragTick);
    sticker.liftTween?.kill();
    sticker.el.classList.remove("is-dragging");
    sticker.eyes?.calm();
    setTimeout(() => { suppressNextClick = false; }, 0);
    if (zone.hasPointerCapture(event.pointerId)) zone.releasePointerCapture(event.pointerId);

    // Gooisnelheid uit de laatste ~100 ms (px per ms); stilgehouden voor het loslaten = gewoon neerleggen
    const now = performance.now();
    const recent = d.samples.filter((p) => now - p.t < 100);
    let vx = 0;
    let vy = 0;
    if (recent.length >= 2) {
      const a = recent[0];
      const b = recent[recent.length - 1];
      const dt = Math.max(16, b.t - a.t);
      vx = (b.x - a.x) / dt;
      vy = (b.y - a.y) / dt;
    }

    if (reducedMotion) {
      sticker.moved = true;
      sticker.x = d.tx;
      sticker.y = d.ty;
      if (!findStickerSpawnPosition(zone, sticker.w, sticker.h, { x: sticker.x + sticker.w / 2, y: sticker.y + sticker.h / 2, maxRotation: Math.abs(sticker.angle * Math.PI / 180), minimumClearance: 24, ignoreElement: sticker.el, cachedBlockedRects: getStickerBlockedRects(zone, zone.getBoundingClientRect(), heading) })) {
        sticker.x = d.home.x;
        sticker.y = d.home.y;
      }
      render(sticker);
      return;
    }
    land(sticker, vx, vy, d.home);
  }

  function onKeyDown(event) {
    const el = event.target.closest("[data-sticker-board-item]");
    if (!el || !event.key.startsWith("Arrow")) return;
    const sticker = stickers.find((item) => item.el === el);
    if (!sticker) return;

    event.preventDefault();
    const rect = zone.getBoundingClientRect();
    const distance = event.shiftKey ? 24 : 8;
    let proposedX = sticker.x;
    let proposedY = sticker.y;
    if (event.key === "ArrowLeft") proposedX -= distance;
    if (event.key === "ArrowRight") proposedX += distance;
    if (event.key === "ArrowUp") proposedY -= distance;
    if (event.key === "ArrowDown") proposedY += distance;
    const bounds = getPositionBounds(sticker, rect);
    const nextX = clamp(proposedX, bounds.minX, bounds.maxX);
    const nextY = clamp(proposedY, bounds.minY, bounds.maxY);
    // De kop telt niet mee: daar horen ze juist op te plakken
    const safePosition = findStickerSpawnPosition(zone, sticker.w, sticker.h, {
      x: nextX + sticker.w / 2,
      y: nextY + sticker.h / 2,
      maxRotation: Math.abs(sticker.angle * Math.PI / 180),
      minimumClearance: 24,
      ignoreElement: sticker.el,
      cachedBlockedRects: getStickerBlockedRects(zone, rect, heading),
    });
    if (!safePosition) return;
    sticker.moved = true;
    sticker.x = safePosition.x - sticker.w / 2;
    sticker.y = safePosition.y - sticker.h / 2;
    toTop(sticker);
    render(sticker);
  }

  // De vaste compositie: eerst de kop laten landen, dan de stickers erop plakken, één voor één
  async function spawnStartSet() {
    if (spawnedStart) return;
    spawnedStart = true;
    // Iets anders bepaalt wanneer (de Durfladder: pas als de kop bij de trede is)
    if (zone._stickerWait) await zone._stickerWait;
    if (!zone._stickerDestroy) return;
    const cap = stickerCount(heading ? 6 : 8);
    const count = Math.min(Number.isNaN(startCount) ? cap : startCount, cap);
    if (!(count > 0)) return;
    // Vorm telt bij tekststickers en foto's; icoontjes pas meten als er een gekozen wordt
    await loadStickerRatios(sources.filter((source) => source.kind !== "icoon"));
    if (heading) await stickerHeadingSettled(heading);
    if (!zone._stickerDestroy) return;
    const plan = heading
      ? await planHeadingStickers(zone, heading, picker, stickerWidth(), count)
      : await planBandStickers(zone, picker, stickerWidth(), count);
    if (!zone._stickerDestroy) return;
    plan.forEach((p, i) => introCalls.push(gsap.delayedCall(0.1 + i * 0.14, () => spawnPlanned(p))));
  }

  const io = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting) spawnStartSet();
  }, { threshold: 0.25 });
  // Buiten beeld wiebelt er niets: anders rekent elke sticker elke frame door
  const visibilityIO = new IntersectionObserver(([entry]) => {
    zoneVisible = entry.isIntersecting;
    stickers.forEach((sticker) => sticker.idleTween?.paused(!zoneVisible));
  });
  visibilityIO.observe(zone);
  const ro = new ResizeObserver(updateZoneSize);

  zoneSize = { width: zone.getBoundingClientRect().width, height: zone.getBoundingClientRect().height };
  zone.addEventListener("click", onClick);
  zone.addEventListener("pointerdown", onPointerDown);
  zone.addEventListener("pointermove", onPointerMove);
  zone.addEventListener("pointerleave", onPointerLeave);
  zone.addEventListener("pointerup", finishDrag);
  zone.addEventListener("pointercancel", finishDrag);
  zone.addEventListener("keydown", onKeyDown);
  // Sticker in je hand: de pagina scrolt niet mee. Anders altijd gewoon scrollen.
  const onTouchMove = (event) => { if (activeDrag && event.cancelable) event.preventDefault(); };
  const onContextMenu = (event) => { if (activeDrag || press) event.preventDefault(); };
  zone.addEventListener("touchmove", onTouchMove, { passive: false });
  zone.addEventListener("contextmenu", onContextMenu);

  zone._stickerDestroy = () => {
    io.disconnect();
    visibilityIO.disconnect();
    ro.disconnect();
    introCalls.forEach((call) => call.kill());
    if (activeDrag && zone.hasPointerCapture(activeDrag.pointerId)) {
      zone.releasePointerCapture(activeDrag.pointerId);
    }
    zone.removeEventListener("click", onClick);
    zone.removeEventListener("pointerdown", onPointerDown);
    zone.removeEventListener("pointermove", onPointerMove);
    zone.removeEventListener("pointerleave", onPointerLeave);
    zone.removeEventListener("pointerup", finishDrag);
    zone.removeEventListener("pointercancel", finishDrag);
    zone.removeEventListener("keydown", onKeyDown);
    zone.removeEventListener("touchmove", onTouchMove);
    zone.removeEventListener("contextmenu", onContextMenu);
    cancelPress();
    gsap.ticker.remove(dragTick);
    stickers.forEach((sticker) => {
      sticker.idleTween?.kill();
      sticker.idleRestartCall?.kill();
      sticker.popTween?.kill();
      sticker.flight?.kill();
      sticker.liftTween?.kill();
      sticker.joltTween?.kill();
      gsap.killTweensOf(sticker.img);
      sticker.eyes?.destroy();
      sticker.shadow?.remove();
      sticker.el.remove();
    });
    stickers.length = 0;
    zone._stickerDestroy = null;
  };

  ro.observe(zone);
  io.observe(zone);
}

function initStickerZone(zone, Matter) {
  if (zone._stickerDestroy || !zone.isConnected) return;

  const sources = getStickerSources();
  if (!sources.length) return;

  const { Engine, Bodies, Composite, Body } = Matter;
  const startCount = stickerCount(parseInt(zone.getAttribute("data-sticker-count"), 10));
  const maxCount = stickerCount(parseInt(zone.getAttribute("data-sticker-max"), 10) || 24);
  const sizeRem = stickerRemFor(zone);
  // Bezoekers gooien en duwen, ze maken er geen bij (tenzij de zone dat met data-sticker-spawn vraagt)
  const spawnMode = zone.getAttribute("data-sticker-spawn") || "none";
  const spawnDistance = parseFloat(zone.getAttribute("data-sticker-spawn-distance"));

  const engine = Engine.create({ enableSleeping: true });
  engine.gravity.y = reducedMotion ? 0 : 1;


  const stickers = [];
  const picker = createStickerPicker(zone, sources);
  let statics = [];
  let running = false;
  let inViewNow = false;
  let lastCursorSpawn = null;
  let lastCursorSpawnAt = 0;
  let cursorSpawnPending = false;

  const remPx = () => parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const stickerWidth = () => sizeRem * remPx() * stickerSizeScale();

  // Vloer, wanden en tekst als statische bodies, in zone-coördinaten
  // Inline SVG-colliders gebruiken benaderde lijnsegmenten langs de SVG-paden,
  // zodat stickers op de logo-vorm landen in plaats van op één grote rechthoek.
  function createSvgPathBodies(el, zr) {
    const plan = svgColliderPlan(el);
    if (!plan) return [];
    const { prepared, samplePx } = plan;
    const thickness = Math.max(6, Math.min(12, samplePx * 0.75));
    const bodies = [];

    prepared.forEach(({ path, length, matrix, scale }) => {
      const step = samplePx / scale;
      let previous = null;
      // Punten in de eigen coördinaten van het pad: die veranderen niet bij scrollen, dus eenmalig meten
      const pts = samplePath(path, length, step);
      const sampleCount = pts.length / 2 - 1;

      for (let i = 0; i <= sampleCount; i++) {
        const point = { x: pts[i * 2], y: pts[i * 2 + 1] };
        const current = {
          x: point.x * matrix.a + point.y * matrix.c + matrix.e - zr.left,
          y: point.x * matrix.b + point.y * matrix.d + matrix.f - zr.top,
        };

        if (previous) {
          const dx = current.x - previous.x;
          const dy = current.y - previous.y;
          const segmentLength = Math.hypot(dx, dy);

          // Skip SVG subpath jumps (M commands) instead of bridging empty space.
          if (segmentLength > samplePx * 2.5) {
            previous = current;
            continue;
          }

          if (segmentLength > 1) {
            bodies.push(Bodies.rectangle(
              (previous.x + current.x) / 2,
              (previous.y + current.y) / 2,
              segmentLength + thickness * 0.35,
              thickness,
              { isStatic: true, angle: Math.atan2(dy, dx), friction: 0.8 }
            ));
          }
        }

        previous = current;
      }
    });

    return bodies;
  }

  // Alleen opnieuw opbouwen (en de stickers wakker maken) als er echt iets verschoven is. Anders gaan
  // liggende stickers bij elke keer terugscrollen opnieuw schuiven en lijkt het of ze zich verplaatsen.
  let staticsKey = "";
  function buildStatics({ wakeAll = true } = {}) {
    const zr = zone.getBoundingClientRect();
    const key = [zr.width, zr.height, ...[...zone.querySelectorAll("[data-sticker-collider]")].flatMap((el) => {
      const r = el.getBoundingClientRect();
      return [r.left - zr.left, r.top - zr.top, r.width, r.height];
    })].map((v) => Math.round(v / 3)).join(",");
    if (key === staticsKey) return;
    staticsKey = key;
    Composite.remove(engine.world, statics);
    const t = 200;
    statics = [
      Bodies.rectangle(zr.width / 2, zr.height + t / 2, zr.width * 3, t, { isStatic: true }),
      // Plafond: een omhoog gegooide sticker kaatst terug in plaats van uit beeld te verdwijnen
      Bodies.rectangle(zr.width / 2, -t / 2, zr.width * 3, t, { isStatic: true }),
      Bodies.rectangle(-t / 2, zr.height / 2, t, zr.height * 4, { isStatic: true }),
      Bodies.rectangle(zr.width + t / 2, zr.height / 2, t, zr.height * 4, { isStatic: true }),
    ];
    zone.querySelectorAll("[data-sticker-collider]").forEach((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const pathBodies = stickerIsWordmark(el) ? createSvgPathBodies(el, zr) : [];
      if (pathBodies.length) {
        statics.push(...pathBodies);
      } else if (el.matches(STICKER_TEXT_COLLIDER) && Math.abs(getElementRotation(el).angle) < 0.01) {
        // Kop of alinea: elke regel apart, zodat stickers op de letters liggen (en op de schouders
        // waar een regel uitsteekt) in plaats van op de onzichtbare rand van het blok
        stickerTextLines(el, zr).forEach((l) => statics.push(Bodies.rectangle(
          (l.left + l.right) / 2, (l.top + l.bottom) / 2, l.w, l.h,
          { isStatic: true, friction: 0.8, chamfer: { radius: Math.min(8, l.h / 3) } }
        )));
      } else {
        // Gedraaide kaart (Webflow-transform of rotate): de echte, schuine rechthoek als collider,
        // anders blijven stickers op de onzichtbare hoeken van de bounding box liggen.
        const { angle, scale } = getElementRotation(el);
        const w = el.offsetWidth ? el.offsetWidth * scale : r.width;
        const h = el.offsetHeight ? el.offsetHeight * scale : r.height;
        statics.push(Bodies.rectangle(
          r.left - zr.left + r.width / 2,
          r.top - zr.top + r.height / 2,
          w, h,
          { isStatic: true, angle, chamfer: { radius: Math.min(12, h / 2) } }
        ));
      }
    });
    Composite.add(engine.world, statics);
    // Na een maatwijziging alles opnieuw laten zakken; bij terugscrollen niet: wat ligt, blijft liggen
    if (wakeAll) stickers.forEach((s) => Matter.Sleeping.set(s.body, false));
  }

  function removeSticker(s) {
    if (held?.s === s) held = null;
    Composite.remove(engine.world, s.body);
    stickers.splice(stickers.indexOf(s), 1);
    s.eyes?.destroy();
    picker.release(s.source);
    gsap.to(s.img, { scale: 0, rotation: "+=" + rnd(-30, 30), duration: 0.3, ease: "back.in(2)", onComplete: () => s.el.remove() });
  }

  // Sticker als body in de wereld: midden (x, y), hoek in radialen
  function addBody(source, made, w, x, y, angle, calm = false) {
    const { face: img, ratio, eyes } = made;
    const h = w * ratio;
    const el = document.createElement("div");
    el.className = "sticker-zone__sticker";
    el.style.width = w + "px";
    el.style.height = h + "px";
    el.appendChild(img);
    zone.appendChild(el);

    const body = Bodies.rectangle(x, y, w * 0.96, h * 0.96, {
      chamfer: { radius: Math.min(w, h) * 0.08 },
      // Neergelegd (de compositie) stuitert minder dan wat een bezoeker gooit
      restitution: calm ? 0.25 : 0.45,
      friction: calm ? 0.5 : 0.3,
      frictionAir: 0.01,
      angle,
    });
    Body.setAngularVelocity(body, calm ? rnd(-0.015, 0.015) : rnd(-0.08, 0.08));
    Composite.add(engine.world, body);

    const s = { el, img, body, w, h, eyes, source };
    stickers.push(s);
    render(s);

    // Pop: schaal op de img, de wrapper is van de physics
    if (!reducedMotion) gsap.fromTo(img, { scale: 0 }, { scale: 1, duration: 0.5, ease: POP_EASE });
    start();
    return s;
  }

  async function makeFace(source) {
    let made;
    try { made = await createStickerFace(source); } catch (e) { picker.release(source); return null; }
    if (!zone._stickerDestroy) { made.eyes?.destroy(); picker.release(source); return null; }
    return made;
  }

  // Uit het plan (zie planDropStickers)
  async function dropPlanned(p) {
    if (!zone._stickerDestroy) return;
    const made = await makeFace(p.source);
    if (made) addBody(p.source, made, p.w, p.x, p.y, p.rot * Math.PI / 180, true);
  }

  // Alleen met data-sticker-spawn: een bezoeker laat er zelf een vallen (icoontjes eerst)
  async function spawn(x, y, automatic = false) {
    if (!zone._stickerDestroy) return;
    const source = picker.pick(["icoon", "any"]);
    if (!source) return;
    const made = await makeFace(source);
    if (!made) return;
    const w = stickerWidth() * stickerSizeFactor(source);
    const h = w * made.ratio;

    // Eerst een vrije plek. Op een klein scherm staat bijna overal tekst: lukt het niet, dan mag hij
    // boven tekst starten (hij valt toch naar beneden)
    const spawnAt = (ignoreText) => findStickerSpawnPosition(zone, w, h, { x, y, automatic, autoTopRatio: 0.58, maxRotation: 0.4, ignoreText });
    const position = spawnAt(false) || (automatic && stickerCompact() ? spawnAt(true) : null);
    if (!position) { made.eyes?.destroy(); picker.release(source); return; }
    addBody(source, made, w, position.x, position.y, rnd(-0.2, 0.2));
    if (stickers.length > maxCount) removeSticker(stickers.find((item) => !item.eyes) || stickers[0]);
  }

  function maybeSpawnFromCursor(event) {
    if (zone._stickerHold || spawnMode !== "cursor" || event.pointerType !== "mouse" || event.buttons || !inViewNow) return;
    if (event.target.closest("a, button, input, textarea, select, label")) return;
    if (cursorSpawnPending) return;

    const rect = zone.getBoundingClientRect();
    const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    const minimumDistance = Number.isFinite(spawnDistance) && spawnDistance > 0
      ? spawnDistance
      : stickerWidth() * 1.8;
    const now = performance.now();
    if (lastCursorSpawn && Math.hypot(point.x - lastCursorSpawn.x, point.y - lastCursorSpawn.y) < minimumDistance) return;
    if (now - lastCursorSpawnAt < 360) return;
    if (isStickerTextPoint(zone, event.clientX, event.clientY)) return;

    lastCursorSpawn = point;
    lastCursorSpawnAt = now;
    cursorSpawnPending = true;
    spawn(point.x, point.y).finally(() => { cursorSpawnPending = false; });
  }

  function render(s) {
    const { x, y } = s.body.position;
    s.el.style.transform = `translate(${x - s.w / 2}px, ${y - s.h / 2}px) rotate(${s.body.angle}rad)`;
  }

  // Matter wil stappen van max ~16.7ms: lange frames (120Hz-wissels, haperende tab)
  // in gelijke substappen hakken, zodat stickers niet door een collider schieten.
  function tick() {
    steerHeld();
    // Alles ligt stil (Matter-sleeping): niet rekenen en geen transforms schrijven.
    // Spawnen en wegslaan maken bodies wakker, dan loopt hij weer.
    if (stickers.every((s) => s.body.isSleeping)) return;
    const dt = Math.min(gsap.ticker.deltaRatio(60) * (1000 / 60), 50);
    const steps = Math.max(1, Math.ceil(dt / (1000 / 60)));
    for (let i = 0; i < steps; i++) Engine.update(engine, dt / steps);
    stickers.forEach(render);
    // Ogen die vallen of rollen blijven naar de cursor kijken
    if (eyesPointer) stickers.forEach((s) => { if (s.eyes && !s.body.isSleeping) s.eyes.lookAt(eyesPointer.x, eyesPointer.y); });
  }

  function start() {
    if (running || !inViewNow) return;
    running = true;
    gsap.ticker.add(tick);
  }

  function stop() {
    if (!running) return;
    running = false;
    gsap.ticker.remove(tick);
  }

  // Pakken en gooien. Opgetild hangt hij boven alles (sensor: botst nergens tegen),
  // je trekt hem met wat vertraging mee en hij slingert mee. Loslaten = gooien met je eigen snelheid.
  let held = null;
  let suppressClick = false;
  function stickerAt(clientX, clientY) {
    const zr = zone.getBoundingClientRect();
    const hit = Matter.Query.point(stickers.map((s) => s.body), { x: clientX - zr.left, y: clientY - zr.top })[0];
    return hit ? stickers.find((s) => s.body === hit) : null;
  }

  function steerHeld() {
    if (!held) return;
    const b = held.s.body;
    Matter.Sleeping.set(b, false);
    const vx = (held.tx - b.position.x) * 0.3;
    const vy = (held.ty - b.position.y) * 0.3;
    Body.setVelocity(b, { x: vx, y: vy });
    const targetAngle = held.a0 + Math.max(-0.45, Math.min(0.45, vx * 0.035));
    Body.setAngularVelocity(b, (targetAngle - b.angle) * 0.2);
  }

  // Touch: tikken = wegschieten, vasthouden (0,3 s) = oppakken, vegen = gewoon scrollen
  let lastPointerType = "mouse";
  let press = null;
  function cancelPress() {
    press?.timer.kill();
    press = null;
  }
  function flick(s) {
    Matter.Sleeping.set(s.body, false);
    Body.setVelocity(s.body, { x: s.body.velocity.x + rnd(-2.5, 2.5), y: -rnd(9, 13) });
    Body.setAngularVelocity(s.body, rnd(-0.25, 0.25));
    gsap.fromTo(s.img, { scale: 1.15 }, { scale: 1, duration: 0.5, ease: "elastic.out(1, 0.45)", overwrite: "auto" });
    s.eyes?.startle();
    start();
  }

  function onPointerDown(event) {
    lastPointerType = event.pointerType;
    if (event.button !== 0 || reducedMotion || !inViewNow || zone._stickerHold) return;
    if (event.target.closest("a, button, input, textarea, select, label")) return;
    const s = stickerAt(event.clientX, event.clientY);
    if (!s) return;
    suppressClick = true;
    if (event.pointerType !== "mouse") {
      cancelPress();
      press = {
        s,
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        last: event,
        timer: gsap.delayedCall(0.3, () => {
          if (!press) return;
          const { last } = press;
          press = null;
          if (!stickers.includes(s)) return;
          navigator.vibrate?.(8);
          grab(s, last);
        }),
      };
      return;
    }
    event.preventDefault();
    grab(s, event);
  }

  function grab(s, event) {
    const zr = zone.getBoundingClientRect();
    const px = event.clientX - zr.left;
    const py = event.clientY - zr.top;
    held = {
      s,
      pointerId: event.pointerId,
      ox: px - s.body.position.x,
      oy: py - s.body.position.y,
      tx: s.body.position.x,
      ty: s.body.position.y,
      a0: s.body.angle,
      samples: [{ x: event.clientX, y: event.clientY, t: performance.now() }],
    };
    s.body.isSensor = true;
    try { zone.setPointerCapture(event.pointerId); } catch (e) { /* vinger al los */ }
    s.el.classList.add("is-held");
    zone.classList.add("is-holding-sticker");
    gsap.to(s.img, { scale: 1.12, duration: 0.32, ease: "back.out(2.2)", overwrite: "auto" });
    s.eyes?.shock();
    start();
  }

  function releaseHeld(event) {
    if (press && press.pointerId === event.pointerId) {
      const { s } = press;
      cancelPress();
      if (event.type === "pointerup" && stickers.includes(s)) flick(s);
      return;
    }
    if (!held || held.pointerId !== event.pointerId) return;
    const { s, samples } = held;
    held = null;
    if (zone.hasPointerCapture(event.pointerId)) zone.releasePointerCapture(event.pointerId);
    setTimeout(() => { suppressClick = false; }, 0);
    const now = performance.now();
    const recent = samples.filter((p) => now - p.t < 100);
    let vx = 0;
    let vy = 0;
    if (recent.length >= 2) {
      const a = recent[0];
      const b = recent[recent.length - 1];
      const dt = Math.max(16, b.t - a.t);
      // px per ms → Matter-snelheid (px per stap van 16,7 ms)
      vx = ((b.x - a.x) / dt) * 16.7;
      vy = ((b.y - a.y) / dt) * 16.7;
      const speed = Math.hypot(vx, vy);
      if (speed > 26) { vx = (vx / speed) * 26; vy = (vy / speed) * 26; }
    }
    s.body.isSensor = false;
    Matter.Sleeping.set(s.body, false);
    Body.setVelocity(s.body, { x: vx, y: vy });
    Body.setAngularVelocity(s.body, Math.max(-0.3, Math.min(0.3, vx * 0.012)));
    s.el.classList.remove("is-held");
    zone.classList.remove("is-holding-sticker");
    gsap.to(s.img, { scale: 1, duration: 0.55, ease: "elastic.out(1, 0.45)", overwrite: "auto" });
    s.eyes?.calm();
    start();
  }

  const swatEnabled = zone.getAttribute("data-sticker-swat") !== "false";
  let lastPointer = null;

  function onPointerMove(event) {
    if (press && press.pointerId === event.pointerId) {
      if (Math.hypot(event.clientX - press.x, event.clientY - press.y) > 10) cancelPress();
      else press.last = event;
      return;
    }
    if (held && held.pointerId === event.pointerId) {
      const zr = zone.getBoundingClientRect();
      held.tx = Math.max(0, Math.min(zr.width, event.clientX - zr.left)) - held.ox;
      held.ty = Math.max(0, Math.min(zr.height, event.clientY - zr.top)) - held.oy;
      held.samples.push({ x: event.clientX, y: event.clientY, t: performance.now() });
      if (held.samples.length > 8) held.samples.shift();
      return;
    }
    if (event.pointerType === "mouse" && !event.buttons && !reducedMotion) {
      zone.classList.toggle("is-over-sticker", !zone._stickerHold && !!stickerAt(event.clientX, event.clientY));
    }
    maybeSpawnFromCursor(event);
    if (!swatEnabled || reducedMotion || !inViewNow || event.pointerType !== "mouse" || event.buttons) {
      lastPointer = null;
      return;
    }

    const zoneRect = zone.getBoundingClientRect();
    const pointer = { x: event.clientX - zoneRect.left, y: event.clientY - zoneRect.top };
    const previous = lastPointer;
    lastPointer = pointer;
    if (!previous) return;

    const moveX = pointer.x - previous.x;
    const moveY = pointer.y - previous.y;
    const movement = Math.hypot(moveX, moveY);
    if (movement < 2) return;

    const radius = Math.max(128, stickerWidth() * 1.45);
    const now = performance.now();
    stickers.forEach((sticker) => {
      // Veeg je over de ogen heen, dan schrikken ze
      if (sticker.eyes && Math.hypot(sticker.body.position.x - pointer.x, sticker.body.position.y - pointer.y) < Math.max(sticker.w, sticker.h) * 0.75) {
        sticker.eyes.startle();
      }
      if (now - (sticker.lastSwatAt || 0) < 220) return;

      const dx = sticker.body.position.x - pointer.x;
      const dy = sticker.body.position.y - pointer.y;
      const distance = Math.hypot(dx, dy);
      if (distance >= radius) return;

      const awayX = distance > 0.001 ? dx / distance : moveX / movement;
      const awayY = distance > 0.001 ? dy / distance : moveY / movement;
      const proximity = 1 - distance / radius;
      const kick = Math.min(9, 2.5 + movement * 0.35) * proximity;
      let velocityX = sticker.body.velocity.x + awayX * kick;
      let velocityY = sticker.body.velocity.y + awayY * kick;
      const speed = Math.hypot(velocityX, velocityY);

      if (speed > 15) {
        velocityX = (velocityX / speed) * 15;
        velocityY = (velocityY / speed) * 15;
      }

      Matter.Sleeping.set(sticker.body, false);
      Body.setVelocity(sticker.body, { x: velocityX, y: velocityY });
      const spin = ((moveX * awayY - moveY * awayX) / movement) * 0.12 * proximity;
      Body.setAngularVelocity(sticker.body, Math.max(-0.18, Math.min(0.18, sticker.body.angularVelocity + spin)));
      sticker.lastSwatAt = now;
    });
  }

  function onPointerLeave() {
    lastPointer = null;
    zone.classList.remove("is-over-sticker");
  }

  function onClick(e) {
    if (suppressClick) { suppressClick = false; return; }
    // Touch heeft geen cursor: daar laat een tik op een lege plek een sticker vallen
    if (zone._stickerHold || (spawnMode !== "click" && !(spawnMode === "cursor" && lastPointerType !== "mouse"))) return;
    if (e.target.closest("a, button, input, textarea, select, label") || isStickerTextPoint(zone, e.clientX, e.clientY)) return;
    const zr = zone.getBoundingClientRect();
    spawn(e.clientX - zr.left, e.clientY - zr.top);
  }

  let spawnedStart = false;
  const introCalls = [];
  // De vaste compositie: elk op zijn eigen landingsplek, kort na elkaar
  async function spawnStartSet() {
    if (spawnedStart) return;
    spawnedStart = true;
    // Naar de vloer bij een kop of leeg vlak (werk-hero, 404): ruimte voor meer, standaard 8.
    // Op kaarten of een woordmerk (resultaten, footer): hooguit 4.
    const mode = stickerDropMode(zone);
    const wordmark = [...zone.querySelectorAll("[data-sticker-collider]")].some(stickerIsWordmark);
    const roomy = mode === "floor" && !wordmark;
    const cap = stickerCount(roomy ? 12 : wordmark ? 6 : STICKER_DROP_LOOKS.length);
    const count = Math.min(isNaN(startCount) ? (roomy ? stickerCount(8) : cap) : startCount, cap);
    if (!(count > 0)) return;
    await loadStickerRatios(sources.filter((source) => source.kind !== "icoon"));
    if (!zone._stickerDestroy) return;
    // Een woordmerk (footer): gelijk verdeeld bovenop de letters. Anders naar de vloer.
    let plan = mode === "floor" && !wordmark ? await planFloorStickers(zone, picker, stickerWidth(), count) : [];
    // Geen vrije plek bovenin (mobiel: overal tekst), of kaarten: dan erop
    if (!plan.length) plan = await planDropStickers(zone, picker, stickerWidth(), count);
    if (!zone._stickerDestroy) return;
    plan.forEach((p, i) => introCalls.push(gsap.delayedCall(p.delay ?? i * 0.18, () => dropPlanned(p))));
    // Tekst in de zone kan nog binnenkomen terwijl de stickers vallen: als die er staat de vloer en
    // de randen nog één keer meten, terwijl de stickers nog zakken. Daarna ligt alles echt stil.
    const last = Math.max(0, ...plan.map((p, i) => p.delay ?? i * 0.18));
    introCalls.push(gsap.delayedCall(last + 0.9, () => buildStatics()));
  }

  // Alleen rekenen als de zone in beeld is
  // Een scene (zie DONKERE SCENE) kan de zone vasthouden met zone._stickerHold tot de kaarten liggen
  function wake() {
    buildStatics({ wakeAll: false });
    start();
    spawnStartSet();
  }
  const io = new IntersectionObserver(([entry]) => {
    inViewNow = entry.isIntersecting;
    if (!inViewNow) stop();
    else if (!zone._stickerHold) wake();
  }, { threshold: 0.25 });
  io.observe(zone);
  zone._stickerRelease = () => {
    zone._stickerHold = false;
    if (inViewNow) wake();
  };

  let resizeTimer;
  const ro = new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(buildStatics, 150);
  });
  ro.observe(zone);

  zone.addEventListener("click", onClick);
  zone.addEventListener("pointerdown", onPointerDown);
  zone.addEventListener("pointermove", onPointerMove);
  zone.addEventListener("pointerleave", onPointerLeave);
  zone.addEventListener("pointerup", releaseHeld);
  zone.addEventListener("pointercancel", releaseHeld);
  const onTouchMove = (event) => { if (held && event.cancelable) event.preventDefault(); };
  const onContextMenu = (event) => { if (held || press) event.preventDefault(); };
  zone.addEventListener("touchmove", onTouchMove, { passive: false });
  zone.addEventListener("contextmenu", onContextMenu);
  buildStatics();

  zone._stickerDestroy = () => {
    stop();
    io.disconnect();
    ro.disconnect();
    clearTimeout(resizeTimer);
    // Anders spawnen er na een paginawissel nog stickers in een opgeruimde engine
    introCalls.forEach((call) => call.kill());
    zone.removeEventListener("click", onClick);
    zone.removeEventListener("pointerdown", onPointerDown);
    zone.removeEventListener("pointermove", onPointerMove);
    zone.removeEventListener("pointerleave", onPointerLeave);
    zone.removeEventListener("pointerup", releaseHeld);
    zone.removeEventListener("pointercancel", releaseHeld);
    zone.removeEventListener("touchmove", onTouchMove);
    zone.removeEventListener("contextmenu", onContextMenu);
    cancelPress();
    zone.classList.remove("is-over-sticker", "is-holding-sticker");
    held = null;
    stickers.forEach((s) => { s.eyes?.destroy(); s.el.remove(); });
    stickers.length = 0;
    Composite.clear(engine.world, false);
    Engine.clear(engine);
    zone._stickerDestroy = null;
    zone._stickerRelease = null;
  };
}

function destroyStickerZones(scope = document) {
  scope.querySelectorAll("[data-sticker-zone]").forEach((zone) => {
    zone._stickerPending?.disconnect();
    zone._stickerPending = null;
    zone._stickerDestroy?.();
  });
}

// ==========================================================
// ZWARTE SCENE — resultaten
// De zwarte sectie scrolt gewoon binnen, leeg. Pas als het hele scherm zwart is, blijft hij staan
// en komt de inhoud: de kop komt omhoog, elke scrollstap smijt een kaart op tafel (het getal telt op),
// dan de knop, en als de laatste kaart ligt vallen de stickers erop. Daarna scrolt hij gewoon weer weg.
//
// Op class (._100vh_sectie) of data-scene="dark"; data-scene="none" zet hem uit.
// Kaarten: .result of [data-scene-card]. Het eerste h1-h4 in een kaart telt op (data-count="false" niet).
// Past de inhoud niet in beeld (mobiel), dan blijft hij niet staan: zodra het scherm zwart is komt de kop
// en klappen de kaarten neer die in beeld staan, de rest zodra hij in beeld komt.
// ==========================================================

const SCENE_SELECTOR = '[data-scene="dark"], ._100vh_sectie';

// Een sectie laten staan met position: sticky in een eigen houder (de extra scrollruimte zit in de houder).
// De marges van de sectie gaan naar de houder, zodat alles eromheen op dezelfde plek blijft.
// freeze: bij een paginawissel vastzetten waar hij nu staat (de scroll-reset mag hem niet meer verplaatsen).
function holdSticky(section, { top, dist }) {
  const el = document.createElement("div");
  el.className = "scene-hold";
  section.parentNode.insertBefore(el, section);
  el.appendChild(section);
  const prev = section.getAttribute("style");
  const size = () => {
    section.style.marginTop = section.style.marginBottom = "";
    const cs = getComputedStyle(section);
    el.style.marginTop = cs.marginTop;
    el.style.marginBottom = cs.marginBottom;
    section.style.marginTop = section.style.marginBottom = "0px";
    section.style.top = `${top()}px`;
    el.style.height = `${section.offsetHeight + dist()}px`;
  };
  el.style.width = "100%";
  el.style.position = "relative";
  section.style.position = "sticky";
  size();
  ScrollTrigger.addEventListener("refreshInit", size);
  return {
    el,
    freeze() {
      const r = section.getBoundingClientRect();
      ScrollTrigger.removeEventListener("refreshInit", size);
      Object.assign(section.style, { position: "fixed", top: `${r.top}px`, left: `${r.left}px`, width: `${r.width}px`, height: `${r.height}px`, zIndex: section.style.zIndex });
    },
    destroy() {
      ScrollTrigger.removeEventListener("refreshInit", size);
      if (el.parentNode) { el.parentNode.insertBefore(section, el); el.remove(); }
      if (prev == null) section.removeAttribute("style");
      else section.setAttribute("style", prev);
    },
  };
}

function initDarkScenes(scope = document) {
  if (reducedMotion) return;
  scope.querySelectorAll(SCENE_SELECTOR).forEach((section) => {
    if (section._scene || section.getAttribute("data-scene") === "none") return;
    section._scene = createDarkScene(section);
  });
}

function destroyDarkScenes(scope = document) {
  scope.querySelectorAll(SCENE_SELECTOR).forEach((section) => {
    section._scene?.destroy();
    section._scene = null;
  });
}

// Bij een paginawissel: de pin laten staan waar hij staat, de scroll-reset mag hem niet meer verplaatsen
function freezeDarkScenes(scope = document) {
  return [...scope.querySelectorAll(SCENE_SELECTOR)].map((section) => section._scene?.freeze());
}

function countUp(el) {
  if (!el || el.getAttribute("data-count") === "false") return null;
  const text = el._countText ?? (el._countText = el.textContent);
  const m = text.match(/^(\D*?)(\d+(?:[.,]\d+)?)([\s\S]*)$/);
  if (!m) return null;
  const [, pre, num, post] = m;
  const decimals = (num.split(/[.,]/)[1] || "").length;
  const sep = num.includes(",") ? "," : ".";
  const target = parseFloat(num.replace(",", "."));
  const o = { v: 0 };
  // Breedte vasthouden, anders verspringt de kaart terwijl de cijfers lopen
  el.style.minWidth = el.offsetWidth + "px";
  return gsap.to(o, {
    v: target,
    duration: Math.min(1.1, 0.45 + target * 0.012),
    ease: "power3.out",
    onUpdate: () => { el.textContent = pre + o.v.toFixed(decimals).replace(".", sep) + post; },
    onComplete: () => { el.textContent = text; el.style.minWidth = ""; },
  });
}

function createDarkScene(section) {
  const cards = [...section.querySelectorAll("[data-scene-card], .result")];
  if (!cards.length) return null;
  const inner = section.querySelector(".regular_container") || section;
  const heading = [...section.querySelectorAll("h1, h2, h3")].find((h) => !h.closest("[data-scene-card], .result"));
  const ctas = [...section.querySelectorAll("[data-scene-cta], .button-052")];
  const numbers = cards.map((card) => card.querySelector("h1, h2, h3, h4"));

  const sts = [];
  const anims = [];
  let shown = 0;
  let lastSlam = -1;
  let headingShown = false;
  let done = false;

  const holdsStickers = section.hasAttribute("data-sticker-zone");
  if (holdsStickers) section._stickerHold = true;

  gsap.set(cards, { autoAlpha: 0 });
  if (heading) gsap.set(heading, { autoAlpha: 0 });
  if (ctas.length) gsap.set(ctas, { autoAlpha: 0, scale: 0.3 });

  // Inhoud van de sectie (kop t/m kaarten). De kaarten zelf tellen ook: gedraaid steken ze buiten hun rij uit.
  function contentBox() {
    const sr = section.getBoundingClientRect();
    let top = Infinity;
    let bottom = -Infinity;
    [...inner.children, ...cards].forEach((el) => {
      const r = el.getBoundingClientRect();
      if (!r.height) return;
      top = Math.min(top, r.top - sr.top);
      bottom = Math.max(bottom, r.bottom - sr.top);
    });
    return { top, bottom };
  }
  // Onderkant van de vaste menubalk (op mobiel ligt die over de bovenkant). Op zijn layoutplek: bij het laden
  // schuift de balk nog van boven binnen (transform), dat telt niet mee.
  const headerBottom = () => {
    const bar = [...document.querySelectorAll("[data-header]")].find((el) => el.offsetHeight > 0 && getComputedStyle(el).position === "fixed");
    if (bar) return Math.round(bar.offsetTop + bar.offsetHeight);
    const r = [...document.querySelectorAll("[data-header]")].map((el) => el.getBoundingClientRect()).find((x) => x.height > 0 && x.top < vh() * 0.3);
    return r ? Math.round(r.bottom) : 0;
  };
  // Ruimte onder de menubalk, met wat lucht boven en onder
  const room = () => vh() - headerBottom() - 24;
  const box = contentBox();
  // Vastzetten als de inhoud in beeld past. Past hij net niet onder de menubalk (laptop: 1440 x 900), dan
  // wordt hij zoveel kleiner als nodig, maar nooit meer dan FIT_MIN: anders niet vastzetten.
  const FIT_MIN = 0.8;
  const pinned = box.bottom - box.top <= vh() - 24 && (box.bottom - box.top) * FIT_MIN <= room();
  let fitK = 1;
  // Schalen vanaf de bovenkant van de inhoud (gemeten zonder schaal en zonder verschuiving)
  const fit = () => {
    if (!pinned) return contentBox();
    gsap.set(inner, { scale: 1, y: 0 });
    const b = contentBox();
    fitK = Math.min(1, room() / (b.bottom - b.top));
    const innerTop = inner.getBoundingClientRect().top - section.getBoundingClientRect().top;
    gsap.set(inner, { scale: fitK, transformOrigin: `50% ${Math.round(b.top - innerTop)}px` });
    return b;
  };
  // Zover staat de sectie boven de rand als hij blijft staan: de inhoud in het midden van de ruimte onder de
  // menubalk (eerst stond hij in het midden van het scherm, en dan viel de kop half achter de balk),
  // maar nooit zo ver dat er onderaan weer pagina onder vandaan komt (het scherm blijft helemaal zwart).
  // Kan de sectie niet verder omhoog en zit de kop dan nog onder de balk, dan schuift de inhoud zelf omlaag.
  const offset = () => {
    const b = fit();
    const h = (b.bottom - b.top) * fitK;
    const want = headerBottom() + 12 + Math.max(0, room() - h) / 2;
    const off = Math.max(0, Math.min(Math.round(b.top - want), section.offsetHeight - vh()));
    if (pinned) gsap.set(inner, { y: Math.max(0, Math.round(want - (b.top - off))) });
    return off;
  };

  function showHeading() {
    if (headingShown || !heading) return;
    headingShown = true;
    ensureSplit([heading]);
    gsap.set(heading, { autoAlpha: 1 });
    const lines = heading._split?.lines;
    if (lines?.length) anims.push(gsap.fromTo(lines, { yPercent: -140 }, { yPercent: 0, duration: REVEAL_DUR, ease: REVEAL_EASE, stagger: REVEAL_STAGGER, overwrite: "auto" }));
    else anims.push(gsap.fromTo(heading, { y: "1.5rem", autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: REVEAL_DUR, ease: REVEAL_EASE }));
  }

  // Kaart wordt op tafel gelegd: iets groter en scheef, dan plat. Geen schok meer: rustig, maar wel met gewicht.
  function slam(i) {
    const card = cards[i];
    const rot = base(card);
    const now = gsap.ticker.time;
    const delay = Math.max(0, lastSlam + 0.2 - now);
    lastSlam = now + delay;
    const side = i % 2 ? 1 : -1;
    const tl = gsap.timeline({ delay });
    tl.fromTo(card, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.12, ease: "none" }, 0)
      .fromTo(card, { scale: pinned ? 1.35 : 1.25, rotation: rot + side * rnd(6, 10), yPercent: -6 },
        { scale: 1, rotation: rot, yPercent: 0, duration: 0.38, ease: "power3.in" }, 0)
      .to(card, { scaleX: 1.015, scaleY: 0.985, duration: 0.06, ease: "power2.out" }, 0.38)
      .to(card, { scaleX: 1, scaleY: 1, duration: 0.35, ease: "power2.out" }, 0.44)
      .call(() => {
        const c = countUp(numbers[i]);
        if (c) anims.push(c);
      }, null, 0.38);
    if (i === cards.length - 1) tl.call(finish, null, 0.6);
    anims.push(tl);
  }

  function finish() {
    if (done) return;
    done = true;
    if (ctas.length) anims.push(gsap.to(ctas, { autoAlpha: 1, scale: 1, duration: 0.6, ease: POP_EASE, stagger: 0.08 }));
    if (holdsStickers) {
      section._stickerHold = false;
      section._stickerRelease?.();
    }
  }

  function showUpTo(count) {
    while (shown < Math.min(count, cards.length)) slam(shown++);
  }

  let hold = null;
  if (pinned) {
    // Blijft staan zodra hij het hele scherm vult. Eerste kaart komt vanzelf na de kop, daarna één per scrollstap;
    // na de laatste nog even blijven staan, dan vallen de stickers terwijl je kijkt.
    const steps = cards.length + 2.5;
    const dist = () => Math.round(steps * vh() * 0.2);
    // Sticky in plaats van een GSAP-pin: bij die pin meldde Chrome twee keer een layout shift van 1.0 (het
    // maximum), ook al sprong er niets. Sticky doet de browser zelf: geen shift, en ook geen hapering.
    hold = holdSticky(section, { top: () => -offset(), dist });
    sts.push(ScrollTrigger.create({
      trigger: hold.el,
      start: () => "top " + -offset() + "px",
      end: () => "+=" + dist(),
      // Eerst deze meten: triggers verderop (reviews, werk) zijn al eerder aangemaakt
      // en zouden anders de extra scrollruimte missen en veel te vroeg afgaan
      refreshPriority: 1,
      invalidateOnRefresh: true,
      onEnter: () => {
        showHeading();
        anims.push(gsap.delayedCall(0.35, () => showUpTo(1)));
      },
      onUpdate: (self) => {
        if (self.progress === 0) return;
        showHeading();
        showUpTo(Math.floor(self.progress * steps));
      },
    }));
  } else {
    // "Helemaal zwart" = de sectie raakt de onderkant van de vaste menubalk (zie headerBottom),
    // anders verdwijnt de kop er meteen onder
    let armed = false;
    sts.push(ScrollTrigger.create({
      trigger: section,
      start: () => "top " + headerBottom() + "px",
      invalidateOnRefresh: true,
      once: true,
      onEnter: () => {
        armed = true;
        showHeading();
        let n = 0;
        cards.forEach((card, i) => { if (card.getBoundingClientRect().top < vh() * 0.88) n = i + 1; });
        showUpTo(n);
      },
    }));
    cards.forEach((card, i) => {
      sts.push(ScrollTrigger.create({ trigger: card, start: "top 88%", onEnter: () => { if (armed) showUpTo(i + 1); } }));
    });
  }

  return {
    freeze() {
      sts.forEach((st) => st.disable(false));
      hold?.freeze();
    },
    destroy() {
      sts.forEach((st) => st.kill(true));
      anims.forEach((a) => a.kill());
      hold?.destroy();
      hold = null;
      if (holdsStickers) section._stickerHold = false;
      numbers.forEach((el) => { if (el?._countText != null) el.textContent = el._countText; });
      gsap.set([...cards, inner, ...(heading ? [heading] : []), ...ctas], { clearProps: "opacity,visibility,transform" });
    },
  };
}

// ==========================================================
// KLEURENSCENE (Over Stercq) — je wordt de sectie in gezogen
// Een sectie met twee of meer .color_container's (elk met .large_logo_wrap en het woordmerk, precies even
// groot) wordt één scène van één schermhoogte die blijft staan terwijl je scrolt.
// Alles speelt op eigen tempo, net als op een telefoon (niet meer aan de scroll):
// 1. Komt het eerste vlak in beeld, dan vallen de stickers uit de hero naar beneden (met zwaartekracht) en wordt
//    het woord van groot en uit elkaar naar zijn plek gezogen; de punt valt erop.
// 2. Staat de scène vast, dan vegen de volgende kleuren van onder omhoog (het woord wisselt mee van kleur, de
//    woordmerken liggen precies op elkaar) en komt de slogan. Dan staat hij stil.
// 3. Scrol je verder, dan duik je door de punt: die groeit vanzelf tot het scherm crème is en de pagina scrolt
//    mee tot je in de volgende sectie staat. Terug net zo: de punt krimpt en je staat weer bij de slogan.
//    Scrol je door terwijl 2 nog speelt, dan maakt hij dat versneld af en duikt daarna.
// Boven het begin terug: alles gaat terug naar de beginstand. data-scene="kleur" zet hem aan, "none" uit.
// Op een telefoon (smal, zie STATES_LIST_MQ) staat hij niet vast en is er geen duik: zodra hij in beeld komt
// speelt 2 t/m 4 als één moment op eigen tempo, terwijl je gewoon doorscrolt.
// Bij reduced motion staat alles gewoon onder elkaar.
// ==========================================================

// Regels die buiten hun masker wachten: 140%, zoals overal op de site. Het masker knipt ruimer dan de regel
// (zie .tr-line-mask), dus bij 105% stak de bovenkant van het volgende woord er nog onder uit.
const LINE_OUT = 140;

// Het inzuigen als moment (seconden). Start zodra de bovenkant van het vlak hier is.
const KLEUR_INTRO = { start: "top 40%", suck: 1.1, dotAt: 0.9, dot: 0.6, hurry: 3.5 };
// Het inzuigen: zo groot (scale) en zo ver uit elkaar (spread, deel van de woordbreedte) begint het woord
const KLEUR_SUCK = { scale: 1.7, spread: 0.5, scaleMobile: 1.3, spreadMobile: 0.3 };
// Op een telefoon staat hij niet vast: hij speelt als één moment op eigen tempo zodra hij in beeld komt
// (vastzetten met de kleuren aan de scroll werkte met een duim niet: korte veeg = vast, harde veeg = alle
// kleuren in een flits). Seconden: wanneer de vlakken vegen, hoe lang en hoe ver uit elkaar, dan de slogan.
const KLEUR_PHONE = { start: "top 30%", bandsAt: 0.75, band: 0.45, bandGap: 0.3, sloganAfter: 0.1 };
// Desktop: de scène staat vast (pin, in schermhoogtes). De kleuren en de slogan spelen op eigen, vast tempo zodra
// het vlak er bijna staat. De duik hangt aan de scroll: vanaf diveAt (deel van de pin) groeit de punt met je mee,
// en terug krimpt hij weer. De code zet de scroll nooit stil, scrolt nooit zelf en versnelt niets: dat voelde
// als "ineens heel snel" zodra je doorscrolde terwijl de kleuren nog kwamen. Overige getallen: seconden.
const KLEUR_AUTO = { start: "top 20%", pin: 2.6, diveAt: 0.55, bandsAt: 0.1, band: 0.6, bandGap: 0.45, sloganAfter: 0.1 };

function kleurSections(scope) {
  return [...scope.querySelectorAll('[data-scene="kleur"], section')].filter((s) => {
    if (s.getAttribute("data-scene") === "none" || s._kleur) return false;
    const bands = [...s.children].filter((el) => el.matches(".color_container") && el.querySelector(".large_logo_wrap"));
    return bands.length >= 2;
  });
}

function initColorScenes(scope = document) {
  if (reducedMotion) return;
  kleurSections(scope).forEach((section) => { section._kleur = createColorScene(section); });
}

function freezeColorScenes(scope = document) {
  return [...scope.querySelectorAll("[data-scene='kleur']")].map((s) => s._kleur?.freeze());
}

function destroyColorScenes(scope = document) {
  scope.querySelectorAll("[data-scene='kleur']").forEach((s) => {
    s._kleur?.destroy();
    s._kleur = null;
  });
}

function createColorScene(section) {
  const bands = [...section.children].filter((el) => el.matches(".color_container") && el.querySelector(".large_logo_wrap"));
  const logos = bands.map((b) => b.querySelector(".large_logo_wrap"));
  // De woordmerken doet deze scene zelf (niet de gewone letterreveal of de paginawissel)
  logos.forEach((l) => l.setAttribute("data-wordmark", "none"));
  const wms = logos.map((l) => wordmarkLetters(l));
  if (wms.some((w) => !w)) return null;
  section.setAttribute("data-scene", "kleur");
  section.classList.add("is--kleurscene");
  // Alleen het onderste vlak doet mee met paginawissels; de rest ligt eroverheen en veegt via de scroll
  bands.slice(1).forEach((b) => b.setAttribute("data-tr", "none"));

  const first = wms[0];
  const lastWm = wms[wms.length - 1];
  const letters = first.letters.slice(0, -1);
  const dot = first.letters[first.letters.length - 1];
  const svgBox = first.svg.parentElement;
  const sloganText = bands[bands.length - 1].querySelector(".slogan_wrap_logo:not(.is--invisible) .text_main, .slogan_wrap_logo .text_main");
  const slogan = sloganText && window.SplitText ? SplitText.create(sloganText, { type: "lines", mask: "lines", linesClass: "tr-line" }) : null;
  const hero = section.previousElementSibling?.matches("[data-sticker-zone]") ? section.previousElementSibling : null;

  // De duik: een crème vlak met een cirkelvormige clip die precies op de punt van het laatste woordmerk begint
  const punt = document.createElement("div");
  punt.className = "kleurscene__punt";
  punt.setAttribute("aria-hidden", "true");
  section.appendChild(punt);
  const dive = { x: 0, y: 0, r0: 0, r1: 0, p: 0 };
  const measureDive = () => {
    const sr = section.getBoundingClientRect();
    const lastDot = lastWm.letters[lastWm.letters.length - 1].getBoundingClientRect();
    dive.x = lastDot.left + lastDot.width / 2 - sr.left;
    dive.y = lastDot.top + lastDot.height / 2 - sr.top;
    dive.r0 = Math.max(lastDot.width, lastDot.height) / 2;
    const W = section.offsetWidth, H = section.offsetHeight;
    dive.r1 = Math.hypot(Math.max(dive.x, W - dive.x), Math.max(dive.y, H - dive.y)) + 4;
  };
  const drawDive = () => {
    const r = dive.p <= 0 ? 0 : dive.r0 + (dive.r1 - dive.r0) * dive.p;
    punt.style.visibility = r > 0 ? "visible" : "hidden";
    punt.style.clipPath = `circle(${r.toFixed(1)}px at ${dive.x.toFixed(1)}px ${dive.y.toFixed(1)}px)`;
  };

  // Uit elkaar: elke letter weg van het midden van het woord, om en om omhoog en omlaag (in SVG-eenheden).
  // Gemeten vóór er iets geschaald is.
  const u0 = (() => {
    const r = first.svg.getBoundingClientRect();
    const vb = first.svg.viewBox.baseVal;
    return vb && vb.width && r.width ? vb.width / r.width : 1;
  })();
  const spread = (() => {
    const rs = letters.map((l) => l.getBoundingClientRect());
    const cx = (Math.min(...rs.map((r) => r.left)) + Math.max(...rs.map((r) => r.right))) / 2;
    return rs.map((r, i) => ({ dx: (r.left + r.width / 2 - cx), dy: (i % 2 ? 1 : -1) * (0.3 + (i % 3) * 0.12) }));
  })();
  // Hoe groot en hoe ver uit elkaar het begint. Op een telefoon vult het woord al bijna de breedte:
  // daar minder, anders begint het buiten beeld
  const narrow = window.innerWidth < 768;
  const startScale = narrow ? KLEUR_SUCK.scaleMobile : KLEUR_SUCK.scale;
  const startSpread = narrow ? KLEUR_SUCK.spreadMobile : KLEUR_SUCK.spread;

  // Moment 1: het woord wordt ingezogen, daarna valt de punt erop. Eigen tempo, los van de scroll.
  // Op desktop start daarna het moment met de kleuren (als de scène al vaststaat, zie startMomentDesk)
  const intro = gsap.timeline({ paused: true, onComplete: () => startMomentDesk() });
  intro.fromTo(svgBox, { scale: startScale }, { scale: 1, duration: KLEUR_INTRO.suck, ease: "power3.inOut", immediateRender: true }, 0)
    .fromTo(letters, {
      x: (i, el) => el._x0 + spread[i].dx * u0 * startSpread,
      y: (i, el) => el._y0 + spread[i].dy * first.h,
    }, {
      x: (i, el) => el._x0,
      y: (i, el) => el._y0,
      duration: KLEUR_INTRO.suck * 0.9,
      ease: "power3.inOut",
      stagger: { each: 0.03, from: "edges" },
      immediateRender: true,
    }, 0)
    .fromTo(letters, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.3, ease: "none", stagger: { each: 0.03, from: "edges" }, immediateRender: true }, 0);
  // De punt hangt tot dan onzichtbaar boven het woord
  gsap.set(dot, { autoAlpha: 0, y: dot._y0 - first.h * 2.6 });
  intro.set(dot, { autoAlpha: 1 }, KLEUR_INTRO.dotAt)
    .to(dot, { y: dot._y0, duration: KLEUR_INTRO.dot, ease: "bounce.out" }, KLEUR_INTRO.dotAt);
  // Terug boven het startpunt: niet achteruit stuiteren, maar het woord lost op en wordt weer groot
  let introOut = null;
  const playIntro = (instant) => {
    const wasOut = !!introOut;
    introOut?.kill();
    introOut = null;
    intro.timeScale(1);
    // Hij was net aan het verdwijnen (snel omhoog en weer omlaag): opnieuw beginnen, anders bleef het woord half weg
    if (wasOut && !instant) intro.progress(0);
    if (instant) intro.progress(1).pause();
    else if (intro.progress() < 1) intro.play();
  };
  const hideIntro = () => {
    intro.pause();
    introOut?.kill();
    introOut = gsap.timeline({ onComplete: () => { introOut = null; intro.progress(0).pause(); } });
    introOut.to([...letters, dot], { autoAlpha: 0, duration: 0.3, ease: "power2.in", stagger: { each: 0.02, from: "edges" } }, 0)
      .to(svgBox, { scale: 1 + (startScale - 1) * 0.6, duration: 0.45, ease: "power2.in" }, 0);
  };

  // Moment 2: de slogan op het laatste vlak
  const sloganTl = slogan ? gsap.timeline({ paused: true }).fromTo(slogan.lines, { yPercent: LINE_OUT }, { yPercent: 0, duration: 0.8, ease: "power3.out", stagger: 0.06, immediateRender: true }) : null;
  let sloganOn = false;

  // Op een telefoon: niet vastzetten en geen duik (de standen staan daar als lijst eronder, zie STATES_LIST_MQ).
  // De vlakken vegen dan in één moment (zie KLEUR_PHONE), los van de scroll.
  const noDive = STATES_LIST_MQ.matches;
  const phone = noDive;

  // De stickers uit de hero vallen mee met het moment, op eigen tempo (aan de scroll bleven ze anders
  // halverwege boven het woord hangen zodra je stopte). Ze hangen aan het scherm vanaf waar ze stonden.
  const phoneFall = { q: 0, y0: 0, tween: null };
  const phoneFallMap = new WeakMap();
  function updateFallPhone() {
    if (!hero) return;
    const q = phoneFall.q;
    const y = window.scrollY;
    hero.classList.toggle("is--vallen", q > 0);
    const pageEnd = (hero.closest("main") || document.body).getBoundingClientRect().bottom + y;
    hero.querySelectorAll(":scope > .sticker-board__sticker").forEach((el, i) => {
      let f = phoneFallMap.get(el);
      if (!f) {
        if (q <= 0) return;
        const r = el.getBoundingClientRect();
        f = { d: Math.min(0.42, 0.02 + (i % 5) * 0.08 + rnd(0, 0.06)), vx: rnd(-90, 90), spin: rnd(70, 180) * (rnd(0, 1) > 0.5 ? 1 : -1), top: r.top + y, h: r.height, face: el.querySelector(".sticker-face") };
        phoneFallMap.set(el, f);
      }
      let u = gsap.utils.clamp(0, 1, (q - f.d) / 0.5);
      if (u <= 0) {
        el.style.translate = "";
        el.style.visibility = "";
        if (f.face) f.face.style.rotate = "";
        return;
      }
      const drop = Math.max(0, vh() + 40 - (f.top - phoneFall.y0) + f.h);
      const dy = y - phoneFall.y0 + drop * u * u;
      // Uitgevallen, of voorbij de onderkant van de pagina: verbergen en terug op zijn plek. Ook een onzichtbare
      // sticker telt mee voor de paginahoogte, anders kwam er een leeg stuk onder de footer
      if (f.top + dy + f.h * 1.5 > pageEnd) u = 1;
      el.style.translate = u >= 1 ? "" : `${(f.vx * u).toFixed(1)}px ${dy.toFixed(1)}px`;
      el.style.visibility = u >= 1 ? "hidden" : "";
      if (f.face) f.face.style.rotate = `${(f.spin * u).toFixed(1)}deg`;
    });
  }
  const dropPhone = (to, instant) => {
    if (!hero) return;
    phoneFall.tween?.kill();
    if (to > 0 && phoneFall.q <= 0) phoneFall.y0 = window.scrollY;
    if (instant) { phoneFall.q = to; updateFallPhone(); return; }
    phoneFall.tween = gsap.to(phoneFall, { q: to, duration: 1.3, ease: "none", onUpdate: updateFallPhone });
  };

  drawDive();

  // Het moment op een telefoon: woord inzuigen (intro), dan elk volgend vlak omhoog, dan de slogan
  let moment = null;
  if (phone) {
    moment = gsap.timeline({ paused: true });
    moment.call(() => playIntro(false), null, 0);
    bands.slice(1).forEach((b, i) => {
      moment.fromTo(b, { clipPath: "inset(100% 0% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: KLEUR_PHONE.band, ease: "power2.inOut", immediateRender: true },
        KLEUR_PHONE.bandsAt + i * KLEUR_PHONE.bandGap);
    });
    const bandsEnd = KLEUR_PHONE.bandsAt + Math.max(0, bands.length - 2) * KLEUR_PHONE.bandGap + KLEUR_PHONE.band;
    moment.call(() => { if (sloganTl && !sloganOn) { sloganOn = true; sloganTl.timeScale(1).play(); } }, null, bandsEnd + KLEUR_PHONE.sloganAfter);
  } else {
    // Desktop: het woord staat er al (intro); de kleuren vegen omhoog, dan de slogan.
    moment = gsap.timeline({ paused: true });
    bands.slice(1).forEach((b, i) => {
      moment.fromTo(b, { clipPath: "inset(100% 0% 0% 0%)" }, { clipPath: "inset(0% 0% 0% 0%)", duration: KLEUR_AUTO.band, ease: "power2.inOut", immediateRender: true },
        KLEUR_AUTO.bandsAt + i * KLEUR_AUTO.bandGap);
    });
    const bandsEnd = KLEUR_AUTO.bandsAt + Math.max(0, bands.length - 2) * KLEUR_AUTO.bandGap + KLEUR_AUTO.band;
    moment.call(() => { if (sloganTl && !sloganOn) { sloganOn = true; sloganTl.timeScale(1).play(); } }, null, bandsEnd + KLEUR_AUTO.sloganAfter);
  }
  // Loopt het terugspoelen nog (snel omhoog en weer omlaag)? Dan dat eerst afmaken, anders zette het de kleuren
  // halverwege het nieuwe moment weer op nul
  let rewind = null;
  const endRewind = () => {
    if (!rewind) return;
    rewind.kill();
    rewind = null;
    moment.progress(0, true).pause();
  };
  const playMoment = () => { endRewind(); if (moment && moment.progress() < 1) { moment.play(); dropPhone(1); } };
  const showMoment = () => {
    if (!moment) return;
    endRewind();
    moment.progress(1).pause();
    playIntro(true);
    dropPhone(1, true);
    if (sloganTl && !sloganOn) { sloganOn = true; sloganTl.progress(1).pause(); }
  };
  const resetMoment = () => {
    if (!moment) return;
    momentWanted = false;
    endRewind();
    moment.pause();
    hideIntro();
    dropPhone(0, true);
    rewind = gsap.to(bands.slice(1), { clipPath: "inset(100% 0% 0% 0%)", duration: 0.35, ease: "power2.in",
      // true: zonder de calls onderweg (anders start de slogan bij het terugspoelen opnieuw)
      onComplete: endRewind });
    if (sloganTl && sloganOn) { sloganOn = false; sloganTl.timeScale(1.6).reverse(); }
  };

  // Desktop: het moment start als de scène (bijna) vaststaat én het woord er staat (wat het laatst klaar is)
  let momentWanted = false;
  function startMomentDesk() {
    if (phone || !momentWanted || !moment) return;
    endRewind();
    if (moment.progress() >= 1 || moment.isActive()) return;
    if (intro.progress() < 1) { if (!intro.isActive() && !introOut) playIntro(false); return; }
    moment.play();
  }

  // De duik (desktop): de punt groeit en krimpt met de scroll mee. Kwadratisch, dus rustig weg en dan door.
  const setDive = (v) => { if (v === dive.p) return; dive.p = v; drawDive(); };
  function onPinDesk(self) {
    const t = gsap.utils.clamp(0, 1, (self.progress - KLEUR_AUTO.diveAt) / (0.985 - KLEUR_AUTO.diveAt));
    setDive(t * t);
  }

  // Na de duik is het scherm crème: de volgende sectie trekken we zo ver op dat hij precies dan binnenkomt
  // (anders scrol je eerst een schermhoogte leeg crème). Hij ligt boven het crème vlak.
  const next = section.nextElementSibling;
  const mb = parseFloat(getComputedStyle(section).marginBottom) || 0;
  const nextStyle = next ? next.getAttribute("style") : null;
  const pullNext = () => {
    if (!next || noDive) return;
    next.style.marginTop = `${Math.round(0.85 * vh() - section.offsetHeight - mb)}px`;
  };
  if (next) {
    next.style.position = "relative";
    next.style.zIndex = "2";
    pullNext();
    ScrollTrigger.addEventListener("refreshInit", pullNext);
  }

  const sts = [];
  // Op een telefoon (phone) is dit geen pin maar een gewone trigger over een stukje scroll: alleen de vallende
  // stickers uit de hero gebruiken zijn begin en eind
  const pin = ScrollTrigger.create(phone ? {
    trigger: section,
    start: "top top",
    end: () => "+=" + Math.round(0.6 * vh()),
    invalidateOnRefresh: true,
    refreshPriority: 3,
  } : {
    trigger: section,
    start: "top top",
    end: () => "+=" + Math.round(KLEUR_AUTO.pin * vh()),
    pin: true,
    pinSpacing: true,
    anticipatePin: pinAhead(),
    invalidateOnRefresh: true,
    // Eerst deze pin: alles verderop (Stercq is..., de shuffle) schuift hierdoor op
    refreshPriority: 3,
    onRefresh: (self) => { measureDive(); onPinDesk(self); drawDive(); },
    // Direct aan de scroll (Lenis vlakt al af). Geen naloop: dan liep de duik achter en kwam de volgende
    // sectie al binnen terwijl het zwart er nog stond.
    onUpdate: onPinDesk,
  });
  sts.push(pin);

  // Het inzuigen start als het vlak er bijna staat; ben je al verder (terug via de browser, herladen
  // halverwege), dan staat het woord er meteen. Op een telefoon start hier het hele moment.
  sts.push(ScrollTrigger.create(phone ? {
    trigger: section,
    start: KLEUR_PHONE.start,
    invalidateOnRefresh: true,
    refreshPriority: 2,
    onEnter: playMoment,
    onEnterBack: () => { if (moment.progress() < 1 && !moment.isActive()) showMoment(); },
    onLeaveBack: resetMoment,
  } : {
    trigger: section,
    start: KLEUR_INTRO.start,
    end: () => pin.end,
    invalidateOnRefresh: true,
    refreshPriority: 2,
    // Al voorbij het begin (herladen halverwege, terug via de browser): alles staat er meteen
    onEnter: () => { if (pin.progress > KLEUR_AUTO.diveAt) showMoment(); else { playIntro(false); dropPhone(1); } },
    onEnterBack: () => { if (moment.progress() < 1 && !moment.isActive()) showMoment(); },
    onLeaveBack: () => { setDive(0); resetMoment(); },
  }));
  if (!phone) {
    sts.push(ScrollTrigger.create({
      trigger: section,
      start: KLEUR_AUTO.start,
      end: () => pin.end,
      invalidateOnRefresh: true,
      refreshPriority: 2,
      onEnter: () => { momentWanted = true; startMomentDesk(); },
    }));
  }


  return {
    freeze() {
      sts.forEach((st) => st.disable(false));
      // Wat nog speelt maakt het af: de scène veegt zo als geheel weg
      if (intro.isActive()) intro.timeScale(KLEUR_INTRO.hurry);
      if (moment?.isActive()) moment.timeScale(KLEUR_INTRO.hurry);
      // Bij de paginawissel veegt de hele scène als één vlak weg: zo blijven de kleuren precies
      // zoals ze stonden (een veeg per vlak zou een half binnengeveegd vlak ineens heel tonen)
      section.setAttribute("data-tr", "wipe");
      bands.forEach((b) => b.setAttribute("data-tr", "none"));
    },
    destroy() {
      if (next) {
        ScrollTrigger.removeEventListener("refreshInit", pullNext);
        if (nextStyle == null) next.removeAttribute("style");
        else next.setAttribute("style", nextStyle);
      }
      sts.forEach((st) => st.kill(true));
      moment?.kill();
      rewind?.kill();
      phoneFall.tween?.kill();
      gsap.killTweensOf(bands);
      intro.kill();
      introOut?.kill();
      sloganTl?.kill();
      slogan?.revert();
      punt.remove();
      // SVG-paden terug naar hun eigen transform (clearProps zou hun translate-attribuut weghalen)
      first.letters.forEach((l) => gsap.set(l, { x: l._x0, y: l._y0, autoAlpha: 1 }));
      gsap.set([svgBox, ...bands], { clearProps: "transform,opacity,visibility,clipPath" });
      if (hero) {
        hero.classList.remove("is--vallen");
        hero.querySelectorAll(":scope > .sticker-board__sticker").forEach((el) => {
          el.style.translate = "";
          el.style.visibility = "";
          const face = el.querySelector(".sticker-face");
          if (face) face.style.rotate = "";
        });
      }
      section.classList.remove("is--kleurscene");
      section.removeAttribute("data-scene");
      section.removeAttribute("data-tr");
      bands.slice(1).forEach((b) => b.removeAttribute("data-tr"));
      logos.forEach((l) => l.removeAttribute("data-wordmark"));
    },
  };
}

// ==========================================================
// STANDEN (Over Stercq, "Stercq is...") — één blok dat blijft staan, links en rechts wisselt de inhoud
// In Webflow blijven het gewoon losse blokken onder elkaar: ._3_text_wrap (tekst) en .over_card (beeld),
// om en om in ._2_col_wrap. De JS legt ze in één cel op elkaar (CSS: .is--states) en laat de sectie
// staan; elke scrollstap is een volgende stand. Werkt ook met [data-states] op de wrapper
// (tekstblokken [data-state-text], beelden [data-state-card]); data-states="none" zet hem uit.
// Wissel: het woord en de alinea schuiven als regels door hun masker (oud eruit, nieuw erin, in de richting
// van de scroll), net als elke kop op de site; het icoontje popt eruit en erin; de nieuwe kaart wordt bovenop
// de stapel geplakt (terug: hij gaat er weer af). Het kopje ("Stercq is...") blijft staan zolang de volgende
// stand hetzelfde kopje heeft, anders wisselt het mee. Geen letter-voor-letter.
// Past het blok niet tussen de menubalk en de onderkant van het scherm, dan blijft het een lijst.
// ==========================================================

const STATE_SCROLL = 0.7;   // schermhoogtes scroll per stand
const STATE_IMG_MIN = 14;   // rem: lager dan dit wordt de kaart niet, dan liever de lijst
const STATE_ROTS = [-6, 4, -2.5, 6, -4];

function statePinWraps(scope) {
  return [...scope.querySelectorAll("[data-states], ._2_col_wrap")].filter((w) => {
    if (w._states || w.getAttribute("data-states") === "none") return false;
    const texts = w.querySelectorAll(":scope > [data-state-text], :scope > ._3_text_wrap");
    const cards = w.querySelectorAll(":scope > [data-state-card], :scope > .over_card");
    return texts.length >= 2 && texts.length === cards.length;
  });
}

function initStatePins(scope = document) {
  if (reducedMotion) return;
  statePinWraps(scope).forEach((wrap) => { wrap._states = createStatePin(wrap); });
  bindStatesResize();
}

// Wordt het venster smaller of breder (telefoon gedraaid), dan opnieuw kijken of het blok past.
// Alleen bij een andere breedte: de balken van een telefoonbrowser veranderen alleen de hoogte.
// Past hij niet meer, dan wordt het de lijst (alles gewoon zichtbaar). Een lijst wordt niet alsnog een blok:
// die heeft zijn scroll-reveals al gehad.
let statesResizeBound = false;
function bindStatesResize() {
  if (statesResizeBound) return;
  statesResizeBound = true;
  let w = window.innerWidth;
  let t = null;
  window.addEventListener("resize", () => {
    clearTimeout(t);
    t = setTimeout(() => {
      if (window.innerWidth === w) return;
      w = window.innerWidth;
      if (document.documentElement.classList.contains("is-transitioning")) return;
      const pinned = [...document.querySelectorAll(".is--states")].filter((el) => el._states);
      if (!pinned.length) return;
      pinned.forEach((wrap) => {
        wrap._states.destroy();
        wrap._states = createStatePin(wrap);
      });
      ScrollTrigger.refresh();
    }, 300);
  });
}

function freezeStatePins(scope = document) {
  return [...scope.querySelectorAll(".is--states")].map((w) => w._states?.freeze());
}

function destroyStatePins(scope = document) {
  scope.querySelectorAll(".is--states").forEach((w) => {
    w._states?.destroy();
    w._states = null;
  });
}

function headerBottomPx() {
  const bar = [...document.querySelectorAll("[data-header]")].map((el) => el.getBoundingClientRect()).find((r) => r.height > 0 && r.top < vh() * 0.3);
  return bar ? Math.round(bar.bottom) : 0;
}

// Op een telefoon geen pin: de standen staan als lijst onder elkaar (jouw mobiele opbouw in Webflow) en komen
// binnen zoals de rest van de site. Vastzetten kostte daar 4 à 5 schermen voor één wisselend woord.
const STATES_LIST_MQ = window.matchMedia("(max-width: 767px)");
// In de lijst krijgen de onderdelen gewoon een plek in de bewegingstaal (zie applyTrMap)
const STATES_LIST_MAP = [
  ["._3_text_wrap h5, ._3_text_wrap h2, ._3_text_wrap p, [data-state-text] h5, [data-state-text] h2, [data-state-text] p", "lines"],
  ["._3_text_wrap .sticker, [data-state-text] .sticker", "sticker"],
  [".over_card, [data-state-card]", "media", "slap", "pop"],
];
function markStatesList(c) {
  if (!STATES_LIST_MQ.matches) return;
  c.querySelectorAll("._2_col_wrap, [data-states]").forEach((wrap) => {
    STATES_LIST_MAP.forEach(([sel, type, inType, outType]) => {
      wrap.querySelectorAll(sel).forEach((el) => {
        if (el.hasAttribute("data-tr")) return;
        el.setAttribute("data-tr", type);
        el.setAttribute("data-tr-states", "");
        if (inType) el.setAttribute("data-in", inType);
        if (outType) el.setAttribute("data-out", outType);
      });
    });
  });
}
// Van lijst naar pin (telefoon gedraaid, venster breder): de lijst-markering eraf, anders splitsen twee systemen
// dezelfde tekst
function unmarkStatesList(wrap) {
  wrap.querySelectorAll("[data-tr-states]").forEach((el) => {
    el._split?.revert();
    el._split = null;
    ["data-tr", "data-in", "data-out", "data-tr-states"].forEach((a) => el.removeAttribute(a));
    gsap.set(el, { clearProps: "transform,opacity,visibility,clipPath" });
  });
}

function createStatePin(wrap) {
  if (STATES_LIST_MQ.matches) return null;
  unmarkStatesList(wrap);
  const texts = [...wrap.querySelectorAll(":scope > [data-state-text], :scope > ._3_text_wrap")];
  const cards = [...wrap.querySelectorAll(":scope > [data-state-card], :scope > .over_card")];
  const n = texts.length;
  const section = wrap.closest("section") || wrap;

  wrap.classList.add("is--states");
  const equalize = () => {
    texts.forEach((t) => { t.style.minHeight = ""; });
    const h = Math.max(...texts.map((t) => t.offsetHeight));
    texts.forEach((t) => { t.style.minHeight = `${h}px`; });
  };
  // Past het blok niet tussen de menubalk en de onderkant, dan worden de kaarten lager (niet smaller),
  // tot STATE_IMG_MIN. Op een telefoon met de balken van de browser in beeld is dat meestal nodig.
  const imgs = cards.map((c) => c.querySelector(".over_img")).filter(Boolean);
  const imgStyles = imgs.map((im) => im.getAttribute("style"));
  const room = () => vh() - headerBottomPx() - 40;
  const fit = () => {
    imgs.forEach((im) => { im.style.height = ""; });
    equalize();
    const over = wrap.offsetHeight - room();
    if (over <= 0) return true;
    if (!imgs.length) return false;
    const h = Math.floor(imgs[0].offsetHeight - over);
    if (h < STATE_IMG_MIN * (parseFloat(getComputedStyle(document.documentElement).fontSize) || 16)) return false;
    imgs.forEach((im) => { im.style.height = `${h}px`; });
    equalize();
    return wrap.offsetHeight <= room();
  };
  const restoreImgs = () => imgs.forEach((im, i) => {
    if (imgStyles[i] == null) im.removeAttribute("style");
    else im.setAttribute("style", imgStyles[i]);
  });
  // Past het ook dan niet, dan gewoon de lijst (met de normale scroll-reveals)
  if (!fit()) {
    texts.forEach((t) => { t.style.minHeight = ""; });
    restoreImgs();
    wrap.classList.remove("is--states");
    return null;
  }
  const hadSkip = section.hasAttribute("data-reveal-skip");
  section.setAttribute("data-reveal-skip", "");

  const parts = texts.map((t) => {
    const h5 = t.querySelector(":scope > h5, :scope > .h5");
    const word = t.querySelector(".rotated_text h2, .rotated_text .h2, h2");
    const icon = t.querySelector(".rotated_text .sticker, .sticker");
    const para = [...t.querySelectorAll(":scope > p, :scope > .text_main")];
    const ws = word && window.SplitText ? SplitText.create(word, { type: "lines", mask: "lines", linesClass: "tr-line" }) : null;
    const ps = window.SplitText ? para.map((p) => SplitText.create(p, { type: "lines", mask: "lines", linesClass: "tr-line" })) : [];
    return { h5, word, icon, para, ws, ps, wlines: ws ? ws.lines : word ? [word] : [], lines: ps.length ? ps.flatMap((s) => s.lines) : para };
  });
  const rest = (i) => STATE_ROTS[i % STATE_ROTS.length];
  // Het kopje bij stand i: standen met dezelfde tekst delen het eerste kopje, dan staat het stil
  const headText = (p) => (p.h5 ? p.h5.textContent.trim() : "");
  const headOf = (i) => (parts[i].h5 ? parts.find((p) => p.h5 && headText(p) === headText(parts[i])).h5 : null);

  // Beginstand: alles weg
  parts.forEach((p, i) => {
    if (i > 0 && p.h5) gsap.set(p.h5, { autoAlpha: 0 });
    gsap.set(p.wlines, { yPercent: LINE_OUT });
    if (p.icon) gsap.set(p.icon, { scale: 0 });
    gsap.set(p.lines, { yPercent: LINE_OUT });
  });
  if (parts[0].h5) gsap.set(parts[0].h5, { autoAlpha: 0, y: "1rem" });
  cards.forEach((c, i) => gsap.set(c, { autoAlpha: 0, rotation: rest(i), zIndex: i + 1 }));

  let cur = -1;
  let tl = null;

  function show(i, dir) {
    if (i === cur) return;
    tl?.progress(1);
    const from = cur;
    cur = i;
    tl = gsap.timeline();
    const up = dir >= 0;
    if (from < 0) {
      if (parts[0].h5) tl.to(parts[0].h5, { autoAlpha: 1, y: 0, duration: REVEAL_DUR, ease: REVEAL_EASE }, 0);
    } else {
      const o = parts[from];
      tl.to(o.wlines, { yPercent: up ? -LINE_OUT : LINE_OUT, duration: 0.32, ease: "power3.in" }, 0);
      if (o.icon) tl.to(o.icon, { scale: 0, rotation: -40, duration: 0.26, ease: "back.in(2)" }, 0);
      tl.to(o.lines, { yPercent: up ? -LINE_OUT : LINE_OUT, duration: 0.32, ease: "power3.in", stagger: 0.03 }, 0);
      const oldHead = headOf(from);
      const newHead = headOf(i);
      if (oldHead !== newHead) {
        if (oldHead) tl.to(oldHead, { autoAlpha: 0, duration: 0.2, ease: "power2.in" }, 0);
        if (newHead) tl.fromTo(newHead, { autoAlpha: 0, y: 0 }, { autoAlpha: 1, duration: 0.35, ease: "power2.out" }, 0.2);
      }
    }
    // Kaarten: vooruit worden ze erop geplakt (tot en met i), terug gaan ze er weer af (boven i)
    cards.forEach((c, k) => {
      const shown = parseFloat(gsap.getProperty(c, "opacity")) > 0.5;
      if (k <= i && !shown) {
        const at = 0.05 + Math.max(0, k - Math.max(from, 0) - 1) * 0.08;
        tl.fromTo(c, { autoAlpha: 0, yPercent: 55, rotation: rest(k) + 14, scale: 1.12 },
          { autoAlpha: 1, yPercent: 0, rotation: rest(k), scale: 1, duration: 0.55, ease: "power3.out" }, at)
          .to(c, { scaleX: 1.015, scaleY: 0.985, duration: 0.06, ease: "power2.out" }, at + 0.55)
          .to(c, { scaleX: k === i ? 1 : 0.96 - (i - k) * 0.02, scaleY: k === i ? 1 : 0.96 - (i - k) * 0.02, duration: 0.35, ease: "power2.out" }, at + 0.61);
      } else if (k > i && shown) {
        tl.to(c, { autoAlpha: 0, yPercent: 60, rotation: rest(k) + 12, duration: 0.45, ease: "power3.in" }, 0);
      } else if (k <= i) {
        // Wat eronder ligt zakt een fractie weg (diepte in de stapel); de bovenste staat weer op volle maat
        tl.to(c, { scale: k === i ? 1 : 0.96 - (i - k) * 0.02, duration: 0.5, ease: "power3.out" }, k === i ? 0.3 : 0.1);
      }
    });
    const p = parts[i];
    tl.fromTo(p.wlines, { yPercent: up ? LINE_OUT : -LINE_OUT }, { yPercent: 0, duration: 0.75, ease: REVEAL_EASE }, from < 0 ? 0.1 : 0.16);
    if (p.icon) tl.fromTo(p.icon, { scale: 0, rotation: 40 }, { scale: 1, rotation: 0, duration: 0.55, ease: "back.out(2.6)" }, from < 0 ? 0.35 : 0.45);
    tl.fromTo(p.lines, { yPercent: up ? LINE_OUT : -LINE_OUT }, { yPercent: 0, duration: 0.7, ease: "power4.out", stagger: 0.06 }, from < 0 ? 0.15 : 0.22);
  }

  const sts = [];
  // Eerste stand zodra het blok in beeld komt (nog voor hij gaat staan)
  sts.push(ScrollTrigger.create({ trigger: wrap, start: "top 80%", once: true, onEnter: () => { if (cur < 0) show(0, 1); } }));
  sts.push(ScrollTrigger.create({
    trigger: section,
    // Midden van het blok op het midden van het stuk onder de menubalk
    start: () => `center ${Math.round((vh() + headerBottomPx()) / 2)}px`,
    end: () => "+=" + Math.round(n * STATE_SCROLL * vh()),
    pin: true,
    pinSpacing: true,
    anticipatePin: pinAhead(),
    invalidateOnRefresh: true,
    refreshPriority: 2,
    onUpdate: (self) => {
      const i = Math.min(n - 1, Math.floor(self.progress * n));
      if (i !== cur) show(i, i - Math.max(cur, 0));
    },
  }));
  const onRefreshInit = () => fit();
  ScrollTrigger.addEventListener("refreshInit", onRefreshInit);

  return {
    // Paginawissel: niet meer wisselen, en wat er staat gaat weg zoals bij een wissel (woord eruit,
    // icoon en kaarten poppen eraf, regels uit hun masker), tegelijk met de rest van de pagina
    freeze() {
      sts.forEach((st) => st.disable(false));
      if (cur < 0 || wrap.getBoundingClientRect().bottom < 0) return null;
      tl?.progress(1);
      const o = parts[cur];
      tl = gsap.timeline();
      tl.to(o.wlines, { yPercent: -LINE_OUT, duration: 0.32, ease: "power3.in" }, 0);
      if (o.icon) tl.to(o.icon, { scale: 0, rotation: -40, duration: 0.26, ease: "back.in(2)" }, 0);
      if (o.h5) tl.to(headOf(cur), { autoAlpha: 0, y: "-0.75rem", duration: 0.3, ease: "power3.in" }, 0);
      tl.to(o.lines, { yPercent: -LINE_OUT, duration: 0.32, ease: "power3.in", stagger: 0.03 }, 0.02);
      tl.to(cards.filter((c) => parseFloat(gsap.getProperty(c, "opacity")) > 0.5), { scale: 0, rotation: "+=20", duration: 0.34, ease: "back.in(2)", stagger: { each: 0.04, from: "end" } }, 0.04);
      return tl;
    },
    destroy() {
      ScrollTrigger.removeEventListener("refreshInit", onRefreshInit);
      sts.forEach((st) => st.kill(true));
      tl?.kill();
      parts.forEach((p) => {
        p.ws?.revert();
        p.ps.forEach((s) => s.revert());
        gsap.set([p.h5, p.icon].filter(Boolean), { clearProps: "transform,opacity,visibility" });
      });
      gsap.set(cards, { clearProps: "transform,opacity,visibility,zIndex" });
      texts.forEach((t) => { t.style.minHeight = ""; });
      restoreImgs();
      wrap.classList.remove("is--states");
      if (!hadSkip) section.removeAttribute("data-reveal-skip");
    },
  };
}

// ==========================================================
// CASE — het verhaal als horizontale strook (single case)
// .case_story (of [data-horizontal]) met .case_track; de panelen (.case_panel) zijn de kinderen van de track.
// Desktop (vanaf 992px): komt de strook bovenaan, dan staat hij vast en schuift hij met de scroll naar rechts,
// 1px scroll is 1px opzij (Lenis vlakt af), tot en met de footer in het laatste paneel. Zijwaarts vegen op
// een trackpad werkt ook.
// Aan de scroll: de strook, parallax van kaarten (data-speed, standaard 0.92; stickers zitten vast aan de
// strook en bewegen niet uit zichzelf mee), de voortgangslijn onder elke stap.
// Momenten (eigen tempo, één keer): koppen en tekst per regel, knoppen poppen, stickers en kaarten worden
// erop geplakt, de cijfers tellen op. Getriggerd op de plek in de strook (containerAnimation). Wat bij het
// begin al in het eerste scherm staat, komt binnen terwijl de strook omhoog schuift; de kaarten van het
// eerste paneel worden erop geplakt op het moment dat hij vast komt te staan.
// Knoppen: [data-case-go="story"] (in de hero) brengt je naar het begin van de strook,
// [data-case-go="next"] of de knop in .case_text naar het volgende paneel.
// Tablet en mobiel: een gewone pagina onder elkaar, met de normale scroll-reveals.
// ==========================================================

const CASE_MQ = window.matchMedia("(min-width: 992px)");
const CASE_SPEED = { card: 0.92, sticker: 1 };
// "ata-case-go": zo staat hij nu in Webflow (tikfout), dan werkt hij ook
const CASE_GO = "[data-case-go], [ata-case-go], .case_text .button-052";
// Wat bij het begin links van 90% van de breedte staat, hoort bij het eerste scherm
const CASE_FIRST = 0.9;

function caseStories(scope = document) {
  const list = [...scope.querySelectorAll(".case_story, [data-horizontal]")];
  if (scope.nodeType === 1 && scope.matches(".case_story, [data-horizontal]")) list.unshift(scope);
  return [...new Set(list)].filter((s) => s.getAttribute("data-horizontal") !== "none");
}

// CASE — lege CMS-velden netjes laten wegvallen, vóór de strook wordt opgemeten. Zo kan een case
// half gevuld zijn zonder lege kaarten of blokken (de regels staan ook in de helpteksten van het CMS):
// - beeld zonder foto én zonder loop-video: weg; geen film met geluid: geen play-knop
// - hoofdbeeld leeg: het hoofdbeeld leent de foto van Beeld 1 (of de eerste foto die er is)
// - cijferkaart zonder cijfer: weg; geen enkel cijfer: het hele cijferpaneel weg
// - stap zonder kop en tekst: weg (en een paneel zonder stappen ook), behalve Stap 3 met de vaste beelden
// - review zonder citaat: paneel weg; review zonder foto: alleen de foto weg
// - geen volgende case: het paneel onderaan en de knop bovenaan weg
const caseEmpty = (el) => !el || el.classList.contains("w-dyn-bind-empty") || !el.textContent.trim();
const caseImgEmpty = (img) => !img || img.classList.contains("w-dyn-bind-empty") || !img.getAttribute("src") ||
  /\/placeholder\.[0-9a-f]+\.svg/.test(img.getAttribute("src"));

// Het werk zelf bovenaan: heeft de case video's, dan speelt er één in het hoofdbeeld, met de play-knop
// voor de hele film. Beeld 3 eerst, want die is op telefoon verderop niet te zien. Zonder video: de foto.
function caseHeroFilm(root) {
  const card = root.querySelector(".case_hero_media .case_card.is--hero");
  if (!card || card.hasAttribute("data-loop-src")) return;
  const from = ["c", "b", "a"].map((k) => root.querySelector(`.case_collage .case_card_wrap.is--${k} .case_card`))
    .find((el) => (el?.getAttribute("data-loop-src") || "").trim());
  if (!from) return;
  card.setAttribute("data-loop-src", from.getAttribute("data-loop-src"));
  const bron = [...root.querySelectorAll(".case_story [data-brandfilm]")].find((el) => (el.getAttribute("data-film-1") || "").trim());
  if (!bron) return;
  card.setAttribute("data-brandfilm", "");
  card.setAttribute("data-film-1", bron.getAttribute("data-film-1"));
  const naam = root.querySelector(".case_hero h1")?.textContent.trim();
  if (naam) card.setAttribute("aria-label", `Bekijk de film van ${naam} met geluid`);
  const knop = root.querySelector(".case_story .open_vid");
  if (knop && !card.querySelector(".open_vid")) card.prepend(knop.cloneNode(true));
}

function tidyCase(scope = document) {
  const root = scope.nodeType === 1 ? scope : document;
  if (!root.querySelector(".case_story, .case_hero")) return;
  // Beelden in de strook
  root.querySelectorAll(".case_story .case_card_wrap").forEach((wrap) => {
    const card = wrap.querySelector(".case_card");
    if (!card) return;
    const img = card.querySelector(":scope > img");
    const loop = (card.getAttribute("data-loop-src") || "").trim();
    if (caseImgEmpty(img) && !loop) { wrap.remove(); return; }
    if (card.hasAttribute("data-brandfilm") && !(card.getAttribute("data-film-1") || "").trim()) {
      card.querySelector(".open_vid")?.remove();
    }
  });
  // Hoofdbeeld leeg: de eerste foto uit de strook
  const hero = root.querySelector(".case_hero_media .case_card > img");
  if (caseImgEmpty(hero)) {
    const from = [...root.querySelectorAll(".case_story .case_card > img")].find((img) => !caseImgEmpty(img));
    if (hero && from) {
      ["src", "srcset", "sizes"].forEach((a) => (from.hasAttribute(a) ? hero.setAttribute(a, from.getAttribute(a)) : hero.removeAttribute(a)));
      hero.classList.remove("w-dyn-bind-empty");
    }
  }
  caseHeroFilm(root);
  // Cijfers
  root.querySelectorAll(".case_stats > .result").forEach((card) => {
    if (caseEmpty(card.querySelector("h1, h2, h3, h4"))) card.remove();
  });
  // Eén of twee cijfers krijgen hun eigen opstelling (global.css, [data-cijfers]): groter, zonder gat van de derde.
  // De kaart met rand gaat voorop, net als bij drie.
  root.querySelectorAll(".case_stats").forEach((stats) => {
    const cards = [...stats.querySelectorAll(":scope > .result")].sort((a, b) => b.matches(".white") - a.matches(".white"));
    stats.setAttribute("data-cijfers", cards.length);
    cards.forEach((card, i) => card.setAttribute("data-cijfer", i + 1));
  });
  root.querySelectorAll(".case_panel.is--cijfers").forEach((panel) => { if (!panel.querySelector(".result")) panel.remove(); });
  // Stappen
  root.querySelectorAll(".case_step").forEach((step) => {
    // Een stap met vaste beelden (Stap 3) blijft altijd staan
    if (step.querySelector(".case_card_wrap")) return;
    if (caseEmpty(step.querySelector(".case_step_head h5, .case_step_head h4")) && caseEmpty(step.querySelector(":scope > p, :scope > .text_main"))) step.remove();
  });
  root.querySelectorAll(".case_panel.is--stappen").forEach((panel) => { if (!panel.querySelector(".case_step")) panel.remove(); });
  // Review
  root.querySelectorAll(".case_panel.is--review").forEach((panel) => {
    if (caseEmpty(panel.querySelector(".review_top .text_main"))) { panel.remove(); return; }
    const img = panel.querySelector(".review_img img");
    if (caseImgEmpty(img)) panel.querySelector(".review_img")?.remove();
  });
  // Volgende case
  if (caseEmpty(root.querySelector(".case_next_title"))) {
    root.querySelectorAll(".case_panel.is--volgende, .case_next_mini").forEach((el) => el.remove());
  }
}

// Caselijsten uit het CMS (Werk, de stapel op home, "Zo deden we het" op dienstpagina's): een case zonder
// hoofdbeeld valt weg, anders staat er een lege kaart. Vóór de stapel opbouwt en vóór de zigzag van Werk.
function tidyCaseLists(scope = document) {
  const root = scope.nodeType === 1 ? scope : document;
  root.querySelectorAll(".werk_grid .w-dyn-item, .dropping-stack__list > .w-dyn-item").forEach((item) => {
    const img = item.querySelector(".werk_img img, .dropping-stack-card__visual img");
    if (img && caseImgEmpty(img)) item.remove();
  });
  // Casekaarten op home en de dienstpagina's: het adres uit data-case-slug zolang de link leeg is
  root.querySelectorAll("a[data-case-slug]").forEach((a) => {
    const slug = a.getAttribute("data-case-slug").trim();
    if (slug && /^#?$/.test(a.getAttribute("href") || "")) a.setAttribute("href", `/cases/${slug}`);
  });
}

function initCaseStories(scope = document) {
  tidyCase(scope);
  caseStories(scope).forEach((s) => { if (!s._case) s._case = createCaseStory(s); });
}

function freezeCaseStories(scope = document) {
  return caseStories(scope).map((s) => s._case?.freeze());
}

function destroyCaseStories(scope = document) {
  caseStories(scope).forEach((s) => {
    s._case?.destroy();
    s._case = null;
  });
}

// Vanuit initScrollReveals: dan staat de transitielijst erop en weten we wat de binnenkomst al deed
function caseStoryReveals(scope) {
  caseStories(scope).forEach((s) => s._case?.reveals());
}

// De strook waar een element in staat, als hij horizontaal loopt (voor triggers op de plek in de strook)
function caseStripOf(el) {
  return el.closest(".case_story.is--horizontal, [data-horizontal].is--horizontal")?._case?.tween || null;
}

const caseEase = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function createCaseStory(section) {
  const track = section.querySelector(":scope > .case_track") || section.firstElementChild;
  if (!track) return null;
  const page = section.closest('[data-barba="container"]') || document;
  const horizontal = CASE_MQ.matches;
  const sts = [];
  const tweens = [];
  const hidden = new Set();
  const listeners = [];
  const on = (el, type, fn, opts) => { el.addEventListener(type, fn, opts); listeners.push(() => el.removeEventListener(type, fn, opts)); };
  const hadSkip = section.hasAttribute("data-reveal-skip");
  let tween = null;
  let pin = null;
  let revealsDone = false;
  let lenisGesture = null;
  let flushCall = null;
  let catchUp = 0;

  const dist = () => Math.max(0, track.scrollWidth - window.innerWidth);
  // Plek in de strook, los van hoe ver hij nu verschoven is
  const xIn = (el) => el.getBoundingClientRect().left - track.getBoundingClientRect().left;

  if (horizontal) {
    section.classList.add("is--horizontal");
    // Clip in plaats van auto (zoals in Webflow): dan kan de browser de strook niet zelf opzij scrollen,
    // bijvoorbeeld bij de tab-toets. Terug bij destroy.
    section.style.overflow = "clip";
    track.style.willChange = "transform";
    // De gewone reveals laten de strook met rust: die gaan hier op de plek in de strook
    section.setAttribute("data-reveal-skip", "");
    tween = gsap.to(track, { x: () => -dist(), ease: "none" });
    pin = ScrollTrigger.create({
      trigger: section,
      start: "top top",
      end: () => "+=" + dist(),
      pin: true,
      pinSpacing: true,
      anticipatePin: pinAhead(),
      invalidateOnRefresh: true,
      refreshPriority: 3,
      animation: tween,
      // Direct aan de scroll: Lenis vlakt al af, en zo loopt niets achter
      scrub: true,
      // De momenten in de strook lezen de stand van de strook; na een grote sprong (End-toets, een knop)
      // lopen ze één update achter. Eén frame later nog een keer meten, dan staat alles goed.
      onUpdate: () => {
        if (catchUp) return;
        catchUp = requestAnimationFrame(() => { catchUp = 0; ScrollTrigger.update(); });
      },
    });
    sts.push(pin);
    if (lenis && fineMQ.matches) {
      lenisGesture = lenis.options.gestureOrientation;
      lenis.options.gestureOrientation = "both";
    }
  }

  // ---------- Knoppen: naar het begin van de strook, of naar het volgende paneel ----------
  const scrollToY = (y) => {
    const top = Math.max(0, Math.round(y));
    if (lenis) lenis.scrollTo(top, { duration: 1.3, easing: caseEase });
    else window.scrollTo({ top, behavior: reducedMotion ? "auto" : "smooth" });
  };
  const topOf = (el) => el.getBoundingClientRect().top + window.scrollY;
  // Waar de strook moet staan voor een paneel: de inhoud in het midden; past hij niet, dan links met wat lucht
  const panelX = (panel) => {
    let a = Infinity;
    let b = -Infinity;
    [...panel.children].forEach((k) => {
      if (!k.offsetWidth) return;
      const l = xIn(k);
      a = Math.min(a, l);
      b = Math.max(b, l + k.offsetWidth);
    });
    if (!Number.isFinite(a)) { a = xIn(panel); b = a + panel.offsetWidth; }
    const w = b - a;
    const x = w < window.innerWidth * 0.96 ? a + w / 2 - window.innerWidth / 2 : a - window.innerWidth * 0.04;
    return gsap.utils.clamp(0, dist(), x);
  };
  const go = (where, from) => {
    const panels = [...track.children];
    if (pin) {
      if (where === "story") { scrollToY(pin.start); return; }
      // Het paneel na dat van de knop; anders het eerste paneel rechts van waar je nu bent
      const own = panels.indexOf(from?.closest(".case_panel"));
      const cur = Math.max(0, window.scrollY - pin.start);
      const next = own >= 0 && panels[own + 1] ? panelX(panels[own + 1]) : panels.map(panelX).find((x) => x > cur + 8);
      scrollToY(pin.start + (next ?? dist()));
      return;
    }
    const off = headerBottomPx() + 16;
    if (where === "story") { scrollToY(topOf(section) - off); return; }
    const panel = from?.closest(".case_panel") || panels.find((p) => topOf(p) > window.scrollY + off + 8);
    const next = panel?.nextElementSibling;
    if (next) scrollToY(topOf(next) - off);
  };
  on(page, "click", (e) => {
    const btn = e.target.closest?.(CASE_GO);
    if (!btn) return;
    const where = btn.getAttribute("data-case-go") || btn.getAttribute("ata-case-go") || "next";
    if (where !== "story" && where !== "next") return;
    e.preventDefault();
    go(where, btn);
  });

  // ---------- Tab-toets: het paneel met de focus in beeld ----------
  if (pin) on(section, "focusin", (e) => {
    section.scrollLeft = 0;
    const el = e.target;
    const x = xIn(el);
    const cur = Math.max(0, window.scrollY - pin.start);
    if (x > cur + 40 && x + el.offsetWidth < cur + window.innerWidth - 40) return;
    const to = pin.start + gsap.utils.clamp(0, dist(), x - window.innerWidth * 0.3);
    if (lenis) lenis.scrollTo(to, { duration: 0.6, easing: caseEase });
    else window.scrollTo(0, to);
  });

  // ---------- Voortgangslijn onder elke stap: loopt vol terwijl je langs de stap scrolt ----------
  const fills = [...section.querySelectorAll(".case_step_line_fill")];
  if (!reducedMotion) fills.forEach((fill) => {
    const step = fill.closest(".case_step") || fill.parentElement;
    const st = pin
      ? { trigger: step, containerAnimation: tween, start: "left 75%", end: "right 30%", scrub: true }
      : { trigger: step, start: "top 85%", end: "bottom 45%", scrub: true };
    tweens.push(gsap.fromTo(fill, { scaleX: 0, transformOrigin: "0% 50%" }, { scaleX: 1, ease: "none", immediateRender: true, scrollTrigger: st }));
  });

  // ---------- Parallax: kaarten iets trager dan de strook, stickers iets sneller ----------
  const moved = [];
  if (pin && !reducedMotion) {
    const speedOf = (el) => {
      const v = parseFloat(el.getAttribute("data-speed"));
      if (!Number.isNaN(v)) return v;
      return el.matches(".case_sticker") ? CASE_SPEED.sticker : CASE_SPEED.card;
    };
    section.querySelectorAll("[data-speed], .case_card_wrap, .case_sticker").forEach((el) => {
      if (el.closest(".footer")) return;
      const s = speedOf(el);
      // Wat al in het eerste scherm staat niet: dat zou al verschuiven terwijl de strook nog omhoog komt
      if (s === 1 || xIn(el) < window.innerWidth * CASE_FIRST) return;
      const amp = () => ((window.innerWidth + el.offsetWidth) * (1 - s)) / 2;
      moved.push(el);
      tweens.push(gsap.fromTo(el, { x: () => -amp() }, {
        x: () => amp(),
        ease: "none",
        immediateRender: true,
        scrollTrigger: { trigger: el, containerAnimation: tween, start: "left right", end: "right left", scrub: true, invalidateOnRefresh: true },
      }));
    });
  }

  // ---------- Momenten ----------
  // Na elkaar wat in hetzelfde moment binnenkomt: in de volgorde van de pagina, stickers als laatste
  let queue = [];
  const flush = () => {
    flushCall = null;
    const batch = queue.splice(0).sort((a, b) => {
      const s = (a._revealType === "sticker") - (b._revealType === "sticker");
      if (s) return s;
      return a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
    });
    let t = 0;
    batch.forEach((el) => {
      revealEl(el, t);
      hidden.delete(el);
      if (el.matches(".result")) {
        const num = el.querySelector("h1, h2, h3, h4, .case_stat_number");
        if (num) gsap.delayedCall(t + 0.15, () => countUp(num));
      }
      t += REVEAL_STAGGER;
    });
  };
  const push = (el) => {
    queue.push(el);
    if (!flushCall) flushCall = gsap.delayedCall(0.05, flush);
  };

  function reveals() {
    if (revealsDone || reducedMotion) return;
    revealsDone = true;
    // Mobiel en tablet: de gewone reveals doen de rest; alleen de cijfers tellen hier op
    if (!pin) {
      section.querySelectorAll(".case_stats > .result").forEach((card) => {
        const num = card.querySelector("h1, h2, h3, h4, .case_stat_number");
        if (num) sts.push(onReveal(card, () => gsap.delayedCall(0.2, () => countUp(num))));
      });
      return;
    }
    const h = vh();
    const candidates = new Set([...section.querySelectorAll("[data-tr], [data-reveal-in]")]);
    REVEAL_MAP.forEach(([selector]) => section.querySelectorAll(selector).forEach((el) => candidates.add(el)));
    const els = [...candidates].filter((el) => {
      if (el.getAttribute("data-reveal-in") === "none") return false;
      if (el.matches(REVEAL_WRAPPERS) && !el.hasAttribute("data-reveal-in") && !REVEAL_MAP.some(([selector]) => el.matches(selector))) return false;
      const skip = el.closest(REVEAL_SKIP);
      if (skip && skip !== section) return false;
      const type = revealType(el);
      if (!REVEAL_TYPES.has(type)) return false;
      if (el.getAttribute("data-tr") === "wipe" && !el.hasAttribute("data-reveal-in")) return false;
      if (el._entered || inView(el, h)) return false;
      el._revealType = type;
      return true;
    });
    els.forEach((el) => { hideForReveal(el); hidden.add(el); });
    els.forEach((el) => {
      let vars;
      if (xIn(el) < window.innerWidth * CASE_FIRST) {
        // Het eerste scherm: tekst terwijl de strook omhoog komt, de kaarten en stickers op het moment
        // dat hij vast komt te staan
        vars = el.closest(".case_collage") && el._revealType !== "lines"
          ? { trigger: section, start: "top 12%" }
          : { trigger: el, start: "top 88%" };
      } else {
        vars = { trigger: el, containerAnimation: tween, start: "left 88%" };
      }
      sts.push(ScrollTrigger.create({ ...vars, once: true, refreshPriority: -1, onEnter: () => push(el) }));
    });
  }

  const onMQ = () => {
    if (!section.isConnected || document.documentElement.classList.contains("is-transitioning")) return;
    section._case?.destroy();
    section._case = createCaseStory(section);
    section._case?.reveals();
    ScrollTrigger.refresh();
  };
  CASE_MQ.addEventListener?.("change", onMQ);

  return {
    get tween() { return tween; },
    reveals,
    freeze() {
      // Paginawissel: blijven staan waar hij staat
      sts.forEach((st) => st.disable(false));
      tweens.forEach((t) => t.scrollTrigger?.disable(false));
      if (lenis && lenisGesture != null) { lenis.options.gestureOrientation = lenisGesture; lenisGesture = null; }
    },
    destroy() {
      CASE_MQ.removeEventListener?.("change", onMQ);
      if (catchUp) cancelAnimationFrame(catchUp);
      listeners.forEach((off) => off());
      flushCall?.kill();
      sts.forEach((st) => st.kill(true));
      tweens.forEach((t) => { t.scrollTrigger?.kill(); t.kill(); });
      tween?.scrollTrigger?.kill();
      tween?.kill();
      gsap.set(track, { clearProps: "transform" });
      if (moved.length) gsap.set(moved, { clearProps: "transform" });
      if (fills.length) gsap.set(fills, { clearProps: "transform" });
      hidden.forEach((el) => {
        if (el._split) gsap.set(el._split.lines || [], { clearProps: "transform" });
        gsap.set(el, { clearProps: "opacity,visibility,transform" });
      });
      hidden.clear();
      section.classList.remove("is--horizontal");
      section.style.overflow = "";
      track.style.willChange = "";
      if (!hadSkip) section.removeAttribute("data-reveal-skip");
      if (lenis && lenisGesture != null) lenis.options.gestureOrientation = lenisGesture;
    },
  };
}

// ==========================================================
// SCROLL-REVEALS — zoals in het prototype
// Wat bij binnenkomst in beeld staat doet de paginatransitie. Al het andere ontvouwt zich één keer
// zodra het in beeld scrolt, met dezelfde bewegingen: regels vallen in hun masker, knoppen poppen,
// beelden vegen of vouwen open, stickers worden erop geplakt. Wat tegelijk binnenkomt, komt kort na elkaar.
//
// Het type komt uit data-tr/data-in (TRANSITIELIJST). REVEAL_MAP hieronder overschrijft het per class.
// In Webflow: data-reveal-in="lines|chars|slide|pop|sticker|wipe|unfold|slap|drop|line" wint altijd,
// data-reveal-in="none" zet het uit. Secties met een eigen choreografie (resultaten, reviews,
// nieuwsbrief, marquees) doen niet mee.
// ==========================================================

const REVEAL_MAP = [
  // Case: de review schuift rustig in, net als op de Durfladder (leeskaarten veren niet)
  [".case_panel .review", "float"],
  // Durfladder: idem
  ["[data-durf-step] .review", "float"],
  // Cases komen uit de diepte naar voren: klein, laag en scheef, dan op hun plek (past bij de parallax)
  [".werk_img", "depth"],
  // Nieuwsbrief: de regels vallen in, dan wordt het paarse label erop geplakt en popt het laddertje
  [".cta_items_wrap h2, .gtn_wrap h2, [data-tag-title]", "tag-title"],
  // Beelden in de boog boven de footer poppen erin (de kaart, niet het item: dat staat al gedraaid op zijn plek)
  [".radial-cards-marquee .demo-card", "pop"],
];
// Groepen: de container bepaalt wanneer, de onderdelen komen na elkaar. [container, onderdelen, volgorde]
// Een kaart in de boog kan buiten beeld staan tot hij rond draait, dus die gaan samen met de boog.
const REVEAL_GROUPS = [
  [".radial-cards-marquee", ".demo-card", "random", 0.05],
];
const REVEAL_SKIP = "._100vh_sectie, [data-scene], .review_wrapper, [data-review-talk], .marquee-advanced, [data-reveal-skip], [data-reveal], .w-form-done, .w-form-fail";
// Wrappers met een data-tr die zelf niet ontvouwen: hun inhoud doet het
const REVEAL_WRAPPERS = ".radial-cards-marquee, .dropping-stack, .review";

function revealType(el) {
  const own = el.getAttribute("data-reveal-in");
  if (own) return own;
  const hit = REVEAL_MAP.find(([selector]) => el.matches(selector));
  if (hit) return hit[1];
  const tr = el.getAttribute("data-tr");
  if (tr === "media") return el.getAttribute("data-in") || "wipe";
  if (tr === "tag") return "tag-title";
  return tr;
}

// Section-kleurvlakken (data-tr="wipe") vegen alleen bij paginawissels, niet bij scrollen
const REVEAL_TYPES = new Set(["lines", "chars", "slide", "pop", "sticker", "line", "rule", "wipe", "unfold", "slap", "rise", "float", "drop", "depth", "tag-title"]);

// Bij een kop met label: het label en het laddertje ernaast horen bij de kop, niet los
// Het label in een kop: "hoogte" (nieuwsbrief), de naam bij "Maak kennis met"; zelfde stijl, zelfde beweging
const tagOf = (el) => el.querySelector(".text-span-2, .name_rotate, [data-tag]");
const ladderOf = (el) => el.parentElement?.querySelector(":scope > .icon-embed-custom-7, :scope > [data-ladder]") || null;

// Beginstand voor het in beeld komen. "rise" blijft zichtbaar en staat alleen iets lager klaar.
const RISE_FROM = "3rem";
function hideForReveal(el) {
  if (el._revealType === "rise") gsap.set(el, { y: RISE_FROM });
  // Een rand-lijn (FAQ): alleen de lijn weg, de vraag en het pijlvakje erin komen zelf
  else if (el._revealType === "rule") gsap.set(el, IN.rule.from(el));
  else gsap.set(el, { autoAlpha: 0 });
}

// Zichtbaar in zijn groep: kijk naar het item van de stapel, niet naar de directe ouder
// (in het CMS zit er een link tussen de kaart en het item)
function groupItemShown(el) {
  return parseFloat(getComputedStyle(el.parentElement).opacity) > 0.05;
}

function revealEl(el, delay = 0) {
  el._revealFired = true;
  delay = Math.max(delay, filmWait(el));
  const type = el._revealType;
  const tl = gsap.timeline({ delay });
  gsap.set(el, { autoAlpha: 1 });
  // Dezelfde bewegingen als bij de paginawissel (IN, depthIn, tagTitleIn)
  if (type === "tag-title") return tagTitleIn(el, tl, 0);
  if (type === "depth") { depthIn(tl, [el], 0); return tl; }
  const m = IN[type];
  if (!m) return tl;
  if (type === "lines" || type === "chars") {
    ensureSplit([el]);
    const parts = el._split ? (type === "lines" ? el._split.lines : el._split.chars) : null;
    if (parts?.length) tl.fromTo(parts, m.from(), { ...m.to(), stagger: m.each }, 0);
    else tl.fromTo(el, { y: "1rem", autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: REVEAL_DUR, ease: REVEAL_EASE });
    return tl;
  }
  tl.fromTo(el, m.from(el), m.to(el), 0);
  return tl;
}

// Wanneer iets in beeld komt: normaal van onder (scroll omlaag), op de Durfladder van boven (je klimt omhoog).
// Omhoog: pas als de onderkant een stukje in beeld is, en maar één keer.
function onReveal(trigger, fn, { down = "top 88%", up = "bottom 5%" } = {}) {
  if (isUpEl(trigger)) {
    return ScrollTrigger.create({ trigger, start: up, refreshPriority: -1, onLeaveBack: (self) => { self.kill(); fn(); } });
  }
  return ScrollTrigger.create({ trigger, start: down, once: true, refreshPriority: -1, onEnter: fn });
}

// Een kop of tekst in regels splitsen meet de hele pagina (tien tot honderd ms op een trage computer of in Safari).
// Gebeurde dat pas bij het verschijnen, dan haperde het scrollen precies daar. Dus vooraf, één voor één zodra
// de pagina stilstaat, wat het dichtst bij is eerst. Wie er eerder is, splitst hem alsnog op het moment zelf.
function splitAhead(c) {
  if (!window.SplitText) return;
  const wait = (el) => !el._split && !el._revealFired && el.isConnected;
  let list = [...c.querySelectorAll("[data-tr], [data-reveal-in]")].filter((el) => wait(el) && (el._splitAhead || /^(lines|chars|tag-title)$/.test(el._revealType || "")));
  let lastY = window.scrollY;
  const step = () => {
    if (!c.isConnected || c._leaving) return;
    if (Math.abs(window.scrollY - lastY) > 1) { lastY = window.scrollY; gsap.delayedCall(0.25, step); return; }
    const mid = vh() / 2;
    list = list.filter(wait);
    if (!list.length) return;
    const far = list.map((el) => Math.abs(el.getBoundingClientRect().top - mid));
    const [el] = list.splice(far.indexOf(Math.min(...far)), 1);
    if (el._revealType === "tag-title") splitTagTitle(el);
    else ensureSplit([el]);
    if (list.length) gsap.delayedCall(0.04, step);
  };
  if (list.length) gsap.delayedCall(0.3, step);
}

function initScrollReveals(c) {
  if (reducedMotion || !c || c._revealsDone) return;
  c._revealsDone = true;
  // De strook van een case: zijn eigen momenten, op de plek in de strook
  caseStoryReveals(c);
  // De Durfladder: treden en bovenste hero op hun eigen moment (zie initDurf)
  c._durfSetup?.();
  // Dienstkaarten: uitgedeeld als een stapel
  initKaartDeal(c);
  // Pas na deze opzet: dan staat vast wat er nog moet komen
  gsap.delayedCall(0, () => splitAhead(c));
  const h = vh();
  const up = isUpPage(c);
  const candidates = new Set([...c.querySelectorAll("[data-tr], [data-reveal-in]")]);
  REVEAL_MAP.forEach(([selector]) => c.querySelectorAll(selector).forEach((el) => candidates.add(el)));
  const els = [...candidates].filter((el) => {
    if (el.getAttribute("data-reveal-in") === "none") return false;
    if (el.matches(REVEAL_WRAPPERS) && !el.hasAttribute("data-reveal-in") && !REVEAL_MAP.some(([selector]) => el.matches(selector))) return false;
    if (el.closest(REVEAL_SKIP)) return false;
    const type = revealType(el);
    if (!REVEAL_TYPES.has(type)) return false;
    // Kleurvlakken (sectie-wipes) niet; een media-wipe (beeld, accordeon) wel
    if (el.getAttribute("data-tr") === "wipe" && !el.hasAttribute("data-reveal-in")) return false;
    // Wat de paginatransitie al deed (of nu in beeld staat), niet nog een keer
    if (el._entered || inView(el, h)) return false;
    el._revealType = type;
    return true;
  });
  // Groepen eruit halen: die gaan op hun container
  const grouped = new Set();
  els.filter((el) => el._revealType === "tag-title").forEach((el) => {
    const ladder = ladderOf(el);
    if (ladder) { grouped.add(ladder); gsap.set(ladder, { autoAlpha: 0 }); }
  });
  REVEAL_GROUPS.forEach(([wrapSel, itemSel, order, each]) => {
    c.querySelectorAll(wrapSel).forEach((wrap) => {
      if (wrap.closest(REVEAL_SKIP) || inView(wrap, h)) return;
      const items = [...wrap.querySelectorAll(itemSel)].filter((el) => els.includes(el));
      if (!items.length) return;
      items.forEach((el) => grouped.add(el));
      items.forEach(hideForReveal);
      onReveal(wrap, () => {
        // Opnieuw zoeken: de stapel maakt zijn kopieën pas als Draggable geladen is (meestal na deze opzet)
        const now = [...wrap.querySelectorAll(itemSel)].filter((el) => items.includes(el) || (el._revealType && !el._revealFired));
        // Alleen wat zichtbaar is telt mee voor de volgorde (de stapel heeft verborgen kopieën)
        let list = now.filter(groupItemShown);
        const rest = now.filter((el) => !list.includes(el));
        if (order === "random") list = gsap.utils.shuffle(list.slice());
        list.forEach((el, i) => revealEl(el, i * each));
        rest.forEach((el) => revealEl(el, 0));
      }, { down: "top 85%", up: "bottom 8%" });
    });
  });
  const loose = els.filter((el) => !grouped.has(el));
  if (!loose.length) return;
  // Verbergen zonder transform: dan meet ScrollTrigger de echte plek
  loose.forEach(hideForReveal);
  const revealBatch = (batch) => {
    let t = 0;
    batch.forEach((el) => {
      revealEl(el, t);
      t += el._revealType === "tag-title" ? 0.45 : REVEAL_STAGGER;
    });
  };
  if (up) {
    // Omhoog: wat in hetzelfde moment binnenkomt, samen (zoals de batch hieronder), van onder naar boven
    let queue = [];
    const flush = () => {
      const batch = queue.map((el) => [el, el.getBoundingClientRect().top]).sort((a, b) => b[1] - a[1]).map(([el]) => el);
      queue = [];
      revealBatch(batch);
    };
    loose.forEach((el) => onReveal(el, () => {
      if (!queue.length) gsap.delayedCall(0.06, flush);
      queue.push(el);
    }));
    return;
  }
  ScrollTrigger.batch(loose, {
    // clamp: wat onderaan de pagina staat (de KvK-regel in de footer) haalt 88% nooit en bleef anders onzichtbaar
    start: "clamp(top 88%)",
    once: true,
    interval: 0.06,
    batchMax: 10,
    // Na de pins meten (zie de resultaten-scene), anders gaan ze te vroeg af
    refreshPriority: -1,
    // Na een kop met label even wachten, anders komt de tekst eronder al terwijl het label nog geplakt wordt
    onEnter: revealBatch,
  });
}

// ==========================================================
// WERK — de cases zweven op verschillende dieptes (uit het prototype)
// Hoe hoger de diepte, hoe dichterbij en hoe sneller hij beweegt; met wat naloop voelt het als zweven.
// .werk_card of [data-depth="0.4–1.2"]. Zonder data-depth: het patroon uit het prototype.
// ==========================================================

const PARALLAX_DEPTHS = [0.55, 0.9, 0.6, 1, 0.7];
const layoutTop = (el) => { let y = 0; for (let n = el; n; n = n.offsetParent) y += n.offsetTop; return y; };

function initParallaxCards(c) {
  if (reducedMotion || !c) return;
  [...c.querySelectorAll("[data-depth], .werk_card")].forEach((el, i) => {
    if (el._parallax || el.getAttribute("data-depth") === "none") return;
    const depth = parseFloat(el.getAttribute("data-depth")) || PARALLAX_DEPTHS[i % PARALLAX_DEPTHS.length];
    const side = i % 2 ? 1 : -1;
    const amp = () => Math.min(vh(), 1000) * (window.innerWidth < 768 ? 0.09 : 0.22) * depth;
    el._parallax = gsap.fromTo(el, { y: () => amp(), rotation: () => base(el) - side * depth * 1.2 }, {
      y: () => -amp(),
      rotation: () => base(el) + side * depth * 1.2,
      ease: "none",
      immediateRender: true,
      // Begin en eind op de layoutplek (offsetTop telt de eigen verschuiving niet mee), anders meet hij zijn eigen parallax mee
      scrollTrigger: {
        trigger: el,
        start: () => layoutTop(el) - vh(),
        end: () => layoutTop(el) + el.offsetHeight,
        // Zonder naloop: Lenis maakt het scrollen al zacht, dubbel zacht voelde los
        scrub: true,
        invalidateOnRefresh: true,
      },
    });
  });
}

// ==========================================================
// GEPASSEERD — alleen waar je er in Webflow om vraagt (data-pass, of data-pass="0.9" voor een eigen maat):
// het blok krimpt een fractie terwijl je het voorbij scrolt. De hero deed dat eerst altijd: de tekst zakte dan
// in elkaar terwijl de stickers eromheen bleven staan. Wat je leest blijft nu staan zoals het staat.
// ==========================================================

const PASS_SELECTOR = "[data-pass]";
const PASS_SCALE = 0.92;

function initPassShrink(c) {
  if (reducedMotion || !c || isUpPage(c)) return;
  c.querySelectorAll(PASS_SELECTOR).forEach((el) => {
    if (el._pass || el.getAttribute("data-pass") === "none") return;
    if (el.closest("[data-scene], .is--states, .pin-spacer, .scene-hold, [data-durf]")) return;
    const to = parseFloat(el.getAttribute("data-pass")) || PASS_SCALE;
    el._pass = gsap.fromTo(el, { scale: 1 }, {
      scale: to,
      transformOrigin: "50% 100%",
      ease: "none",
      immediateRender: false,
      // Op de layoutplek gemeten: parallax of een reveal die nog loopt telt niet mee
      scrollTrigger: {
        trigger: el,
        start: () => layoutTop(el) + el.offsetHeight - vh() * 0.45,
        end: () => layoutTop(el) + el.offsetHeight,
        scrub: true,
        invalidateOnRefresh: true,
      },
    });
  });
}

function destroyPassShrink(c) {
  if (!c) return;
  c.querySelectorAll(PASS_SELECTOR).forEach((el) => {
    if (!el._pass) return;
    el._pass.scrollTrigger?.kill();
    el._pass.kill();
    el._pass = null;
    // Alleen de schaal terug: de rest van de transform (parallax, draaiing) blijft van wie hij is
    gsap.set(el, { scale: 1 });
  });
}

// ==========================================================
// SVG-COLLIDERS — een logo als botsvlak voor vallende stickers
// Het pad punt voor punt uitmeten (getPointAtLength) is duur: ruim 100 ms voor het footerlogo.
// Daarom één keer, in de eigen coördinaten van het pad, en het liefst als de browser niets te doen heeft
// (warmStickerColliders), zodat het niet midden in het scrollen gebeurt.
// ==========================================================

// Een collider is een woordmerk als de SVG het grootste deel ervan vult. Een knoppenrij met
// pijltjes-iconen is dat niet: die blijft gewoon een blok.
function stickerIsWordmark(el) {
  const svg = el.querySelector("svg");
  if (!svg || !svg.querySelector("path[d]")) return false;
  const a = el.getBoundingClientRect();
  const b = svg.getBoundingClientRect();
  return a.width * a.height > 0 && (b.width * b.height) / (a.width * a.height) > 0.5;
}

function svgColliderPlan(el) {
  const paths = [...el.querySelectorAll("svg path[d]")];
  if (!paths.length) return null;
  const prepared = paths.map((path) => {
    try {
      const length = path._len ?? (path._len = path.getTotalLength());
      const matrix = path.getScreenCTM();
      if (!length || !matrix) return null;
      const scale = Math.max(Math.hypot(matrix.a, matrix.b), Math.hypot(matrix.c, matrix.d));
      return scale ? { path, length, matrix, scale } : null;
    } catch (error) {
      return null;
    }
  }).filter(Boolean);
  if (!prepared.length) return null;
  // Houd de hoeveelheid bodies beperkt, ook bij complexe SVG-logo's.
  const screenLength = prepared.reduce((sum, item) => sum + item.length * item.scale, 0);
  const samplePx = Math.min(24, Math.max(10, screenLength / 500));
  return { prepared, samplePx };
}

// Een stuk van het pad uitmeten, hooguit `budget` ms. Gaat de volgende keer verder waar hij was. true = klaar.
// Per pad en meetstap één keer per sessie: het footerlogo staat op elke pagina, steeds als nieuw element
const PATH_SAMPLES = new Map();

function samplePathPart(path, length, step, budget) {
  const key = Math.round(step * 1000);
  if (path._samples?.key === key) return true;
  const cacheKey = `${key}|${path.getAttribute("d") || ""}`;
  const cached = PATH_SAMPLES.get(cacheKey);
  if (cached) {
    path._samples = { key, pts: cached };
    return true;
  }
  let job = path._sampling;
  if (!job || job.key !== key) {
    const count = Math.max(1, Math.ceil(length / step));
    job = path._sampling = { key, count, i: 0, pts: new Float32Array((count + 1) * 2) };
  }
  const end = performance.now() + budget;
  while (job.i <= job.count) {
    const point = path.getPointAtLength(Math.min(job.i * step, length));
    job.pts[job.i * 2] = point.x;
    job.pts[job.i * 2 + 1] = point.y;
    job.i++;
    if ((job.i & 7) === 0 && performance.now() > end) break;
  }
  if (job.i <= job.count) return false;
  path._samples = { key, pts: job.pts };
  path._sampling = null;
  PATH_SAMPLES.set(cacheKey, job.pts);
  return true;
}

function samplePath(path, length, step) {
  samplePathPart(path, length, step, Infinity);
  return path._samples.pts;
}

const onIdle = window.requestIdleCallback
  ? (cb) => window.requestIdleCallback(cb, { timeout: 2500 })
  : (cb) => setTimeout(() => cb({ timeRemaining: () => 12, didTimeout: true }), 300);

// Vlak voordat een zone met vallende stickers start: zijn logo-paden meten, een paar ms per frame. Anders doet
// de zone dat in één keer (op een trage telefoon een kwart seconde stilstand). Daarna staat alles in de cache.
function warmZoneColliders(zone) {
  const jobs = [];
  [...zone.querySelectorAll("[data-sticker-collider]")].filter(stickerIsWordmark).forEach((el) => {
    const plan = svgColliderPlan(el);
    if (plan) plan.prepared.forEach(({ path, length, scale }) => jobs.push((budget) => samplePathPart(path, length, plan.samplePx / scale, budget)));
  });
  return new Promise((resolve) => {
    const step = () => {
      const until = performance.now() + 6;
      while (jobs.length && performance.now() < until) if (jobs[0](until - performance.now())) jobs.shift();
      if (jobs.length && zone.isConnected) requestAnimationFrame(step);
      else resolve();
    };
    step();
  });
}

// Na het laden van een pagina, in rustige momenten: per pad één stukje werk
function warmStickerColliders(scope = document) {
  const els = [...scope.querySelectorAll("[data-sticker-zone] [data-sticker-collider]")].filter(stickerIsWordmark);
  if (!els.length) return;
  const jobs = [];
  els.forEach((el) => {
    const plan = svgColliderPlan(el);
    if (plan) plan.prepared.forEach(({ path, length, scale }) => jobs.push((budget) => samplePathPart(path, length, plan.samplePx / scale, budget)));
  });
  const run = (deadline) => {
    // Tijdens de preloader niets: dan hapert die. Daarna per rustig moment een paar ms, ook als de
    // browser vindt dat het te lang duurt (anders alles in één keer en hapert de binnenkomst).
    if (document.documentElement.classList.contains("pl-running")) { setTimeout(() => onIdle(run), 500); return; }
    const until = performance.now() + (deadline.didTimeout ? 6 : Math.max(1, deadline.timeRemaining() - 2));
    while (jobs.length && performance.now() < until) if (jobs[0](until - performance.now())) jobs.shift();
    if (jobs.length) onIdle(run);
  };
  onIdle(run);
}

// ==========================================================
// FOOTERLOGO — "stercq." komt letter voor letter in zijn masker, zoals de koppen
// Pas als de letters staan, vallen de stickers erop. Bij een paginawissel zakken ze weer uit hun masker.
// .footer_large_logo_wrap of [data-wordmark]; de letters zijn de paden in de SVG, van links naar rechts.
// ==========================================================

function wordmarkLetters(wrap) {
  const svg = wrap.querySelector("svg");
  if (!svg) return null;
  const items = [...svg.querySelectorAll("path")].map((p) => ({ p, r: p.getBoundingClientRect() })).filter((o) => o.r.width > 0);
  if (items.length < 2) return null;
  items.sort((a, b) => a.r.left - b.r.left);
  const vb = svg.viewBox.baseVal;
  const letters = items.map((o) => o.p);
  // Elk pad kan een eigen transform="translate(…)" hebben. GSAP's x/y vervangen die, dus onthouden we
  // de rustpositie en animeren we daar steeds ten opzichte van (anders schuift bv. de punt omhoog).
  letters.forEach((l) => {
    if (l._y0 != null) return;
    l._x0 = gsap.getProperty(l, "x");
    l._y0 = gsap.getProperty(l, "y");
  });
  return {
    svg,
    // Het masker: het blok waar de SVG in staat
    mask: svg.parentElement,
    letters,
    // Hoogte van de SVG in zijn eigen eenheden: zo ver moeten de letters om helemaal buiten het masker te staan
    h: vb && vb.height ? vb.height : 300,
  };
}

function playWordmark(wm, { duration = REVEAL_DUR, stagger = 0.06 } = {}) {
  gsap.set(wm.mask, { clipPath: "inset(0% -5% 0% -5%)" });
  return gsap.timeline({ onComplete: () => gsap.set(wm.mask, { clearProps: "clipPath" }) })
    .fromTo(wm.letters, { autoAlpha: 1, y: (i, el) => el._y0 - wm.h * 1.15 }, { y: (i, el) => el._y0, duration, ease: REVEAL_EASE, stagger });
}

// Woordmerken die letter voor letter in hun masker komen: [data-wordmark], het footerlogo, het grote logo (Over ons)
const WORDMARKS = "[data-wordmark], .footer_large_logo_wrap, .large_logo_wrap";

function initWordmarkIn(scope = document) {
  scope.querySelectorAll(WORDMARKS).forEach((wrap) => {
    if (wrap._wordmark || wrap.getAttribute("data-wordmark") === "none") return;
    const wm = wordmarkLetters(wrap);
    if (!wm) return;
    wrap._wordmark = wm;
    if (reducedMotion) return;
    const zone = wrap.closest("[data-sticker-zone]");
    // Pas stickers als de letters staan
    const release = () => {
      if (!zone) return;
      zone._stickerHold = false;
      zone._stickerRelease?.();
    };
    if (zone) zone._stickerHold = true;
    gsap.set(wm.letters, { autoAlpha: 0 });
    const show = () => {
      if (wm.played) return;
      wm.played = true;
      wm.tl = playWordmark(wm);
      wm.tl.call(release, null, Math.max(0.5, wm.tl.duration() - 0.3));
    };
    // In de strook van een case: als hij daar in beeld schuift
    const strip = caseStripOf(wrap);
    if (strip) wm.st = ScrollTrigger.create({ trigger: wrap, containerAnimation: strip, start: "left 70%", once: true, onEnter: show });
    // Al in beeld (korte pagina): na de binnenkomst
    else if (inView(wrap)) wm.call = gsap.delayedCall(0.45, show);
    else wm.st = onReveal(wrap, show, { up: "bottom 20%" });
  });
}

function destroyWordmarkIn(scope = document) {
  scope.querySelectorAll(WORDMARKS).forEach((wrap) => {
    const wm = wrap._wordmark;
    if (!wm) return;
    wm.st?.kill();
    wm.call?.kill();
    wm.tl?.kill();
    gsap.killTweensOf(wm.letters);
    gsap.set(wm.letters, { clearProps: "transform,opacity,visibility" });
    gsap.set(wm.mask, { clearProps: "clipPath" });
    const zone = wrap.closest("[data-sticker-zone]");
    if (zone) zone._stickerHold = false;
    wrap._wordmark = null;
  });
}

// Bij een paginawissel zakken de letters uit hun masker, net als de regels van de koppen
function wordmarkOut(c, tl) {
  c.querySelectorAll(WORDMARKS).forEach((wrap) => {
    const wm = wrap._wordmark;
    if (!wm || !inView(wrap)) return;
    gsap.set(wm.mask, { clipPath: "inset(0% -5% 0% -5%)" });
    tl.to(wm.letters, { y: (i, el) => el._y0 + wm.h * 1.15, duration: 0.42, ease: "power3.in", stagger: 0.03, overwrite: "auto" }, 0.04);
  });
}

// ==========================================================
// DURFLADDER — je klimt van onder naar boven. De ladder zelf is CSS (zie global.css) en groeit mee met de treden.
// [data-durf]        het blok met de ladder en de treden
// [data-durf-rail]   de ladder; het beeld erin is de kop van Remi
// [data-durf-step]   een trede
// [data-durf-up]     knop ("Klimmen maarrr"): klimt in één keer naar boven
// Eigen teksten voor de wolkjes: data-durf-nudge en data-durf-top op [data-durf].
//
// - De pagina begint onderaan en blijft daar tot je zelf scrolt (ook als er daarna nog iets laadt).
// - De kop klimt: hij staat op een sport en springt naar de volgende, met een wiebel.
// - Alles op een trede komt zodra het zelf van boven in beeld komt (DURF_IN): eerst de tekst, dan de kop met het
//   nummer dat stempelt, en dan plakken de stickers. Tot 24 dec wachtte een trede op de kop van Remi, maar dan
//   was de tekst al uit beeld voor hij verscheen en keek je lang naar een leeg scherm.
// - Muis, trackpad en toetsen werken andersom (DURF_FLIP): omlaag scrollen is klimmen, de pagina zakt.
//   Touch niet: daar beweegt de pagina met je vinger mee, en omlaag trekken voelt al als klimmen.
// - Wie op touch onderaan naar beneden veegt: Remi komt van onder in beeld, "Andersom!" (hooguit twee keer).
// - Bovenaan: Remi zegt "Je bent er!", en als je verder kijkt valt JE BENT ER in zoals elke kop, met confetti.
// ==========================================================
const DURF_NUDGE = "Andersom! Hier klimmen we omhoog";
const DURF_TOP = "Je bent er!";

// Zo ver is iets van boven in beeld (zijn onderkant) als het binnenkomt
const DURF_IN = "bottom 6%";

// Omlaag scrollen = klimmen (op de Durfladder). Zet op false voor de gewone richting.
const DURF_FLIP = true;
// Een pijltje is zoveel px, PageDown en spatie zoveel van de schermhoogte (zoals de browser)
const DURF_KEY_STEP = 60;
const DURF_KEY_PAGE = 0.875;
let durfFlipOwner = null;

// Lenis leest de vermenigvuldiger bij elk wieltje: -1 draait muis en trackpad om
function durfFlipWheel(on) {
  if (lenis?.virtualScroll?.options) lenis.virtualScroll.options.wheelMultiplier = on ? -1 : 1;
}
function durfLimit() {
  return lenis ? lenis.limit : document.documentElement.scrollHeight - window.innerHeight;
}
function durfScrollTo(y) {
  const to = gsap.utils.clamp(0, durfLimit(), y);
  if (lenis) lenis.scrollTo(to);
  else window.scrollTo(0, to);
}

function initDurfFlip(c, cleanups) {
  if (!DURF_FLIP) return;
  durfFlipOwner = c;
  durfFlipWheel(true);
  const locked = () => c._leaving || !c.isConnected || document.documentElement.classList.contains("is-scroll-locked");
  // Zonder Lenis (minder beweging): het wiel zelf omdraaien
  const onWheel = (e) => {
    if (lenis || e.ctrlKey || e.defaultPrevented || locked()) return;
    if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const unit = e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? window.innerHeight : 1;
    e.preventDefault();
    durfScrollTo(window.scrollY - e.deltaY * unit);
  };
  // Toetsen net zo: omlaag (pijltje, PageDown, spatie) klimt, Home is de grond, End de top
  const onKey = (e) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || locked()) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    const page = window.innerHeight * DURF_KEY_PAGE;
    const from = lenis ? lenis.targetScroll : window.scrollY;
    let to;
    switch (e.key) {
      case "ArrowDown": to = from - DURF_KEY_STEP; break;
      case "ArrowUp": to = from + DURF_KEY_STEP; break;
      case "PageDown": to = from - page; break;
      case "PageUp": to = from + page; break;
      case " ":
        // Spatie op een knop drukt die in (op een link scrolt de browser gewoon: dan ook klimmen)
        if (t?.closest?.("button, [role='button'], summary")) return;
        to = e.shiftKey ? from + page : from - page;
        break;
      case "Home": to = durfLimit(); break;
      case "End": to = 0; break;
      default: return;
    }
    e.preventDefault();
    durfScrollTo(to);
  };
  window.addEventListener("wheel", onWheel, { passive: false });
  window.addEventListener("keydown", onKey);
  cleanups.push(() => {
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("keydown", onKey);
    endDurfFlip(c);
  });
}

// Weg van de Durfladder: muis en trackpad weer gewoon. Alleen als deze pagina hem aanzette
// (bij een wissel van Durfladder naar Durfladder heeft de nieuwe hem al aangezet).
function endDurfFlip(c) {
  if (!c || durfFlipOwner !== c) return;
  durfFlipOwner = null;
  durfFlipWheel(false);
}

function durfWolk(text) {
  const el = document.createElement("div");
  el.className = "durf_wolk";
  el.setAttribute("aria-hidden", "true");
  const tekst = document.createElement("span");
  tekst.className = "durf_wolk_tekst";
  tekst.textContent = text;
  el.appendChild(tekst);
  return el;
}

// Regels die in hun masker vallen (zoals overal), of anders het blok zelf
function durfLines(el) {
  ensureSplit([el]);
  return el._split?.lines?.length ? el._split.lines : null;
}
// Verbergen zonder te splitsen (dat kost tijd per kop): pas splitsen als hij aan de beurt is
function durfHide(el) {
  el._splitAhead = true;
  gsap.set(el, { autoAlpha: 0 });
}
// Je klimt, dus een blok komt met zijn onderste regel in beeld: die valt ook als eerste in
function durfIn(tl, els, at) {
  els.forEach((el, i) => tl.add(() => {
    const lines = durfLines(el);
    gsap.set(el, { autoAlpha: 1 });
    if (lines) gsap.fromTo(lines, { yPercent: -140 }, { yPercent: 0, duration: REVEAL_DUR, ease: REVEAL_EASE, stagger: { each: 0.045, from: "end" } });
    else gsap.fromTo(el, { y: "1rem", autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: REVEAL_DUR, ease: REVEAL_EASE });
  }, at + i * 0.08));
}

// ==========================================================
// DURF-TEST: het kaartenspel van de Durfladder
// "Doe de durf-test" zuigt de pagina in een schermvullend spel. Je kiest je eigen trede, trekt acht kaarten uit
// een stapel van 32 (uit elk onderwerp één) en ziet of je antwoorden hetzelfde zeggen. Kaarten, telling en teksten
// komen uit de map "Durftest Stercq". De uitslag gaat mee naar het contactformulier; antwoorden worden nergens bewaard.
// Onder de uitslag staat het Webflow-formulier "Durf-test uitslag" (data-durf-uitslag): wie wil, stuurt trede en score naar Remi.
// Knop: de link met "durf-test" in de tekst, of data-durf-test op een link of knop.
// Eén paarse tafel en crème kaarten; alles beweegt rustig in GSAP. Draggable: de kaart van de stapel gooien is overslaan.
// ==========================================================
// Vragen, opties en punten. Aanpassen kan hier.
const DT_KAARTEN = [
  {"id": "EI-01", "category": "eigenheid", "type": "open", "question": "Je krijgt een reclamebord langs de A18. Vijf woorden, geen logo. Wat staat erop?", "followup": "Waar komt datzelfde verhaal nu al terug?", "options": [{"label": "Nog vooral in mijn hoofd.", "points": 0}, {"label": "In één of twee uitingen.", "points": 1}, {"label": "In onze belangrijkste marketinguitingen.", "points": 2}, {"label": "In marketing, verkoop én hoe onze mensen werken.", "points": 3}]},
  {"id": "EI-02", "category": "eigenheid", "type": "open", "question": "Een klant vertelt op een verjaardag over jouw bedrijf. Wat hoop je dat diegene letterlijk zegt?", "followup": "Hoe weet je of klanten dit ook echt zo ervaren?", "options": [{"label": "Dat is vooral wat ik hoop.", "points": 0}, {"label": "Ik hoor het af en toe.", "points": 1}, {"label": "Meerdere klanten noemen het uit zichzelf.", "points": 2}, {"label": "Het komt terug in klantfeedback én we bouwen er bewust op voort.", "points": 3}]},
  {"id": "EI-03", "category": "eigenheid", "type": "open", "question": "Je graaft in 2036 een tijdcapsule van je bedrijf op. Welke eigenschap mag er nog precies hetzelfde in zitten?", "followup": "Hoe is die eigenschap vandaag al merkbaar?", "options": [{"label": "We hebben 'm nog niet concreet gemaakt.", "points": 0}, {"label": "Hij staat ergens in ons merkverhaal.", "points": 1}, {"label": "Hij komt zichtbaar terug in meerdere contactmomenten.", "points": 2}, {"label": "Onze mensen, klanten en communicatie laten 'm dagelijks zien.", "points": 3}]},
  {"id": "EI-04", "category": "eigenheid", "type": "open", "question": "Haal je logo en merkkleuren weg. Welk detail verraadt tóch dat jullie het zijn?", "followup": "Hoe herkenbaar is dat detail voor mensen buiten je organisatie?", "options": [{"label": "Nog lastig aan te wijzen.", "points": 0}, {"label": "Intern herkennen we het.", "points": 1}, {"label": "Klanten herkennen het soms ook.", "points": 2}, {"label": "We gebruiken het consequent en krijgen herkenning terug.", "points": 3}]},
  {"id": "ON-01", "category": "onderscheid", "type": "open", "question": "Je mag één ding uit je bedrijf op een gigantisch scherm laten zien. Iets waar je klanten wat aan hebben. Wat wordt het?", "followup": "Hoe zichtbaar maak je dit nu voor nieuwe klanten?", "options": [{"label": "Het blijft vooral binnen ons bedrijf.", "points": 0}, {"label": "We vertellen het als iemand ernaar vraagt.", "points": 1}, {"label": "We laten het geregeld zien in onze marketing.", "points": 2}, {"label": "We maken het een herkenbaar onderdeel van onze merkcommunicatie.", "points": 3}]},
  {"id": "ON-02", "category": "onderscheid", "type": "open", "question": "Een bezoeker krijgt zestig seconden in jouw bedrijf. Naar welke plek neem je 'm als eerste mee?", "followup": "Krijgt iemand die alleen je website of socials ziet ook dat gevoel mee?", "options": [{"label": "Nog nauwelijks.", "points": 0}, {"label": "Een beetje, via foto's of tekst.", "points": 1}, {"label": "Vaak, via concrete verhalen en beelden.", "points": 2}, {"label": "Ja, we laten die eigenheid op meerdere plekken bewust ervaren.", "points": 3}]},
  {"id": "ON-03", "category": "onderscheid", "type": "open", "question": "Je mag nog maar één verhaal vertellen over waarom iemand juist met jullie in zee gaat. Welk verhaal kies je?", "followup": "Hoe specifiek is dat verhaal in jullie huidige communicatie?", "options": [{"label": "We vertellen vooral wat we aanbieden.", "points": 0}, {"label": "We noemen een paar eigenschappen die bij ons passen.", "points": 1}, {"label": "We laten met concrete voorbeelden zien wat ons eigen maakt.", "points": 2}, {"label": "Onze klanten herkennen en bevestigen juist dát verhaal.", "points": 3}]},
  {"id": "ON-04", "category": "onderscheid", "type": "open", "question": "Verzin een vergelijking die jullie werk in één klap begrijpelijk maakt. Het gekkere idee mag ook op tafel.", "followup": "Wanneer heb je zo'n onverwachte creatieve vondst voor het laatst echt gebruikt?", "options": [{"label": "Nog nooit of lang geleden.", "points": 0}, {"label": "We hebben ideeën, maar meestal blijft het daarbij.", "points": 1}, {"label": "We hebben dit het afgelopen jaar een keer ingezet.", "points": 2}, {"label": "We testen en gebruiken zulke eigen vondsten geregeld.", "points": 3}]},
  {"id": "OD-01", "category": "ondernemerschap", "type": "dilemma", "question": "Er is €1.000 experimenteerruimte in je marketingbudget. Je kunt een bewezen campagne opschalen of een nieuwe, onderbouwde invalshoek testen. Waar gaat jouw geld in de praktijk het liefst naartoe?", "options": [{"label": "We gebruiken die ruimte voor de bewezen aanpak.", "points": 0}, {"label": "We zetten een afgebakende test op voor het nieuwe idee.", "points": 3}]},
  {"id": "OD-02", "category": "ondernemerschap", "type": "dilemma", "question": "Je campagne brengt een onverwachte groep geïnteresseerden binnen. Ze passen bij je ambitie, maar staan nog niet in je plan. Wat doe je doorgaans?", "options": [{"label": "We houden het budget bij de al gekozen doelgroepen.", "points": 0}, {"label": "We onderzoeken hun behoefte en reserveren ruimte voor een kleine gerichte test.", "points": 3}]},
  {"id": "OD-03", "category": "ondernemerschap", "type": "dilemma", "question": "Een klant vraagt iets wat je nog nooit hebt verkocht, maar twee collega's zien hoe jullie het kunnen maken. De eerste proef is haalbaar. Hoe zit je meestal in zo'n gesprek?", "options": [{"label": "We verkopen vanuit het assortiment dat we nu hebben.", "points": 0}, {"label": "We onderzoeken samen of we met een proef iets nieuws kunnen verkopen.", "points": 3}]},
  {"id": "OD-04", "category": "ondernemerschap", "type": "dilemma", "question": "Een collega ziet hoe je vijftig handelingen per week kunt besparen met een nieuwe koppeling. Een proef is betaalbaar en omkeerbaar. Welke aanpak herken je?", "options": [{"label": "We houden voorlopig vast aan het proces waarmee iedereen vertrouwd is.", "points": 0}, {"label": "We testen de koppeling op kleine schaal en meten wat die oplevert.", "points": 3}]},
  {"id": "KW-01", "category": "kwetsbaarheid", "type": "open", "question": "Welke vraag van een potentiële klant verdient eindelijk een eerlijk antwoord op je website?", "followup": "Hoe gaan jullie op dit moment om met zulke vragen?", "options": [{"label": "Ze komen zelden aan bod.", "points": 0}, {"label": "We beantwoorden ze in individuele gesprekken.", "points": 1}, {"label": "We delen antwoorden actief in onze communicatie.", "points": 2}, {"label": "We maken ook de lastige antwoorden makkelijk vindbaar en houden ze actueel.", "points": 3}]},
  {"id": "KW-02", "category": "kwetsbaarheid", "type": "open", "question": "Welke fout van het afgelopen jaar verdient stiekem een podium, omdat jullie er iets goeds van geleerd hebben?", "followup": "Wat doen jullie met zulke lessen?", "options": [{"label": "We gaan weer verder met het werk.", "points": 0}, {"label": "We bespreken ze intern.", "points": 1}, {"label": "We veranderen onze aanpak en vertellen het waar relevant.", "points": 2}, {"label": "We delen de les bewust met de mensen die er iets aan hebben en laten zien wat er veranderd is.", "points": 3}]},
  {"id": "KW-03", "category": "kwetsbaarheid", "type": "open", "question": "Een klant geeft je een 7. Welke vraag stel jij om erachter te komen hoe het een 9 kan worden?", "followup": "Hoe vaak zoek je dit soort eerlijke feedback op?", "options": [{"label": "Meestal alleen wanneer iemand zelf iets aangeeft.", "points": 0}, {"label": "Af en toe aan het einde van een opdracht.", "points": 1}, {"label": "Op vaste momenten, en we bespreken de uitkomsten.", "points": 2}, {"label": "We vragen actief door, verbeteren en koppelen terug wat we met de feedback deden.", "points": 3}]},
  {"id": "KW-04", "category": "kwetsbaarheid", "type": "open", "question": "Je nieuwe collega begint morgen. Wat zou jij diegene graag eerlijk vertellen over hoe het er bij jullie écht aan toegaat?", "followup": "Hoe realistisch is het beeld dat toekomstige collega's nu krijgen?", "options": [{"label": "Ze ontdekken het vooral zodra ze beginnen.", "points": 0}, {"label": "We vertellen erover tijdens het sollicitatiegesprek.", "points": 1}, {"label": "We laten het echte werk en onze mensen vooraf zien.", "points": 2}, {"label": "Dat eerlijke beeld loopt door van vacature en gesprek tot de eerste werkdag.", "points": 3}]},
  {"id": "OV-01", "category": "overtuiging", "type": "dilemma", "question": "Een interessante aanvraag past nét niet bij het merk of de klanten waarop je je richt. Je kunt je aanbod aanpassen om de opdracht te winnen. Wat doe je meestal?", "options": [{"label": "We passen het aanbod aan, zodat we ruimte houden voor verschillende klanten.", "points": 0}, {"label": "We houden vast aan onze gekozen doelgroep en helpen de aanvrager waar passend verder.", "points": 3}]},
  {"id": "OV-02", "category": "overtuiging", "type": "dilemma", "question": "Je campagne heeft ruimte voor één boodschap. Een brede boodschap spreekt veel mensen een beetje aan; een heel specifieke boodschap past perfect bij je ideale klanten. Wat kies je meestal?", "options": [{"label": "We houden 'm breed, zodat meerdere doelgroepen zich aangesproken voelen.", "points": 0}, {"label": "We kiezen die specifieke boodschap voor de mensen die het beste bij ons passen.", "points": 3}]},
  {"id": "OV-03", "category": "overtuiging", "type": "dilemma", "question": "Iedereen heeft het over een nieuw marketingkanaal. Jullie doelen en merkplan wijzen vooralsnog naar iets anders. Welke aanpak herken je?", "options": [{"label": "We starten alvast, zodat we op het nieuwe kanaal aanwezig zijn.", "points": 0}, {"label": "We kiezen het kanaal zodra het aantoonbaar bij de strategie past.", "points": 3}]},
  {"id": "OV-04", "category": "overtuiging", "type": "dilemma", "question": "Jullie kunnen op de homepage kiezen tussen een brede belofte en een uitgesproken, bewijsbare belofte die precies bij jullie past. Wat zetten jullie meestal bovenaan?", "options": [{"label": "De brede belofte, zodat verschillende kanten van het bedrijf ruimte krijgen.", "points": 0}, {"label": "De specifieke belofte waarop klanten ons kunnen herkennen en aanspreken.", "points": 3}]},
  {"id": "EW-01", "category": "eigenwijsheid", "type": "meerkeuze", "question": "De volgende campagne komt eraan. Waar begon jullie meest recente campagne-idee?", "options": [{"label": "Bij de aanpak die we al gebruikten.", "points": 0}, {"label": "Bij inspiratie die we hebben aangepast.", "points": 1}, {"label": "Bij een eigen vraag of observatie over onze klanten.", "points": 2}, {"label": "Bij een verrassende eigen vondst die we gericht hebben getoetst.", "points": 3}]},
  {"id": "EW-02", "category": "eigenwijsheid", "type": "meerkeuze", "question": "Iemand aan tafel zegt: ‘Dat doen we hier eigenlijk altijd zo.’ Wat gebeurt er dan meestal?", "options": [{"label": "We gaan door op de bekende manier.", "points": 0}, {"label": "We praten even over alternatieven.", "points": 1}, {"label": "We onderzoeken of een andere aanpak beter bij het doel past.", "points": 2}, {"label": "We maken ruimte om een kansrijk alternatief echt uit te proberen.", "points": 3}]},
  {"id": "EW-03", "category": "eigenwijsheid", "type": "meerkeuze", "question": "Wie krijgt bij jullie de ruimte om een idee op tafel te leggen dat de directeur zelf nooit bedacht zou hebben?", "options": [{"label": "Vooral degenen die de keuzes maken.", "points": 0}, {"label": "Mensen uit het marketingteam of vaste adviseurs.", "points": 1}, {"label": "Iedere collega kan meedenken en een voorstel doen.", "points": 2}, {"label": "Ideeën uit verschillende hoeken krijgen structureel een kans om getest te worden.", "points": 3}]},
  {"id": "EW-04", "category": "eigenwijsheid", "type": "meerkeuze", "question": "Wanneer hebben jullie voor het laatst iets aan de merketing veranderd omdat een klant jullie inzicht liet kantelen?", "options": [{"label": "Daar kan ik geen recent voorbeeld van noemen.", "points": 0}, {"label": "We hebben erover gesproken.", "points": 1}, {"label": "We hebben een concrete aanpassing gedaan.", "points": 2}, {"label": "We zoeken actief zulke inzichten, testen aanpassingen en leren ervan.", "points": 3}]},
  {"id": "DA-01", "category": "daadkracht", "type": "meerkeuze", "question": "Denk eens aan jullie laatste verdomd goeie merketingidee. Waar is dat idee nu?", "options": [{"label": "In iemands hoofd of een notitie.", "points": 0}, {"label": "Het staat op de planning.", "points": 1}, {"label": "We zijn het aan het maken of testen.", "points": 2}, {"label": "Het is uitgevoerd en we weten wat het ons heeft opgeleverd of geleerd.", "points": 3}]},
  {"id": "DA-02", "category": "daadkracht", "type": "meerkeuze", "question": "Je ziet een kans om een klantcontact prettiger of slimmer te maken. Hoe ver komt zo'n idee bij jullie gewoonlijk?", "options": [{"label": "We noteren de kans.", "points": 0}, {"label": "We bespreken 'm met de betrokkenen.", "points": 1}, {"label": "We wijzen iemand aan en proberen een verbetering uit.", "points": 2}, {"label": "We voeren de verbetering door, controleren het effect en stellen bij.", "points": 3}]},
  {"id": "DA-03", "category": "daadkracht", "type": "meerkeuze", "question": "Een creatief idee heeft marketing, verkoop én de mensen op de werkvloer nodig. Hoe krijgen jullie het doorgaans voor elkaar?", "options": [{"label": "Iedere afdeling pakt het op zodra er ruimte is.", "points": 0}, {"label": "Er is overleg, maar het vervolg is vaak nog onduidelijk.", "points": 1}, {"label": "We spreken verantwoordelijkheden en een concreet uitvoeringsmoment af.", "points": 2}, {"label": "We maken het samen, voeren het uit en beoordelen het gezamenlijke resultaat.", "points": 3}]},
  {"id": "DA-04", "category": "daadkracht", "type": "meerkeuze", "question": "Er doet zich een onverwachte, kansrijke gelegenheid voor die bij je merk past. Hoeveel vaart zit er dan in jullie uitvoering?", "options": [{"label": "We laten het idee vaak eerst een tijdje liggen.", "points": 0}, {"label": "We bespreken het bij het volgende geschikte moment.", "points": 1}, {"label": "We beslissen tijdig en plannen de uitvoering concreet.", "points": 2}, {"label": "We schakelen adequaat, organiseren het werk en evalueren wat het oplevert.", "points": 3}]},
  {"id": "ME-01", "category": "merketing", "type": "meerkeuze", "question": "Een klant ziet je advertentie, opent je website, belt en krijgt daarna een offerte. Hoe herkenbaar is jullie verhaal onderweg?", "options": [{"label": "Ieder contactmoment heeft vooral zijn eigen aanpak.", "points": 0}, {"label": "De uitstraling is ongeveer gelijk.", "points": 1}, {"label": "Hetzelfde merkverhaal komt in de belangrijkste momenten terug.", "points": 2}, {"label": "De belofte is herkenbaar in communicatie, sales én hoe we het waarmaken.", "points": 3}]},
  {"id": "ME-02", "category": "merketing", "type": "meerkeuze", "question": "Je vraagt drie willekeurige collega's waarom een klant bij jullie moet zijn. Wat verwacht je te horen?", "options": [{"label": "Waarschijnlijk drie heel verschillende antwoorden.", "points": 0}, {"label": "Ongeveer hetzelfde soort product- of dienstomschrijving.", "points": 1}, {"label": "Een herkenbaar gezamenlijk verhaal, in hun eigen woorden.", "points": 2}, {"label": "Dat verhaal én concrete voorbeelden van hoe zij het waarmaken.", "points": 3}]},
  {"id": "ME-03", "category": "merketing", "type": "meerkeuze", "question": "De marketing zorgt voor nieuwe aanvragen. Wat weten marketing, sales en de mensen die leveren vervolgens van elkaar?", "options": [{"label": "Ze weten vooral wat er in hun eigen werk gebeurt.", "points": 0}, {"label": "Resultaten worden af en toe gedeeld.", "points": 1}, {"label": "We bespreken samen wat de klant nodig heeft en wat er werkt.", "points": 2}, {"label": "We verbinden die inzichten structureel en verbeteren de volledige klantreis.", "points": 3}]},
  {"id": "ME-04", "category": "merketing", "type": "meerkeuze", "question": "Een handige AI-tool of automatisering dient zich aan. Hoe maken jullie daarvan iets dat past bij het merk?", "options": [{"label": "We gebruiken losse tools wanneer het uitkomt.", "points": 0}, {"label": "We proberen uit wat er handig is.", "points": 1}, {"label": "We kiezen toepassingen vanuit doelen en merketingplan.", "points": 2}, {"label": "We integreren passende technologie in het proces en toetsen het effect op onze belofte en klantreis.", "points": 3}]},
];
const DT_INZICHT = {
  eigenheid: {"sterkte": "Je benoemt wat je eigen maakt en laat daar al iets van merken.", "stap": "Kies één bewijsbare eigenschap of klantuitspraak en maak die herkenbaar in je homepage, offertes en team.", "waarde": "Meer herkenning en vertrouwen wanneer klanten of toekomstige medewerkers een keuze maken."},
  onderscheid: {"sterkte": "Je laat concrete eigen vondsten of voorbeelden zien.", "stap": "Maak één foto, video of case van een bijzondere manier van werken die een klant daadwerkelijk helpt.", "waarde": "Een duidelijkere reden om voor jouw bedrijf te kiezen en relevantere aanvragen."},
  ondernemerschap: {"sterkte": "Je maakt ruimte voor onderbouwde commerciële experimenten.", "stap": "Kies één kans, stel een beperkte proef met budget, doel en stop-/leercriterium op.", "waarde": "Nieuwe doelgroepen, verkoopmogelijkheden of tijdwinst ontdekken zonder onbeheerste risico's."},
  kwetsbaarheid: {"sterkte": "Je durft vragen serieus te beantwoorden en te leren van feedback.", "stap": "Beantwoord één lastige, relevante klantvraag eerlijk op de website of in het verkoopgesprek.", "waarde": "Meer vertrouwen en aanvragen of sollicitaties met beter passende verwachtingen."},
  overtuiging: {"sterkte": "Je maakt keuzes die passen bij je merk en de mensen die je wilt bereiken.", "stap": "Schrijf één specifieke, bewijsbare belofte voor je ideale klant en pas die in een uiting toe.", "waarde": "Betere herkenning bij mensen die echt bij je passen en kans op beter passende leads."},
  eigenwijsheid: {"sterkte": "Je geeft andere ideeën of nieuwe inzichten ruimte.", "stap": "Nodig iemand uit het team of een klant uit om een bestaande campagne of aanname ter discussie te stellen. Test één concrete vondst.", "waarde": "Fris creatief materiaal en uitingen die beter aansluiten op echte klantbehoeften."},
  daadkracht: {"sterkte": "Je vertaalt ideeën al naar acties en leert van uitvoering.", "stap": "Kies één kansrijk idee, wijs een verantwoordelijke aan, bepaal de eerstvolgende leverdatum en meetpunt.", "waarde": "Minder ideeën die blijven liggen en sneller leren welke uitvoering werkt."},
  merketing: {"sterkte": "Je verbindt het merk aan gedrag, marketing en andere contactmomenten.", "stap": "Leg advertentie, website, telefoon/offerte en dienstverlening naast elkaar. Kies één overgang waar je dezelfde belofte duidelijker laat terugkomen.", "waarde": "Meer samenhang in de klantreis, kans op vertrouwen en betere conversie."},
};
// Trekking en telling. Grenzen per trede: thresholds.
const DurfScore = (() => {
  var CONFIG = {
    /* ondergrens per trede 1 t/m 6, op een totaal van 24. Hier kalibreren. */
    thresholds: [0, 4, 8, 12, 16, 20],
    cardsPerRound: 8,
    minScored: 6,
    categories: ['eigenheid', 'onderscheid', 'ondernemerschap', 'kwetsbaarheid',
      'overtuiging', 'eigenwijsheid', 'daadkracht', 'merketing']
  };

  function shuffle(list, rng) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rng() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* 32 kaart-id's: eerst één per categorie (gehusseld), daarna de overige 24. */
  function buildDeck(cards, rng) {
    rng = rng || Math.random;
    var picked = CONFIG.categories.map(function (cat) {
      var pool = cards.filter(function (c) { return c.category === cat; });
      return pool[Math.floor(rng() * pool.length)].id;
    });
    var rest = cards.map(function (c) { return c.id; })
      .filter(function (id) { return picked.indexOf(id) === -1; });
    return shuffle(picked, rng).concat(shuffle(rest, rng));
  }

  /* answers: [{id, option}] ; option is de index, null = overgeslagen */
  function validAnswers(answers, cards) {
    var seen = {}, out = [];
    (Array.isArray(answers) ? answers : []).forEach(function (a) {
      if (!a || typeof a.id !== 'string' || seen[a.id]) return;
      var card = cards.filter(function (c) { return c.id === a.id; })[0];
      if (!card || !Number.isInteger(a.option) || a.option < 0 || a.option >= card.options.length) return;
      seen[a.id] = true;
      var o = card.options[a.option];
      out.push({ id: card.id, category: card.category, question: card.question,
        followup: card.followup || null, label: o.label, points: o.points });
    });
    return out.slice(0, CONFIG.cardsPerRound);
  }

  function levelFor(score) {
    var level = 1;
    for (var i = 0; i < CONFIG.thresholds.length; i++) {
      if (score >= CONFIG.thresholds[i]) level = i + 1;
    }
    return level;
  }

  function scoreRound(answers, cards) {
    var list = validAnswers(answers, cards);
    var n = list.length;
    var points = list.reduce(function (s, a) { return s + a.points; }, 0);
    if (n < CONFIG.minScored) {
      return { n: n, points: points, score: null, level: null, indicative: false, answers: list };
    }
    var score = n === CONFIG.cardsPerRound ? points : Math.round(points / (n * 3) * 24);
    return { n: n, points: points, score: score, level: levelFor(score),
      indicative: n < CONFIG.cardsPerRound, answers: list };
  }

  var WORDS = ['', 'Eén', 'Twee', 'Drie', 'Vier', 'Vijf'];

  function compare(self, level) {
    if (!level || !(self >= 1 && self <= 6)) return null;
    var d = self - level;
    if (d > 0) {
      return { d: d,
        title: WORDS[d] + (d === 1 ? ' trede' : ' treden') + ' vol kansen.',
        line: 'Je dacht trede ' + self + '. Je antwoorden wijzen op trede ' + level + '.',
        extra: 'Aan ambitie ontbreekt het je duidelijk niet. Tijd om de buitenwereld daar nog meer van te laten merken.' };
    }
    if (d < 0) {
      return { d: d, title: 'Daar zit meer lef in dan je dacht.',
        line: 'Je dacht trede ' + self + '. Je antwoorden wijzen op trede ' + level + ': ' +
          ['', 'één', 'twee', 'drie', 'vier', 'vijf'][-d] + (d === -1 ? ' trede' : ' treden') + ' hoger.',
        extra: '' };
    }
    return { d: 0, title: 'Potdomme, goed ingeschat.',
      line: 'Jij dacht trede ' + self + ' en je antwoorden zeggen hetzelfde.', extra: '' };
  }

  function lower(s) { return s.charAt(0).toLowerCase() + s.slice(1); }

  /* Drie vaste inzichten op basis van gekozen antwoorden. */
  function insights(result, table) {
    var list = result.answers.slice().sort(function (a, b) {
      return CONFIG.categories.indexOf(a.category) - CONFIG.categories.indexOf(b.category);
    });
    if (!list.length) return { blocks: [], note: '' };
    var best = list[0];
    list.forEach(function (a) { if (a.points > best.points) best = a; });

    if (result.score === null) {
      return { note: '', blocks: [{
        title: best.points >= 2 ? 'Hier toon je al lef' : 'Hier kun je beginnen',
        text: best.points >= 2 ? table[best.category].sterkte : table[best.category].stap,
        basis: best }] };
    }

    var weak = null;
    list.forEach(function (a) {
      if (a.category !== best.category && (!weak || a.points < weak.points)) weak = a;
    });
    var all3 = list.every(function (a) { return a.points === 3; });
    var allHigh = list.every(function (a) { return a.points >= 2; });
    var blocks = [{
      title: best.points >= 2 ? 'Hier toon je al lef' : 'Hier kun je beginnen',
      text: best.points >= 2 ? table[best.category].sterkte : table[best.category].stap,
      basis: best
    }];
    if (weak) {
      blocks.push({ title: allHigh ? 'Hier kun je verder bouwen' : 'Hier ligt nog een kans',
        text: (all3 ? 'Probeer dit eens als experiment. ' : '') + table[weak.category].stap,
        basis: weak });
      blocks.push({ title: 'Wat kan dat je opleveren?',
        text: 'Mogelijk levert die stap dit op: ' + lower(table[weak.category].waarde),
        basis: weak });
    }
    var note = weak && weak.points === best.points
      ? 'Je onderwerpen komen vergelijkbaar uit. Zie deze twee als voorbeelden, niet als rangorde.' : '';
    return { blocks: blocks, note: note };
  }

  var api = { CONFIG: CONFIG, buildDeck: buildDeck, validAnswers: validAnswers,
    levelFor: levelFor, scoreRound: scoreRound, compare: compare, insights: insights };
  return api;
})();
const DT_LOGO = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 365.05 119.81" aria-hidden="true" focusable="false"><path fill="#eeeae1" d="M353.6,64.88c-1.7-.45-3.42-.68-5.1-.68-3.32,0-6.46.92-9.08,2.6V26.93c0-2.58-1.04-5.06-2.89-6.87-1.8-1.76-4.21-2.74-6.72-2.74-.07,0-.14,0-.21,0l-8.55.19c-2.09.05-4.02.76-5.59,1.94-4.26-1.83-9.61-3.03-16.29-3.03-.28,0-.56,0-.85,0-12.98.19-23.99,6.64-30.56,16.69-5.88-10.09-16.73-16.58-29.34-16.58-.65,0-1.3.02-1.95.05-.63-.03-1.26-.05-1.89-.05-7.81,0-15.2,2.39-21.38,6.8-1.15-2.85-4.09-6.31-11.6-6.31-2.86,0-6.16.35-9.06.96-1.68.35-3.2.78-4.57,1.3-1.62-1.24-3.64-1.97-5.81-1.97,0,0-8.31-.02-8.31-.02-2.54,0-4.98,1.01-6.78,2.81-1.81,1.8-2.82,4.25-2.82,6.8v2.75c-6.59-8.35-16.36-12.81-29.05-13.25-.47-.02-.94-.02-1.41-.02-9.19,0-17.58,3.12-24.06,8.51-.38-1.8-1.27-3.48-2.59-4.81-1.8-1.81-4.25-2.83-6.81-2.83h-5.81s-.05-7.4-.05-7.4c-.04-4.83-3.64-8.88-8.43-9.46-2.11-.26-4.12-.39-6.14-.39s-4.04.13-6.14.39c-4.78.59-8.38,4.63-8.42,9.44l-.07,7.11-1-.03c-.09,0-.18,0-.27,0-2.49,0-4.88.97-6.67,2.7-.71.69-1.3,1.47-1.76,2.32-7.28-4.77-15.31-5.42-20.97-5.46h-.38c-6.08,0-15.08.74-23.13,7.15C4.98,28.48,1.25,35.99,1.1,43.7c-.1,5.18,1.36,10,4.18,14.02-.87.44-1.68,1.01-2.39,1.7-1.85,1.81-2.89,4.28-2.89,6.87v4.45c0,.8.1,1.6.3,2.38,2.6,10.18,9.86,17.92,19.9,21.26,5.09,1.69,10.57,2.58,15.86,2.58h0c11.03,0,20.68-3.8,27.16-10.7,1.39-1.48,2.55-3.06,3.5-4.74,3.01,8.6,10.83,14.46,20.45,14.51,0,0,14.2.07,14.22.07,4.49,0,8.26-3.09,9.31-7.27.24.18.47.36.72.54,6.9,4.91,15.34,7.62,23.77,7.62,7.39,0,14.56-2.03,20.75-5.86,3.22-1.99,5.99-4.49,8.3-7.42v2.88c0,2.57,1.03,5.03,2.85,6.83,1.8,1.78,4.23,2.78,6.75,2.78.04,0,9.69-.11,9.69-.11,5.25-.06,9.49-4.33,9.5-9.59l.06-31.45.97-5.39c.33-1.41,1.33-3.6,4.25-3.74-.79,3.41-1.16,6.95-1.04,10.52.31,9.29,1.77,20,10.25,28.96,7.01,7.41,17.07,11.49,28.32,11.49,2.19,0,4.42-.16,6.61-.47,11.03-1.58,19.96-7.48,25.15-16.05.48.72.99,1.43,1.54,2.13.23.29.48.57.74.84l5.11,5.1c.29.29.61.57.94.82,6.51,4.99,14.56,7.63,23.29,7.63,3.13,0,6.31-.35,9.46-1.03.65-.14,1.27-.3,1.89-.48l.02,14.81c0,5.3,4.31,9.59,9.6,9.59h9.59c5.3,0,9.6-4.3,9.6-9.6v-15.82c2.59,1.63,5.72,2.56,9.16,2.56h0c.5,0,1-.02,1.49-.06,7.89-.65,14.15-6.57,14.89-14.08.84-8.57-3.83-15.94-11.35-17.93Z"/><g fill="#111"><path d="M319.85,35.14c-4.79-7.16-13.08-9.25-21.61-9.13-16.17.24-27.54,13.38-27.58,29.5-.02,7.44,1.06,15.04,5.8,21.03l5.11,5.1c7.04,5.4,16.19,6.72,24.86,4.84,5.61-1.22,9.57-4.75,13.5-9.02l.05,32.73h9.59V26.91s-8.54.19-8.54.19l-1.18,8.05ZM310.34,75.75c-7.42,4.35-17.18,3.35-23.34-2.67-5.13-5.02-6.36-11.99-6.04-18.88.45-9.63,6.98-18.1,16.45-19.14,9.31-1.01,17.24,2.98,20.68,11.56,4.14,10.31,1.77,23.54-7.76,29.12Z"/><path d="M134.64,25.98c-12.95-.45-24.27,7.25-27.61,19.86-3.41,12.88-1.15,27.94,9.74,35.69,10.03,7.14,23.48,7.87,33.9,1.42,6.13-3.79,9.5-9.72,10.93-16.63l-10.25.1c-1.23,5.61-4.83,8.96-9.7,10.74-6.4,2.34-13.99,1.44-19.27-3.11-4.45-3.84-6.39-9.6-6.3-15.38l46.55-.11c.6-8.29-1.18-16.62-6.05-22.86-5.48-7.03-13.38-9.42-21.94-9.72ZM116.6,50.4c.98-8.28,7.14-14.42,15.31-15.5,1.87-.25,3.61-.85,5.45.1,7.91.75,13.87,6.67,14.59,15.3l-35.35.11Z"/><path d="M188.25,29.9l-4.86,4.63-1.47-7.62-8.29-.02v59.7s9.59-.11,9.59-.11l.06-32.29,1.15-6.43c1.65-7.62,8.18-12.36,16.12-11.31.85.11,3.34.15,3.51-.83.48-2.8.4-5.91.06-8.54-.13-.96-12.36-.51-15.86,2.82Z"/><path d="M350.92,74.15c-2.92-.77-5.59-.29-7.31,1.28-1.8,1.63-2.26,4.03-1.86,6.85.51,3.59,3.93,5.29,7.31,5.02,3.05-.25,5.82-2.45,6.11-5.44.31-3.14-.75-6.78-4.24-7.7Z"/><path d="M244.35,76.26c-7.9,4.08-17.82,2.43-23.36-5.41-5.72-8.09-5.47-19.17-.78-27.37,3.44-6,9.47-8.51,16.03-8.54,7.85-.04,14.52,4.63,15.71,12.75l10.5.13c-1.46-13.33-12.77-22.58-26.17-21.61-17.28-1.13-30.19,13.04-29.62,29.92.28,8.44,1.51,16.21,7.63,22.69,6.7,7.08,16.85,9.5,26.6,8.11,11.45-1.64,20.19-9.72,21.61-21.28l-10.51.2c-1.2,4.53-3.53,8.29-7.63,10.41Z"/><path d="M20.38,44.09c-.18-1.81.52-4.65,2.31-6.03,5.85-4.52,14.8-5.03,20.87-.93,2.87,1.94,4.37,4.7,5.16,7.94,3.21.4,6.27.35,9.77,0,.32-5.49-2.39-10.2-6.45-13.65-4.99-4.23-11.26-5.32-17.74-5.35-6.46-.04-12.36.98-17.47,5.06-7.26,5.78-8.99,17.23-1.62,23.59,5.12,4.43,12.34,4.98,18.78,6.08,6.69,1.15,14.49.42,16.07,7.45.6,2.67-.43,5.69-3.28,7.5-6.78,4.31-16.42,3.98-23.08-.69-2.85-2-3.9-5.27-4.39-8.55l-9.93-.24v4.45c1.77,6.91,6.51,12.16,13.62,14.52,11.16,3.7,25.06,2.88,33-5.58,3.09-3.29,4.12-7.07,3.98-11.51-.73-23.22-38.32-11.13-39.59-24.07Z"/><path d="M84.72,71.36l.08-35.6,15.26-.06.05-8.87h-15.34s-.12-16.93-.12-16.93c-3.41-.42-6.54-.42-9.94,0l-.16,16.89-10.78-.3-.06,9.24,10.81.04.23,37.8c.04,7.28,5.01,12.81,12.24,12.85l14.17.07.18-8.83c-9.09.09-16.64,1.18-16.62-6.31Z"/></g></svg>';
const DT_TREDEN = [
  ["Lekker van start.", "Mooi, het begin is er. Tijd om meer van je eigen smoel te laten zien. Er zit ongetwijfeld iets in jouw bedrijf waar mensen graag meer van zien."],
  ["Voorzichtig eigenwijs.", "Er begint wat te borrelen. Geef die eigenheid vaker een podium. Wat bij je past, mag best wat harder naar buiten."],
  ["Hé, waar ken ik jou van?", "Je laat al op meerdere plekken iets van jezelf zien. De volgende kans: zorgen dat mensen ook precies weten waarom ze bij jóú moeten zijn."],
  ["Kleur bekennen.", "Je begint duidelijke keuzes te maken. Laat die nog vaker terugkomen in je marketing, verkoop en de rest van je organisatie."],
  ["Berekende brutaliteit.", "Je zoekt de grenzen bewust op en hebt een reden om dat te doen. Welke kans kun je nu pakken die ook over een jaar nog iets oplevert?"],
  ["Durf in je donder.", "Potdomme, er zit lef in jouw antwoorden. Blijf toetsen of dat lef ook het gewenste effect heeft. Want er valt altijd nog iets moois te bedenken."],
];
const DT_BEWAAR = "stercq-durf";
const DT_RIGHT = "M4 12h15M12.5 5.5 19 12l-6.5 6.5";
const DT_AANTAL = DurfScore.CONFIG.cardsPerRound;
let dt = null;

const dtMaak = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const dtKnop = (cls, text, onClick) => {
  const b = dtMaak("button", cls, text);
  b.type = "button";
  if (onClick) b.addEventListener("click", onClick);
  return b;
};
// Stickers uit de eigen bibliotheek van de site. Niet gevonden = gewoon geen sticker
const dtPlak = (cls, zoek) => {
  const src = zoek === "remi" ? document.querySelector("[data-durf-rail] > img")?.currentSrc : getStickerSources().find((x) => x.src?.includes(zoek))?.src;
  if (!src) return null;
  const i = dtMaak("img", `dt_sticker ${cls}`);
  i.alt = "";
  i.draggable = false;
  i.src = src;
  return i;
};
const dtPijl = () => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${DT_RIGHT}" fill="none" stroke="currentColor" stroke-width="2"/></svg>`;
const dtSmall = () => window.innerWidth < 768;
const dtMidden = (el) => { const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, w: b.width }; };
const dtTl = (vars = {}) => { const tl = gsap.timeline(vars); dt.tls.add(tl); return tl; };

// Contactknop in de stijl van de site
function dtContact(tpl, label) {
  const b = bfCloseButton(tpl), a = document.createElement("a");
  [...b.attributes].forEach((x) => { if (x.name !== "type" && x.name !== "aria-label") a.setAttribute(x.name, x.value); });
  a.append(...b.childNodes);
  a.classList.remove("bf_close");
  a.classList.add("dt_contact");
  a.href = "/contact";
  a.querySelectorAll(".button-052__text").forEach((t) => { t.textContent = label; });
  a.querySelectorAll(".button-052__icon").forEach((i) => { i.innerHTML = dtPijl(); });
  return a;
}

// De tweede knop van de site (met rand), maar dan op paars: voor iets doen in het spel in plaats van een link
function dtActie(tpl, label, onClick, vol) {
  const b = bfCloseButton(tpl);
  b.classList.remove("bf_close");
  b.classList.add("dt_contact");
  b.classList.toggle("is--rand", !vol);
  b.removeAttribute("aria-label");
  b.querySelectorAll(".button-052__text").forEach((t) => { t.textContent = label; });
  b.querySelectorAll(".button-052__icon").forEach((i) => { i.innerHTML = dtPijl(); });
  b.addEventListener("click", onClick);
  return b;
}

// Achterkant van een kaart
function dtRug(cls) {
  const e = dtMaak("div", `dt_rug ${cls || ""}`);
  e.setAttribute("aria-hidden", "true");
  e.innerHTML = DT_LOGO;
  return e;
}

// De zes treden naast elkaar: bij het begin kies je er een, bij de uitslag lopen ze op tot jouw trede
function dtRij(tag) {
  const rij = dtMaak("div", "dt_rij");
  DT_TREDEN.forEach(([naam], i) => {
    const k = tag === "button" ? dtKnop("dt_trede") : dtMaak("div", "dt_trede");
    k.append(dtMaak("b", "", i + 1), dtMaak("span", "", naam));
    rij.append(k);
  });
  return rij;
}

// Het spel staat één keer op de body, buiten Barba
function dtScene() {
  if (dt) return dt;
  const el = dtMaak("div", "dt");
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-label", "De durf-test");
  el.innerHTML = '<div class="dt_start"><h2 class="dt_titel" tabindex="-1"><span>Hoe hoog durf jij?</span></h2><p class="dt_sub">Kies de trede waarop jouw merk nu staat. Straks zie je of je antwoorden hetzelfde verhaal vertellen.</p></div>'
    + '<div class="dt_spel" data-lenis-prevent></div><div class="dt_uitslag" data-lenis-prevent></div><div class="dt_ring" aria-hidden="true"></div>'
    + '<div class="dt_kop"><span aria-hidden="true">Durf-test</span></div><div class="dt_live" aria-live="polite"></div>';
  document.body.appendChild(el);
  const q = (s) => el.querySelector(s);
  const s = dt = {
    el, tpl: bfButtonTemplate(), start: q(".dt_start"), titel: q(".dt_titel"), sub: q(".dt_sub"), spel: q(".dt_spel"), uitslag: q(".dt_uitslag"), ring: q(".dt_ring"), kop: q(".dt_kop"), live: q(".dt_live"),
    sluit: dtKnop("dt_link", "Sluiten", () => dtClose()), rij: dtRij("button"), open: false, pagina: null, fase: "dicht", drags: [], plak: [], tls: new Set(),
  };
  s.kop.append(s.sluit);
  s.start.append(s.rij);
  s.rij.setAttribute("role", "group");
  s.rij.setAttribute("aria-label", "Op welke trede staat jouw merk volgens jou?");
  s.treden = [...s.rij.children];
  s.treden.forEach((k, i) => {
    k.setAttribute("aria-label", `Trede ${i + 1}: ${DT_TREDEN[i][0]}`);
    k.addEventListener("click", () => dtKies(i));
  });
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); dtClose(); return; }
    if (e.repeat && e.key === "Enter" && e.target.tagName !== "TEXTAREA") { e.preventDefault(); return; }
    if (e.key !== "Tab") return;
    const vak = s.fase === "kiezen" ? s.start : s.fase === "uitslag" ? s.uitslag : s.spel;
    const f = [...vak.querySelectorAll("a, button, input, textarea, summary"), s.sluit].filter((x) => !x.disabled && x.offsetParent !== null);
    const i = f.indexOf(document.activeElement);
    // Vanaf de tekst met focus (vraag, titel) loopt de browser zelf goed
    if (i < 0 && !e.shiftKey && vak.contains(document.activeElement)) return;
    e.preventDefault();
    f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus();
  });
  el.addEventListener("wheel", (e) => { if (!e.target.closest(".dt_uitslag, .dt_spel")) e.preventDefault(); }, { passive: false });
  // De kaart kantelt een klein beetje mee met de muis
  if (window.matchMedia("(hover: hover) and (pointer: fine)").matches && !reducedMotion) {
    el.addEventListener("pointermove", (e) => {
      if (s.fase !== "vraag" || !s.kantel) return;
      s.kantel.y((e.clientX / window.innerWidth - 0.5) * 7);
      s.kantel.x((e.clientY / window.innerHeight - 0.5) * -5);
    });
  }
  window.addEventListener("resize", () => { if (s.open && s.kaart) dtPas(s.kaart); if (s.open && s.fase === "uitslag") dtTitelPas(); });
  return s;
}

// De vraag zo groot als de kaart toelaat
function dtPas({ voor, tekst, veld }) {
  tekst.style.fontSize = "";
  // Van de bovenkant van de vraag tot de rand of het invulveld
  const ruimte = voor.clientHeight - parseFloat(getComputedStyle(voor).paddingBottom) - tekst.offsetTop - (veld ? veld.offsetHeight + 20 : 0);
  let maat = parseFloat(getComputedStyle(tekst).fontSize);
  while ((tekst.offsetHeight > ruimte || tekst.scrollWidth > tekst.clientWidth) && maat > 14) { maat -= 0.5; tekst.style.fontSize = `${maat}px`; }
}

// De uitslag scrolt in zijn eigen vak, met dezelfde soepele scroll als de pagina's
function dtSoepel(aan) {
  const s = dt;
  if (s.lenis) { gsap.ticker.remove(s.lenisRaf); s.lenis.destroy(); s.lenis = null; }
  if (!aan || !lenis) return;
  s.lenis = new Lenis({ wrapper: s.uitslag, content: s.uitslag, lerp: lenis.options.lerp, smoothWheel: true, syncTouch: false });
  s.lenisRaf = (time) => s.lenis?.raf(time * 1000);
  gsap.ticker.add(s.lenisRaf);
}

// De naam van je trede op één regel (op de telefoon mag hij breken)
function dtTitelPas() {
  const h = dt.uitslag.querySelector(".dt_titel");
  if (!h) return;
  h.style.fontSize = "";
  let maat = parseFloat(getComputedStyle(h).fontSize);
  while (h.firstChild.offsetWidth > h.parentElement.clientWidth && maat > 32) { maat -= 2; h.style.fontSize = `${maat}px`; }
}

function dtNieuweKaart(n) {
  const kaart = DT_KAARTEN.find((k) => k.id === dt.deck[n - 1]);
  const el = dtMaak("div", "dt_kaart"), tilt = dtMaak("div", "dt_tilt"), flip = dtMaak("div", "dt_flip"), voor = dtMaak("div", "dt_voor"), kop = dtMaak("h3", "dt_thema"), tekst = dtMaak("p", "dt_vraag", kaart.question), tel = dtMaak("span", "dt_tel", n);
  tel.setAttribute("aria-hidden", "true");
  tekst.id = "dt-vraag";
  tekst.tabIndex = -1;
  kop.append(tel, dtMaak("span", "", kaart.category));
  voor.append(kop, tekst);
  let veld = null;
  if (kaart.type === "open") {
    veld = dtMaak("textarea", "dt_schrijf");
    veld.rows = 2;
    veld.maxLength = 300;
    veld.placeholder = "Schrijf het erop. Leeg laten mag.";
    veld.setAttribute("aria-label", "Jouw antwoord. Leeg laten mag, het telt niet mee.");
    veld.autocomplete = "off";
    voor.append(veld);
  }
  flip.append(voor, dtRug("is--achter"));
  tilt.append(flip);
  el.append(tilt);
  return { data: kaart, el, tilt, flip, voor, tekst, veld };
}

// De antwoorden als rustige lijst
function dtKeuze(k, n) {
  const s = dt, d = k.data, delen = [];
  s.keuze.textContent = "";
  s.keuze.setAttribute("aria-labelledby", d.followup ? "dt-vervolg" : "dt-vraag");
  if (d.followup) { const f = dtMaak("p", "dt_vervolg", d.followup); f.id = "dt-vervolg"; delen.push(f); }
  k.opties = d.options.map((o, i) => {
    const b = dtKnop("dt_optie", null, () => dtAntwoord(i));
    b.append(dtMaak("span", "", o.label));
    b.insertAdjacentHTML("beforeend", dtPijl());
    delen.push(b);
    return b;
  });
  const voet = dtMaak("div", "dt_voet");
  k.over = dtKnop("dt_link", "Sla over", () => dtAntwoord(null));
  k.over.setAttribute("aria-label", "Sla deze kaart over");
  voet.append(dtMaak("span", "", `${n} van ${DT_AANTAL}`), k.over);
  delen.push(voet);
  s.keuze.append(...delen);
  k.delen = delen;
}

// Onder de bovenste kaart zie je de rest van de stapel, steeds een laagje minder
function dtStapel(over) {
  const s = dt;
  s.randen.forEach((r, i) => gsap.to(r, { autoAlpha: i < over ? 1 : 0, x: 0, y: 0, duration: reducedMotion ? 0 : 0.4 }));
}

function dtKies(i) {
  const s = dt;
  if (s.fase !== "kiezen") return;
  s.fase = "beweegt";
  s.zelf = i + 1;
  s.live.textContent = `Jij denkt trede ${i + 1}. Je krijgt acht kaarten.`;
  s.spel.innerHTML = '<div class="dt_slot"><div class="dt_rand"></div><div class="dt_rand"></div><div class="dt_rand"></div></div><div class="dt_keuze" role="group"></div>';
  s.slot = s.spel.firstElementChild;
  s.keuze = s.spel.lastElementChild;
  s.randen = [...s.slot.children];
  s.el.classList.add("is--spel");
  if (reducedMotion) { s.start.style.display = "none"; return dtTrek(); }
  const k = s.treden[i], van = dtMidden(k), naar = dtMidden(s.slot), tl = dtTl();
  k.classList.add("is--aan");
  gsap.set(s.randen, { autoAlpha: 0, x: (j) => -14 * (j + 1), y: (j) => -14 * (j + 1) });
  // De rest zakt weg; jouw kaart gaat naar de plek van de stapel en draait daar om tot de eerste vraag
  tl.to(s.treden.filter((x) => x !== k), { y: 60, autoAlpha: 0, duration: 0.45, ease: "power2.in", stagger: { each: 0.03, from: i } }, 0.12);
  tl.to([s.titel, s.sub], { y: -24, autoAlpha: 0, duration: 0.4, ease: "power2.in" }, 0.12);
  tl.to(k, { x: naar.x - van.x, y: naar.y - van.y, scale: naar.w / van.w, duration: 0.85, ease: "power3.inOut" }, 0.35);
  tl.to(k, { rotationY: 90, transformPerspective: 5000, duration: 0.35, ease: "power2.in" }, 0.85);
  tl.call(() => { s.start.style.display = "none"; dtTrek(null, true); }, null, 1.2);
}

// Een nieuwe kaart draait om. oud = de vorige kaart, die van de stapel schuift
function dtTrek(oud, eerste) {
  const s = dt, n = ++s.beurt, k = dtNieuweKaart(n);
  s.fase = "beweegt";
  s.kaart = k;
  if (oud) oud.el.before(k.el); else s.slot.append(k.el);
  dtPas(k);
  const klaar = () => {
    s.fase = "vraag";
    s.spel.style.overflowY = s.spel.scrollHeight > s.spel.clientHeight + 4 ? "auto" : "hidden";
    s.live.textContent = `Kaart ${n} van ${DT_AANTAL}.`;
    k.tekst.focus({ preventScroll: true });
    dtSleep(k);
  };
  s.spel.style.overflowY = "hidden";
  if (reducedMotion) { oud?.el.remove(); dtKeuze(k, n); s.spel.scrollTop = 0; dtStapel(Math.min(3, DT_AANTAL - n)); return klaar(); }
  s.kantel = null;
  const tl = dtTl(), t = oud ? 0.38 : 0;
  gsap.set(k.flip, { rotationY: eerste ? -90 : 180 });
  if (oud) {
    const weg = s.slot.getBoundingClientRect();
    tl.to(oud.el, { x: oud.kant * (oud.kant < 0 ? weg.right + 60 : window.innerWidth - weg.left + 60), y: "-=30", rotation: `+=${oud.kant * 9}`, duration: 0.62, ease: "power2.in" }, 0);
    tl.call(() => oud.el.remove(), null, 0.64);
    tl.to(s.spel, { scrollTop: 0, duration: 0.3 }, 0);
  }
  tl.call(() => dtStapel(Math.min(3, DT_AANTAL - n)), null, t + 0.15);
  // Even optillen, omdraaien, neerleggen
  tl.to(k.flip, { rotationY: 0, duration: eerste ? 0.5 : 0.85, ease: eerste ? "power3.out" : "power3.inOut" }, t);
  if (!eerste) tl.to(k.el, { keyframes: [{ y: -22, scale: 1.03, duration: 0.42, ease: "power2.out" }, { y: 0, scale: 1, duration: 0.5, ease: "power2.inOut" }] }, t);
  tl.call(() => {
    dtKeuze(k, n);
    gsap.fromTo(k.delen, { y: 22, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.6, ease: "power3.out", stagger: 0.055 });
  }, null, t + (eerste ? 0.2 : 0.5));
  tl.call(() => {
    s.kantel = { x: gsap.quickTo(k.tilt, "rotationX", { duration: 0.9, ease: "power3" }), y: gsap.quickTo(k.tilt, "rotationY", { duration: 0.9, ease: "power3" }) };
    klaar();
  }, null, t + (eerste ? 0.65 : 0.95));
}

// De kaart mag je ook van de stapel gooien: dat is overslaan
function dtSleep(k) {
  if (reducedMotion) return;
  const s = dt;
  loadDraggable().then((D) => {
    if (!s.open || s.kaart !== k || s.fase !== "vraag") return;
    s.drags.push(...D.create(k.el, {
      type: "x", zIndexBoost: false, allowNativeTouchScrolling: true, minimumMovement: 8,
      onDrag() { gsap.set(k.el, { rotation: this.x * 0.02 }); },
      onRelease() {
        if (s.fase !== "vraag") return;
        if (Math.abs(this.x) > Math.min(200, window.innerWidth * 0.32)) return dtAntwoord(null, Math.sign(this.x));
        gsap.to(k.el, { x: 0, rotation: 0, duration: 0.6, ease: "power3.out" });
      },
    }));
  }).catch(() => {});
}

// i = gekozen antwoord, null = overgeslagen
function dtAntwoord(i, kant = -1) {
  const s = dt, k = s.kaart;
  if (s.fase !== "vraag") return;
  s.fase = "beweegt";
  s.drags.splice(0).forEach((d) => d.kill());
  if (i !== null) s.antwoorden.push({ id: k.data.id, option: i });
  [...k.opties, k.over, k.veld].forEach((b) => { if (b) b.disabled = true; });
  k.kant = kant;
  const verder = () => { if (s.beurt < DT_AANTAL) dtTrek(k); else dtUitslag(k); };
  if (reducedMotion) return verder();
  s.kantel?.x(0);
  s.kantel?.y(0);
  const tl = dtTl(), kies = i === null ? null : k.opties[i];
  if (kies) {
    kies.classList.add("is--gekozen");
    tl.to(k.delen.filter((e) => e !== kies), { autoAlpha: 0, duration: 0.3, ease: "power1.out" }, 0);
    tl.to(kies, { autoAlpha: 0, x: 24, duration: 0.3, ease: "power2.in" }, 0.5);
  } else tl.to(k.delen, { autoAlpha: 0, duration: 0.25 }, 0);
  tl.call(verder, null, kies ? 0.6 : 0.12);
}

// ---- Je uitslag naar Remi sturen (vrijwillig) ----
// Het formulier "Durf-test uitslag" staat onzichtbaar op de pagina en verhuist naar de uitslag; bij het sluiten gaat het
// terug. Zo verstuurt Webflow het zelf, net als het bordspelformulier. Alleen trede, eigen inschatting en score gaan mee.
function dtStuur(r) {
  const s = dt, wrap = document.querySelector("[data-durf-uitslag]"), form = wrap?.querySelector("form");
  if (!form) return null;
  const blok = dtMaak("section", "dt_stuur"), tekst = dtMaak("div", "dt_stuur_tekst"), done = wrap.querySelector(".w-form-done"), fail = wrap.querySelector(".w-form-fail");
  const naam = (n) => `${n}: ${DT_TREDEN[n - 1][0].replace(/\.$/, "")}`;
  const vul = (id, v) => { const veld = form.querySelector(`#durf-${id}-veld`); if (veld) veld.value = v; };
  vul("trede", naam(r.level));
  vul("zelf", naam(s.zelf));
  vul("score", `${r.score} van 24${r.indicative ? ` (indicatief, ${r.n} van de 8 kaarten beantwoord)` : ""}`);
  [["naam", "Je naam"], ["email", "Je e-mailadres"]].forEach(([id, t]) => { const veld = form.querySelector(`#durf-${id}-veld`); if (veld) veld.placeholder = t; });
  const label = "Stuur mijn uitslag", knop = dtActie(s.tpl, label, () => {}, true);
  const zet = (t) => knop.querySelectorAll(".button-052__text").forEach((e) => { e.textContent = t; });
  knop.setAttribute("data-submit", "");
  (form.querySelector("[data-durf-velden]") || form.lastElementChild).before(knop);
  // Na een vorige keer versturen staat het bedankje er nog
  form.style.display = "";
  [done, fail].forEach((e) => { if (e) e.style.display = "none"; });
  // De paginawissel van de site verbergt veldgroepen tot ze in beeld komen; hier staan ze er gewoon
  form.querySelectorAll("[data-validate]").forEach((g) => { gsap.killTweensOf(g); gsap.set(g, { clearProps: "all" }); g.removeAttribute("data-tr"); g.classList.remove("is--error", "is--success"); g._touched = false; });
  const spam = [], stop = () => { spam.splice(0).forEach((fn) => fn()); form._turnstileToken = null; };
  let bezig = false;
  ownTurnstile(form, spam, { lazy: true });
  form._onValidSubmit = () => {
    if (bezig) return false;
    if (form._ownTurnstile && !form._turnstileToken) { showFormNote(form, "Een tel nog, de spamcheck loopt. Probeer het zo nog eens."); return false; }
    bezig = true;
    if (fail) fail.style.display = "none";
    zet("Even geduld");
    return true;
  };
  form._onInvalidSubmit = () => showFormNote(form, "Vul je naam en een geldig e-mailadres in.");
  // Mislukt: de knop weer aan, met een verse spamcheck (die geldt maar voor één keer)
  const kijk = new MutationObserver(() => {
    if (!bezig || !fail || fail.style.display === "none") return;
    bezig = false;
    zet(label);
    stop();
    ownTurnstile(form, spam);
  });
  if (fail) kijk.observe(fail, { attributes: true, attributeFilter: ["style"] });
  const thuis = wrap.parentNode;
  s.stuur = () => {
    s.stuur = null;
    kijk.disconnect();
    stop();
    form._onValidSubmit = form._onInvalidSubmit = null;
    knop.remove();
    form.querySelector(".form-note")?.remove();
    thuis.append(wrap);
  };
  tekst.append(dtMaak("h3", "", "Durf je ’m te delen?"), dtMaak("p", "", "Laat je naam en e-mailadres achter. Remi krijgt dan je trede, je eigen inschatting en je score. Je losse antwoorden blijven bij jou."));
  blok.append(tekst, wrap);
  return blok;
}

// ---- Uitslag: dezelfde zes kaarten, die oplichten tot de trede van je antwoorden ----
function dtUitslag(oud) {
  const s = dt, r = DurfScore.scoreRound(s.antwoorden, DT_KAARTEN), n = r.level, u = s.uitslag, inzicht = DurfScore.insights(r, DT_INZICHT);
  const nog = dtActie(s.tpl, n ? "Nog een potje" : "Opnieuw spelen", dtOpnieuw, !n), boven = dtMaak("div", "dt_boven"), titel = dtMaak("h2", "dt_titel"), knoppen = dtMaak("div", "dt_knoppen"), tekst = dtMaak("div", "dt_tekst");
  s.live.textContent = "Je uitslag staat klaar.";
  titel.tabIndex = -1;
  u.textContent = "";
  u.classList.toggle("is--leeg", !n);
  let rij = null, treden = [], remi = null;
  if (n) {
    const c = DurfScore.compare(s.zelf, n), bord = dtMaak("a", "dt_link", "Ik wil dat bordspel");
    try { sessionStorage.setItem(DT_BEWAAR, JSON.stringify({ trede: n, naam: DT_TREDEN[n - 1][0].replace(/\.$/, "") })); } catch (e) { /* privévenster */ }
    titel.append(dtMaak("span", "", DT_TREDEN[n - 1][0]));
    boven.append(dtMaak("p", "dt_label", `Je antwoorden wijzen op trede ${n}`), titel, dtMaak("p", "dt_sub", c.line));
    rij = dtRij("div");
    rij.setAttribute("aria-hidden", "true");
    treden = [...rij.children];
    if (s.zelf !== n) treden[s.zelf - 1].append(dtMaak("i", "", "Dacht jij"));
    remi = dtPlak("is--trede", "remi");
    if (remi) treden[n - 1].append(remi);
    // Naar het aanvraagformulier op de Durfladder. Staat dat er niet, dan gewoon een mail.
    const aanvraag = document.querySelector("#bordspel form");
    bord.href = aanvraag ? "#bordspel" : `mailto:hallo@stercq.nl?subject=${encodeURIComponent("Durfladder, het bordspel")}`;
    if (aanvraag) bord.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); s.naar = aanvraag; dtClose(); });
    knoppen.append(dtContact(s.tpl, dtSmall() ? "Treetje hoger" : "Help me een treetje hoger"), nog, bord);
    boven.append(rij, knoppen);
    tekst.append(dtMaak("h3", "dt_oordeel", c.title));
    const verhaal = dtMaak("div", "dt_verhaal");
    if (c.extra) verhaal.append(dtMaak("p", "", c.extra));
    verhaal.append(dtMaak("p", "", DT_TREDEN[n - 1][1]));
    tekst.append(verhaal);
  } else {
    titel.append(dtMaak("span", "", "Nog even te weinig kaarten."));
    knoppen.append(nog);
    boven.append(titel, dtMaak("p", "dt_sub", `Je hebt ${r.n} van de 8 kaarten beantwoord. Vanaf 6 antwoorden kunnen we je op de ladder zetten.`), knoppen);
  }
  const lijst = dtMaak("div", "dt_inzichten");
  inzicht.blocks.forEach((b) => {
    const k = dtMaak("section", "dt_inzicht"), d = dtMaak("details");
    d.append(dtMaak("summary", "", "Gebaseerd op jouw antwoord"), dtMaak("p", "", b.basis.question), dtMaak("p", "", `${b.basis.followup ? `${b.basis.followup} ` : ""}‘${b.basis.label}’`));
    k.append(dtMaak("h3", "", b.title), dtMaak("p", "", b.text), d);
    lijst.append(k);
  });
  const stuur = n ? dtStuur(r) : null;
  u.append(boven, tekst, lijst);
  if (stuur) u.append(stuur);
  if (n) {
    // De score hoort bij de uitleg, de opmerking over de voorbeelden bij de kaarten
    tekst.lastElementChild.append(dtMaak("p", "dt_klein", `${r.indicative ? `Indicatief: je hebt ${r.n} van de 8 kaarten beantwoord. ` : ""}Score: ${r.score} van 24. Je uitslag is een indicatie op basis van je eigen antwoorden.`));
    if (inzicht.note) lijst.before(dtMaak("p", "dt_klein is--kaarten", inzicht.note));
  }
  const toon = () => {
    s.fase = "uitslag";
    s.kaart = null;
    s.spel.textContent = "";
    s.el.classList.remove("is--spel");
    s.el.classList.add("is--uitslag");
    u.scrollTop = 0;
    dtTitelPas();
    dtSoepel(true);
  };
  const aan = (i) => treden.forEach((t, j) => { t.classList.toggle("is--aan", j === i); t.classList.toggle("is--gehad", j < i); });
  if (reducedMotion) { toon(); if (n) aan(n - 1); titel.focus({ preventScroll: true }); return; }
  const tl = dtTl(), weg = s.slot.getBoundingClientRect();
  tl.to(oud.el, { x: oud.kant * (weg.right + 60) , y: "-=30", rotation: `+=${oud.kant * 9}`, duration: 0.62, ease: "power2.in" }, 0);
  tl.call(() => {
    toon();
    const label = u.querySelector(".dt_label"), sub = u.querySelector(".dt_sub"), kaarten = [...u.querySelectorAll(".dt_inzicht")];
    const rest = [label, titel, sub, ...knoppen.children].filter(Boolean);
    gsap.set(rest, { autoAlpha: 0, y: 28 });
    const op = dtTl();
    if (n) {
      const dacht = rij.querySelector("i");
      gsap.set([dacht, remi].filter(Boolean), { autoAlpha: 0 });
      op.fromTo(treden, { y: 80, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.7, ease: "power3.out", stagger: 0.05 }, 0.05);
      if (dacht) op.to(dacht, { autoAlpha: 1, duration: 0.4 }, 0.8);
      // Stap voor stap omhoog; elke stap iets langzamer
      let t = 1.05;
      for (let i = 0; i < n; i++) {
        op.call(aan, [i], t);
        op.to(treden[i], { y: -28, duration: 0.45, ease: "power3.out" }, t);
        t += 0.24 + i * 0.05;
        if (i < n - 1) op.to(treden[i], { y: 0, duration: 0.5, ease: "power3.inOut" }, t);
      }
      // Remi plakt zich op jouw trede, net als op de ladder
      if (remi) op.fromTo(remi, { scale: 0, rotation: -24 }, { scale: 1, rotation: 6, autoAlpha: 1, duration: 0.55, ease: "back.out(1.8)" }, t);
      op.to(rest, { autoAlpha: 1, y: 0, duration: 0.7, ease: "power3.out", stagger: 0.07 }, t + 0.1);
      op.call(() => titel.focus({ preventScroll: true }), null, t + 0.6);
    } else {
      op.to(rest, { autoAlpha: 1, y: 0, duration: 0.7, ease: "power3.out", stagger: 0.07 }, 0.1);
      op.call(() => titel.focus({ preventScroll: true }), null, 0.6);
    }
    // Doorzichtig in plaats van onzichtbaar: dan kun je er met Tab naartoe, en het scrollt vanzelf in beeld
    const later = [...tekst.children, u.querySelector(".is--kaarten"), ...kaarten, stuur].filter(Boolean);
    gsap.set(later, { opacity: 0, y: 40 });
    s.io = new IntersectionObserver((l) => l.filter((x) => x.isIntersecting).forEach((x, i) => {
      s.io.unobserve(x.target);
      gsap.to(x.target, { opacity: 1, y: 0, duration: 0.8, ease: "power3.out", delay: i * 0.07 });
    }), { root: u, threshold: 0.15 });
    later.forEach((x) => s.io.observe(x));
  }, null, 0.5);
}

// ---- De krans: kaarten draaien rustig rond en vallen samen tot één stapel ----
function dtKrans() {
  const s = dt, r = s.krans, N = s.ringen.length;
  s.ringen.forEach((e, i) => {
    const rond = Math.PI * 2, eind = (i / N) * rond, a = eind + r.draai, open = 1 - r.dicht;
    // Bij het samenvallen draait elke kaart de kortste kant op naar voren
    const hoek = (a - rond * Math.round((eind + rond) / rond)) * open;
    e.style.transform = `translate3d(${(Math.sin(a) * r.straal).toFixed(1)}px, 0, ${(Math.cos(a) * r.straal + i * r.dicht * 0.5).toFixed(1)}px) rotateY(${(hoek * 180 / Math.PI).toFixed(1)}deg)`;
  });
}

function dtReset() {
  const s = dt;
  s.tls.forEach((t) => t.kill());
  s.tls.clear();
  s.drags.splice(0).forEach((d) => d.kill());
  s.io?.disconnect();
  dtSoepel(false);
  s.stuur?.();
  gsap.killTweensOf([s.titel, s.sub, s.ring, s.sluit, ...s.treden]);
  s.uitslag.textContent = "";
  s.spel.textContent = "";
  s.ring.textContent = "";
  s.el.classList.remove("is--uitslag", "is--spel");
  gsap.set([s.titel, s.sub, s.ring, s.sluit, ...s.treden], { clearProps: "all" });
  s.start.style.display = "";
  s.treden.forEach((k) => k.classList.remove("is--aan"));
  s.plak.forEach((x) => x.remove());
  s.plak = [dtPlak("is--remi", "remi"), dtPlak("is--durf", "durf-je-wel")].filter(Boolean);
  s.titel.append(...s.plak);
  Object.assign(s, { beurt: 0, antwoorden: [], zelf: null, kaart: null, kantel: null, deck: DurfScore.buildDeck(DT_KAARTEN) });
}

// Het beginscherm. Eerste keer: de krans valt samen en de stapel deelt je zes treden. Nog een potje: ze schuiven van onderen omhoog
function dtIntro(tl, at, krans) {
  const s = dt, midden = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  let t = at;
  // Bijna onzichtbaar in plaats van weg: dan is de grote kop al getekend voor hij omhoog komt
  gsap.set([s.titel, s.sub], { opacity: 0.001, y: 36, willChange: "transform, opacity" });
  gsap.set(s.plak, { scale: 0 });
  if (krans) {
    // De treden liggen al op hun beginplek (het midden) klaar, zo goed als onzichtbaar: dan zijn ze getekend als de
    // krans samenvalt. Eerst werd alles op dat ene moment gemeten en getekend, en daar haperde het (vooral Safari).
    const plek = s.treden.map(dtMidden);
    s.treden.forEach((k, i) => gsap.set(k, { x: midden.x - plek[i].x, y: midden.y - plek[i].y, opacity: 0.001, willChange: "transform, opacity" }));
    s.ringen = Array.from({ length: 10 }, () => {
      const e = dtMaak("div", "dt_ringkaart");
      e.append(dtRug(), dtMaak("div", "dt_rug is--achter"));
      s.ring.append(e);
      return e;
    });
    const maat = s.ringen[0].offsetWidth / s.treden[0].offsetWidth;
    gsap.set(s.treden, { scale: maat });
    s.krans = { straal: Math.min(window.innerWidth * 0.36, 560), draai: 0, dicht: 0 };
    dtKrans();
    gsap.set(s.ring, { autoAlpha: 1 });
    tl.fromTo(s.krans, { draai: -0.6 }, { draai: Math.PI * 2, duration: 2.1, ease: "power2.inOut", onUpdate: dtKrans }, at - 0.6);
    // Ook het samenvallen tekent zelf elke frame: het draaien is eerder klaar, en dan bleef de krans halverwege staan.
    // Het delen begint terwijl de laatste kaarten nog dichtschuiven, zodat er geen moment stilstand tussen zit.
    tl.to(s.krans, { straal: 0, dicht: 1, duration: 0.85, ease: "power2.inOut", onUpdate: dtKrans }, at + 0.95);
    // Op een telefoon is de krans kleiner: daar ligt hij eerder zo goed als dicht
    t = at + (dtSmall() ? 1.51 : 1.61);
    tl.set(s.treden, { opacity: 1 }, t);
    tl.set(s.ring, { autoAlpha: 0 }, at + 1.8);
    tl.to(s.treden, { x: 0, y: 0, scale: 1, duration: 0.95, ease: "power2.inOut", stagger: 0.035 }, t);
    // Opruimen pas als alles stil ligt
    tl.call(() => { s.ring.textContent = ""; gsap.set(s.treden, { clearProps: "transform,opacity,willChange" }); }, null, t + 1.2);
    t += 0.5;
  } else tl.fromTo(s.treden, { y: () => window.innerHeight * 0.6 }, { y: 0, duration: 1, ease: "power3.out", stagger: 0.06, clearProps: "transform" }, t + 0.05);
  tl.to([s.titel, s.sub], { y: 0, opacity: 1, duration: 0.8, ease: "power3.out", stagger: 0.09, clearProps: "willChange" }, t);
  // De stickers komen als laatste, na elkaar opgeplakt
  tl.fromTo(s.plak, { scale: 0, rotation: (i) => (i ? 30 : -30) }, { scale: 1, rotation: (i) => (i ? 7 : -8), duration: 0.55, ease: "back.out(1.8)", stagger: 0.13 }, t + 0.8);
  tl.call(() => { s.fase = "kiezen"; s.titel.focus({ preventScroll: true }); }, null, t + 1.1);
}

function dtOpnieuw() {
  const s = dt;
  dtReset();
  s.fase = "intro";
  if (reducedMotion) { s.fase = "kiezen"; s.titel.focus({ preventScroll: true }); } else dtIntro(dtTl(), 0, false);
}

// De pagina erachter: eruit met de leave van de site zelf, en bij het sluiten dezelfde weg terug
const DT_DICHT = "inset(0% 0% 100% 0%)", DT_OPEN = "inset(0% 0% 0% 0%)";
function dtPagina(c) {
  if (!c) return null;
  const regels = (el) => (el._split?.lines || []).filter((l) => l.isConnected), hoog = (l) => Math.abs(gsap.getProperty(l, "yPercent")) > 1;
  // Koppen en teksten die er nu staan: die moeten er straks weer staan
  const koppen = [...c.querySelectorAll('[data-tr="lines"], [data-tr="tag-title"], [data-tr="tag"]')].filter((el) => inView(el) && isShown(el) && !regels(el).some((l) => Math.abs(gsap.getProperty(l, "yPercent")) >= 50));
  const zones = [...c.querySelectorAll("[data-sticker-zone]")].map((z) => [z, z._stickerHold]), uit = pageOut(c);
  const weg = (ja) => { c.style.visibility = ja ? "hidden" : ""; };
  const oud = new Set(koppen.flatMap(regels));
  // Verandert het venster van maat terwijl het spel open staat (ook door een schuifbalk die verdwijnt), dan splitst
  // SplitText de koppen opnieuw. De teruggaande tijdlijn wijst dan nog naar de oude regels en de nieuwe bleven weg.
  const heel = (alles) => {
    const kwijt = koppen.flatMap(regels).filter((l) => (alles || !oud.has(l)) && hoog(l));
    if (kwijt.length) gsap.to(kwijt, { yPercent: 0, duration: 0.6, ease: "power3.out", overwrite: true });
  };
  return {
    weg,
    terug() {
      weg(false);
      uit.pause();
      heel();
      return gsap.fromTo(uit, { time: uit.duration() }, {
        time: 0, duration: 0.7, ease: "power1.out",
        onComplete() {
          c._leaving = false;
          // Helemaal weg, anders neemt een kop die later opnieuw splitst de uit-beweging alsnog over (zie carryLines)
          uit.kill();
          heel(true);
          zones.forEach(([z, hield]) => { z._stickerHold = hield; });
          updateHeaderState();
        },
      });
    },
  };
}

function dtOpen(knop) {
  const s = dtScene();
  if (s.open) return;
  s.open = true;
  s.fase = "intro";
  s.terug = knop;
  hideCursorSticker();
  lockScroll();
  s.el.style.clipPath = DT_DICHT;
  gsap.set(s.el, { y: 0 });
  s.el.classList.add("is-open");
  dtReset();
  if (reducedMotion) { s.el.style.clipPath = "none"; s.fase = "kiezen"; s.titel.focus({ preventScroll: true }); return; }
  loadDraggable().catch(() => {});
  // 1. De pagina gaat weg zoals bij elke paginawissel: regels zakken achter hun masker, stickers poppen eraf
  s.pagina = dtPagina(knop.closest('[data-barba="container"]'));
  const tl = dtTl(), at = 0.34;
  // 2. Het paars rolt van boven naar beneden, zoals het menu op de telefoon
  tl.fromTo(s.el, { clipPath: DT_DICHT }, { clipPath: DT_OPEN, duration: 0.7, ease: "power4.inOut" }, at);
  tl.set(s.el, { clipPath: "none" }, at + 0.71);
  // Alles dicht: de pagina erachter hoeft niet meer getekend te worden
  tl.call(() => s.pagina?.weg(true), null, at + 0.72);
  dtIntro(tl, at + 0.7, true);
}

// weg: meteen opruimen (paginawissel klaar). Anders rolt het spel omhoog en komt de pagina terug.
function dtClose(weg = false) {
  const s = dt;
  if (!s?.open || (s.fase === "sluit" && !weg)) return;
  const done = () => {
    s.open = false;
    dtReset();
    s.fase = "dicht";
    s.el.classList.remove("is-open");
    s.el.style.clipPath = "";
    gsap.set(s.el, { clearProps: "transform" });
    const naar = s.naar;
    s.naar = null;
    if (weg) return;
    unlockScroll();
    if (naar?.isConnected) return dtNaar(naar);
    if (s.terug?.isConnected) s.terug.focus({ preventScroll: true });
  };
  if (weg || reducedMotion) return done();
  s.fase = "sluit";
  s.tls.forEach((t) => t.kill());
  const tl = gsap.timeline({ onComplete: done });
  tl.fromTo(s.el, { clipPath: DT_OPEN }, { clipPath: DT_DICHT, duration: 0.7, ease: "power4.inOut" }, 0);
  s.pagina?.weg(false);
  if (s.pagina) tl.add(s.pagina.terug(), 0.5);
}

// "Ik wil dat bordspel": het spel is dicht, rustig naar het formulier en de cursor in het eerste veld
function dtNaar(form) {
  const top = Math.max(0, form.getBoundingClientRect().top + window.scrollY - window.innerHeight * 0.55);
  if (lenis) lenis.scrollTo(top, { duration: 1.2, easing: (t) => 1 - Math.pow(1 - t, 4), force: true });
  else window.scrollTo({ top, behavior: reducedMotion ? "auto" : "smooth" });
  setTimeout(() => form.querySelector("input[required]")?.focus({ preventScroll: true }), 1300);
}

// Paginawissel terwijl het spel open staat (Help me een treetje hoger): het spel blijft staan en rolt omhoog als de nieuwe pagina er is
function dtLift() {
  const s = dt;
  if (!s?.open) return;
  s.fase = "sluit";
  s.pagina?.weg(false);
  if (reducedMotion) return dtClose(true);
  gsap.to(s.el, { y: -window.innerHeight * 1.05, duration: 0.85, ease: "osmo", onComplete: () => dtClose(true) });
}

function initDurfTest(c, cleanups) {
  const knop = c.querySelector("[data-durf-test]") || [...c.querySelectorAll("a, button")].find((a) => /durf-?\s?test/i.test(a.textContent));
  if (!knop) return;
  const onClick = (e) => { e.preventDefault(); e.stopPropagation(); dtOpen(knop); };
  knop.addEventListener("click", onClick);
  knop.setAttribute("aria-haspopup", "dialog");
  cleanups.push(() => knop.removeEventListener("click", onClick));
}

// Op contact: de uitslag staat alvast in het bericht
function dtInBericht(form) {
  const veld = form?.querySelector("textarea");
  if (!veld || veld.value.trim()) return;
  let u = null;
  try { u = JSON.parse(sessionStorage.getItem(DT_BEWAAR)); } catch (e) { /* niets bewaard */ }
  if (u?.trede) veld.value = `Ik heb de durf-test gedaan en sta op trede ${u.trede}: ${u.naam}${/[?!]$/.test(u.naam) ? "" : "."} `;
}

// ==========================================================
// BORDSPEL (Durfladder, #bordspel): drie kaarten uit het spel die je omdraait. Klik, tik, Enter of spatie:
// het zijn gewone knoppen. In Webflow: .bord_kaart (button) > .bord_draai > .bord_kant.is--dicht en .is--open.
// ==========================================================
function initBordspel(c, cleanups) {
  c.querySelectorAll(".bord_kaart").forEach((kaart) => {
    const draai = kaart.querySelector(".bord_draai");
    const dicht = kaart.querySelector(".bord_kant.is--dicht");
    const open = kaart.querySelector(".bord_kant.is--open");
    if (!draai || !dicht || !open) return;
    let om = false;
    const zet = () => {
      kaart.setAttribute("aria-pressed", String(om));
      dicht.setAttribute("aria-hidden", String(om));
      open.setAttribute("aria-hidden", String(!om));
    };
    const onClick = () => {
      om = !om;
      zet();
      gsap.to(draai, { rotationY: om ? 180 : 0, duration: reducedMotion ? 0 : 0.8, ease: "power3.inOut", overwrite: true });
    };
    gsap.set(draai, { rotationY: 0 });
    zet();
    kaart.addEventListener("click", onClick);
    cleanups.push(() => {
      kaart.removeEventListener("click", onClick);
      gsap.killTweensOf(draai);
      gsap.set(draai, { clearProps: "transform" });
    });
  });
}

function initDurf(c) {
  const durf = c?.querySelector?.("[data-durf]");
  if (!durf || durf._durf) return;
  const cleanups = [];
  durf._durf = cleanups;
  const motion = !reducedMotion;
  initDurfFlip(c, cleanups);
  initDurfTest(c, cleanups);
  initBordspel(c, cleanups);
  const rail = durf.querySelector("[data-durf-rail]");
  const kop = durf.querySelector("[data-durf-kop], [data-durf-rail] > img");
  const kopSrc = kop ? kop.currentSrc || kop.getAttribute("src") : null;
  const section = durf.closest("section");
  const topHero = section?.previousElementSibling || null;
  const startHero = section?.nextElementSibling || null;
  const steps = [...durf.querySelectorAll("[data-durf-step]")];

  // Onderaan blijven tot iemand zelf iets doet
  const inputs = ["wheel", "touchstart", "keydown", "pointerdown"];
  // Teruggekomen (terug-knop) op een plek: dan niet naar onderen trekken
  let pinned = c._restoreY == null;
  let frame = 0;
  const ro = window.ResizeObserver ? new ResizeObserver(() => {
    if (!pinned || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!pinned || c._leaving || !c.isConnected) return;
      resetScroll(c);
      ScrollTrigger.refresh();
    });
  }) : null;
  const unpin = () => {
    if (!pinned) return;
    pinned = false;
    ro?.disconnect();
    cancelAnimationFrame(frame);
    inputs.forEach((type) => window.removeEventListener(type, unpin));
  };
  if (pinned) {
    ro?.observe(c);
    inputs.forEach((type) => window.addEventListener(type, unpin, { passive: true }));
  }
  cleanups.push(unpin);

  // Klimmen: rustig in één keer naar boven, zo snel als de afstand vraagt. Zelf scrollen breekt hem af.
  const climb = (event) => {
    event.preventDefault();
    unpin();
    const y = topHero ? topHero.getBoundingClientRect().top + window.scrollY : 0;
    const distance = Math.abs(window.scrollY - y);
    const duration = gsap.utils.clamp(1.2, 4.5, distance / 1300);
    if (lenis) lenis.scrollTo(y, { duration, easing: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2) });
    else window.scrollTo({ top: y, behavior: reducedMotion ? "auto" : "smooth" });
  };
  c.querySelectorAll("[data-durf-up]").forEach((btn) => {
    btn.addEventListener("click", climb);
    cleanups.push(() => btn.removeEventListener("click", climb));
  });

  // Stickers bij een trede: het tekstblok is klein, dus kleinere stickers (STICKER_REM_SMALL) en hooguit twee
  // (tenzij je in Webflow zelf data-sticker-count zet). Anders passen ze alleen over de tekst heen.
  steps.forEach((step) => step.querySelectorAll("[data-sticker-zone]").forEach((zone) => {
    zone.setAttribute("data-sticker-small", "");
    if (!zone.hasAttribute("data-sticker-count")) zone.setAttribute("data-sticker-count", "2");
  }));

  // Rond DURF LADDER zit altijd Remi's kop tussen de stickers (op de plek linksboven, zie STICKER_HEADING_SPOTS)
  if (kopSrc && startHero?.hasAttribute("data-sticker-zone")) startHero._stickerForce = [{ src: kopSrc, eyes: false, kind: "foto" }];

  if (!motion) return;

  // Treden en de bovenste hero niet via de gewone reveals: die komen als de kop er is (zie durfSetup)
  steps.forEach((step) => step.setAttribute("data-reveal-skip", ""));
  topHero?.setAttribute("data-reveal-skip", "");

  // ---- De kop klimt: staat op een sport, springt naar de volgende ----
  // Alles uit de scrollpositie en een paar maten die we alleen bij een refresh opnieuw meten.
  const hopY = { v: 0 };
  const hopR = { v: 0 };
  let m = null;
  let offset = 0;
  let rung = -1;
  let side = 1;
  let arrived = false;
  // Pas aangekomen als hij eerst lager op de ladder stond. Bij de terugknop staat de pagina bij het opbouwen nog even
  // bovenaan: dan sprong hij buiten beeld, en bleef de echte aankomst later uit.
  let low = false;
  // Sprongen per sport alleen als de JS de scroll zelf doet (Lenis met muis of trackpad): dan loopt alles gelijk.
  // Met een vinger scrolt de browser zelf en loopt een kop die elke frame wordt bijgezet net achter: dat wiebelt.
  // Daar blijft hij gewoon sticky en klimt hij op een eigen ritme zolang je scrolt.
  const hops = !!lenis && window.matchMedia("(hover: hover) and (pointer: fine)").matches;
  const apply = () => gsap.set(kop, hops ? { y: offset + hopY.v, rotation: hopR.v } : { y: hopY.v, rotation: hopR.v });
  let climbing = null;
  let climbRest = null;
  let lastY = -1;
  const climbRhythm = () => {
    if (!climbing) {
      // Om en om een stapje: even omhoog en een kantelingetje, als een hand-over-hand klim
      climbing = gsap.timeline({ repeat: -1, onUpdate: apply })
        .to(hopY, { v: -5, duration: 0.18, ease: "sine.out" }, 0)
        .to(hopR, { v: 5, duration: 0.18, ease: "sine.out" }, 0)
        .to(hopY, { v: 0, duration: 0.18, ease: "sine.in" }, 0.18)
        .to(hopY, { v: -5, duration: 0.18, ease: "sine.out" }, 0.36)
        .to(hopR, { v: -5, duration: 0.36, ease: "sine.inOut" }, 0.18)
        .to(hopY, { v: 0, duration: 0.18, ease: "sine.in" }, 0.54)
        .to(hopR, { v: 5, duration: 0.18, ease: "sine.inOut" }, 0.54);
    }
    climbRest?.kill();
    climbRest = gsap.delayedCall(0.16, () => {
      climbing?.kill();
      climbing = null;
      gsap.to([hopY, hopR], { v: 0, duration: 0.3, ease: "power2.out", onUpdate: apply });
    });
  };
  const measure = () => {
    if (!kop || !rail || !rail.isConnected) return;
    const rr = rail.getBoundingClientRect();
    const sport = stickerLengthToPx(getComputedStyle(rail).getPropertyValue("--durf-sport"), 160);
    const n = Math.max(1, Math.floor(rr.height / sport));
    const pitch = n > 1 ? sport + (rr.height - n * sport) / (n - 1) : sport;
    m = { top: rr.top + window.scrollY, h: rr.height, n, pitch, sport, every: Math.max(1, Math.ceil(90 / pitch)),
      kh: kop.offsetHeight, bottom: parseFloat(getComputedStyle(kop).bottom) || 0 };
  };
  const render = () => {
    if (!m) return;
    const railTop = m.top - window.scrollY;
    // Waar de sticky kop nu zou staan, en waar zijn onderkant op de ladder valt
    const top = Math.max(railTop, Math.min(railTop + m.h - m.kh, window.innerHeight - m.bottom - m.kh));
    const foot = top + m.kh - railTop;
    if (foot > m.kh + 2) low = true;
    let i = Math.ceil((foot - m.sport / 2) / m.pitch - 0.001);
    i = Math.min(m.n - 1, Math.max(0, Math.ceil(i / m.every) * m.every));
    const at = (k) => k * m.pitch + m.sport / 2;
    if (!hops) {
      // Telefoon: sticky doet de plek, hier alleen het ritme zolang er gescrold wordt (en bovenaan de aankomst)
      if (rung >= 0 && window.scrollY !== lastY && foot > m.kh + 2 && foot < m.h - 2) climbRhythm();
      lastY = window.scrollY;
      rung = i;
      if (!arrived && low && foot <= m.kh + 2 && window.scrollY < m.top) arrive();
      return;
    }
    if (i !== rung) {
      // Een heel eind ineens (paginawissel, terugknop, andere hoogte) is geen klim: daar staat hij er gewoon.
      if (rung >= 0 && Math.abs(at(rung) - at(i)) > window.innerHeight * 0.5) {
        gsap.killTweensOf([hopY, hopR]);
        hopY.v = 0;
        hopR.v = 0;
      } else if (rung >= 0) {
        // Sprongetje van de vorige sport naar deze, en om en om een wiebel
        hopY.v += at(rung) - at(i);
        side = -side;
        gsap.to(hopY, { v: 0, duration: 0.26, ease: "back.out(2.2)", overwrite: true, onUpdate: apply });
        gsap.fromTo(hopR, { v: side * 8 }, { v: 0, duration: 0.6, ease: "elastic.out(1, 0.4)", overwrite: true, onUpdate: apply });
      }
      rung = i;
    }
    offset = at(i) - foot;
    apply();
    if (!arrived && low && foot <= m.kh + 2 && window.scrollY < m.top) arrive();
  };
  const refresh = () => { measure(); render(); };
  if (kop && rail) {
    gsap.set(kop, { transformOrigin: "50% 100%" });
    measure();
    render();
    // Terug op een plek: de kop pas tonen als de pagina daar echt staat
    if (c._restoreY != null) {
      kop.style.visibility = "hidden";
      const toon = gsap.delayedCall(0.1, () => { render(); kop.style.visibility = ""; });
      cleanups.push(() => toon.kill());
    }
    window.addEventListener("scroll", render, { passive: true });
    ScrollTrigger.addEventListener("refresh", refresh);
    cleanups.push(() => {
      window.removeEventListener("scroll", render);
      ScrollTrigger.removeEventListener("refresh", refresh);
      climbing?.kill();
      climbRest?.kill();
      gsap.killTweensOf([hopY, hopR, kop]);
    });
  }

  // ---- Bovenaan: Remi zegt het zelf, en springt een gat in de lucht ----
  function arrive() {
    arrived = true;
    if (!rail || !kop) return;
    climbing?.kill();
    climbing = null;
    climbRest?.kill();
    const wolk = durfWolk(durf.getAttribute("data-durf-top") || DURF_TOP);
    wolk.classList.add("is--kop");
    wolk.style.left = `${Math.round(rail.offsetWidth / 2 + kop.offsetWidth * 0.42)}px`;
    wolk.style.bottom = `${Math.round(rail.offsetHeight - kop.offsetHeight * 0.55)}px`;
    rail.appendChild(wolk);
    const tl = gsap.timeline({ onComplete: () => wolk.remove() });
    tl.to(hopY, { keyframes: [{ v: -m.kh * 0.45, duration: 0.22, ease: "power2.out" }, { v: 0, duration: 0.55, ease: "bounce.out" }], onUpdate: apply }, 0)
      .fromTo(hopR, { v: -10 }, { v: 0, duration: 0.8, ease: "elastic.out(1, 0.35)", onUpdate: apply }, 0)
      .fromTo(wolk, { scale: 0, rotation: -8, autoAlpha: 0 }, { scale: 1, rotation: 0, autoAlpha: 1, duration: 0.5, ease: POP_EASE }, 0.15)
      .to(wolk, { scale: 0, autoAlpha: 0, duration: 0.25, ease: "back.in(2)" }, 3.2);
    cleanups.push(() => { tl.kill(); wolk.remove(); });
  }

  // ---- Verkeerde kant op: Remi komt van onder in beeld ----
  let nudges = 0;
  let nudgeTl = null;
  let nudgeEl = null;
  const atBottom = () => window.scrollY >= document.documentElement.scrollHeight - window.innerHeight - 6;
  function nudge() {
    if (!kopSrc || nudgeTl?.isActive() || nudges >= 2) return;
    nudges++;
    if (!nudgeEl) {
      nudgeEl = document.createElement("div");
      nudgeEl.className = "durf_nudge";
      nudgeEl.setAttribute("aria-hidden", "true");
      const img = document.createElement("img");
      img.src = kopSrc;
      img.alt = "";
      nudgeEl.append(img, durfWolk(durf.getAttribute("data-durf-nudge") || DURF_NUDGE));
      document.body.appendChild(nudgeEl);
    }
    // Onder de ladder, zodat het lijkt alsof hij er even vanaf komt
    const w = gsap.utils.clamp(80, 140, (kop?.offsetWidth || 96) * 1.15);
    const rr = rail?.getBoundingClientRect();
    const cx = rr ? rr.left + rr.width / 2 : window.innerWidth / 2;
    nudgeEl.style.width = `${Math.round(w)}px`;
    nudgeEl.style.left = `${Math.round(gsap.utils.clamp(8, window.innerWidth - w - 8, cx - w / 2))}px`;
    const img = nudgeEl.querySelector("img");
    const wolk = nudgeEl.querySelector(".durf_wolk");
    nudgeTl?.kill();
    nudgeTl = gsap.timeline({ onComplete: () => gsap.set(nudgeEl, { autoAlpha: 0 }) })
      .set(nudgeEl, { autoAlpha: 1 })
      .fromTo(img, { yPercent: 110, rotation: -12 }, { yPercent: 22, rotation: 5, duration: 0.6, ease: "back.out(1.6)" }, 0)
      .fromTo(wolk, { scale: 0, rotation: -8, autoAlpha: 0 }, { scale: 1, rotation: 0, autoAlpha: 1, duration: 0.5, ease: POP_EASE }, 0.35)
      .to(wolk, { scale: 0, autoAlpha: 0, duration: 0.22, ease: "back.in(2)" }, 2.8)
      .to(img, { yPercent: 110, rotation: -6, duration: 0.45, ease: "power2.in" }, 2.9);
  }
  // Hij heeft het door: dan meteen weg
  const nudgeAway = () => {
    if (!nudgeTl?.isActive() || nudgeTl.time() > 2.75) return;
    nudgeTl.seek(2.75);
  };
  let touchY = null;
  // Met DURF_FLIP is omlaag scrollen juist goed: dan alleen het wolkje wegsturen zodra je klimt
  const onWheel = (e) => {
    if (DURF_FLIP) { if (e.deltaY > 4) nudgeAway(); return; }
    if (e.deltaY > 4 && atBottom()) nudge();
    else if (e.deltaY < -4) nudgeAway();
  };
  const onTouchStart = (e) => { touchY = e.touches[0]?.clientY ?? null; };
  const onTouchMove = (e) => {
    if (touchY == null || !e.touches[0]) return;
    const dy = touchY - e.touches[0].clientY;
    if (dy > 40 && atBottom()) { touchY = null; nudge(); }
    else if (dy < -40) { touchY = null; nudgeAway(); }
  };
  const onKey = (e) => {
    if (DURF_FLIP) return;
    if ((e.key === "ArrowDown" || e.key === "PageDown" || e.key === "End" || (e.key === " " && !e.shiftKey)) && atBottom()) nudge();
  };
  window.addEventListener("wheel", onWheel, { passive: true });
  window.addEventListener("touchstart", onTouchStart, { passive: true });
  window.addEventListener("touchmove", onTouchMove, { passive: true });
  window.addEventListener("keydown", onKey);
  cleanups.push(() => {
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("touchstart", onTouchStart);
    window.removeEventListener("touchmove", onTouchMove);
    window.removeEventListener("keydown", onKey);
    nudgeTl?.kill();
    nudgeEl?.remove();
  });

  // ---- Treden en de bovenste hero: zodra ze in beeld komen ----
  // Na het splitsen en de beginstanden (initScrollReveals roept dit aan): dan weten we wat er al binnen is.
  c._durfSetup = () => {
    c._durfSetup = null;
    const holdStickers = (root) => {
      let release = () => {};
      const wait = new Promise((resolve) => { release = resolve; });
      const zones = [...(root.matches("[data-sticker-zone]") ? [root] : []), ...root.querySelectorAll("[data-sticker-zone]")];
      zones.forEach((zone) => { zone._stickerWait = wait; });
      cleanups.push(release);
      return release;
    };
    const whenReached = (trigger, start, fn) => {
      const st = ScrollTrigger.create({ trigger, start, refreshPriority: -1, onLeaveBack: (self) => { self.kill(); fn(); } });
      // Staat hij al in beeld: meteen
      if (st.scroll() <= st.start) { st.kill(); fn(); return; }
      cleanups.push(() => st.kill());
    };

    steps.forEach((step) => {
      const num = step.querySelector(".number_ladder, [data-durf-nummer]");
      const heads = [...step.querySelectorAll("h1, h2, h3")].filter((el) => !el.closest(".review, .werk_card"));
      const texts = [...step.querySelectorAll(".text_main")].filter((el) => !el.closest(".review, .werk_card"));
      const extras = [...step.querySelectorAll(".review, .werk_card")];
      const fresh = (el) => el && !el._entered;
      // Al binnengekomen met de pagina (de onderste trede bij het openen): niets meer doen
      if (![num, ...heads, ...texts, ...extras].some(fresh)) return;
      if (fresh(num)) gsap.set(num, { autoAlpha: 0 });
      heads.filter(fresh).forEach(durfHide);
      texts.filter(fresh).forEach(durfHide);
      const media = extras.filter(fresh).map((el) => {
        const target = el.matches(".werk_card") ? el.querySelector(".werk_img") || el : el;
        target._revealType = el.matches(".review") ? "float" : "depth";
        hideForReveal(target);
        return target;
      });
      const release = holdStickers(step);
      texts.filter(fresh).forEach((el) => whenReached(el, DURF_IN, () => durfIn(gsap.timeline(), [el], 0)));
      const top = num?.parentElement || heads[0] || texts[0];
      if (top) whenReached(top, DURF_IN, () => {
        const tl = gsap.timeline();
        // Het nummer stempelt erop: groot en schuin, hard neer, even platgedrukt
        if (fresh(num)) {
          tl.fromTo(num, { autoAlpha: 0, scale: 1.9, rotation: -16 }, { autoAlpha: 1, scale: 1, rotation: 0, duration: 0.26, ease: "power3.in" }, 0.1)
            .to(num, { keyframes: [
              { scaleX: 1.2, scaleY: 0.8, duration: 0.06, ease: "power2.out" },
              { scaleX: 1, scaleY: 1, duration: 0.5, ease: "elastic.out(1, 0.4)" },
            ] }, 0.36);
        }
        durfIn(tl, heads.filter(fresh), 0);
        // Pas als de kop staat, de stickers erop
        tl.call(release, null, 0.55);
      });
      else release();
      media.forEach((el) => whenReached(el, DURF_IN, () => revealEl(el)));
    });

    if (topHero) {
      const heading = topHero.querySelector("h1, h2");
      const texts = [...topHero.querySelectorAll(".text_main")];
      const buttons = [...topHero.querySelectorAll(".button-052")];
      if (!heading || heading._entered) return;
      // Zoals overal: de regels vallen in hun masker (ook een H2 hier, en dan ook weer weg bij een paginawissel)
      if (!heading.hasAttribute("data-tr")) heading.setAttribute("data-tr", "lines");
      [heading, ...texts].forEach(durfHide);
      gsap.set(buttons, { scale: 0 });
      const release = holdStickers(topHero);
      // Van onder naar boven, elk op zijn eigen moment: knoppen, tekst, kop
      if (buttons.length) whenReached(buttons[0].parentElement, DURF_IN, () => gsap.to(buttons, { scale: 1, duration: 0.55, ease: "back.out(2.2)", stagger: 0.05 }));
      texts.forEach((el) => whenReached(el, DURF_IN, () => durfIn(gsap.timeline(), [el], 0)));
      whenReached(heading, DURF_IN, () => {
        const tl = gsap.timeline();
        durfIn(tl, [heading], 0);
        tl.call(release, null, 0.6);
      });
      // Confetti uit de kop als je er echt bent
      whenReached(heading, "center 30%", () => gsap.delayedCall(0.2, () => {
        const r = heading.getBoundingClientRect();
        if (r.bottom > 0 && r.top < window.innerHeight) contactConfetti(r.left + r.width / 2, r.top + r.height * 0.55);
      }));
    }
  };
  cleanups.push(() => { c._durfSetup = null; });
}

function destroyDurf(c) {
  const durf = c?.querySelector?.("[data-durf]");
  if (!durf?._durf) return;
  durf._durf.forEach((fn) => fn());
  durf._durf = null;
}

// ==========================================================
// PAGE LIFECYCLE
// initPage draait bij eerste load én na elke Barba-transitie.
// Alles wat hier start, moet in destroyPage weer opgeruimd worden.
// ==========================================================

// Wat er al goed moet staan zodra de nieuwe pagina in beeld komt (marquee, kaartenstapel, ogen,
// reviews). Draait bij een Barba-wissel vóór de opbouw, alleen binnen de nieuwe container.
// Werkwijze (Blokken): de lijn onder de stappen loopt vol terwijl je erlangs scrolt, stap na stap.
// Eén tijdlijn over het hele blok: op desktop staan de stappen naast elkaar, op mobiel onder elkaar.
// De ScrollTrigger hangt aan het blok, dus killPageTriggers ruimt hem op bij een wissel.
function initBlokStappen(c) {
  if (!c) return;
  c.querySelectorAll(".blok_stappen").forEach((wrap) => {
    if (wrap._stappen) return;
    const fills = [...wrap.querySelectorAll(".blok_stap_vul")];
    if (!fills.length) return;
    if (reducedMotion) {
      gsap.set(fills, { scaleX: 1 });
      wrap._stappen = true;
      return;
    }
    const tl = gsap.timeline({
      scrollTrigger: { trigger: wrap, start: "top 75%", end: "bottom 40%", scrub: true, invalidateOnRefresh: true },
    });
    fills.forEach((fill) => tl.fromTo(fill, { scaleX: 0, transformOrigin: "0% 50%" }, { scaleX: 1, ease: "none" }));
    wrap._stappen = tl;
  });
}

function preparePage(container) {
  // Eerst: zet de video in het hoofdbeeld van een case, waar initLoops en initBrandfilm naar kijken
  tidyCase(container);
  initMarqueeScrollDirection(container);
  initOffscreenPause(container);
  initLoops(container);
  initBrandfilm(container);
  initCaseStats(container);
  splitTags(container);
  tidyCaseLists(container);
  prepareCaseStack(container);
  initStackedCardsSlider(container);
  initEyes(container);
  initReviewTalk(container);
  // Vóór de binnenkomst: anders springen de kleuren en de kop pas om als de pagina er al staat
  prepareContactForm(container);
}

function initPage(container, { stickers = true } = {}) {
  preparePage(container || document);
  initReveal(container);
  // document: ook wat buiten de Barba-container staat (de oude pagina is dan al weg, zie afterEnter)
  initAccordionCSS(document);
  initFormValidate(document);
  initContactForm(document);
  // Na een wissel: de spamcheck van de andere formulieren (nieuwsbrief) zelf neerzetten (na het contactformulier)
  initFormTurnstiles(container || document);
  initMarqueeScrollDirection(document);
  initOffscreenPause(document);
  // document: ook de gifjes in de footer (die staat buiten de Barba-container)
  initLoops(document);
  // Vóór de stickerzones: de scene en het footerlogo houden de stickers vast tot hun show klaar is
  initDarkScenes(container || document);
  // Eerst de kleurenscene (zijn pin schuift alles eronder op), dan de standen
  initColorScenes(container || document);
  initStatePins(container || document);
  // De strook van een case (zijn pin schuift de footer op)
  initCaseStories(container || document);
  initDurf(container || document);
  initParallaxCards(container);
  initPassShrink(container);
  initStackText(container);
  initStackAway(container);
  initBlokStappen(container || document);
  initCaseHover(container);
  initKaartHover(container);
  markHoverCards(container);
  // Bij de eerste load staat de transitielijst er nog niet op: dan doet initFirstEnter dit
  if (container?._trApplied) initScrollReveals(container);
  ScrollTrigger.refresh();
  // Wat pas nodig is als je verder kijkt (woordmerken buiten beeld, de stickers), een frame later: dan valt
  // het einde van de wissel niet samen met al het opbouwen. Wat bij binnenkomst in beeld stond, deed pageIn al.
  nextFrame(() => {
    if (container && !container.isConnected) return;
    // document: de footer staat (nog) buiten de Barba-container
    initWordmarkIn(document);
    // Bij de eerste load pas na de intro (zie initFirstEnter), anders ontwijken ze tekst die nog niet op zijn plek staat.
    if (stickers) initStickerZones(document);
    // Ook de footer: die staat (nog) buiten de Barba-container
    warmStickerColliders(document);
  });
}

// Beelden die zo in beeld binnenkomen: meteen laden (niet lazy) met voorrang. Dan staan ze er als de binnenkomst
// begint, in plaats van halverwege in te ploppen.
function primeImages(c) {
  const h = vh();
  const imgs = [...c.querySelectorAll("img")].filter((img) => {
    const r = img.getBoundingClientRect();
    return r.width > 0 && r.bottom > -h * 0.2 && r.top < h * 1.2;
  });
  imgs.forEach((img) => {
    if (img.loading === "lazy") img.loading = "eager";
    img.fetchPriority = "high";
  });
  return imgs;
}
// Wachten op die beelden, maar nooit langer dan ms: een trage verbinding houdt de wissel niet op
function imagesReady(imgs, ms) {
  const pending = imgs.filter((img) => !img.complete);
  if (!pending.length) return null;
  return Promise.race([
    Promise.all(pending.map((img) => (img.decode ? img.decode().catch(() => {}) : null))),
    new Promise((r) => setTimeout(r, ms)),
  ]);
}

// CASES — hover (muis): de foto schuift een stukje mee in zijn kader en komt iets dichterbij.
// Past bij de dieptes van Werk; de kaart zelf blijft van de parallax. [data-hover-depth] werkt overal.
const hoverMQ = window.matchMedia("(hover: hover) and (pointer: fine)");
function initCaseHover(c) {
  if (reducedMotion || !hoverMQ.matches || !c) return;
  c.querySelectorAll(".werk_img, .case_next .case_card, [data-hover-depth]").forEach((frame) => {
    if (frame._hover) return;
    const img = frame.querySelector("img");
    if (!img) return;
    // Met een loop erop (data-loop-src) beweegt de video mee met de foto eronder
    const parts = () => [img, frame.querySelector("[data-loop-src] > video, :scope > video")].filter(Boolean);
    const tos = new Map();
    const to = (el) => {
      if (!tos.has(el)) tos.set(el, { x: gsap.quickTo(el, "x", { duration: 0.8, ease: "power3.out" }), y: gsap.quickTo(el, "y", { duration: 0.8, ease: "power3.out" }) });
      return tos.get(el);
    };
    let r = null;
    const enter = () => {
      r = frame.getBoundingClientRect();
      gsap.to(parts(), { scale: 1.08, duration: 0.8, ease: "power3.out", overwrite: "auto" });
    };
    const move = (e) => {
      if (!r) r = frame.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width - 0.5) * -14, y = ((e.clientY - r.top) / r.height - 0.5) * -14;
      parts().forEach((el) => { const t = to(el); t.x(x); t.y(y); });
    };
    const leave = () => {
      r = null;
      parts().forEach((el) => { const t = to(el); t.x(0); t.y(0); });
      gsap.to(parts(), { scale: 1, duration: 0.9, ease: "power3.out", overwrite: "auto" });
    };
    frame.addEventListener("pointerenter", enter);
    frame.addEventListener("pointermove", move);
    frame.addEventListener("pointerleave", leave);
    frame._hover = () => {
      frame.removeEventListener("pointerenter", enter);
      frame.removeEventListener("pointermove", move);
      frame.removeEventListener("pointerleave", leave);
      gsap.killTweensOf(parts(), "x,y,scale");
      frame._hover = null;
    };
  });
}
function destroyCaseHover(c) {
  c.querySelectorAll(".werk_img, .case_next .case_card, [data-hover-depth]").forEach((f) => f._hover?.());
}

// Een hele kaart die een link is en een knop bevat: de knop doet zijn hover al als je ergens op de kaart staat
// (de knop-CSS kent [data-hover] daarvoor)
function markHoverCards(c) {
  c?.querySelectorAll("a[href]").forEach((a) => {
    if (!a.matches(".button-052") && a.querySelector(".button-052")) a.setAttribute("data-hover", "");
  });
}

// ==========================================================
// DIENSTKAARTEN (.blok_kaarten) — ze gedragen zich als een stapel kaarten, in GSAP.
// Binnenkomst: de stapel schuift van onder het beeld in en wordt uitgedeeld, 01 ligt bovenop en gaat als eerste.
// Onder elkaar (telefoon): elke kaart schuift onder de vorige vandaan. Eén keer, zodra je er bent.
// Hover (muis): je pakt de kaart op. Hij komt omhoog, kantelt mee met je cursor, het nummer springt op en de
// andere kaarten schuiven een stukje opzij. De kaarten liggen in rust altijd recht (het zijn leeskaarten).
// ==========================================================
const KAART_WAAIER = [-3, 4, -6.5, 7]; // hoek van elke kaart zolang hij op de stapel ligt
const KAART_TILT = 5; // graden meekantelen onder de cursor
const KAART_OPZIJ = 9; // px die de andere kaarten opzij gaan
const kaartenVan = (grid) => [...grid.querySelectorAll(":scope > .blok_kaart")];

function initKaartDeal(c) {
  const h = vh();
  c.querySelectorAll(".blok_kaarten").forEach((grid) => {
    const cards = kaartenVan(grid);
    // Staan ze bij binnenkomst al in beeld, dan deed de paginawissel ze al
    if (grid._deal || cards.length < 2 || cards.some((el) => el._entered || inView(el, h))) return;
    grid._deal = true;
    grid.setAttribute("data-reveal-skip", "");
    const n = cards.length;
    const hoek = (i) => KAART_WAAIER[i % KAART_WAAIER.length];
    // De stickers pas als alle kaarten liggen, anders plakken ze op een plek waar straks tekst staat
    const zone = grid.closest("[data-sticker-zone]");
    let los = () => {};
    if (zone && !zone._stickerWait) zone._stickerWait = new Promise((resolve) => { los = resolve; });
    const klaar = (list) => {
      gsap.set(list, { clearProps: "transform,zIndex,opacity,visibility" });
      list.forEach((el) => { el._ligt = true; });
      if (cards.every((el) => el._ligt)) los();
    };
    gsap.set(cards, { autoAlpha: 0 });
    // Alleen z-index: in een grid werkt die zonder position (en met position gaan de left en top van .is--1 meedoen)
    cards.forEach((el, i) => gsap.set(el, { zIndex: n - i }));

    if (cards[1].offsetTop < cards[0].offsetTop + cards[0].offsetHeight / 2) {
      ScrollTrigger.create({ trigger: grid, start: "top 80%", once: true, refreshPriority: -1, onEnter: () => {
        // De stapel ligt midden op de eerste rij
        const mx = grid.clientWidth / 2;
        const my = cards[0].offsetTop + cards[0].offsetHeight / 2;
        const links = grid.offsetParent === cards[0].offsetParent ? grid.offsetLeft : 0;
        const x = (i) => links + mx - (cards[i].offsetLeft + cards[i].offsetWidth / 2);
        const y = (i) => my - (cards[i].offsetTop + cards[i].offsetHeight / 2);
        const tl = gsap.timeline({ onComplete: () => klaar(cards) });
        tl.fromTo(cards, { x, y: (i) => y(i) + vh() * 0.45, rotation: (i) => hoek(i) * 2.4, autoAlpha: 1 },
          { y, rotation: hoek, duration: 0.6, ease: "power3.out", stagger: { each: 0.045, from: "end" } }, 0);
        // Delen: elke kaart gaat met een boogje naar zijn plek en komt recht te liggen
        cards.forEach((el, i) => {
          const at = 0.58 + i * 0.1;
          tl.to(el, { x: 0, duration: 0.75, ease: "power3.inOut" }, at)
            .to(el, { y: 0, duration: 0.75, ease: "power2.inOut" }, at)
            .to(el, { rotation: 0, duration: 0.85, ease: "power3.inOut" }, at);
        });
      } });
      return;
    }
    cards.forEach((el, i) => ScrollTrigger.create({ trigger: el, start: "top 88%", once: true, refreshPriority: -1, onEnter: () => {
      const van = i ? -(el.offsetTop - cards[i - 1].offsetTop) * 0.55 : 90;
      gsap.fromTo(el, { y: van, rotation: hoek(i) * 0.9, autoAlpha: 1 }, { y: 0, rotation: 0, duration: 0.85, ease: "power3.out", onComplete: () => klaar([el]) });
    } }));
  });
}

function initKaartHover(c) {
  if (reducedMotion || !hoverMQ.matches || !c) return;
  c.querySelectorAll(".blok_kaarten").forEach((grid) => {
    if (grid._kaartHover) return;
    const cards = kaartenVan(grid);
    let actief = null;
    let r = null;
    let tilt = null;
    let terug = null;
    const vrij = () => !grid._deal || cards.every((el) => el._ligt);
    const rust = () => {
      if (!actief) return;
      const nr = actief.querySelector(".blok_kaart_kop > h3");
      tilt?.x.tween.kill();
      tilt?.y.tween.kill();
      terug = gsap.to(cards, { x: 0, y: 0, scale: 1, rotation: 0, rotationX: 0, rotationY: 0, duration: 0.7, ease: "power3.out", overwrite: "auto",
        onComplete: () => gsap.set(cards, { clearProps: "transform,zIndex" }) });
      if (nr) gsap.to(nr, { y: 0, rotation: 0, scale: 1, duration: 0.5, ease: "power3.out", overwrite: "auto" });
      actief = r = tilt = null;
    };
    const pak = (el) => {
      rust();
      // Meteen door naar de volgende kaart: het terugleggen niet afmaken
      terug?.kill();
      actief = el;
      r = { l: el.offsetLeft, t: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
      gsap.set(cards, { zIndex: (i) => (cards[i] === el ? 2 : 1), transformPerspective: 1100 });
      gsap.to(el, { x: 0, y: -10, scale: 1.025, rotation: 0, duration: 0.5, ease: "back.out(1.7)", overwrite: "auto" });
      cards.forEach((k) => {
        if (k === el) return;
        const dx = k.offsetLeft + k.offsetWidth / 2 - (r.l + r.w / 2), dy = k.offsetTop + k.offsetHeight / 2 - (r.t + r.h / 2);
        const d = Math.hypot(dx, dy) || 1;
        gsap.to(k, { x: (dx / d) * KAART_OPZIJ, y: (dy / d) * KAART_OPZIJ, rotation: Math.sign(dx) * 0.6, scale: 1, rotationX: 0, rotationY: 0, duration: 0.6, ease: "power3.out", overwrite: "auto" });
      });
      const nr = el.querySelector(".blok_kaart_kop > h3");
      if (nr) gsap.fromTo(nr, { y: 0, rotation: 0, scale: 1 }, { keyframes: [
        { y: -9, rotation: -7, scale: 1.08, transformOrigin: "0% 100%", duration: 0.16, ease: "power2.out" },
        { y: 0, rotation: 0, scale: 1, duration: 0.55, ease: "bounce.out" },
      ], overwrite: "auto" });
      const q = { duration: 0.5, ease: "power3.out" };
      tilt = { x: gsap.quickTo(el, "rotationX", q), y: gsap.quickTo(el, "rotationY", q) };
    };
    const move = (e) => {
      if (e.pointerType !== "mouse" || c._leaving || !vrij()) return;
      const el = e.target.closest(".blok_kaart");
      if (!el) { rust(); return; }
      if (el !== actief) pak(el);
      const b = grid.getBoundingClientRect();
      const o = grid.offsetParent === el.offsetParent ? { l: grid.offsetLeft, t: grid.offsetTop } : { l: 0, t: 0 };
      const px = gsap.utils.clamp(0, 1, (e.clientX - (b.left + r.l - o.l)) / r.w), py = gsap.utils.clamp(0, 1, (e.clientY - (b.top + r.t - o.t)) / r.h);
      tilt.x((0.5 - py) * 2 * KAART_TILT * 0.7);
      tilt.y((px - 0.5) * 2 * KAART_TILT);
    };
    grid.addEventListener("pointermove", move, { passive: true });
    grid.addEventListener("pointerleave", rust);
    grid._kaartHover = () => {
      grid.removeEventListener("pointermove", move);
      grid.removeEventListener("pointerleave", rust);
      gsap.killTweensOf(cards, "x,y,scale,rotationX,rotationY");
      grid._kaartHover = null;
    };
  });
}

// CASE-STICKER — boven een case hangt een ronde sticker "Bekijk case" aan je cursor. Hij zwaait mee met je
// beweging en popt erop en eraf zoals elke sticker. Alleen boven iets dat echt ergens naartoe linkt (of met
// data-cursor-sticker="tekst"), en niet boven een knop. Eén element voor de hele site, via delegatie.
const CURSOR_TARGETS = "[data-cursor-sticker], .werk_card, .case_next, .case_next_mini, .card-stack__item, .dropping-stack-card";
const PLAY_ICON = '<svg viewBox="0 0 17 19"><path d="M1.5 1.5v16l14-8z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
let hideCursorSticker = () => {};
function initCursorSticker() {
  if (reducedMotion || !hoverMQ.matches || document.querySelector(".cursor-sticker")) return;
  const el = document.createElement("div");
  el.className = "cursor-sticker";
  el.setAttribute("aria-hidden", "true");
  el.innerHTML = '<span class="cursor-sticker__text"></span>';
  document.body.appendChild(el);
  const text = el.firstElementChild;
  gsap.set(el, { xPercent: -50, yPercent: -50, scale: 0, rotation: -10 });
  const xTo = gsap.quickTo(el, "x", { duration: 0.5, ease: "power3.out" });
  const yTo = gsap.quickTo(el, "y", { duration: 0.5, ease: "power3.out" });
  const rTo = gsap.quickTo(el, "rotation", { duration: 0.7, ease: "power3.out" });
  let target = null;
  let lastX = null;
  let shown = false;
  const linked = (t) => {
    const a = t.matches("a[href]") ? t : t.closest("a[href]") || t.querySelector("a[href]");
    const href = a?.getAttribute("href");
    return !!href && href !== "#";
  };
  const show = (t) => {
    // Boven een casefilm: het playteken, net als op de sticker zelf
    if (t.querySelector(":scope > .case_film_sticker")) text.innerHTML = PLAY_ICON;
    else text.textContent = t.getAttribute("data-cursor-sticker") || "Bekijk case";
    shown = true;
    gsap.to(el, { scale: 1, duration: 0.5, ease: "back.out(2.2)", overwrite: "auto" });
  };
  const hide = () => {
    target = null;
    if (!shown) return;
    shown = false;
    gsap.to(el, { scale: 0, duration: 0.22, ease: "power2.in", overwrite: "auto" });
  };
  hideCursorSticker = hide;
  document.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    if (lastX === null) gsap.set(el, { x: e.clientX, y: e.clientY });
    xTo(e.clientX);
    yTo(e.clientY);
    // Zwaait mee met de beweging, rust op een kleine scheve hoek (zoals hij geplakt is)
    rTo(gsap.utils.clamp(-22, 22, (e.clientX - (lastX ?? e.clientX)) * 0.9) - 10);
    lastX = e.clientX;
    const t = e.target.closest?.(CURSOR_TARGETS);
    const ok = !!t && !document.documentElement.classList.contains("is-transitioning") &&
      (t.hasAttribute("data-cursor-sticker") || linked(t)) && !e.target.closest(".button-052, button, input, textarea, select");
    if (ok && t !== target) { target = t; show(t); }
    else if (!ok && target) hide();
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", hide);
  window.addEventListener("blur", hide);
}

// FOOTERLOGO — beweeg over "stercq." en de letter onder je muis springt op en stuitert terug
// (zoals de letters in de preloader). Via delegatie: werkt na elke paginawissel vanzelf.
function initWordmarkHop() {
  if (reducedMotion || !hoverMQ.matches) return;
  let wrap = null;
  let rects = null;
  let last = -1;
  document.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const w = e.target.closest?.(".footer_large_logo_wrap");
    if (!w) { wrap = null; last = -1; return; }
    const wm = w._wordmark;
    if (!wm || wm.tl?.isActive() || !wm.played) return;
    if (w !== wrap) { wrap = w; rects = wm.letters.map((l) => l.getBoundingClientRect()); last = -1; }
    const i = rects.findIndex((r) => e.clientX >= r.left && e.clientX <= r.right);
    if (i < 0 || i === last) return;
    last = i;
    const l = wm.letters[i];
    const u = headerLogoUnits(wm);
    gsap.to(l, { keyframes: [
      { y: l._y0 - rects[i].height * 0.16 * u, duration: 0.16, ease: "power2.out" },
      { y: l._y0, duration: 0.6, ease: "bounce.out" },
    ], overwrite: "auto" });
  }, { passive: true });
}

// Alleen deze container opruimen: de nieuwe pagina staat er tijdens de wissel al naast
function killPageTriggers(container) {
  ScrollTrigger.getAll().forEach((st) => {
    const trigger = st.trigger;
    if (!trigger || container.contains(trigger)) st.kill();
  });
}

// Opruimen als losse stappen: na een paginawissel elk in een eigen rustig moment (zie idleSteps)
function destroyPageSteps(container, { triggers = true } = {}) {
  if (!container) return [];
  return [
    () => destroyMarqueeScrollDirection(container),
    () => destroyOffscreenPause(container),
    () => destroyLoops(container),
    () => destroyBrandfilm(container),
    () => destroyCaseStats(container),
    ...(triggers ? [() => killPageTriggers(container)] : []),
    () => destroyAccordionCSS(container),
    () => destroyFormValidate(container),
    () => destroyEyes(container),
    () => destroyReviewTalk(container),
    () => destroyStackedCardsSlider(container),
    () => destroyStickerZones(container),
    () => destroyDarkScenes(container),
    () => destroyColorScenes(container),
    () => destroyStatePins(container),
    () => destroyCaseStories(container),
    () => destroyWordmarkIn(container),
    () => destroyDurf(container),
    () => destroyPassShrink(container),
    () => destroyStackAway(container),
    () => destroyStackText(container),
    () => destroyCaseHover(container),
    () => container.querySelectorAll(".blok_kaarten").forEach((grid) => grid._kaartHover?.()),
  ];
}

function destroyPage(container, opts) {
  destroyPageSteps(container, opts).forEach((fn) => fn());
}

// Een rij klusjes in rustige momenten: zoveel per keer als er tijd is, nooit alles in één blok
function idleSteps(steps) {
  const run = (deadline) => {
    while (steps.length) {
      steps.shift()();
      if (!deadline || deadline.didTimeout || deadline.timeRemaining() < 8) break;
    }
    if (steps.length) whenIdle(run);
  };
  if (steps.length) whenIdle(run);
}

// Na het volgende frame (het scherm is dan bijgewerkt), voor werk dat net niet meteen hoeft
const nextFrame = (fn) => requestAnimationFrame(() => requestAnimationFrame(fn));

// ==========================================================
// TRANSITIE-ENGINE (data-tr) — overgezet uit "Stercq Showcase animaties.html"
// Geen overlay: alles wat in beeld staat gaat op zijn eigen manier weg,
// de nieuwe pagina bouwt zich op met één veegrand over de kleurvlakken.
//
// data-tr="lines"    tekst, valt per regel in zijn masker (SplitText)
// data-tr="chars"    tekst per letter
// data-tr="slide"    knoppen/kleine blokken, schuiven in hun masker
// data-tr="line"     lijnen, schalen in/uit
// data-tr="pop"      kleine elementen, poppen
// data-tr="sticker"  stickers, worden erop geplakt / poppen eraf met draai
// data-tr="media"    beelden — data-in="wipe|pop|slap|drop", data-out="wipe|pop|drop"
// data-tr="wipe"     gekleurde secties, de veegrand loopt hierover
// data-header-theme="light|dark" op de container → html[data-header-theme] voor de header-CSS
// data-tr-hidden / data-tr-defer op een wrapper: niet meenemen in leave / enter
// ==========================================================

// TRANSITIELIJST — welke animatie elk element krijgt, op class, zodat er in Webflow
// niets per element hoeft. Een data-tr die je in Webflow zelf zet wint altijd;
// data-tr="none" zet een element uit. Eerste match wint.
// [selector, data-tr, data-in, data-out]
const TR_MAP = [
  [".button-052", "pop"],
  // Case: de stappen, de kaarten en de stickers (op desktop in de strook, zie CASE)
  [".case_step .number_ladder, .case_next_arrow", "pop"],
  [".case_text > h2, .case_text > .text_main, .case_step > .text_main, .case_step_head > h5, .case_step_head > h3, " +
   ".case_panel.is--volgende > h2, .case_next_title, .case_next_text, .case_cta > h2, .case_cta > .text_main, .case_next_mini_text", "lines"],
  [".case_sticker", "sticker"],
  [".case_hero_media .case_card", "media", "depth", "pop"],
  [".case_collage .case_card, .case_step .case_card, .case_next_mini .case_card, .case_next, .case_nex", "media", "slap", "pop"],
  // Rijen (FAQ, contactformulier, nieuwsbriefveld): het blok drijft omhoog, de kop valt per regel in zijn
  // masker, het nummer of icoontje popt. Geen clip-path: dat paste niet bij de rest.
  [".contact_step_number, .accordion-css__item-icon", "pop"],
  [".contact_step_label, .accordion-css__item-h3", "lines"],
  [".contact_step_body, .form-field-group[data-validate]", "media", "float", "float"],
  // FAQ: per vraag tekent de lijn eronder zich van links naar rechts, de vraag valt per regel in zijn masker
  // en het pijlvakje popt. Weg: de vraag valt eruit, de lijn trekt zich terug naar rechts.
  [".accordion-css__item-h3", "lines"],
  [".accordion-css__item-top", "media", "rule", "unrule"],
  // Durfladder: per trede het nummer, de kop en de tekst (niet de tekst in een review: die gaat als geheel)
  [".number_ladder, [data-durf-nummer]", "pop"],
  ["[data-durf-step] h2:not(.review *), [data-durf-step] .text_main:not(.review *)", "lines"],
  // Basisblokken (Kop, Kop + tekst, 2 kolommen, Drie punten, Opsomming, Tekst + beeld): koppen en tekst
  // vallen per regel in, de blokjes van de opsomming poppen, het beeld veegt open zoals de andere beelden
  [".is--tussenkop h2, .blok_stack > h2, .blok_stack > .text_main, .blok_stack > .text_large, .blok_split > h2, .blok_split > .text_main, " +
   ".blok_punt > h4, .blok_punt > .text_main, .blok_lijst_item > .text_main", "lines"],
  [".blok_dot", "pop"],
  [".blok_beeld", "media", "wipe", "wipe"],
  // Kaarten (4): een kaart met een alinea schuift rustig in, zonder veren; de tekst erin gaat mee als geheel.
  // Werkwijze: per stap popt het nummer en valt de tekst per regel in (de lijn: zie initBlokStappen)
  [".blok_kaart_kop > h3", "pop"],
  [".blok_kaart_kop > h5, .blok_kaart > .blok_tekst", "lines"],
  [".blok_kaart", "media", "float", "wipe"],
  [".blok_stap_nr", "pop"],
  [".blok_stap_kop > h5, .blok_stap > .blok_tekst", "lines"],
  [".hero_section h1, .hero_section .text_main, .work_container > h2, .card-stack__item-h, .card-stack__item-p, .dropping-stack-card__h, .dropping-stack-card__p, " +
   ".text_wrap_resultaten h3, .text_wrap_review h2, .faq_wrap .text_wrap h2, .cta_items_wrap .text_main, " +
   ".werk_card > h4, .werk_card > .text_main, .heading_wrap :is(h1, h3), .contact_hero_wrap :is(h1, h2), .contact_list .text_main, ._404 :is(h1, h2), .text_main-2, " +
   ".slogan_wrap_footer .text_main", "lines"],
  [".hero_section.werk, .card-stack__item, .dropping-stack__item, ._100vh_sectie, .purple_bg, .sidebar, .color_container, footer.footer", "wipe"],
  // Werk: de cases komen uit de diepte naar voren (zoals bij scrollen)
  [".werk_img", "media", "depth", "wipe"],
  [".cta_items_wrap .icon-embed-custom-7", "sticker"],
  // Kop met label (nieuwsbrief "Blijf op de hoogte"): regels vallen, het label wordt erop geplakt
  [".cta_items_wrap h2, .gtn_wrap h2, [data-tag-title]", "tag"],
  // De koppen-stapel ("Maak kennis met"): erop geplakt zoals de ladder bij de nieuwsbrief. Op de binnenste
  // laag, want .stack-cards krimpt al als je erlangs scrolt
  [".stacked-cards__stack", "sticker"],
  // Footer: de tekst valt per regel, net als op de rest van de pagina; het zwarte vlak veegt erna weg
  ["footer.footer .text_main, footer.footer .text_small", "lines"],
  [".result", "media", "slap", "pop"],
  [".bord_kaart", "media", "slap", "pop"],
  // Ballonnen schuiven rustig in, bij de wissel net als bij scrollen (Durfladder, case)
  [".review", "media", "float", "float"],
  // De boog boven de footer: de kaarten zelf, in willekeurige volgorde (zoals bij scrollen)
  [".radial-cards-marquee .demo-card", "media", "pop", "pop"],
  // Brandfilm (home): het blok komt als één geheel uit de diepte naar voren, net als de cases (een veeg sneed door
  // de drie bewegende video's heen). Staat het, dan wordt de sticker erop geplakt. Bij een wissel veegt het mee weg.
  [".brand_movie_sticker", "sticker"],
  [".brand_movie", "media", "depth", "wipe"],
  [".marquee-advanced, .werk_img, " +
   ".rich_text, .document_list_small", "media", "wipe", "wipe"],
];

// Nieuwsbrief: het laatste woord van de kop wordt het paarse label ("zeker?", "hoogte"), zoals in het ontwerp.
// Alleen in een blok met een formulier, en niet als er in Webflow al een label in de kop staat. Vóór het
// splitsen, zodat de kop-animatie (tag-title) het label erop plakt.
function labelLastWord(c) {
  c.querySelectorAll(".cta_items_wrap h2").forEach((h) => {
    if (!h.closest(".cta_items_wrap")?.querySelector("form")) return;
    if (h.querySelector(".text-span-2, .name_rotate, [data-tag]")) return;
    const walker = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
    let last = null;
    while (walker.nextNode()) if (walker.currentNode.nodeValue.trim()) last = walker.currentNode;
    const m = last?.nodeValue.match(/^([\s\S]*?)(\S+)(\s*)$/);
    if (!m) return;
    const tag = document.createElement("span");
    tag.className = "name_rotate";
    tag.setAttribute("data-tag", "");
    tag.textContent = m[2];
    last.nodeValue = m[1];
    last.after(tag);
    if (m[3]) tag.after(document.createTextNode(m[3]));
  });
}

// Een paginakop van één woord met een streepje ("E-commerce") hoort op één regel te blijven (zie .is--een-regel)
function keepOneLine(c) {
  c.querySelectorAll("h1").forEach((h) => {
    if (/^\S+-\S+$/.test(h.textContent.trim())) h.classList.add("is--een-regel");
  });
}

// Het filmblok op home: rechtsonder plakt de ronde sticker "Bekijk showreel" (zelfde als "Bekijk case"), zodat je ziet
// dat je hem kunt openen, ook op een telefoon. Met de muis erboven neemt de cursor-sticker het over (zie global.css).
// Andere tekst: data-cursor-sticker="..." op het blok in Webflow.
const SHOWREEL_LABEL = "Bekijk showreel";
function markShowreel(c) {
  c.querySelectorAll(".brand_movie[data-brandfilm]").forEach((block) => {
    if (block.querySelector(".brand_movie_sticker") || !Object.keys(bfFilms(block)).length) return;
    const label = block.getAttribute("data-cursor-sticker") || SHOWREEL_LABEL;
    block.setAttribute("data-cursor-sticker", label);
    const mark = document.createElement("div");
    mark.className = "brand_movie_sticker is--showreel";
    mark.setAttribute("aria-hidden", "true");
    mark.innerHTML = '<div class="showreel_sticker"><span class="cursor-sticker__text"></span></div>';
    mark.querySelector("span").textContent = label;
    block.appendChild(mark);
  });
}

// Cases met een film: dezelfde ronde sticker, midden op het beeld en met alleen een playteken, op het hoofdbeeld en op beeld 1, in plaats van het muisicoon.
// Pas na tidyCase: die zet de film in het hoofdbeeld en haalt lege filmblokken weg.
const CASE_FILM_LABEL = "Bekijk film";   // alleen nog om de cursor-sticker aan te zetten, die toont hier het playteken
function markCaseFilm(c) {
  c.querySelectorAll(".case_card[data-brandfilm]").forEach((block) => {
    if (block.querySelector(".case_film_sticker") || !Object.keys(bfFilms(block)).length) return;
    const label = block.getAttribute("data-cursor-sticker") || CASE_FILM_LABEL;
    block.setAttribute("data-cursor-sticker", label);
    block.querySelector(".open_vid")?.remove();
    const mark = document.createElement("div");
    mark.className = "case_film_sticker";
    mark.setAttribute("aria-hidden", "true");
    mark.innerHTML = `<div class="showreel_sticker">${PLAY_ICON}</div>`;
    block.appendChild(mark);
  });
}

function applyTrMap(c) {
  markShowreel(c);
  keepOneLine(c);
  labelLastWord(c);
  tidyCase(c);
  markCaseFilm(c);
  tidyCaseLists(c);
  fillCaseStickers(c);
  sizeCaseStickers(c);
  bindCaseStickerResize();
  initRollLinks(c);
  markStatesList(c);
  c._trApplied = true;
  TR_MAP.forEach(([selector, tr, inType, outType]) => {
    c.querySelectorAll(selector).forEach((el) => {
      if (el.hasAttribute("data-tr")) return;
      el.setAttribute("data-tr", tr);
      if (inType) el.setAttribute("data-in", inType);
      if (outType) el.setAttribute("data-out", outType);
    });
  });
  markLoose(c);
}

const rnd = gsap.utils.random;
// Eén bewegingstaal voor alles wat bij het scrollen binnenkomt (zoals Bodak: rustig en overal hetzelfde).
// Tekst en beeld: REVEAL_EASE. Kleine dingen (knoppen, stickers, labels) poppen met een kleine overshoot.
const REVEAL_DUR = 0.9;
const REVEAL_EASE = "power4.out";
const REVEAL_STAGGER = 0.07;
const POP_EASE = "back.out(1.4)";

// ==========================================================
// BEWEGINGSTAAL — per type één binnenkomst. De paginawissel (setInitialStates/pageIn) en de scroll-reveals
// (revealEl) gebruiken allebei deze lijst: hetzelfde element komt overal precies hetzelfde binnen, of je nu
// van een andere pagina komt of ernaartoe scrolt. De wissel bepaalt alleen het moment (de choreografie).
// Stickers, labels en ballonnen worden erop geplakt; kaarten poppen; tekst valt per regel in zijn masker.
// ==========================================================
const isMediaEl = (el) => el?.getAttribute?.("data-tr") === "media";
const IN = {
  lines: { from: () => ({ yPercent: -LINE_OUT }), to: () => ({ yPercent: 0, duration: REVEAL_DUR, ease: REVEAL_EASE }), each: REVEAL_STAGGER, max: 0.26 },
  chars: { from: () => ({ yPercent: -112 }), to: () => ({ yPercent: 0, duration: REVEAL_DUR, ease: REVEAL_EASE }), each: 0.03, max: 0.22 },
  slide: { from: () => ({ yPercent: -125 }), to: () => ({ yPercent: 0, duration: 0.8, ease: REVEAL_EASE }), each: 0.05, max: 0.2 },
  line: { from: () => ({ scaleX: 0, transformOrigin: "left center" }), to: () => ({ scaleX: 1, duration: REVEAL_DUR, ease: REVEAL_EASE }), each: 0.06, max: 0.24 },
  // De lijn onder een rij (FAQ) is een achtergrond van de rij zelf (global.css): --rule van 0 naar 1
  rule: { from: () => ({ "--rule": 0, "--rule-at": "left" }), to: () => ({ "--rule": 1, duration: REVEAL_DUR, ease: REVEAL_EASE }), each: 0.06, max: 0.2 },
  pop: {
    // Zonder CSS-overgang tijdens het poppen: het FAQ-pijlvakje (en knoppen) hebben een transition op transform,
    // en die liep achter GSAP aan (het vakje kwam traag en scheef binnen)
    from: (el) => ({ scale: 0, rotation: base(el) + (isMediaEl(el) ? rnd(-8, 8) : 0), transition: "none" }),
    // clearProps: daarna neemt de transform uit Webflow/CSS het weer over (het FAQ-pijltje draait met
    // transform bij open; een achtergebleven inline transform van GSAP hield hem vast), en de overgang ook
    to: (el) => ({ scale: 1, rotation: base(el), duration: 0.6, ease: "back.out(1.8)", clearProps: "transform,transition" }), each: 0.05, max: 0.22,
  },
  sticker: {
    from: (el) => ({ scale: 1.5, autoAlpha: 0, rotation: base(el) + rnd(-20, 20) }),
    to: (el) => ({ scale: 1, autoAlpha: 1, rotation: base(el), duration: 0.5, ease: "back.out(2.2)" }), each: 0.07, max: 0.25,
  },
  slap: {
    from: (el) => ({ scale: 1.25, autoAlpha: 0, rotation: base(el) + rnd(-8, 8) }),
    to: (el) => ({ scale: 1, autoAlpha: 1, rotation: base(el), duration: 0.55, ease: "back.out(1.8)" }), each: 0.08, max: 0.24,
  },
  wipe: { from: () => ({ clipPath: "inset(0% 0% 100% 0%)" }), to: () => ({ clipPath: "inset(0% 0% 0% 0%)", duration: REVEAL_DUR, ease: "power3.inOut", clearProps: "clipPath" }), each: 0.06, max: 0.2 },
  unfold: { from: () => ({ clipPath: "inset(0% 100% 0% 0%)" }), to: () => ({ clipPath: "inset(0% 0% 0% 0%)", duration: REVEAL_DUR, ease: REVEAL_EASE, clearProps: "clipPath" }), each: 0.06, max: 0.2 },
  drop: {
    from: (el) => ({ y: -vh() * 0.85, rotation: base(el) + rnd(-25, 25) }),
    to: (el) => ({ y: 0, rotation: base(el), duration: 1, ease: "bounce.out" }), each: 0.08, max: 0.3,
  },
  rise: { from: () => ({ y: RISE_FROM }), to: () => ({ y: 0, duration: REVEAL_DUR, ease: REVEAL_EASE }), each: 0.1, max: 0.3 },
  float: { from: () => ({ y: "1.25rem", autoAlpha: 0 }), to: () => ({ y: 0, autoAlpha: 1, duration: REVEAL_DUR, ease: REVEAL_EASE, clearProps: "transform,opacity,visibility" }), each: 0.06, max: 0.24 },
};

// Eraf poppen (stickers, labels, kaarten, ballonnen): heel even aanzetten, dan klein met een draai.
// Kort, zodat ze weg zijn voordat een veegrand eroverheen komt (anders sneed de veeg ze doormidden).
function popOff(tl, els, at) {
  if (!els.length) return;
  // Zichtbaar vanaf het eerste frame: korte zwelling, dan meteen krimpen (geen lange aanloop)
  tl.to(els, { keyframes: [
    { scale: 1.14, rotation: () => "+=" + rnd(-6, 6), duration: 0.07, ease: "power2.out" },
    { scale: 0, rotation: () => "+=" + rnd(-30, 30), duration: 0.2, ease: "power2.inOut" },
  ], stagger: { each: each(els.length, 0.02, 0.06), from: "random" }, overwrite: "auto" }, at);
}

// Kop met een label erin (nieuwsbrief: "hoogte"): de regels vallen in, dan gaan de maskers open en wordt
// het label erop geplakt (de sticker-binnenkomst). Zonder autoSplit: na het plakken staan de maskers open.
function splitTagTitle(el) {
  if (!el._split && window.SplitText) el._split = SplitText.create(el, { type: "lines", mask: "lines", linesClass: "tr-line" });
  return el._split?.lines || [];
}
function prepTagTitle(el) {
  const lines = splitTagTitle(el);
  if (lines.length) gsap.set(lines, IN.lines.from());
  const tag = tagOf(el);
  if (tag) gsap.set(tag, { autoAlpha: 0 });
}
function tagTitleIn(el, tl, at, { ladder: withLadder = true } = {}) {
  const lines = splitTagTitle(el);
  const tag = tagOf(el);
  const ladder = withLadder ? ladderOf(el) : null;
  const masks = lines.map((l) => l.parentElement).filter((m) => m && m !== el);
  if (tag) gsap.set(tag, { autoAlpha: 0 });
  if (lines.length) tl.fromTo(lines, IN.lines.from(), { ...IN.lines.to(), stagger: IN.lines.each }, at);
  tl.call(() => masks.forEach((m) => { m.style.clipPath = "none"; }), null, at + 0.55);
  if (tag) tl.fromTo(tag, IN.sticker.from(tag), IN.sticker.to(tag), at + 0.55);
  if (ladder) tl.fromTo(ladder, IN.sticker.from(ladder), IN.sticker.to(ladder), at + 0.8);
  return tl;
}

// De groepen van de binnenkomst: dezelfde indeling voor de wissel en voor het scrollen
function inGroups(p) {
  const kinds = [...new Set(p.media.map((el) => el.getAttribute("data-in") || "wipe"))];
  const media = (k) => p.media.filter((el) => (el.getAttribute("data-in") || "wipe") === k);
  const groups = [["lines", p.lines], ["chars", p.chars], ["tag", p.tag], ["line", p.line], ["slide", p.slide],
    ["pop", [...media("pop"), ...p.pop]], ["sticker", p.sticker]];
  kinds.filter((k) => k !== "pop").forEach((k) => groups.push([k, media(k)]));
  return groups.filter(([type, els]) => els.length && (IN[type] || type === "depth" || type === "tag"));
}
// GSAP neemt de CSS-rotate over; onthoud die ontwerphoek zodat elke animatie daar weer eindigt
const base = (el) => (el._base != null ? el._base : (el._base = gsap.getProperty(el, "rotation")));
const setIf = (targets, vars) => { if (targets && targets.length) gsap.set(targets, vars); };
const vh = () => window.innerHeight;
const each = (n, per, max) => (n > 1 && n * per > max ? max / n : per);

// Alle lettertypen meteen ophalen, ook het kleine met alleen de + en -. Kwam dat pas binnen op de eerste pagina waar het
// nodig is, dan splitste SplitText elke kop opnieuw, midden in de paginawissel.
document.fonts?.forEach((f) => { if (f.status === "unloaded" && /formula|helvetica/i.test(f.family)) f.load().catch(() => {}); });

const trState = { headerTheme: "light" };
// Geen overlap tussen weggaan en binnenkomen: het klaarzetten van de nieuwe pagina (splitsen, meten, beginstanden)
// kost op een trage telefoon een paar frames. Dat gebeurt nu op het moment dat er niets beweegt, dus zie je het niet.
const LEAVE_OVERLAP = 0;

function inView(el, h = vh(), w = window.innerWidth) {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < h && r.right > 0 && r.left < w;
}

// Wat geen data-tr heeft maar bij het weggaan wel mee moet
const LOOSE_OUT = "[data-eyes], [data-step-sticker], [data-success-sticker], .contact_copy_sticker, .contact_reply, .durf_wolk, .durf_nudge";

// VANGNET — de lijst hierboven kent niet alles (en in Webflow komt er later vast iets bij). Wat daar niet in
// staat krijgt toch een binnenkomst, een scroll-reveal en een uit-animatie: kale tekst valt per regel in zijn
// masker zoals elke kop, de rest (beeld, embeds, tekst met opmaak erin) drijft omhoog. Zo staat er op geen
// enkele plek van geen enkele pagina iets stil terwijl de rest weggaat.
const LOOSE_LEAVES = "h1, h2, h3, h4, h5, h6, p, blockquote, .text_main, img, video, picture, .w-embed, .w-richtext, .button-052, a, input, textarea, select, label";
// Nooit: wat al een animatie heeft, wat de stickerzones zelf neerleggen, verborgen CMS- en formulierstaten
const LOOSE_NEVER = '[data-tr]:not([data-tr="none"]), [data-tr-hidden], .sticker-zone__sticker, .sticker-board__sticker, .sticker-shadow, ' +
  "[data-sticker-library], .sticker_list, .w-dyn-empty, .w-form-done, .w-form-fail, .w-condition-invisible, [data-preloader], .tr-line-mask, [data-cookie]";
// Niet automatisch markeren: blokken met een eigen choreografie (scenes, standen, strook, ladder, stapels, reviews)
const LOOSE_OWN = "[data-scene], ._2_col_wrap, [data-states], .is--states, [data-durf], .case_story, [data-horizontal], [data-stacked-cards], " +
  ".review_wrapper, [data-review-talk], .marquee-advanced, .dropping-stack, .radial-cards-marquee, ._100vh_sectie, [data-reveal], " + LOOSE_OUT;
// Kale tekst (zonder opmaak of links erin) kan veilig per regel gesplitst worden
const plainText = (el) => el.matches("h1, h2, h3, h4, h5, h6, p, blockquote, .text_main") && !el.querySelector("a, span[class], img, svg, .w-embed, input, button");

function markLoose(c) {
  c.querySelectorAll(LOOSE_LEAVES).forEach((el) => {
    if (el.closest(LOOSE_NEVER) || el.closest(LOOSE_OWN)) return;
    // Een blok met al een animatie erin: dan doen de onderdelen het zelf
    if (el.querySelector('[data-tr]:not([data-tr="none"])')) return;
    el.setAttribute("data-tr-auto", "");
    if (plainText(el)) el.setAttribute("data-tr", "lines");
    else {
      el.setAttribute("data-tr", "media");
      el.setAttribute("data-in", "float");
      el.setAttribute("data-out", "float");
    }
  });
}

// Bij het weggaan: wat nu in beeld staat en door niets wordt meegenomen (ook binnen de blokken met een
// eigen choreografie, als die zelf niets doen)
function looseLeaves(c, h, taken) {
  const out = [];
  c.querySelectorAll(LOOSE_LEAVES).forEach((el) => {
    if (el.closest(LOOSE_NEVER) || el.closest(".is--states")) return;
    if (out.some((o) => o.contains(el))) return;
    if (!inView(el, h) || !isShown(el)) return;
    if (taken.some((t) => t === el || t.contains(el) || el.contains(t))) return;
    out.push(el);
  });
  return out;
}

// Alleen wat echt te zien is doet mee met de leave
function isShown(el) {
  const cs = getComputedStyle(el);
  if (cs.visibility === "hidden" || parseFloat(cs.opacity) < 0.05) return false;
  if (gsap.getProperty(el, "scaleX") < 0.05) return false;
  return !(el.style.clipPath || "").includes("100%");
}

// Splitsen kost layout per kop. Bij binnenkomst alleen wat (bijna) in beeld staat;
// de rest pas als hij meedoet aan een leave (ensureSplit in pageOut) of aan een scene.
// Splitst een kop opnieuw (een lettertype dat later binnenkomt, een andere breedte) terwijl hij nog wacht of beweegt:
// de nieuwe regels nemen stand en beweging van de oude over. Anders stond de kop er in één keer, midden in een wissel.
function carryLines(el, oud, nieuw) {
  const enter = el.closest('[data-barba="container"]')?._enter;
  nieuw.forEach((l, i) => {
    const o = oud[Math.min(i, oud.length - 1)];
    const tw = gsap.getTweensOf(o).find((x) => x.vars.yPercent != null && x.progress() < 1);
    const y = gsap.getProperty(o, "yPercent");
    if (!y && !tw) return;
    gsap.set(l, { yPercent: y });
    if (!tw) return;
    const wacht = tw.parent ? tw.startTime() - tw.parent.time() : 0;
    gsap.to(l, { yPercent: tw.vars.yPercent, duration: Math.max(0.2, tw.duration() - tw.time()), delay: Math.max(0, wacht), ease: tw.time() > 0 ? "power3.out" : tw.vars.ease });
  });
  // De binnenkomst die nog moet beginnen, wijst nog naar de oude regels
  if (enter?.lines && oud.some((o) => enter.lines.includes(o))) {
    const at = enter.lines.findIndex((l) => oud.includes(l));
    enter.lines = enter.lines.filter((l) => !oud.includes(l));
    enter.lines.splice(at, 0, ...nieuw);
  }
  gsap.killTweensOf(oud);
}

function splitEl(el) {
  if (!window.SplitText || el._split) return;
  const t = el.getAttribute("data-tr");
  if (t === "lines") {
    let oud = null;
    el._split = SplitText.create(el, {
      type: "lines", mask: "lines", linesClass: "tr-line", autoSplit: true,
      onSplit(self) { if (oud) carryLines(el, oud, self.lines); oud = self.lines.slice(); },
    });
  }
  else if (t === "chars") el._split = SplitText.create(el, { type: "chars", mask: "chars", charsClass: "tr-char" });
}

function ensureSplit(list) {
  list.forEach((el) => {
    const t = el.getAttribute("data-tr");
    if (t === "lines" || t === "chars") splitEl(el);
  });
}

function splitAll(c, { near = true } = {}) {
  if (!window.SplitText) return;
  const h = vh();
  const els = [...c.querySelectorAll('[data-tr="lines"], [data-tr="chars"]')];
  // Eerst alles lezen, dan pas splitsen: anders meet elke kop opnieuw de hele pagina
  const todo = near ? els.filter((el) => { const r = el.getBoundingClientRect(); return r.bottom > -h * 0.25 && r.top < h * 1.25; }) : els;
  todo.forEach(splitEl);
}

function unsplitAll(c) {
  c.querySelectorAll('[data-tr="lines"],[data-tr="chars"]').forEach((el) => {
    if (el._split) { el._split.revert(); el._split = null; }
  });
}

function collect(list, h) {
  const p = { sticker: [], pop: [], lines: [], chars: [], slide: [], line: [], media: [], wipe: [], tag: [] };
  list.forEach((el) => {
    const t = el.getAttribute("data-tr");
    if (t === "lines") (el._split ? el._split.lines : [el]).forEach((l) => { if (inView(l.parentElement, h)) p.lines.push(l); });
    else if (t === "chars") p.chars.push(...(el._split ? el._split.chars : [el]));
    else if (p[t]) p[t].push(el);
  });
  return p;
}

function setHeaderTheme(name) {
  if (name === trState.headerTheme) return;
  trState.headerTheme = name;
  document.documentElement.setAttribute("data-header-theme", name);
}

function headerLine() {
  const header = document.querySelector("[data-header]");
  if (!header) return 0;
  const r = header.getBoundingClientRect();
  return r.top + r.height / 2;
}

// Eén veegrand over alle zichtbare kleurvlakken, in viewport-coördinaten
function sweep(sections, dir, opts = {}) {
  const h = vh();
  const rects = sections.map((s) => s.getBoundingClientRect());
  const from = Math.max(0, Math.min(...rects.map((r) => r.top)));
  const to = Math.min(h, Math.max(...rects.map((r) => r.bottom)));
  const duration = 0.5 * (0.55 + (0.45 * Math.max(0, to - from)) / h);
  const edge = { y: from };
  let passed = false;

  // In procenten van het vlak zelf: een geschaald of gedraaid vlak (de kaartenstapel) knipt in zijn eigen
  // maat, niet in schermpixels. In px bleef er bij scale 0.98 onderaan een reepje van ruim 10px staan.
  const apply = () => {
    rects.forEach((r, i) => {
      const k = r.height ? (gsap.utils.clamp(0, r.height, edge.y - r.top) / r.height) * 100 : 100;
      sections[i].style.clipPath = dir === "out" ? `inset(${k.toFixed(3)}% 0% 0% 0%)` : `inset(0% 0% ${(100 - k).toFixed(3)}% 0%)`;
    });
    if (!passed && opts.onHeader && edge.y >= headerLine()) { passed = true; opts.onHeader(); }
  };

  return gsap.to(edge, {
    y: to, duration, ease: "power2.inOut", onStart: apply, onUpdate: apply,
    onComplete() {
      apply();
      if (!passed && opts.onHeader) opts.onHeader();
      if (dir === "in") sections.forEach((s) => { s.style.clipPath = ""; });
    },
  });
}

// Streepje onder de actieve nav-link schuift mee (desktop)
// [data-nav-indicator] in dezelfde parent als de [data-nav-link]'s
function moveIndicator(url, instant) {
  const indicator = [...document.querySelectorAll("[data-nav-indicator]")];
  if (!indicator.length) return;
  const path = new URL(url, window.location.origin).pathname;
  // [data-nav-link], of anders de links in de desktop-header; links naar "#" tellen niet mee
  const marked = [...document.querySelectorAll("[data-nav-link]")];
  const links = (marked.length ? marked : [...document.querySelectorAll(".header_nav_items_wrapper a")])
    .filter((a) => a.getAttribute("href") && !a.getAttribute("href").startsWith("#") && !a.hash);
  const link = links.find((a) => {
    const p = new URL(a.href, window.location.origin).pathname;
    return p === "/" ? path === "/" : path === p || path.startsWith(p + "/");
  });
  links.forEach((a) => a.classList.toggle("is-active", a === link));
  // Een paarse stip onder de actieve link (in plaats van een streep): springt met een boogje naar de nieuwe
  // pagina, popt weg als je op een pagina zonder link zit
  if (!link) { gsap.to(indicator, { scale: 0, duration: instant ? 0 : 0.3, ease: "back.in(2)", overwrite: "auto" }); return; }
  const x = link.offsetLeft + link.offsetWidth / 2;
  const hidden = gsap.getProperty(indicator[0], "scale") < 0.05;
  if (instant || hidden) {
    gsap.set(indicator, { x, width: "", y: 0 });
    gsap.to(indicator, { scale: 1, duration: instant ? 0 : 0.5, ease: "back.out(2.5)", overwrite: "auto" });
    return;
  }
  gsap.to(indicator, { x, scale: 1, duration: 0.6, ease: "power3.inOut", overwrite: "auto" });
  gsap.to(indicator, { keyframes: [{ y: -7, duration: 0.3, ease: "power2.out" }, { y: 0, duration: 0.3, ease: "power2.in" }] });
}

// CASE-STICKERS — een stickerplek op een case waarvan het CMS-veld leeg is, krijgt een sticker uit de
// stickerbibliotheek ([data-sticker-library]). Per case altijd dezelfde keuze (gezaaid op het adres, dus niet bij
// elk bezoek anders), geen dubbele op één pagina en geen ogen (die tekent de code zelf). Wat in het CMS staat gaat
// altijd voor. data-sticker-random="off" op een plek houdt hem leeg.
function seededRandom(seed) {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}
function fillCaseStickers(c) {
  const slots = [...c.querySelectorAll("img.case_sticker, img[data-case-sticker]")];
  // Leeg: CMS-veld leeg (w-dyn-bind-empty), geen src, of nog het grijze placeholder-plaatje van Webflow
  const isEmpty = (img) => img.classList.contains("w-dyn-bind-empty") || !img.getAttribute("src") ||
    /\/placeholder\.[0-9a-f]+\.svg/.test(img.getAttribute("src"));
  const empty = slots.filter((img) => isEmpty(img) && img.getAttribute("data-sticker-random") !== "off");
  if (!empty.length) return;
  const used = new Set(slots.filter((img) => !isEmpty(img)).map((img) => img.getAttribute("src")));
  const scope = c.querySelector("[data-sticker-library] img") ? c : document;
  const pool = [...new Set([...scope.querySelectorAll("[data-sticker-library] img")]
    .filter((img) => !isEyesSource(img))
    .map((img) => img.getAttribute("src"))
    .filter((src) => src && !used.has(src)))];
  if (!pool.length) return;
  // Zaad: het adres van de case (bij een wissel is location al het nieuwe adres)
  const rand = seededRandom(location.pathname);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  empty.forEach((img, i) => {
    img.removeAttribute("srcset");
    img.removeAttribute("sizes");
    img.setAttribute("src", pool[i % pool.length]);
    img.setAttribute("alt", "");
    img.classList.remove("w-dyn-bind-empty");
    img.setAttribute("data-sticker-filled", "");
  });
}

// Maat van de case-stickers: dezelfde regel als de stickers in de zones (basismaat × soort × vorm, kleiner op
// kleinere schermen), zodat ze even groot ogen in plaats van de breedte van hun plek in Webflow te volgen
// (67 tot 207px). Het midden van elke plek blijft waar het in Webflow staat. Basismaat: STICKER_REM, net als
// overal; data-sticker-keep-size op een sticker houdt de Webflow-maat.
const caseStickerImgs = (scope) => [...scope.querySelectorAll("img.case_sticker, img[data-case-sticker]")]
  .filter((img) => !img.hasAttribute("data-sticker-keep-size") && img.getAttribute("src") &&
    !/\/placeholder\.[0-9a-f]+\.svg/.test(img.getAttribute("src")) && !img.classList.contains("w-dyn-bind-empty"));
function sizeCaseStickers(scope) {
  const imgs = caseStickerImgs(scope);
  if (!imgs.length) return;
  const sources = imgs.map((img) => {
    const src = img.getAttribute("src");
    return { img, src, eyes: false, kind: stickerKindOf(img, src) };
  });
  const apply = () => sources.forEach((s) => {
    if (!s.img.isConnected) return;
    // De plek zoals Webflow hem zet (zonder onze eigen maat)
    s.img.style.width = "";
    s.img.style.translate = "";
    const w0 = s.img.offsetWidth;
    const base = stickerRemFor(s.img);
    const r = stickerRatio(s);
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const w = base * rem * stickerSizeScale() * stickerSizeFactor(s);
    s.img.style.width = `${w.toFixed(1)}px`;
    s.img.style.maxWidth = "none";
    s.img.style.height = "auto";
    if (w0) s.img.style.translate = `${((w0 - w) / 2).toFixed(1)}px ${(((w0 - w) * r) / 2).toFixed(1)}px`;
  });
  loadStickerRatios(sources).then(apply);
}
// Bij een andere schermbreedte opnieuw (vóór ScrollTrigger alles opnieuw meet)
let caseStickerResizeBound = false;
function bindCaseStickerResize() {
  if (caseStickerResizeBound) return;
  caseStickerResizeBound = true;
  ScrollTrigger.addEventListener("refreshInit", () => {
    const c = document.querySelector('[data-barba="container"]');
    if (c && caseStickerImgs(c).some((img) => img.style.width)) sizeCaseStickers(c);
  });
}

// HEADERLINKS REPAREREN — op de CMS-templates (case, document) staan de links in de header in Webflow op "#".
// De header blijft bij een wissel staan, dus wie een case direct opent zou de hele sessie een dode menubalk
// houden. Vangnet: een "#"-link krijgt het adres van een link met dezelfde tekst elders op de pagina (de footer
// heeft ze goed); het logo gaat naar home, "contact" naar de contactpagina. Echte oplossing: in Webflow zetten.
function repairHeaderLinks() {
  const header = document.querySelector("[data-header], .header, header");
  if (!header) return;
  const label = (a) => (a.getAttribute("aria-label") || a.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
  const real = [...document.querySelectorAll("a[href]")].filter((a) => {
    const h = a.getAttribute("href").trim();
    return !header.contains(a) && h && !h.startsWith("#") && !h.startsWith("mailto:") && !h.startsWith("tel:");
  });
  const byText = (t) => real.find((a) => label(a) === t);
  const byIncl = (t) => real.find((a) => label(a).includes(t) || new URL(a.href, location.href).pathname.includes(t));
  header.querySelectorAll('a[href="#"], a[href=""], a:not([href])').forEach((a) => {
    if (a.matches("[data-navigation-toggle], [role='button']")) return;
    const t = label(a);
    let found = t && byText(t);
    if (!found && /contact/.test(t)) found = byText("contact") || byIncl("contact");
    if (!found && a.matches(".header_logo_wrapper a, [class*='logo']")) { a.setAttribute("href", "/"); return; }
    if (found) a.setAttribute("href", found.getAttribute("href"));
  });
}

// LETTER-ROL (Osmo "staggering button"): bij hover rolt elke letter naar een kopie eronder, met 0,01 s
// vertraging per letter. De kopie is een text-shadow; alleen de CSS beweegt (zie .roll in global.css).
// De link houdt zijn tekst als aria-label, zodat een schermlezer geen losse letters voorleest.
const ROLL_STEP = 0.01;
function wrapRollText(el) {
  if (!el || el.querySelector(".roll")) return;
  const text = el.textContent.replace(/\s+/g, " ").trim();
  if (!text || el.children.length) return;
  const link = el.closest("a") || el;
  if (!link.hasAttribute("aria-label")) link.setAttribute("aria-label", text);
  const roll = document.createElement("span");
  roll.className = "roll";
  roll.setAttribute("aria-hidden", "true");
  [...text].forEach((ch, i) => {
    const span = document.createElement("span");
    span.textContent = ch;
    span.style.transitionDelay = `${(i * ROLL_STEP).toFixed(2)}s`;
    if (ch === " ") span.style.whiteSpace = "pre";
    roll.appendChild(span);
  });
  el.textContent = "";
  el.appendChild(roll);
}
// Footerlinks: voor het splitsen in regels (SplitText neemt de letters dan gewoon mee)
function initRollLinks(c) {
  c?.querySelectorAll("footer .wrap_in_link > .text_main, [data-roll]").forEach(wrapRollText);
}

// De leave van een pagina: de scenes maken hun eigen uit-animatie (standen, case), die hoort bij de duur.
// Anders zette afterLeave de oude pagina op display: none terwijl die nog halverwege was.
function leaveTimeline(old) {
  const scenes = [freezeDarkScenes(old), freezeColorScenes(old), freezeStatePins(old), freezeCaseStories(old)].flat().filter(Boolean);
  if (caseMorph) return calmOut(old, scenes);
  return pageOut(old, scenes);
}

// Naar de volgende case: alleen de kaart beweegt. De rest blijft staan en vervaagt rustig (het kleine kaartje), of
// verdwijnt gewoon achter het groeiende vlak (de grote kaart). Eerst viel en sprong dan alles tegelijk van de pagina.
const CALM_OUT = 0.4;
function calmOut(c, scenes) {
  scenes.forEach((t) => t.kill?.());
  c._leaving = true;
  c.querySelectorAll("[data-sticker-zone]").forEach((z) => { z._stickerHold = true; });
  const tl = gsap.timeline();
  tl.call(() => setHeaderTheme("light"), null, 0);
  if (caseMorph.cover) tl.to({}, { duration: 0.15 });
  else tl.to(c, { opacity: 0, duration: CALM_OUT, ease: "power1.inOut" }, 0);
  return tl;
}

function pageOut(c, scenes = []) {
  const h = vh();
  const all = [...c.querySelectorAll("[data-tr]")];
  // Alleen wat in beeld staat doet mee (en wordt gemeten); de rest blijft buiten beeld en hoeft niets
  const vis = all.filter((el) => inView(el, h) && isShown(el) && !el.closest("[data-tr-hidden]"));

  const tl = gsap.timeline();
  if (reducedMotion) { tl.to(c, { autoAlpha: 0, duration: 0.2 }); return tl; }

  ensureSplit(vis);
  const p = collect(vis, h);
  // Stickers die de stickerzones zelf neerleggen (board en zwaartekracht) poppen er ook af.
  // Het img binnenin, want de wrapper krijgt elke frame zijn positie van de zone.
  // Eerst alles wat ze zelf nog doen stilzetten (muisreactie, rust-wiebel, een binnenkomst die nog loopt) en
  // de zones niets nieuws meer laten neerleggen; anders kwam er tijdens het weggaan een sticker terug.
  c._leaving = true;
  c.querySelectorAll("[data-sticker-zone]").forEach((z) => { z._stickerHold = true; });
  c.querySelectorAll(".sticker-board__sticker > .sticker-face, .sticker-zone__sticker > .sticker-face").forEach((face) => {
    gsap.killTweensOf(face);
    if (inView(face, h) && parseFloat(gsap.getProperty(face, "opacity")) > 0.05) p.sticker.push(face);
  });
  // Stickers, ogen en beeld zonder data-tr (zoals wat de contactpagina zelf neerzet): ook eraf,
  // anders blijven ze staan tot de oude pagina in één keer weg is
  c.querySelectorAll(LOOSE_OUT).forEach((el) => {
    if (el.closest("[data-tr]") || !inView(el, h) || !isShown(el)) return;
    (el.matches(".contact_reply") ? p.media : p.sticker).push(el);
  });
  // Kop met label (nieuwsbrief): het label popt eraf zoals elke sticker, de maskers gaan weer dicht en de
  // regels vallen eruit zoals elke kop (geen veeg meer: dat was de enige kop die anders wegging)
  p.tag.forEach((el) => {
    const tag = tagOf(el);
    if (tag && isShown(tag)) p.sticker.push(tag);
    splitTagTitle(el).forEach((l) => {
      const m = l.parentElement;
      if (m && m !== el) m.style.clipPath = "";
      if (inView(m, h)) p.lines.push(l);
    });
  });
  const shadows = c.querySelectorAll(".sticker-shadow");
  if (shadows.length) tl.to(shadows, { opacity: 0, duration: 0.15 }, 0);
  scenes.forEach((t) => tl.add(t, 0));
  wordmarkOut(c, tl);
  // Vangnet: wat nu nog nergens bij hoort (ook binnen een scène die zelf niets doet) drijft weg
  // Een opengeklapt antwoord (FAQ) klapt dicht zoals het openging, met de tekst erin. Eerst vielen alleen de letters
  // eruit en bleef het paarse vlak leeg staan tot de pagina weg was.
  const answers = [...c.querySelectorAll('[data-accordion-status="active"] .accordion-css__item-bottom')].filter((el) => inView(el, h));
  if (answers.length) {
    p.lines = p.lines.filter((l) => !answers.some((a) => a.contains(l)));
    tl.fromTo(answers, { clipPath: "inset(0% 0% 0% 0% round 1rem)" }, { clipPath: "inset(0% 0% 100% 0% round 1rem)", duration: 0.4, ease: "power3.inOut" }, 0);
  }
  const taken = [...vis, ...p.sticker, ...p.media, ...answers, ...c.querySelectorAll(WORDMARKS)];
  const loose = looseLeaves(c, h, taken);
  // Wat nog niet binnen is (boven/onder zijn masker) slaan we over, anders schiet het er even doorheen
  const inPlace = (el) => Math.abs(gsap.getProperty(el, "yPercent")) < 50;
  p.lines = p.lines.filter(inPlace); p.chars = p.chars.filter(inPlace); p.slide = p.slide.filter(inPlace);

  // Weggaan is kort en strak (± 0,45 s): alles tegelijk in gang, met hooguit een korte golf erdoor
  // Alles wat erop geplakt is (stickers, labels, ogen) gaat er op één manier af, meteen vanaf het begin
  popOff(tl, p.sticker, 0);
  if (p.pop.length) tl.to(p.pop, { scale: 0, duration: 0.24, ease: "back.in(1.7)", stagger: each(p.pop.length, 0.03, 0.12), overwrite: "auto" }, 0.02);
  if (p.lines.length) tl.to(p.lines, { yPercent: 140, duration: 0.36, ease: "power3.in", stagger: each(p.lines.length, 0.03, 0.16), overwrite: "auto" }, 0.03);
  if (p.chars.length) tl.to(p.chars, { yPercent: 112, duration: 0.36, ease: "power3.in", stagger: each(p.chars.length, 0.02, 0.12) }, 0.03);
  if (p.slide.length) tl.to(p.slide, { yPercent: 125, duration: 0.34, ease: "power3.in", stagger: each(p.slide.length, 0.025, 0.14), overwrite: "auto" }, 0.05);
  if (p.line.length) tl.to(p.line, { scaleX: 0, transformOrigin: "right center", duration: 0.36, ease: "power3.in", stagger: each(p.line.length, 0.025, 0.12) }, 0.05);
  if (loose.length) tl.to(loose, { y: "-0.75rem", autoAlpha: 0, duration: 0.3, ease: "power3.in", stagger: each(loose.length, 0.025, 0.12), overwrite: "auto" }, 0.03);

  if (p.media.length) {
    const out = (k) => p.media.filter((el) => (el.getAttribute("data-out") || "wipe") === k);
    const wipe = out("wipe"), pop = out("pop"), drop = out("drop"), float = out("float"), fold = out("fold"), unrule = out("unrule");
    // De lijn onder een rij trekt zich terug naar rechts (zoals elke lijn weggaat)
    if (unrule.length) tl.set(unrule, { "--rule-at": "right" }, 0.05)
      .to(unrule, { "--rule": 0, duration: 0.36, ease: "power3.in", stagger: each(unrule.length, 0.025, 0.12), overwrite: "auto" }, 0.05);
    // Terugtrekken naar rechts: het spiegelbeeld van unfold (zoals een lijn weggaat)
    if (fold.length) tl.to(fold, { clipPath: "inset(0% 0% 0% 100%)", duration: 0.4, ease: "power3.in", stagger: each(fold.length, 0.04, 0.14), overwrite: "auto" }, 0.08);
    if (float.length) tl.to(float, { y: "-0.75rem", autoAlpha: 0, duration: 0.3, ease: "power3.in", stagger: each(float.length, 0.03, 0.12), overwrite: "auto" }, 0.03);
    if (wipe.length) tl.fromTo(wipe, { clipPath: "inset(0% 0% 0% 0%)" }, { clipPath: "inset(100% 0% 0% 0%)", duration: 0.42, ease: "power3.in", overwrite: "auto" }, 0.05);
    // Kaarten, ballonnen en beeld dat erop geplakt werd: net als de stickers eraf (ook "drop": vallen duurde
    // te lang, de rest was dan al weg)
    popOff(tl, [...pop, ...drop], 0.02);
  }

  // Durfladder: de ladder zakt terug de grond in (het spiegelbeeld van hoe hij binnenkomt), met dezelfde
  // veegrand als de kleurvlakken: alleen het stuk dat in beeld staat, van boven naar beneden
  const rail = c.querySelector("[data-durf-rail]");
  if (rail && inView(rail, h)) tl.add(sweep([rail], "out"), 0.04);
  const hasEls = tl.duration() > 0;
  if (p.wipe.length) tl.add(sweep(p.wipe, "out", { onHeader: () => setHeaderTheme("light") }), hasEls ? 0.14 : 0);
  else tl.call(() => setHeaderTheme("light"), null, 0);
  if (tl.duration() < 0.15) tl.to({}, { duration: 0.15 });
  return tl;
}

function setInitialStates(c) {
  const h = vh();
  const pageTheme = c.getAttribute("data-header-theme") || detectHeaderTheme(c);
  c._pageTheme = pageTheme;

  if (reducedMotion) { gsap.set(c, { autoAlpha: 0 }); c._enter = null; setHeaderTheme(pageTheme); return; }

  const vis = [...c.querySelectorAll("[data-tr]")].filter((el) => !el.closest("[data-tr-defer]") && inView(el, h));
  // Onthouden wat de binnenkomst doet: de scroll-reveals blijven daarvan af (ook als de parallax het straks net onder de rand schuift)
  vis.forEach((el) => { el._entered = true; });
  ensureSplit(vis);
  const p = collect(vis, h);
  c._enter = p;

  // Groepen (de werk-stapel, de boog boven de footer): hun onderdelen komen in hun eigen volgorde binnen,
  // precies zoals bij scrollen (zie REVEAL_GROUPS), in plaats van het blok als geheel
  c._enterGroups = [];
  REVEAL_GROUPS.forEach(([wrapSel, itemSel, order, gap]) => {
    c.querySelectorAll(wrapSel).forEach((wrap) => {
      if (!inView(wrap, h) || wrap.closest("[data-tr-defer]")) return;
      let items = [...wrap.querySelectorAll(itemSel)];
      if (!items.length) return;
      p.media = p.media.filter((el) => el !== wrap && !items.includes(el));
      p.pop = p.pop.filter((el) => !items.includes(el));
      const type = IN[revealType(items[0])] ? revealType(items[0]) : "pop";
      let shown = items.filter(groupItemShown);
      if (order === "random") shown = gsap.utils.shuffle(shown.slice());
      items.forEach((el) => { el._entered = true; gsap.set(el, IN[type].from(el)); });
      wrap._entered = true;
      c._enterGroups.push({ items: [...shown, ...items.filter((el) => !shown.includes(el))], type, gap });
    });
  });

  // Beginstanden uit de bewegingstaal (IN): dezelfde als bij scrollen. Regels reizen verder dan 100%:
  // het masker heeft extra ruimte boven en onder (zie .tr-line-mask)
  inGroups(p).forEach(([type, els]) => {
    if (type === "depth") setIf(els, { autoAlpha: 0 });
    else if (type === "tag") els.forEach(prepTagTitle);
    else els.forEach((el) => gsap.set(el, IN[type].from(el)));
  });
  p.wipe.forEach((s) => { s.style.clipPath = "inset(0% 0% 100% 0%)"; });

  // Eigen momenten van een pagina, die meedoen in de binnenkomst (zie pageIn)
  c._enterExtras = [];
  // Een woordmerk (het footerlogo op een korte pagina, het grote logo op Over ons) dat al in beeld staat:
  // meteen in de choreografie. Anders stond hij er even en verdween en kwam hij pas na afloop.
  c.querySelectorAll(WORDMARKS).forEach((wrap) => {
    if (wrap.getAttribute("data-wordmark") === "none" || !inView(wrap, h)) return;
    const wm = wrap._wordmark || wordmarkLetters(wrap);
    if (!wm) return;
    wrap._wordmark = wm;
    wm.played = true;
    gsap.set(wm.letters, { autoAlpha: 0 });
    const zone = wrap.closest("[data-sticker-zone]");
    if (zone) zone._stickerHold = true;
    c._enterExtras.push((tl, t) => {
      wm.tl = playWordmark(wm, { duration: 0.7, stagger: 0.03 });
      // Pas als de letters staan, de stickers erop
      wm.tl.call(() => { if (zone) { zone._stickerHold = false; zone._stickerRelease?.(); } }, null, Math.max(0.5, wm.tl.duration() - 0.3));
      tl.add(wm.tl, t + 0.1);
    });
  });
  // Durfladder: de ladder groeit omhoog uit de grond, dan springt de kop op de onderste sport
  const rail = c.querySelector("[data-durf-rail]");
  if (rail && inView(rail, h)) {
    const kop = rail.querySelector("[data-durf-kop], img");
    const rr = rail.getBoundingClientRect();
    const shown = Math.max(0, -rr.top);
    gsap.set(rail, { clipPath: `inset(${Math.round(rr.height)}px 0px 0px 0px)` });
    if (kop) gsap.set(kop, { scale: 0 });
    c._enterExtras.push((tl, t) => {
      tl.to(rail, { clipPath: `inset(${Math.round(shown)}px 0px 0px 0px)`, duration: 0.8, ease: "power3.out", clearProps: "clipPath" }, t + 0.05);
      if (kop) tl.to(kop, { scale: 1, duration: 0.55, ease: "back.out(2.4)" }, t + 0.5);
    });
  }

  if (pageTheme === "light" || !p.wipe.length) setHeaderTheme(pageTheme);
}

function pageIn(c) {
  const tl = gsap.timeline();
  gsap.set(c, { autoAlpha: 1 });
  if (reducedMotion || !c._enter) { setHeaderTheme(c._pageTheme || "light"); return tl; }

  const p = c._enter;
  let t = 0;
  // Binnenkomen (± 0,9 s): de kleurvlakken vegen in, de kop valt per regel, dan tekst, knoppen en beeld,
  // en de stickers als laatste. Overal hetzelfde ritme.
  if (p.wipe.length) { tl.add(sweep(p.wipe, "in", { onHeader: () => setHeaderTheme(c._pageTheme) }), 0); t = 0.2; }
  // Wanneer elk type binnenkomt (na de veeg): de kop eerst, dan beeld en tekst, knoppen, de stickers als laatste.
  // Hoe het binnenkomt staat in IN, net als bij scrollen.
  const AT = { lines: 0, chars: 0.05, tag: 0, wipe: 0.1, depth: 0.1, float: 0.1, unfold: 0.1, rule: 0.08, rise: 0.12, drop: 0.05,
    line: 0.15, slide: 0.18, pop: 0.2, slap: 0.22, sticker: 0.35 };
  inGroups(p).forEach(([type, els]) => {
    const at = t + (AT[type] ?? 0.1);
    if (type === "depth") { depthIn(tl, els, at); return; }
    if (type === "tag") { els.forEach((el, i) => tagTitleIn(el, tl, at + i * 0.1, { ladder: false })); return; }
    const m = IN[type];
    const list = type === "sticker" ? gsap.utils.shuffle(els.slice()) : els;
    const st = each(list.length, m.each, m.max);
    list.forEach((el, i) => tl.to(el, m.to(el), Math.max(at + i * st, filmWait(el))));
  });
  (c._enterGroups || []).forEach((g) => g.items.forEach((el, i) => tl.to(el, IN[g.type].to(el), t + 0.15 + i * g.gap)));
  c._enterGroups = null;
  // Eigen momenten van een pagina (footerlogo, de ladder): na de kop
  (c._enterExtras || []).forEach((fn) => fn(tl, t));
  c._enterExtras = null;

  return tl;
}

// De sticker op het filmblok wacht tot het blok (bijna) stilstaat: hoeveel seconden nog
const FILM_STICKER_AFTER = 0.65;
function filmWait(el) {
  const at = el.matches(".brand_movie_sticker") && el.closest(".brand_movie")?._depthAt;
  return at ? Math.max(0, at + FILM_STICKER_AFTER - gsap.ticker.time) : 0;
}

// Uit de diepte naar voren: klein, iets lager en scheef, en het beeld erin zoomt tegengesteld uit.
// Eén versie voor de wissel en het scrollen.
function depthIn(tl, els, at) {
  els.forEach((el, i) => {
    const img = el.querySelector("img");
    const t0 = at + i * 0.08;
    tl.fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.35, ease: "none" }, t0)
      .fromTo(el, { scale: 0.86, y: "3rem", rotation: base(el) + rnd(2, 4) * (Math.random() < 0.5 ? -1 : 1) },
        { scale: 1, y: 0, rotation: base(el), duration: 1.1, ease: REVEAL_EASE }, t0);
    if (img) tl.fromTo(img, { scale: 1.2 }, { scale: 1, duration: 1.3, ease: REVEAL_EASE }, t0);
    if (el.matches(".brand_movie")) {
      el._depthAt = gsap.ticker.time + tl.delay() + t0;
      // Geen transform laten staan: de video erin blijft anders een eigen laag
      tl.set(el, { clearProps: "transform" }, t0 + 1.1);
    }
  });
}

// ==========================================================
// PRELOADER
// Eén keer per bezoek (sessionStorage), op elke pagina waar hij staat:
// 1. de letters van het woordmerk stuiteren één voor één binnen, de punt valt als een balletje
// 2. stickers vallen uit de lucht, stuiteren op het woord en vliegen opzij uit beeld
// 3. de laatste sticker neemt het woord mee naar beneden
// 4. leeg crème: daar begint de gewone binnenkomst van de pagina (en schuift de header erin)
// Klik of toets tijdens het laden: alles gaat sneller.
//
// Webflow: <div data-preloader> (buiten de Barba-container) met daarin <div data-preloader-logo>
// en de stercq-SVG als embed (dezelfde als in de footer, zonder data-sticker-collider).
// Optioneel: data-preloader="always" speelt hem elke keer (testen), net als ?preloader in de url.
// <img data-preloader-sticker> in de preloader kiest zelf de stickers, anders 4 uit de bibliotheek.
// ==========================================================

const PRELOADER_KEY = "stercq-preloader";
const PRELOADER_SPEED = 1.35;
// Trage verbinding: deed deze code er langer dan zoveel ms over om binnen te komen, dan slaan we de intro over.
// Gemeten: 0,3 s op gewone 4G, 0,7 s op matige 4G, 1,5 s of meer op trage. Uit de cache is het bijna 0.
const PRELOADER_SLOW = 1100;
function slowConnection() {
  const entry = performance.getEntriesByType?.("resource").find((e) => /\/stercq\/global(\.min)?\.js/.test(e.name));
  return !!entry && entry.duration > PRELOADER_SLOW;
}

// Op een trage verbinding toont de head-code (Webflow) de pagina al vóór deze code binnen is: html.is-vroeg.
// Dan geen intro, en wat er al staat blijft staan: opnieuw laten binnenkomen zou het eerst weer weghalen.
let shownEarly = false;
function checkShownEarly() {
  window.stercqVroeg?.stop();
  shownEarly = document.documentElement.classList.contains("is-vroeg");
}

function keepShown(c) {
  const h = vh();
  c._pageTheme = c.getAttribute("data-header-theme") || detectHeaderTheme(c);
  c._enter = null;
  c.querySelectorAll("[data-tr]").forEach((el) => { if (inView(el, h)) el._entered = true; });
  REVEAL_GROUPS.forEach(([wrapSel, itemSel]) => c.querySelectorAll(wrapSel).forEach((wrap) => {
    if (!inView(wrap, h)) return;
    wrap._entered = true;
    wrap.querySelectorAll(itemSel).forEach((el) => { el._entered = true; });
  }));
  c.querySelectorAll(WORDMARKS).forEach((wrap) => {
    if (wrap.getAttribute("data-wordmark") === "none" || !inView(wrap, h)) return;
    const wm = wrap._wordmark || wordmarkLetters(wrap);
    if (wm) { wrap._wordmark = wm; wm.played = true; }
  });
}

function hidePreloader(el) {
  document.documentElement.classList.remove("pl-running");
  document.documentElement.classList.add("pl-done");
  if (el) el.style.display = "none";
}

function preloaderSources(el) {
  const own = [...el.querySelectorAll("img[data-preloader-sticker]")];
  if (own.length) return own.map((img) => ({ src: img.currentSrc || img.getAttribute("src"), eyes: false, kind: stickerKindOf(img, img.getAttribute("src")) }));
  const sources = getStickerSources().filter((source) => !source.eyes);
  if (!sources.length) return [];
  const picker = createStickerPicker(el, sources);
  return [["round"], ["wide", "tekst"], ["icoon"], ["round", "tekst"]].map((prefs) => picker.pick(prefs)).filter(Boolean);
}

function startPreloader() {
  const el = document.querySelector("[data-preloader]");
  if (!el) return null;
  const html = document.documentElement;
  const forced = el.getAttribute("data-preloader") === "always" || /[?&]preloader\b/.test(location.search);
  let seen = false;
  try { seen = !!sessionStorage.getItem(PRELOADER_KEY); } catch (e) { /* privémodus: gewoon spelen */ }
  if (forced) html.classList.remove("no-preloader");
  const inEditor = html.classList.contains("w-editor") || window.Webflow?.env?.("editor");
  if (reducedMotion || inEditor || (seen && !forced) || !window.gsap) { hidePreloader(el); return null; }
  if (!forced && (shownEarly || slowConnection())) {
    try { sessionStorage.setItem(PRELOADER_KEY, "1"); } catch (e) { /* niet erg */ }
    hidePreloader(el);
    return null;
  }
  html.classList.add("pl-running");
  // Een logo-embed met een clipPath (zoals het header-logo) knipt de letters af zodra ze bewegen,
  // en zijn id's botsen met die van het logo in de header. Hier is dat niet nodig: weg ermee.
  el.querySelectorAll("svg [clip-path]").forEach((n) => n.removeAttribute("clip-path"));
  el.querySelectorAll("svg clipPath").forEach((n) => n.remove());
  el.querySelectorAll("svg [id]").forEach((n) => n.removeAttribute("id"));
  const wm = wordmarkLetters(el.querySelector("[data-preloader-logo]") || el);
  if (!wm) { hidePreloader(el); return null; }
  try { sessionStorage.setItem(PRELOADER_KEY, "1"); } catch (e) { /* niet erg */ }
  lockScroll();
  // Haperingen (de pagina wordt eronder opgebouwd) niet inhalen met een sprong: de animatie wacht even
  gsap.ticker.lagSmoothing(100, 33);

  const letters = wm.letters;
  const last = letters.length - 1;
  // Waar de letters in rust staan (nu nog, vóór ze verstopt worden): daar landen de stickers straks op.
  // Niet meten als ze al bewegen: dan klopt het net niet en vallen stickers soms door het woord.
  const restRects = letters.map((l) => l.getBoundingClientRect());
  // GSAP beweegt SVG-paden in SVG-eenheden: px omrekenen
  const svgRect = wm.svg.getBoundingClientRect();
  const vb = wm.svg.viewBox.baseVal;
  const u = vb && vb.width ? 1 / Math.min(svgRect.width / vb.width, svgRect.height / vb.height) : 1;
  const px = (n) => n * u;
  const tweens = [];
  // Alles een tikje sneller dan het ontwerp (ruim 3 s was te lang voor je de site ziet): ~2,4 s
  let speed = PRELOADER_SPEED;
  const track = (t) => { tweens.push(t); if (speed !== 1) t.timeScale(speed); return t; };

  // Stickers alvast laden terwijl de letters binnenkomen
  const loaded = preloaderSources(el).map((source) => {
    const img = new Image();
    img.src = source.src;
    img.alt = "";
    img.draggable = false;
    const item = { source, img, ok: false };
    item.ready = img.decode().then(() => {
      item.ok = true;
      if (img.naturalWidth && img.naturalHeight) stickerRatios.set(source.src, img.naturalHeight / img.naturalWidth);
    }).catch(() => {});
    return item;
  });

  let readyResolve;
  const pageReady = new Promise((resolve) => { readyResolve = resolve; });
  let finishResolve;
  const finished = new Promise((resolve) => { finishResolve = resolve; });
  let done = false;
  const finish = async () => {
    if (done) return;
    done = true;
    await pageReady;
    gsap.ticker.remove(tick);
    tweens.forEach((t) => t.kill());
    el.removeEventListener("pointerdown", hurry);
    window.removeEventListener("keydown", hurry);
    el.querySelectorAll(".pl-sticker").forEach((n) => n.remove());
    hidePreloader(el);
    unlockScroll();
    // Terug naar wat het was: met Lenis uit (anders lopen Lenis en ScrollTrigger uit de pas), zonder de standaard
    if (lenis) gsap.ticker.lagSmoothing(0);
    else gsap.ticker.lagSmoothing(500, 33);
    finishResolve();
  };
  // Vangnet: wat er ook misgaat (ook als het opbouwen van de pagina vastloopt), na 7 s is hij weg
  const failSafe = setTimeout(() => { readyResolve(); finish(); }, 7000);
  finished.then(() => clearTimeout(failSafe));

  function hurry() {
    if (speed !== PRELOADER_SPEED) return;
    speed = 2.5;
    tweens.forEach((t) => t.timeScale(speed));
  }
  el.addEventListener("pointerdown", hurry);
  window.addEventListener("keydown", hurry);

  // 1. letters
  // y altijd ten opzichte van de rustpositie van elk pad (_y0, zie wordmarkLetters)
  gsap.set(letters, { opacity: 0, y: (i, l) => l._y0 + px(30), scaleX: 0.6, scaleY: 0.2, transformOrigin: "50% 100%" });
  // Gepauzeerd: hij start pas als het opbouwen van de pagina bij het laden klaar is (zie start())
  const intro = track(gsap.timeline({ paused: true }));
  letters.forEach((l, i) => {
    const at = i * 0.075;
    if (i === last) {
      // De punt: onzichtbaar tot zijn beurt, dan valt hij van boven het scherm als een balletje op zijn plek
      const sky = l._y0 - px(restRects[i].top + restRects[i].height + 30);
      intro.set(l, { opacity: 1, y: sky, scaleX: 1, scaleY: 1 }, at + 0.05)
        .to(l, { y: l._y0, duration: 0.9, ease: "bounce.out" }, at + 0.05);
      return;
    }
    intro.to(l, { keyframes: [
      { opacity: 1, y: l._y0 + px(-14), scaleX: 0.84, scaleY: 1.26, duration: 0.2, ease: "power2.out" },
      { y: l._y0, scaleX: 1.16, scaleY: 0.8, duration: 0.13, ease: "power2.in" },
      { scaleX: 1, scaleY: 1, duration: 0.55, ease: "elastic.out(1, 0.45)" },
    ] }, at);
  });
  // De stickers moeten er wel zijn: bij een eerste bezoek (niets in de cache) waren ze soms nog niet geladen,
  // dan viel het woord meteen en was de preloader ineens veel korter. Nu even wachten (hooguit 1,5 s extra).
  intro.call(() => {
    Promise.race([
      Promise.all(loaded.map((item) => item.ready)),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]).then(() => { if (!done) dropStickers(); });
  }, null, 0.85);

  // Een sticker landt op een letter: die veert even in.
  // Geen transformOrigin meer meegeven (staat al op 50% 100%): bij SVG meet GSAP dan elke keer het pad
  // opnieuw op, en dat kost op een telefoon een hapering.
  function bump(letter) {
    track(gsap.to(letter, { keyframes: [
      { y: letter._y0 + px(8), scaleY: 0.82, scaleX: 1.12, duration: 0.07, ease: "power2.out" },
      { y: letter._y0, scaleY: 1, scaleX: 1, duration: 0.5, ease: "elastic.out(1, 0.35)" },
    ], overwrite: "auto" }));
  }

  // 3. het woord valt, vanaf de letter waar de laatste sticker op kwam
  let falling = false;
  let wordTop = 0;
  function dropWord(from) {
    if (falling) return;
    falling = true;
    const fall = px(window.innerHeight - wordTop + 140);
    letters.forEach((l, i) => track(gsap.to(l, { keyframes: [
      { y: l._y0 + px(-12), rotation: rnd(-8, 8), duration: 0.14, ease: "power2.out" },
      { y: l._y0 + fall, x: l._x0 + px(rnd(-40, 40)), rotation: rnd(-80, 80), duration: 0.8, ease: "power2.in" },
    ], delay: Math.abs(i - from) * 0.05, overwrite: "auto" })));
  }

  // 2. stickers: eigen mini-zwaartekracht, geen physics-bibliotheek nodig
  let bodies = [];
  let cols = [];
  let cx = 0;
  let t = 0;
  let vw = 0;
  let vh = 0;
  function dropStickers() {
    vw = window.innerWidth;
    vh = window.innerHeight;
    const word = wm.svg.getBoundingClientRect();
    wordTop = word.top;
    cx = word.left + word.width / 2;
    // De punt telt niet mee als landingsplek: te klein, daar vallen ze langs
    cols = restRects.slice(0, last);
    const ready = loaded.filter((item) => item.ok);
    if (!ready.length) { gsap.delayedCall(0.25, () => dropWord(Math.floor(letters.length / 2))); }
    // Elke sticker mikt op een letter (t, c, s, r), zodat hij altijd ergens op landt
    const aims = [1, 4, 0, 3].map((i) => Math.min(i, cols.length - 1));
    const baseW = Math.min(120, Math.max(56, word.width * 0.48));
    bodies = ready.map((item, i) => {
      const w = baseW * stickerSizeFactor(item.source);
      const node = document.createElement("div");
      node.className = "pl-sticker";
      node.style.width = `${w}px`;
      node.appendChild(item.img);
      el.appendChild(node);
      const h = node.offsetHeight || w;
      return {
        el: node, w, h, r: Math.min(w, h) * 0.42,
        x: (cols[aims[i % aims.length]].left + cols[aims[i % aims.length]].right) / 2 + rnd(-4, 4), y: -h,
        vx: rnd(-12, 12), vy: rnd(0, 140), rot: rnd(-25, 25), vr: rnd(-40, 40),
        start: i * 0.16, hits: 0, alive: true, last: i === ready.length - 1,
      };
    });
    bodies.forEach(place);
    // Ook zonder stickers: de tick ziet wanneer het woord uit beeld is
    gsap.ticker.add(tick);
  }
  const place = (b) => { b.el.style.transform = `translate3d(${b.x - b.w / 2}px, ${b.y - b.h / 2}px, 0) rotate(${b.rot}deg)`; };
  const G = 2800;
  function tick() {
    const dt = Math.min(1 / 30, gsap.ticker.deltaRatio(60) / 60) * speed;
    t += dt;
    let alive = 0;
    bodies.forEach((b) => {
      if (!b.alive) return;
      alive++;
      if (t < b.start) return;
      const prevBottom = b.y + b.r;
      b.vy += G * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.rot += b.vr * dt;
      if (!falling && b.hits < 3 && b.vy > 0) {
        // Kwam de onderkant deze frame door de bovenkant van een letter heen? Dan botst hij, ook als een
        // trage telefoon een grote stap maakt (anders vliegt hij er soms tussendoor). De sticker is breder
        // dan de ruimte tussen letters: een letter telt als hij onder een flink stuk van de sticker zit.
        const bottom = b.y + b.r;
        let hit = -1;
        for (let i = 0; i < cols.length; i++) {
          const c = cols[i];
          if (b.x > c.left - b.r * 0.8 && b.x < c.right + b.r * 0.8 && prevBottom <= c.top + c.height * 0.35 && bottom >= c.top) {
            if (hit < 0 || c.top < cols[hit].top) hit = i;
          }
        }
        if (hit >= 0) {
          const i = hit;
          const c = cols[i];
          {
            b.y = c.top - b.r;
            b.vy = -Math.abs(b.vy) * (b.hits ? 0.38 : 0.56);
            const dir = b.x < cx ? -1 : 1;
            b.vx = dir * rnd(170, 320) * (0.8 + b.hits * 0.5) + b.vx * 0.2;
            b.vr = b.vx * rnd(0.6, 1.1);
            b.hits++;
            bump(letters[i]);
            if (b.last) track(gsap.delayedCall(0.1, () => dropWord(i)));
          }
        }
      }
      if (b.y - b.h > vh + 40 || b.x + b.w < -60 || b.x - b.w > vw + 60) {
        b.alive = false;
        b.el.remove();
      } else place(b);
    });
    // Mist de laatste het woord, dan valt het toch
    if (!falling && t > 2.4) dropWord(Math.floor(letters.length / 2));
    if (falling && alive === 0 && !letters.some((l) => gsap.isTweening(l))) {
      gsap.ticker.remove(tick);
      quietResolve();
      track(gsap.delayedCall(0.15, finish));
    }
  }
  let quietResolve;
  const quiet = new Promise((resolve) => { quietResolve = resolve; });
  // Het vangnet: ook als er iets misgaat komt het rustige moment
  setTimeout(() => quietResolve(), 6000);
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    // Twee frames verder: dan staat het scherm en is de browser klaar met het zware begin (geen extra wachttijd)
    requestAnimationFrame(() => requestAnimationFrame(() => intro.play()));
  };
  return { ready: () => readyResolve(), start, quiet, finished };
}

// Na de preloader: de header schuift van boven in beeld
function headerIn() {
  const els = [...document.querySelectorAll("[data-header]")].filter((el) => el.getClientRects().length && getComputedStyle(el).display !== "none");
  if (!els.length || reducedMotion) return null;
  return gsap.fromTo(els, { yPercent: -160 }, { yPercent: 0, duration: REVEAL_DUR, ease: REVEAL_EASE, clearProps: "transform" });
}

// ==========================================================
// BARBA TRANSITIONS
// leave = pageOut, enter = setInitialStates + pageIn.
// Barba prefetcht al op hover, dus de nieuwe pagina staat meestal klaar.
// ==========================================================

function initBarba() {
  if (!window.barba) return;
  // Pagina zonder Barba-wrapper (bv. een CMS-template): gewoon laden, anders gooit Barba een fout
  // Vangnet: een pagina zonder wrapper (zo stond de case-template in Webflow) maar mét container krijgt de body
  // als wrapper, zoals op de andere pagina's. Anders was elke klik vanaf zo'n pagina een volledige herlaad.
  if (!document.querySelector('[data-barba="wrapper"]') && document.querySelector('[data-barba="container"]')) {
    document.body.setAttribute("data-barba", "wrapper");
  }
  if (!document.querySelector('[data-barba="wrapper"]')) return;
  // In de Webflow Editor (klant past teksten aan) geen Barba: die links moeten gewoon herladen
  if (window.Webflow?.env?.("editor") || document.documentElement.classList.contains("w-editor")) return;

  // Vanuit het open mobiele menu is het menu zelf de transitie (zie BOLD FULL SCREEN NAVIGATION)
  let navCurtain = false;
  // Scrollpositie per adres, voor terug en vooruit
  const scrollMemory = new Map();
  let restoreY = null;

  barba.hooks.before((data) => {
    // Terug of vooruit (browserknop, swipe): straks weer op de plek waar je die pagina verliet
    const key = (href) => { const u = new URL(href, location.href); return u.pathname + u.search; };
    scrollMemory.set(key(data.current.url.href), window.scrollY);
    const pop = data.trigger === "back" || data.trigger === "forward" || data.trigger === "popstate";
    const next = key(data.next.url.href);
    restoreY = pop && scrollMemory.has(next) ? scrollMemory.get(next) : null;
    document.documentElement.classList.add("is-transitioning");
    // Staat de brandfilm open: meteen dicht, zonder animatie
    bfClose(true);
    // De durf-test blijft staan tot de nieuwe pagina er is (dtLift)
    hideCursorSticker();
    // Naar de volgende case via het kleine kaartje: dat kaartje vliegt naar de plek van de grote kaart
    startCaseMorph(typeof data.trigger === "object" ? data.trigger : null, data.current.container);
    // De oude pagina doet vanaf nu niets meer met de scroll (de Durfladder houdt hem anders onderaan)
    data.current.container._leaving = true;
    releaseTurnstiles(data.current.container);
    // En de omgekeerde scroll van de Durfladder meteen terug: het opruimen van de oude pagina komt pas later
    endDurfFlip(data.current.container);
    navCurtain = isNavigationOpen() && !reducedMotion;
    if (navCurtain) document.querySelector("[data-navigation-status]").setAttribute("data-navigation-status", "leaving");
    else closeNavigation();
    lockScroll();
    moveIndicator(data.next.url.href);
  });

  barba.hooks.after((data) => {
    reinitWebflow(data.next.html);
    updateCurrentNav();
    bounceHeaderDot();
    unlockScroll();
    document.documentElement.classList.remove("is-transitioning");
    // Teruggekomen midden op een pagina: de header kiest meteen de stand die daar hoort
    updateHeaderState();
    syncScrolled();
    cancelCaseMorph();
    announcePage(data.next.container);
    activateConsent(data.next.container);
    // Wat tijdens de wissel moest wachten (scripts, zware opbouw): nu, een frame later
    if (afterTransitionQueue.length) nextFrame(() => afterTransitionQueue.splice(0).forEach((fn) => fn()));
  });

  barba.init({
    preventRunning: true,
    timeout: 5000,
    transitions: [
      {
        name: "stercq",

        // Het laatste stukje van de leave loopt over het begin van de nieuwe pagina heen,
        // zodat er geen lege pauze tussen de twee zit
        leave(data) {
          const old = data.current.container;
          // Achter het menuvlak: de oude pagina hoeft niet weg te animeren, alleen de links in het menu
          if (navCurtain) {
            [freezeDarkScenes, freezeColorScenes, freezeStatePins, freezeCaseStories].forEach((fn) => fn(old));
            old._leaveTl = null;
            return new Promise((resolve) => gsap.delayedCall(0.3, resolve));
          }
          const tl = leaveTimeline(old);
          old._leaveTl = tl;
          const cover = caseCoverClosed();
          return new Promise((resolve) => {
            const at = tl.duration() - LEAVE_OVERLAP;
            if (reducedMotion || at <= 0 || at >= tl.duration()) tl.then(() => resolve());
            else tl.call(resolve, null, at);
          }).then(() => cover);
        },

        afterLeave(data) {
          const old = data.current.container;
          const tl = old._leaveTl;
          old._finishLeave = () => {
            if (old._leaveDone) return;
            old._leaveDone = true;
            tl?.kill();
            // Alleen verbergen. Opruimen (triggers, pins, splits) kost op een telefoon ruim 100 ms;
            // dat gebeurt pas in afterEnter, als de nieuwe pagina stilstaat, anders hapert zijn binnenkomst.
            gsap.set(old, { display: "none" });
          };
          if (tl && tl.isActive()) {
            // Uit de flow, op dezelfde plek op het scherm, zodat de nieuwe pagina bovenaan kan beginnen
            gsap.set(old, { position: "fixed", top: -window.scrollY, left: 0, right: 0, zIndex: 1, pointerEvents: "none" });
            tl.then(old._finishLeave);
          } else old._finishLeave();
        },

        beforeEnter(data) {
          dropCookieCopies(data.next.container);
          // De oude pagina staat er niet meer: zijn triggers meteen weg, anders reageren die nog op het
          // terugzetten van de scroll (en splitsen ze tekst van een pagina die niemand meer ziet)
          killPageTriggers(data.current.container);
          data.next.container._restoreY = restoreY;
          // Naar een anker op de volgende pagina ("Diensten" in het menu): daar binnenkomen
          // Uit de link zelf: Barba onthoudt een al opgehaalde pagina zonder het anker
          const hash = data.trigger?.hash || new URL(data.next.url.href, location.href).hash;
          const anchor = restoreY == null ? hashTarget(data.next.container, hash) : null;
          if (restoreY != null) restoreScroll(data.next.container, restoreY);
          else if (anchor) restoreScroll(data.next.container, () => hashTop(anchor));
          else resetScroll(data.next.container);
          resetHeaderState(data.next.container);
          document.documentElement.removeAttribute("data-scrolled");
          // Nu al laden: het klaarzetten hieronder kost toch even, dan lopen die twee tegelijk
          const imgs = primeImages(data.next.container);
          applyTrMap(data.next.container);
          preparePage(data.next.container);
          splitAll(data.next.container);
          // Zwevende cases nu al op hun startplek, anders staat er tijdens de binnenkomst een case
          // onderin beeld die daarna wegspringt (en via de reveal weer terugkomt)
          initParallaxCards(data.next.container);
          setInitialStates(data.next.container);
          prepareCaseMorph(data.next.container);
          return imagesReady(imgs, 350);
        },

        enter(data) {
          dtLift();
          const cover = !!caseMorph?.cover;
          landCaseMorph();
          // Klaar als alles stilstaat: dan valt het opbouwen van de pagina (initPage) op een stil scherm
          const settle = (tl) => tl;
          // Achter het paarse vlak van "Volgende case": de pagina komt binnen terwijl het vlak wegtrekt
          if (cover) return settle(gsap.timeline().add(pageIn(data.next.container), 0.28));
          if (!navCurtain) return settle(pageIn(data.next.container));
          // Het vlak trekt weg (CSS: 0,2 s wachten, dan 0,6 s); de pagina komt binnen terwijl hij vrijkomt
          navCurtain = false;
          setNavigationStatus(false, { scroll: false });
          return settle(gsap.timeline().add(pageIn(data.next.container), 0.35));
        },

        afterEnter(data) {
          // Oude pagina helemaal weg vóór initPage, zodat die niets meer van de oude pagina oppakt
          const old = data.current.container;
          old._finishLeave?.();
          old.remove();
          // Alleen de ScrollTriggers van de oude pagina meteen (vóór de refresh in initPage).
          // De rest van het opruimen kost tijd maar heeft geen haast: dan hapert het einde van de wissel niet.
          killPageTriggers(old);
          initPage(data.next.container);
          idleSteps([...destroyPageSteps(old, { triggers: false }), () => unsplitAll(old)]);
        },
      },
    ],
  });
}

// Eerste load: dezelfde opbouw als na een transitie. Speelt de preloader, dan gebeurt dit eronder
// en begint de binnenkomst pas als het woord uit beeld is gevallen.
async function initFirstEnter(preloader = null) {
  const c = document.querySelector('[data-barba="container"]');
  if (!c) { preloader?.ready(); return; }
  // Met preloader: pas opbouwen als het woord uit beeld is (dan ziet niemand een hapering)
  if (preloader) await preloader.quiet;
  // Zonder preloader: ook de beelden die meteen in beeld staan even afwachten (kort)
  const imgs = preloader ? [] : primeImages(c);
  await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1200))]);
  await imagesReady(imgs, 300);
  // Met de echte fonts: hoe breed de knop en de links zijn bepaalt hoe klein de balk wordt
  refreshHeaderBar();
  // Met de echte fonts is de pagina net iets anders lang: de Durfladder weer onderaan
  if (isUpPage(c)) resetScroll(c);
  // Binnengekomen op een anker (/#diensten): de scenes maakten de pagina langer, dus opnieuw naar die plek
  const anchor = hashTarget(c, location.hash);
  if (anchor) restoreScroll(c, () => hashTop(anchor));
  applyTrMap(c);
  splitAll(c);
  if (shownEarly) keepShown(c);
  else setInitialStates(c);
  initScrollReveals(c);
  ScrollTrigger.refresh();
  document.documentElement.classList.add("is-ready");
  if (preloader) {
    preloader.ready();
    await preloader.finished;
    headerIn();
  }
  // Stickers pas als alles stilstaat (net als na een paginawissel): dan ontwijken ze tekst die er al staat,
  // en valt hun opbouw niet midden in de binnenkomst
  const tl = pageIn(c);
  tl.then(() => nextFrame(() => { initStickerZones(document); cookieBannerAfterEnter(); }));
  prefetchMainPages();
}

// ==========================================================
// COOKIEBANNER
// Je bouwt hem in Webflow (buiten de Barba-container, op elke pagina), deze code geeft hem gedrag en beweging:
// hij komt pas als de eerste pagina binnen is (de kaart popt erop, dan kop, tekst en knoppen zoals overal op de
// site, de ogen als laatste sticker), "Zelf kiezen" klapt hem naar boven open, en hij blijft liggen tijdens
// een paginawissel. Staat hij in de container, dan haalt de code hem eruit.
//
// Opbouw in Webflow (classes en stijl vrij, het gaat om de attributen):
//   data-cookie                     de banner zelf (position fixed). Verborgen tot hij opengaat (global.css).
//     data-cookie-card              de kaart (hij popt vanuit zijn hoek linksonder en groeit naar boven)
//       data-cookie-title           de kop                        (optioneel, anders de eerste h2/h3)
//       data-cookie-text            de tekst                      (optioneel, anders de eerste p)
//       data-cookie-prefs           het blok met de keuzes, alleen zichtbaar na "Zelf kiezen"
//         data-cookie-line          een lijn (tekent zich uit)    (optioneel)
//         data-cookie-kind="functioneel|statistieken|marketing"   een rij: kop (h3), p en het schuifje
//           data-cookie-switch      het schuifje (div), met het bolletje als enige kind-div erin
//           data-cookie-default="aan|uit"   (optioneel; standaard uit: toestemming moet je zelf aanzetten)
//       data-cookie-view="intro"    knoppen eerste stand: Prima, Weigeren en Zelf kiezen
//       data-cookie-view="prefs"    knoppen na Zelf kiezen: Opslaan
//         data-cookie-act="all|none|choose|save"   op de knop, of op een div om de knop-component heen
//     data-cookie-eyes              lege div (of met de ogen-sticker als voorbeeld): hier komen de levende ogen
// Stijl het schuifje in de uit-stand; aan (paars) en half doorzichtig (functioneel) doet global.css.
//
// Verder:
// - Opnieuw kiezen (moet net zo makkelijk zijn als toestemming geven): een link of knop met
//   data-cookie-settings, of een link naar #cookies. Bijvoorbeeld "Cookies" in de footer.
// - Iets pas laden na toestemming: <script type="text/plain" data-consent="statistieken"> (of "marketing"),
//   met src of code erin. Een iframe (YouTube, Vimeo): data-consent="marketing" en de url in data-src.
// - Zelf iets met de keuze doen: window.addEventListener("stercq:consent", (e) => e.detail.statistieken)
// - Google (gtag/GTM): de keuze gaat als Consent Mode-update mee, plus het event "stercq_consent".
// - Testen: ?cookies in de url laat hem altijd zien, stercqCookies.reset() in de console wist je keuze.
// ==========================================================

const CONSENT_KEY = "stercq-consent";
// Ophogen als er een soort bijkomt: dan vraagt hij het iedereen opnieuw
const CONSENT_VERSION = 1;
const CONSENT_DAYS = 365;
// Zo staan de schuifjes als iemand nog niets gekozen heeft. Functioneel staat altijd aan.
const CONSENT_DEFAULTS = { functioneel: true, statistieken: false, marketing: false };

let consent = null;
let cookieUI = null;
let cookieShown = false;
// Welke soorten er al iets geladen hebben: trek je die in, dan moet de pagina opnieuw laden
const consentUsed = new Set();

function readConsent() {
  const m = document.cookie.match(new RegExp(`(?:^|; )${CONSENT_KEY}=([^;]*)`));
  if (!m) return null;
  try {
    const c = JSON.parse(decodeURIComponent(m[1]));
    if (!c || c.v !== CONSENT_VERSION) return null;
    return { statistieken: !!c.s, marketing: !!c.m };
  } catch (e) { return null; }
}

function writeConsent(c) {
  const value = encodeURIComponent(JSON.stringify({ v: CONSENT_VERSION, s: c.statistieken ? 1 : 0, m: c.marketing ? 1 : 0, t: Date.now() }));
  document.cookie = `${CONSENT_KEY}=${value}; max-age=${CONSENT_DAYS * 86400}; path=/; SameSite=Lax${location.protocol === "https:" ? "; Secure" : ""}`;
}

function consentKind(kind) {
  const k = String(kind || "").trim().toLowerCase();
  if (/^(statistiek|statistieken|analytics|statistics)$/.test(k)) return "statistieken";
  if (/^(marketing|ads|advertenties)$/.test(k)) return "marketing";
  if (!k || /^(functioneel|necessary|noodzakelijk)$/.test(k)) return "functioneel";
  return null;
}

function consentAllows(kind) {
  const k = consentKind(kind);
  if (k === "functioneel") return true;
  return !!(k && consent && consent[k]);
}

// Wat op toestemming wacht nu laden: scripts als text/plain, iframes met data-src
function activateConsent(scope = document) {
  if (!consent || !scope?.querySelectorAll) return;
  scope.querySelectorAll('script[type="text/plain"][data-consent]').forEach((old) => {
    if (!consentAllows(old.dataset.consent)) return;
    consentUsed.add(consentKind(old.dataset.consent));
    const s = document.createElement("script");
    [...old.attributes].forEach((a) => { if (a.name !== "type" && a.name !== "data-consent") s.setAttribute(a.name, a.value); });
    if (old.dataset.type) s.type = old.dataset.type;
    if (old.hasAttribute("src")) s.async = old.hasAttribute("async");
    else s.textContent = old.textContent;
    old.replaceWith(s);
  });
  scope.querySelectorAll("[data-consent][data-src]").forEach((el) => {
    if (!consentAllows(el.dataset.consent) || el.getAttribute("src") === el.dataset.src) return;
    consentUsed.add(consentKind(el.dataset.consent));
    el.setAttribute("src", el.dataset.src);
  });
}

function applyConsent(c, { changed = false } = {}) {
  consent = { statistieken: !!c.statistieken, marketing: !!c.marketing };
  document.documentElement.setAttribute("data-consent",
    ["functioneel", consent.statistieken && "statistieken", consent.marketing && "marketing"].filter(Boolean).join(" "));
  // Google Consent Mode (v2). De standaard "denied" hoort in de head, vóór Google zelf laadt.
  if (typeof window.gtag === "function" || Array.isArray(window.dataLayer)) {
    const gtag = typeof window.gtag === "function" ? window.gtag : function () { window.dataLayer.push(arguments); };
    const ads = consent.marketing ? "granted" : "denied";
    gtag("consent", "update", { analytics_storage: consent.statistieken ? "granted" : "denied", ad_storage: ads, ad_user_data: ads, ad_personalization: ads });
    window.dataLayer?.push?.({ event: "stercq_consent", consent_statistieken: consent.statistieken, consent_marketing: consent.marketing });
  }
  activateConsent(document);
  window.dispatchEvent(new CustomEvent("stercq:consent", { detail: { functioneel: true, ...consent, changed } }));
}

let cookieIds = 0;
const cookieIdOf = (el, prefix) => el.id || (el.id = `${prefix}-${++cookieIds}`);

function findCookieBanner() {
  const wrap = document.querySelector("[data-cookie]");
  if (!wrap) return null;
  // Uit de Barba-container (dan gaat hij niet mee bij een wissel), vooraan in de pagina: met Tab ben je er meteen
  document.body.prepend(wrap);
  const $ = (s) => wrap.querySelector(s);
  const card = $("[data-cookie-card]") || wrap;
  const prefs = $("[data-cookie-prefs]");
  const title = $("[data-cookie-title]") || card.querySelector("h1, h2, h3, h4, h5, h6");
  const text = $("[data-cookie-text]") || [...card.querySelectorAll("p")].find((p) => !prefs?.contains(p)) || null;
  const ui = {
    wrap, card, title, text, prefs, intro: $('[data-cookie-view="intro"]'), save: $('[data-cookie-view="prefs"]'),
    eyesEl: $("[data-cookie-eyes]"), rows: [...wrap.querySelectorAll("[data-cookie-kind]")], switches: [],
    eyes: null, view: "intro", open: false, reopen: false, opener: null,
  };

  wrap.setAttribute("role", "dialog");
  wrap.setAttribute("aria-modal", "false");
  if (title) wrap.setAttribute("aria-labelledby", cookieIdOf(title, "cookie-title"));
  if (text) wrap.setAttribute("aria-describedby", cookieIdOf(text, "cookie-text"));
  ui.eyesEl?.setAttribute("aria-hidden", "true");
  // De knop-component is een link (href="#"): voor een schermlezer een knop
  wrap.querySelectorAll("[data-cookie-act]").forEach((el) => {
    const hit = el.matches("a, button") ? el : el.querySelector("a, button");
    if (hit?.tagName === "A") hit.setAttribute("role", "button");
  });
  // Een div met een bolletje erin wordt een echte schakelaar (Tab, spatie, voorgelezen als aan/uit)
  ui.rows.forEach((row) => {
    const sw = row.querySelector("[data-cookie-switch]");
    if (!sw) return;
    sw._kind = consentKind(row.dataset.cookieKind) || "functioneel";
    const own = row.dataset.cookieDefault;
    sw._default = sw._kind === "functioneel" || (own ? /^(aan|on|true|1)$/i.test(own) : !!CONSENT_DEFAULTS[sw._kind]);
    const label = row.querySelector("h1, h2, h3, h4, h5, h6");
    const desc = row.querySelector("p");
    sw.setAttribute("role", "switch");
    sw.setAttribute("tabindex", "0");
    if (label) sw.setAttribute("aria-labelledby", cookieIdOf(label, "cookie-label"));
    if (desc) sw.setAttribute("aria-describedby", cookieIdOf(desc, "cookie-desc"));
    if (sw._kind === "functioneel") sw.setAttribute("aria-disabled", "true");
    ui.switches.push(sw);
  });
  // Op de telefoon is het een smalle balk: daar toont de css alleen de eerste zin
  const first = /^\s*(.+?[.!?])\s+(\S.*)$/s.exec(text && !text.children.length ? text.textContent : "");
  if (first) {
    const more = document.createElement("span");
    more.className = "cookie_more";
    more.textContent = ` ${first[2]}`;
    text.replaceChildren(first[1], more);
  }
  // In de Designer staat alles open; hier de eerste stand
  if (prefs) prefs.hidden = true;
  if (ui.save) ui.save.hidden = true;
  if (ui.intro) ui.intro.hidden = false;

  wrap.addEventListener("click", (e) => {
    const actEl = e.target.closest("[data-cookie-act]");
    if (actEl) {
      // Niet naar "#" en niet naar Barba of de scroll-links
      e.preventDefault();
      e.stopPropagation();
      const act = actEl.dataset.cookieAct;
      if (act === "all") closeCookieBanner({ statistieken: true, marketing: true });
      else if (act === "choose") setCookieView("prefs");
      // "Weigeren" staat in de eerste stand: altijd alleen functioneel, wat er ook aan schuifjes openstond
      else if (act === "none" || (act === "save" && ui.view === "intro")) closeCookieBanner({ statistieken: false, marketing: false });
      else if (act === "save") closeCookieBanner(cookieChoice());
      return;
    }
    if (e.target.closest("[data-cookie-eyes]")) { ui.eyes?.startle(); return; }
    // De hele rij is aanklikbaar, niet alleen het schuifje (een link in de tekst wel gewoon laten werken)
    const row = e.target.closest("[data-cookie-kind]");
    if (row && !e.target.closest("a")) flipCookieSwitch(row.querySelector("[data-cookie-switch]"));
  });
  wrap.addEventListener("keydown", (e) => {
    const sw = e.target.closest?.("[data-cookie-switch]");
    if (sw && (e.key === " " || e.key === "Enter")) { e.preventDefault(); flipCookieSwitch(sw); return; }
    // Een link als knop: ook met de spatiebalk
    if (e.key === " " && e.target.closest?.("[data-cookie-act]")) { e.preventDefault(); e.target.click(); return; }
    if (e.key !== "Escape" || !ui.open) return;
    // Opnieuw geopend: dicht zonder iets te veranderen. De eerste keer: terug naar de korte versie (kiezen moet)
    if (ui.reopen) closeCookieBanner(null);
    else if (ui.view === "prefs") setCookieView("intro");
  });
  window.addEventListener("resize", () => { if (ui.open) { markCookieScroll(); measureCookieSwitches(); } }, { passive: true });
  return ui;
}

function cookieChoice() {
  const c = {};
  cookieUI.switches.forEach((sw) => { c[sw._kind] = sw.getAttribute("aria-checked") === "true"; });
  return { statistieken: !!c.statistieken, marketing: !!c.marketing };
}

function setCookieSwitches(c) {
  cookieUI.switches.forEach((sw) => {
    const on = sw._kind === "functioneel" ? true : c ? !!c[sw._kind] : sw._default;
    sw.setAttribute("aria-checked", String(on));
  });
}

// Hoe ver het bolletje moet: de breedte van het schuifje min het bolletje en de ruimte eromheen
// (zo klopt het met wat je in Webflow bouwt, welke maat ook)
function measureCookieSwitches() {
  cookieUI?.switches.forEach((sw) => {
    const knob = sw.firstElementChild;
    if (!knob || !sw.clientWidth) return;
    // Het bolletje schuift met margin-left (GSAP zet bij het uitrekken translate op none, dat mag hem niet terugzetten)
    const inset = knob.offsetLeft - (parseFloat(getComputedStyle(knob).marginLeft) || 0);
    sw.style.setProperty("--cookie-knob-travel", `${Math.max(0, sw.clientWidth - knob.offsetWidth - 2 * inset)}px`);
  });
}

function flipCookieSwitch(sw) {
  if (!sw || !cookieUI) return;
  const knob = sw.firstElementChild;
  const eyes = cookieUI.eyes;
  if (sw.getAttribute("aria-disabled") === "true") {
    // Functioneel kan niet uit: het bolletje schudt nee, de ogen ook
    if (!reducedMotion && knob) gsap.fromTo(knob, { x: 0 }, { keyframes: { x: [0, -4, 4, -3, 2, 0] }, duration: 0.45, ease: "none", overwrite: "auto" });
    if (eyes && !reducedMotion) {
      const r = cookieUI.eyesEl.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height * 0.55;
      [-1, 1, -1, 0].forEach((d, i) => gsap.delayedCall(i * 0.11, () => (d ? eyes.lookAt(cx + d * 400, cy) : eyes.lookAtEl(sw))));
    }
    return;
  }
  sw.setAttribute("aria-checked", String(sw.getAttribute("aria-checked") !== "true"));
  // Het bolletje rekt uit als het oversteekt (de verschuiving zelf is CSS, met dezelfde veer als de knoppen)
  if (!reducedMotion && knob) gsap.fromTo(knob, { scaleX: 1.45, scaleY: 0.8 }, { scaleX: 1, scaleY: 1, duration: 0.6, ease: "elastic.out(1, 0.45)", overwrite: "auto" });
  eyes?.lookAtEl(sw);
}

// Past hij niet in beeld (telefoon dwars): dan scrolt de kaart zelf, los van de pagina
function markCookieScroll() {
  const card = cookieUI?.card;
  if (!card) return;
  const scrolls = card.scrollHeight > card.clientHeight + 1;
  card.toggleAttribute("data-lenis-prevent", scrolls);
  card.classList.toggle("is--scrollable", scrolls);
}

function cookieTitleLines(ui) {
  if (!ui.title) return [];
  if (!ui.titleSplit && window.SplitText) ui.titleSplit = SplitText.create(ui.title, { type: "lines", mask: "lines", linesClass: "cookie_title_line" });
  return ui.titleSplit?.lines || [];
}

// Het tekstdeel van een rij: alles behalve het schuifje
function cookieRowText(row) {
  const sw = row.querySelector("[data-cookie-switch]");
  return [...row.children].find((c) => c !== sw && !c.contains(sw)) || null;
}

// Wat er in een stand binnenkomt: lijnen, rijen (tekst + schuifje) en de knoppen
function cookieViewParts(ui, view) {
  const prefs = view === "prefs" && ui.prefs;
  const acts = prefs ? ui.save : ui.intro;
  return {
    lines: prefs ? [...ui.prefs.querySelectorAll("[data-cookie-line]")] : [],
    texts: prefs ? ui.rows.map(cookieRowText).filter(Boolean) : [],
    switches: prefs ? ui.switches : [],
    buttons: acts ? [...acts.querySelectorAll("[data-cookie-act]")] : [],
  };
}

// De knoppen staan op 12px van elkaar: ze groeien vanuit hun pijltje (links) en schieten maar een klein beetje
// door, anders botsen ze tijdens het poppen tegen elkaar. Eraf gaan ze ook naar links, zonder eerst op te zwellen.
const COOKIE_BTN_IN = {
  from: () => ({ scale: 0, transformOrigin: "0% 50%" }),
  to: () => ({ scale: 1, duration: 0.55, ease: "back.out(1.2)", clearProps: "transform,transformOrigin,translate,rotate,scale" }),
};
const COOKIE_BTN_OUT = { scale: 0, transformOrigin: "0% 50%", duration: 0.2, ease: "power2.in", stagger: 0.03 };

function cookiePartsIn(tl, parts, at) {
  parts.lines.forEach((el, i) => tl.fromTo(el, IN.line.from(el), IN.line.to(el), at + i * 0.05));
  parts.texts.forEach((el, i) => tl.fromTo(el, IN.float.from(el), IN.float.to(el), at + 0.04 + i * 0.06));
  parts.switches.forEach((el, i) => tl.fromTo(el, IN.pop.from(el), IN.pop.to(el), at + 0.1 + i * 0.06));
  const b = at + (parts.switches.length ? 0.32 : 0.1);
  parts.buttons.forEach((el, i) => tl.fromTo(el, COOKIE_BTN_IN.from(), COOKIE_BTN_IN.to(), b + i * 0.06));
}

function openCookieBanner({ view = "intro", reopen = false, opener = null } = {}) {
  if (cookieUI === null) cookieUI = findCookieBanner() || false;
  const ui = cookieUI;
  if (!ui) return;
  cookieShown = true;
  if (!ui.prefs) view = "intro";
  if (ui.open) {
    // Staat er al (de eerste keer) en je klikt op "Cookies" in de footer: meteen naar de keuzes
    if (view === "prefs" && ui.view !== "prefs") setCookieView("prefs");
    return;
  }
  // Ging hij net dicht: dat eerst afmaken (ogen opruimen), dan opnieuw
  ui.closeTl?.progress(1);
  ui.open = true;
  ui.reopen = reopen;
  ui.opener = opener;
  setCookieSwitches(consent);
  // Zonder animatie in de goede stand zetten
  ui.view = view;
  if (ui.prefs) ui.prefs.hidden = view !== "prefs";
  if (ui.intro) ui.intro.hidden = view === "prefs";
  if (ui.save) ui.save.hidden = view !== "prefs";
  gsap.set([ui.card, ui.eyesEl].filter(Boolean), { clearProps: "transform,opacity,visibility,height" });
  ui.wrap.classList.add("is--open");
  // Steeds verse ogen (de vorige zijn opgeruimd toen hij dichtging)
  if (ui.eyesEl) {
    ui.eyesEl.innerHTML = eyesSVG();
    ui.eyes = new Eyes(ui.eyesEl.querySelector(".eyes-svg"), ui.eyesEl);
  }
  markCookieScroll();
  measureCookieSwitches();

  const tl = gsap.timeline();
  ui.openTl = tl;
  if (reducedMotion) {
    tl.fromTo(ui.wrap, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.3, ease: "none" });
  } else {
    gsap.set(ui.wrap, { autoAlpha: 1 });
    // De kaart popt erop vanuit zijn hoek, daarna komt alles binnen zoals op de pagina's
    tl.fromTo(ui.card, { scale: 0, rotation: -6 }, { scale: 1, rotation: 0, duration: 0.7, ease: "back.out(1.5)" }, 0);
    const lines = cookieTitleLines(ui);
    if (lines.length) tl.fromTo(lines, IN.lines.from(), { ...IN.lines.to(), stagger: IN.lines.each }, 0.14);
    if (ui.text) tl.fromTo(ui.text, IN.float.from(ui.text), IN.float.to(ui.text), 0.22);
    cookiePartsIn(tl, cookieViewParts(ui, view), 0.26);
    // De ogen worden er als laatste opgeplakt, en knipperen je dan toe
    if (ui.eyesEl) {
      tl.fromTo(ui.eyesEl, IN.sticker.from(ui.eyesEl), IN.sticker.to(ui.eyesEl), 0.55);
      tl.call(() => { ui.eyes?.blink(); gsap.delayedCall(0.24, () => ui.eyes?.blink()); }, null, 1.05);
    }
  }
  // Zelf geopend: de focus erin. De eerste keer niet (hij is niet modaal, je mag gewoon verder kijken)
  if (opener || reopen) nextFrame(() => focusCookie(view));
}

function focusCookie(view) {
  const ui = cookieUI;
  const act = ui.intro?.querySelector('[data-cookie-act="choose"]') || ui.intro?.querySelector("[data-cookie-act]");
  const target = view === "prefs" ? ui.switches.find((sw) => sw.getAttribute("aria-disabled") !== "true")
    : act && (act.matches("a, button") ? act : act.querySelector("a, button"));
  target?.focus({ preventScroll: true });
}

function setCookieView(view) {
  const ui = cookieUI;
  if (!ui || !ui.open || ui.view === view || !ui.prefs || !ui.intro || !ui.save) return;
  const toPrefs = view === "prefs";
  const oldActs = toPrefs ? ui.intro : ui.save;
  const newActs = toPrefs ? ui.save : ui.intro;
  const prefs = ui.prefs;
  const hadFocus = ui.wrap.contains(document.activeElement);
  ui.view = view;
  ui.viewTl?.progress(1);
  ui.openTl?.progress(1);
  const swap = () => {
    oldActs.hidden = true;
    newActs.hidden = false;
    prefs.hidden = !toPrefs;
  };
  if (reducedMotion) {
    swap();
    markCookieScroll();
    measureCookieSwitches();
    if (hadFocus || toPrefs) focusCookie(view);
    return;
  }
  // Maten van het keuzeblok en van beide knoppenrijen (in één keer, zonder dat er iets getekend wordt).
  // De knoppen blijven onderin staan; alleen het blok erboven groeit of krimpt, dus niets komt tegen de rand.
  const oldH = oldActs.offsetHeight;
  const before = [oldActs.hidden, newActs.hidden, prefs.hidden];
  oldActs.hidden = true;
  newActs.hidden = false;
  prefs.hidden = false;
  const newH = newActs.offsetHeight;
  const prefsH = prefs.offsetHeight;
  const prefsMt = getComputedStyle(prefs).marginTop;
  measureCookieSwitches();
  [oldActs.hidden, newActs.hidden, prefs.hidden] = before;

  const oldParts = cookieViewParts(ui, toPrefs ? "intro" : "prefs");
  const newParts = cookieViewParts(ui, view);
  const tl = gsap.timeline({ onComplete: markCookieScroll });
  ui.viewTl = tl;
  // Wat weggaat popt eraf, de rijtjes zakken weg
  if (oldParts.buttons.length) tl.to(oldParts.buttons, COOKIE_BTN_OUT, 0);
  if (oldParts.switches.length) tl.to(oldParts.switches, { scale: 0, rotation: () => rnd(-12, 12), duration: 0.22, ease: "back.in(2)", stagger: 0.03 }, 0);
  if (oldParts.texts.length) tl.to([...oldParts.texts, ...oldParts.lines], { autoAlpha: 0, duration: 0.18, ease: "power1.in" }, 0);
  tl.call(() => {
    oldActs.hidden = true;
    newActs.hidden = false;
    // Dicht: het blok blijft staan tot het helemaal is ingeklapt
    prefs.hidden = false;
    if (oldParts.buttons.length) gsap.set(oldParts.buttons, { clearProps: "transform,transformOrigin,translate,rotate,scale" });
    if (hadFocus || toPrefs) focusCookie(view);
  }, null, 0.24);
  // Het keuzeblok groeit open boven de knoppen (of klapt dicht); de kaart staat onderin vast en groeit dus naar boven
  tl.fromTo(prefs, { height: toPrefs ? 0 : prefsH, marginTop: toPrefs ? 0 : prefsMt, overflow: "hidden" },
    { height: toPrefs ? prefsH : 0, marginTop: toPrefs ? prefsMt : 0, duration: 0.65, ease: "osmo", immediateRender: false,
      onComplete: () => {
        prefs.hidden = !toPrefs;
        gsap.set(prefs, { clearProps: "height,marginTop,overflow" });
        const faded = [...oldParts.texts, ...oldParts.lines];
        if (faded.length) gsap.set(faded, { clearProps: "opacity,visibility" });
        if (oldParts.switches.length) gsap.set(oldParts.switches, { clearProps: "transform,translate,rotate,scale" });
        markCookieScroll();
      } }, 0.24);
  // De knoppenrij verschilt in hoogte (op mobiel staan Prima en Zelf kiezen onder elkaar): mee laten glijden
  if (oldH !== newH) tl.fromTo(newActs, { height: oldH }, { height: newH, duration: 0.65, ease: "osmo", immediateRender: false, clearProps: "height" }, 0.24);
  // (fromTo zet de beginstand meteen: niets van de nieuwe stand is te zien voordat zijn beurt komt)
  cookiePartsIn(tl, newParts, 0.3);
  if (ui.text || prefs) ui.eyes?.lookAtEl(toPrefs ? prefs : ui.text || ui.card, 0.5, toPrefs ? 0.6 : 0.5);
}

// Dicht: met een keuze (opslaan) of null (opnieuw geopend en zonder wijziging weggeklikt)
function closeCookieBanner(choice) {
  const ui = cookieUI;
  if (!ui || !ui.open) return;
  ui.open = false;
  const hadFocus = ui.wrap.contains(document.activeElement);
  let reload = false;
  if (choice) {
    const before = consent;
    writeConsent(choice);
    // Iets ingetrokken dat al geladen is: dat krijg je alleen weg door de pagina opnieuw te laden
    reload = !!before && ["statistieken", "marketing"].some((k) => before[k] && !choice[k] && consentUsed.has(k));
    applyConsent(choice, { changed: true });
  }
  ui.openTl?.progress(1);
  ui.viewTl?.progress(1);
  const done = () => {
    ui.wrap.classList.remove("is--open");
    ui.eyes?.destroy();
    ui.eyes = null;
    gsap.set([ui.wrap, ui.card, ui.eyesEl].filter(Boolean), { clearProps: "transform,opacity,visibility,height" });
    if (reload) location.reload();
  };
  // Focus terug naar waar hij vandaan kwam (de footerlink), anders naar de pagina
  if (hadFocus) {
    const back = ui.opener && document.contains(ui.opener) ? ui.opener : document.querySelector('[data-barba="container"]');
    if (back) {
      if (back !== ui.opener && !back.hasAttribute("tabindex")) back.setAttribute("tabindex", "-1");
      back.focus({ preventScroll: true, focusVisible: back === ui.opener });
    }
  }
  ui.opener = null;
  const tl = gsap.timeline({ onComplete: done });
  ui.closeTl = tl;
  if (reducedMotion) { tl.to(ui.wrap, { autoAlpha: 0, duration: 0.25, ease: "none" }); return; }
  // Knipoog, de ogen poppen eraf en de kaart wordt zijn hoek in gezogen
  if (choice) tl.call(() => { ui.eyes?.lookAtYou(); ui.eyes?.blink(); }, null, 0);
  if (ui.eyesEl) popOff(tl, [ui.eyesEl], choice ? 0.12 : 0);
  tl.to(ui.card, { keyframes: [
    { scale: 1.03, duration: 0.08, ease: "power2.out" },
    { scale: 0, rotation: -8, duration: 0.4, ease: "back.in(1.4)" },
  ] }, choice ? 0.2 : 0.08);
}

function cookieBannerAfterEnter() {
  if (cookieShown) return;
  if (consent && !/[?&]cookies\b/.test(location.search)) return;
  gsap.delayedCall(reducedMotion ? 0 : 0.5, () => { if (!cookieShown) openCookieBanner(); });
}

function initCookieBanner() {
  const html = document.documentElement;
  if (html.classList.contains("w-editor") || html.classList.contains("wf-design-mode")) { cookieUI = false; return; }
  consent = readConsent();
  if (consent) applyConsent(consent);
  // Meteen uit de container halen (niet pas bij het openen): dan neemt een paginawissel hem nooit mee
  cookieUI = findCookieBanner() || false;
  // Opnieuw kiezen: "Cookies" in de footer (of waar dan ook). Vóór Barba en de scroll-links, die blijven eraf.
  document.addEventListener("click", (e) => {
    if (e.button) return;
    const t = e.target.closest?.('[data-cookie-settings], a[href="#cookies"], a[href="#cookie-instellingen"]');
    if (!t || !cookieUI) return;
    e.preventDefault();
    e.stopPropagation();
    openCookieBanner({ view: "prefs", reopen: !!consent, opener: t });
  }, true);
  window.stercqCookies = {
    open: () => openCookieBanner({ view: "prefs", reopen: !!consent }),
    get: () => (consent ? { functioneel: true, ...consent } : null),
    reset: () => {
      document.cookie = `${CONSENT_KEY}=; max-age=0; path=/`;
      consent = null;
      document.documentElement.removeAttribute("data-consent");
      if (cookieUI?.open) closeCookieBanner(null);
      gsap.delayedCall(0.8, () => openCookieBanner());
    },
  };
  // Vangnet: als de binnenkomst ergens blijft hangen, komt hij toch (niet over de preloader heen)
  setTimeout(() => {
    if (!cookieShown && (!consent || /[?&]cookies\b/.test(location.search)) && !html.classList.contains("pl-running")) openCookieBanner();
  }, 9000);
}

// Na een paginawissel: een banner die in de nieuwe container meekwam (als hij in Webflow in de pagina staat)
// is dubbel, de eerste ligt al buiten de container
function dropCookieCopies(c) {
  c?.querySelectorAll?.("[data-cookie]").forEach((el) => { if (el !== cookieUI?.wrap) el.remove(); });
}

// ==========================================================
// INIT
// ==========================================================

function initSite() {
  checkShownEarly();
  guardTurnstileScript();
  initLenis();
  // Zo vroeg mogelijk: hij ligt al over de pagina (CSS), de rest wordt eronder opgebouwd
  const preloader = startPreloader();
  initBarba();
  initBoldFullScreenNavigation();
  initSamePageLinks();
  repairHeaderLinks();
  initAccessNames();
  initHeaderStates();
  initScrolledState();
  initCursorSticker();
  initWordmarkHop();
  initCookieBanner();
  updateCurrentNav();
  moveIndicator(window.location.href, true);
  const container = document.querySelector('[data-barba="container"]');
  // De Durfladder begint onderaan: vóór alles wat meet wat er in beeld staat
  if (isUpPage(container)) resetScroll(container);
  // Ook als er bij het opbouwen iets misgaat: de preloader speelt en gaat weer weg
  try { initPage(container || document, { stickers: !container }); } finally { preloader?.start(); }
  initFirstEnter(preloader);
}

// Terug op de site uit de bfcache (van een andere site terug): niet blijven hangen in een wissel of een open menu
window.addEventListener("pageshow", (e) => {
  if (!e.persisted) return;
  document.documentElement.classList.remove("is-transitioning");
  setNavigationStatus(false);
  unlockScroll();
  ScrollTrigger.refresh();
});

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initSite);
} else {
  initSite();
}
