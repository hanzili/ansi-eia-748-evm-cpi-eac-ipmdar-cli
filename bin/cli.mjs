#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {
  generateSCurvePvSchedule,
  normalizeWbsAccount,
  parseUsdToCents,
  parseWbsCsv,
  runEvmEngine,
} from "../src/engine.mjs";
import {
  PROGRAM_PRESETS,
  SAMPLE_WBS_CSV,
  findPreset,
  getPresetById,
} from "../src/presets.mjs";
import {
  formatAccountsAsInputCsv,
  formatEacMarkdown,
  formatEarnedScheduleMarkdown,
  formatFpifMarkdown,
  formatFullReportMarkdown,
  formatVarMarkdown,
  formatWbsAuditCsv,
} from "../src/formatters.mjs";

const VERSION = "1.0.0";

function printHelp() {
  console.log(`evm-audit v${VERSION}
Zero-dependency, 100% offline Node.js CLI & ESM library for ANSI/EIA-748 Earned
Value Management (EVM) & DoD IPMDAR (DI-MGMT-81861C): exact BigInt integer-cent
WBS Control Account ledger (BAC, PV/BCWS, EV/BCWP, AC/ACWP, CV, SV, CPI, SPI,
CR, CBB = PMB + MR + UB = NCC + AUW tie-out, DCMA <15% LOE distortion check),
all 4 statutory EAC formulas (CPI, Composite, Atypical, Bottom-Up), TCPI_BAC /
TCPI_EAC & DCMA >1.10 / +0.10 unachievable recovery red-flag gate, Walt Lipke
Earned Schedule (ES, SV(t), SPI(t), IEAC(t), slip, TSPI), VAR threshold triggers,
FPIF Point of Total Assumption (PTA) + OTB/TAB simulator, and CSV WBS importer.

USAGE:
  evm-audit --demo [options]
  evm-audit [report|eac|es|var|fpif] --preset <dod|epc|erp|fpif> [options]
  evm-audit [report|eac|es|var|fpif] -i <file.json|csv|-> [options]
  evm-audit [report|eac|es|var|fpif] --stdin [options]
  evm-audit sample [preset] [--csv|--json] [-o <path>]
  evm-audit presets [--json]

SUBCOMMANDS:
  report                 Full ANSI/EIA-748 & IPMDAR executive audit (default)
  eac                    All 4 statutory EAC formulas, ETC, VAC, TCPI & DCMA red-flag gate
  es                     Walt Lipke Earned Schedule (ES, SV(t), SPI(t), IEAC(t), slip, TSPI)
  var                    Variance Analysis Report (VAR) threshold breaches & CAM narratives
  fpif                   FPIF Point of Total Assumption (PTA), seller profit & OTB/TAB simulator
  presets                List built-in defense, EPC, ERP & FPIF red-flag program presets
  sample [preset]        Emit synthetic preset fixture as JSON or CSV (--csv)

INPUT & OVERRIDE OPTIONS:
  --demo                             Run built-in DoD Aerospace IPMDAR Format 1 demo ($10M CBB)
  --preset <key>                     Select built-in synthetic program scenario:
                                       dod  (dod_aerospace_ipmdar)      — $10M CBB CPIF, 2 VAR breaches
                                       epc  (epc_refinery_construction) — $25M CBB FFP refinery expansion
                                       erp  (enterprise_erp_cloud)      — $4.5M CBB CPFF, healthy CPI >1.02
                                       fpif (fpif_redflag_watchlist)    — $12M FPIF PTA breach, TCPI >1.15
  -i, --input <file.json|csv|->      Load program JSON or WBS CSV file (or "-" for stdin)
  --stdin                            Read program JSON or WBS CSV directly from standard input
  --sample [preset]                  Emit sample preset JSON (or CSV with --csv) without running engine
  --eac-method <method>              Active EAC formula: cpi | composite | atypical | bottom_up
  --contract-type <type>             Override contract type: FPIF | CPIF | CPFF | FFP
  --ncc <usd>                        Override Negotiated Contract Cost (Target Cost) in USD
  --auw <usd>                        Override Authorized Unpriced Work (AUW) in USD
  --mr <usd>                         Override Management Reserve (MR) in USD
  --ub <usd>                         Override Undistributed Budget (UB) in USD
  --target-fee <usd>                 Override Target Fee / Profit in USD
  --ceiling <usd>                    Override FPIF Ceiling Price in USD
  --buyer-share <pct>                Override FPIF buyer overrun share % (e.g. 70 for 70/30)
  --otb <usd>                        Override Over-Target Baseline (OTB) added in USD
  --pd <months>                      Override Planned Duration (PD) in months (1-120)
  --at <months>                      Override Actual Time Elapsed (AT) in months
  --var-cv-pct <pct>                 Override VAR CV% threshold (e.g. 10 for 10%)
  --var-cv-usd <usd>                 Override VAR CV$ threshold in USD (e.g. 50000)
  --var-sv-pct <pct>                 Override VAR SV% threshold (e.g. 10 for 10%)
  --var-sv-usd <usd>                 Override VAR SV$ threshold in USD (e.g. 50000)
  --var-and / --var-or               Require BOTH (% AND $) vs EITHER (% OR $) to trigger VAR

OUTPUT OPTIONS:
  --json                             Output structured JSON engine result
  --csv                              Output WBS IPMDAR Format 1 audit CSV (or input CSV with sample)
  -o, --output <path>                Write output to file instead of stdout

CI GUARDRAILS (exit code 2 on trigger):
  --fail-on-tcpi-redflag             Exit 2 if DCMA TCPI red flag fires (TCPI_BAC >1.10, +0.10 spread, or BAC exhausted)
  --fail-on-var-breach               Exit 2 if one or more WBS Control Accounts breach VAR thresholds
  --fail-on-loe-distortion           Exit 2 if LOE share exceeds DCMA's 15% of PMB guideline

GENERAL OPTIONS:
  -h, --help                         Show help
  -v, --version                      Show version

EXAMPLES:
  evm-audit --demo
  evm-audit eac --preset fpif --json
  evm-audit es --preset epc
  evm-audit var --preset dod --fail-on-var-breach
  evm-audit fpif --preset fpif --otb 2500000
  evm-audit --preset fpif --fail-on-tcpi-redflag
  evm-audit sample dod --csv | evm-audit report -i - --preset dod --json
  evm-audit report -i samples/wbs-control-accounts.csv --csv -o out/ipmdar-wbs.csv

Companion Browser Workbench (100% local): https://evm.hanzilla.co
Offline B2B Finance Toolkit:              https://tools.hanzilla.co`);
}

