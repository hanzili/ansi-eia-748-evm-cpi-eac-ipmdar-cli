# ansi-eia-748-evm-cpi-eac-ipmdar-cli

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/Node.js-%3E%3D18-339933.svg)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-0-brightgreen.svg)](package.json)
[![Tests: 54 Passing](https://img.shields.io/badge/Tests-54%20passing-brightgreen.svg)](test/engine.test.mjs)

A zero-dependency, 100% offline Node.js CLI & ESM library (`evm-audit`) for defense/aerospace program controllers, GovCon CAMs, EPC project controls leads, and PMO engineers running **ANSI/EIA-748-D Earned Value Management (EVM)** and **DoD IPMDAR (`DI-MGMT-81861C`)** surveillance math — with **zero WBS labor rates, subcontractor actuals, Management Reserve logs, or FPIF overrun forecasts ever leaving your machine**:

1. **Deterministic BigInt Integer-Cent Arithmetic (Zero Floating-Point Drift):** All currency values run in exact integer cents with half-away-from-zero `BigInt` division (`divRoundBigInt`) and `x10000` basis-point ratios (`ratioBps`), eliminating IEEE-754 precision drift on multi-hundred-million-dollar DoD/EPC contracts.
2. **ANSI/EIA-748 WBS Control Account Ledger & CBB Reconciliation:** Rolls up `BAC`, `PV (BCWS)`, `EV (BCWP)`, `AC (ACWP)`, `CV`, `SV`, `CV%`, `SV%`, `CPI`, `SPI`, and Critical Ratio (`CR = CPI × SPI`), reconciles **Contract Budget Base (`CBB = PMB + MR + UB`)** against **`NCC + AUW`** to exact `$0.00` variance (strictly segregating Management Reserve from `PMB`), and enforces the **DCMA `< 15%` Level of Effort (`LOE`) distortion check**.
3. **All 4 Statutory EAC Formulas & DCMA `> 1.10` / `+0.10` TCPI Red-Flag Gate:** Computes **`EAC_CPI = BAC / CPI`**, **`EAC_Composite = AC + (BAC − EV) / (CPI × SPI)`**, **`EAC_Atypical = AC + (BAC − EV)`**, and **`EAC_BottomUp = AC + Σ(WBS ETC)`** alongside `ETC`, `VAC`, `TCPI_BAC`, and `TCPI_EAC`, firing an unachievable recovery red flag whenever `TCPI_BAC > 1.10`, `TCPI_BAC − CPI > 0.10`, or `BAC` is exhausted (`AC >= BAC` with remaining work).
4. **Walt Lipke Earned Schedule (`ES`, `SV(t)`, `SPI(t)`, `IEAC(t)`, `TSPI`):** Interpolates cumulative time-phased `PV` S-curves in exact integer hundredths of a month to compute Earned Schedule (`ES`), time-based variance `SV(t) = ES − AT`, `SPI(t) = ES / AT`, independent completion forecast `IEAC(t) = PD / SPI(t)`, forecast slip months, To-Complete Schedule Performance Index (`TSPI_PD = (PD − ES) / (PD − AT)`), and flags late-stage traditional dollar `SPI` convergence distortion.
5. **VAR Threshold Triggers, FPIF Point of Total Assumption (`PTA`) & OTB/TAB Simulator:** Evaluates Control Account `VAR` breaches in `AND` (`% AND $`) or `OR` (`% OR $`) modes with severity tagging (`CRITICAL`, `VAR REQUIRED`, `WATCH`, `GREEN`), computes exact **FPIF Point of Total Assumption (`PTA = Target Cost + (Ceiling − Target Price) / Buyer Share`)**, ceiling-capped seller profit, Over-Target Baseline (`OTB`) Total Allocated Budget (`TAB = CBB + OTB`), and imports standard WBS CSV ledgers offline.

> **Prefer an interactive, 100% browser-local ANSI/EIA-748 Earned Value Management & IPMDAR workbook (zero contract data uploaded to any server)?**
> Use **[EarnedValueSheet (`https://evm.hanzilla.co`)](https://evm.hanzilla.co)** · Explore the full offline B2B finance toolkit at **[tools.hanzilla.co (`https://tools.hanzilla.co`)](https://tools.hanzilla.co)**.

## Quick Start

Requires Node.js `>= 18.0.0` (zero runtime dependencies — no `npm install` needed).

```bash
# 1. Run built-in DoD Aerospace IPMDAR Format 1 demo ($10M CBB, CPIF, 2 VAR breaches)
node bin/cli.mjs --demo

# 2. Focused subcommands: 4 statutory EACs + TCPI gate, Lipke Earned Schedule, VAR register, FPIF PTA
node bin/cli.mjs eac --preset fpif
node bin/cli.mjs es --preset epc
node bin/cli.mjs var --preset dod
node bin/cli.mjs fpif --preset fpif --otb 2500000

# 3. Structured JSON & IPMDAR Format 1 WBS audit CSV exports
node bin/cli.mjs report --preset dod --json
node bin/cli.mjs report -i samples/wbs-control-accounts.csv --csv -o out/ipmdar-wbs.csv

# 4. Generate synthetic JSON or CSV fixtures and pipe directly into --stdin or -i -
node bin/cli.mjs sample dod --csv | node bin/cli.mjs report -i - --preset dod --json
node bin/cli.mjs sample erp | node bin/cli.mjs report --stdin --json

# 5. CI exit-code-2 surveillance guardrails
node bin/cli.mjs eac --preset fpif --fail-on-tcpi-redflag
node bin/cli.mjs var --preset dod --fail-on-var-breach
node bin/cli.mjs report -i samples/wbs-control-accounts.csv --fail-on-loe-distortion

# 6. List built-in program scenarios or inspect CLI help/version
node bin/cli.mjs presets
node bin/cli.mjs --help
node bin/cli.mjs --version
```

## Verified Example Outputs

### 1. Four Statutory EACs & DCMA TCPI Red-Flag Gate (`evm-audit eac --preset fpif`)

```markdown
# Four Statutory EAC Formulas & DCMA TCPI Gate — Autonomous Maritime Unmanned Surface Vessel (USV-7)

- **Contract #:** `FA8650-26-C-9041` (FPIF) | **PMB (BAC):** $11,600,000.00 | **EV:** $7,210,000.00 | **AC:** $8,640,000.00
- **CPI:** **0.8345** | **SPI:** **0.8335** | **CR:** **0.6956**

| Statutory EAC Method | Formula | EAC | ETC (Remaining) | VAC (BAC − EAC) | TCPI_EAC | Active |
| --- | --- | ---: | ---: | ---: | ---: | :---: |
| **1. Typical / CPI Method** | `EAC = BAC / CPI` | **$13,900,693.48** | $5,260,693.48 | -$2,300,693.48 | 0.8345 | **ACTIVE** |
| **2. Composite (CPI × SPI) Method** | `EAC = AC + (BAC - EV) / (CPI × SPI)` | **$14,951,372.90** | $6,311,372.90 | -$3,351,372.90 | 0.6956 |  |
| **3. Atypical (One-Time Variance)** | `EAC = AC + (BAC - EV)` | **$13,030,000.00** | $4,390,000.00 | -$1,430,000.00 | 1.0000 |  |
| **4. Bottom-Up CAM Re-Estimate** | `EAC = AC + Σ(WBS Control Account ETC)` | **$14,040,000.00** | $5,400,000.00 | -$2,440,000.00 | 0.8130 |  |

- **TCPI_BAC (to hit original PMB/BAC):** **1.4831** | **Cumulative CPI:** **0.8345** | **TCPI − CPI Spread:** **0.6486**
- **DCMA Recovery Surveillance Gate (>1.10 / +0.10 rule):** **RED FLAG** — DCMA UNACHIEVABLE RECOVERY RED FLAG: TCPI_BAC (1.48) exceeds 1.10 AND requires a +0.65 CPI jump above cumulative CPI (0.83), exceeding DoD's empirical 0.10 recovery ceiling.
```

### 2. Walt Lipke Earned Schedule & TSPI (`evm-audit es --preset epc`)

```markdown
# Walt Lipke Earned Schedule (ES) Analysis — Gulf Coast Hydrotreater Unit 4 Expansion (EPC-2026)

- **Contract #:** `EPC-GC-2026-088` | **Reporting Period:** Month 11 Cut-Off (Nov 2026) | **PMB:** $23,000,000.00 | **EV:** $14,460,000.00

| Walt Lipke Earned Schedule Metric | Formula / Basis | Value |
| --- | --- | ---: |
| Planned Duration (PD) | Baseline S-curve duration | 18.00 mo |
| Actual Time Elapsed (AT) | Current reporting period | 11.00 mo |
| **Earned Schedule (ES)** | Interpolated month where PV(t) = EV | **10.56 mo** |
| **Time Schedule Variance SV(t)** | `ES − AT` | **-0.44 mo** |
| **Time Schedule Performance Index SPI(t)** | `ES / AT` | **0.9600** |
| Traditional Dollar SPI | `EV / PV` | 0.9257 |
| **Independent Completion Forecast IEAC(t)** | `PD / SPI(t)` | **18.75 mo** |
| **Forecast Schedule Slip** | `IEAC(t) − PD` | **+0.75 mo** |
| **To-Complete Schedule Index (TSPI_PD)** | `(PD − ES) / (PD − AT)` | **1.0629** |
| **Schedule Health Status** | Threshold evaluation | **SLIP WATCH** |
```

### 3. FPIF Point of Total Assumption (`PTA`) & OTB/TAB (`evm-audit fpif --preset fpif`)

```markdown
| FPIF / Contract Pricing & OTB Parameter | Basis / Formula | Value (USD) |
| --- | --- | ---: |
| Target Cost (NCC) / Target Fee / Target Price | $12.0M + $1.2M | $13,200,000.00 |
| Ceiling Price / Overrun Share Ratio | 70.0% Buyer / 30.0% Seller | $14,400,000.00 |
| **Point of Total Assumption (PTA)** | `Target Cost + (Ceiling − Target Price) / Buyer Share` | **$13,714,285.71** |
| Active EAC (`cpi`) | Selected program EAC forecast | $13,900,693.48 |
| **Distance to PTA (from EAC)** | `PTA − EAC` | **-$186,407.77 (EXCEEDS PTA)** |
| Projected Final Contract Price | Capped at Ceiling Price | $14,400,000.00 |
| Projected Seller Profit / (Loss) | `Final Price − Active EAC` | **+$499,306.52** |
| **Total Allocated Budget (TAB)** | `CBB ($12.0M) + OTB ($1.8M)` | **$13,800,000.00** |
```

## Included Sample Fixtures (`samples/`)

| Sample File | Format | Scenario & ANSI/EIA-748 Rules Exercised |
| --- | :---: | --- |
| [`samples/dod-aerospace-ipmdar.json`](samples/dod-aerospace-ipmdar.json) | JSON | DoD Aerospace IPMDAR Format 1 (`$10.0M` CBB = `$9.0M` PMB + `$800K` MR + `$200K` UB, `CPI 0.9306`, `SPI 0.9282`, 2 VAR breaches on WBS `1.2` & `1.3`, `12.8%` LOE pass) |
| [`samples/epc-refinery-construction.json`](samples/epc-refinery-construction.json) | JSON | Commercial EPC Refinery Turnaround (`$25.0M` CBB = `$23.0M` PMB + `$2.0M` MR, `FFP`, Composite EAC active, piping schedule slip & Lipke `SPI(t) 0.9600`) |
| [`samples/enterprise-erp-cloud.json`](samples/enterprise-erp-cloud.json) | JSON | Enterprise ERP / Cloud PMO (`$4.5M` CBB = `$4.1M` PMB + `$400K` MR, `CPFF`, healthy `CPI > 1.02`, zero DCMA red flag, Bottom-Up CAM EAC active) |
| [`samples/fpif-redflag-watchlist.json`](samples/fpif-redflag-watchlist.json) | JSON | FPIF Red-Flag Watchlist (`$12.0M` Target Cost, `70/30` share, `$14.4M` Ceiling → exact `$13,714,285.71` PTA, `TCPI_BAC 1.4831`, EAC breaches PTA, `$1.8M` OTB → `$13.8M` TAB) |
| [`samples/wbs-control-accounts.csv`](samples/wbs-control-accounts.csv) | CSV | Standard 5-account WBS Control Account CSV (`WBS,Name,CAM,EVT,BAC,PV,EV,AC,ETC`) exercising `% Complete`, `50/50`, `0/100`, and `LOE` |

## Programmatic ESM Library API

```js
import {
  computeEarnedSchedule,
  computeFpifPta,
  getPresetById,
  parseWbsCsv,
  runEvmEngine,
} from "ansi-eia-748-evm-cpi-eac-ipmdar-cli";

const preset = getPresetById("fpif");
const result = runEvmEngine(preset.config, preset.accounts);

console.log(result.cbbReconciliationDiffCents); // 0 ($0.00 exact tie-out)
console.log(result.cpiBps, result.spiBps); // 8345, 8335
console.log(result.eacFormulas.cpi.eacCents); // 1390069348 ($13,900,693.48)
console.log(result.tcpiBacBps, result.dcmaRedFlagAlert); // 14831, true
console.log(result.fpif.ptaCents, result.fpif.exceedsPtaAtEac); // 1371428571 ($13,714,285.71), true
console.log(result.earnedSchedule.esHundredths, result.earnedSchedule.tspiBps);

const { accounts } = parseWbsCsv("WBS,Name,CAM,EVT,BAC,PV,EV,AC,ETC\n1.1,Eng,Patel,% Complete,1000000,600000,500000,625000,600000");
console.log(accounts[0].bacCents); // 100000000
```

## CI / Automated Program Controls Guardrails

Guardrail flags exit with status code **`2`** when triggered (while runtime/input errors exit **`1`** and clean surveillance checks exit **`0`**):

- `--fail-on-tcpi-redflag` — Exits `2` if `dcmaRedFlagAlert` fires (`TCPI_BAC > 1.10`, `TCPI_BAC − CPI > 0.10`, or `AC >= BAC` with remaining scope).
- `--fail-on-var-breach` — Exits `2` if one or more WBS Control Accounts breach contract `VAR` thresholds (`CV`/`SV` `%` and/or `$`).
- `--fail-on-loe-distortion` — Exits `2` if Level of Effort (`LOE`) accounts exceed DCMA's `15.0%` share of `PMB` guideline.

## Testing

```bash
npm test
# Runs 54 zero-dependency unit & CLI tests across 8 suites via `node --test`
```

## Disclaimer & License

> **Non-DCMA / Non-Contracting-Officer Disclaimer:** This open-source CLI and ESM library is an offline educational and preparation utility for `ANSI/EIA-748-D` Earned Value Management (`EVM`), DoD `IPMDAR` (`DI-MGMT-81861C`) working papers, `CPI`/`SPI`/`EAC`/`TCPI` surveillance checks, Walt Lipke Earned Schedule (`ES` / `TSPI`), and `FPIF` Point of Total Assumption (`PTA`) / `OTB` simulations. It is **not** affiliated with or endorsed by the Defense Contract Management Agency (**DCMA**), the Department of Defense (**DoD**), or any federal agency, and does **not** constitute EVMS compliance certification, `FAR`/`DFARS` legal counsel, CPA attestation, or federal Contracting Officer (`PCO`/`ACO`) advice. Always verify contract-specific `VAR` thresholds, Undistributed Budget (`UB`) timing rules, Over-Target Baseline (`OTB`) / Over-Target Schedule (`OTS`) Contracting Officer approval requirements, `FAR 52.232-20`/`-22` Limitation of Cost/Funds notices, and `CAS 401`/`402` cost accounting consistency with qualified GovCon compliance specialists before submitting official IPMDAR deliverables.

Licensed under the [MIT License](LICENSE). Built as the open-source CLI companion to **[EarnedValueSheet (`https://evm.hanzilla.co`)](https://evm.hanzilla.co)** and the offline B2B finance toolkit at **[tools.hanzilla.co (`https://tools.hanzilla.co`)](https://tools.hanzilla.co)**.
