/* Editable PowerPoint slide renderer. PptxGenJS and all charts/shapes remain separate objects. */
(function (root) {
  'use strict';

  const THEMES = {
    aml: { navy: '18346B', blue: '315DB7', green: '7BC043', ink: '19253A', mute: '66738A', paper: 'F6F8FC', white: 'FFFFFF', line: 'DDE4EF', warm: 'F4B544' },
    executive: { navy: '172B4D', blue: '3C6E9F', green: '65A58E', ink: '1F2A37', mute: '667085', paper: 'F7F8FA', white: 'FFFFFF', line: 'E2E6EA', warm: 'D5A64A' },
    technical: { navy: '102A43', blue: '147D92', green: '4C956C', ink: '172B3A', mute: '526777', paper: 'F1F6F7', white: 'FFFFFF', line: 'D5E1E5', warm: 'E0A124' }
  };
  const SW = 13.333, SH = 7.5;
  let libraryPromise = null;
  const clean = (value, max = 1200) => String(value == null ? '' : value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, max);
  const fmt = value => Number(value).toLocaleString('en-US', { maximumFractionDigits: 1 });

  function makePresentation(data, PptxGenJS) {
    const Pptx = PptxGenJS || root.PptxGenJS;
    if (!Pptx) throw new Error('PowerPoint renderer is not loaded.');
    const model = data || {};
    const slides = Array.isArray(model.slides) ? model.slides : [];
    if (!slides.length || slides.length > 30) throw new Error('A presentation must have between 1 and 30 slides.');
    const theme = THEMES[model.style] || THEMES.aml;
    const pptx = new Pptx();
    pptx.layout = 'LAYOUT_WIDE';
    pptx.author = clean(model.author || 'Aung Kaung Set', 100);
    pptx.company = 'Asia Mega Link';
    pptx.subject = clean(model.period || 'Solar generation report', 160);
    pptx.title = clean(model.title || 'Solar Generation Report', 200);
    pptx.lang = 'en-US';
    pptx.theme = { headFontFace: 'Aptos Display', bodyFontFace: 'Aptos', lang: 'en-US' };

    slides.forEach((spec, index) => addSlide(pptx, spec || {}, index, slides.length, model, theme));
    return pptx;
  }

  function loadPptxLibrary() {
    if (root.PptxGenJS) return Promise.resolve(root.PptxGenJS);
    if (libraryPromise) return libraryPromise;
    libraryPromise = new Promise((resolve, reject) => {
      const script = root.document.createElement('script');
      script.src = 'assets/pptxgen.bundle.js';
      script.onload = () => root.PptxGenJS ? resolve(root.PptxGenJS) : reject(new Error('PowerPoint library did not initialize.'));
      script.onerror = () => reject(new Error('Could not load the local PowerPoint library. Run the project build first.'));
      root.document.head.appendChild(script);
    });
    return libraryPromise;
  }

  async function download(data, fileName) {
    const Pptx = await loadPptxLibrary();
    const presentation = makePresentation(data, Pptx);
    let name = clean(fileName || 'Solar-Generation-Report.pptx', 140);
    if (!/\.pptx$/i.test(name)) name += '.pptx';
    await presentation.writeFile({ fileName: name, compression: true });
  }

  function addSlide(pptx, spec, index, total, model, theme) {
    const slide = pptx.addSlide();
    slide.background = { color: theme.paper };
    const layout = clean(spec.layout || 'finding', 40);
    const title = clean(spec.title || 'Untitled slide', 180);
    const source = clean(spec.sourceNote || '', 240);

    if (layout === 'cover') {
      slide.background = { color: theme.navy };
      slide.addShape(pptx.ShapeType.rect, { x: 0, y: 0, w: .22, h: SH, line: { color: theme.green, transparency: 100 }, fill: { color: theme.green } });
      slide.addShape(pptx.ShapeType.rect, { x: .22, y: 5.76, w: SW - .22, h: 1.74, line: { color: '142B59', transparency: 100 }, fill: { color: '142B59', transparency: 15 } });
      slide.addText(clean(model.company || 'ASIA MEGA LINK', 80).toUpperCase(), { x: .8, y: .7, w: 8.5, h: .35, fontFace: 'Aptos', fontSize: 12, bold: true, charSpacing: 2.2, color: 'C7D5F3', margin: 0 });
      slide.addText(title, { x: .8, y: 1.8, w: 10.9, h: 1.6, fontFace: 'Aptos Display', fontSize: 32, bold: true, color: theme.white, breakLine: false, valign: 'mid', margin: 0, fit: 'shrink' });
      slide.addText(clean(spec.subtitle || model.period || '', 240), { x: .82, y: 3.5, w: 9.7, h: .55, fontFace: 'Aptos', fontSize: 18, color: 'D9E3F7', margin: 0, fit: 'shrink' });
      if (spec.imageData) addReplaceableImage(slide, spec.imageData);
      slide.addText(clean(model.author || 'Prepared by Aung Kaung Set', 100), { x: .82, y: 6.17, w: 8, h: .3, fontFace: 'Aptos', fontSize: 10, color: 'C7D5F3', margin: 0 });
      return;
    }

    addTopline(slide, title, model.period, theme);
    switch (layout) {
      case 'summary': addSummary(slide, spec, theme); break;
      case 'kpis': addKpis(slide, spec, theme); break;
      case 'trend': addTrend(slide, spec, theme, pptx); break;
      case 'comparison': addComparison(slide, spec, theme); break;
      case 'finding': addFinding(slide, spec, theme); break;
      case 'recommendations': addRecommendations(slide, spec, theme); break;
      case 'closing': addClosing(slide, spec, theme); break;
      default: addFinding(slide, spec, theme);
    }
    if (spec.imageData) addReplaceableImage(slide, spec.imageData);
    if (source) slide.addText('Source: ' + source, { x: .58, y: 7.06, w: 10.4, h: .18, fontFace: 'Aptos', fontSize: 7.5, color: theme.mute, margin: 0, fit: 'shrink' });
    slide.addText(String(index + 1).padStart(2, '0') + '  /  ' + String(total).padStart(2, '0'), { x: 11.8, y: 7.02, w: .95, h: .22, fontFace: 'Aptos', fontSize: 8, color: theme.mute, align: 'right', margin: 0 });
  }

  function addTopline(slide, title, period, theme) {
    slide.addShape('rect', { x: 0, y: 0, w: SW, h: .13, line: { color: theme.green, transparency: 100 }, fill: { color: theme.green } });
    slide.addText(title, { x: .58, y: .42, w: 11.9, h: .65, fontFace: 'Aptos Display', fontSize: 23, bold: true, color: theme.ink, margin: 0, fit: 'shrink', valign: 'mid' });
    if (period) slide.addText(clean(period, 80).toUpperCase(), { x: .6, y: 1.13, w: 6.5, h: .22, fontFace: 'Aptos', fontSize: 8, bold: true, charSpacing: 1, color: theme.blue, margin: 0 });
    slide.addShape('line', { x: .58, y: 1.45, w: 12.15, h: 0, line: { color: theme.line, width: 1 } });
  }

  function addSummary(slide, spec, theme) {
    const body = clean(spec.body || '', 1400);
    if (body) slide.addText(body, { x: .72, y: 1.8, w: 11.8, h: 1.2, fontFace: 'Aptos', fontSize: 17, color: theme.ink, breakLine: false, valign: 'top', margin: 0, fit: 'shrink', paraSpaceAfterPt: 9 });
    const bullets = Array.isArray(spec.bullets) ? spec.bullets.slice(0, 5) : [];
    const items = bullets.map(item => ({ text: clean(item.text || item, 250), options: { bullet: { indent: 17 }, hanging: 4, breakLine: true } }));
    if (items.length) slide.addText(items, { x: .84, y: body ? 3.18 : 1.9, w: 11.5, h: body ? 3.25 : 4.6, fontFace: 'Aptos', fontSize: 15, color: theme.ink, breakLine: false, paraSpaceAfterPt: 13, valign: 'top', margin: .05, fit: 'shrink' });
  }

  function addKpis(slide, spec, theme) {
    const metrics = (Array.isArray(spec.metrics) ? spec.metrics : []).slice(0, 4);
    if (!metrics.length) return addEmpty(slide, theme);
    const gap = .2, width = (12.1 - gap * (metrics.length - 1)) / metrics.length;
    metrics.forEach((metric, i) => {
      const x = .62 + i * (width + gap);
      slide.addShape('roundRect', { x, y: 2.0, w: width, h: 2.6, rectRadius: .08, line: { color: theme.line, width: 1 }, fill: { color: theme.white } });
      slide.addShape('rect', { x, y: 2.0, w: width, h: .1, line: { color: theme.green, transparency: 100 }, fill: { color: theme.green } });
      slide.addText(clean(metric.label || 'Metric', 60).toUpperCase(), { x: x + .2, y: 2.34, w: width - .4, h: .35, fontFace: 'Aptos', fontSize: 9, bold: true, charSpacing: .8, color: theme.mute, margin: 0, fit: 'shrink' });
      slide.addText(clean(metric.value == null ? '–' : metric.value, 60), { x: x + .2, y: 2.92, w: width - .4, h: .77, fontFace: 'Aptos Display', fontSize: 25, bold: true, color: theme.navy, margin: 0, fit: 'shrink', valign: 'mid' });
      if (metric.context) slide.addText(clean(metric.context, 160), { x: x + .2, y: 3.85, w: width - .4, h: .45, fontFace: 'Aptos', fontSize: 9, color: theme.mute, margin: 0, fit: 'shrink', valign: 'top' });
    });
    if (spec.body) slide.addText(clean(spec.body, 500), { x: .72, y: 5.05, w: 11.8, h: 1.1, fontFace: 'Aptos', fontSize: 13, color: theme.ink, margin: 0, fit: 'shrink' });
  }

  function addTrend(slide, spec, theme, pptx) {
    const chart = spec.chart || {};
    const labels = Array.isArray(chart.labels) ? chart.labels.slice(0, 31).map(v => clean(v, 20)) : [];
    const values = Array.isArray(chart.values) ? chart.values.slice(0, labels.length).map(v => v == null || !Number.isFinite(Number(v)) ? null : Number(v)) : [];
    if (!labels.length || !values.some(value => value != null)) return addEmpty(slide, theme, 'No verified daily readings are available for this chart.');
    slide.addChart(pptx.ChartType.bar, [{ name: clean(chart.seriesName || 'Output (kWh)', 60), labels, values }], {
      x: .7, y: 1.85, w: 11.95, h: 4.75, catAxisLabelFontFace: 'Aptos', catAxisLabelFontSize: 9,
      valAxisLabelFontFace: 'Aptos', valAxisLabelFontSize: 9, valAxisMinVal: 0, valGridLine: { color: theme.line, width: 1 },
      showLegend: false, showTitle: false, showValue: false, showCatName: false, showValAxisTitle: true,
      valAxisTitle: 'kWh', chartColors: [theme.green], showCatAxisTitle: true, catAxisTitle: 'Day of month',
      showBorder: false, showMarker: false, showDataLabel: false, showLeaderLines: false,
      layout: { x: .08, y: .08, w: .88, h: .76 },
      fontFace: 'Aptos', showValue: false, showCatName: false, showSerName: false,
      showDataLabelLegendKey: false, showDataLabelPercent: false, showDataLabelSeriesName: false,
      showDataLabelCategoryName: false, showDataLabelValue: false, showLabel: false
    });
    if (spec.body) slide.addText(clean(spec.body, 260), { x: .72, y: 6.55, w: 11.5, h: .3, fontFace: 'Aptos', fontSize: 9, color: theme.mute, margin: 0, fit: 'shrink' });
  }

  function addComparison(slide, spec, theme) {
    const rows = (Array.isArray(spec.rows) ? spec.rows : []).slice(0, 12);
    if (!rows.length) return addEmpty(slide, theme);
    const headers = Array.isArray(spec.headers) ? spec.headers.slice(0, 5) : ['Site', 'Group', 'Current kWh', 'Previous kWh', 'Change'];
    const table = [headers.map(value => ({ text: clean(value, 50), options: { bold: true, color: theme.white, fill: theme.navy } }))];
    rows.forEach(row => table.push(headers.map((_, index) => ({ text: clean((Array.isArray(row) ? row[index] : row[Object.keys(row)[index]]) ?? '–', 80), options: { color: theme.ink, fill: table.length % 2 ? theme.paper : theme.white } }))));
    slide.addTable(table, { x: .65, y: 1.82, w: 12.0, h: 4.8, border: { type: 'solid', color: theme.line, pt: .6 }, fontFace: 'Aptos', fontSize: rows.length > 8 ? 9 : 11, color: theme.ink, margin: .08, rowH: rows.length > 8 ? .36 : .48, autoFit: false, valign: 'mid', breakLine: false });
  }

  function addFinding(slide, spec, theme) {
    if (spec.callout) {
      slide.addShape('roundRect', { x: .7, y: 1.85, w: 11.9, h: .95, line: { color: theme.line, width: 1 }, fill: { color: theme.white } });
      slide.addText(clean(spec.callout, 320), { x: .95, y: 2.08, w: 11.35, h: .48, fontFace: 'Aptos Display', fontSize: 18, bold: true, color: theme.navy, margin: 0, fit: 'shrink', valign: 'mid' });
    }
    if (spec.body) slide.addText(clean(spec.body, 1200), { x: .78, y: spec.callout ? 3.08 : 1.9, w: 11.65, h: spec.callout ? 1.25 : 2.4, fontFace: 'Aptos', fontSize: 15, color: theme.ink, margin: 0, fit: 'shrink', valign: 'top' });
    const bullets = Array.isArray(spec.bullets) ? spec.bullets.slice(0, 5) : [];
    if (bullets.length) {
      const data = bullets.map(item => ({ text: clean(item.text || item, 240), options: { bullet: { indent: 17 }, hanging: 4, breakLine: true } }));
      slide.addText(data, { x: .9, y: spec.callout ? 4.45 : 4.25, w: 11.35, h: 1.85, fontFace: 'Aptos', fontSize: 13, color: theme.ink, margin: .05, paraSpaceAfterPt: 8, fit: 'shrink', valign: 'top' });
    }
    if (!spec.body && !bullets.length && !spec.callout) addEmpty(slide, theme);
  }

  function addRecommendations(slide, spec, theme) {
    const items = Array.isArray(spec.bullets) ? spec.bullets.slice(0, 5) : [];
    if (!items.length) return addEmpty(slide, theme, 'No follow-up actions were provided.');
    items.forEach((item, index) => {
      const y = 1.85 + index * .9;
      slide.addShape('ellipse', { x: .78, y: y + .05, w: .42, h: .42, line: { color: theme.blue, transparency: 100 }, fill: { color: theme.blue } });
      slide.addText(String(index + 1), { x: .78, y: y + .15, w: .42, h: .16, fontFace: 'Aptos', fontSize: 10, bold: true, color: theme.white, align: 'center', margin: 0 });
      slide.addText(clean(item.title || 'Follow-up', 100), { x: 1.42, y, w: 10.7, h: .28, fontFace: 'Aptos', fontSize: 14, bold: true, color: theme.navy, margin: 0, fit: 'shrink' });
      if (item.body || item.text) slide.addText(clean(item.body || item.text, 260), { x: 1.42, y: y + .34, w: 10.7, h: .38, fontFace: 'Aptos', fontSize: 10, color: theme.ink, margin: 0, fit: 'shrink' });
    });
  }

  function addClosing(slide, spec, theme) {
    slide.addShape('roundRect', { x: .75, y: 2.0, w: 11.8, h: 3.55, line: { color: theme.line, width: 1 }, fill: { color: theme.white } });
    slide.addText(clean(spec.body || 'Thank you', 800), { x: 1.15, y: 2.5, w: 10.9, h: 1.45, fontFace: 'Aptos Display', fontSize: 25, bold: true, color: theme.navy, margin: 0, fit: 'shrink', valign: 'mid', align: 'center' });
    if (spec.subtitle) slide.addText(clean(spec.subtitle, 200), { x: 1.2, y: 4.25, w: 10.8, h: .42, fontFace: 'Aptos', fontSize: 12, color: theme.mute, margin: 0, align: 'center', fit: 'shrink' });
  }

  function addEmpty(slide, theme, message) {
    slide.addText(clean(message || 'No report data is available for this section.', 200), { x: .9, y: 2.4, w: 11.5, h: 1.0, fontFace: 'Aptos', fontSize: 15, color: theme.mute, align: 'center', valign: 'mid', margin: 0, fit: 'shrink' });
  }

  function addReplaceableImage(slide, imageData) {
    const data = clean(imageData, 1_500_000);
    if (!/^data:image\/(png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/.test(data)) return;
    slide.addImage({ data, x: 9.35, y: 1.9, w: 3.0, h: 1.8, sizingContain: true, transparency: 0 });
  }

  root.SolarPptx = Object.freeze({ makePresentation, download, layouts: ['cover', 'summary', 'kpis', 'trend', 'comparison', 'finding', 'recommendations', 'closing'], themes: Object.keys(THEMES) });
})(typeof window === 'undefined' ? globalThis : window);
