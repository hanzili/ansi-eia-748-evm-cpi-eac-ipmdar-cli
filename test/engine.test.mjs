import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  PROGRAM_PRESETS,
  SAMPLE_WBS_CSV,
  computeEarnedSchedule,
  computeFourEacs,
  computeFpifPta,
  computeTcpi,
  divRoundBigInt,
  findPreset,
  formatAccountsAsInputCsv,
  formatEacMarkdown,
  formatEarnedScheduleMarkdown,
  formatFpifMarkdown,
  formatFullReportMarkdown,
  formatIndex4FromBps,
  formatIndexFromBps,
  formatMonthsFromHundredths,
  formatPctFromBps,
  formatUsdExactFromCents,
  formatUsdFromCents,
  formatVarMarkdown,
  formatWbsAuditCsv,
  generateSCurvePvSchedule,
  getPresetById,
  normalizeEvt,
  normalizePvSchedule,
  normalizeWbsAccount,
  parseUsdToCents,
  parseWbsCsv,
  ratioBps,
  runEvmEngine,
} from "../src/index.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const CLI_PATH = path.join(REPO_ROOT, "bin", "cli.mjs");

const d = (dollars) => Math.round(dollars * 100);

function runCli(args, options = {}) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    cwd: options.cwd || REPO_ROOT,
    input: options.input,
    encoding: "utf8",
  });
}

function makeSimpleScenario(overrides = {}) {
  const accounts = [
    {
      id: "a1",
      wbsCode: "1.1",
      name: "Engineering",
      cam: "Patel",
      evt: "% Complete",
      bacCents: d(1_000_000),
      pvCents: d(600_000),
      evCents: d(500_000),
      acCents: d(625_000),
      bottomUpEtcCents: d(600_000),
    },
  ];
  const config = {
    programName: "Test Program",
    contractNumber: "T-001",
    contractorName: "Test Corp",
    reportingPeriod: "P6",
    programManager: "Test PM",
    contractType: "FPIF",
    negotiatedContractCostCents: d(1_200_000),
    authorizedUnpricedWorkCents: 0,
    managementReserveCents: d(150_000),
    undistributedBudgetCents: d(50_000),
    targetFeeCents: d(120_000),
    ceilingPriceCents: d(1_440_000),
    buyerShareBps: 7000,
    otbAddedCents: 0,
    selectedEacMethod: "cpi",
    plannedDurationMonths: 10,
    actualTimeMonths: 6,
    pvScheduleCents: [
      0,
      d(100_000),
      d(200_000),
      d(300_000),
      d(400_000),
      d(500_000),
      d(600_000),
      d(700_000),
      d(800_000),
      d(900_000),
      d(1_000_000),
    ],
    varCvPctBps: 1000,
    varCvDollarCents: d(50_000),
    varSvPctBps: 1000,
    varSvDollarCents: d(50_000),
    varRequireBoth: true,
    ...overrides,
  };
  return { config, accounts };
}

describe("1. BigInt Integer-Cent Math & S-Curve Helpers", () => {
  it("1. Exact BigInt rounding eliminates floating-point drift on $500M contracts", () => {
    assert.equal(divRoundBigInt(100n, 3n), 33);
    assert.equal(divRoundBigInt(200n, 3n), 67);
    assert.equal(divRoundBigInt(-200n, 3n), -67);
    assert.equal(divRoundBigInt(5n, 2n), 3);
    assert.equal(divRoundBigInt(-5n, 2n), -3);
    assert.equal(divRoundBigInt(100n, 0n), 0);
    assert.equal(divRoundBigInt(50_000_000_000n * 10000n, 7000n), 71428571429);
  });

  it("2. ratioBps computes exact x10000 basis points and guards zero denominator", () => {
    assert.equal(ratioBps(500_000, 625_000), 8000);
    assert.equal(ratioBps(500_000, 600_000), 8333);
    assert.equal(ratioBps(-125_000, 500_000), -2500);
    assert.equal(ratioBps(100, 0), 0);
  });

  it("3. parseUsdToCents parses currency strings, numbers, negatives, and blanks safely", () => {
    assert.equal(parseUsdToCents("$1,250,000.50"), 125_000_050);
    assert.equal(parseUsdToCents(900000), 90_000_000);
    assert.equal(parseUsdToCents("-$45,000"), -4_500_000);
    assert.equal(parseUsdToCents(""), 0);
    assert.equal(parseUsdToCents("not-a-number"), 0);
  });

  it("4. generateSCurvePvSchedule produces strictly monotonic cubic S-curve hitting exact PMB", () => {
    const curve = generateSCurvePvSchedule(d(9_000_000), 24);
    assert.equal(curve.length, 25);
    assert.equal(curve[0], 0);
    assert.equal(curve[24], d(9_000_000));
    assert.equal(curve[12], d(4_500_000)); // symmetric midpoint at u = 0.5
    for (let i = 1; i < curve.length; i++) {
      assert.ok(curve[i] >= curve[i - 1], `Month ${i} must be monotonic`);
    }
  });

  it("5. normalizePvSchedule scales proportionally to new PMB and handles mismatched length", () => {
    const linear = [0, d(250_000), d(500_000), d(750_000), d(1_000_000)];
    const scaled = normalizePvSchedule(linear, d(2_000_000), 4);
    assert.deepEqual(scaled, [0, d(500_000), d(1_000_000), d(1_500_000), d(2_000_000)]);

    const regenerated = normalizePvSchedule([0, d(100)], d(1_000_000), 6);
    assert.equal(regenerated.length, 7);
    assert.equal(regenerated[6], d(1_000_000));
  });
});

