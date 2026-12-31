// Makes a static spec-screen page clickable (TD78 Story 15a). The exporter inlines this file into
// every page, after a JSON block `ds-nav`: `routes` maps a production path to a page, `actions` maps
// a selector to the page its click opens. A link with no page and a control with no action say that
// they are not simulated; they never lead somewhere else.
(function () {
  const config = JSON.parse(document.getElementById('ds-nav').textContent);
  const NOTE = 'Não simulado no protótipo';
  const handled = new Set();

  function mark(element) {
    element.setAttribute('data-ds-not-simulated', '');
    element.setAttribute('aria-disabled', 'true');
    element.setAttribute('title', NOTE);
    element.addEventListener('click', function (event) {
      event.preventDefault();
    });
  }

  Object.keys(config.actions).forEach(function (selector) {
    document.querySelectorAll(selector).forEach(function (element) {
      handled.add(element);
      element.setAttribute('data-ds-goto', config.actions[selector]);
      element.addEventListener('click', function (event) {
        event.preventDefault();
        window.location.assign(config.actions[selector]);
      });
    });
  });

  document.querySelectorAll('a[href^="/"]').forEach(function (anchor) {
    if (handled.has(anchor)) return;
    const page = config.routes[anchor.getAttribute('href').split(/[?#]/)[0]];
    if (page) anchor.setAttribute('href', page);
    else mark(anchor);
  });

  document.querySelectorAll('button').forEach(function (button) {
    if (!handled.has(button)) mark(button);
  });

  document.querySelectorAll('form').forEach(function (form) {
    form.addEventListener('submit', function (event) {
      event.preventDefault();
    });
  });
})();
