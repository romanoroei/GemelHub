#!/usr/bin/env node
import fs from 'node:fs/promises';
import { syncPensionFundFlows } from './pension-fund-source.mjs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const Core = require('../js/flows-core.js');

export async function buildFlowReportFile(repoRoot = root) {
  await syncPensionFundFlows(repoRoot);
  const context = {};
  vm.runInNewContext(await fs.readFile(path.join(repoRoot, 'js/config.js'), 'utf8') +
    ';globalThis.providerName=getProviderDisplayName;globalThis.allowed=CONFIG.ALLOWED_PROVIDERS;', context);
  const collector = Core.createCollector(r => {
    const short = context.providerName(r.CONTROLLING_CORPORATION, r.MANAGING_CORPORATION);
    const commercial = context.allowed.includes(short);
    const label = commercial ? short : String(r.MANAGING_CORPORATION || r.CONTROLLING_CORPORATION || '').trim();
    return { id: label, label, commercial };
  });
  const dir = path.join(repoRoot, 'data/ckan');
  const currents = {};
  for (const family of ['gemel', 'pension']) {
    currents[family] = JSON.parse(await fs.readFile(path.join(dir, family + '-current.json'), 'utf8'));
  }
  // Keep ten years of monthly history. This covers every preset and a custom range
  // without sending the complete fund-level archives to each visitor.
  const latest = Math.min(...Object.values(currents).map(d => Number(d.report_period)));
  if (!Number.isFinite(latest)) throw new Error('Missing current report period');
  const minimumPeriod = Core.periodFromIndex(Core.monthIndex(latest) - 119);
  function add(records, family) {
    collector.add(records.filter(r => Number(r.REPORT_PERIOD) >= minimumPeriod && Number(r.REPORT_PERIOD) <= latest), family);
  }
  let pensionSourceFetchedAt = null;
  for (const family of ['gemel', 'pension']) {
    if (family === 'gemel') {
      const archiveDir = path.join(dir, 'gemel-1999-2022');
      const names = (await fs.readdir(archiveDir)).filter(n => /^\d+\.json$/.test(n)).sort();
      if (!names.length) throw new Error('Missing gemel historical shards');
      for (const name of names) add(JSON.parse(await fs.readFile(path.join(archiveDir, name), 'utf8')), family);
    } else {
      const official = JSON.parse(await fs.readFile(path.join(dir, 'pension-fund-flows.json'), 'utf8'));
      if (official.schema !== 2 || official.reportingLevel !== 'fund' || official.unit !== 'NIS_MILLIONS') {
        throw new Error('Invalid official pension fund cashflow cache');
      }
      pensionSourceFetchedAt = official.fetchedAt;
      add(official.records, family);
      continue; // Never fall back to investment-track cashflows.
    }
    add(JSON.parse(await fs.readFile(path.join(dir, family + '-2023.json'), 'utf8')).records, family);
    add(currents[family].records, family);
  }
  const data = collector.finish();
  data.source = 'רשות שוק ההון — גמל נט ופנסיה נט';
  data.pensionReportingLevel = 'fund';
  data.assetValuation = 'End of selected reporting month; never sum monthly asset balances';
  data.sourceFetchedAt = {gemel:currents.gemel.fetched_at,pension:pensionSourceFetchedAt};
  data.pensionCashflowSource = 'Official PensionNet parent-fund monthly report; displayed totals verified; annual XML audited';
  data.minimumPeriod = minimumPeriod;
  data.latestPeriod = Core.latestCommonPeriod(data);
  if (!data.latestPeriod) throw new Error('No common reporting month');
  // Never publish a short/partial five-year preset as though it were complete.
  const fiveYears = Core.presetRange('five', data.latestPeriod);
  const check = Core.report(data, fiveYears.start, fiveYears.end, { includeSector: true });
  for (const [product, missing] of Object.entries(check.missingMonths)) {
    if (missing.length) throw new Error('Missing five-year source months for ' + product + ': ' + missing.join(','));
  }
  const target = path.join(dir, 'flows-report.json');
  const temporary = target + '.tmp';
  await fs.writeFile(temporary, JSON.stringify(data));
  await fs.rename(temporary, target);
  console.log('Flow report: ' + data.rows.length + ' monthly provider/product rows, latest ' + data.latestPeriod);
  return data;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildFlowReportFile().catch(error => { console.error(error); process.exitCode = 1; });
}
