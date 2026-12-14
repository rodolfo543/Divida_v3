(function () {
  'use strict';
  const spreadsheet = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const relationships = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const declaration = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const xml = value => String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&apos;'}[c]));
  const money = cents => Number(cents) / 100;
  const serial = date => Date.parse(date + 'T00:00:00Z') / 86400000 + 25569;
  const style = {plain: 0, title: 1, header: 2, group: 3, month: 4, selectedMonth: 5, date: 6, money: 7, note: 8, selected: 9};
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
  const rowXml = (number, cells, height) => `<row r="${number}"${height ? ` ht="${height}" customHeight="1"` : ''}>${cells.join('')}</row>`;
  const width = (min, max, size) => `<col min="${min}" max="${max}" width="${size}" customWidth="1"/>`;

  function sheet(rows, columns, merges, pane, filters = '') {
    return declaration + `<worksheet xmlns="${spreadsheet}"><sheetViews><sheetView showGridLines="0" workbookViewId="0">${pane}</sheetView></sheetViews>
      <sheetFormatPr defaultRowHeight="17"/><cols>${columns}</cols><sheetData>${rows.join('')}</sheetData>${filters}
      <mergeCells count="${merges.length}">${merges.map(ref => `<mergeCell ref="${ref}"/>`).join('')}</mergeCells></worksheet>`;
  }
  function frozenView(columns, rows, firstCell) {
    const active = columns ? 'bottomRight' : 'bottomLeft';
    return `<pane xSplit="${columns}" ySplit="${rows}" topLeftCell="${firstCell}" activePane="${active}" state="frozen"/><selection pane="${active}" activeCell="${firstCell}" sqref="${firstCell}"/>`;
  }
  function stylesheet(types) {
    const font = (color, bold = false, size = 10) => `<font>${bold ? '<b/>' : ''}<sz val="${size}"/><color rgb="FF${color}"/><name val="Calibri"/></font>`;
    const fill = color => `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`;
    const xf = ({fontId = 0, fillId = 0, numFmtId = 0, align = '', wrap = false} = {}) =>
      `<xf numFmtId="${numFmtId}" fontId="${fontId}" fillId="${fillId}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyNumberFormat="1" applyAlignment="1"><alignment vertical="center"${align ? ` horizontal="${align}"` : ''}${wrap ? ' wrapText="1"' : ''}/></xf>`;
    const fonts = [font('15293E'), font('15293E', true, 14), font('FFFFFF', true), font('15293E', true), font('465E75'),
      ...types.map(type => font(type.ink, true))];
    const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>',
      ...['18344A', 'EDF1F5', '19634E', 'E8F5F0', ...types.map(type => type.fill)].map(fill)];
    const formats = [xf(), xf({fontId: 1}), xf({fontId: 2, fillId: 2}), xf({fontId: 3, fillId: 3}),
      xf({fontId: 2, fillId: 2, numFmtId: 165, align: 'center'}), xf({fontId: 2, fillId: 4, numFmtId: 165, align: 'center'}),
      xf({numFmtId: 166}), xf({numFmtId: 164}), xf({fontId: 4, wrap: true}), xf({fillId: 5}),
      ...types.map((type, i) => xf({fontId: i + 5, fillId: i + 6, numFmtId: type.field ? 164 : 0}))];
    return declaration + `<styleSheet xmlns="${spreadsheet}">
      <numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0.00"/><numFmt numFmtId="165" formatCode="mm/yyyy"/><numFmt numFmtId="166" formatCode="dd/mm/yyyy"/></numFmts>
      <fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="${formats.length}">${formats.join('')}</cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }

  function summarySheet(K, months, report, selectedMonth, state, typeStyles) {
    const titleWidth = column(Math.min(5, months.length + 1));
    const filter = [
      state.operation ? report.rows[0]?.instrument.label : 'Todas as empresas',
      state.type ? K.TIMELINE_TYPES[state.type].label : 'Todos os eventos'
    ].filter(Boolean).join(' · ');
    const title = 'Linha do tempo da dívida';
    const notes = ['Valores em R$. PMTs seguem o cronograma e aportes de 1/6 são planejados.',
      state.recompositionAvailable ? '' : 'Fonte de recomposição indisponível.',
      state.waiverAvailable ? '' : 'Fonte de waivers indisponível.'].filter(Boolean).join(' ');
    const rows = [
      rowXml(2, [cell(2, 0, title, style.title)], 23),
      rowXml(3, [cell(3, 0, `Base ${state.data.generated_at} · ${filter}`, style.note)], 17),
      rowXml(4, [cell(4, 0, notes, style.note)], 17),
      rowXml(6, [cell(6, 0, 'Emissão', style.header), cell(6, 1, 'Série / evento', style.header),
        ...months.map((month, i) => cell(6, i + 2, serial(month + '-01'), month === selectedMonth ? style.selectedMonth : style.month))], 20)
    ];
    let row = 7;
    for (const { instrument, byMonth } of report.rows) {
      rows.push(rowXml(row, [cell(row, 0, `${instrument.label} · ${instrument.code}`, style.group),
        cell(row, 1, instrument.series, style.group), ...months.map((_, i) => cell(row, i + 2, null, style.group))], 20));
      row++;
      const present = new Set([...byMonth.values()].flat().map(event => event.type));
      for (const [type, category] of Object.entries(K.TIMELINE_TYPES)) {
        if (!present.has(type)) continue;
        const cells = months.map((month, index) => {
          const events = (byMonth.get(month) || []).filter(event => event.type === type);
          if (!events.length) return month === selectedMonth ? cell(row, index + 2, null, style.selected) : '';
          const value = category.field ? money(K.sum(events, category.field))
            : [...new Set(events.map(event => K.eventStatus(event, state.data.local_as_of)))].join(', ');
          return cell(row, index + 2, value, typeStyles[type]);
        });
        const label = type === 'incorporation' ? K.TYPES.incorporation : category.label;
        rows.push(rowXml(row, [cell(row, 1, label, typeStyles[type]), ...cells]));
        row++;
      }
    }
    return sheet(rows, width(1, 1, 37) + width(2, 2, 32) + width(3, months.length + 2, 17),
      ['A2:' + titleWidth + '2', 'A3:' + titleWidth + '3', 'A4:' + titleWidth + '4'], frozenView(2, 6, 'C7'));
  }

  function detailsSheet(K, events, typeStyles, asOf) {
    const labels = ['Data', 'Emissão', 'Série', 'Código', 'Evento', 'Descrição', 'Valor (R$)', 'Situação', 'Referência', 'Observação'];
    const widths = [14, 22, 28, 16, 25, 42, 18, 17, 50, 66];
    const rows = [
      rowXml(2, [cell(2, 0, 'Detalhe dos eventos', style.title)], 23),
      rowXml(4, labels.map((label, index) => cell(4, index, label, style.header)), 20)
    ];
    for (const [index, event] of events.entries()) {
      const row = index + 5, amount = K.eventAmount(event);
      const reference = event.type === 'recomposition'
        ? `Parcela ${event.installment}/6 · PMT ${event.target_payment_date.split('-').reverse().join('/')}`
        : event.source;
      const values = [serial(event.date), event.company, event.series, event.code,
        K.TIMELINE_TYPES[event.type].short, event.title, amount === null ? null : money(amount),
        K.eventStatus(event, asOf), reference, event.note];
      const formats = [style.date, style.note, style.note, style.plain, typeStyles[event.type], style.note, style.money, style.plain, style.note, style.note];
      const height = Math.max(17, 14 * Math.max(Math.ceil((event.note?.length || 0) / 60), event.series.length > 27 ? 2 : 1));
      rows.push(rowXml(row, values.map((value, i) => cell(row, i, value, formats[i])), height));
    }
    return sheet(rows, widths.map((size, i) => width(i + 1, i + 1, size)).join(''),
      ['A2:J2'], frozenView(0, 4, 'A5'), `<autoFilter ref="A4:J${rows.length + 2}"/>`);
  }

  async function build(K, months, report, selectedMonth, state) {
    const zip = new window.JSZip();
    const types = Object.entries(K.TIMELINE_TYPES);
    const typeStyles = Object.fromEntries(types.map(([type], index) => [type, index + 10]));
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
      <sheets><sheet name="Linha do tempo" sheetId="1" r:id="rId1"/><sheet name="Eventos" sheetId="2" r:id="rId2"/></sheets><calcPr calcMode="auto"/></workbook>`);
    zip.file('xl/styles.xml', stylesheet(types.map(([, meta]) => meta)));
    zip.file('xl/worksheets/sheet1.xml', summarySheet(K, months, report, selectedMonth, state, typeStyles));
    zip.file('xl/worksheets/sheet2.xml', detailsSheet(K, report.events, typeStyles, state.data.local_as_of));
    return zip.generateAsync({type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
  }

  window.TimelineWorkbook = { build };
})();
