(function () {
  'use strict';
  const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const xml = value => String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;'}[c]));
  const money = cents => Number(cents) / 100;
  const serial = date => Date.parse(date + 'T00:00:00Z') / 86400000 + 25569;
  const style = {plain: 0, header: 1, month: 2, selectedMonth: 3, date: 4, money: 5, note: 6, selected: 7, selectedMoney: 8};
  const column = index => {
    let name = '';
    for (let n = index + 1; n; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + (n - 1) % 26) + name;
    return name;
  };
  function cell(row, col, value, format = style.plain) {
    const attributes = `r="${column(col)}${row}" s="${format}"`;
    if (value === null || value === undefined) return `<c ${attributes}/>`;
    if (typeof value === 'number') return `<c ${attributes}><v>${value}</v></c>`;
    return `<c ${attributes} t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
  }
  const rowXml = (number, cells, height = 20) => `<row r="${number}" ht="${height}" customHeight="1">${cells.join('')}</row>`;
  const width = (min, max, size) => `<col min="${min}" max="${max}" width="${size}" customWidth="1"/>`;

  function sheet(rows, columns, {merges = [], filters = ''} = {}) {
    const merged = merges.length ? `<mergeCells count="${merges.length}">${merges.map(ref => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells>` : '';
    return declaration + `<worksheet xmlns="${spreadsheet}"><sheetViews><sheetView showGridLines="0" workbookViewId="0">
      <pane xSplit="1" ySplit="1" topLeftCell="B2" activePane="bottomRight" state="frozen"/>
      <selection pane="bottomRight" activeCell="B2" sqref="B2"/></sheetView></sheetViews>
      <sheetFormatPr defaultRowHeight="20"/><cols>${columns}</cols><sheetData>${rows.join('')}</sheetData>${filters}${merged}</worksheet>`;
  }
  function stylesheet(types) {
    const font = (color, bold = false) => `<font>${bold ? '<b/>' : ''}<sz val="10"/><color rgb="FF${color}"/><name val="Calibri"/></font>`;
    const fill = color => `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`;
    const xf = ({fontId = 0, fillId = 0, numFmtId = 0, align = '', wrap = false} = {}) =>
      `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center"${align ? ` horizontal="${align}"` : ''}${wrap ? ' wrapText="1"' : ''}/></xf>`;
    const fonts = [font('15293E'), font('FFFFFF', true), font('14394C', true), font('465E75'), ...types.map(type => font(type.ink))];
    const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>',
      fill('14394C'), fill('BDF4DF')];
    const formats = [xf(), xf({fontId: 1, fillId: 2}),
      xf({fontId: 1, fillId: 2, numFmtId: 165, align: 'center'}),
      xf({fontId: 2, fillId: 3, numFmtId: 165, align: 'center'}),
      xf({numFmtId: 166, align: 'left'}), xf({numFmtId: 164}), xf({fontId: 3, wrap: true}),
      xf({fillId: 3}), xf({fillId: 3, numFmtId: 164}),
      ...types.map((_, i) => xf({fontId: i + 4}))];
    return declaration + `<styleSheet xmlns="${spreadsheet}">
      <numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="[$-416]mmm/yy"/><numFmt numFmtId="166" formatCode="dd/mm/yyyy"/></numFmts>
      <fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="${formats.length}">${formats.join('')}</cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }

  function monthlyGroups(K, byMonth, asOf) {
    const groups = new Map();
    for (const [month, events] of byMonth) {
      for (const event of events) {
        const status = K.eventStatus(event, asOf);
        const key = `${event.type}|${status}`;
        if (!groups.has(key)) groups.set(key, {type: event.type, status, amounts: new Map()});
        const {amounts} = groups.get(key);
        const value = K.eventAmount(event);
        amounts.set(month, value === null ? null : (amounts.get(month) ?? 0n) + value);
      }
    }
    return [...groups.values()];
  }

  function summarySheet(K, months, report, selectedMonth, state, typeStyles) {
    const filter = [
      state.operation ? report.rows[0]?.instrument.label : 'Todas as empresas',
      state.type ? K.TIMELINE_TYPES[state.type].label : 'Todos os eventos'
    ].filter(Boolean).join(' · ');
    const notes = ['Valores em R$. PMTs seguem o cronograma e aportes de 1/6 são planejados.',
      state.recompositionAvailable ? '' : 'Fonte de recomposição indisponível.',
      state.waiverAvailable ? '' : 'Fonte de waivers indisponível.'].filter(Boolean).join(' ');
    const balanceNotes = ['Saldos previstos no último dia de cada mês, a partir da data-base, conforme as regras da aba Obrigações.',
      'Células em branco indicam ausência de projeção aplicável para aquele fundo.',
      state.obligations ? '' : 'Fonte de regras de Obrigações indisponível.',
      report.rows.some(({instrument}) => instrument.operation === 'axs06') ? 'Na AXS 06, cada emissão mostra sua parcela do fundo compartilhado.' : '',
      report.rows.some(({instrument}) => instrument.operation === 'axs10') ? 'Na AXS 10, o valor do Estático corresponde à parcela de AXS412.' : ''
    ].filter(Boolean);
    const monthEnds = months.map(month => {
      const end = K.parse(month + '-01');
      end.setUTCMonth(end.getUTCMonth() + 1, 0);
      return K.iso(end);
    });
    const heading = (row, title) => rowXml(row, [cell(row, 0, title, style.header),
      ...months.map((month, i) => cell(row, i + 1, serial(month + '-01'), month === selectedMonth ? style.selectedMonth : style.month))]);
    const rows = [heading(1, 'Agenda em R$ · mês destacado')];
    let row = 2;
    for (const { instrument, byMonth } of report.rows) {
      rows.push(heading(row, `${instrument.label} · ${instrument.code} · ${instrument.series}`));
      row++;
      const groups = monthlyGroups(K, byMonth, state.data.local_as_of);
      for (const {type, status, amounts} of groups) {
        const cells = months.map((month, index) => {
          const value = amounts.get(month);
          const selected = month === selectedMonth;
          if (value === undefined) return selected ? cell(row, index + 1, null, style.selected) : '';
          if (value === null) return cell(row, index + 1, status, selected ? style.selected : style.plain);
          return cell(row, index + 1, money(value), selected ? style.selectedMoney : style.money);
        });
        const label = type === 'incorporation' ? K.TYPES.incorporation : K.TIMELINE_TYPES[type].short;
        rows.push(rowXml(row, [cell(row, 0, `${label} · ${status}`, typeStyles[type]), ...cells]));
        row++;
      }
      const balances = K.projectFundBalances(instrument, monthEnds, state.data, state.funding, state.obligations);
      for (const [component, label] of [['static', 'Saldo previsto · Fundo Estático'], ['dynamic', 'Saldo previsto · Fundo Dinâmico']]) {
        const cells = balances.map((balance, index) => {
          const value = balance[component];
          const selected = months[index] === selectedMonth;
          if (value === undefined) return selected ? cell(row, index + 1, null, style.selected) : '';
          return cell(row, index + 1, money(value), selected ? style.selectedMoney : style.money);
        });
        rows.push(rowXml(row, [cell(row, 0, label), ...cells]));
        row++;
      }
      rows.push(rowXml(row, []));
      row++;
    }
    const noteEnd = column(Math.min(5, months.length));
    const merges = [];
    for (const note of [`Base ${state.data.generated_at} · ${filter}`, notes, ...balanceNotes]) {
      rows.push(rowXml(row, [cell(row, 0, note, style.note)], note.length > 120 ? 31 : 20));
      merges.push(`A${row}:${noteEnd}${row}`);
      row++;
    }
    return sheet(rows, width(1, 1, 52) + width(2, months.length + 1, 19), {merges});
  }

  function detailsSheet(K, report, typeStyles, asOf) {
    const labels = ['Data', 'Empresa', 'Código', 'Série', 'Evento', 'Valor (R$)', 'Situação', 'Fonte / observação'];
    const widths = [16, 24, 18, 28, 24, 19, 20, 80];
    const rows = [rowXml(1, labels.map((label, index) => cell(1, index, label, style.header)))];
    const events = report.rows.flatMap(({byMonth}) => [...byMonth.values()].flat());
    for (const [index, event] of events.entries()) {
      const row = index + 2, amount = K.eventAmount(event);
      const reference = event.type === 'recomposition'
        ? `Planejamento 1/6 · parcela ${event.installment} · referência no dia ${event.reference_day} · PMT ${event.target_payment_date.split('-').reverse().join('/')}`
        : event.source;
      const eventLabel = K.TIMELINE_TYPES[event.type].short;
      const source = [event.title === eventLabel ? '' : event.title, reference, event.note].filter(Boolean).join(' · ');
      const values = [serial(event.date), event.company, event.code, event.series, eventLabel,
        amount === null ? null : money(amount), K.eventStatus(event, asOf), source];
      const formats = [style.date, style.note, style.plain, style.note, typeStyles[event.type], style.money, style.plain, style.note];
      const height = Math.max(20, 15 * Math.max(Math.ceil(source.length / 72), event.series.length > 27 ? 2 : 1));
      rows.push(rowXml(row, values.map((value, i) => cell(row, i, value, formats[i])), height));
    }
    return sheet(rows, widths.map((size, i) => width(i + 1, i + 1, size)).join(''), {filters: `<autoFilter ref="A1:H${rows.length}"/>`});
  }

  async function build(K, months, report, selectedMonth, state) {
    const zip = new window.JSZip();
    const types = Object.entries(K.TIMELINE_TYPES);
    const typeStyles = Object.fromEntries(types.map(([type], index) => [type, index + style.selectedMoney + 1]));
    zip.file('[Content_Types].xml', declaration + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
      <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>
      <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
      <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
      <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
      <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
    const packageRels = 'http://schemas.openxmlformats.org/package/2006/relationships';
    zip.file('_rels/.rels', declaration + `<Relationships xmlns="${packageRels}"><Relationship Id="rId1" Type="${relationships}/officeDocument" Target="xl/workbook.xml"/></Relationships>`);
    zip.file('xl/_rels/workbook.xml.rels', declaration + `<Relationships xmlns="${packageRels}">
      <Relationship Id="rId1" Type="${relationships}/worksheet" Target="worksheets/sheet1.xml"/>
      <Relationship Id="rId2" Type="${relationships}/worksheet" Target="worksheets/sheet2.xml"/>
      <Relationship Id="rId3" Type="${relationships}/styles" Target="styles.xml"/></Relationships>`);
    zip.file('xl/workbook.xml', declaration + `<workbook xmlns="${spreadsheet}" xmlns:r="${relationships}"><bookViews><workbookView activeTab="0"/></bookViews>
      <sheets><sheet name="Mensal" sheetId="1" r:id="rId1"/><sheet name="Eventos" sheetId="2" r:id="rId2"/></sheets><calcPr calcMode="auto"/></workbook>`);
    zip.file('xl/styles.xml', stylesheet(types.map(([, meta]) => meta)));
    zip.file('xl/worksheets/sheet1.xml', summarySheet(K, months, report, selectedMonth, state, typeStyles));
    zip.file('xl/worksheets/sheet2.xml', detailsSheet(K, report, typeStyles, state.data.local_as_of));
    return zip.generateAsync({type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  }

  window.TimelineWorkbook = { build };
})();
