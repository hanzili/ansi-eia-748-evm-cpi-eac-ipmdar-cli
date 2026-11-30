import {
  formatIndex4FromBps,
  formatIndexFromBps,
  formatMonthsFromHundredths,
  formatPctFromBps,
  formatUsdExactFromCents,
  formatUsdFromCents,
} from "./engine.mjs";

const DISCLAIMER =
  "> *Non-DCMA / Non-Contracting-Officer Disclaimer: Offline educational and preparation utility for ANSI/EIA-748-D Earned Value Management (EVM), DoD IPMDAR (DI-MGMT-81861C), Lipke Earned Schedule, and FPIF PTA analysis only — not DCMA EVMS certification, FAR/DFARS legal counsel, or federal Contracting Officer determination. Verify contract-specific VAR thresholds, OTB/OTS PCO approvals, and FAR 52.232-20/-22 Limitation of Cost/Funds notices with qualified GovCon compliance personnel. Companion browser workbench: https://evm.hanzilla.co · Toolkit: https://tools.hanzilla.co*";

function csvEscape(val) {
  const s = String(val ?? "");
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function centsToDecimalStr(cents) {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  return `${neg ? "-" : ""}${dollars}.${String(rem).padStart(2, "0")}`;
}

export function formatBaselineHierarchyLines(config, result) {
  const tieStatus =
    result.cbbReconciliationDiffCents === 0
      ? "EXACT TIE ($0.00 variance)"
      : `OUT OF BALANCE (${formatUsdExactFromCents(result.cbbReconciliationDiffCents, true)})`;
  return [
    "| ANSI/EIA-748 Baseline Layer | Formula / Scope | Amount (USD) |",
    "| --- | --- | ---: |",
    `| **Performance Measurement Baseline (PMB / BAC)** | Sum(WBS Control Accounts) | **${formatUsdExactFromCents(result.pmbCents)}** |`,
    `| Management Reserve (MR) | Unallocated in-scope risk reserve (excluded from PMB) | ${formatUsdExactFromCents(result.mrCents)} |`,
    `| Undistributed Budget (UB) | Authorized scope pending WBS allocation | ${formatUsdExactFromCents(result.ubCents)} |`,
    `| **Computed CBB (PMB + MR + UB)** | Internal EVMS Baseline Total | **${formatUsdExactFromCents(result.cbbComputedCents)}** |`,
    `| Contract CBB (NCC + AUW) | NCC ${formatUsdExactFromCents(config.negotiatedContractCostCents)} + AUW ${formatUsdExactFromCents(config.authorizedUnpricedWorkCents)} | ${formatUsdExactFromCents(result.cbbContractCents)} |`,
    `| **CBB Reconciliation Variance** | Computed CBB − Contract CBB | **${tieStatus}** |`,
    `| **DCMA LOE Share Check (<15% PMB)** | LOE BAC ${formatUsdExactFromCents(result.loeBacCents)} / PMB | **${formatPctFromBps(result.loeShareBps)} (${result.loeWarning ? "WARNING >15%" : "PASS <=15%"})** |`,
  ];
}

export function formatWbsLedgerTableLines(result) {
  const lines = [
    "| WBS | Control Account | CAM | EVT | BAC | PV (BCWS) | EV (BCWP) | AC (ACWP) | CV | SV | CPI | SPI | CR | Status |",
    "| :--- | --- | --- | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | :---: |",
  ];
  for (const m of result.wbsMetrics) {
    lines.push(
      `| \`${m.account.wbsCode}\` | ${m.account.name} | ${m.account.cam} | ${m.account.evt} | ${formatUsdFromCents(m.account.bacCents)} | ${formatUsdFromCents(m.account.pvCents)} | ${formatUsdFromCents(m.account.evCents)} | ${formatUsdFromCents(m.account.acCents)} | ${formatUsdFromCents(m.cvCents, true)} | ${formatUsdFromCents(m.svCents, true)} | ${formatIndex4FromBps(m.cpiBps)} | ${formatIndex4FromBps(m.spiBps)} | ${formatIndex4FromBps(m.crBps)} | ${m.severity} |`
    );
  }
  lines.push(
    `| **PMB** | **Total Performance Measurement Baseline** | — | — | **${formatUsdFromCents(result.pmbCents)}** | **${formatUsdFromCents(result.totalPvCents)}** | **${formatUsdFromCents(result.totalEvCents)}** | **${formatUsdFromCents(result.totalAcCents)}** | **${formatUsdFromCents(result.cvCents, true)}** | **${formatUsdFromCents(result.svCents, true)}** | **${formatIndex4FromBps(result.cpiBps)}** | **${formatIndex4FromBps(result.spiBps)}** | **${formatIndex4FromBps(result.crBps)}** | **${result.overallStatus}** |`
  );
  lines.push("");
  lines.push(
    `- **Cumulative Progress:** % Scheduled **${formatPctFromBps(result.pctScheduledBps)}** | % Complete **${formatPctFromBps(result.pctCompleteBps)}** | % Spent **${formatPctFromBps(result.pctSpentBps)}** | CV% **${formatPctFromBps(result.cvPctBps, true)}** | SV% **${formatPctFromBps(result.svPctBps, true)}**`
  );
  return lines;
}

export function formatEacMatrixLines(result) {
  const ordered = [
    result.eacFormulas.cpi,
    result.eacFormulas.composite,
    result.eacFormulas.atypical,
    result.eacFormulas.bottom_up,
  ];
  const lines = [
    "| Statutory EAC Method | Formula | EAC | ETC (Remaining) | VAC (BAC − EAC) | TCPI_EAC | Active |",
    "| --- | --- | ---: | ---: | ---: | ---: | :---: |",
  ];
  for (const e of ordered) {
    const active = e.key === result.activeEac.key ? "**ACTIVE**" : "";
    lines.push(
      `| **${e.label}** | \`${e.formulaText}\` | **${formatUsdExactFromCents(e.eacCents)}** | ${formatUsdExactFromCents(e.etcCents)} | ${formatUsdExactFromCents(e.vacCents, true)} | ${formatIndex4FromBps(e.tcpiEacBps, e.tcpiEacExhausted)} | ${active} |`
    );
  }
  lines.push("");
  lines.push(
    `- **TCPI_BAC (to hit original PMB/BAC):** **${formatIndex4FromBps(result.tcpiBacBps, result.tcpiBacExhausted)}** | **Cumulative CPI:** **${formatIndex4FromBps(result.cpiBps)}** | **TCPI − CPI Spread:** **${result.tcpiBacExhausted ? "∞" : formatIndex4FromBps(result.tcpiCpiSpreadBps)}**`
  );
  lines.push(
    `- **DCMA Recovery Surveillance Gate (>1.10 / +0.10 rule):** **${result.dcmaRedFlagAlert ? "RED FLAG" : "PASS"}** — ${result.dcmaAlertReason}`
  );
  return lines;
}

export function formatEarnedScheduleLines(result) {
  const es = result.earnedSchedule;
  const lines = [
    "| Walt Lipke Earned Schedule Metric | Formula / Basis | Value |",
    "| --- | --- | ---: |",
    `| Planned Duration (PD) | Baseline S-curve duration | ${es.plannedDurationMonths}.00 mo |`,
    `| Actual Time Elapsed (AT) | Current reporting period | ${es.actualTimeMonths}.00 mo |`,
    `| **Earned Schedule (ES)** | Interpolated month where PV(t) = EV | **${formatMonthsFromHundredths(es.esHundredths)}** |`,
    `| **Time Schedule Variance SV(t)** | \`ES − AT\` | **${formatMonthsFromHundredths(es.svtHundredths, true)}** |`,
    `| **Time Schedule Performance Index SPI(t)** | \`ES / AT\` | **${formatIndex4FromBps(es.spitBps)}** |`,
    `| Traditional Dollar SPI | \`EV / PV\` | ${formatIndex4FromBps(es.traditionalSpiBps)} |`,
    `| **Independent Completion Forecast IEAC(t)** | \`PD / SPI(t)\` | **${formatMonthsFromHundredths(es.ieactHundredths)}** |`,
    `| **Forecast Schedule Slip** | \`IEAC(t) − PD\` | **${formatMonthsFromHundredths(es.forecastSlipHundredths, true)}** |`,
    `| **To-Complete Schedule Index (TSPI_PD)** | \`(PD − ES) / (PD − AT)\` | **${formatIndex4FromBps(es.tspiBps, es.tspiExhausted)}** |`,
    `| **Schedule Health Status** | Threshold evaluation | **${es.scheduleStatus}** |`,
  ];
  if (es.convergenceDistortionFlag) {
    lines.push("");
    lines.push(
      `- **SPI Convergence Distortion Alert:** Traditional dollar \`SPI\` (${formatIndexFromBps(es.traditionalSpiBps)}) is masking true late-stage schedule slippage (\`SPI(t)\` = ${formatIndexFromBps(es.spitBps)}).`
    );
  }
  return lines;
}

export function formatVarBreachesLines(config, result) {
  const modeLabel = config.varRequireBoth ? "AND (both % and $)" : "OR (either % or $)";
  const lines = [
    `- **Contract VAR Thresholds:** CV >= ${formatPctFromBps(config.varCvPctBps)} / ${formatUsdFromCents(config.varCvDollarCents)} | SV >= ${formatPctFromBps(config.varSvPctBps)} / ${formatUsdFromCents(config.varSvDollarCents)} | Trigger Logic: **${modeLabel}**`,
    `- **Active VAR Breaches:** **${result.varBreaches.length}** of ${result.wbsMetrics.length} WBS Control Accounts`,
    "",
  ];
  if (result.varBreaches.length === 0) {
    lines.push("No WBS Control Accounts breached contract VAR thresholds in this reporting period.");
    return lines;
  }
  lines.push(
    "| WBS | Control Account | CAM | Trigger | CV / CV% | SV / SV% | Severity | Root Cause / Corrective Action |"
  );
  lines.push("| :--- | --- | --- | :---: | ---: | ---: | :---: | --- |");
  for (const m of result.varBreaches) {
    const trig =
      m.varCvBreach && m.varSvBreach
        ? "CV + SV"
        : m.varCvBreach
        ? "CV"
        : "SV";
    const narrative = [
      m.account.rootCause ? `RC: ${m.account.rootCause}` : null,
      m.account.correctiveAction ? `CAP: ${m.account.correctiveAction}` : null,
    ]
      .filter(Boolean)
      .join(" | ") || "Pending CAM VAR narrative";
    lines.push(
      `| \`${m.account.wbsCode}\` | ${m.account.name} | ${m.account.cam} | **${trig}** | ${formatUsdFromCents(m.cvCents, true)} (${formatPctFromBps(m.cvPctBps, true)}) | ${formatUsdFromCents(m.svCents, true)} (${formatPctFromBps(m.svPctBps, true)}) | **${m.severity}** | ${narrative} |`
    );
  }
  return lines;
}

export function formatFpifPtaLines(config, result) {
  const f = result.fpif;
  const lines = [
    "| FPIF / Contract Pricing & OTB Parameter | Basis / Formula | Value (USD) |",
    "| --- | --- | ---: |",
    `| Contract Type | Selected contract structure | **${config.contractType}** (${f.applicable ? "FPIF PTA Active" : "Non-FPIF Reference"}) |`,
    `| Target Cost (NCC) | Negotiated Contract Cost | ${formatUsdExactFromCents(f.targetCostCents)} |`,
    `| Target Fee / Profit | Negotiated target fee | ${formatUsdExactFromCents(f.targetFeeCents)} |`,
    `| Target Price | Target Cost + Target Fee | ${formatUsdExactFromCents(f.targetPriceCents)} |`,
    `| Ceiling Price | Maximum buyer liability | ${formatUsdExactFromCents(f.ceilingPriceCents)} |`,
    `| Overrun Share Ratio (Buyer / Seller) | Contract incentive line | ${formatPctFromBps(f.buyerShareBps)} / ${formatPctFromBps(f.sellerShareBps)} |`,
    `| **Point of Total Assumption (PTA)** | \`Target Cost + (Ceiling − Target Price) / Buyer Share\` | **${formatUsdExactFromCents(f.ptaCents)}** |`,
    `| Active EAC (${result.activeEac.key}) | Selected program EAC forecast | ${formatUsdExactFromCents(result.activeEac.eacCents)} |`,
    `| Distance to PTA (from AC) | \`PTA − AC\` | ${formatUsdExactFromCents(f.distanceToPtaFromAcCents, true)} |`,
    `| **Distance to PTA (from EAC)** | \`PTA − EAC\` | **${formatUsdExactFromCents(f.distanceToPtaFromEacCents, true)} (${f.exceedsPtaAtEac ? "EXCEEDS PTA" : "BELOW PTA"})** |`,
    `| Projected Final Contract Price | Share-line price capped at Ceiling | ${formatUsdExactFromCents(f.projectedFinalPriceCents)} |`,
    `| Projected Seller Profit / (Loss) | \`Final Price − Active EAC\` | **${formatUsdExactFromCents(f.projectedSellerProfitCents, true)}** |`,
    `| Over-Target Baseline (OTB) Added | Formal PCO OTB adjustment | ${formatUsdExactFromCents(f.otbAddedCents)} |`,
    `| **Total Allocated Budget (TAB)** | \`CBB + OTB\` | **${formatUsdExactFromCents(f.tabCents)}** |`,
    `| VAC vs. TAB | \`TAB − Active EAC\` | ${formatUsdExactFromCents(f.vacVsTabCents, true)} |`,
  ];
  return lines;
}

export function formatFullReportMarkdown(config, result) {
  const lines = [
    `# ANSI/EIA-748 & DoD IPMDAR Earned Value Audit — ${config.programName}`,
    "",
    `- **Contract #:** \`${config.contractNumber}\` (${config.contractType}) | **Contractor:** ${config.contractorName} | **PM:** ${config.programManager}`,
    `- **Reporting Period:** ${config.reportingPeriod} | **Overall Status:** **${result.overallStatus}**`,
    `- **Core Indices:** CPI **${formatIndex4FromBps(result.cpiBps)}** | SPI **${formatIndex4FromBps(result.spiBps)}** | CR **${formatIndex4FromBps(result.crBps)}** | Active EAC (${result.activeEac.key}): **${formatUsdExactFromCents(result.activeEac.eacCents)}**`,
    "",
    "## 1. ANSI/EIA-748 Baseline Hierarchy (CBB = PMB + MR + UB) & DCMA LOE Check",
    "",
    ...formatBaselineHierarchyLines(config, result),
    "",
    "## 2. WBS Control Account Ledger (IPMDAR Format 1)",
    "",
    ...formatWbsLedgerTableLines(result),
    "",
    "## 3. Four Statutory EAC Formulas & TCPI / DCMA Red-Flag Gate",
    "",
    ...formatEacMatrixLines(result),
    "",
    "## 4. Walt Lipke Earned Schedule (ES, SV(t), SPI(t), IEAC(t), TSPI)",
    "",
    ...formatEarnedScheduleLines(result),
    "",
    "## 5. Variance Analysis Report (VAR) Threshold Triggers",
    "",
    ...formatVarBreachesLines(config, result),
    "",
    "## 6. FPIF Point of Total Assumption (PTA) & OTB/TAB Simulator",
    "",
    ...formatFpifPtaLines(config, result),
    "",
    "---",
    DISCLAIMER,
  ];
  return lines.join("\n");
}

export function formatEacMarkdown(config, result) {
  return [
    `# Four Statutory EAC Formulas & DCMA TCPI Gate — ${config.programName}`,
    "",
    `- **Contract #:** \`${config.contractNumber}\` (${config.contractType}) | **PMB (BAC):** ${formatUsdExactFromCents(result.pmbCents)} | **EV:** ${formatUsdExactFromCents(result.totalEvCents)} | **AC:** ${formatUsdExactFromCents(result.totalAcCents)}`,
    `- **CPI:** **${formatIndex4FromBps(result.cpiBps)}** | **SPI:** **${formatIndex4FromBps(result.spiBps)}** | **CR:** **${formatIndex4FromBps(result.crBps)}**`,
    "",
    ...formatEacMatrixLines(result),
    "",
    DISCLAIMER,
  ].join("\n");
}

export function formatEarnedScheduleMarkdown(config, result) {
  return [
    `# Walt Lipke Earned Schedule (ES) Analysis — ${config.programName}`,
    "",
    `- **Contract #:** \`${config.contractNumber}\` | **Reporting Period:** ${config.reportingPeriod} | **PMB:** ${formatUsdExactFromCents(result.pmbCents)} | **EV:** ${formatUsdExactFromCents(result.totalEvCents)}`,
    "",
    ...formatEarnedScheduleLines(result),
    "",
    DISCLAIMER,
  ].join("\n");
}

export function formatVarMarkdown(config, result) {
  return [
    `# Variance Analysis Report (VAR) Register — ${config.programName}`,
    "",
    `- **Contract #:** \`${config.contractNumber}\` | **Reporting Period:** ${config.reportingPeriod} | **Overall Status:** **${result.overallStatus}**`,
    "",
    ...formatVarBreachesLines(config, result),
    "",
    DISCLAIMER,
  ].join("\n");
}

export function formatFpifMarkdown(config, result) {
  return [
    `# FPIF Point of Total Assumption (PTA) & OTB/TAB Analysis — ${config.programName}`,
    "",
    `- **Contract #:** \`${config.contractNumber}\` (${config.contractType}) | **Active EAC:** ${formatUsdExactFromCents(result.activeEac.eacCents)} (${result.activeEac.key})`,
    "",
    ...formatFpifPtaLines(config, result),
    "",
    DISCLAIMER,
  ].join("\n");
}

export function formatWbsAuditCsv(config, result) {
  const headers = [
    "WBS",
    "Control Account",
    "CAM",
    "EVT",
    "BAC ($)",
    "BCWS / PV ($)",
    "BCWP / EV ($)",
    "ACWP / AC ($)",
    "CV ($)",
    "CV %",
    "SV ($)",
    "SV %",
    "CPI",
    "SPI",
    "CR",
    "EAC_CPI ($)",
    "Bottom-Up ETC ($)",
    "VAR Status",
  ];
  const lines = [headers.map(csvEscape).join(",")];
  for (const m of result.wbsMetrics) {
    lines.push(
      [
        m.account.wbsCode,
        m.account.name,
        m.account.cam,
        m.account.evt,
        centsToDecimalStr(m.account.bacCents),
        centsToDecimalStr(m.account.pvCents),
        centsToDecimalStr(m.account.evCents),
        centsToDecimalStr(m.account.acCents),
        centsToDecimalStr(m.cvCents),
        formatPctFromBps(m.cvPctBps, true),
        centsToDecimalStr(m.svCents),
        formatPctFromBps(m.svPctBps, true),
        formatIndex4FromBps(m.cpiBps),
        formatIndex4FromBps(m.spiBps),
        formatIndex4FromBps(m.crBps),
        centsToDecimalStr(m.eacCpiCents),
        centsToDecimalStr(m.resolvedBottomUpEtcCents),
        m.severity,
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  lines.push(
    [
      "TOTAL",
      "Performance Measurement Baseline (PMB)",
      config.programManager,
      "-",
      centsToDecimalStr(result.pmbCents),
      centsToDecimalStr(result.totalPvCents),
      centsToDecimalStr(result.totalEvCents),
      centsToDecimalStr(result.totalAcCents),
      centsToDecimalStr(result.cvCents),
      formatPctFromBps(result.cvPctBps, true),
      centsToDecimalStr(result.svCents),
      formatPctFromBps(result.svPctBps, true),
      formatIndex4FromBps(result.cpiBps),
      formatIndex4FromBps(result.spiBps),
      formatIndex4FromBps(result.crBps),
      centsToDecimalStr(result.activeEac.eacCents),
      centsToDecimalStr(result.totalBottomUpEtcCents),
      result.overallStatus,
    ]
      .map(csvEscape)
      .join(",")
  );
  return lines.join("\n");
}

export function formatAccountsAsInputCsv(accounts) {
  const headers = ["WBS", "Name", "CAM", "EVT", "BAC", "PV", "EV", "AC", "ETC"];
  const lines = [headers.map(csvEscape).join(",")];
  for (const a of accounts) {
    lines.push(
      [
        a.wbsCode,
        a.name,
        a.cam,
        a.evt,
        centsToDecimalStr(a.bacCents),
        centsToDecimalStr(a.pvCents),
        centsToDecimalStr(a.evCents),
        centsToDecimalStr(a.acCents),
        a.bottomUpEtcCents !== null && a.bottomUpEtcCents !== undefined
          ? centsToDecimalStr(a.bottomUpEtcCents)
          : "",
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  return lines.join("\n");
}
