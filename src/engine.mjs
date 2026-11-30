/**
 * ANSI/EIA-748 & DoD IPMDAR Earned Value Management (EVM) Engine
 * Exact 1:1 zero-dependency ESM port of EarnedValueSheet (https://evm.hanzilla.co)
 * Deterministic BigInt integer-cent arithmetic — zero IEEE-754 floating-point drift.
 */

/**
 * Exact BigInt division rounded to nearest integer (half away from zero).
 * Eliminates IEEE-754 floating-point drift on multi-hundred-million-dollar DoD/EPC contracts.
 */
export function divRoundBigInt(numerator, denominator) {
  if (denominator === 0n) return 0;
  const neg = (numerator < 0n) !== (denominator < 0n);
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;
  const quotient = (absNum + absDen / 2n) / absDen;
  return Number(neg ? -quotient : quotient);
}

/**
 * Compute ratio in x10000 basis points (10000 = 1.0000 or 100.00%).
 */
export function ratioBps(num, den) {
  if (den === 0) return 0;
  return divRoundBigInt(BigInt(Math.round(num)) * 10000n, BigInt(Math.round(den)));
}

/**
 * Parse a dollar string or number (e.g. "$1,250,000.50", "900000", 50000) into integer cents.
 */
export function parseUsdToCents(val) {
  if (typeof val === "number") {
    return Number.isFinite(val) ? Math.round(val * 100) : 0;
  }
  const cleaned = String(val ?? "").replace(/[$,\s]/g, "");
  if (!cleaned) return 0;
  const num = Number(cleaned);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100);
}

/**
 * Normalize an Earned Value Technique (EVT) string.
 */
export function normalizeEvt(val) {
  const v = String(val ?? "").trim().toLowerCase();
  if (v === "0/100" || v === "0-100") return "0/100";
  if (v === "50/50" || v === "50-50") return "50/50";
  if (v === "loe" || v.includes("level of effort")) return "LOE";
  if (v.includes("apport")) return "Apportioned";
  return "% Complete";
}

/**
 * Normalize a JSON WBS Control Account object (accepts exact *Cents or dollar convenience fields).
 */
export function normalizeWbsAccount(acc, index = 0) {
  const wbsCode = String(acc.wbsCode ?? acc.wbs ?? acc.code ?? `1.${index + 1}`);
  const bacCents =
    acc.bacCents !== undefined && acc.bacCents !== null
      ? Math.max(0, Math.round(Number(acc.bacCents)))
      : Math.max(0, parseUsdToCents(acc.bac ?? 0));
  const pvCents =
    acc.pvCents !== undefined && acc.pvCents !== null
      ? Math.max(0, Math.round(Number(acc.pvCents)))
      : Math.max(0, parseUsdToCents(acc.pv ?? acc.bcws ?? 0));
  const evCents =
    acc.evCents !== undefined && acc.evCents !== null
      ? Math.max(0, Math.round(Number(acc.evCents)))
      : Math.max(0, parseUsdToCents(acc.ev ?? acc.bcwp ?? 0));
  const acCents =
    acc.acCents !== undefined && acc.acCents !== null
      ? Math.max(0, Math.round(Number(acc.acCents)))
      : Math.max(0, parseUsdToCents(acc.ac ?? acc.acwp ?? 0));

  let bottomUpEtcCents = null;
  if (acc.bottomUpEtcCents !== undefined && acc.bottomUpEtcCents !== null) {
    bottomUpEtcCents = Math.max(0, Math.round(Number(acc.bottomUpEtcCents)));
  } else if (acc.etc !== undefined && acc.etc !== null && String(acc.etc).trim() !== "") {
    bottomUpEtcCents = Math.max(0, parseUsdToCents(acc.etc));
  }

  return {
    id: String(acc.id ?? `wbs_${index + 1}_${wbsCode.replace(/[^a-zA-Z0-9]/g, "")}`),
    wbsCode,
    name: String(acc.name ?? acc.title ?? `Control Account ${index + 1}`),
    cam: String(acc.cam ?? acc.owner ?? "Unassigned CAM"),
    evt: normalizeEvt(acc.evt ?? acc.method ?? "% Complete"),
    bacCents,
    pvCents,
    evCents,
    acCents,
    bottomUpEtcCents,
    ...(acc.rootCause ? { rootCause: String(acc.rootCause) } : {}),
    ...(acc.correctiveAction ? { correctiveAction: String(acc.correctiveAction) } : {}),
  };
}