describe("2. ANSI/EIA-748 Baseline Hierarchy, Variances & LOE Check", () => {
  it("6. Reconciles CBB = PMB + MR + UB against NCC + AUW with $0.00 variance", () => {
    const { config, accounts } = makeSimpleScenario();
    const res = runEvmEngine(config, accounts);
    assert.equal(res.pmbCents, d(1_000_000));
    assert.equal(res.mrCents, d(150_000));
    assert.equal(res.ubCents, d(50_000));
    assert.equal(res.cbbComputedCents, d(1_200_000));
    assert.equal(res.cbbContractCents, d(1_200_000));
    assert.equal(res.cbbReconciliationDiffCents, 0);
  });

  it("7. Detects non-zero CBB reconciliation variance when AUW or MR drifts", () => {
    const { config, accounts } = makeSimpleScenario({
      authorizedUnpricedWorkCents: d(100_000),
    });
    const res = runEvmEngine(config, accounts);
    assert.equal(res.cbbContractCents, d(1_300_000));
    assert.equal(res.cbbReconciliationDiffCents, -d(100_000));
  });

  it("8. Computes exact CV, SV, CV%, SV%, CPI, SPI, CR, and progress percentages", () => {
    const { config, accounts } = makeSimpleScenario();
    const res = runEvmEngine(config, accounts);
    assert.equal(res.cvCents, -d(125_000));
    assert.equal(res.svCents, -d(100_000));
    assert.equal(res.cvPctBps, -2500);
    assert.equal(res.svPctBps, -1667);
    assert.equal(res.cpiBps, 8000);
    assert.equal(res.spiBps, 8333);
    assert.equal(res.crBps, 6666);
    assert.equal(res.pctCompleteBps, 5000);
    assert.equal(res.pctSpentBps, 6250);
    assert.equal(res.pctScheduledBps, 6000);
  });

  it("9. Flags DCMA LOE distortion warning when LOE exceeds 15% of PMB", () => {
    const { config, accounts } = makeSimpleScenario();
    accounts.push({
      id: "loe_big",
      wbsCode: "1.2",
      name: "Oversized PM LOE",
      cam: "PM",
      evt: "LOE",
      bacCents: d(300_000), // 300K / 1.3M = 23.08% > 15%
      pvCents: d(150_000),
      evCents: d(150_000),
      acCents: d(150_000),
      bottomUpEtcCents: d(150_000),
    });
    const res = runEvmEngine(config, accounts);
    assert.equal(res.loeBacCents, d(300_000));
    assert.equal(res.loeShareBps, 2308);
    assert.equal(res.loeWarning, true);
  });

  it("10. Passes DCMA LOE distortion check at exactly 15.00% boundary", () => {
    const { config, accounts } = makeSimpleScenario();
    accounts[0].bacCents = d(850_000);
    accounts.push({
      id: "loe_exact",
      wbsCode: "1.2",
      name: "Exact 15% LOE",
      cam: "PM",
      evt: "LOE",
      bacCents: d(150_000),
      pvCents: d(75_000),
      evCents: d(75_000),
      acCents: d(75_000),
      bottomUpEtcCents: d(75_000),
    });
    const res = runEvmEngine(config, accounts);
    assert.equal(res.loeShareBps, 1500);
    assert.equal(res.loeWarning, false);
  });
});

