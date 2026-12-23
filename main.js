'use strict';
(() => {
  const one = (selector, root = document) => root.querySelector(selector);
  const all = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const text = value => String(value || '').trim().replace(/\s+/g, ' ');
  const css = document.documentElement;
  css.classList.add('js');

  // Native links still navigate without JS. A disclosure, not a modal: don't trap focus.
  const menu = one('[data-menu-toggle], .menu');
  const nav = menu && document.getElementById(menu.getAttribute('aria-controls'));
  if (menu && nav) {
    menu.hidden = false;
    function menuOpen(open) {
      menu.setAttribute('aria-expanded', String(open));
      menu.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
      nav.classList.toggle('open', open);
      nav.classList.toggle('is-open', open);
    }
    menu.addEventListener('click', () => menuOpen(menu.getAttribute('aria-expanded') !== 'true'));
    nav.addEventListener('click', e => { if (e.target.closest('a[href]')) menuOpen(false); });
    const outside = e => {
      if (!nav.contains(e.target) && !menu.contains(e.target)) menuOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
        menuOpen(false); menu.focus();
      }
    });
    // Use visibility (the actual CSS breakpoint), not an independently maintained number.
    window.addEventListener('resize', () => { if (!menu.getClientRects().length) menuOpen(false); }, {passive: true});
  }

  const live = document.createElement('span');
  live.setAttribute('role', 'status');
  live.style.cssText = 'position:absolute;width:1px;height:1px;padding:0;overflow:hidden;clip-path:inset(50%);white-space:nowrap;';
  document.body.append(live);
  const plurals = new Intl.PluralRules('ru');
  const plural = (n, words) => words[plurals.select(n)] || words.other;
  const wordService = {one: 'услуга', few: 'услуги', many: 'услуг', other: 'услуги'};
  const wordSpecialist = {one: 'специалист', few: 'специалиста', many: 'специалистов', other: 'специалиста'};
  const rub = new Intl.NumberFormat('ru-RU', {style:'currency', currency:'RUB', minimumFractionDigits:0, maximumFractionDigits:0});
  const money = n => rub.format(n);

  // Category filters change visibility only: choices from other categories stay in the estimate.
  function bindFilters(buttonKey, cardAttribute, categoryKey, noun) {
    const attr = buttonKey.replace(/[A-Z]/g, c => '-' + c.toLowerCase());
    const buttons = all('[data-' + attr + ']');
    const cards = all(cardAttribute);
    if (!buttons.length || !cards.length) return;
    function apply(active, announce) {
      const key = active.dataset[buttonKey];
      for (const button of buttons) {
        const selected = button === active;
        button.setAttribute('aria-pressed', String(selected));
        button.classList.toggle('is-active', selected);
      }
      let count = 0;
      for (const card of cards) {
        const tags = (card.dataset[categoryKey] || '').split(/[\s,]+/);
        card.hidden = key !== 'all' && !tags.includes(key);
        if (!card.hidden) count++;
      }
      if (announce) live.textContent = text(active.textContent) + ': ' + count + ' ' + plural(count, noun) + '.';
    }
    for (const button of buttons) button.addEventListener('click', () => apply(button, true));
    apply(buttons.find(b => b.getAttribute('aria-pressed') === 'true') || buttons[0], false);
  }
  bindFilters('serviceFilter','[data-service-card]','category',wordService);
  bindFilters('teamFilter','[data-team-card]','specialty',wordSpecialist);

  const choices = all('input[type="checkbox"][data-service-choice]');
  function selectedServices() {
    return choices.filter(input => input.checked).map(input => {
      const card = input.closest('[data-service-card]');
      const label = text(input.dataset.label || card?.dataset.label || (card && one('h3,h4',card)?.textContent) || input.value);
      const price = Number(input.dataset.price || card?.dataset.price || '0');
      return {label, price};
    }).filter(row => row.label && Number.isSafeInteger(row.price) && row.price >= 0);
  }
  const estimateList = one('[data-estimate-list]');
  const emptyList = estimateList ? Array.from(estimateList.childNodes, node => node.cloneNode(true)) : [];
  const hasEmptyCopy = Boolean(estimateList && text(estimateList.textContent));
  const clear = one('[data-estimate-clear]');
  function updateEstimate(announce) {
    const selected = selectedServices();
    const amount = money(selected.reduce((sum, item) => sum + item.price, 0));
    const total = selected.length ? 'от '+amount : amount;
    const count = selected.length + ' ' + plural(selected.length, wordService);
    for (const node of all('[data-estimate-total]')) node.textContent = total;
    for (const node of all('[data-estimate-count]')) node.textContent = count;
    if (estimateList) {
      const lines = selected.map(({label, price}) => {
        const row = document.createElement('li'), name = document.createElement('span'), value = document.createElement('span');
        name.textContent = label; value.textContent = 'от '+money(price); row.append(name, value); return row;
      });
      if (!lines.length && hasEmptyCopy) lines.push(...emptyList.map(node => node.cloneNode(true)));
      if (!lines.length) {
        const empty = document.createElement('li'); empty.textContent = 'Пока ничего не выбрано'; lines.push(empty);
      }
      estimateList.replaceChildren(...lines);
    }
    for (const input of choices) input.closest('[data-service-card]')?.classList.toggle('is-selected', input.checked);
    if (clear) clear.disabled = selected.length === 0;
    const plannerSummary = one('[data-plan-estimate]');
    if (plannerSummary) {
      plannerSummary.hidden = !selected.length;
      plannerSummary.textContent = selected.length ? 'В заявке: '+selected.map(row => row.label).join(', ')+'. Ориентир: '+total+'.' : '';
    }
    if (announce) {
      const announcePrice = !one('[data-estimate-total][aria-live]');
      live.textContent = selected.length ? 'В расчёте: ' + count + '.' + (announcePrice ? ' Ориентировочная сумма: ' + total + '.' : '') : 'Список услуг очищен.';
    }
  }
  for (const input of choices) input.addEventListener('change', () => updateEstimate(true));
  clear?.addEventListener('click', () => {
    for (const input of choices) input.checked = false;
    // A disabled, newly cleared control should not lose keyboard focus to the body.
    const hadFocus = document.activeElement === clear;
    updateEstimate(true);
    if (hadFocus) {
      const summary = one('[data-estimate-count], [data-estimate-total]');
      if (summary) {
        summary.setAttribute('tabindex','-1'); summary.focus({preventScroll:true});
      }
    }
  });
  updateEstimate(false);
  window.addEventListener('pageshow', () => updateEstimate(false));

  // The range's native arrow / Page / Home / End controls also work with touch and assistive tech.
  for (const container of all('[data-compare]')) {
    const range = one('[data-compare-range]',container);
    if (!range) continue;
    const update = () => {
      const min = range.min === '' ? 0 : Number(range.min), max = range.max === '' ? 100 : Number(range.max);
      const value = Number(range.value);
      const pct = Math.max(0, Math.min(100, max > min ? (value-min)*100/(max-min) : 50));
      container.style.setProperty('--compare', pct+'%');
      range.setAttribute('aria-valuetext', 'Граница сравнения: ' + Math.round(pct) + ' процентов от левого края');
    };
    range.addEventListener('input', update); range.addEventListener('change', update); update();
  }


  // The form is self-contained: no endpoint, analytics event, browser storage or download.
  // method="dialog" also prevents a navigation if the listener has not initialized.
  const form = one('#visit-application'), fields = one('#application-fields'), purpose = one('#purpose'),
    doctor = one('#visit-doctor'), name = one('#visit-name'), contact = one('#visit-contact'),
    channelLabel = one('#visit-contact-label'), receipt = one('#appointment-result');
  if (!form || !fields || !purpose || !doctor || !name || !contact || !receipt) return;
  const channels = {
    call: {title:'Звонок', label:'Номер телефона', placeholder:'+7 999 123-45-67', type:'tel'},
    telegram: {title:'Telegram', label:'Телефон или имя в Telegram', placeholder:'@username или номер телефона', type:'text'},
    whatsapp: {title:'WhatsApp', label:'Телефон в WhatsApp', placeholder:'+7 999 123-45-67', type:'tel'}
  };
  const radios = all('input[name="forma-channel"]', form);
  const channel = () => radios.find(el => el.checked)?.value || 'call';
  const channelInfo = () => channels[channel()];
  const validation = new Map([[name,one('#visit-name-error')],[contact,one('#visit-contact-error')]]);
  const phoneOk = value => /^[+]?[0-9][0-9 ()–-]*$/u.test(value) && /^\d{7,15}$/u.test(value.replace(/\D/g,''));
  function messageFor(input) {
    const value = input.value.trim();
    if (input === name) return /\p{L}/u.test(value) ? '' : 'Введите имя, по которому к вам можно обратиться.';
    if (phoneOk(value) || (channel() === 'telegram' && /^@?[A-Za-z][A-Za-z0-9_]{3,31}$/u.test(value))) return '';
    return channel() === 'telegram' ? 'Введите номер телефона или имя пользователя Telegram, например @username.' : 'Укажите номер телефона, включая код страны.';
  }
  function markField(input, message) {
    const hint = validation.get(input);
    hint.textContent = message;
    hint.hidden = !message;
    if (message) input.setAttribute('aria-invalid','true');
    else input.removeAttribute('aria-invalid');
  }
  function renderChannel(wipe) {
    const spec = channelInfo();
    if (wipe) contact.value = '';
    channelLabel.textContent = spec.label;
    contact.type = spec.type;
    contact.inputMode = spec.type;
    contact.placeholder = spec.placeholder;
    contact.autocapitalize = 'none';
    contact.spellcheck = false;
    markField(contact,'');
  }
  for (const [input] of validation) {
    input.addEventListener('blur', () => { if (input.value) markField(input,messageFor(input)); });
    input.addEventListener('input', () => { if (input.hasAttribute('aria-invalid')) markField(input,messageFor(input)); });
  }
  for (const radio of radios) radio.addEventListener('change', () => renderChannel(true));
  purpose.addEventListener('change', () => {
    if (purpose.value !== 'first' && purpose.value !== doctor.value) doctor.value = '';
  });
  doctor.addEventListener('change', () => { if (doctor.value) purpose.value = doctor.value; });
  function formMode() {
    receipt.hidden = true; form.hidden = false;
    for (const key of ['purpose','doctor','channel']) one('[data-confirm-'+key+']').textContent = '';
    one('[data-confirm-doctor-row]').hidden = true;
  }
  for (const link of all('a[href="#visit"]')) link.addEventListener('click', () => {
    formMode();
    if (link.hasAttribute('data-team-select')) { doctor.value = link.dataset.purpose || ''; if (doctor.value) purpose.value = doctor.value; }
  });
  function clearContact() {
    name.value = ''; contact.value = '';
    for (const [input] of validation) markField(input,'');
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    let first = null;
    for (const [input] of validation) {
      const problem = messageFor(input); markField(input,problem);
      if (problem && !first) first = input;
    }
    if (first) { first.focus(); return; }
    one('[data-confirm-purpose]').textContent = purpose.selectedOptions[0].textContent;
    one('[data-confirm-doctor]').textContent = doctor.value ? doctor.selectedOptions[0].textContent : '';
    one('[data-confirm-doctor-row]').hidden = !doctor.value;
    one('[data-confirm-channel]').textContent = channelInfo().title;
    clearContact(); form.reset(); renderChannel(false);
    form.hidden = true; receipt.hidden = false;
    one('#appointment-result-title').focus();
  });
  one('#new-appointment').addEventListener('click', () => { formMode(); purpose.focus(); });
  window.addEventListener('pagehide', () => { clearContact(); });
  window.addEventListener('pageshow', event => { if (event.persisted) { clearContact(); formMode(); renderChannel(false); } });
  form.noValidate = true;
  renderChannel(false);
  fields.disabled = false;
})();