/**
 * Generate a realistic monotonic cumulative S-curve PV schedule
 * (length = PD + 1, index 0 = 0, index PD = pmbCents).
 */
export function generateSCurvePvSchedule(pmbCents, plannedDurationMonths) {
  const pd = Math.max(1, Math.min(120, Math.round(plannedDurationMonths)));
  const total = Math.max(0, Math.round(pmbCents));
  const out = [0];
  if (total === 0) {
    for (let m = 1; m <= pd; m++) out.push(0);
    return out;
  }
  // Smooth cubic S-curve (3u^2 - 2u^3) with guaranteed monotonicity and exact terminal PMB
  for (let m = 1; m <= pd; m++) {
    if (m === pd) {
      out.push(total);
    } else {
      // Exact rational cubic in integer math: u = m/pd -> (3*m^2*pd - 2*m^3) / pd^3
      const mB = BigInt(m);
      const pdB = BigInt(pd);
      const num = BigInt(total) * (3n * mB * mB * pdB - 2n * mB * mB * mB);
      const den = pdB * pdB * pdB;
      const val = Math.max(out[m - 1], Math.min(total, divRoundBigInt(num, den)));
      out.push(val);
    }
  }
  return out;
}

/**
 * Scale an existing PV schedule proportionally to match a new PMB total while preserving shape & monotonicity.
 */
export function normalizePvSchedule(schedule, pmbCents, plannedDurationMonths) {
  const pd = Math.max(1, Math.min(120, Math.round(plannedDurationMonths)));
  const targetPmb = Math.max(0, Math.round(pmbCents));
  if (!schedule || schedule.length !== pd + 1) {
    return generateSCurvePvSchedule(targetPmb, pd);
  }
  const lastVal = schedule[pd] || 0;
  if (lastVal <= 0) {
    return generateSCurvePvSchedule(targetPmb, pd);
  }
  if (lastVal === targetPmb && schedule[0] === 0) {
    const clean = [0];
    for (let m = 1; m <= pd; m++) {
      clean.push(
        m === pd
          ? targetPmb
          : Math.max(clean[m - 1], Math.min(targetPmb, Math.round(schedule[m])))
      );
    }
    return clean;
  }
  const scaled = [0];
  for (let m = 1; m <= pd; m++) {
    if (m === pd) {
      scaled.push(targetPmb);
    } else {
      const v = divRoundBigInt(
        BigInt(Math.max(0, Math.round(schedule[m]))) * BigInt(targetPmb),
        BigInt(lastVal)
      );
      scaled.push(Math.max(scaled[m - 1], Math.min(targetPmb, v)));
    }
  }
  return scaled;
}

/**
 * Compute all 4 statutory EAC formulas using exact integer-cent BigInt arithmetic.
 */
export function computeFourEacs(
  bacCents,
  pvCents,
  evCents,
  acCents,
  bottomUpEtcCents
) {
  const bac = BigInt(Math.round(bacCents));
  const pv = BigInt(Math.round(pvCents));
  const ev = BigInt(Math.round(evCents));
  const ac = BigInt(Math.round(acCents));
  const remainingWork = bac > ev ? bac - ev : 0n;

  // 1. EAC_CPI = BAC / CPI = (BAC * AC) / EV
  const eacCpiCents =
    ev > 0n ? divRoundBigInt(bac * ac, ev) : Math.round(acCents + bacCents);

  // 2. EAC_Composite = AC + (BAC - EV) / (CPI * SPI) = AC + (BAC - EV) * AC * PV / (EV^2)
  const eacCompositeCents =
    ev > 0n && pv > 0n && ac > 0n
      ? Math.round(acCents) +
        divRoundBigInt(remainingWork * ac * pv, ev * ev)
      : eacCpiCents;

  // 3. EAC_Atypical = AC + (BAC - EV)
  const eacAtypicalCents = Math.round(acCents + Number(remainingWork));

  // 4. EAC_BottomUp = AC + Sum(WBS ETC)
  const eacBottomUpCents = Math.round(acCents + Math.max(0, bottomUpEtcCents));

  return {
    eacCpiCents,
    eacCompositeCents,
    eacAtypicalCents,
    eacBottomUpCents,
  };
}