function parseFlags(argv) {
  const flags = {};
  const positionals = [];
  const booleanKeys = new Set([
    "help",
    "version",
    "demo",
    "stdin",
    "json",
    "csv",
    "var-and",
    "var-or",
    "fail-on-tcpi-redflag",
    "fail-on-var-breach",
    "fail-on-loe-distortion",
  ]);

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "-h" || token === "--help") {
      flags.help = true;
    } else if (token === "-v" || token === "--version") {
      flags.version = true;
    } else if (token === "-o" || token === "--output") {
      flags.output = argv[++i];
    } else if (token === "-i" || token === "--input") {
      flags.input = argv[++i];
    } else if (token === "-") {
      positionals.push("-");
    } else if (token === "--sample") {
      const next = argv[i + 1];
      if (next && !next.startsWith("-")) {
        flags.sample = next;
        i += 1;
      } else {
        flags.sample = true;
      }
    } else if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        const rawVal = token.slice(eqIdx + 1);
        flags[key] = booleanKeys.has(key)
          ? ["true", "1", "yes"].includes(rawVal.toLowerCase())
          : rawVal;
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (booleanKeys.has(key)) {
          if (
            next !== undefined &&
            ["true", "false", "1", "0", "yes", "no"].includes(next.toLowerCase())
          ) {
            flags[key] = ["true", "1", "yes"].includes(next.toLowerCase());
            i += 1;
          } else {
            flags[key] = true;
          }
        } else if (next === undefined || (next.startsWith("-") && next !== "-")) {
          flags[key] = true;
        } else {
          flags[key] = next;
          i += 1;
        }
      }
    } else {
      positionals.push(token);
    }
  }

  return { flags, positionals };
}

function readTextSource(fileArg) {
  if (fileArg === "-") {
    return fs.readFileSync(0, "utf8");
  }
  const abs = path.resolve(process.cwd(), fileArg);
  if (!fs.existsSync(abs)) {
    throw new Error(`Input file not found: ${fileArg}`);
  }
  return fs.readFileSync(abs, "utf8");
}

function emitOutput(content, outputPath) {
  const normalized = content.endsWith("\n") ? content : `${content}\n`;
  if (outputPath) {
    const abs = path.resolve(process.cwd(), outputPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, normalized, "utf8");
    console.error(`Wrote output to ${abs}`);
    return abs;
  }
  process.stdout.write(normalized);
  return null;
}

