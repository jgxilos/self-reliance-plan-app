// SelfReliancePath: Self-Reliance Plan
// Main Application Orchestrator (ES6 Module, US English)

import {
  calculateNeedsSummary,
  calculateBudgetSummary,
  calculateResourcesSummary
} from "./BudgetCalculator.mjs";
import { StorageService } from "./StorageService.mjs";
import {
  renderContextHeaders,
  renderNeedsSummary,
  renderBudgetSummary,
  renderReducibleExpensesTotal,
  renderResourcesSummary,
  renderStepResourceCatalog,
  renderExecutiveSummary,
  createHouseholdRowElement,
  createCustomExpenseRowElement,
  createReducibleExpenseRowElement,
  createSkillRowElement,
  createActionRowElement,
  populateOfficialPrintForm
} from "./RenderUtils.mjs";
import { WizardController } from "./WizardController.mjs";
import { ExternalServices } from "./ExternalServices.mjs";

const AUTOSAVE_DELAY_MS = 350;
const RESET_CONFIRM_MESSAGE =
  "Are you sure you want to reset and clear the entire Self-Reliance Plan? All saved draft data in this browser will be removed.";

function getTodayIsoDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

class SelfRelianceApp {
  constructor() {
    this.storage = new StorageService();
    this.externalServices = new ExternalServices();
    this.wizard = new WizardController({
      totalSteps: 7,
      initialStep: 0,
      onStepChange: (stepIndex) => {
        this.hideAllDateBubbles();
        if (stepIndex === 6) {
          this.prefillMemberSignatureIfEmpty();
        }
        this.syncAllViews();
        this.scheduleAutosave({ step: stepIndex });
      }
    });
    this.saveTimer = null;
    this.isPrinting = false;
    this.activeDateBubble = null;
    this.activeDateInput = null;
  }

  async init() {
    this.bindNavigationEvents();
    this.bindDynamicRowEvents();
    this.bindInputEvents();
    this.bindActionButtons();
    this.bindPrintEvents();

    try {
      const savedState = this.storage.loadPlan();
      if (savedState) {
        this.applySavedState(savedState);
        const statusEl = document.querySelector("#autosave-indicator");
        if (statusEl) {
          statusEl.textContent = this.storage.formatSavedStatus(savedState.updatedAt);
        }
      }

      this.ensureInitialReducibleRow();
      this.applyDateMinimums();
      const dobInput = document.querySelector("#s0-dob");
      if (dobInput && dobInput.value) {
        this.syncAgeFromDob(dobInput, { checkYearRange: false });
      }
      this.syncAllViews();

      const initialStep = Number.isInteger(savedState?.currentStep) ? savedState.currentStep : 0;
      this.wizard.goToStep(initialStep, { scrollToTop: false });
    } catch {
      this.syncAllViews();
    }

    await Promise.all([
      this.loadExternalTips(),
      this.loadResourceCatalog()
    ]);
  }

  prefillMemberSignatureIfEmpty() {
    const sigInput = document.querySelector("#s6-sig-member");
    const memberName = (document.querySelector("#s0-fullname")?.value || "").trim();
    if (sigInput && !sigInput.value.trim() && memberName) {
      sigInput.value = memberName;
    }
  }

  calculateAgeFromDob(dobIso) {
    if (!dobIso || typeof dobIso !== "string") return null;
    const parts = dobIso.split("-");
    if (parts.length !== 3) return null;

    const year = Number.parseInt(parts[0], 10);
    const month = Number.parseInt(parts[1], 10);
    const day = Number.parseInt(parts[2], 10);

    if (!Number.isFinite(year) || year < 1000 || year > 9999) return null;
    if (!Number.isFinite(month) || month < 1 || month > 12) return null;
    if (!Number.isFinite(day) || day < 1 || day > 31) return null;

    const today = new Date();
    const currentYear = today.getFullYear();

    if (year < 1900 || year > currentYear) {
      return { outOfRange: true, year, currentYear, age: null };
    }

    let age = currentYear - year;
    const currentMonth = today.getMonth() + 1;
    const currentDay = today.getDate();
    if (currentMonth < month || (currentMonth === month && currentDay < day)) {
      age -= 1;
    }

    return { outOfRange: false, age: Math.max(0, age) };
  }