describe("3. Four Statutory EAC Formulas & TCPI / DCMA Red-Flag Gate", () => {
  it("11. Computes Formula #1 EAC_CPI = BAC / CPI, ETC, VAC & TCPI_EAC exactly", () => {
    const { config, accounts } = makeSimpleScenario();
    const res = runEvmEngine(config, accounts);
    assert.equal(res.eacFormulas.cpi.eacCents, d(1_250_000));
    assert.equal(res.eacFormulas.cpi.etcCents, d(625_000));
    assert.equal(res.eacFormulas.cpi.vacCents, -d(250_000));
    assert.equal(res.eacFormulas.cpi.tcpiEacBps, 8000);
  });

  it("12. Computes Formula #2 EAC_Composite = AC + (BAC - EV) / (CPI * SPI) via exact BigInt", () => {
    const { config, accounts } = makeSimpleScenario();
    const res = runEvmEngine(config, accounts);
    assert.equal(res.eacFormulas.composite.eacCents, d(1_375_000));
    assert.equal(res.eacFormulas.composite.etcCents, d(750_000));
    assert.equal(res.eacFormulas.composite.vacCents, -d(375_000));
  });

  it("13. Computes Formula #3 EAC_Atypical = AC + (BAC - EV) exactly", () => {
    const { config, accounts } = makeSimpleScenario();
    const res = runEvmEngine(config, accounts);
    assert.equal(res.eacFormulas.atypical.eacCents, d(1_125_000));
    assert.equal(res.eacFormulas.atypical.etcCents, d(500_000));
    assert.equal(res.eacFormulas.atypical.vacCents, -d(125_000));
    assert.equal(res.eacFormulas.atypical.tcpiEacBps, 10000);
  });

  it("14. Computes Formula #4 EAC_BottomUp = AC + Sum(WBS ETC) & defaults null ETC to BAC - EV", () => {
    const { config, accounts } = makeSimpleScenario();
    const res = runEvmEngine(config, accounts);
    assert.equal(res.eacFormulas.bottom_up.eacCents, d(1_225_000));
    assert.equal(res.eacFormulas.bottom_up.etcCents, d(600_000));
    assert.equal(res.eacFormulas.bottom_up.vacCents, -d(225_000));

    accounts[0].bottomUpEtcCents = null;
    const resFallback = runEvmEngine(config, accounts);
    assert.equal(resFallback.eacFormulas.bottom_up.etcCents, d(500_000));
    assert.equal(resFallback.eacFormulas.bottom_up.eacCents, d(1_125_000));
  });

  it("15. Triggers DCMA >1.10 and TCPI-CPI >0.10 Red-Flag Alert accurately", () => {
    const { config, accounts } = makeSimpleScenario();
    const res = runEvmEngine(config, accounts);
    assert.equal(res.tcpiBacBps, 13333);
    assert.equal(res.tcpiBacExhausted, false);
    assert.equal(res.tcpiCpiSpreadBps, 5333);
    assert.equal(res.dcmaRedFlagAlert, true);
    assert.equal(res.overallStatus, "RED FLAG");
    assert.match(res.dcmaAlertReason, /UNACHIEVABLE RECOVERY RED FLAG/);
  });

  it("16. Triggers DCMA +0.10 spread red flag even when TCPI_BAC <= 1.10", () => {
    // BAC = 1M, EV = 200K, AC = 250K -> CPI = 0.8000, TCPI_BAC = 800K / 750K = 1.0667 (<= 1.10), spread = +0.2667 (> 0.10)
    const { config, accounts } = makeSimpleScenario();
    accounts[0].evCents = d(200_000);
    accounts[0].acCents = d(250_000);
    const res = runEvmEngine(config, accounts);
    assert.equal(res.cpiBps, 8000);
    assert.equal(res.tcpiBacBps, 10667);
    assert.equal(res.tcpiCpiSpreadBps, 2667);
    assert.equal(res.dcmaRedFlagAlert, true);
    assert.match(res.dcmaAlertReason, /SPREAD RED FLAG/);
  });

  it("17. Handles exhausted BAC (AC >= BAC with work remaining) safely without division by zero", () => {
    const { config, accounts } = makeSimpleScenario();
    accounts[0].acCents = d(1_050_000);
    const res = runEvmEngine(config, accounts);
    assert.equal(res.tcpiBacExhausted, true);
    assert.equal(res.tcpiBacBps, 999999);
    assert.equal(res.dcmaRedFlagAlert, true);
    assert.match(res.dcmaAlertReason, /BAC EXHAUSTED/);
    assert.match(formatIndexFromBps(res.tcpiBacBps, res.tcpiBacExhausted), /Unachievable/);
  });

  it("18. Does NOT fire DCMA Red Flag on healthy CPI > 1.00 or 100% complete program", () => {
    const preset = getPresetById("enterprise_erp_cloud");
    const res = runEvmEngine(preset.config, preset.accounts);
    assert.ok(res.cpiBps > 10000);
    assert.ok(res.tcpiBacBps < 10000);
    assert.equal(res.dcmaRedFlagAlert, false);

    // 100% earned work even if over budget -> no remaining work, TCPI = 0
    const complete = computeTcpi(d(1_000_000), d(1_000_000), d(1_000_000), d(1_100_000));
    assert.deepEqual(complete, { bps: 0, exhausted: false });
  });

  it("19. computeFourEacs handles EV = 0 gracefully without division by zero", () => {
    const eacs = computeFourEacs(d(1_000_000), d(100_000), 0, d(50_000), d(1_000_000));
    assert.equal(eacs.eacCpiCents, d(1_050_000));
    assert.equal(eacs.eacCompositeCents, d(1_050_000));
    assert.equal(eacs.eacAtypicalCents, d(1_050_000));
    assert.equal(eacs.eacBottomUpCents, d(1_050_000));
  });
});

