// UzTerm site: small progressive enhancements. Every page works without this file.
(function () {
  'use strict';

  // Header border once the page scrolls
  var head = document.querySelector('.site-head');
  if (head) {
    var onScroll = function () { head.classList.toggle('scrolled', window.scrollY > 8); };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // Mobile menu
  var menuBtn = document.querySelector('.menu-btn');
  var nav = document.getElementById('nav');
  if (menuBtn && nav) {
    menuBtn.addEventListener('click', function () {
      var open = nav.classList.toggle('open');
      menuBtn.setAttribute('aria-expanded', String(open));
    });
    nav.addEventListener('click', function (e) {
      if (e.target.closest('a')) { nav.classList.remove('open'); menuBtn.setAttribute('aria-expanded', 'false'); }
    });
  }

  // Language switch keeps the section you are reading (ids are the same in both languages)
  document.querySelectorAll('a[data-lang-switch]').forEach(function (a) {
    a.addEventListener('click', function () {
      if (location.hash) a.setAttribute('href', a.getAttribute('href').split('#')[0] + location.hash);
    });
  });

  // Primary download button follows the visitor's platform
  var dl = document.querySelector('[data-dl-primary]');
  if (dl) {
    var ua = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
    var full = (ua + ' ' + navigator.userAgent).toLowerCase();
    var os = /iphone|ipad|android/.test(full) ? null
      : /mac/.test(full) ? 'mac'
      : /win/.test(full) ? 'win'
      : /linux|x11/.test(full) ? 'linux' : null;
    if (os && os !== 'mac') {
      var href = dl.getAttribute('data-href-' + os);
      var label = dl.getAttribute('data-label-' + os);
      if (href && label) {
        dl.setAttribute('href', href);
        var l = dl.querySelector('.label');
        if (l) l.textContent = label;
        var alt = document.querySelector('[data-dl-alt]');
        if (alt) alt.hidden = true;
      }
    }
  }

  // Copy buttons on code blocks
  var copyLabel = document.documentElement.lang === 'tr' ? ['Kopyala', 'Kopyalandı'] : ['Copy', 'Copied'];
  document.querySelectorAll('pre.code').forEach(function (pre) {
    if (!navigator.clipboard) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'copy';
    b.textContent = copyLabel[0];
    b.addEventListener('click', function () {
      var code = pre.querySelector('code');
      var text = Array.prototype.map.call(code.childNodes, function (n) {
        return n.nodeType === 1 && n.classList.contains('p') ? '' : n.textContent;
      }).join('').replace(/[ \t]+#.*$/gm, '').trim();
      navigator.clipboard.writeText(text).then(function () {
        b.textContent = copyLabel[1];
        setTimeout(function () { b.textContent = copyLabel[0]; }, 1500);
      });
    });
    pre.appendChild(b);
  });

  // Docs: table of contents open on wide screens, collapsed on phones; highlight the current section
  var toc = document.querySelector('.toc');
  if (toc) {
    var det = toc.querySelector('details');
    var mq = window.matchMedia('(max-width: 960px)');
    var sync = function () { if (det) det.open = !mq.matches; };
    sync();
    if (mq.addEventListener) mq.addEventListener('change', sync);
    toc.addEventListener('click', function (e) { if (e.target.closest('a') && mq.matches && det) det.open = false; });

    var links = Array.prototype.slice.call(toc.querySelectorAll('a[href^="#"]'));
    var targets = links.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); }).filter(Boolean);
    if (targets.length) {
      var ticking = false;
      var spy = function () {
        ticking = false;
        var current = targets[0].id;
        var line = window.innerHeight * 0.3;
        for (var i = 0; i < targets.length; i++) {
          if (targets[i].getBoundingClientRect().top < line) current = targets[i].id;
        }
        if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) current = targets[targets.length - 1].id;
        links.forEach(function (a) { a.classList.toggle('active', a.getAttribute('href') === '#' + current); });
      };
      window.addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(spy); } }, { passive: true });
      spy();
    }
  }
})();