  syncAgeFromDob(dobInput, { checkYearRange = false } = {}) {
    const ageInput = document.querySelector("#s0-age");
    const val = (dobInput?.value || "").trim();

    if (!val) {
      this.hideAllDateBubbles(dobInput);
      if (ageInput) ageInput.value = "";
      return;
    }

    const result = this.calculateAgeFromDob(val);
    if (!result) return;

    if (result.outOfRange) {
      if (ageInput) ageInput.value = "";
      if (checkYearRange) {
        this.setDateHintMessage(
          dobInput,
          `Please enter a realistic birth year between 1900 and ${result.currentYear}.`
        );
      }
      return;
    }

    this.hideAllDateBubbles(dobInput);
    if (ageInput) {
      ageInput.value = String(result.age);
    }
  }

  applyDateMinimums() {
    document.querySelectorAll(".act-date, #s5-start").forEach((input) => {
      input.removeAttribute("min");
      input.setCustomValidity("");
    });
  }

  ensureDateBubbleElement() {
    if (this.activeDateBubble && document.body.contains(this.activeDateBubble)) {
      return this.activeDateBubble;
    }

    const bubble = document.createElement("div");
    bubble.className = "date-validation-bubble";
    bubble.setAttribute("role", "alert");
    bubble.style.display = "none";
    Object.assign(bubble.style, {
      position: "fixed",
      zIndex: "9999",
      alignItems: "center",
      gap: "10px",
      backgroundColor: "#ffffff",
      color: "#1f2937",
      border: "1px solid #cbd5e1",
      borderRadius: "6px",
      padding: "10px 14px",
      fontSize: "0.86rem",
      fontWeight: "500",
      lineHeight: "1.35",
      whiteSpace: "nowrap",
      boxShadow: "0 8px 20px rgba(15, 23, 42, 0.16)",
      pointerEvents: "none"
    });

    const pointer = document.createElement("span");
    Object.assign(pointer.style, {
      position: "absolute",
      top: "-6px",
      left: "20px",
      width: "10px",
      height: "10px",
      backgroundColor: "#ffffff",
      borderTop: "1px solid #cbd5e1",
      borderLeft: "1px solid #cbd5e1",
      transform: "rotate(45deg)"
    });

    const badge = document.createElement("span");
    badge.textContent = "!";
    Object.assign(badge.style, {
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      width: "20px",
      height: "20px",
      borderRadius: "4px",
      backgroundColor: "#ea580c",
      color: "#ffffff",
      fontWeight: "700",
      fontSize: "0.85rem",
      flexShrink: "0"
    });

    const textSpan = document.createElement("span");
    textSpan.className = "date-validation-text";

    bubble.appendChild(pointer);
    bubble.appendChild(badge);
    bubble.appendChild(textSpan);
    document.body.appendChild(bubble);

    this.activeDateBubble = bubble;
    return bubble;
  }

  positionDateBubble(input) {
    if (!input || !this.activeDateBubble || this.activeDateBubble.style.display === "none") return;

    const rect = input.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      this.hideAllDateBubbles();
      return;
    }

    const bubbleWidth = this.activeDateBubble.offsetWidth || 260;
    const maxLeft = Math.max(8, window.innerWidth - bubbleWidth - 12);
    const left = Math.min(Math.max(8, rect.left), maxLeft);
    const top = rect.bottom + 8;