/**
 * Compute To-Complete Performance Index (TCPI) against a target denominator (BAC or EAC).
 */
export function computeTcpi(bacCents, evCents, denomTargetCents, acCents) {
  const remainingWork = bacCents - evCents;
  if (remainingWork <= 0) {
    return { bps: 0, exhausted: false };
  }
  const remainingFunds = denomTargetCents - acCents;
  if (remainingFunds <= 0) {
    return { bps: 999999, exhausted: true };
  }
  return {
    bps: ratioBps(remainingWork, remainingFunds),
    exhausted: false,
  };
}

/**
 * Evaluate Walt Lipke's Earned Schedule (ES) Method in exact integer hundredths of a month,
 * including ES, SV(t), SPI(t), IEAC(t), forecast slip months, and TSPI_PD = (PD - ES) / (PD - AT).
 */
export function computeEarnedSchedule(
  totalEvCents,
  totalPvCents,
  pmbCents,
  plannedDurationMonths,
  actualTimeMonths,
  pvScheduleCents
) {
  const pd = Math.max(1, Math.round(plannedDurationMonths));
  const at = Math.max(1, Math.round(actualTimeMonths));
  const schedule = normalizePvSchedule(pvScheduleCents, pmbCents, pd);
  const traditionalSpiBps =
    totalPvCents > 0 ? ratioBps(totalEvCents, totalPvCents) : 10000;

  let esHundredths = 0;
  if (totalEvCents <= 0 || pmbCents <= 0) {
    esHundredths = 0;
  } else if (totalEvCents >= schedule[pd]) {
    esHundredths = pd * 100;
  } else {
    // Find largest integer month N (0 <= N < pd) where schedule[N] <= EV < schedule[N+1]
    let n = 0;
    for (let m = 0; m < pd; m++) {
      if (schedule[m] <= totalEvCents) {
        n = m;
      } else {
        break;
      }
    }
    const pvN = schedule[n];
    const pvNext = schedule[n + 1];
    const span = pvNext - pvN;
    const frac =
      span > 0
        ? divRoundBigInt(BigInt(totalEvCents - pvN) * 100n, BigInt(span))
        : 0;
    esHundredths = n * 100 + Math.min(100, Math.max(0, frac));
  }

  const atHundredths = at * 100;
  const pdHundredths = pd * 100;
  const svtHundredths = esHundredths - atHundredths;
  const spitBps =
    atHundredths > 0
      ? divRoundBigInt(BigInt(esHundredths) * 10000n, BigInt(atHundredths))
      : 10000;
  const ieactHundredths =
    spitBps > 0
      ? divRoundBigInt(BigInt(pdHundredths) * 10000n, BigInt(spitBps))
      : pdHundredths * 2;
  const forecastSlipHundredths = ieactHundredths - pdHundredths;

  // TSPI_PD = (PD - ES) / (PD - AT) for schedule recovery assessment (Lipke Earned Schedule)
  const tspiExhausted = atHundredths >= pdHundredths && esHundredths < pdHundredths;
  const tspiBps =
    esHundredths >= pdHundredths
      ? 0
      : tspiExhausted
      ? 999999
      : divRoundBigInt(
          BigInt(pdHundredths - esHundredths) * 10000n,
          BigInt(pdHundredths - atHundredths)
        );

  // Detect classic traditional SPI convergence flaw
  const latePhase = at * 100 >= pd * 65;
  const convergenceDistortionFlag =
    (latePhase && traditionalSpiBps - spitBps >= 300) ||
    (at > pd && totalEvCents < pmbCents);

  const scheduleStatus =
    spitBps < 9000 || forecastSlipHundredths >= 200
      ? "BEHIND SCHEDULE"
      : spitBps < 9700 || forecastSlipHundredths > 50
      ? "SLIP WATCH"
      : "ON TRACK";

  return {
    plannedDurationMonths: pd,
    actualTimeMonths: at,
    esHundredths,
    svtHundredths,
    spitBps,
    ieactHundredths,
    forecastSlipHundredths,
    tspiBps,
    tspiExhausted,
    traditionalSpiBps,
    convergenceDistortionFlag,
    scheduleStatus,
  };
}

