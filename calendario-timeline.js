(function () {
  'use strict';
  const K = window.CalendarCore;
  const el = id => document.getElementById(id);
  const html = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c]));
  const monthLabel = key => key.slice(5) + '/' + key.slice(0, 4);
  const shortDate = date => date.slice(8) + '/' + date.slice(5, 7);
  const titleDate = date => shortDate(date) + '/' + date.slice(0, 4);
  const grid = el('timelineGrid'), input = el('timelineMonth'), detail = el('timelineDetail');
  let period, selectedMonth, state, report;
  let exporting = false;

  function message(text, error = false) {
    el('timelineMessage').textContent = text;
    el('timelineMessage').classList.toggle('error', error);
  }

  function selectMonth(month, scroll = true) {
    grid.querySelector('[aria-current]')?.removeAttribute('aria-current');
    selectedMonth = month;
    input.value = monthLabel(month);
    input.removeAttribute('aria-invalid');
    const target = grid.querySelector(`[data-timeline-month="${month}"]`);
    target?.setAttribute('aria-current', 'true');
    const position = period.indexOf(month);
    el('timelinePrevious').disabled = position === 0;
    el('timelineNext').disabled = position === period.length - 1;
    if (scroll && target) {
      const label = target.closest('tr').firstElementChild;
      grid.scrollLeft += target.closest('th').getBoundingClientRect().left - label.getBoundingClientRect().right;
    }
  }

  function eventCard(event) {
    const category = K.TIMELINE_TYPES[event.type], amount = K.eventAmount(event);
    const label = event.type === 'incorporation' && K.cents(event.premium) > 0n ? 'Prêmio incorporado' : category.short;
    const status = K.eventStatus(event, state.data.local_as_of);
    return `<button type="button" class="timeline-event ${event.type}" data-timeline-event="${html(event.id)}">
      <span><strong>${label}</strong><time datetime="${event.date}">${shortDate(event.date)}</time></span>
      <small>${amount === null ? html(status) : K.cash(amount)}${status === 'Projetado' ? ' · proj.' : ''}</small>
    </button>`;
  }

  function update(nextState) {
    state = nextState;
    report = K.timelineData(state.data.instruments, state.filtered, state.operation);
    const headers = period.map(month => `<th scope="col"><button type="button" data-timeline-month="${month}">${monthLabel(month)}</button></th>`).join('');
    const previousTop = grid.scrollTop;
    grid.innerHTML = `<table class="debt-timeline-table"><thead><tr><th scope="col">Emissão / série</th>${headers}</tr></thead><tbody>
      ${report.rows.map(({instrument, byMonth}) => `<tr><th scope="row"><strong>${html(instrument.label)}</strong><span>${html(instrument.series)}</span><small>${html(instrument.code)}</small></th>
        ${period.map(month => `<td>${(byMonth.get(month) || []).map(eventCard).join('')}</td>`).join('')}</tr>`).join('')}
      </tbody></table>`;
    selectMonth(selectedMonth);
    grid.scrollTop = previousTop;
    el('exportTimeline').disabled = exporting || report.events.length === 0;
    const notices = [
      report.events.length ? '' : 'Nenhum evento no período para os filtros selecionados.',
      state.recompositionAvailable ? '' : 'Fonte de recomposição indisponível.',
      state.waiverAvailable ? '' : 'Fonte de waivers indisponível.'
    ];
    message(notices.filter(Boolean).join(' '));
  }

  function mount(initialState, initialMonth) {
    const current = initialState.today.slice(0, 7);
    const latest = initialState.data.events.reduce((max, e) => e.date.slice(0, 7) > max ? e.date.slice(0, 7) : max, K.START_MONTH);
    period = K.monthRange(K.START_MONTH, current > latest ? current : latest);
    selectedMonth = period.includes(initialMonth) ? initialMonth : K.START_MONTH;
    el('timelineRange').textContent = `De ${monthLabel(period[0])} a ${monthLabel(period.at(-1))} · segue os filtros do calendário`;
    el('timelineLegend').innerHTML = Object.entries(K.TIMELINE_TYPES).map(([type, meta]) => `<span><i class="dot ${type}"></i>${meta.label}</span>`).join('');
    update(initialState);
  }

  function showEvent(event) {
    const status = K.eventStatus(event, state.data.local_as_of);
    const amount = K.eventAmount(event);
    el('timelineDetailTitle').textContent = event.title;
    const source = event.type === 'waiver'
      ? `<a href="./obrigacoes.html?operation=${encodeURIComponent(event.operation)}">Consultar obrigações ↗</a>`
      : event.type === 'recomposition'
        ? `<p>Parcela ${event.installment}/6 · PMT de referência em ${titleDate(event.target_payment_date)}.</p><a href="./recomposicao.html?month=${event.competence}&amp;instrument=${encodeURIComponent(event.code)}">Ver formação da PMT ↗</a>`
        : `<a href="./vortx.html?instrument=${encodeURIComponent(event.code)}">Conferir instrumento na conciliação ↗</a>`;
    el('timelineDetailBody').innerHTML = `<p>${html(event.company)} · ${html(event.series)} · ${html(event.code)}</p>
      <span class="event-type ${event.type}">${html(titleDate(event.date))} · ${html(status)}</span>
      ${amount === null ? '' : `<p class="event-amount">${K.cash(amount)}</p>`}
      ${event.source ? `<p>${html(event.source)}</p>` : ''}
      ${event.note ? `<p>${html(event.note)}</p>` : ''}${source}`;
    detail.showModal();
  }

  el('timelineJump').addEventListener('submit', event => {
    event.preventDefault();
    const match = input.value.match(/^(0?[1-9]|1[0-2])\/?(\d{4})$/);
    const month = match ? match[2] + '-' + match[1].padStart(2, '0') : '';
    if (!period.includes(month)) {
      input.setAttribute('aria-invalid', 'true');
      message(`Digite um mês entre ${monthLabel(period[0])} e ${monthLabel(period.at(-1))} no formato MM/AAAA.`, true);
      return;
    }
    selectMonth(month);
    message(`Exibindo ${monthLabel(month)}.`);
  });
  input.addEventListener('input', () => {
    if (/^\d{3}$/.test(input.value)) input.value = input.value.slice(0, 2) + '/' + input.value[2];
  });
  el('timelinePrevious').addEventListener('click', () => selectMonth(period[period.indexOf(selectedMonth) - 1]));
  el('timelineNext').addEventListener('click', () => selectMonth(period[period.indexOf(selectedMonth) + 1]));
  el('timelineStart').addEventListener('click', () => selectMonth(period[0]));
  el('timelineToday').addEventListener('click', () => selectMonth(state.today.slice(0, 7) < period[0] ? period[0] : state.today.slice(0, 7)));
  grid.addEventListener('click', event => {
    const month = event.target.closest('[data-timeline-month]');
    if (month) selectMonth(month.dataset.timelineMonth);
    const item = event.target.closest('[data-timeline-event]');
    if (item) showEvent(report.events.find(e => e.id === item.dataset.timelineEvent));
  });
  el('exportTimeline').addEventListener('click', async () => {
    const button = el('exportTimeline');
    exporting = true;
    button.disabled = true;
    message('Preparando a planilha…');
    try {
      const file = await window.TimelineWorkbook.build(K, period, report, selectedMonth, state);
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'linha-do-tempo-divida-axs.xlsx';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      message('Planilha exportada com os filtros selecionados.');
    } catch (error) {
      console.error(error);
      message('Não foi possível exportar a planilha. Tente novamente.', true);
    } finally {
      exporting = false;
      button.disabled = report.events.length === 0;
    }
  });

  window.DebtTimeline = { mount, update };
})();
