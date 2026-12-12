// =====================================================
// 1. DEFAULT COMPANY RULES & STORAGE KEYS
// =====================================================
const STORAGE_KEYS = {
  RULES: 'farmpay_company_rules_v1',
  HISTORY: 'farmpay_batch_history_v1',
  CAL_NOTES: 'farmpay_calendar_notes_v1',
  BATCH_START: 'farmpay_batch_start_date_v1'
};

const DEFAULT_RULES = {
  baseWage: 16.57,
  calcMode: 'proportional', // 'proportional' or 'step'
  stdWeight: 2.0,
  weightStep: 0.1,
  weightAdj: 0.50,
  stdMortality: 5.0,
  mortalityStep: 1.0,
  mortalityAdj: 0.10,
  stdFcr: 1.50,
  fcrStep: 0.01,
  fcrAdj: 0.25,
  stdPriceMin: 120.01,
  stdPriceMax: 130.00,
  priceStep: 10.0,
  priceAdj: 1.00
};

let companyRules = loadRules();
let batchHistory = loadJSON(STORAGE_KEYS.HISTORY, []);
let calNotes = loadJSON(STORAGE_KEYS.CAL_NOTES, {});
let lastCalculationResult = null;
let deferredPrompt = null;

// Calendar state
let calDate = new Date();
let selectedDateStr = formatDateISO(new Date());

// =====================================================
// 2. INITIALIZATION
// =====================================================
document.addEventListener('DOMContentLoaded', () => {
  initNavigation();
  initCalculator();
  initSettingsForm();
  initCalendar();
  initPWA();

  renderDashboard();
  renderHistory();
  document.getElementById('calcDate').value = formatDateISO(new Date());
});

function loadJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function loadRules() {
  return { ...DEFAULT_RULES, ...loadJSON(STORAGE_KEYS.RULES, {}) };
}

function formatDateISO(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function showToast(msg) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.remove('hidden');
  setTimeout(() => toast.classList.add('hidden'), 2800);
}

// =====================================================
// 3. NAVIGATION
// =====================================================
function initNavigation() {
  document.querySelectorAll('[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
}

function switchTab(tabName) {
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
  document.getElementById(`tab-${tabName}`).classList.add('active');

  document.querySelectorAll('[data-tab]').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === tabName);
  });

  if (tabName === 'dashboard') renderDashboard();
  if (tabName === 'history') renderHistory();
  if (tabName === 'calendar') renderCalendar();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// =====================================================
// 4. CALCULATOR & CORE FORMULA ENGINE
// =====================================================
function initCalculator() {
  addSaleRow(); // Add initial row

  document.getElementById('addSaleRowBtn').addEventListener('click', () => addSaleRow());
  document.getElementById('resetCalcBtn').addEventListener('click', resetCalculatorForm);
  document.getElementById('calcForm').addEventListener('submit', handleCalculateSubmit);

  document.getElementById('downloadImgBtn').addEventListener('click', downloadResultImage);
  document.getElementById('shareResultBtn').addEventListener('click', shareResult);
  document.getElementById('saveBatchBtn').addEventListener('click', saveCurrentBatch);
}

function addSaleRow(kg = '', rate = '') {
  const container = document.getElementById('salesRowsContainer');
  const row = document.createElement('div');
  row.className = 'sale-row';
  row.innerHTML = `
    <input type="number" class="sale-kg" min="0" step="0.01" placeholder="ওজন (কেজি)" value="${kg}" />
    <input type="number" class="sale-rate" min="0.01" step="0.01" placeholder="দর (টাকা/কেজি)" value="${rate}" required />
    <button type="button" class="btn-remove-row" title="মুছুন">✕</button>
  `;

  row.querySelector('.btn-remove-row').addEventListener('click', () => {
    if (container.children.length > 1) {
      row.remove();
      updateLiveSalesSummary();
    } else {
      showToast('অন্তত একটি বিক্রয় দর থাকতে হবে');
    }
  });

  row.querySelectorAll('input').forEach(inp => {
    inp.addEventListener('input', updateLiveSalesSummary);
  });

  container.appendChild(row);
  updateLiveSalesSummary();
}