describe("4. Walt Lipke Earned Schedule (ES, SV(t), SPI(t), IEAC(t), TSPI)", () => {
  it("20. Computes exact ES, SV(t), SPI(t), IEAC(t), slip & TSPI on linear PV curve", () => {
    const { config, accounts } = makeSimpleScenario();
    const res = runEvmEngine(config, accounts);
    assert.equal(res.earnedSchedule.esHundredths, 500); // 5.00 mo
    assert.equal(res.earnedSchedule.svtHundredths, -100); // -1.00 mo
    assert.equal(res.earnedSchedule.spitBps, 8333);
    assert.equal(res.earnedSchedule.ieactHundredths, 1200); // 12.00 mo
    assert.equal(res.earnedSchedule.forecastSlipHundredths, 200); // +2.00 mo
    // TSPI_PD = (10 - 5) / (10 - 6) = 5 / 4 = 1.2500
    assert.equal(res.earnedSchedule.tspiBps, 12500);
    assert.equal(res.earnedSchedule.tspiExhausted, false);
    assert.equal(res.earnedSchedule.scheduleStatus, "BEHIND SCHEDULE");
  });

  it("21. Interpolates fractional Earned Schedule (ES) & TSPI accurately between PV months", () => {
    const pvCurve = [0, d(100_000), d(300_000), d(600_000), d(1_000_000)];
    const es = computeEarnedSchedule(d(450_000), d(600_000), d(1_000_000), 4, 3, pvCurve);
    assert.equal(es.esHundredths, 250); // 2.50 mo
    assert.equal(es.svtHundredths, -50); // -0.50 mo
    assert.equal(es.spitBps, 8333);
    assert.equal(es.tspiBps, 15000); // (4 - 2.5) / (4 - 3) = 1.5000
  });

  it("22. Flags Traditional SPI Convergence Flaw & exhausted TSPI when AT > PD with remaining work", () => {
    const pvCurve = generateSCurvePvSchedule(d(1_000_000), 10);
    const es = computeEarnedSchedule(d(950_000), d(1_000_000), d(1_000_000), 10, 12, pvCurve);
    assert.equal(es.traditionalSpiBps, 9500);
    assert.ok(es.spitBps < 8000);
    assert.equal(es.convergenceDistortionFlag, true);
    assert.equal(es.tspiExhausted, true);
    assert.equal(es.tspiBps, 999999);
  });

  it("23. Reports ON TRACK and TSPI = 0 when EV reaches 100% of PMB", () => {
    const pvCurve = generateSCurvePvSchedule(d(1_000_000), 10);
    const es = computeEarnedSchedule(d(1_000_000), d(1_000_000), d(1_000_000), 10, 10, pvCurve);
    assert.equal(es.esHundredths, 1000);
    assert.equal(es.svtHundredths, 0);
    assert.equal(es.spitBps, 10000);
    assert.equal(es.tspiBps, 0);
    assert.equal(es.tspiExhausted, false);
    assert.equal(es.scheduleStatus, "ON TRACK");
  });
});

describe("5. VAR Threshold Triggers & FPIF PTA / OTB Simulator", () => {
  it("24. Evaluates VAR Threshold Triggers in both AND and OR logic modes", () => {
    const { config, accounts } = makeSimpleScenario({
      varCvPctBps: 1000,
      varCvDollarCents: d(200_000), // |CV| = $125K (< $200K), |CV%| = 25% (>= 10%)
      varSvPctBps: 2000,
      varSvDollarCents: d(200_000),
      varRequireBoth: true,
    });
    const resAnd = runEvmEngine(config, accounts);
    assert.equal(resAnd.varBreaches.length, 0);

    const resOr = runEvmEngine({ ...config, varRequireBoth: false }, accounts);
    assert.equal(resOr.varBreaches.length, 1);
    assert.equal(resOr.varBreaches[0].varCvBreach, true);
  });

  it("25. Calculates exact FPIF Point of Total Assumption (PTA) for 70/30 share ratio", () => {
    const preset = getPresetById("fpif_redflag_watchlist");
    const res = runEvmEngine(preset.config, preset.accounts);
    assert.equal(res.fpif.applicable, true);
    assert.equal(res.fpif.targetPriceCents, d(13_200_000));
    assert.equal(res.fpif.ptaCents, 1371428571); // $13,714,285.71 exact to the cent!
    assert.equal(res.fpif.exceedsPtaAtEac, true);
    assert.equal(res.fpif.projectedFinalPriceCents, d(14_400_000));
  });

  it("26. Verifies FPIF Final Price equals Ceiling Price exactly at EAC = PTA", () => {
    const preset = getPresetById("fpif_redflag_watchlist");
    const fpif = computeFpifPta(preset.config, d(12_000_000), d(8_000_000), 1371428571);
    assert.equal(fpif.projectedFinalPriceCents, d(14_400_000));
    assert.equal(fpif.projectedSellerProfitCents, d(14_400_000) - 1371428571);
    assert.equal(fpif.exceedsPtaAtEac, false);
  });

  it("27. Simulates FFP, CPFF, and CPIF contract pricing accurately alongside OTB/TAB", () => {
    const preset = getPresetById("fpif_redflag_watchlist");
    const resFpif = runEvmEngine(preset.config, preset.accounts);
    assert.equal(resFpif.fpif.otbAddedCents, d(1_800_000));
    assert.equal(resFpif.fpif.tabCents, resFpif.cbbComputedCents + d(1_800_000));

    const ffp = computeFpifPta({ ...preset.config, contractType: "FFP" }, d(12_000_000), d(8_000_000), d(13_000_000));
    assert.equal(ffp.applicable, false);
    assert.equal(ffp.projectedFinalPriceCents, d(13_200_000));
    assert.equal(ffp.projectedSellerProfitCents, d(200_000));

    const cpff = computeFpifPta({ ...preset.config, contractType: "CPFF" }, d(12_000_000), d(8_000_000), d(13_000_000));
    assert.equal(cpff.projectedFinalPriceCents, d(14_200_000));
    assert.equal(cpff.projectedSellerProfitCents, d(1_200_000));
  });
});

