/* Deterministic report calculations for AI PowerPoint Studio. */
(function (root) {
  'use strict';

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  function periodKey(year, month) {
    return String(year) + '-' + String(month).padStart(2, '0');
  }

  function daysInMonth(year, month) {
    return new Date(Number(year), Number(month), 0).getDate();
  }

  function dateKey(year, month, day) {
    return periodKey(year, month) + '-' + String(day).padStart(2, '0');
  }

  function siteKey(value) {
    let name = String(value == null ? '' : value).trim();
    let duplicate = '';
    const suffix = name.match(/\s+#(\d+)$/);
    if (suffix) {
      duplicate = '#' + suffix[1];
      name = name.slice(0, suffix.index);
    }
    name = name.replace(/\s*\(BESS\s*&\s*Solar\)\s*$/i, '');
    return name.toLowerCase().replace(/[^a-z0-9]/g, '') + duplicate;
  }

  function parseKwh(value) {
    if (value == null) return { value: null, reason: 'missing' };
    const text = String(value).trim();
    if (!text || text === '–' || text === '—' || text === '-') return { value: null, reason: 'missing' };
    const number = Number(text.replace(/,/g, ''));
    if (!Number.isFinite(number) || number < 0) return { value: null, reason: 'invalid' };
    return { value: number, reason: number === 0 ? 'zero' : 'reading' };
  }

  function parseSheet(rows, year, month, source) {
    const issues = [];
    if (!Array.isArray(rows)) return { sites: new Map(), issues: [{ type: 'missing-source', source }] };
    const headerIndex = rows.findIndex(row => String((row || [])[0] || '').trim().toLowerCase() === 'sr.no');
    if (headerIndex < 0) return { sites: new Map(), issues: [{ type: 'missing-header', source }] };

    const headers = rows[headerIndex] || [];
    const counts = new Map();
    headers.forEach((value, index) => {
      const name = String(value == null ? '' : value).trim();
      if (index >= 2 && name) counts.set(name, (counts.get(name) || 0) + 1);
    });

    const seen = new Map();
    const columns = [];
    headers.forEach((value, index) => {
      const name = String(value == null ? '' : value).trim();
      if (index < 2 || !name) return;
      const occurrence = (seen.get(name) || 0) + 1;
      seen.set(name, occurrence);
      const displayName = (counts.get(name) || 0) > 1 ? name + ' #' + occurrence : name;
      columns.push({ index, name: displayName, key: siteKey(displayName) });
    });

    const values = new Map(columns.map(column => [column.key, new Map()]));
    const duplicateDays = new Set();
    const maxDay = daysInMonth(year, month);
    for (let index = headerIndex + 2; index < rows.length; index++) {
      const row = rows[index] || [];
      const day = Number.parseInt(String(row[0] == null ? '' : row[0]).trim(), 10);
      if (!Number.isInteger(day) || day < 1 || day > maxDay) continue;
      const date = dateKey(year, month, day);
      if (duplicateDays.has(date)) continue;
      if (columns.some(column => values.get(column.key).has(day))) {
        duplicateDays.add(date);
        issues.push({ type: 'duplicate-date-row', date, source });
        columns.forEach(column => values.get(column.key).set(day, { value: null, reason: 'invalid' }));
        continue;
      }
      columns.forEach(column => values.get(column.key).set(day, parseKwh(row[column.index])));
    }

    const sites = new Map();
    columns.forEach(column => {
      if (sites.has(column.key)) {
        issues.push({ type: 'duplicate-site-column', site: column.name, source });
        return;
      }
      sites.set(column.key, { name: column.name, days: values.get(column.key) });
    });
    return { sites, issues };
  }

  function parseIsoDate(value) {
    const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return date.getFullYear() === Number(match[1]) && date.getMonth() === Number(match[2]) - 1 && date.getDate() === Number(match[3]) ? date : null;
  }

  function sumKnown(days, start, end) {
    let total = 0;
    const missing = [];
    const invalid = [];
    const points = [];
    for (let day = start; day <= end; day++) {
      const record = days.get(day);
      const value = record ? record.value : null;
      const reason = record ? record.reason : 'missing';
      if (value == null) {
        if (reason === 'invalid') invalid.push(day);
        else missing.push(day);
      } else {
        total += value;
      }
      points.push({ day, value, status: reason });
    }
    return { total, missing, invalid, points, expectedDays: Math.max(0, end - start + 1) };
  }

  function previousPeriod(year, month) {
    return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
  }

  function historyRecord(history, name, year, month) {
    const sites = history && history.sites;
    if (!sites || typeof sites !== 'object') return null;
    const key = siteKey(name);
    const entry = Object.keys(sites).find(candidate => siteKey(candidate) === key);
    if (!entry) return null;
    const site = sites[entry] || {};
    const period = periodKey(year, month);
    const daily = site.d && site.d[period];
    const days = new Map();
    if (Array.isArray(daily)) daily.slice(0, daysInMonth(year, month)).forEach((value, index) => {
      const parsed = parseKwh(value);
      days.set(index + 1, parsed);
    });
    const monthly = site.m && site.m[String(year)];
    const monthlyValue = Array.isArray(monthly) ? parseKwh(monthly[month - 1]) : { value: null, reason: 'missing' };
    return { name: entry, days, hasDaily: Array.isArray(daily), monthlyValue: monthlyValue.value };
  }

  function buildReport(options) {
    const input = options || {};
    const year = Number(input.year);
    const month = Number(input.month);
    if (!Number.isInteger(year) || year < 2000 || year > 2200 || !Number.isInteger(month) || month < 1 || month > 12) {
      throw new Error('Choose a valid reporting year and month.');
    }
    const asOf = parseIsoDate(input.asOfDate);
    if (!asOf) throw new Error('A valid source data date (YYYY-MM-DD) is required.');
    const periodStart = new Date(year, month - 1, 1);
    const periodKeyValue = periodKey(year, month);
    const asOfKey = periodKey(asOf.getFullYear(), asOf.getMonth() + 1);
    if (periodKeyValue > asOfKey) throw new Error('The selected reporting month is after the available source data date.');

    const siteInputs = Array.isArray(input.sites) ? input.sites : [];
    if (!siteInputs.length) throw new Error('Select at least one site for the report.');
    const currentSource = input.source || MONTHS[month - 1] + '-' + year;
    const current = input.currentHistoryOnly && !(input.rows && input.rows.length)
      ? { sites: new Map(), issues: [] }
      : parseSheet(input.rows, year, month, currentSource);
    const history = input.history || null;
    const prior = previousPeriod(year, month);
    const previousSource = input.previousSource || MONTHS[prior.month - 1] + '-' + prior.year;
    const previous = input.previousHistoryOnly && !(input.previousRows && input.previousRows.length)
      ? { sites: new Map(), issues: [] }
      : parseSheet(input.previousRows, prior.year, prior.month, previousSource);
    const currentCutoff = year === asOf.getFullYear() && month === asOf.getMonth() + 1
      ? Math.min(daysInMonth(year, month), asOf.getDate())
      : daysInMonth(year, month);
    const previousCutoff = Math.min(currentCutoff, daysInMonth(prior.year, prior.month));
    const currentPeriodComplete = periodKeyValue < asOfKey;
    const results = [];
    const allIssues = current.issues.concat(previous.issues);

    siteInputs.forEach(siteInput => {
      const site = typeof siteInput === 'string' ? { name: siteInput } : (siteInput || {});
      const name = String(site.name || '').trim();
      if (!name) return;
      const key = siteKey(name);
      const currentSheetSite = current.sites.get(key);
      const previousSheetSite = previous.sites.get(key);
      const currentHistorical = historyRecord(history, name, year, month);
      const previousHistorical = historyRecord(history, name, prior.year, prior.month);
      const currentSite = currentSheetSite || (currentHistorical && currentHistorical.hasDaily ? currentHistorical : null);
      const previousSite = previousSheetSite || (previousHistorical && previousHistorical.hasDaily ? previousHistorical : null);
      const onAir = parseIsoDate(site.onAirDate);
      const currentPeriodEnd = new Date(year, month - 1, currentCutoff);
      const activeInCurrentPeriod = !onAir || onAir <= currentPeriodEnd;
      let startDay = 1;
      if (onAir && onAir.getFullYear() === year && onAir.getMonth() + 1 === month) startDay = onAir.getDate();
      const period = currentSite && activeInCurrentPeriod
        ? sumKnown(currentSite.days, startDay, currentCutoff)
        : { total: null, missing: [], invalid: [], points: [], expectedDays: Math.max(0, currentCutoff - startDay + 1) };

      const previousPeriodEnd = new Date(prior.year, prior.month - 1, previousCutoff);
      const activeInPreviousPeriod = !onAir || onAir <= previousPeriodEnd;
      let previousStartDay = 1;
      if (onAir && onAir.getFullYear() === prior.year && onAir.getMonth() + 1 === prior.month) previousStartDay = onAir.getDate();
      const priorData = previousSite && activeInPreviousPeriod
        ? sumKnown(previousSite.days, previousStartDay, previousCutoff)
        : { total: null, missing: [], invalid: [], points: [], expectedDays: Math.max(0, previousCutoff - previousStartDay + 1) };

      const currentMonthlyValue = currentSheetSite ? null : currentHistorical && currentHistorical.monthlyValue;
      const previousMonthlyValue = previousSheetSite ? null : previousHistorical && previousHistorical.monthlyValue;
      const hasCurrentData = activeInCurrentPeriod && (!!currentSite || Number.isFinite(currentMonthlyValue));
      const hasPreviousData = activeInPreviousPeriod && (!!previousSite || Number.isFinite(previousMonthlyValue));
      const currentComplete = hasCurrentData && period.expectedDays > 0 && !period.missing.length && !period.invalid.length;
      const currentPeriodValid = currentSite ? currentComplete : hasCurrentData && currentPeriodComplete;
      const previousComplete = previousSite
        ? hasPreviousData && priorData.expectedDays > 0 && !priorData.missing.length && !priorData.invalid.length
        : hasPreviousData && currentPeriodComplete;
      const dailyWindowsMatch = !!currentSite && !!previousSite && period.expectedDays === priorData.expectedDays;
      const comparisonValid = currentPeriodValid && previousComplete && (dailyWindowsMatch || currentPeriodComplete);
      const currentTotal = currentSite ? period.total : (hasCurrentData ? currentMonthlyValue : null);
      const previousTotal = previousSite ? priorData.total : (hasPreviousData ? previousMonthlyValue : null);
      const comparison = comparisonValid ? {
        currentTotalKwh: currentTotal,
        previousTotalKwh: previousTotal,
        changeKwh: currentTotal - previousTotal,
        changePercent: previousTotal > 0 ? (currentTotal - previousTotal) / previousTotal * 100 : null,
        previousPeriodZero: previousTotal === 0,
        comparableDays: currentSite ? period.expectedDays : null
      } : null;

      const warnings = [];
      if (!hasCurrentData && (activeInCurrentPeriod || !currentSite)) warnings.push('No matching daily or historical-output record was found for this site.');
      if (currentSite && !activeInCurrentPeriod) warnings.push('The site was not yet on air during the selected reporting period.');
      if (period.missing.length) warnings.push('Some expected daily readings are blank; totals include only recorded values.');
      if (period.invalid.length) warnings.push('Some daily entries are invalid or duplicated and were excluded.');
      if (hasCurrentData && !currentSite) warnings.push('Only a saved monthly total is available; daily trend data is not present.');
      if (!currentPeriodComplete) warnings.push('The reporting month is incomplete through ' + dateKey(year, month, currentCutoff) + '.');
      if (!comparisonValid) warnings.push('Month-over-month comparison is unavailable because one or both periods are incomplete or lack matching records.');

      results.push({
        site: name,
        onAirDate: site.onAirDate || null,
        period: { year, month, label: MONTH_NAMES[month - 1] + ' ' + year, startDate: dateKey(year, month, startDay), endDate: dateKey(year, month, currentCutoff), isComplete: currentPeriodComplete && hasCurrentData && (!currentSite || currentComplete) },
        totalKwh: hasCurrentData ? currentTotal : null,
        readingDays: period.points.filter(point => point.value != null).length,
        expectedDays: period.expectedDays,
        missingDates: period.missing.map(day => dateKey(year, month, day)),
        invalidDates: period.invalid.map(day => dateKey(year, month, day)),
        dailyTrend: period.points.map(point => ({ date: dateKey(year, month, point.day), kwh: point.value, status: point.status })),
        previousMonth: { year: prior.year, month: prior.month, label: MONTH_NAMES[prior.month - 1] + ' ' + prior.year, totalKwh: hasPreviousData ? previousTotal : null },
        monthOverMonth: comparison,
        warnings,
        evidence: {
          currentSheet: currentSheetSite ? currentSource : currentHistorical ? 'Saved production history' : currentSource,
          previousSheet: previousSheetSite ? previousSource : previousHistorical ? 'Saved production history' : previousSource,
          currentRange: hasCurrentData ? currentSite ? currentSource + ' daily rows ' + startDay + '-' + currentCutoff : 'Saved monthly total for ' + periodKeyValue : null,
          previousRange: hasPreviousData ? previousSite ? previousSource + ' daily rows ' + previousStartDay + '-' + previousCutoff : 'Saved monthly total for ' + periodKey(prior.year, prior.month) : null,
          sourceUpdatedAt: input.sourceUpdatedAt || null
        }
      });
    });

    const ranked = results.filter(item => item.totalKwh != null).slice().sort((a, b) => b.totalKwh - a.totalKwh || a.site.localeCompare(b.site));
    const rank = new Map(ranked.map((item, index) => [item.site, index + 1]));
    results.forEach(item => { item.rank = rank.get(item.site) || null; });
    const combined = results.reduce((sum, item) => sum + (item.totalKwh == null ? 0 : item.totalKwh), 0);
    const available = results.filter(item => item.totalKwh != null).length;
    const incompleteSites = results.filter(item => !item.period.isComplete).map(item => item.site);
    return {
      schemaVersion: 1,
      period: {
        year, month, label: MONTH_NAMES[month - 1] + ' ' + year,
        startDate: dateKey(year, month, 1),
        endDate: dateKey(year, month, currentCutoff),
        definition: currentPeriodComplete ? 'Calendar month' : 'Month to date through latest available source date',
        asOfDate: input.asOfDate,
        isComplete: currentPeriodComplete
      },
      summary: { combinedKwh: combined, selectedSites: results.length, sitesWithData: available, incompleteSites },
      sites: results,
      sources: [
        { sheet: currentSource, period: periodKeyValue, updatedAt: input.sourceUpdatedAt || null },
        { sheet: previousSource, period: periodKey(prior.year, prior.month), updatedAt: input.sourceUpdatedAt || null }
      ],
      dataQuality: { issues: allIssues, warningCount: allIssues.length + results.reduce((sum, item) => sum + item.warnings.length, 0) }
    };
  }

  root.SolarReporting = Object.freeze({ buildReport, parseKwh, parseSheet, siteKey, months: MONTH_NAMES.slice() });
})(typeof window === 'undefined' ? globalThis : window);