function resolvePresetStrict(key) {
  const found = findPreset(key);
  if (!found) {
    const available = PROGRAM_PRESETS.map((p) => `${p.alias} (${p.id})`).join(", ");
    throw new Error(`Unknown preset "${key}". Available presets: ${available}.`);
  }
  return found;
}

function parsePctToBps(rawVal, flagName) {
  const num = Number(String(rawVal).replace(/[%\s]/g, ""));
  if (!Number.isFinite(num) || num < 0) {
    throw new Error(`Invalid ${flagName} "${rawVal}". Expected a non-negative percentage.`);
  }
  return Math.round(num * 100);
}

function loadEvmInput(inputPath, flags) {
  const hasExplicitPreset = Boolean(flags.preset);
  const preset = hasExplicitPreset
    ? resolvePresetStrict(flags.preset)
    : getPresetById("dod");
  let config = { ...preset.config };
  let accounts = preset.accounts.map((a) => ({ ...a }));
  let detectedFormat = `Preset (${preset.id})`;
  let importWarnings = [];

  if (inputPath) {
    const rawText = readTextSource(inputPath);
    const trimmed = rawText.trim();
    if (!trimmed) {
      throw new Error("Input payload is empty.");
    }
    const isJson =
      inputPath.toLowerCase().endsWith(".json") ||
      trimmed.startsWith("{") ||
      trimmed.startsWith("[");

    if (isJson) {
      const parsed = JSON.parse(trimmed);
      detectedFormat = "JSON ANSI/EIA-748 Program";
      if (Array.isArray(parsed)) {
        accounts = parsed.map((a, i) => normalizeWbsAccount(a, i));
        const sumBac = accounts.reduce((s, a) => s + a.bacCents, 0);
        if (!hasExplicitPreset) {
          config.negotiatedContractCostCents = sumBac;
          config.authorizedUnpricedWorkCents = 0;
          config.managementReserveCents = 0;
          config.undistributedBudgetCents = 0;
          config.pvScheduleCents = generateSCurvePvSchedule(
            sumBac,
            config.plannedDurationMonths
          );
        }
      } else {
        if (parsed.config && typeof parsed.config === "object") {
          config = { ...config, ...parsed.config };
        }
        const rawAccounts = Array.isArray(parsed.accounts)
          ? parsed.accounts
          : Array.isArray(parsed.wbs)
          ? parsed.wbs
          : null;
        if (!rawAccounts || rawAccounts.length === 0) {
          throw new Error(
            "JSON input must contain a non-empty `accounts` (or `wbs`) array."
          );
        }
        accounts = rawAccounts.map((a, i) => normalizeWbsAccount(a, i));
      }
    } else {
      const parsed = parseWbsCsv(rawText);
      importWarnings = parsed.warnings;
      if (parsed.accounts.length === 0) {
        throw new Error(
          `No valid WBS Control Account rows parsed from CSV input: ${inputPath}`
        );
      }
      accounts = parsed.accounts;
      detectedFormat = "CSV WBS Control Account Ledger";
      const sumBac = accounts.reduce((s, a) => s + a.bacCents, 0);
      if (!hasExplicitPreset) {
        config.programName =
          inputPath === "-" ? "STDIN WBS Program" : path.basename(inputPath);
        config.negotiatedContractCostCents = sumBac;
        config.authorizedUnpricedWorkCents = 0;
        config.managementReserveCents = 0;
        config.undistributedBudgetCents = 0;
        config.pvScheduleCents = generateSCurvePvSchedule(
          sumBac,
          config.plannedDurationMonths
        );
      }
    }
  }

  // Apply CLI configuration overrides
  if (flags["eac-method"] !== undefined) {
    const m = String(flags["eac-method"]).trim().toLowerCase();
    if (!["cpi", "composite", "atypical", "bottom_up"].includes(m)) {
      throw new Error(
        `Invalid --eac-method "${flags["eac-method"]}". Expected cpi, composite, atypical, or bottom_up.`
      );
    }
    config.selectedEacMethod = m;
  }

  if (flags["contract-type"] !== undefined) {
    const ct = String(flags["contract-type"]).trim().toUpperCase();
    if (!["FPIF", "CPIF", "CPFF", "FFP"].includes(ct)) {
      throw new Error(
        `Invalid --contract-type "${flags["contract-type"]}". Expected FPIF, CPIF, CPFF, or FFP.`
      );
    }
    config.contractType = ct;
  }

  if (flags.ncc !== undefined) config.negotiatedContractCostCents = parseUsdToCents(flags.ncc);
  if (flags.auw !== undefined) config.authorizedUnpricedWorkCents = parseUsdToCents(flags.auw);
  if (flags.mr !== undefined) config.managementReserveCents = parseUsdToCents(flags.mr);
  if (flags.ub !== undefined) config.undistributedBudgetCents = parseUsdToCents(flags.ub);
  if (flags["target-fee"] !== undefined) config.targetFeeCents = parseUsdToCents(flags["target-fee"]);
  if (flags.ceiling !== undefined) config.ceilingPriceCents = parseUsdToCents(flags.ceiling);
  if (flags["buyer-share"] !== undefined) {
    const pct = Number(String(flags["buyer-share"]).replace(/[%\s]/g, ""));
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) {
      throw new Error(`Invalid --buyer-share "${flags["buyer-share"]}". Expected 1-99 (percentage).`);
    }
    config.buyerShareBps = Math.round(pct * 100);
  }
  if (flags.otb !== undefined) config.otbAddedCents = parseUsdToCents(flags.otb);

  if (flags.pd !== undefined) {
    const pd = Number(flags.pd);
    if (!Number.isFinite(pd) || pd < 1 || pd > 120) {
      throw new Error(`Invalid --pd "${flags.pd}". Expected 1-120 months.`);
    }
    config.plannedDurationMonths = Math.round(pd);
    const sumBac = accounts.reduce((s, a) => s + a.bacCents, 0);
    config.pvScheduleCents = generateSCurvePvSchedule(sumBac, config.plannedDurationMonths);
  }

  if (flags.at !== undefined) {
    const at = Number(flags.at);
    if (!Number.isFinite(at) || at < 1) {
      throw new Error(`Invalid --at "${flags.at}". Expected >= 1 month.`);
    }
    config.actualTimeMonths = Math.round(at);
  }

  if (flags["var-cv-pct"] !== undefined) {
    config.varCvPctBps = parsePctToBps(flags["var-cv-pct"], "--var-cv-pct");
  }
  if (flags["var-cv-usd"] !== undefined) {
    config.varCvDollarCents = parseUsdToCents(flags["var-cv-usd"]);
  }
  if (flags["var-sv-pct"] !== undefined) {
    config.varSvPctBps = parsePctToBps(flags["var-sv-pct"], "--var-sv-pct");
  }
  if (flags["var-sv-usd"] !== undefined) {
    config.varSvDollarCents = parseUsdToCents(flags["var-sv-usd"]);
  }
  if (flags["var-and"]) config.varRequireBoth = true;
  if (flags["var-or"]) config.varRequireBoth = false;

  return { config, accounts, detectedFormat, importWarnings };
}