function updateLiveSalesSummary() {
  const rows = [...document.querySelectorAll('#salesRowsContainer .sale-row')];
  let sumKg = 0;
  let sumValue = 0;
  let rateSum = 0;
  let rateCount = 0;

  rows.forEach(row => {
    const kg = parseFloat(row.querySelector('.sale-kg').value) || 0;
    const rate = parseFloat(row.querySelector('.sale-rate').value) || 0;
    if (kg > 0 && rate > 0) {
      sumKg += kg;
      sumValue += kg * rate;
    }
    if (rate > 0) {
      rateSum += rate;
      rateCount++;
    }
  });

  if (sumKg > 0) {
    document.getElementById('totalMeatKg').value = sumKg.toFixed(2);
  }

  const avgPrice = sumKg > 0 ? (sumValue / sumKg) : (rateCount > 0 ? rateSum / rateCount : 0);
  document.getElementById('liveLotKg').textContent = sumKg.toFixed(2);
  document.getElementById('liveAvgPrice').textContent = avgPrice.toFixed(2);
}

function resetCalculatorForm() {
  document.getElementById('calcForm').reset();
  document.getElementById('calcDate').value = formatDateISO(new Date());
  document.getElementById('salesRowsContainer').innerHTML = '';
  document.getElementById('formErrorBox').classList.add('hidden');
  addSaleRow();
}

function handleCalculateSubmit(e) {
  e.preventDefault();
  const errBox = document.getElementById('formErrorBox');
  errBox.classList.add('hidden');

  const batchName = document.getElementById('batchName').value.trim() || 'ব্যাচ হিসাব';
  const calcDate = document.getElementById('calcDate').value || formatDateISO(new Date());
  const chicksReceived = parseInt(document.getElementById('chicksReceived').value, 10);
  const birdsSold = parseInt(document.getElementById('birdsSold').value, 10);
  const totalMeatKg = parseFloat(document.getElementById('totalMeatKg').value);
  const totalFeedKg = parseFloat(document.getElementById('totalFeedKg').value);

  // Validation
  if (!chicksReceived || chicksReceived <= 0) return showFormError('অনুগ্রহ করে সঠিক রিসিভকৃত বাচ্চার সংখ্যা দিন।');
  if (!birdsSold || birdsSold <= 0) return showFormError('অনুগ্রহ করে বিক্রি হওয়া মুরগির সংখ্যা দিন।');
  if (birdsSold > chicksReceived) return showFormError('বিক্রিত মুরগির সংখ্যা রিসিভকৃত বাচ্চার চেয়ে বেশি হতে পারে না।');
  if (!totalMeatKg || totalMeatKg <= 0) return showFormError('বিক্রি হওয়া মাংসের মোট কেজি সঠিকভাবে দিন।');
  if (!totalFeedKg || totalFeedKg <= 0) return showFormError('খাওয়ানো ফিডের পরিমাণ সঠিকভাবে দিন।');

  // Parse sales rows
  const rows = [...document.querySelectorAll('#salesRowsContainer .sale-row')];
  let sumKg = 0;
  let sumValue = 0;
  let rateSum = 0;
  let rateCount = 0;

  for (const row of rows) {
    const kg = parseFloat(row.querySelector('.sale-kg').value) || 0;
    const rate = parseFloat(row.querySelector('.sale-rate').value) || 0;
    if (rate <= 0) return showFormError('প্রতিটি বিক্রয় সারিতে সঠিক দর (টাকা/কেজি) লিখুন।');
    if (kg > 0) {
      sumKg += kg;
      sumValue += kg * rate;
    }
    rateSum += rate;
    rateCount++;
  }

  const avgSellPrice = sumKg > 0 ? (sumValue / sumKg) : (rateSum / rateCount);

  const result = computeFarmPay({
    batchName,
    calcDate,
    chicksReceived,
    birdsSold,
    totalMeatKg,
    totalFeedKg,
    avgSellPrice
  }, companyRules);

  lastCalculationResult = result;
  displayResultModal(result);
}

