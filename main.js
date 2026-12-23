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
      plannerSummary.textContent = selected.length ? 'В памятке: '+selected.map(row => row.label).join(', ')+'. Ориентир: '+total+'.' : '';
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
  if (!one('[data-plan-estimate]') && one('#checklist')) {
    const summary = document.createElement('p'); summary.dataset.planEstimate = ''; summary.className = 'plan-estimate';
    summary.hidden = true; one('#checklist').before(summary);
  }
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

  const purpose = one('#purpose'), checklist = one('#checklist'), feedback = one('#feedback');
  if (!purpose || !checklist) return;
  purpose.disabled = false;
  const prompts = {
    first: ['Выпишите вопросы, на которые хотите получить ответ.', 'Соберите снимки и заключения, если они у вас есть.', 'Отметьте, что для вас важно в плане визитов.'],
    care: ['Вспомните, когда проходили гигиену.', 'Запишите названия средств для домашнего ухода.', 'Отметьте, что хотите уточнить у гигиениста.'],
    restore: ['Соберите имеющиеся снимки и сведения о предыдущем лечении.', 'Подготовьте вопросы о материалах и этапах восстановления.', 'Запишите, что хотели бы обсудить на встрече.'],
    aesthetic: ['Подумайте, какие детали улыбки хотите обсудить.', 'Запишите вопросы о возможных подходах и их ограничениях.', 'Отметьте, что для вас важнее всего при выборе.'],
    treatment: ['Запишите, что хотите обсудить на приёме.', 'Возьмите имеющиеся снимки и заключения.', 'Отметьте вопросы об этапах лечения.']
  };
  const legacyTopics = new Map([['Первая консультация','first'], ['Профилактика','care'], ['Лечение зубов','treatment'], ['Восстановление','restore'], ['Эстетика улыбки','aesthetic']]);
  const topicKey = () => legacyTopics.get(purpose.value) || purpose.value || 'first';
  const topicLabel = () => text(purpose.selectedOptions[0]?.textContent) || 'Первая консультация';
  const checklistLines = () => prompts[topicKey()] || prompts.first;
  let specialist = '', specialtyTopic = '';
  const setFeedback = value => { if (feedback) feedback.textContent = value; };
  function setTopic(key) {
    if (!key) return false;
    const option = Array.from(purpose.options).find(o => o.value === key || legacyTopics.get(o.value) === key || text(o.textContent) === key);
    if (!option) return false;
    purpose.value = option.value; return true;
  }
  function syncPlan() {
    checklist.replaceChildren(...checklistLines().map(label => {
      const li = document.createElement('li'); li.textContent = label; return li;
    }));
    const chosen = one('[data-chosen-specialist]');
    if (chosen) { chosen.hidden = !specialist; chosen.textContent = specialist ? 'Специалист: '+specialist : ''; }
    setFeedback('');
  }
  function forgetSpecialist() { specialist = ''; specialtyTopic = ''; }
  purpose.addEventListener('change', () => {
    if (specialtyTopic && specialtyTopic !== topicKey()) forgetSpecialist();
    syncPlan();
  });
  for (const trigger of all('[data-plan-link],[data-purpose],[data-team-select]')) {
    trigger.addEventListener('click', () => {
      const card = trigger.closest('[data-team-card]');
      if (trigger.hasAttribute('data-team-select')) {
        const key = trigger.dataset.purpose || card?.dataset.specialty?.split(/[\s,]+/)[0];
        if (key) setTopic(key);
        specialist = text(trigger.dataset.specialist || card?.dataset.specialist || (card && one('h3,h4',card)?.textContent));
        specialtyTopic = topicKey();
      } else if (setTopic(trigger.dataset.purpose) && specialtyTopic !== topicKey()) {
        forgetSpecialist();
      }
      syncPlan();
    });
  }
  syncPlan();
  window.addEventListener('pageshow', () => {
    if (specialtyTopic && specialtyTopic !== topicKey()) forgetSpecialist();
    syncPlan();
  });

  function download(name, type, content) {
    const url = URL.createObjectURL(new Blob([content], {type}));
    const link = document.createElement('a'); link.href = url; link.download = name;
    document.body.append(link); link.click(); link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 8000);
  }
  function planLines() {
    const rows = selectedServices();
    const lines = ['Тема: ' + topicLabel()];
    if (specialist) lines.push('Специалист: ' + specialist);
    if (rows.length) lines.push('', 'Выбранные услуги:', ...rows.map(({label, price}) => label + ': от ' + money(price)), 'Ориентировочная сумма: от ' + money(rows.reduce((sum,row) => sum+row.price,0)) + '.', 'Состав и стоимость плана уточняют на консультации.');
    lines.push('', 'Что подготовить:', ...checklistLines().map((t,i) => (i+1) + '. ' + t));
    return lines;
  }
  const tools = one('.planner-tools'); if (tools) tools.hidden = false;
  one('#save-note')?.addEventListener('click', () => {
    download('forma-pamyatka.txt','text/plain;charset=utf-8','\uFEFF'+['ФОРМА', 'Памятка перед визитом', '', ...planLines(), '', 'Памятка для подготовки. Визит не забронирован.', ''].join('\r\n'));
    setFeedback('Памятка подготовлена в текстовом файле.');
  });

  const form = one('#reminder'), date = one('#visit-date'), show = one('#show-reminder');
  if (!form || !date || !show) return;
  const ymd = d => [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  function initDate() {
    const today = new Date(); date.min = ymd(today);
    if (!date.value || date.value < date.min) { today.setDate(today.getDate()+1); date.value = ymd(today); }
  }
  show.addEventListener('click', () => {
    form.hidden = !form.hidden; show.setAttribute('aria-expanded', String(!form.hidden)); setFeedback('');
    if (!form.hidden) { initDate(); date.focus(); }
  });
  // RFC 5545 limits content lines to 75 UTF-8 octets (including continuation space).
  const encoder = new TextEncoder();
  function fold(line) {
    let size = 0, out = '';
    for (const char of line) {
      const n = encoder.encode(char).length;
      if (size+n > 75) { out += '\r\n '; size = 1; }
      out += char; size += n;
    }
    return out;
  }
  const escapeIcs = value => value.replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/;/g,'\\;').replace(/,/g,'\\,');
  form.addEventListener('submit', event => {
    event.preventDefault(); date.min = ymd(new Date());
    if (!form.reportValidity() || !/^\d{4}-\d{2}-\d{2}$/.test(date.value)) return;
    // All-day local date; next civil day, rather than +24h across DST boundaries.
    const day = date.value, end = new Date(day+'T12:00:00'); end.setDate(end.getDate()+1);
    const stamp = new Date().toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');
    const summary = 'Подготовиться к визиту: '+topicLabel().toLocaleLowerCase('ru');
    const description = [...planLines(), '', 'Личное напоминание. Запись на приём не оформлена.'].join('\n');
    const data = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Forma//Visit Planner//RU','CALSCALE:GREGORIAN','METHOD:PUBLISH','BEGIN:VEVENT','UID:forma-reminder-'+day+'-'+purpose.selectedIndex+'@local.invalid','DTSTAMP:'+stamp,'DTSTART;VALUE=DATE:'+day.replace(/-/g,''),'DTEND;VALUE=DATE:'+ymd(end).replace(/-/g,''),'SUMMARY:'+escapeIcs(summary),'DESCRIPTION:'+escapeIcs(description),'TRANSP:TRANSPARENT','END:VEVENT','END:VCALENDAR'];
    download('forma-napominanie.ics','text/calendar;charset=utf-8',data.map(fold).join('\r\n')+'\r\n');
    setFeedback('Файл для календаря подготовлен. Откройте его, чтобы добавить напоминание.');
  });
})();