function applyGuardrails(result, flags) {
  let exitCode = 0;
  if (flags["fail-on-tcpi-redflag"] && result.dcmaRedFlagAlert) {
    exitCode = 2;
  }
  if (flags["fail-on-var-breach"] && result.varBreaches.length > 0) {
    exitCode = 2;
  }
  if (flags["fail-on-loe-distortion"] && result.loeWarning) {
    exitCode = 2;
  }
  if (exitCode !== 0) {
    process.exitCode = exitCode;
  }
}

function handleRunCommand(mode, args, flags) {
  const inputPath = flags.stdin ? "-" : flags.input || args[0] || null;
  if (!inputPath && !flags.demo && !flags.preset && mode === "default") {
    printHelp();
    return;
  }

  const effectiveFlags = { ...flags };
  if (!inputPath && !effectiveFlags.preset) {
    effectiveFlags.preset = mode === "fpif" ? "fpif" : "dod";
  }

  const { config, accounts, detectedFormat, importWarnings } = loadEvmInput(
    inputPath,
    effectiveFlags
  );
  const result = runEvmEngine(config, accounts);

  if (effectiveFlags.json) {
    let payload;
    if (mode === "eac") {
      payload = {
        detectedFormat,
        programName: config.programName,
        contractNumber: config.contractNumber,
        pmbCents: result.pmbCents,
        totalPvCents: result.totalPvCents,
        totalEvCents: result.totalEvCents,
        totalAcCents: result.totalAcCents,
        cpiBps: result.cpiBps,
        spiBps: result.spiBps,
        crBps: result.crBps,
        eacFormulas: result.eacFormulas,
        activeEac: result.activeEac,
        tcpiBacBps: result.tcpiBacBps,
        tcpiBacExhausted: result.tcpiBacExhausted,
        tcpiCpiSpreadBps: result.tcpiCpiSpreadBps,
        dcmaRedFlagAlert: result.dcmaRedFlagAlert,
        dcmaAlertReason: result.dcmaAlertReason,
      };
    } else if (mode === "es") {
      payload = {
        detectedFormat,
        programName: config.programName,
        contractNumber: config.contractNumber,
        pmbCents: result.pmbCents,
        totalEvCents: result.totalEvCents,
        earnedSchedule: result.earnedSchedule,
      };
    } else if (mode === "var") {
      payload = {
        detectedFormat,
        programName: config.programName,
        contractNumber: config.contractNumber,
        thresholds: {
          varCvPctBps: config.varCvPctBps,
          varCvDollarCents: config.varCvDollarCents,
          varSvPctBps: config.varSvPctBps,
          varSvDollarCents: config.varSvDollarCents,
          varRequireBoth: config.varRequireBoth,
        },
        breachCount: result.varBreaches.length,
        varBreaches: result.varBreaches,
      };
    } else if (mode === "fpif") {
      payload = {
        detectedFormat,
        programName: config.programName,
        contractNumber: config.contractNumber,
        contractType: config.contractType,
        activeEac: result.activeEac,
        cbbComputedCents: result.cbbComputedCents,
        fpif: result.fpif,
      };
    } else {
      payload = {
        detectedFormat,
        importWarnings,
        config,
        ...result,
      };
    }
    emitOutput(JSON.stringify(payload, null, 2), effectiveFlags.output);
  } else if (effectiveFlags.csv) {
    emitOutput(formatWbsAuditCsv(config, result), effectiveFlags.output);
  } else if (mode === "eac") {
    emitOutput(formatEacMarkdown(config, result), effectiveFlags.output);
  } else if (mode === "es") {
    emitOutput(formatEarnedScheduleMarkdown(config, result), effectiveFlags.output);
  } else if (mode === "var") {
    emitOutput(formatVarMarkdown(config, result), effectiveFlags.output);
  } else if (mode === "fpif") {
    emitOutput(formatFpifMarkdown(config, result), effectiveFlags.output);
  } else {
    emitOutput(formatFullReportMarkdown(config, result), effectiveFlags.output);
  }

  applyGuardrails(result, effectiveFlags);
}