    this.activeDateBubble.style.left = `${Math.round(left)}px`;
    this.activeDateBubble.style.top = `${Math.round(top)}px`;
  }

  hideAllDateBubbles(targetInput = null) {
    if (targetInput instanceof HTMLInputElement) {
      targetInput.style.borderColor = "";
      if (this.activeDateInput === targetInput) {
        this.activeDateInput = null;
        if (this.activeDateBubble) {
          this.activeDateBubble.style.display = "none";
        }
      }
      return;
    }

    document.querySelectorAll(".act-date, #s5-start, #s0-dob").forEach((inp) => {
      inp.style.borderColor = "";
    });
    this.activeDateInput = null;
    if (this.activeDateBubble) {
      this.activeDateBubble.style.display = "none";
    }
  }

  setDateHintMessage(input, message = "") {
    if (!(input instanceof HTMLInputElement)) return;

    if (!message) {
      this.hideAllDateBubbles(input);
      return;
    }

    input.style.borderColor = "#d97706";
    this.activeDateInput = input;

    const bubble = this.ensureDateBubbleElement();
    const textNode = bubble.querySelector(".date-validation-text");
    if (textNode) {
      textNode.textContent = message;
    }
    bubble.style.display = "inline-flex";
    this.positionDateBubble(input);
  }

  validateFieldInput(target, { checkPastDate = false } = {}) {
    if (!(target instanceof HTMLInputElement)) return;

    if (target.id === "s0-dob") {
      this.syncAgeFromDob(target, { checkYearRange: checkPastDate });
      return;
    }

    if (target.type === "number") {
      const numeric = Number.parseFloat(target.value);
      if (Number.isFinite(numeric) && numeric < 0) {
        target.value = "0";
      }
    }

    if (target.type === "date" && (target.classList.contains("act-date") || target.id === "s5-start")) {
      target.removeAttribute("min");
      target.setCustomValidity("");

      if (!checkPastDate || !target.value) {
        this.setDateHintMessage(target, "");
        return;
      }

      const parts = target.value.split("-");
      const yearNum = Number.parseInt(parts[0] || "", 10);
      const monthNum = Number.parseInt(parts[1] || "", 10);
      const dayNum = Number.parseInt(parts[2] || "", 10);

      if (
        !Number.isFinite(yearNum) ||
        yearNum < 1000 ||
        !Number.isFinite(monthNum) ||
        monthNum < 1 ||
        monthNum > 12 ||
        !Number.isFinite(dayNum) ||
        dayNum < 1 ||
        dayNum > 31
      ) {
        this.setDateHintMessage(target, "");
        return;
      }

      const today = getTodayIsoDate();
      if (target.value < today) {
        this.setDateHintMessage(target, "Please choose today or a future target date.");
      } else {
        this.setDateHintMessage(target, "");
      }
    }
  }

  ensureInitialReducibleRow() {
    const container = document.querySelector("#reducible-expenses-list");
    if (container && container.children.length === 0) {
      container.appendChild(createReducibleExpenseRowElement());
    }
  }

  async loadExternalTips() {
    try {
      const tips = await this.externalServices.getReflectionTips();
      if (Array.isArray(tips) && tips.length > 0 && typeof this.wizard.setTips === "function") {
        this.wizard.setTips(tips);
      }
      if (typeof this.wizard.renderCurrentTip === "function") {
        this.wizard.renderCurrentTip();
      }
    } catch {
      // Fallback to built-in tips if external fetch fails
    }
  }

  async loadResourceCatalog() {
    let catalog = null;

    try {
      const res = await fetch("./data/resources.json", { cache: "no-store" });
      if (res.ok) {
        catalog = await res.json();
      }
    } catch {
      catalog = null;
    }

    if (!catalog && typeof this.externalServices.loadLocalCatalog === "function") {
      try {
        catalog = await this.externalServices.loadLocalCatalog();
      } catch {
        catalog = null;
      }
    }

    const items = Array.isArray(catalog?.resourceCatalog)
      ? catalog.resourceCatalog
      : Array.isArray(catalog)
        ? catalog
        : [];

    try {
      renderStepResourceCatalog(
        3,
        items.filter((item) => Number(item.step) === 3)
      );
      renderStepResourceCatalog(
        4,
        items.filter((item) => Number(item.step) === 4)
      );
    } catch {
      // Ignore catalog render issue if container is absent
    }
  }

  getSpecialistContactPhone() {
    const rawPhone =
      document.querySelector("#s0-bishop-phone")?.value?.trim() ||
      document.querySelector("#s0-phone")?.value?.trim() ||
      "";
    return rawPhone.replace(/\D/g, "");
  }

  handleSpecialistCall() {
    const digits = this.getSpecialistContactPhone();
    if (!digits) {
      window.alert("Please enter a phone number in Step 0 (Leader Contact or Mobile Phone) first.");
      return;
    }
    window.location.href = `tel:${digits}`;
  }

  handleSpecialistMessage() {
    const digits = this.getSpecialistContactPhone();
    const specialistName =
      document.querySelector("#s0-specialist")?.value?.trim() ||
      document.querySelector("#specialist-name")?.textContent?.trim() ||
      "Specialist";
    const memberName = document.querySelector("#s0-fullname")?.value?.trim() || "Member";

    const text = encodeURIComponent(
      `Hello ${specialistName}, this is ${memberName} following up on my Self-Reliance Plan.`
    );

    if (!digits) {
      window.open(`https://wa.me/?text=${text}`, "_blank", "noopener,noreferrer");
      return;
    }

    window.open(`https://wa.me/${digits}?text=${text}`, "_blank", "noopener,noreferrer");
  }

  resetPlan() {
    const confirmed = window.confirm(RESET_CONFIRM_MESSAGE);
    if (!confirmed) return;

    window.clearTimeout(this.saveTimer);
    this.storage.clearPlan();
    this.wizard.finalized = false;

    document.querySelectorAll("input[id], select[id], textarea[id]").forEach((el) => {
      if (el.closest("#official-print-document")) return;

      if (el.type === "checkbox" || el.type === "radio") {
        el.checked = false;
      } else if (el.tagName === "SELECT") {
        el.selectedIndex = 0;
      } else if (el.type === "number") {
        el.value = "0";
      } else {
        el.value = "";
      }
    });

    document
      .querySelectorAll('#main-workspace input[type="checkbox"], #main-workspace input[type="radio"]')
      .forEach((box) => {
        box.checked = false;
      });

    document.querySelectorAll("#s3-material-rows .resource-item").forEach((row) => {
      const activeBox = row.querySelector(".res-active");
      const valInput = row.querySelector(".res-val");
      if (activeBox) activeBox.checked = false;
      if (valInput) valInput.value = "0";
    });

    const householdTbody = document.querySelector("#s0-household-tbody");
    if (householdTbody) {
      householdTbody.innerHTML = "";
      householdTbody.appendChild(createHouseholdRowElement());
    }

    const customExpensesList = document.querySelector("#custom-expenses-list");
    if (customExpensesList) {
      customExpensesList.innerHTML = "";
    }

    const reducibleExpensesList = document.querySelector("#reducible-expenses-list");
    if (reducibleExpensesList) {
      reducibleExpensesList.innerHTML = "";
      reducibleExpensesList.appendChild(createReducibleExpenseRowElement());
    }

    const skillsTbody = document.querySelector("#s3-skills-tbody");
    if (skillsTbody) {
      skillsTbody.innerHTML = "";
      skillsTbody.appendChild(createSkillRowElement());
    }

    const actionsTbody = document.querySelector("#s4-actions-tbody");
    if (actionsTbody) {
      actionsTbody.innerHTML = "";
      actionsTbody.appendChild(createActionRowElement());
    }

    this.hideAllDateBubbles();
    this.applyDateMinimums();

    const statusEl = document.querySelector("#autosave-indicator");
    if (statusEl) {
      statusEl.textContent = "Plan cleared · Draft ready";
    }

    const finalStatusEl = document.querySelector("#s6-final-status");
    if (finalStatusEl) {
      finalStatusEl.textContent = "Ready to review and finalize";
    }

    const fileBadgeEl = document.querySelector("#file-status-badge");
    if (fileBadgeEl) {
      fileBadgeEl.textContent = "In Progress";
    }

    this.syncAllViews();
    this.wizard.goToStep(0);
  }

  bindNavigationEvents() {
    document.querySelectorAll(".stepper-item").forEach((item) => {
      item.addEventListener("click", () => {
        const step = Number.parseInt(item.dataset.step, 10);
        if (Number.isFinite(step)) {
          this.wizard.goToStep(step);
        }
      });
    });

    document.querySelectorAll(".btn-nav-next[data-next]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const nextStep = Number.parseInt(btn.dataset.next, 10);
        if (Number.isFinite(nextStep)) {
          this.wizard.goToStep(nextStep);
        }
      });
    });

    document.querySelectorAll(".btn-nav-prev[data-prev]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const prevStep = Number.parseInt(btn.dataset.prev, 10);
        if (Number.isFinite(prevStep)) {
          this.wizard.goToStep(prevStep);
        }
      });
    });

    const jumpStep2Btn = document.querySelector("#btn-jump-step2");
    if (jumpStep2Btn) {
      jumpStep2Btn.addEventListener("click", () => this.wizard.goToStep(2));
    }
  }

  bindDynamicRowEvents() {
    document.querySelector("#btn-add-household")?.addEventListener("click", () => {
      const tbody = document.querySelector("#s0-household-tbody");
      if (tbody) {
        tbody.appendChild(createHouseholdRowElement());
        this.syncAllViews();
        this.scheduleAutosave();
      }
    });

    document.querySelector("#btn-add-expense")?.addEventListener("click", () => {
      const container = document.querySelector("#custom-expenses-list");
      if (container) {
        container.appendChild(createCustomExpenseRowElement());
        this.syncAllViews();
        this.scheduleAutosave();
      }
    });

    document.querySelector("#btn-add-reducible-expense")?.addEventListener("click", () => {
      const container = document.querySelector("#reducible-expenses-list");
      if (container) {
        container.appendChild(createReducibleExpenseRowElement());
        this.syncAllViews();
        this.scheduleAutosave();
      }
    });

    document.querySelector("#btn-add-skill")?.addEventListener("click", () => {
      const tbody = document.querySelector("#s3-skills-tbody");
      if (tbody) {
        tbody.appendChild(createSkillRowElement());
        this.syncAllViews();
        this.scheduleAutosave();
      }
    });

    document.querySelector("#btn-add-action")?.addEventListener("click", () => {
      const tbody = document.querySelector("#s4-actions-tbody");
      if (tbody) {
        const row = createActionRowElement();
        const dateInput = row.querySelector(".act-date");
        if (dateInput) dateInput.removeAttribute("min");
        tbody.appendChild(row);
        this.syncAllViews();
        this.scheduleAutosave();
      }
    });

    document.addEventListener("click", (event) => {
      const delBtn = event.target.closest(".btn-row-del");
      if (!delBtn) return;

      const row = delBtn.closest("tr, .custom-exp-row, .red-exp-row");
      const parent = row?.parentElement;
      if (!row || !parent) return;

      if (parent.id === "reducible-expenses-list" && parent.children.length <= 1) {
        row.querySelectorAll("input").forEach((field) => {
          if (field.type === "number") field.value = "0";
          else field.value = "";
        });
      } else if (parent.tagName === "TBODY" && parent.children.length <= 1) {
        row.querySelectorAll("input, select").forEach((field) => {
          if (field.type === "number") field.value = "0";
          else if (field.tagName === "SELECT") field.selectedIndex = 0;
          else field.value = "";
        });
      } else {
        row.remove();
      }

      this.hideAllDateBubbles();
      this.syncAllViews();
      this.scheduleAutosave();
    });
  }

  bindInputEvents() {
    document.addEventListener("input", (event) => {
      const target = event.target;
      this.validateFieldInput(target, { checkPastDate: false });
      if (target instanceof HTMLInputElement && (target.type === "checkbox" || target.type === "radio")) {
        this.syncAllViews();
      }
      this.scheduleAutosave();
    });

    document.addEventListener("change", (event) => {
      this.validateFieldInput(event.target, { checkPastDate: false });
      this.syncAllViews();
      this.scheduleAutosave();
    });

    document.addEventListener("focusout", (event) => {
      this.validateFieldInput(event.target, { checkPastDate: true });
      this.syncAllViews();
    });

    window.addEventListener("scroll", () => {
      if (this.activeDateInput) {
        this.positionDateBubble(this.activeDateInput);
      }
    }, true);

    window.addEventListener("resize", () => {
      if (this.activeDateInput) {
        this.positionDateBubble(this.activeDateInput);
      }
    });
  }

  bindActionButtons() {
    document.querySelector("#btn-new-tip")?.addEventListener("click", () => {
      try {
        if (typeof this.wizard.cycleTip === "function") {
          this.wizard.cycleTip();
        }
      } catch {
        // Keep button responsive even if tip cycling encounters an issue
      }
    });

    document.querySelector("#btn-call-specialist")?.addEventListener("click", () => {
      this.handleSpecialistCall();
    });

    document.querySelector("#btn-msg-specialist")?.addEventListener("click", () => {
      this.handleSpecialistMessage();
    });

    document.querySelector("#btn-reset-plan")?.addEventListener("click", () => {
      this.resetPlan();
    });

    document.querySelector("#btn-finalize-plan")?.addEventListener("click", () => {
      const result = this.wizard.finalizePlan();
      this.scheduleAutosave({ finalized: Boolean(result?.valid) });
    });

    document.querySelector("#link-top")?.addEventListener("click", (event) => {
      event.preventDefault();
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  bindPrintEvents() {
    const preparePrintView = () => {
      this.hideAllDateBubbles();
      this.syncAllViews();
      populateOfficialPrintForm();
    };

    const triggerOfficialPrint = (event) => {
      if (event) event.preventDefault();
      if (this.isPrinting) return;
      this.isPrinting = true;
      preparePrintView();
      window.print();
      window.setTimeout(() => {
        this.isPrinting = false;
      }, 250);
    };

    window.addEventListener("beforeprint", () => {
      preparePrintView();
    });

    window.addEventListener("afterprint", () => {
      this.isPrinting = false;
    });

    document.querySelector("#btn-print-view")?.addEventListener("click", triggerOfficialPrint);
    document.querySelector("#btn-footer-print")?.addEventListener("click", triggerOfficialPrint);
  }

  collectFormState() {
    const val = (sel) => document.querySelector(sel)?.value ?? "";
    const checked = (sel) => Boolean(document.querySelector(sel)?.checked);

    const fields = {};
    document.querySelectorAll("input[id], select[id], textarea[id]").forEach((el) => {
      if (el.closest("#official-print-document")) return;
      fields[el.id] = el.type === "checkbox" ? el.checked : el.value;
    });

    const immediateNeeds = Array.from(document.querySelectorAll(".imm-chip:checked")).map(
      (cb) => cb.value
    );
    const longTermNeeds = Array.from(document.querySelectorAll(".lt-chip:checked")).map(
      (cb) => cb.value
    );

    const materialResources = Array.from(document.querySelectorAll("#s3-material-rows .resource-item")).map(
      (row) => ({
        active: Boolean(row.querySelector(".res-active")?.checked),
        value: row.querySelector(".res-val")?.value ?? "0"
      })
    );

    const supportNetwork = Array.from(document.querySelectorAll(".net-check:checked")).map(
      (cb) => cb.value
    );

    const serviceIdeas = Array.from(document.querySelectorAll(".srv-check:checked")).map(
      (cb) => cb.value
    );

    const householdRows = Array.from(document.querySelectorAll("#s0-household-tbody tr")).map((tr) => ({
      name: tr.querySelector(".hh-name")?.value ?? "",
      rel: tr.querySelector(".hh-rel")?.value ?? "",
      age: tr.querySelector(".hh-age")?.value ?? "",
      occ: tr.querySelector(".hh-occ")?.value ?? ""
    }));

    const customExpenses = Array.from(document.querySelectorAll(".custom-exp-row")).map((row) => ({
      label: row.querySelector(".custom-exp-label")?.value ?? "",
      amount: row.querySelector(".custom-exp-amount")?.value ?? "0"
    }));

    const reducibleExpenses = Array.from(document.querySelectorAll(".red-exp-row")).map((row) => ({
      label: row.querySelector(".red-exp-label")?.value ?? "",
      amount: row.querySelector(".red-exp-amount")?.value ?? "0"
    }));

    const skills = Array.from(document.querySelectorAll("#s3-skills-tbody tr")).map((tr) => ({
      name: tr.querySelector(".skill-name")?.value ?? "",
      avail: tr.querySelector(".skill-avail")?.value ?? "",
      pot: tr.querySelector(".skill-pot")?.value ?? "0"
    }));

    const actions = Array.from(document.querySelectorAll("#s4-actions-tbody tr")).map((tr) => ({
      task: tr.querySelector(".act-task")?.value ?? "",
      owner: tr.querySelector(".act-owner")?.value ?? "",
      date: tr.querySelector(".act-date")?.value ?? "",
      status: tr.querySelector(".act-status")?.value ?? "In Progress"
    }));

    return {
      currentStep: this.wizard.currentStep,
      finalized: this.wizard.finalized,
      fields,
      immediateNeeds,
      longTermNeeds,
      materialResources,
      supportNetwork,
      serviceIdeas,
      householdRows,
      customExpenses,
      reducibleExpenses,
      skills,
      actions,
      meta: {
        memberName: val("#s0-fullname"),
        startDate: val("#s0-start-date"),
        ward: val("#s0-ward"),
        stake: val("#s0-stake"),
        specialist: val("#s0-specialist"),
        confirmAccurate: checked("#s6-confirm-accurate"),
        confirmFollowup: checked("#s6-confirm-followup")
      }
    };
  }

  applySavedState(state) {
    if (!state || typeof state !== "object") return;

    if (Array.isArray(state.householdRows) && state.householdRows.length > 0) {
      const tbody = document.querySelector("#s0-household-tbody");
      if (tbody) {
        tbody.innerHTML = "";
        state.householdRows.forEach((item) => {
          const tr = createHouseholdRowElement();
          tr.querySelector(".hh-name").value = item.name ?? "";
          tr.querySelector(".hh-rel").value = item.rel ?? "";
          tr.querySelector(".hh-age").value = item.age ?? "";
          tr.querySelector(".hh-occ").value = item.occ ?? "";
          tbody.appendChild(tr);
        });
      }
    }

    if (Array.isArray(state.customExpenses) && state.customExpenses.length > 0) {
      const container = document.querySelector("#custom-expenses-list");
      if (container) {
        container.innerHTML = "";
        state.customExpenses.forEach((item) => {
          const row = createCustomExpenseRowElement();
          row.querySelector(".custom-exp-label").value = item.label ?? "";
          row.querySelector(".custom-exp-amount").value = item.amount ?? "0";
          container.appendChild(row);
        });
      }
    }

    if (Array.isArray(state.reducibleExpenses) && state.reducibleExpenses.length > 0) {
      const container = document.querySelector("#reducible-expenses-list");
      if (container) {
        container.innerHTML = "";
        state.reducibleExpenses.forEach((item) => {
          const row = createReducibleExpenseRowElement();
          row.querySelector(".red-exp-label").value = item.label ?? "";
          row.querySelector(".red-exp-amount").value = item.amount ?? "0";
          container.appendChild(row);
        });
      }
    }

    if (Array.isArray(state.materialResources)) {
      const rows = document.querySelectorAll("#s3-material-rows .resource-item");
      state.materialResources.forEach((item, idx) => {
        const row = rows[idx];
        if (!row) return;
        const activeBox = row.querySelector(".res-active");
        const valInput = row.querySelector(".res-val");
        if (activeBox) activeBox.checked = Boolean(item.active);
        if (valInput) valInput.value = item.value ?? "0";
      });
    }

    if (Array.isArray(state.skills) && state.skills.length > 0) {
      const tbody = document.querySelector("#s3-skills-tbody");
      if (tbody) {
        tbody.innerHTML = "";
        state.skills.forEach((item) => {
          const tr = createSkillRowElement();
          tr.querySelector(".skill-name").value = item.name ?? "";
          tr.querySelector(".skill-avail").value = item.avail ?? "";
          tr.querySelector(".skill-pot").value = item.pot ?? "0";
          tbody.appendChild(tr);
        });
      }
    }

    if (Array.isArray(state.actions) && state.actions.length > 0) {
      const tbody = document.querySelector("#s4-actions-tbody");
      if (tbody) {
        tbody.innerHTML = "";
        state.actions.forEach((item) => {
          const tr = createActionRowElement();
          tr.querySelector(".act-task").value = item.task ?? "";
          tr.querySelector(".act-owner").value = item.owner ?? "";
          tr.querySelector(".act-date").value = item.date ?? "";
          if (item.status) tr.querySelector(".act-status").value = item.status;
          tbody.appendChild(tr);
        });
      }
    }

    if (state.fields && typeof state.fields === "object") {
      Object.entries(state.fields).forEach(([id, value]) => {
        const el = document.getElementById(id);
        if (!el) return;
        if (el.type === "checkbox") {
          el.checked = Boolean(value);
        } else {
          el.value = value ?? "";
        }
      });
    }

    if (Array.isArray(state.immediateNeeds)) {
      const selected = new Set(state.immediateNeeds);
      document.querySelectorAll(".imm-chip").forEach((cb) => {
        cb.checked = selected.has(cb.value);
      });
    }

    if (Array.isArray(state.longTermNeeds)) {
      const selected = new Set(state.longTermNeeds);
      document.querySelectorAll(".lt-chip").forEach((cb) => {
        cb.checked = selected.has(cb.value);
      });
    }

    if (Array.isArray(state.supportNetwork)) {
      const selected = new Set(state.supportNetwork);
      document.querySelectorAll(".net-check").forEach((cb) => {
        cb.checked = selected.has(cb.value);
      });
    }

    if (Array.isArray(state.serviceIdeas)) {
      const selected = new Set(state.serviceIdeas);
      document.querySelectorAll(".srv-check").forEach((cb) => {
        cb.checked = selected.has(cb.value);
      });
    }

    if (state.finalized) {
      this.wizard.finalizePlan();
    }
  }

  syncAllViews() {
    try {
      const memberName = document.querySelector("#s0-fullname")?.value ?? "";
      const startDate = document.querySelector("#s0-start-date")?.value ?? "";
      const ward = document.querySelector("#s0-ward")?.value ?? "";
      const stake = document.querySelector("#s0-stake")?.value ?? "";
      const specialist = document.querySelector("#s0-specialist")?.value ?? "";

      const extraDependents = Array.from(document.querySelectorAll("#s0-household-tbody tr"))
        .filter((tr) => {
          const nameVal = tr.querySelector(".hh-name")?.value.trim();
          const relVal = tr.querySelector(".hh-rel")?.value.trim();
          const ageVal = tr.querySelector(".hh-age")?.value.trim();
          return Boolean(nameVal || relVal || (ageVal && Number(ageVal) > 0));
        }).length;

      const householdCount = (memberName.trim() ? 1 : 0) + extraDependents;

      renderContextHeaders({
        memberName,
        startDate,
        ward,
        stake,
        specialist,
        householdCount: Math.max(1, householdCount)
      });

      const needsGapAmounts = Array.from(document.querySelectorAll(".s1-calc")).map(
        (inp) => Number.parseFloat(inp.value) || 0
      );
      const immediateCount = document.querySelectorAll(".imm-chip:checked").length;
      const longTermCount = document.querySelectorAll(".lt-chip:checked").length;

      renderNeedsSummary(
        calculateNeedsSummary({
          gapAmounts: needsGapAmounts,
          immediateCount,
          longTermCount
        })
      );

      const incomeAmounts = Array.from(document.querySelectorAll(".inc-input")).map(
        (inp) => Number.parseFloat(inp.value) || 0
      );
      const baseExpenseAmounts = Array.from(document.querySelectorAll(".exp-input")).map(
        (inp) => Number.parseFloat(inp.value) || 0
      );
      const customExpenseAmounts = Array.from(document.querySelectorAll(".custom-exp-amount")).map(
        (inp) => Number.parseFloat(inp.value) || 0
      );

      const budgetSummary = calculateBudgetSummary({
        incomeAmounts,
        expenseAmounts: [...baseExpenseAmounts, ...customExpenseAmounts]
      });
      renderBudgetSummary(budgetSummary);

      const reducibleSum = Array.from(document.querySelectorAll(".red-exp-amount")).reduce(
        (acc, inp) => {
          const val = Number.parseFloat(inp.value);
          return acc + (Number.isFinite(val) && val > 0 ? val : 0);
        },
        0
      );
      renderReducibleExpensesTotal(reducibleSum);

      const materialItems = Array.from(document.querySelectorAll("#s3-material-rows .resource-item")).map(
        (row) => ({
          active: Boolean(row.querySelector(".res-active")?.checked),
          value: Number.parseFloat(row.querySelector(".res-val")?.value) || 0
        })
      );
      const skillPotentials = Array.from(document.querySelectorAll("#s3-skills-tbody .skill-pot")).map(
        (inp) => Number.parseFloat(inp.value) || 0
      );
      const supportCount = document.querySelectorAll(".net-check:checked").length;

      renderResourcesSummary(
        calculateResourcesSummary({
          materialItems,
          skillPotentials,
          supportCount
        })
      );

      const goalTitle = document.querySelector("#s4-p1-goal")?.value ?? "";
      const goalTarget = Number.parseFloat(document.querySelector("#s4-p1-target")?.value) || 0;
      const serviceHours = Number.parseFloat(document.querySelector("#s5-hours")?.value) || 0;
      const serviceDescription = document.querySelector("#s5-agreed-desc")?.value ?? "";
      const mentorName = document.querySelector("#s4-mentor")?.value ?? "";
      const followUpFrequency = document.querySelector("#s4-check-freq")?.value ?? "";

      renderExecutiveSummary({
        budget: budgetSummary,
        goalTitle,
        goalTarget,
        serviceHours,
        serviceDescription,
        mentorName,
        followUpFrequency
      });
    } catch {
      // Prevent view sync issues from blocking UI interactions
    }
  }

  scheduleAutosave(extra = {}) {
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => {
      try {
        const snapshot = {
          ...this.collectFormState(),
          ...extra
        };
        const result = this.storage.savePlan(snapshot);
        const indicator = document.querySelector("#autosave-indicator");
        if (indicator && result.success) {
          indicator.textContent = this.storage.formatSavedStatus(result.savedAt);
        }
      } catch {
        // Ignore autosave errors during partial edits
      }
    }, AUTOSAVE_DELAY_MS);
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const app = new SelfRelianceApp();
  app.init();
});