describe("6. CSV WBS Importer, Normalization & Presets", () => {
  it("28. Parses SAMPLE_WBS_CSV cleanly with zero warnings", () => {
    const { accounts, warnings } = parseWbsCsv(SAMPLE_WBS_CSV);
    assert.deepEqual(warnings, []);
    assert.equal(accounts.length, 5);
    assert.equal(accounts[0].wbsCode, "1.1");
    assert.equal(accounts[0].bacCents, d(1_200_000));
    assert.equal(accounts[1].bottomUpEtcCents, d(1_040_000));
    assert.equal(accounts[4].evt, "LOE");
  });

  it("29. Parses quoted CSV values with commas, dollar signs, and missing optional ETC", () => {
    const csv = `WBS,Title,Owner,Method,BAC,BCWS,BCWP,ACWP\n"2.1","Alloy Piping, Unit 4","B. Nguyen","50-50","$1,500,000","$900,000","$850,000","$920,000"`;
    const { accounts, warnings } = parseWbsCsv(csv);
    assert.deepEqual(warnings, []);
    assert.equal(accounts.length, 1);
    assert.equal(accounts[0].name, "Alloy Piping, Unit 4");
    assert.equal(accounts[0].evt, "50/50");
    assert.equal(accounts[0].bacCents, d(1_500_000));
    assert.equal(accounts[0].bottomUpEtcCents, null);
  });

  it("30. Warns cleanly on header-only or malformed short CSV rows", () => {
    const empty = parseWbsCsv("WBS,Name,CAM,EVT,BAC,PV,EV,AC");
    assert.equal(empty.accounts.length, 0);
    assert.ok(empty.warnings.length > 0);

    const shortRow = parseWbsCsv("WBS,Name,CAM,EVT,BAC,PV,EV,AC\n1.1,ShortRow,Only3");
    assert.equal(shortRow.accounts.length, 0);
    assert.ok(shortRow.warnings.some((w) => w.includes("Skipped row 2")));
  });

  it("31. normalizeEvt & normalizeWbsAccount accept dollar or cents fields cleanly", () => {
    assert.equal(normalizeEvt("Level of Effort"), "LOE");
    assert.equal(normalizeEvt("0-100"), "0/100");
    assert.equal(normalizeEvt("Apportioned Effort"), "Apportioned");
    assert.equal(normalizeEvt("other"), "% Complete");

    const acc = normalizeWbsAccount({
      wbs: "9.1",
      title: "Radar Array",
      owner: "K. Lee",
      method: "0/100",
      bac: 500000,
      pv: 300000,
      ev: 250000,
      ac: 275000,
      etc: 260000,
    });
    assert.equal(acc.wbsCode, "9.1");
    assert.equal(acc.bacCents, d(500_000));
    assert.equal(acc.bottomUpEtcCents, d(260_000));
  });

  it("32. Validates all 4 built-in Program Presets run cleanly with exact $0.00 CBB tie-out", () => {
    assert.equal(PROGRAM_PRESETS.length, 4);
    for (const preset of PROGRAM_PRESETS) {
      assert.ok(findPreset(preset.alias));
      assert.ok(findPreset(preset.id));
      const res = runEvmEngine(preset.config, preset.accounts);
      assert.ok(res.pmbCents > 0);
      assert.equal(res.cbbReconciliationDiffCents, 0);
      assert.ok(Number.isFinite(res.cpiBps));
      assert.ok(Number.isFinite(res.spiBps));
      assert.ok(Number.isFinite(res.earnedSchedule.spitBps));
      assert.ok(Number.isFinite(res.earnedSchedule.tspiBps));
    }
  });

  it("33. DoD Aerospace IPMDAR preset reconciles to $10M CBB with 2 VAR breaches", () => {
    const preset = getPresetById("dod");
    const res = runEvmEngine(preset.config, preset.accounts);
    assert.equal(res.cbbComputedCents, d(10_000_000));
    assert.equal(res.pmbCents, d(9_000_000));
    assert.equal(res.mrCents, d(800_000));
    assert.equal(res.ubCents, d(200_000));
    assert.equal(res.varBreaches.length, 2);
    assert.equal(res.loeWarning, false);
  });

  it("34. FPIF Red-Flag Watchlist preset triggers TCPI > 1.15, DCMA Red Flag & >=3 VARs", () => {
    const preset = getPresetById("fpif");
    const res = runEvmEngine(preset.config, preset.accounts);
    assert.ok(res.tcpiBacBps > 11500);
    assert.equal(res.dcmaRedFlagAlert, true);
    assert.ok(res.varBreaches.length >= 3);
    assert.equal(res.fpif.exceedsPtaAtEac, true);
  });
});