function handleSample(args, flags) {
  const rawKey =
    (typeof flags.sample === "string" ? flags.sample : null) ||
    args[0] ||
    flags.preset ||
    null;

  if (!rawKey && flags.csv) {
    emitOutput(SAMPLE_WBS_CSV, flags.output);
    return;
  }

  const preset = resolvePresetStrict(rawKey || "dod");
  if (flags.csv) {
    emitOutput(formatAccountsAsInputCsv(preset.accounts), flags.output);
    return;
  }
  emitOutput(
    JSON.stringify(
      {
        preset: preset.alias,
        id: preset.id,
        name: preset.name,
        badge: preset.badge,
        description: preset.description,
        config: preset.config,
        accounts: preset.accounts,
      },
      null,
      2
    ),
    flags.output
  );
}

function handlePresets(flags) {
  if (flags.json) {
    emitOutput(
      JSON.stringify(
        PROGRAM_PRESETS.map((p) => ({
          alias: p.alias,
          id: p.id,
          shortLabel: p.shortLabel,
          badge: p.badge,
          contractType: p.config.contractType,
          programName: p.config.programName,
          contractNumber: p.config.contractNumber,
          description: p.description,
        })),
        null,
        2
      ),
      flags.output
    );
  } else {
    const lines = PROGRAM_PRESETS.map(
      (p) =>
        `- \`${p.alias}\` (\`${p.id}\`): **${p.shortLabel}** [${p.badge}] — ${p.description}`
    );
    emitOutput(lines.join("\n"), flags.output);
  }
}

function main() {
  const { flags, positionals } = parseFlags(process.argv.slice(2));

  if (flags.version) {
    console.log(VERSION);
    return;
  }
  if (flags.help || (positionals.length === 0 && Object.keys(flags).length === 0)) {
    printHelp();
    return;
  }
  if (flags.sample) {
    handleSample(positionals, flags);
    return;
  }

  const cmd = positionals[0];
  if (cmd === "sample") {
    handleSample(positionals.slice(1), flags);
  } else if (cmd === "presets") {
    handlePresets(flags);
  } else if (cmd === "report") {
    handleRunCommand("report", positionals.slice(1), flags);
  } else if (cmd === "eac") {
    handleRunCommand("eac", positionals.slice(1), flags);
  } else if (cmd === "es") {
    handleRunCommand("es", positionals.slice(1), flags);
  } else if (cmd === "var") {
    handleRunCommand("var", positionals.slice(1), flags);
  } else if (cmd === "fpif") {
    handleRunCommand("fpif", positionals.slice(1), flags);
  } else {
    handleRunCommand("default", positionals, flags);
  }
}

try {
  main();
} catch (err) {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
}