/**
 * Compute FPIF Point of Total Assumption (PTA) & Over-Target Baseline (OTB) metrics.
 */
export function computeFpifPta(
  config,
  cbbComputedCents,
  totalAcCents,
  activeEacCents
) {
  const targetCostCents = Math.max(0, Math.round(config.negotiatedContractCostCents));
  const targetFeeCents = Math.max(0, Math.round(config.targetFeeCents));
  const targetPriceCents = targetCostCents + targetFeeCents;
  const ceilingPriceCents = Math.max(
    targetPriceCents,
    Math.round(config.ceilingPriceCents)
  );
  const buyerShareBps = Math.min(9900, Math.max(100, Math.round(config.buyerShareBps)));
  const sellerShareBps = 10000 - buyerShareBps;

  // PTA = Target Cost + (Ceiling Price - Target Price) / Buyer Share Ratio
  const ptaCents =
    targetCostCents +
    divRoundBigInt(
      BigInt(ceilingPriceCents - targetPriceCents) * 10000n,
      BigInt(buyerShareBps)
    );

  const distanceToPtaFromAcCents = ptaCents - totalAcCents;
  const distanceToPtaFromEacCents = ptaCents - activeEacCents;
  const exceedsPtaAtEac = activeEacCents > ptaCents;

  // Projected Contract Final Price under FPIF share ratio (capped at Ceiling Price)
  let projectedFinalPriceCents;
  if (config.contractType === "FPIF") {
    const costDelta = activeEacCents - targetCostCents;
    const rawPrice =
      targetPriceCents +
      divRoundBigInt(BigInt(costDelta) * BigInt(buyerShareBps), 10000n);
    projectedFinalPriceCents = Math.min(ceilingPriceCents, Math.max(0, rawPrice));
  } else if (config.contractType === "FFP") {
    projectedFinalPriceCents = targetPriceCents;
  } else {
    // CPIF / CPFF
    const costDelta = activeEacCents - targetCostCents;
    projectedFinalPriceCents =
      config.contractType === "CPFF"
        ? activeEacCents + targetFeeCents
        : activeEacCents +
          Math.max(
            0,
            targetFeeCents -
              divRoundBigInt(BigInt(costDelta) * BigInt(sellerShareBps), 10000n)
          );
  }
  const projectedSellerProfitCents = projectedFinalPriceCents - activeEacCents;

  const otbAddedCents = Math.max(0, Math.round(config.otbAddedCents));
  const tabCents = cbbComputedCents + otbAddedCents;
  const vacVsTabCents = tabCents - activeEacCents;

  return {
    applicable: config.contractType === "FPIF",
    targetCostCents,
    targetFeeCents,
    targetPriceCents,
    ceilingPriceCents,
    buyerShareBps,
    sellerShareBps,
    ptaCents,
    distanceToPtaFromAcCents,
    distanceToPtaFromEacCents,
    exceedsPtaAtEac,
    projectedFinalPriceCents,
    projectedSellerProfitCents,
    otbAddedCents,
    tabCents,
    vacVsTabCents,
  };
}

/**
 * Full ANSI/EIA-748 & DoD IPMDAR Earned Value Management Engine.
 * 100% deterministic integer-cent arithmetic — zero server upload.
 */