describe("7. Deterministic Formatters (Markdown, CSV & Primitives)", () => {
  it("35. Formats USD, exact cents, indices, percentages, and months deterministically", () => {
    assert.equal(formatUsdFromCents(-12500000, true), "-$125,000");
    assert.equal(formatUsdFromCents(12500000, true), "+$125,000");
    assert.equal(formatUsdExactFromCents(1371428571), "$13,714,285.71");
    assert.equal(formatUsdExactFromCents(-18640777, true), "-$186,407.77");
    assert.equal(formatIndexFromBps(9250), "0.93");
    assert.equal(formatIndex4FromBps(9164), "0.9164");
    assert.equal(formatPctFromBps(-1250, true), "-12.5%");
    assert.equal(formatMonthsFromHundredths(245, true), "+2.45 mo");
  });

  it("36. Markdown formatters emit all required ANSI/EIA-748 sections & disclaimer", () => {
    const preset = getPresetById("fpif");
    const res = runEvmEngine(preset.config, preset.accounts);
    const full = formatFullReportMarkdown(preset.config, res);
    assert.match(full, /ANSI\/EIA-748 & DoD IPMDAR Earned Value Audit/);
    assert.match(full, /Non-DCMA \/ Non-Contracting-Officer Disclaimer/);
    assert.match(full, /https:\/\/evm\.hanzilla\.co/);
    assert.match(formatEacMarkdown(preset.config, res), /TCPI_BAC/);
    assert.match(formatEarnedScheduleMarkdown(preset.config, res), /TSPI_PD/);
    assert.match(formatVarMarkdown(preset.config, res), /Variance Analysis Report/);
    assert.match(formatFpifMarkdown(preset.config, res), /\$13,714,285\.71/);
  });

  it("37. CSV formatters round-trip accounts cleanly and emit TOTAL PMB audit row", () => {
    const preset = getPresetById("dod");
    const res = runEvmEngine(preset.config, preset.accounts);
    const auditCsv = formatWbsAuditCsv(preset.config, res);
    const auditLines = auditCsv.split("\n");
    assert.equal(auditLines.length, preset.accounts.length + 2);
    assert.match(auditLines[0], /^WBS,Control Account,CAM,EVT,BAC/);
    assert.match(auditLines[auditLines.length - 1], /^TOTAL,/);

    const inputCsv = formatAccountsAsInputCsv(preset.accounts);
    const reparsed = parseWbsCsv(inputCsv);
    assert.equal(reparsed.accounts.length, preset.accounts.length);
    assert.equal(reparsed.accounts[0].bacCents, preset.accounts[0].bacCents);
  });
});

