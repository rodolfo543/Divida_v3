(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CalendarCore = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  'use strict';
  const TYPES = {payment: 'Pagamento de PMT', recomposition: 'Recomposição de fundo · 1/6', incorporation: 'Incorporação sem caixa', waiver: 'Waiver', maturity: 'Vencimento'};
  const START_MONTH = '2026-01';
  const TIMELINE_TYPES = {
    payment: {label: TYPES.payment, short: 'PMT', field: 'payment', ink: '135735'},
    recomposition: {label: 'Recomposição de fundo', short: 'Recomposição', field: 'recomposition', ink: '634600'},
    incorporation: {label: 'Incorporação de juros', short: 'Incorporação', field: 'incorporation', ink: '562791'},
    waiver: {label: TYPES.waiver, short: 'Waiver', ink: '841B56'},
    maturity: {label: TYPES.maturity, short: TYPES.maturity, field: 'payment', ink: '164D85'}
  };
  const months = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
  function cents(value) {
    if (value === null || value === undefined || value === '') return 0n;
    const m = String(value).match(/^(-?)(\d+)\.(\d{2})$/);
    if (!m) throw new Error('Valor monetário deve ter duas casas: ' + value);
    return (m[1] ? -1n : 1n) * (BigInt(m[2]) * 100n + BigInt(m[3]));
  }
  function cash(n) {
    const a = n < 0n ? -n : n;
    return (n < 0n ? '−' : '') + 'R$ ' + String(a / 100n).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ',' + String(a % 100n).padStart(2, '0');
  }
  function sum(events, field = 'payment') {return events.reduce((total, event) => total + cents(event[field]), 0n);}
  function parse(d) {return new Date(d + 'T12:00:00Z');}
  function iso(d) {return d.toISOString().slice(0, 10);}
  function shift(d, days) {const x = parse(d); x.setUTCDate(x.getUTCDate() + days); return iso(x);}
  function monthKey(year, month) {return `${year}-${String(month + 1).padStart(2, '0')}`;}
  function monthRange(start, end) {
    const date = parse(start + '-01'), result = [];
    while (iso(date).slice(0, 7) <= end) {
      result.push(iso(date).slice(0, 7));
      date.setUTCMonth(date.getUTCMonth() + 1);
    }
    return result;
  }
  function eventAmount(event) {
    const field = TIMELINE_TYPES[event.type]?.field;
    return field ? cents(event[field]) : null;
  }
  function eventStatus(event, asOf) {
    if (event.type === 'waiver') return event.status || 'Documentado';
    if (event.type === 'recomposition') return 'Planejado';
    return event.date > asOf ? 'Projetado' : 'Cronograma';
  }
  function timelineData(instruments, events, operation) {
    const filtered = events.filter(event => event.date.slice(0, 7) >= START_MONTH && TIMELINE_TYPES[event.type]);
    const byInstrument = new Map();
    for (const event of filtered) {
      if (!byInstrument.has(event.code)) byInstrument.set(event.code, new Map());
      const byMonth = byInstrument.get(event.code);
      const month = event.date.slice(0, 7);
      if (!byMonth.has(month)) byMonth.set(month, []);
      byMonth.get(month).push(event);
    }
    return {
      events: filtered,
      rows: instruments.filter(i => !operation || i.operation === operation)
        .map(instrument => ({instrument, byMonth: byInstrument.get(instrument.code) || new Map()}))
    };
  }
  function ordinaryPayment(event) {
    return cents(event.payment) - cents(event.extra);
  }
  function scheduledPayments(events, rule, date) {
    const payments = events.filter(event => event.code === rule.code && event.date >= date &&
      ['payment', 'maturity'].includes(event.type) && cents(event.payment) > 0n);
    if (rule.basis !== 'ordinary') return payments;
    return payments.some(event => typeof event.extra !== 'string') ? null : payments.filter(event => ordinaryPayment(event) > 0n);
  }
  function reserveCycle(calendar, funding, rule, next, date) {
    if (!funding || funding.generated_at !== calendar.generated_at || funding.local_as_of !== calendar.local_as_of) return null;
    const instrument = funding.instruments.find(item => item.code === rule.code);
    const cycle = instrument?.cycles.find(item => item.payment_date === next.date && (!item.id || item.id === next.id));
    const lastCycle = instrument?.cycles.at(-1);
    const dynamicEnded = rule.end === 'penultimate' && lastCycle && next.date > lastCycle.payment_date;
    if ((!cycle && !dynamicEnded) || (cycle && cents(cycle.payment) !== cents(next.payment))) return null;
    const month = date.slice(0, 7);
    const monthInstallments = cycle?.installments.filter(item => item.month <= month) || [];
    const installments = rule.verificationDay
      ? monthInstallments.filter(item => `${item.month}-${rule.verificationDay}` <= date)
      : monthInstallments;
    return {monthInstallments, installments, dynamicEnded, dynamic: cents(installments.at(-1)?.planned_cumulative)};
  }
  function projectFundBalances(instrument, monthEnds, calendar, funding, obligations) {
    const {code, operation} = instrument;
    const rules = {};
    for (const {balance} of obligations?.[operation]?.accounts || []) {
      if (balance?.kind === 'monthly_reserve') {
        if (balance.code === code) {
          rules.dynamic = balance;
          if (balance.component !== 'dynamic') rules.static = balance;
        }
        if (balance.subordinatedCode === code) rules.dynamic = {code};
      } else if (balance?.kind === 'shared_reserve' && balance.codes.includes(code)) {
        rules.static = rules.dynamic = {code, end: balance.end};
      } else if (balance?.kind === 'next_payments' && balance.component === 'static' && balance.code === code) {
        rules.static = balance;
      }
    }
    const staticPayments = rules.static && scheduledPayments(calendar.events, rules.static, calendar.local_as_of);
    const dynamicPayments = rules.dynamic === rules.static ? staticPayments
      : rules.dynamic && scheduledPayments(calendar.events, rules.dynamic, calendar.local_as_of);
    return monthEnds.map(date => {
      if (date < calendar.local_as_of) return {};
      const first = staticPayments?.findIndex(event => event.date > date);
      const pmt = rules.static?.basis === 'ordinary' ? ordinaryPayment : event => cents(event.payment);
      const fixed = first >= 0 ? staticPayments.slice(first, first + (rules.static.count || 1))
        .reduce((total, event) => total + pmt(event), 0n) : undefined;
      const next = dynamicPayments?.find(event => event.date > date);
      const dynamic = next ? reserveCycle(calendar, funding, rules.dynamic, next, date)?.dynamic : undefined;
      return {static: fixed, dynamic};
    });
  }
  function monthDays(year, month) {
    const start = monthKey(year, month) + '-01', first = parse(start), offset = (first.getUTCDay() + 6) % 7;
    const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
    const count = Math.ceil((days + offset) / 7) * 7;
    return Array.from({length: count}, (_, i) => shift(start, i - offset));
  }
  function matches(event, operation, type) {
    return (!operation || event.operation === operation) && (!type || (type === 'payment' ? ['payment','maturity'].includes(event.type) : event.type === type));
  }
  function grouped(events) {
    const map = new Map();
    events.forEach(event => {if (!map.has(event.date)) map.set(event.date, []); map.get(event.date).push(event);});
    return map;
  }
  function compareEvents(a, b) {
    return a.date.localeCompare(b.date) || a.company.localeCompare(b.company) || a.code.localeCompare(b.code) || a.id.localeCompare(b.id);
  }
  function withWaivers(calendar, obligations) {
    const waivers = [];
    for (const [operation, obligation] of Object.entries(obligations)) {
      for (const check of obligation.checks || []) {
        if (!check.calendarEvent) continue;
        const { date, code, status } = check.calendarEvent;
        const instrument = calendar.instruments.find(i => i.code === code && i.operation === operation);
        if (!instrument || !/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parse(date).getTime()) || iso(parse(date)) !== date) {
          throw new Error('Registro de waiver inválido: ' + operation);
        }
        const reference = check.references[0];
        const source = [obligation.sources[reference.source].label, reference.page ? 'p. ' + reference.page : ''].filter(Boolean).join(' · ');
        waivers.push({id: `waiver-${code}-${date}-${waivers.length + 1}`, date, operation, company: instrument.label,
          code, series: instrument.series, type: 'waiver', title: check.title, status, note: check.detail, source});
      }
    }
    return {...calendar, events: [...calendar.events.filter(e => e.type !== 'waiver'), ...waivers].sort(compareEvents)};
  }
  function withRecompositions(calendar, funding, referenceDay = 12) {
    if (funding.local_as_of !== calendar.local_as_of || funding.generated_at !== calendar.generated_at) throw new Error('As fontes de calendário e recomposição têm gerações diferentes.');
    if (!Number.isInteger(referenceDay) || referenceDay < 1 || referenceDay > 28) throw new Error('Dia de referência inválido.');
    const instruments = new Map(funding.instruments.map(i => [i.code, i]));
    const events = funding.contributions.map(row => {
      const instrument = instruments.get(row.code);
      if (!instrument?.eligible) throw new Error('Aporte sem instrumento aplicável: ' + row.code);
      return {id: `recomposition-${row.code}-${row.month}`, date: row.month + '-' + String(referenceDay).padStart(2,'0'),
        operation: row.operation, company: row.label, code: row.code, series: row.series, type: 'recomposition',
        title: TYPES.recomposition, payment: '0.00', interest: '0.00', amortization: '0.00', ordinary: '0.00',
        extra: '0.00', incorporation: '0.00', recomposition: row.amount, competence: row.month,
        target_payment_date: row.payment_date, target_payment: row.payment, installment: row.installment,
        planned_cumulative: row.planned_cumulative, reference_day: referenceDay, rank: row.rank, source_cycle_id: row.cycle_id,
        pending: row.pending, note: [instrument.note, row.pending ? instrument.review : ''].filter(Boolean).join(' ')};
    });
    const all = [...calendar.events.filter(e => e.type !== 'recomposition'), ...events].sort(compareEvents);
    if (new Set(all.map(e => e.id)).size !== all.length) throw new Error('Eventos duplicados na agenda.');
    return {...calendar, events: all, recomposition_count: events.length, recomposition_reference_day: referenceDay};
  }
  function escapeIcs(value) {return String(value ?? '').replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,');}
  function fold(line) {
    const lines = []; let part = '', length = 0;
    for (const char of line) {
      const bytes = new TextEncoder().encode(char).length;
      if (length + bytes > 75) {lines.push(part); part = ' '; length = 1;}
      part += char; length += bytes;
    }
    lines.push(part); return lines.join('\r\n');
  }
  function calendarFile(events, builtAt) {
    const stamp = new Date(builtAt).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
    const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//AXS Energia//Agenda da divida//PT-BR','CALSCALE:GREGORIAN','METHOD:PUBLISH','X-WR-CALNAME:AXS Energia - Agenda da dívida'];
    for (const e of events) {
      const description = e.type === 'waiver' ? [e.title, e.status, e.note, e.source].filter(Boolean).join('\n') : e.type === 'recomposition'
        ? `${e.company} · ${e.series} · ${e.code}\n${TYPES[e.type]}\nAporte planejado: ${cash(cents(e.recomposition))}\nCompetência: ${e.competence}\nParcela: ${e.installment}/6\nPMT alvo: ${e.target_payment_date} · ${cash(cents(e.target_payment))}\nDia ${e.reference_day}: referência de planejamento, não agendamento bancário. Não confirma transferência.\n${e.note || ''}`
        : `${e.company} · ${e.series} · ${e.code}\n${TYPES[e.type]}\nPMT: ${cash(cents(e.payment))}\nJuros pagos: ${cash(cents(e.interest))}\nAmortização: ${cash(cents(e.amortization))}\nIncorporação (sem caixa): ${cash(cents(e.incorporation))}\nCronograma do modelo; não confirma liquidação. Valores futuros sujeitos aos índices.\n${e.note || ''}`;
      lines.push('BEGIN:VEVENT', `UID:${e.id}@divida.axs`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${e.date.replace(/-/g, '')}`,
        `DTEND;VALUE=DATE:${shift(e.date, 1).replace(/-/g, '')}`, `SUMMARY:${escapeIcs(`${e.company} · ${e.series} · ${TYPES[e.type]}`)}`,
        `DESCRIPTION:${escapeIcs(description)}`, 'TRANSP:TRANSPARENT', 'STATUS:TENTATIVE','END:VEVENT');
    }
    lines.push('END:VCALENDAR'); return lines.map(fold).join('\r\n') + '\r\n';
  }
  return {TYPES, START_MONTH, TIMELINE_TYPES, months, cents, cash, sum, parse, iso, shift, monthKey, monthRange, monthDays, matches, grouped, eventAmount, eventStatus, timelineData, ordinaryPayment, scheduledPayments, reserveCycle, projectFundBalances, withRecompositions, withWaivers, calendarFile};
});