export function runEvmEngine(config, accounts) {
  let pmbCents = 0;
  let totalPvCents = 0;
  let totalEvCents = 0;
  let totalAcCents = 0;
  let totalBottomUpEtcCents = 0;
  let loeBacCents = 0;

  const wbsMetrics = accounts.map((acc) => {
    const bac = Math.max(0, Math.round(acc.bacCents));
    const pv = Math.max(0, Math.round(acc.pvCents));
    const ev = Math.max(0, Math.round(acc.evCents));
    const ac = Math.max(0, Math.round(acc.acCents));
    const resolvedEtc =
      acc.bottomUpEtcCents !== null && acc.bottomUpEtcCents !== undefined
        ? Math.max(0, Math.round(acc.bottomUpEtcCents))
        : Math.max(0, bac - ev);

    pmbCents += bac;
    totalPvCents += pv;
    totalEvCents += ev;
    totalAcCents += ac;
    totalBottomUpEtcCents += resolvedEtc;
    if (acc.evt === "LOE") {
      loeBacCents += bac;
    }

    const cvCents = ev - ac;
    const svCents = ev - pv;
    const cvPctBps = ev > 0 ? ratioBps(cvCents, ev) : 0;
    const svPctBps = pv > 0 ? ratioBps(svCents, pv) : 0;
    const cpiBps = ac > 0 ? ratioBps(ev, ac) : ev > 0 ? 10000 : 0;
    const spiBps = pv > 0 ? ratioBps(ev, pv) : ev > 0 ? 10000 : 0;
    const crBps = divRoundBigInt(BigInt(cpiBps) * BigInt(spiBps), 10000n);
    const pctCompleteBps = bac > 0 ? ratioBps(ev, bac) : 0;
    const pctSpentBps = bac > 0 ? ratioBps(ac, bac) : 0;
    const pctScheduledBps = bac > 0 ? ratioBps(pv, bac) : 0;

    const eacs = computeFourEacs(bac, pv, ev, ac, resolvedEtc);

    // VAR Threshold evaluation
    const cvPctBreach = Math.abs(cvPctBps) >= config.varCvPctBps;
    const cvDollarBreach = Math.abs(cvCents) >= config.varCvDollarCents;
    const svPctBreach = Math.abs(svPctBps) >= config.varSvPctBps;
    const svDollarBreach = Math.abs(svCents) >= config.varSvDollarCents;

    const varCvBreach = config.varRequireBoth
      ? cvPctBreach && cvDollarBreach
      : cvPctBreach || cvDollarBreach;
    const varSvBreach = config.varRequireBoth
      ? svPctBreach && svDollarBreach
      : svPctBreach || svDollarBreach;
    const varTriggered = varCvBreach || varSvBreach;

    let severity = "GREEN";
    if (
      (varCvBreach && varSvBreach) ||
      (cpiBps > 0 && cpiBps < 8500) ||
      (spiBps > 0 && spiBps < 8500)
    ) {
      severity = "CRITICAL";
    } else if (varTriggered) {
      severity = "VAR REQUIRED";
    } else if (
      (cpiBps > 0 && cpiBps < 9500) ||
      (spiBps > 0 && spiBps < 9500)
    ) {
      severity = "WATCH";
    }

    return {
      account: acc,
      cvCents,
      svCents,
      cvPctBps,
      svPctBps,
      cpiBps,
      spiBps,
      crBps,
      pctCompleteBps,
      pctSpentBps,
      pctScheduledBps,
      ...eacs,
      resolvedBottomUpEtcCents: resolvedEtc,
      varCvBreach,
      varSvBreach,
      varTriggered,
      severity,
    };
  });

  // Contract Budget Base (CBB) = PMB + MR + UB vs NCC + AUW
  const mrCents = Math.max(0, Math.round(config.managementReserveCents));
  const ubCents = Math.max(0, Math.round(config.undistributedBudgetCents));
  const cbbComputedCents = pmbCents + mrCents + ubCents;
  const cbbContractCents =
    Math.max(0, Math.round(config.negotiatedContractCostCents)) +
    Math.max(0, Math.round(config.authorizedUnpricedWorkCents));
  const cbbReconciliationDiffCents = cbbComputedCents - cbbContractCents;

  // Contract-level Variances & Indices
  const cvCents = totalEvCents - totalAcCents;
  const svCents = totalEvCents - totalPvCents;
  const cvPctBps = totalEvCents > 0 ? ratioBps(cvCents, totalEvCents) : 0;
  const svPctBps = totalPvCents > 0 ? ratioBps(svCents, totalPvCents) : 0;
  const cpiBps =
    totalAcCents > 0 ? ratioBps(totalEvCents, totalAcCents) : 10000;
  const spiBps =
    totalPvCents > 0 ? ratioBps(totalEvCents, totalPvCents) : 10000;
  const crBps = divRoundBigInt(BigInt(cpiBps) * BigInt(spiBps), 10000n);
  const pctCompleteBps = pmbCents > 0 ? ratioBps(totalEvCents, pmbCents) : 0;
  const pctSpentBps = pmbCents > 0 ? ratioBps(totalAcCents, pmbCents) : 0;
  const pctScheduledBps = pmbCents > 0 ? ratioBps(totalPvCents, pmbCents) : 0;

  // LOE Distortion Check (DCMA guideline recommends LOE <= 15% of PMB)
  const loeShareBps = pmbCents > 0 ? ratioBps(loeBacCents, pmbCents) : 0;
  const loeWarning = loeShareBps > 1500;

  // All 4 Statutory Contract-Level EAC Formulas
  const totalEacs = computeFourEacs(
    pmbCents,
    totalPvCents,
    totalEvCents,
    totalAcCents,
    totalBottomUpEtcCents
  );

  const buildEacResult = (key, label, formulaText, bestFor, eacCents) => {
    const etcCents = Math.max(0, eacCents - totalAcCents);
    const vacCents = pmbCents - eacCents;
    const tcpiEac = computeTcpi(pmbCents, totalEvCents, eacCents, totalAcCents);
    return {
      key,
      label,
      formulaText,
      bestFor,
      eacCents,
      etcCents,
      vacCents,
      tcpiEacBps: tcpiEac.bps,
      tcpiEacExhausted: tcpiEac.exhausted,
    };
  };

  const eacFormulas = {
    cpi: buildEacResult(
      "cpi",
      "1. Typical / CPI Method",
      "EAC = BAC / CPI",
      "Best baseline forecast when cumulative cost efficiency (CPI) is expected to persist through completion (DoD/DCMA IEAC Floor).",
      totalEacs.eacCpiCents
    ),
    composite: buildEacResult(
      "composite",
      "2. Composite (CPI × SPI) Method",
      "EAC = AC + (BAC - EV) / (CPI × SPI)",
      "Pessimistic/realistic upper-bound DoD IEAC when schedule slippage is driving additional indirect burn and overtime.",
      totalEacs.eacCompositeCents
    ),
    atypical: buildEacResult(
      "atypical",
      "3. Atypical (One-Time Variance)",
      "EAC = AC + (BAC - EV)",
      "Only valid when past cost variances were strictly one-time anomalies (e.g., single vendor scrap event) and remaining work will run at CPI = 1.00.",
      totalEacs.eacAtypicalCents
    ),
    bottom_up: buildEacResult(
      "bottom_up",
      "4. Bottom-Up CAM Re-Estimate",
      "EAC = AC + Σ(WBS Control Account ETC)",
      "Required for formal IPMDAR Comprehensive EAC when original baseline assumptions changed or Control Account Managers re-priced remaining work.",
      totalEacs.eacBottomUpCents
    ),
  };

  const activeEac = eacFormulas[config.selectedEacMethod] || eacFormulas.cpi;

  // TCPI_BAC & DCMA >1.10 / (TCPI - CPI > 0.10) Unachievable Recovery Red-Flag Alert
  const tcpiBac = computeTcpi(pmbCents, totalEvCents, pmbCents, totalAcCents);
  const tcpiCpiSpreadBps = tcpiBac.exhausted
    ? 999999
    : tcpiBac.bps - cpiBps;

  const hasRemainingWork = pmbCents > totalEvCents;
  const dcmaRedFlagAlert =
    hasRemainingWork &&
    (tcpiBac.exhausted || tcpiBac.bps > 11000 || tcpiCpiSpreadBps > 1000);

  let dcmaAlertReason =
    "Recovery within PMB/BAC remains statistically feasible (TCPI_BAC <= 1.10 and TCPI - CPI <= 0.10).";
  if (!hasRemainingWork) {
    dcmaAlertReason = "All PMB/BAC scope has been earned (100% complete).";
  } else if (tcpiBac.exhausted) {
    dcmaAlertReason =
      "BAC EXHAUSTED (AC >= BAC with work remaining): Completing within BAC is mathematically impossible; formal EAC revision & Over-Target Baseline (OTB) review required.";
  } else if (tcpiBac.bps > 11000 && tcpiCpiSpreadBps > 1000) {
    dcmaAlertReason = `DCMA UNACHIEVABLE RECOVERY RED FLAG: TCPI_BAC (${formatIndexFromBps(
      tcpiBac.bps
    )}) exceeds 1.10 AND requires a +${formatIndexFromBps(
      tcpiCpiSpreadBps
    )} CPI jump above cumulative CPI (${formatIndexFromBps(
      cpiBps
    )}), exceeding DoD's empirical 0.10 recovery ceiling.`;
  } else if (tcpiBac.bps > 11000) {
    dcmaAlertReason = `DCMA >1.10 RED FLAG: Remaining work must execute at TCPI_BAC = ${formatIndexFromBps(
      tcpiBac.bps
    )} (>1.10 threshold) to hit BAC. Evaluate EAC_CPI or OTB re-baselining.`;
  } else if (tcpiCpiSpreadBps > 1000) {
    dcmaAlertReason = `DCMA +0.10 SPREAD RED FLAG: TCPI_BAC (${formatIndexFromBps(
      tcpiBac.bps
    )}) exceeds cumulative CPI (${formatIndexFromBps(
      cpiBps
    )}) by +${formatIndexFromBps(
      tcpiCpiSpreadBps
    )} (>0.10 historical DoD recovery limit).`;
  }

  // Walt Lipke Earned Schedule
  const earnedSchedule = computeEarnedSchedule(
    totalEvCents,
    totalPvCents,
    pmbCents,
    config.plannedDurationMonths,
    config.actualTimeMonths,
    config.pvScheduleCents
  );

  // VAR Breaches
  const varBreaches = wbsMetrics.filter((m) => m.varTriggered);

  // FPIF Point of Total Assumption (PTA) & OTB
  const fpif = computeFpifPta(
    config,
    cbbComputedCents,
    totalAcCents,
    activeEac.eacCents
  );

  // Executive Overall Health
  const overallStatus =
    dcmaRedFlagAlert ||
    cpiBps < 8800 ||
    spiBps < 8800 ||
    (fpif.applicable && fpif.exceedsPtaAtEac)
      ? "RED FLAG"
      : varBreaches.length > 0 || cpiBps < 9600 || spiBps < 9600
      ? "WATCH"
      : "GREEN";

  return {
    wbsMetrics,
    pmbCents,
    mrCents,
    ubCents,
    cbbComputedCents,
    cbbContractCents,
    cbbReconciliationDiffCents,
    totalPvCents,
    totalEvCents,
    totalAcCents,
    totalBottomUpEtcCents,
    cvCents,
    svCents,
    cvPctBps,
    svPctBps,
    cpiBps,
    spiBps,
    crBps,
    pctCompleteBps,
    pctSpentBps,
    pctScheduledBps,
    loeBacCents,
    loeShareBps,
    loeWarning,
    eacFormulas,
    activeEac,
    tcpiBacBps: tcpiBac.bps,
    tcpiBacExhausted: tcpiBac.exhausted,
    tcpiCpiSpreadBps,
    dcmaRedFlagAlert,
    dcmaAlertReason,
    earnedSchedule,
    varBreaches,
    fpif,
    overallStatus,
  };
}

