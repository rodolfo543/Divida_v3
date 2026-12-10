'use strict';

(() => {
  const { esc, json, download, day } = window.FinanceUI;
  const { cash, cents, sum } = window.CalendarCore;
  const byId = id => document.getElementById(id);
  const operationSelect = byId('operationSelect');
  const operationList = byId('operationList');
  const reviewText = byId('reviewText');
  const reviewDownload = byId('reviewDownload');
  const storageKey = 'axs-obrigacoes-comentarios';
  const embedded = byId('obligationsSnapshot');
  const reviewMode = Boolean(embedded);
  let operations;
  let directory;
  let calendar;
  let funding;
  let referenceDate;
  let selected;
  let comments = {};

  function references(items, sourceBook) {
    return items.map(item => {
      const source = sourceBook[item.source];
      if (!source.href) {
        return `<span>${esc(item.clause)} · ${esc(source.label)}${item.page ? ' · p. ' + esc(item.page) : ''}</span>`;
      }
      const href = item.page ? source.href + '#page=' + item.page : source.href;
      return `<a href="${esc(href)}" target="_blank" rel="noopener">${esc(item.clause)} <span>· ${esc(source.label)} ↗</span></a>`;
    }).join('');
  }

  function balanceAt(rule, date) {
    if (rule.kind === 'dependent') return { message: rule.message };
    if (rule.kind === 'shared_reserve') {
      const reserves = rule.codes.map(code => balanceAt({ kind: 'monthly_reserve', code, end: rule.end }, date));
      const unavailable = reserves.find(reserve => !reserve.components);
      if (unavailable) {
        return { message: unavailable.message };
      }
      const fixed = reserves.reduce((value, reserve) => value + reserve.components.fixed, 0n);
      const dynamic = reserves.reduce((value, reserve) => value + reserve.components.dynamic, 0n);
      return {
        total: fixed + dynamic,
        label: date < rule.deadline ? `Meta projetada · prazo em ${day(rule.deadline)}` : 'Saldo mínimo projetado da conta compartilhada',
        lines: [
          ['Fundo estático · próximas PMTs das duas emissões', cash(fixed)],
          ['Fundo dinâmico · composição acumulada', cash(dynamic)],
          ...rule.codes.map((code, index) => [`Parcela da emissão ${code} nesta meta`, cash(reserves[index].total)])
        ],
        detail: 'A mesma conta recebe as reservas da primeira e da segunda emissão. A meta soma as duas uma única vez.'
      };
    }
    if (rule.kind === 'combined') {
      const funds = rule.funds.map(({ label, balance }) => ({ ...balanceAt(balance, date), label }));
      const complete = funds.every(fund => fund.total !== undefined);
      const highlighted = funds.find(fund => fund.label === rule.highlight);
      return {
        label: complete ? 'Mínimo de liquidez e despesas' : highlighted?.total !== undefined ? highlighted.label : '',
        total: complete ? funds.reduce((total, fund) => total + fund.total, 0n) : highlighted?.total,
        message: complete ? '' : rule.incomplete || 'Mínimo de liquidez e despesas pendente.',
        lines: funds.filter(fund => complete || fund !== highlighted || fund.total === undefined)
          .map(fund => [fund.label, fund.total === undefined ? fund.message : cash(fund.total)]),
        schedule: complete ? undefined : highlighted?.lines,
        detail: rule.detail || 'Os fundos compartilham a mesma Conta Centralizadora. A retenção de obras, quando constituída, segue as regras de liberação do termo.'
      };
    }
    if (rule.kind === 'conditional') {
      if (date > rule.transition) return { message: rule.after || 'A fase com este teste de saldo já encerrou.' };
      if (date === rule.transition) return { message: 'Data de transição. Confirme a regra aplicável com o agente fiduciário.' };
      return {
        label: rule.label,
        total: cents(rule.amount),
        detail: 'Mínimo após uma distribuição aos acionistas, na fase aplicável.'
      };
    }
    if (!calendar || date < calendar.local_as_of) return { message: 'Projeção indisponível para esta data.' };
    const events = calendar.events.filter(event => event.code === rule.code
      && ['payment', 'maturity'].includes(event.type) && event.date >= date && cents(event.payment) > 0);
    if (rule.basis === 'ordinary' && events.some(event => typeof event.extra !== 'string')) {
      return { message: 'Calendário sem a discriminação da amortização extraordinária.' };
    }
    const ordinaryAmount = event => cents(event.payment) - cents(event.extra);
    const scheduled = rule.basis === 'ordinary' ? events.filter(event => ordinaryAmount(event) > 0n) : events;
    const next = scheduled[0];
    if (!next) return { message: 'Nenhuma parcela vincenda nesta data no calendário.' };
    if (rule.kind === 'fixed') {
      return { total: cents(rule.amount), detail: rule.detail || 'Valor fixo previsto no documento da emissão.' };
    }
    if (rule.kind === 'next_payments' || rule.kind === 'retention') {
      const payments = scheduled.slice(0, rule.count);
      const pmt = rule.basis === 'ordinary' ? ordinaryAmount : event => cents(event.payment);
      const reserve = payments.reduce((amount, event) => amount + pmt(event), 0n);
      if (rule.kind === 'retention') {
        const month = new Date(date + 'T00:00:00Z');
        month.setUTCDate(1);
        month.setUTCMonth(month.getUTCMonth() + 1);
        const nextMonth = month.toISOString().slice(0, 7);
        const monthPayments = sum(scheduled.filter(event => event.date.startsWith(nextMonth)));
        const minimumCash = cents(rule.cash);
        return {
          label: 'Base estimada da retenção',
          total: monthPayments + reserve + minimumCash,
          lines: [
            ['PMTs do mês seguinte', cash(monthPayments)],
            ['Valor mínimo do fundo de liquidez', cash(reserve)],
            ['Saldo mínimo de caixa', cash(minimumCash)]
          ],
          detail: 'A base usa apenas as PMTs projetadas e as duas reservas. A Vórtx informa a retenção efetiva, considerando as demais obrigações garantidas. Os repasses às duas reservas já estão nesta base.'
        };
      }
      return {
        total: reserve,
        label: rule.label,
        lines: payments.map(event => [`PMT de ${day(event.date)}`, cash(pmt(event))]),
        detail: rule.detail || 'Soma das parcelas vincendas do calendário, incluindo a parcela final quando aplicável.'
      };
    }
    const instrument = funding?.instruments.find(item => item.code === rule.code);
    const cycle = instrument?.cycles.find(item => item.payment_date === next.date);
    const lastCycle = instrument?.cycles.at(-1);
    const dynamicEnded = rule.end === 'penultimate' && lastCycle && next.date > lastCycle.payment_date;
    if (!instrument || funding.generated_at !== calendar.generated_at ||
        (!cycle && !dynamicEnded) || (cycle && cents(cycle.payment) !== cents(next.payment))) {
      return { message: 'Composição indisponível para a próxima PMT.' };
    }
    const month = date.slice(0, 7);
    const monthInstallments = cycle?.installments.filter(item => item.month <= month) || [];
    const installments = rule.verificationDay
      ? monthInstallments.filter(item => `${item.month}-${rule.verificationDay}` <= date)
      : monthInstallments;
    const staticReserve = cents(next.payment);
    const dynamicReserve = cents(installments.at(-1)?.planned_cumulative);
    const dynamicLabel = dynamicEnded ? 'Composição encerrada após a penúltima parcela' : `Fundo dinâmico · ${installments.length}/6 acumulados`;
    if (rule.component === 'dynamic') {
      return {
        total: dynamicReserve,
        label: 'Composição projetada do fundo dinâmico',
        lines: [
          [`PMT de referência · ${day(next.date)}`, cash(staticReserve)],
          [rule.verificationDay ? 'Parcelas com data de verificação atingida' : 'Composição do ciclo',
            dynamicEnded ? 'Encerrada' : `${installments.length} de 6 parcelas`],
          ...(rule.verificationDay && monthInstallments.length > installments.length
            ? [[`Projeção ao dia ${rule.verificationDay} · ${monthInstallments.length}/6`,
                cash(cents(monthInstallments.at(-1).planned_cumulative))]]
            : [])
        ],
        detail: rule.detail
      };
    }
    const additionalReserve = rule.subordinatedCode
      ? balanceAt({ kind: 'monthly_reserve', code: rule.subordinatedCode, component: 'dynamic' }, date)
      : null;
    const nextAfterPayment = rule.showAfterPayment ? scheduled[1] : null;
    return {
      label: rule.label,
      total: staticReserve + dynamicReserve,
      components: { fixed: staticReserve, dynamic: dynamicReserve },
      lines: [
        [`Fundo estático · PMT de ${day(next.date)}`, cash(staticReserve)],
        [dynamicLabel, cash(dynamicReserve)],
        ...(additionalReserve ? [['Dinâmico subordinado · referência adicional',
          additionalReserve.total === undefined ? additionalReserve.message : cash(additionalReserve.total)]] : []),
        ...(nextAfterPayment ? [[`Estático após a liquidação · PMT de ${day(nextAfterPayment.date)}`,
          cash(cents(nextAfterPayment.payment))]] : [])
      ],
      detail: rule.detail || 'O fundo dinâmico considera a composição programada até a competência selecionada.'
    };
  }

  function balanceCards(entry) {
    return entry.accounts.filter(account => account.balance)
      .sort((left, right) => Number(left.balance.kind === 'dependent') - Number(right.balance.kind === 'dependent'))
      .map(account => {
        const result = balanceAt(account.balance, referenceDate);
        return `<article class="balance-card">
          <h4>${esc(account.name)}</h4>
          ${account.ending ? `<span class="account-ending">Final ${esc(account.ending)}</span>` : ''}
          ${result.label ? `<p class="balance-label">${esc(result.label)}</p>` : ''}
          ${result.total === undefined ? '' : `<strong>${cash(result.total)}</strong>`}
          ${result.message ? `<p class="balance-message">${esc(result.message)}</p>` : ''}
          ${result.schedule?.length ? `<dl>${result.schedule.map(([label, value]) => `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`).join('')}</dl>` : ''}
          ${result.lines ? `<dl>${result.lines.map(([label, value]) => `<dt>${esc(label)}</dt><dd>${esc(value)}</dd>`).join('')}</dl>` : ''}
          ${result.detail ? `<p>${esc(result.detail)}</p>` : ''}
          <div class="obligation-sources">${references(account.balanceReferences || account.references, entry.sources)}</div>
          ${account.consequence ? `<details class="balance-consequence" open>
            <summary>${esc(account.consequence.title || 'Se o saldo ficar abaixo do exigido')}</summary>
            <ul>${account.consequence.steps.map(step => `<li>${esc(step)}</li>`).join('')}</ul>
            <div class="obligation-sources">${references(account.consequence.references, entry.sources)}</div>
          </details>` : ''}
        </article>`;
      }).join('');
  }

  function renderBalances(entry) {
    if (!entry.accounts.some(account => account.balance)) return '';
    const projected = entry.accounts.some(account => account.balance?.code || account.balance?.codes ||
      account.balance?.funds?.some(fund => fund.balance.code));
    const dateSensitive = projected || entry.accounts.some(account => account.balance?.kind === 'conditional');
    return `<section class="finance-panel balance-panel" aria-labelledby="balanceTitle">
      <div class="obligation-panel-heading">
        <h3 id="balanceTitle">Saldos mínimos e retenções</h3>
        ${dateSensitive ? `<label for="balanceDate">Data de referência
          <input id="balanceDate" type="date" required value="${esc(referenceDate)}" min="${esc(calendar?.local_as_of || referenceDate)}">
        </label>` : ''}
      </div>
      <div class="balance-list" id="balanceResults" aria-live="polite">${balanceCards(entry)}</div>
      ${projected ? `<p class="balance-footnote">Projeção do calendário${calendar ? ` com base de ${day(calendar.local_as_of)}` : ''}. A PMT da data selecionada é considerada antes da liquidação. Os valores representam a exigência estimada e podem variar com a atualização da dívida.</p>` : ''}
    </section>`;
  }

  function renderChecks(entry) {
    if (!entry.checks?.length) return '';
    return `<section class="finance-panel" aria-labelledby="checksTitle">
      <div class="obligation-panel-heading"><h3 id="checksTitle">Conferências antes de movimentar</h3></div>
      <ul class="cash-checks">${entry.checks.map(check => `<li>
        <h4>${esc(check.title)}</h4>
        <p>${esc(check.detail)}</p>
        <div class="obligation-sources">${references(check.references, entry.sources)}</div>
      </li>`).join('')}</ul>
    </section>`;
  }

  function renderDetails(entry) {
    if (!entry) {
      return `<section class="finance-panel empty-operation">
        <h3>Levantamento a iniciar</h3>
        <p>O mapa será preenchido após a conferência dos documentos públicos desta operação.</p>
        ${reviewMode ? '' : `<a href="./documentos.html?operation=${encodeURIComponent(selected)}">Consultar documentação da operação →</a>`}
      </section>`;
    }

    const accountRows = entry.accounts.map(account => `<tr>
      <th scope="row">${esc(account.name)}
        <small class="account-ending">${account.ending ? `Final ${esc(account.ending)}` : 'Final sem confirmação pública'}</small>
      </th>
      <td>${esc(account.purpose)}
        ${account.movement ? `<p class="account-detail">${esc(account.movement)}</p>` : ''}
      </td>
      <td><strong class="account-rule${account.pendingBalance ? ' pending' : ''}">${esc(account.rule)}</strong>
        <p class="account-detail">${esc(account.detail)}</p>
        <div class="obligation-sources">${references(account.references, entry.sources)}</div>
      </td>
    </tr>`).join('');
    return `${renderBalances(entry)}${renderChecks(entry)}<section class="finance-panel" aria-labelledby="accountsTitle">
      <div class="obligation-panel-heading">
        <h3 id="accountsTitle">Mapa de contas</h3>
        <span>${entry.accounts.length} ${entry.accounts.length === 1 ? 'conta identificada' : 'contas identificadas'}</span>
      </div>
      ${entry.bank ? `<div class="bank-summary">
        <p>${esc(entry.bank.detail)}</p>
        <div class="obligation-sources">${references(entry.bank.references, entry.sources)}</div>
      </div>` : ''}
      <table class="obligation-table">
        <thead><tr><th scope="col">Conta</th><th scope="col">Finalidade</th><th scope="col">${esc(entry.accountRulesHeading || 'Regra e fonte pública')}</th></tr></thead>
        <tbody>${accountRows}</tbody>
      </table>
    </section>`;
  }

  function showOperation(id) {
    selected = id;
    const operation = operations.find(item => item.id === id);
    const entry = directory[id];
    byId('operationTitle').textContent = operation.label;
    byId('operationInstrument').textContent = entry?.instrument || operation.category.replace('Debenture', 'Debênture');
    const status = byId('operationStatus');
    status.textContent = entry?.status || 'A mapear';
    status.classList.toggle('pending', !entry);
    operationSelect.value = id;
    for (const button of operationList.querySelectorAll('button')) {
      if (button.dataset.operation === id) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    }
    byId('operationDetail').innerHTML = renderDetails(entry);
    if (reviewMode) {
      byId('reviewOperation').textContent = operation.label;
      reviewText.value = comments[id] || '';
      byId('reviewStatus').textContent = '';
    }
  }

  function changeOperation(id) {
    const url = new URL(location.href);
    url.searchParams.set('operation', id);
    if (url.protocol !== 'file:') history.replaceState(null, '', url);
    showOperation(id);
  }

  function useReviewComments() {
    byId('reviewBadge').hidden = false;
    byId('reviewComments').hidden = false;
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (saved && typeof saved === 'object') comments = saved;
    } catch {
      // The review still supports exporting when browser storage is unavailable.
    }
    reviewDownload.disabled = !Object.values(comments).some(text => typeof text === 'string' && text.trim());
    reviewText.addEventListener('input', () => {
      comments[selected] = reviewText.value;
      reviewDownload.disabled = !Object.values(comments).some(text => typeof text === 'string' && text.trim());
      try {
        localStorage.setItem(storageKey, JSON.stringify(comments));
        byId('reviewStatus').textContent = 'Comentário salvo neste navegador.';
      } catch {
        byId('reviewStatus').textContent = 'Baixe os comentários para guardar esta anotação.';
      }
    });
    reviewDownload.addEventListener('click', () => {
      const notes = operations.flatMap(item => {
        const value = comments[item.id];
        const comment = typeof value === 'string' ? value.trim() : '';
        return comment ? [`${item.label}\n${comment}`] : [];
      });
      download('comentarios-obrigacoes-axs.txt', notes.join('\n\n'), 'text/plain;charset=utf-8');
    });
  }

  async function init() {
    const status = byId('obligationsStatus');
    try {
      const [manifest, rules, payments, recomposition] = embedded ? JSON.parse(embedded.textContent)
        : await Promise.all([
          json('./data/operations.json'), json('./data/obrigacoes.json'),
          json('./data/calendar.json').catch(() => null), json('./data/recomposition.json').catch(() => null)
        ]);
      calendar = payments;
      funding = recomposition;
      referenceDate = calendar?.local_as_of || new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
      directory = rules;
      operations = manifest.operations.filter(item => item.id !== 'geral')
        .sort((left, right) => Number(Boolean(directory[right.id])) - Number(Boolean(directory[left.id])));
      if (!operations.length) throw new Error('Nenhuma operação encontrada');
      const mapped = operations.filter(item => directory[item.id]);
      byId('operationCount').textContent = `${mapped.length} de ${operations.length} com mapeamento inicial`;
      operationSelect.innerHTML = operations.map(item => `<option value="${esc(item.id)}">${esc(item.label)}${directory[item.id] ? '' : ' · a mapear'}</option>`).join('');
      operationList.innerHTML = operations.map(item => `<button type="button" data-operation="${esc(item.id)}">
        <span class="operation-dot${directory[item.id] ? ' mapped' : ''}" aria-hidden="true"></span>
        <span>${esc(item.label)}</span><small>${directory[item.id] ? 'Inicial' : 'A mapear'}</small>
      </button>`).join('');
      operationList.addEventListener('click', event => {
        const button = event.target.closest('button[data-operation]');
        if (button) changeOperation(button.dataset.operation);
      });
      operationSelect.addEventListener('change', () => changeOperation(operationSelect.value));
      byId('operationDetail').addEventListener('change', event => {
        if (event.target.id !== 'balanceDate') return;
        if (!event.target.checkValidity()) {
          event.target.value = referenceDate;
          return;
        }
        referenceDate = event.target.value;
        byId('balanceResults').innerHTML = balanceCards(directory[selected]);
      });
      if (reviewMode) useReviewComments();
      const requested = new URLSearchParams(location.search).get('operation');
      const defaultOperation = operations.find(item => item.id === 'axs09' && directory[item.id]);
      const startingOperation = operations.find(item => item.id === requested) || defaultOperation || mapped[0] || operations[0];
      showOperation(startingOperation.id);
      byId('obligationsContent').hidden = false;
      status.hidden = true;
    } catch {
      status.textContent = 'Não foi possível carregar as obrigações. Recarregue a página para tentar novamente.';
    }
  }

  init();
})();