describe("8. CLI Subcommands, Flags, IO & Exit-Code-2 Guardrails", () => {
  it("38. --version prints 1.0.0 and exits 0", () => {
    const r = runCli(["--version"]);
    assert.equal(r.status, 0);
    assert.equal(r.stdout.trim(), "1.0.0");
  });

  it("39. --help and zero-arg invocation print usage help and exit 0", () => {
    const r1 = runCli(["--help"]);
    assert.equal(r1.status, 0);
    assert.match(r1.stdout, /evm-audit v1\.0\.0/);
    assert.match(r1.stdout, /--fail-on-tcpi-redflag/);
    assert.match(r1.stdout, /https:\/\/evm\.hanzilla\.co/);

    const r2 = runCli([]);
    assert.equal(r2.status, 0);
    assert.match(r2.stdout, /USAGE:/);
  });

  it("40. --demo runs DoD Aerospace IPMDAR full report cleanly", () => {
    const r = runCli(["--demo"]);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /Aegis-Next Avionics Modernization/);
    assert.match(r.stdout, /EXACT TIE \(\$0\.00 variance\)/);
  });

  it("41. report --preset dod --json returns exact structured JSON engine output", () => {
    const r = runCli(["report", "--preset", "dod", "--json"]);
    assert.equal(r.status, 0);
    const data = JSON.parse(r.stdout);
    assert.equal(data.pmbCents, d(9_000_000));
    assert.equal(data.cbbComputedCents, d(10_000_000));
    assert.equal(data.cbbReconciliationDiffCents, 0);
    assert.equal(data.varBreaches.length, 2);
  });

  it("42. eac subcommand outputs all 4 statutory EACs & TCPI red-flag status", () => {
    const r = runCli(["eac", "--preset", "fpif", "--json"]);
    assert.equal(r.status, 0);
    const data = JSON.parse(r.stdout);
    assert.equal(data.dcmaRedFlagAlert, true);
    assert.ok(data.eacFormulas.cpi.eacCents > d(13_000_000));
    assert.ok(data.eacFormulas.composite.eacCents > data.eacFormulas.cpi.eacCents);
    assert.equal(data.eacFormulas.atypical.eacCents, d(13_030_000));
    assert.equal(data.eacFormulas.bottom_up.eacCents, d(14_040_000));
  });

  it("43. es subcommand outputs Lipke Earned Schedule including TSPI", () => {
    const r = runCli(["es", "--preset", "epc", "--json"]);
    assert.equal(r.status, 0);
    const data = JSON.parse(r.stdout);
    assert.equal(data.earnedSchedule.plannedDurationMonths, 18);
    assert.equal(data.earnedSchedule.actualTimeMonths, 11);
    assert.ok(data.earnedSchedule.esHundredths > 0);
    assert.ok(data.earnedSchedule.tspiBps > 10000);
  });

  it("44. var subcommand lists active VAR breaches with root cause & CAP", () => {
    const r = runCli(["var", "--preset", "dod"]);
    assert.equal(r.status, 0);
    assert.match(r.stdout, /Active VAR Breaches:\*\* \*\*2\*\*/);
    assert.match(r.stdout, /Mission Avionics Software/);
  });

  it("45. fpif subcommand supports --otb override and computes exact PTA & TAB", () => {
    const r = runCli(["fpif", "--preset", "fpif", "--otb", "2500000", "--json"]);
    assert.equal(r.status, 0);
    const data = JSON.parse(r.stdout);
    assert.equal(data.fpif.ptaCents, 1371428571);
    assert.equal(data.fpif.otbAddedCents, d(2_500_000));
    assert.equal(data.fpif.tabCents, d(14_500_000));
  });

  it("46. presets subcommand lists all 4 scenarios in Markdown and JSON", () => {
    const rMd = runCli(["presets"]);
    assert.equal(rMd.status, 0);
    assert.match(rMd.stdout, /dod_aerospace_ipmdar/);
    assert.match(rMd.stdout, /fpif_redflag_watchlist/);

    const rJson = runCli(["presets", "--json"]);
    assert.equal(rJson.status, 0);
    const arr = JSON.parse(rJson.stdout);
    assert.equal(arr.length, 4);
  });

  it("47. sample subcommand emits valid JSON and CSV that pipe cleanly into --stdin / -i -", () => {
    const sampleJson = runCli(["sample", "erp"]);
    assert.equal(sampleJson.status, 0);
    const pipedJson = runCli(["report", "--stdin", "--json"], { input: sampleJson.stdout });
    assert.equal(pipedJson.status, 0);
    const parsed = JSON.parse(pipedJson.stdout);
    assert.equal(parsed.pmbCents, d(4_100_000));
    assert.equal(parsed.dcmaRedFlagAlert, false);

    const sampleCsv = runCli(["sample", "dod", "--csv"]);
    assert.equal(sampleCsv.status, 0);
    const pipedCsv = runCli(["report", "-i", "-", "--preset", "dod", "--json"], {
      input: sampleCsv.stdout,
    });
    assert.equal(pipedCsv.status, 0);
    const parsedCsv = JSON.parse(pipedCsv.stdout);
    assert.equal(parsedCsv.pmbCents, d(9_000_000));
    assert.equal(parsedCsv.cbbReconciliationDiffCents, 0);
  });

  it("48. Reads all 5 files in samples/ cleanly via -i and writes --csv to -o", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "evm-audit-test-"));
    try {
      const sampleFiles = [
        "samples/dod-aerospace-ipmdar.json",
        "samples/epc-refinery-construction.json",
        "samples/enterprise-erp-cloud.json",
        "samples/fpif-redflag-watchlist.json",
        "samples/wbs-control-accounts.csv",
      ];
      for (const rel of sampleFiles) {
        const res = runCli(["report", "-i", rel, "--json"]);
        assert.equal(res.status, 0, `Failed on ${rel}: ${res.stderr}`);
        const parsed = JSON.parse(res.stdout);
        assert.ok(parsed.pmbCents > 0);
        assert.equal(parsed.cbbReconciliationDiffCents, 0);
      }

      const outCsvPath = path.join(tmpDir, "audit.csv");
      const csvRun = runCli([
        "report",
        "-i",
        "samples/wbs-control-accounts.csv",
        "--csv",
        "-o",
        outCsvPath,
      ]);
      assert.equal(csvRun.status, 0);
      const written = fs.readFileSync(outCsvPath, "utf8");
      assert.match(written, /Performance Measurement Baseline \(PMB\)/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("49. Guardrail --fail-on-tcpi-redflag exits 2 on fpif red-flag and exits 0 on healthy erp", () => {
    const failRun = runCli(["eac", "--preset", "fpif", "--fail-on-tcpi-redflag"]);
    assert.equal(failRun.status, 2);

    const passRun = runCli(["eac", "--preset", "erp", "--fail-on-tcpi-redflag"]);
    assert.equal(passRun.status, 0);
  });

  it("50. Guardrail --fail-on-var-breach exits 2 on dod (2 VARs) and exits 0 when thresholds raised", () => {
    const failRun = runCli(["var", "--preset", "dod", "--fail-on-var-breach"]);
    assert.equal(failRun.status, 2);

    const passRun = runCli([
      "var",
      "--preset",
      "dod",
      "--var-cv-pct",
      "50",
      "--var-sv-pct",
      "50",
      "--var-and",
      "--fail-on-var-breach",
    ]);
    assert.equal(passRun.status, 0);
  });

  it("51. Guardrail --fail-on-loe-distortion exits 2 when LOE > 15% and exits 0 when LOE <= 15%", () => {
    const highLoeCsv = [
      "WBS,Name,CAM,EVT,BAC,PV,EV,AC,ETC",
      "1.1,Engineering,R. Patel,% Complete,700000,350000,350000,350000,350000",
      "1.2,Oversized PMO LOE,E. Vance,LOE,300000,150000,150000,150000,150000",
    ].join("\n");

    const failRun = runCli(["report", "--stdin", "--fail-on-loe-distortion"], {
      input: highLoeCsv,
    });
    assert.equal(failRun.status, 2);

    const passRun = runCli(["report", "--preset", "dod", "--fail-on-loe-distortion"]);
    assert.equal(passRun.status, 0);
  });

  it("52. Supports --eac-method, --contract-type, --pd, --at, and --buyer-share overrides", () => {
    const r = runCli([
      "report",
      "--preset",
      "dod",
      "--eac-method",
      "bottom_up",
      "--contract-type",
      "FPIF",
      "--buyer-share",
      "75",
      "--pd",
      "20",
      "--at",
      "12",
      "--json",
    ]);
    assert.equal(r.status, 0);
    const data = JSON.parse(r.stdout);
    assert.equal(data.activeEac.key, "bottom_up");
    assert.equal(data.fpif.applicable, true);
    assert.equal(data.fpif.buyerShareBps, 7500);
    assert.equal(data.earnedSchedule.plannedDurationMonths, 20);
    assert.equal(data.earnedSchedule.actualTimeMonths, 12);
  });

  it("53. Exits 1 with clear error messages on invalid presets, missing files, or invalid flags", () => {
    const badPreset = runCli(["report", "--preset", "nonexistent"]);
    assert.equal(badPreset.status, 1);
    assert.match(badPreset.stderr, /Unknown preset/);

    const missingFile = runCli(["report", "-i", "samples/does-not-exist.json"]);
    assert.equal(missingFile.status, 1);
    assert.match(missingFile.stderr, /Input file not found/);

    const badEac = runCli(["eac", "--preset", "dod", "--eac-method", "magic"]);
    assert.equal(badEac.status, 1);
    assert.match(badEac.stderr, /Invalid --eac-method/);
  });

  it("54. Accepts JSON array of WBS accounts directly with dollar convenience keys", () => {
    const payload = JSON.stringify([
      {
        wbs: "1.1",
        name: "Flight Control",
        cam: "S. Lin",
        evt: "% Complete",
        bac: 1000000,
        pv: 500000,
        ev: 520000,
        ac: 500000,
        etc: 480000,
      },
    ]);
    const r = runCli(["report", "--stdin", "--json"], { input: payload });
    assert.equal(r.status, 0);
    const data = JSON.parse(r.stdout);
    assert.equal(data.pmbCents, d(1_000_000));
    assert.equal(data.cpiBps, 10400);
    assert.equal(data.spiBps, 10400);
    assert.equal(data.overallStatus, "GREEN");
  });
});