/**
 * Local CSV WBS Importer.
 * Accepts columns: WBS, Name, CAM, EVT, BAC, PV (BCWS), EV (BCWP), AC (ACWP), ETC (optional)
 */
export function parseWbsCsv(csvText) {
  const warnings = [];
  const rawLines = String(csvText ?? "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (rawLines.length < 2) {
    warnings.push(
      "CSV needs a header row plus at least one WBS Control Account row."
    );
    return { accounts: [], warnings };
  }

  const splitCsvLine = (line) => {
    const out = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === "," && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitCsvLine(rawLines[0]).map((h) => h.toLowerCase());
  const findCol = (candidates, fallback) => {
    const idx = headers.findIndex((h) =>
      candidates.some((c) => h === c || h.includes(c))
    );
    return idx >= 0 ? idx : fallback;
  };

  const idxWbs = findCol(["wbs", "code", "id"], 0);
  const idxName = findCol(["name", "title", "account", "description"], 1);
  const idxCam = findCol(["cam", "owner", "manager", "lead"], 2);
  const idxEvt = findCol(["evt", "technique", "method"], 3);
  const idxBac = findCol(["bac", "budget"], 4);
  const idxPv = findCol(["pv", "bcws", "planned"], 5);
  const idxEv = findCol(["ev", "bcwp", "earned"], 6);
  const idxAc = findCol(["ac", "acwp", "actual"], 7);
  const idxEtc = findCol(["etc", "bottom-up", "re-estimate"], 8);

  const accounts = [];
  for (let i = 1; i < rawLines.length; i++) {
    const cols = splitCsvLine(rawLines[i]);
    if (cols.length < 5) {
      warnings.push(`Skipped row ${i + 1}: fewer than 5 columns.`);
      continue;
    }
    const wbsCode = cols[idxWbs] || `1.${i}`;
    const name = cols[idxName] || `Control Account ${i}`;
    const cam = cols[idxCam] || "Unassigned CAM";
    const evt = normalizeEvt(cols[idxEvt] || "% Complete");
    const bacCents = Math.max(0, parseUsdToCents(cols[idxBac] || "0"));
    const pvCents = Math.max(0, parseUsdToCents(cols[idxPv] || "0"));
    const evCents = Math.max(0, parseUsdToCents(cols[idxEv] || "0"));
    const acCents = Math.max(0, parseUsdToCents(cols[idxAc] || "0"));
    const rawEtc = idxEtc < cols.length ? cols[idxEtc] : "";
    const bottomUpEtcCents =
      rawEtc && rawEtc.trim() !== ""
        ? Math.max(0, parseUsdToCents(rawEtc))
        : null;

    accounts.push({
      id: `csv_${i}_${wbsCode.replace(/[^a-zA-Z0-9]/g, "")}`,
      wbsCode,
      name,
      cam,
      evt,
      bacCents,
      pvCents,
      evCents,
      acCents,
      bottomUpEtcCents,
    });
  }

  if (accounts.length === 0) {
    warnings.push("No valid WBS rows could be parsed from the CSV.");
  }

  return { accounts, warnings };
}

// ---------- Deterministic Formatting Helpers ----------

export function formatUsdFromCents(cents, signed = false) {
  const neg = cents < 0;
  const absDollars = Math.round(Math.abs(cents) / 100);
  const formatted = `$${absDollars.toLocaleString("en-US")}`;
  if (neg) return `-${formatted}`;
  if (signed && absDollars > 0) return `+${formatted}`;
  return formatted;
}

export function formatUsdExactFromCents(cents, signed = false) {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100);
  const rem = abs % 100;
  const formatted = `$${dollars.toLocaleString("en-US")}.${String(rem).padStart(2, "0")}`;
  if (neg) return `-${formatted}`;
  if (signed && abs > 0) return `+${formatted}`;
  return formatted;
}

export function formatIndexFromBps(bps, exhausted = false) {
  if (exhausted || bps >= 999999) return "∞ (Unachievable)";
  return (bps / 10000).toFixed(2);
}

export function formatIndex4FromBps(bps, exhausted = false) {
  if (exhausted || bps >= 999999) return "∞ (Unachievable)";
  return (bps / 10000).toFixed(4);
}

export function formatPctFromBps(bps, signed = false) {
  const pct = (bps / 100).toFixed(1);
  if (signed && bps > 0) return `+${pct}%`;
  return `${pct}%`;
}

export function formatMonthsFromHundredths(hundredths, signed = false) {
  const val = (hundredths / 100).toFixed(2);
  if (signed && hundredths > 0) return `+${val} mo`;
  return `${val} mo`;
}
