(function () {
  "use strict";

  var PLANS = {
    ap: {
      buyout: 222000,
      defaultFee: 3100,
      minFee: 2500,
      maxFee: 3800,
      step: 10,
      buyoutLabel: "過往買斷參考價"
    },
    eap: {
      buyout: 111000,
      defaultFee: 1590,
      minFee: 1200,
      maxFee: 2000,
      step: 10,
      buyoutLabel: "過往升級差額參考價"
    }
  };

  var state = {
    plan: "ap",
    monthlyFee: PLANS.ap.defaultFee,
    monthsPerYear: 12
  };

  var planButtons = document.querySelectorAll(".plan-btn");
  var feeRangeHint = document.getElementById("fee-range-hint");
  var feeInput = document.getElementById("fee-input");
  var feeSlider = document.getElementById("fee-slider");
  var feeResetBtn = document.getElementById("fee-reset");
  var feeMinLabel = document.getElementById("fee-min-label");
  var feeDefaultLabel = document.getElementById("fee-default-label");
  var feeMaxLabel = document.getElementById("fee-max-label");

  var monthsSlider = document.getElementById("months-slider");
  var monthsDisplay = document.getElementById("months-display");

  var annualCostEl = document.getElementById("annual-cost");
  var annualSubEl = document.getElementById("annual-sub");
  var breakevenTimeEl = document.getElementById("breakeven-time");
  var breakevenSubEl = document.getElementById("breakeven-sub");

  var fiveYearDeltaEl = document.getElementById("five-year-delta");
  var fiveYearCostEl = document.getElementById("five-year-cost");
  var buyoutLabelEl = document.getElementById("buyout-label");
  var buyoutCostEl = document.getElementById("buyout-cost");
  var barSubEl = document.getElementById("bar-sub");
  var barBuyoutEl = document.getElementById("bar-buyout");

  function formatNTD(amount) {
    return "NT$" + Math.round(amount).toLocaleString("zh-TW");
  }

  function formatDuration(totalMonths) {
    var years = Math.floor(totalMonths / 12);
    var months = totalMonths % 12;
    if (years === 0) {
      return months + " 個月";
    }
    if (months === 0) {
      return years + " 年";
    }
    return years + " 年 " + months + " 個月";
  }

  function clamp(val, min, max) {
    return Math.min(max, Math.max(min, val));
  }

  function syncPlanControls() {
    var plan = PLANS[state.plan];

    planButtons.forEach(function (btn) {
      var active = btn.getAttribute("data-plan") === state.plan;
      btn.classList.toggle("is-active", active);
      btn.setAttribute("aria-pressed", active ? "true" : "false");
    });

    feeInput.min = String(plan.minFee);
    feeInput.max = String(plan.maxFee);
    feeInput.step = String(plan.step);
    feeInput.value = String(state.monthlyFee);

    feeSlider.min = String(plan.minFee);
    feeSlider.max = String(plan.maxFee);
    feeSlider.step = String(plan.step);
    feeSlider.value = String(state.monthlyFee);

    feeRangeHint.textContent =
      "範圍 " + formatNTD(plan.minFee) + "–" + plan.maxFee.toLocaleString("zh-TW");
    feeMinLabel.textContent = formatNTD(plan.minFee);
    feeDefaultLabel.textContent = "預設 " + formatNTD(plan.defaultFee);
    feeMaxLabel.textContent = formatNTD(plan.maxFee);
  }

  function render() {
    var plan = PLANS[state.plan];
    var annualCost = state.monthlyFee * state.monthsPerYear;
    var fiveYearCost = annualCost * 5;
    var exactYears = plan.buyout / annualCost;
    var breakevenMonths = Math.max(1, Math.round(exactYears * 12));
    var paidMonthsNeeded = Math.ceil(plan.buyout / state.monthlyFee);

    feeResetBtn.hidden = state.monthlyFee === plan.defaultFee;
    monthsDisplay.textContent = state.monthsPerYear + " 個月";

    annualCostEl.textContent = formatNTD(annualCost);
    annualSubEl.textContent =
      formatNTD(state.monthlyFee) + " × " + state.monthsPerYear + " 個月";

    breakevenTimeEl.textContent = formatDuration(breakevenMonths);
    if (state.monthsPerYear === 12) {
      breakevenSubEl.textContent =
        "累計付費約 " + paidMonthsNeeded + " 個月（約 " + exactYears.toFixed(1) + " 年）";
    } else {
      breakevenSubEl.textContent =
        "依每年訂閱 " +
        state.monthsPerYear +
        " 個月推算（累計付費約 " +
        paidMonthsNeeded +
        " 個月）";
    }

    fiveYearCostEl.textContent = formatNTD(fiveYearCost);
    buyoutLabelEl.textContent = plan.buyoutLabel;
    buyoutCostEl.textContent = formatNTD(plan.buyout);

    var maxVal = Math.max(fiveYearCost, plan.buyout);
    var subPct = maxVal > 0 ? (fiveYearCost / maxVal) * 100 : 0;
    var buyoutPct = maxVal > 0 ? (plan.buyout / maxVal) * 100 : 0;
    barSubEl.style.width = subPct.toFixed(1) + "%";
    barBuyoutEl.style.width = buyoutPct.toFixed(1) + "%";

    var diff = plan.buyout - fiveYearCost;
    fiveYearDeltaEl.classList.toggle("is-over", diff < 0);
    if (diff > 0) {
      fiveYearDeltaEl.textContent = "5 年內較過往買斷少 " + formatNTD(diff);
    } else if (diff < 0) {
      fiveYearDeltaEl.textContent =
        "5 年累積超出過往買斷 " + formatNTD(Math.abs(diff));
    } else {
      fiveYearDeltaEl.textContent = "5 年累積與過往買斷價相同";
    }
  }

  planButtons.forEach(function (btn) {
    btn.addEventListener("click", function () {
      var nextPlan = btn.getAttribute("data-plan");
      if (!PLANS[nextPlan] || nextPlan === state.plan) {
        return;
      }
      state.plan = nextPlan;
      state.monthlyFee = PLANS[nextPlan].defaultFee;
      syncPlanControls();
      render();
    });
  });

  feeSlider.addEventListener("input", function () {
    state.monthlyFee = Number(feeSlider.value);
    feeInput.value = String(state.monthlyFee);
    render();
  });

  feeInput.addEventListener("input", function () {
    var plan = PLANS[state.plan];
    var parsed = parseInt(feeInput.value, 10);
    if (!Number.isNaN(parsed) && parsed >= plan.minFee && parsed <= plan.maxFee) {
      state.monthlyFee = parsed;
      feeSlider.value = String(parsed);
      render();
    }
  });

  function commitFeeInput() {
    var plan = PLANS[state.plan];
    var parsed = parseInt(feeInput.value, 10);
    if (Number.isNaN(parsed)) {
      state.monthlyFee = plan.defaultFee;
    } else {
      state.monthlyFee = clamp(parsed, plan.minFee, plan.maxFee);
    }
    feeInput.value = String(state.monthlyFee);
    feeSlider.value = String(state.monthlyFee);
    render();
  }

  feeInput.addEventListener("change", commitFeeInput);
  feeInput.addEventListener("blur", commitFeeInput);

  feeResetBtn.addEventListener("click", function () {
    var plan = PLANS[state.plan];
    state.monthlyFee = plan.defaultFee;
    feeInput.value = String(state.monthlyFee);
    feeSlider.value = String(state.monthlyFee);
    render();
  });

  monthsSlider.addEventListener("input", function () {
    state.monthsPerYear = clamp(parseInt(monthsSlider.value, 10) || 12, 1, 12);
    render();
  });

  syncPlanControls();
  render();
})();