function showFormError(msg) {
  const errBox = document.getElementById('formErrorBox');
  errBox.textContent = '⚠️ ' + msg;
  errBox.classList.remove('hidden');
  errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function computeFarmPay(input, rules) {
  const { chicksReceived, birdsSold, totalMeatKg, totalFeedKg, avgSellPrice } = input;

  // Core KPIs
  const avgWeight = totalMeatKg / birdsSold;
  const deadBirds = chicksReceived - birdsSold;
  const mortalityPct = (deadBirds / chicksReceived) * 100;
  const fcr = totalFeedKg / totalMeatKg;

  const isStep = rules.calcMode === 'step';

  // Helper for step vs proportional (avoids JS floating point drift)
  const calcStepOrProp = (diff, step, adjPerStep) => {
    const rawSteps = Math.round((diff / step) * 10000) / 10000;
    const steps = isStep ? Math.trunc(rawSteps) : rawSteps;
    return steps * adjPerStep;
  };

  // 1. Weight Adjustment (Higher weight = Bonus)
  const weightAdj = calcStepOrProp(avgWeight - rules.stdWeight, rules.weightStep, rules.weightAdj);

  // 2. Mortality Adjustment (Lower mortality = Bonus)
  const mortalityAdj = calcStepOrProp(rules.stdMortality - mortalityPct, rules.mortalityStep, rules.mortalityAdj);

  // 3. FCR Adjustment (Lower FCR = Bonus)
  const fcrForCalc = isStep ? Math.round(fcr * 100) / 100 : fcr;
  const fcrAdj = calcStepOrProp(rules.stdFcr - fcrForCalc, rules.fcrStep, rules.fcrAdj);

  // 4. Selling Price Bracket Adjustment
  // Standard range: (120.01 - 130.00) -> 0
  // (130.01 - 140.00) -> +1, (110.01 - 120.00) -> -1
  const priceCents = Math.round(avgSellPrice * 100);
  const maxCents = Math.round(rules.stdPriceMax * 100);
  const stepCents = Math.round(rules.priceStep * 100);
  const priceTier = Math.ceil((priceCents - maxCents) / stepCents) || 0;
  const priceAdj = priceTier * rules.priceAdj;

  const finalRate = rules.baseWage + weightAdj + mortalityAdj + fcrAdj + priceAdj;
  const totalPay = totalMeatKg * Math.max(0, finalRate);

  return {
    id: Date.now(),
    ...input,
    deadBirds,
    avgWeight,
    mortalityPct,
    fcr,
    baseWage: rules.baseWage,
    weightAdj,
    mortalityAdj,
    fcrAdj,
    priceAdj,
    finalRate,
    totalPay
  };
}

// =====================================================
// 5. RESULT POPUP MODAL & CANVAS IMAGE GENERATOR
// =====================================================
function displayResultModal(res) {
  document.getElementById('resMeta').innerHTML = `
    <span><strong>${escapeHTML(res.batchName)}</strong></span>
    <span>তারিখ: ${res.calcDate}</span>
  `;

  document.getElementById('resAvgWeight').textContent = `${res.avgWeight.toFixed(3)} কেজি`;
  document.getElementById('resMortality').textContent = `${res.mortalityPct.toFixed(2)}% (${res.deadBirds} টি)`;
  document.getElementById('resFcr').textContent = res.fcr.toFixed(2);
  document.getElementById('resAvgPrice').textContent = `${res.avgSellPrice.toFixed(2)} ৳`;

  document.getElementById('resTotalPay').textContent = `${formatCurrency(res.totalPay)} ৳`;
  document.getElementById('resRateFormula').textContent =
    `${res.totalMeatKg.toFixed(2)} কেজি × ${res.finalRate.toFixed(2)} ৳/কেজি`;

  const fmtAdj = (val) => {
    const sign = val > 0 ? '+' : '';
    const cls = val > 0 ? 'pos' : val < 0 ? 'neg' : '';
    return `<span class="${cls}">${sign}${val.toFixed(2)} ৳</span>`;
  };

  document.getElementById('resBreakdownList').innerHTML = `
    <div class="breakdown-row"><span>নির্ধারিত মূল মজুরী</span><span>${res.baseWage.toFixed(2)} ৳</span></div>
    <div class="breakdown-row"><span>দৈহিক গড় ওজন সমন্বয়</span>${fmtAdj(res.weightAdj)}</div>
    <div class="breakdown-row"><span>মৃত্যুহার সমন্বয়</span>${fmtAdj(res.mortalityAdj)}</div>
    <div class="breakdown-row"><span>FCR সমন্বয়</span>${fmtAdj(res.fcrAdj)}</div>
    <div class="breakdown-row"><span>বিক্রয় মূল্য সমন্বয়</span>${fmtAdj(res.priceAdj)}</div>
    <div class="breakdown-row"><span>চূড়ান্ত প্রতি কেজি মজুরী</span><span>${res.finalRate.toFixed(2)} ৳/কেজি</span></div>
  `;

  // Insight message
  const tips = [];
  if (res.fcrAdj > 0) tips.push(`চমৎকার FCR! প্রতি কেজিতে +${res.fcrAdj.toFixed(2)} টাকা বোনাস পেয়েছেন।`);
  else if (res.fcrAdj < 0) tips.push(`FCR বেশি হওয়ায় প্রতি কেজিতে ${res.fcrAdj.toFixed(2)} টাকা কর্তন হয়েছে।`);
  if (res.weightAdj > 0) tips.push(`মুরগির গড় ওজন ভালো হওয়ায় +${res.weightAdj.toFixed(2)} টাকা/কেজি বেড়েছে।`);
  if (res.mortalityAdj < 0) tips.push(`মৃত্যুহার ৫% এর বেশি হওয়ায় ${res.mortalityAdj.toFixed(2)} টাকা/কেজি কমেছে।`);

  document.getElementById('resInsight').textContent =
    tips.length ? '💡 বিশ্লেষণ: ' + tips.join(' ') : '💡 আপনার খামারের পারফরম্যান্স কোম্পানির স্ট্যান্ডার্ড অনুযায়ী রয়েছে।';

  document.getElementById('resultModal').classList.remove('hidden');
}

function closeResultModal() {
  document.getElementById('resultModal').classList.add('hidden');
}

function downloadResultImage() {
  if (!lastCalculationResult) return;
  const r = lastCalculationResult;

  const canvas = document.createElement('canvas');
  canvas.width = 900;
  canvas.height = 1080;
  const ctx = canvas.getContext('2d');

  // Background
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Header Banner
  const grad = ctx.createLinearGradient(0, 0, 900, 170);
  grad.addColorStop(0, '#0f766e');
  grad.addColorStop(1, '#059669');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 900, 170);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 36px "Hind Siliguri", sans-serif';
  ctx.fillText('খামার প্রাপ্য হিসাব রিপোর্ট', 50, 72);
  ctx.font = '24px "Hind Siliguri", sans-serif';
  ctx.fillStyle = '#ccfbf1';
  ctx.fillText(`${r.batchName}   |   তারিখ: ${r.calcDate}`, 50, 122);

  // Helper for rounded card
  const drawRoundRect = (x, y, w, h, radius, fill, stroke) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
  };

  // 4 KPI Cards
  const kpis = [
    { label: 'গড় ওজন (Avg Weight)', val: `${r.avgWeight.toFixed(3)} কেজি`, x: 50, y: 205 },
    { label: 'মৃত্যুহার (Mortality)', val: `${r.mortalityPct.toFixed(2)}%`, x: 465, y: 205 },
    { label: 'এফসিআর (FCR)', val: `${r.fcr.toFixed(2)}`, x: 50, y: 335 },
    { label: 'গড় বিক্রয় মূল্য', val: `${r.avgSellPrice.toFixed(2)} টাকা`, x: 465, y: 335 }
  ];

  kpis.forEach(k => {
    drawRoundRect(k.x, k.y, 385, 110, 16, '#ffffff', '#e2e8f0');
    ctx.fillStyle = '#64748b';
    ctx.font = '22px "Hind Siliguri", sans-serif';
    ctx.fillText(k.label, k.x + 24, k.y + 42);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 32px "Hind Siliguri", sans-serif';
    ctx.fillText(k.val, k.x + 24, k.y + 85);
  });

  // Total Pay Banner
  drawRoundRect(50, 475, 800, 145, 20, '#0f766e', null);
  ctx.fillStyle = '#ccfbf1';
  ctx.font = '24px "Hind Siliguri", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('কোম্পানি থেকে মোট প্রাপ্য টাকা', 450, 520);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 52px "Hind Siliguri", sans-serif';
  ctx.fillText(`${formatCurrency(r.totalPay)} ৳`, 450, 578);
  ctx.font = '21px "Hind Siliguri", sans-serif';
  ctx.fillText(`(${r.totalMeatKg.toFixed(2)} কেজি মাংস × ${r.finalRate.toFixed(2)} টাকা/কেজি)`, 450, 608);
  ctx.textAlign = 'left';

  // Breakdown Box
  drawRoundRect(50, 650, 800, 340, 18, '#ffffff', '#e2e8f0');
  ctx.fillStyle = '#0f766e';
  ctx.font = 'bold 26px "Hind Siliguri", sans-serif';
  ctx.fillText('মজুরী সমন্বয়ের বিবরণ:', 80, 700);

  const rows = [
    ['বাচ্চা রিসিভ / বিক্রি', `${r.chicksReceived} পিস / ${r.birdsSold} পিস`],
    ['মোট ফিড / মোট মাংস', `${r.totalFeedKg} কেজি / ${r.totalMeatKg.toFixed(2)} কেজি`],
    ['স্ট্যান্ডার্ড মূল মজুরী', `${r.baseWage.toFixed(2)} ৳/কেজি`],
    ['ওজন, মৃত্যুহার ও FCR সমন্বয়', `${(r.weightAdj + r.mortalityAdj + r.fcrAdj) >= 0 ? '+' : ''}${(r.weightAdj + r.mortalityAdj + r.fcrAdj).toFixed(2)} ৳/কেজি`],
    ['বিক্রয় মূল্য সমন্বয়', `${r.priceAdj >= 0 ? '+' : ''}${r.priceAdj.toFixed(2)} ৳/কেজি`],
    ['চূড়ান্ত প্রতি কেজি রেট', `${r.finalRate.toFixed(2)} ৳/কেজি`]
  ];

  let ry = 745;
  rows.forEach(([lbl, val], idx) => {
    ctx.fillStyle = idx === rows.length - 1 ? '#0f172a' : '#334155';
    ctx.font = idx === rows.length - 1 ? 'bold 24px "Hind Siliguri", sans-serif' : '22px "Hind Siliguri", sans-serif';
    ctx.fillText(lbl, 80, ry);
    ctx.textAlign = 'right';
    ctx.fillText(val, 820, ry);
    ctx.textAlign = 'left';
    ry += 42;
  });

  // Footer
  ctx.fillStyle = '#94a3b8';
  ctx.font = '18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Generated by FarmPay Pro • Poultry Contract Calculation App', 450, 1040);

  const link = document.createElement('a');
  link.download = `farm-report-${r.calcDate}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
  showToast('রিপোর্টের ছবি ডাউনলোড হয়েছে!');
}

async function shareResult() {
  if (!lastCalculationResult) return;
  const r = lastCalculationResult;
  const text = `🐔 ${r.batchName} (${r.calcDate})\nগড় ওজন: ${r.avgWeight.toFixed(3)} কেজি\nমৃত্যুহার: ${r.mortalityPct.toFixed(2)}%\nFCR: ${r.fcr.toFixed(2)}\nচূড়ান্ত রেট: ${r.finalRate.toFixed(2)} ৳/কেজি\nমোট প্রাপ্য: ${formatCurrency(r.totalPay)} ৳`;

  if (navigator.share) {
    try {
      await navigator.share({ title: 'খামার হিসাব রিপোর্ট', text });
    } catch {}
  } else {
    navigator.clipboard.writeText(text);
    showToast('রিপোর্ট টেক্সট কপি করা হয়েছে!');
  }
}

// =====================================================
// 6. DASHBOARD & BATCH HISTORY
// =====================================================
function saveCurrentBatch() {
  if (!lastCalculationResult) return;
  const exists = batchHistory.some(b => b.id === lastCalculationResult.id);
  if (exists) return showToast('এই হিসাবটি ইতিমধ্যে সেভ করা আছে');

  batchHistory.unshift(lastCalculationResult);
  localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(batchHistory));
  showToast('ব্যাচের হিসাব সফলভাবে সেভ হয়েছে!');
  renderDashboard();
  renderHistory();
}

function renderDashboard() {
  const count = batchHistory.length;
  const totalIncome = batchHistory.reduce((s, b) => s + b.totalPay, 0);
  const avgFcr = count ? batchHistory.reduce((s, b) => s + b.fcr, 0) / count : 0;
  const avgMort = count ? batchHistory.reduce((s, b) => s + b.mortalityPct, 0) / count : 0;

  document.getElementById('statTotalBatches').textContent = `${count} টি`;
  document.getElementById('statTotalIncome').textContent = `${formatCurrency(totalIncome)} ৳`;
  document.getElementById('statAvgFcr').textContent = avgFcr.toFixed(2);
  document.getElementById('statAvgMortality').textContent = `${avgMort.toFixed(2)}%`;

  document.getElementById('currentRuleTag').textContent = `স্ট্যান্ডার্ড রেট: ${companyRules.baseWage.toFixed(2)} ৳/কেজি`;

  document.getElementById('dashboardRulesSummary').innerHTML = `
    <div class="rule-pill"><small>স্ট্যান্ডার্ড মজুরী</small><strong>${companyRules.baseWage.toFixed(2)} ৳/কেজি</strong></div>
    <div class="rule-pill"><small>দৈহিক ওজন (${companyRules.stdWeight} কেজি)</small><strong>প্রতি ${companyRules.weightStep} কেজিতে ±${companyRules.weightAdj} ৳</strong></div>
    <div class="rule-pill"><small>মৃত্যুহার (${companyRules.stdMortality}%)</small><strong>প্রতি ${companyRules.mortalityStep}% এ ±${companyRules.mortalityAdj} ৳</strong></div>
    <div class="rule-pill"><small>FCR (${companyRules.stdFcr})</small><strong>প্রতি ${companyRules.fcrStep} এ ±${companyRules.fcrAdj} ৳</strong></div>
    <div class="rule-pill"><small>বিক্রয় মূল্য (${companyRules.stdPriceMin}–${companyRules.stdPriceMax})</small><strong>প্রতি ${companyRules.priceStep} ৳ তে ±${companyRules.priceAdj} ৳</strong></div>
  `;

  const recentEl = document.getElementById('recentHistoryList');
  if (!count) {
    recentEl.innerHTML = 'এখনো কোনো ব্যাচের হিসাব সংরক্ষণ করা হয়নি।';
    recentEl.className = 'empty-state';
  } else {
    recentEl.className = '';
    recentEl.innerHTML = batchHistory.slice(0, 3).map(renderHistoryCardHTML).join('');
  }
}

function renderHistory() {
  const listEl = document.getElementById('fullHistoryList');
  if (!batchHistory.length) {
    listEl.innerHTML = 'কোনো হিসাব এখনো সেভ করা হয়নি।';
    listEl.className = 'empty-state';
    return;
  }
  listEl.className = '';
  listEl.innerHTML = batchHistory.map(renderHistoryCardHTML).join('');
}

function renderHistoryCardHTML(b) {
  return `
    <div class="history-item">
      <div class="history-meta">
        <h4>${escapeHTML(b.batchName)}</h4>
        <small>📅 ${b.calcDate} | ওজন: ${b.avgWeight.toFixed(2)} কেজি | মৃত্যুহার: ${b.mortalityPct.toFixed(2)}% | FCR: ${b.fcr.toFixed(2)}</small>
      </div>
      <div class="history-amount">
        <strong>${formatCurrency(b.totalPay)} ৳</strong>
        <div class="history-actions">
          <button class="link-btn" onclick="viewSavedBatch(${b.id})">বিস্তারিত</button>
          <button class="link-btn danger" onclick="deleteSavedBatch(${b.id})">মুছুন</button>
        </div>
      </div>
    </div>
  `;
}

window.viewSavedBatch = (id) => {
  const found = batchHistory.find(b => b.id === id);
  if (found) {
    lastCalculationResult = found;
    displayResultModal(found);
  }
};

window.deleteSavedBatch = (id) => {
  batchHistory = batchHistory.filter(b => b.id !== id);
  localStorage.setItem(STORAGE_KEYS.HISTORY, JSON.stringify(batchHistory));
  renderHistory();
  renderDashboard();
  showToast('হিসাব মুছে ফেলা হয়েছে');
};

document.getElementById('clearHistoryBtn')?.addEventListener('click', () => {
  if (batchHistory.length && confirm('সব সংরক্ষিত হিসাব মুছে ফেলতে চান?')) {
    batchHistory = [];
    localStorage.setItem(STORAGE_KEYS.HISTORY, '[]');
    renderHistory();
    renderDashboard();
  }
});

// =====================================================
// 7. CALENDAR & POULTRY BATCH AGE TRACKER
// =====================================================
function initCalendar() {
  document.getElementById('prevMonthBtn').addEventListener('click', () => {
    calDate.setMonth(calDate.getMonth() - 1);
    renderCalendar();
  });
  document.getElementById('nextMonthBtn').addEventListener('click', () => {
    calDate.setMonth(calDate.getMonth() + 1);
    renderCalendar();
  });

  const savedStart = localStorage.getItem(STORAGE_KEYS.BATCH_START);
  if (savedStart) {
    document.getElementById('batchStartInput').value = savedStart;
    updateBatchAgeDisplay(savedStart);
  }

  document.getElementById('saveBatchStartBtn').addEventListener('click', () => {
    const val = document.getElementById('batchStartInput').value;
    if (val) {
      localStorage.setItem(STORAGE_KEYS.BATCH_START, val);
      updateBatchAgeDisplay(val);
      showToast('বাচ্চা উঠানোর তারিখ সেভ হয়েছে');
    }
  });

  document.getElementById('calNoteForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const note = document.getElementById('calNoteInput').value.trim();
    if (!note) return;
    if (!calNotes[selectedDateStr]) calNotes[selectedDateStr] = [];
    calNotes[selectedDateStr].push(note);
    localStorage.setItem(STORAGE_KEYS.CAL_NOTES, JSON.stringify(calNotes));
    document.getElementById('calNoteInput').value = '';
    renderCalendar();
    renderSelectedDateNotes();
  });
}

function updateBatchAgeDisplay(startStr) {
  const start = new Date(startStr);
  const today = new Date();
  const diffDays = Math.floor((today - start) / (1000 * 60 * 60 * 24)) + 1;
  const el = document.getElementById('batchAgeStatus');
  if (diffDays > 0) {
    el.textContent = `🐔 আজ আপনার বর্তমান ব্যাচের বয়স: ${diffDays} দিন`;
  } else {
    el.textContent = `নির্বাচিত তারিখটি ভবিষ্যতের (${Math.abs(diffDays) + 1} দিন বাকি)`;
  }
}

function renderCalendar() {
  const monthsBn = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
  const y = calDate.getFullYear();
  const m = calDate.getMonth();
  document.getElementById('calMonthYear').textContent = `${monthsBn[m]} ${y}`;

  const firstDay = new Date(y, m, 1).getDay();
  const daysInMonth = new Date(y, m + 1, 0).getDate();
  const todayStr = formatDateISO(new Date());

  const grid = document.getElementById('calGrid');
  grid.innerHTML = '';

  for (let i = 0; i < firstDay; i++) {
    const empty = document.createElement('div');
    empty.className = 'cal-day empty';
    grid.appendChild(empty);
  }

  for (let d = 1; d <= daysInMonth; d++) {
    const dateStr = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const cell = document.createElement('div');
    cell.className = 'cal-day';
    if (dateStr === todayStr) cell.classList.add('today');
    if (dateStr === selectedDateStr) cell.classList.add('selected');
    if (calNotes[dateStr] && calNotes[dateStr].length) cell.classList.add('has-note');

    cell.textContent = d;
    cell.addEventListener('click', () => {
      selectedDateStr = dateStr;
      renderCalendar();
      renderSelectedDateNotes();
    });
    grid.appendChild(cell);
  }

  renderSelectedDateNotes();
}

function renderSelectedDateNotes() {
  document.getElementById('selectedDateLabel').textContent = selectedDateStr;
  const listEl = document.getElementById('calNotesList');
  const notes = calNotes[selectedDateStr] || [];
  if (!notes.length) {
    listEl.innerHTML = '<small class="hint">এই তারিখে কোনো নোট নেই।</small>';
    return;
  }
  listEl.innerHTML = notes.map((n, idx) => `
    <div class="note-item">
      <span>${escapeHTML(n)}</span>
      <button class="link-btn danger" onclick="deleteCalNote('${selectedDateStr}', ${idx})">✕</button>
    </div>
  `).join('');
}

window.deleteCalNote = (dateStr, idx) => {
  calNotes[dateStr].splice(idx, 1);
  if (!calNotes[dateStr].length) delete calNotes[dateStr];
  localStorage.setItem(STORAGE_KEYS.CAL_NOTES, JSON.stringify(calNotes));
  renderCalendar();
};

// =====================================================
// 8. SETTINGS (EDITABLE COMPANY RULES)
// =====================================================
function initSettingsForm() {
  populateSettingsInputs();

  document.getElementById('settingsForm').addEventListener('submit', (e) => {
    e.preventDefault();
    companyRules = {
      baseWage: parseFloat(document.getElementById('setBaseWage').value),
      calcMode: document.getElementById('setCalcMode').value,
      stdWeight: parseFloat(document.getElementById('setStdWeight').value),
      weightStep: parseFloat(document.getElementById('setWeightStep').value),
      weightAdj: parseFloat(document.getElementById('setWeightAdj').value),
      stdMortality: parseFloat(document.getElementById('setStdMortality').value),
      mortalityStep: parseFloat(document.getElementById('setMortalityStep').value),
      mortalityAdj: parseFloat(document.getElementById('setMortalityAdj').value),
      stdFcr: parseFloat(document.getElementById('setStdFcr').value),
      fcrStep: parseFloat(document.getElementById('setFcrStep').value),
      fcrAdj: parseFloat(document.getElementById('setFcrAdj').value),
      stdPriceMin: parseFloat(document.getElementById('setPriceMin').value),
      stdPriceMax: parseFloat(document.getElementById('setPriceMax').value),
      priceStep: parseFloat(document.getElementById('setPriceStep').value),
      priceAdj: parseFloat(document.getElementById('setPriceAdj').value)
    };
    localStorage.setItem(STORAGE_KEYS.RULES, JSON.stringify(companyRules));
    renderDashboard();
    showToast('কোম্পানির নিয়মাবলি সফলভাবে আপডেট হয়েছে!');
  });

  document.getElementById('resetSettingsBtn').addEventListener('click', () => {
    if (confirm('কোম্পানির ডিফল্ট নিয়মে ফিরে যেতে চান?')) {
      companyRules = { ...DEFAULT_RULES };
      localStorage.removeItem(STORAGE_KEYS.RULES);
      populateSettingsInputs();
      renderDashboard();
      showToast('ডিফল্ট নিয়মে রিসেট হয়েছে');
    }
  });
}

function populateSettingsInputs() {
  document.getElementById('setBaseWage').value = companyRules.baseWage;
  document.getElementById('setCalcMode').value = companyRules.calcMode;
  document.getElementById('setStdWeight').value = companyRules.stdWeight;
  document.getElementById('setWeightStep').value = companyRules.weightStep;
  document.getElementById('setWeightAdj').value = companyRules.weightAdj;
  document.getElementById('setStdMortality').value = companyRules.stdMortality;
  document.getElementById('setMortalityStep').value = companyRules.mortalityStep;
  document.getElementById('setMortalityAdj').value = companyRules.mortalityAdj;
  document.getElementById('setStdFcr').value = companyRules.stdFcr;
  document.getElementById('setFcrStep').value = companyRules.fcrStep;
  document.getElementById('setFcrAdj').value = companyRules.fcrAdj;
  document.getElementById('setPriceMin').value = companyRules.stdPriceMin;
  document.getElementById('setPriceMax').value = companyRules.stdPriceMax;
  document.getElementById('setPriceStep').value = companyRules.priceStep;
  document.getElementById('setPriceAdj').value = companyRules.priceAdj;
}

// =====================================================
// 9. PWA INSTALLATION & SERVICE WORKER
// =====================================================
function initPWA() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  const btnSide = document.getElementById('installBtnSide');
  const btnTop = document.getElementById('installBtnTop');

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    btnSide.classList.remove('hidden');
    btnTop.classList.remove('hidden');
  });

  const triggerInstall = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      btnSide.classList.add('hidden');
      btnTop.classList.add('hidden');
    }
    deferredPrompt = null;
  };

  btnSide.addEventListener('click', triggerInstall);
  btnTop.addEventListener('click', triggerInstall);

  document.getElementById('installGuideBtn').addEventListener('click', () => {
    document.getElementById('installGuideModal').classList.remove('hidden');
  });
}

function closeInstallGuide() {
  document.getElementById('installGuideModal').classList.add('hidden');
}

// Utilities
function formatCurrency(num) {
  return Number(num).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function escapeHTML(str) {
  return str.replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}