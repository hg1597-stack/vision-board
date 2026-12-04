(function () {
  "use strict";

  const app = document.querySelector("#app");
  const views = new Map(
    Array.from(document.querySelectorAll("[data-view]")).map((view) => [view.dataset.view, view]),
  );
  const bootText = document.querySelector("#bootText");
  const titleBlock = document.querySelector("#titleBlock");
  const startButton = document.querySelector("#startButton");
  const questionText = document.querySelector("#questionText");
  const identityForm = document.querySelector("#identityForm");
  const nameInput = document.querySelector("#nameInput");
  const confirmButton = document.querySelector("#confirmButton");
  const statusText = document.querySelector("#statusText");
  const successText = document.querySelector("#successText");
  const appViewShell = document.querySelector("#appViewShell");
  const muteButton = document.querySelector("#muteButton");
  const rebootButton = document.querySelector("#rebootButton");

  const BOOT_LINES = [
    "SYSTEM BOOT...",
    "MEMORY CHECK  64KB OK",
    "LOADING PIXEL OCEAN...",
    "SHIP FINANCE QUEST READY",
  ];
  const QUESTION = "당신은 누구입니까?";
  const SUCCESS_TEMPLATE = "신원 확인 완료. 환영합니다, {name} 님!";
  const TYPE_DELAY = 38;
  const ROUTES = {
    menu: "#/menu",
    stages: "#/stages",
    menuPage: (page) => `#/menu/${page}`,
    stage0: "#/stage/0",
    stage1Intro: "#/stage/1/intro",
    stage1Todo: "#/stage/1/todo",
    stage1Diagram: "#/stage/1/diagram",
    stage1Faq: "#/stage/1/faq",
    stage2Hub: "#/stage2",
    stage2Contracts: "#/stage2/contracts",
    stage2Advice: "#/stage2/advice",
    stage2Contract: (contractId, pageNumber) => `#/stage2/contracts/${contractId}/${pageNumber}`,
    stage3Hub: "#/stage3",
    stage4Hub: "#/stage4",
    stage4Room: (roomId, itemNo = "") => `#/stage4/${roomId}${itemNo ? `/${itemNo}` : ""}`,
    stage3B3: (docId, page = 1) => `#/stage3/b3/${encodeURIComponent(docId)}/${page}`,
    stage3Room: (roomId, docId = "") => `#/stage3/${roomId}${docId ? `/${encodeURIComponent(docId)}` : ""}`,
  };
  const STORAGE_KEYS = {
    lastPath: "hsb-manual-last-path",
    menuPage: "hsb-manual-menu-page",
    stage4Zone: (zoneId) => `hsb-manual-stage4-zone-${zoneId}`,
    stage4Item: (zoneId, itemNo) => `hsb-manual-stage4-item-${zoneId}-${itemNo}`,
    stage4Todo: (zoneId, itemNo, todoIndex) => `hsb-manual-stage4-todo-${zoneId}-${itemNo}-${todoIndex}`,
    visitedStage: (stageId) => `hsb-manual-visited-stage-${stageId}`,
    visitedNpc: (npcId) => `hsb-manual-visited-npc-${npcId}`,
    checklist: (stageId, itemId) => `hsb-manual-check-${stageId}-${itemId}`,
    stage3Task: (floorId, docId, taskIndex) => `hsb-manual-stage3-task-${floorId}-${docId}-${taskIndex}`,
  };
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const state = {
    activeView: "boot",
    startReady: false,
    muted: false,
    audioContext: null,
    typedToken: 0,
    processing: false,
    unlocked: false,
    manual: null,
    route: "",
    routeHistory: [],
    lockDialog: null,
    stage1IntroPage: 0,
    diagramStep: 0,
    diagramMode: "tour",
    showBondOption: false,
    activeNodeId: "",
    openFaqId: "",
    stage3TaskPages: {},
    stage3Toast: "",
    stage3OpenAi: null,
    stage3RoutePage: 0,
  };

  function showView(name) {
    state.activeView = name;
    views.forEach((view, viewName) => {
      view.classList.toggle("view-active", viewName === name);
    });
  }

  function wait(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, reducedMotion ? Math.min(ms, 80) : ms));
  }

  async function typeText(element, text, delay = TYPE_DELAY) {
    const token = ++state.typedToken;
    element.classList.remove("typing-done");
    element.textContent = "";

    for (const char of text) {
      if (token !== state.typedToken) return;
      element.textContent += char;
      await wait(delay);
    }

    element.classList.add("typing-done");
  }

  async function bootSequence() {
    state.startReady = false;
    state.unlocked = false;
    state.manual = null;
    state.route = "";
    state.routeHistory = [];
    app.classList.remove("boot-complete", "glitching", "powering-off");
    rebootButton.classList.remove("is-visible");
    titleBlock.classList.add("is-hidden");
    startButton.disabled = true;
    showView("boot");

    await typeText(bootText, BOOT_LINES.join("\n"), reducedMotion ? 1 : 32);
    app.classList.add("boot-complete");
    await wait(260);
    titleBlock.classList.remove("is-hidden");
    playBootChime();
    await wait(260);
    state.startReady = true;
    startButton.disabled = false;
    startButton.focus({ preventScroll: true });
  }

  async function openIdentityScreen() {
    if (!state.startReady || state.activeView !== "boot") return;
    playSelect();
    showView("identity");
    statusText.textContent = "";
    nameInput.value = "";
    nameInput.disabled = true;
    confirmButton.disabled = true;
    await typeText(questionText, QUESTION, reducedMotion ? 1 : 45);
    nameInput.disabled = false;
    confirmButton.disabled = false;
    nameInput.focus({ preventScroll: true });
  }

  function normalizeName(value) {
    return String(value || "").replace(/\s+/g, "");
  }

  async function verifyIdentity(event) {
    event.preventDefault();
    if (state.processing) return;

    const normalizedName = normalizeName(nameInput.value);
    if (!normalizedName) {
      statusText.textContent = "이름을 입력해 주세요.";
      playErrorBeep();
      return;
    }

    state.processing = true;
    nameInput.disabled = true;
    confirmButton.disabled = true;
    statusText.textContent = "암호화된 매뉴얼 키 확인 중...";

    try {
      const manual = await decryptManual(normalizedName);
      await handleSuccess(normalizedName, manual);
    } catch (error) {
      console.warn("Identity check failed:", error);
      await handleDenied();
    } finally {
      state.processing = false;
    }
  }

  async function decryptManual(name) {
    const encrypted = window.ENCRYPTED_MANUAL;
    const subtle = window.crypto && window.crypto.subtle;

    if (!encrypted || !subtle) {
      throw new Error("Encrypted content or Web Crypto API is unavailable.");
    }

    const passwordBytes = new TextEncoder().encode(name);
    const iterations = encrypted.kdf.iterations;

    for (const recipient of encrypted.recipients) {
      try {
        const wrappingKey = await deriveWrappingKey(passwordBytes, recipient.salt, iterations);
        const rawDataKey = await subtle.decrypt(
          { name: "AES-GCM", iv: b64ToBytes(recipient.iv) },
          wrappingKey,
          b64ToBytes(recipient.wrappedKey),
        );
        const dataKey = await subtle.importKey("raw", rawDataKey, "AES-GCM", false, ["decrypt"]);
        const plaintext = await subtle.decrypt(
          { name: "AES-GCM", iv: b64ToBytes(encrypted.payload.iv) },
          dataKey,
          b64ToBytes(encrypted.payload.ciphertext),
        );

        return JSON.parse(new TextDecoder().decode(plaintext));
      } catch (error) {
        // A wrong name should fail every wrapped data key without revealing which one matched.
      }
    }

    throw new Error("No wrapped key could be opened.");
  }

  async function deriveWrappingKey(passwordBytes, salt, iterations) {
    const baseKey = await window.crypto.subtle.importKey("raw", passwordBytes, "PBKDF2", false, ["deriveKey"]);
    return window.crypto.subtle.deriveKey(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        salt: b64ToBytes(salt),
        iterations,
      },
      baseKey,
      { name: "AES-GCM", length: 256 },
      false,
      ["decrypt"],
    );
  }

  function b64ToBytes(value) {
    const binary = window.atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  }

  async function handleSuccess(name, manual) {
    playLevelUp();
    successText.textContent = SUCCESS_TEMPLATE.replace("{name}", name);
    state.manual = normalizeManual(manual);
    state.unlocked = true;
    showView("success");
    await wait(1450);
    openManualApp();
  }

  function normalizeManual(manual) {
    return {
      appTitle: manual.appTitle || "할 수 있다!! 선박금융!!",
      menu: manual.menu || {},
      stages: Array.isArray(manual.stages) ? manual.stages : [],
    };
  }

  function openManualApp() {
    showView("manual");
    const savedPath = safeGet(STORAGE_KEYS.lastPath);
    const currentHash = window.location.hash;
    const initialRoute = getValidRoute(currentHash) || getValidRoute(savedPath) || ROUTES.menu;
    window.history.replaceState({ hsb: "base" }, "", initialRoute);
    window.history.pushState({ hsb: "app" }, "", initialRoute);
    state.route = "";
    renderRoute(initialRoute);
  }

  function navigate(route, options = {}) {
    const validRoute = getValidRoute(route) || ROUTES.menu;
    if (!options.replace && state.route && state.route !== validRoute) {
      state.routeHistory.push(state.route);
    }

    if (window.location.hash === validRoute) {
      renderRoute(validRoute);
      return;
    }

    if (options.replace) {
      window.location.replace(validRoute);
    } else {
      window.location.hash = validRoute;
    }

    if (options.silent) {
      renderRoute(validRoute);
    }
  }

  function getValidRoute(route) {
    if (!state.manual || !route) return null;
    const normalized = route.startsWith("#/") ? route : `#/${String(route).replace(/^#?\/?/, "")}`;
    const stage0 = getStage("stage-0");
    const stage1 = getStage("stage-1");
    const stage2 = getStage("stage-2");
    const stage3 = getStage("stage-3");
    const stage4 = getStage("stage-4");
    if (normalized === ROUTES.stages) return ROUTES.menuPage(getSavedMenuPage());
    const menuMatch = normalized.match(/^#\/menu\/([0-9]+)$/);
    if (menuMatch) return Number(menuMatch[1]) >= 1 && Number(menuMatch[1]) <= getMenuPageCount() ? normalized : ROUTES.menuPage(getSavedMenuPage());
    if (!stage0 && !stage1 && !stage2 && !stage3 && !stage4) return normalized === ROUTES.menu ? normalized : null;

    if (normalized === ROUTES.menu || (stage0 && normalized === ROUTES.stage0)) {
      return normalized;
    }

    if (stage4 && getStage4RouteInfo(normalized)) {
      return normalized;
    }

    if (stage1 && getStage1TabFromRoute(normalized)) {
      return normalized;
    }

    if (stage2 && getStage2RouteInfo(normalized)) {
      return normalized;
    }

    if (stage3 && getStage3RouteInfo(normalized)) {
      return normalized;
    }

    const companyMatch = normalized.match(/^#\/stage\/0\/company\/([^/]+)$/);
    if (companyMatch && getCompany(companyMatch[1])) {
      return normalized;
    }

    const npcMatch = normalized.match(/^#\/stage\/0\/company\/([^/]+)\/npc\/([^/]+)$/);
    if (npcMatch) {
      const company = getCompany(npcMatch[1]);
      if (company && getNpc(company, npcMatch[2])) return normalized;
    }

    return null;
  }

  function renderRoute(route) {
    if (!state.unlocked || !state.manual) return;
    const validRoute = getValidRoute(route) || ROUTES.menu;
    state.route = validRoute;
    safeSet(STORAGE_KEYS.lastPath, validRoute);

    appViewShell.replaceChildren();
    if (validRoute === ROUTES.menu) renderMenu();
    else if (validRoute.startsWith("#/menu/")) renderStageSelect(Number(validRoute.split("/")[2]));
    else if (validRoute === ROUTES.stage0) renderStage0();
    else if (validRoute.startsWith("#/stage/1/")) renderStage1(validRoute);
    else if (validRoute.startsWith("#/stage2")) renderStage2(validRoute);
    else if (validRoute.startsWith("#/stage3")) renderStage3(validRoute);
    else if (validRoute.startsWith("#/stage4")) renderStage4(validRoute);
    else if (validRoute.includes("/npc/")) renderNpcRoute(validRoute);
    else renderCompanyRoute(validRoute);

    showView("manual");
    focusFirstRouteControl();
  }

  function renderMenu() {
    const savedPath = getValidRoute(safeGet(STORAGE_KEYS.lastPath));
    const card = createPanel("main-menu-card");
    card.append(
      createKicker("MAIN MENU"),
      createTitle(state.manual.appTitle),
      createParagraph(state.manual.menu.subtitle || "레트로 선박금융 업무 매뉴얼"),
    );

    const actions = el("div", "menu-actions");
    actions.append(
      createActionButton(state.manual.menu.stageSelectLabel || "스테이지 선택", () => navigate(ROUTES.menuPage(getSavedMenuPage()))),
      createActionButton(state.manual.menu.startLabel || "튜토리얼 마을로 출항", () => navigate(ROUTES.stage0)),
    );

    if (savedPath && savedPath !== ROUTES.menu) {
      actions.append(createActionButton("마지막 위치에서 계속", () => navigate(savedPath), "ghost-button"));
    }

    card.append(actions, createHint("Esc: 메뉴에서는 대기 / 방향키: 버튼 이동 / Enter: 선택"));
    appViewShell.append(card);
  }

  function getMenuPageCount() {
    return Math.max(1, ...state.manual.stages.map((stage) => Number(stage.menuPage) || 1));
  }

  function getSavedMenuPage() {
    const saved = Number(safeGet(STORAGE_KEYS.menuPage));
    return Number.isInteger(saved) && saved >= 1 && saved <= getMenuPageCount() ? saved : 1;
  }

  function menuRouteForStage(stageId) {
    const stage = getStage(stageId);
    return ROUTES.menuPage((stage && Number(stage.menuPage)) || 1);
  }

  function renderStageSelect(page = 1) {
    const pageCount = getMenuPageCount();
    safeSet(STORAGE_KEYS.menuPage, String(page));
    const wrapper = createRouteLayout("스테이지 선택");
    wrapper.classList.add("menu-pager-panel");
    const grid = el("div", "stage-grid");
    const stages = state.manual.stages.filter((stage) => (Number(stage.menuPage) || 1) === page);
    for (const stage of stages) {
      const visited = safeGet(STORAGE_KEYS.visitedStage(stage.id)) === "1";
      const targetRoute = getStageDefaultRoute(stage.id);
      const button = createActionButton("", () => navigate(targetRoute || ROUTES.menuPage(page)), "stage-card");
      button.disabled = !targetRoute;
      button.innerHTML = "";
      button.append(
        createKicker(stage.number || stage.id),
        el("strong", "stage-card-title", stage.title || ""),
        createParagraph(stage.subtitle || ""),
        el("span", visited ? "visit-badge visited" : "visit-badge", visited ? "VISITED" : "READY"),
      );
      grid.append(button);
    }

    const pager = el("nav", "menu-pager");
    pager.setAttribute("aria-label", "스테이지 페이지");
    const prev = createActionButton("[◀]", () => navigate(ROUTES.menuPage(page - 1), { replace: true }), "ghost-button");
    prev.disabled = page <= 1;
    prev.setAttribute("aria-label", "이전 스테이지 페이지");
    const next = createActionButton("[▶]", () => navigate(ROUTES.menuPage(page + 1), { replace: true }), "ghost-button");
    next.disabled = page >= pageCount;
    next.setAttribute("aria-label", "다음 스테이지 페이지");
    const indicator = el("span", "menu-page-indicator", `${page} / ${pageCount}`);
    indicator.setAttribute("aria-live", "polite");
    pager.append(prev, indicator, next);

    wrapper.append(grid, pager);
    attachMenuSwipe(wrapper, page, pageCount);
    appViewShell.append(wrapper);
  }

  function attachMenuSwipe(target, page, pageCount) {
    let startX = 0;
    let startY = 0;
    target.addEventListener("touchstart", (event) => {
      const touch = event.changedTouches[0];
      startX = touch.clientX;
      startY = touch.clientY;
    }, { passive: true });
    target.addEventListener("touchend", (event) => {
      const touch = event.changedTouches[0];
      const dx = touch.clientX - startX;
      const dy = touch.clientY - startY;
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      const nextPage = page + (dx < 0 ? 1 : -1);
      const blockClick = (clickEvent) => {
        clickEvent.stopPropagation();
        clickEvent.preventDefault();
      };
      document.addEventListener("click", blockClick, true);
      window.setTimeout(() => document.removeEventListener("click", blockClick, true), 450);
      if (nextPage >= 1 && nextPage <= pageCount) navigate(ROUTES.menuPage(nextPage), { replace: true });
    }, { passive: true });
  }

  function renderStage0() {
    const stage = getStage0();
    safeSet(STORAGE_KEYS.visitedStage(stage.id), "1");

    const wrapper = createRouteLayout(`${stage.number} ${stage.title}`);
    const intro = el("section", "village-intro");
    intro.append(createKicker("TUTORIAL VILLAGE"), createTitle(stage.subtitle || stage.title));
    for (const paragraph of stage.intro.paragraphs || []) {
      intro.append(createParagraph(paragraph));
    }

    const companyGrid = el("section", "company-grid");
    companyGrid.append(el("h3", "section-title", stage.playerIntroHeading || "플레이어 소개"));
    for (const company of stage.companies || []) {
      const button = createActionButton("", () => navigate(companyRoute(company.id)), "company-tile");
      button.innerHTML = "";
      button.append(
        el("span", "company-icon", company.badge || "▣"),
        el("strong", "company-name", company.name),
        el("span", "company-role", company.role || ""),
      );
      companyGrid.append(button);
    }

    wrapper.append(intro, companyGrid, createHint(stage.gameHint || ""));
    appViewShell.append(wrapper);
  }

  function renderCompanyRoute(route) {
    const companyId = route.match(/^#\/stage\/0\/company\/([^/]+)$/)[1];
    renderCompany(companyId);
  }

  function renderCompany(companyId) {
    const company = getCompany(companyId);
    const stage = getStage0();
    const wrapper = createRouteLayout(company.name);
    const split = el("div", "village-split");

    const notes = el("section", "notice-board");
    notes.append(createKicker(company.role || stage.title), el("h3", "section-title", company.heading || "업무 시 유의사항"));
    for (const paragraph of company.notes || []) {
      notes.append(createParagraph(paragraph));
    }

    const npcs = el("section", "npc-board");
    npcs.append(el("h3", "section-title", "NPC 카드"));
    for (const npc of company.npcs || []) {
      const card = createActionButton("", () => navigate(npcRoute(company.id, npc.id)), "npc-card");
      card.innerHTML = "";
      const visited = safeGet(STORAGE_KEYS.visitedNpc(npc.id)) === "1";
      const avatar = el("div", "npc-avatar");
      avatar.innerHTML = createPixelAvatar(npc.seed || npc.id, npc.color || "#81ff74");
      card.append(
        avatar,
        el("strong", "npc-name", npc.name),
        el("span", "npc-meta", npc.group || npc.subtitle || ""),
        el("span", visited ? "visit-badge visited" : "visit-badge", visited ? "VISITED" : "NEW"),
      );
      npcs.append(card);
    }

    split.append(notes, npcs);
    wrapper.append(split);
    appViewShell.append(wrapper);
  }

  function renderNpcRoute(route) {
    const match = route.match(/^#\/stage\/0\/company\/([^/]+)\/npc\/([^/]+)$/);
    const company = getCompany(match[1]);
    const npc = getNpc(company, match[2]);
    safeSet(STORAGE_KEYS.visitedNpc(npc.id), "1");

    const wrapper = createRouteLayout("NPC 도감");
    const dex = el("article", "npc-dex");
    const avatar = el("div", "npc-avatar large-avatar");
    avatar.innerHTML = createPixelAvatar(npc.seed || npc.id, npc.color || "#81ff74");

    const copy = el("div", "npc-dex-copy");
    copy.append(
      createKicker(company.name),
      createTitle(npc.name),
      createParagraph(npc.group || npc.subtitle || ""),
    );
    for (const paragraph of npc.description || []) {
      copy.append(createParagraph(paragraph));
    }

    dex.append(avatar, copy);
    wrapper.append(dex);
    appViewShell.append(wrapper);
  }

  function renderStage1(route) {
    const stage = getStage1();
    const activeTab = getStage1TabFromRoute(route) || "intro";
    safeSet(STORAGE_KEYS.visitedStage(stage.id), "1");

    const wrapper = createRouteLayout(`${stage.number} ${stage.title}`);
    wrapper.classList.add("stage1-panel");
    wrapper.append(createStage1Tabs(stage, activeTab));

    if (activeTab === "intro") renderStage1Intro(stage, wrapper);
    else if (activeTab === "todo") renderStage1Todo(stage, wrapper);
    else if (activeTab === "diagram") renderStage1Diagram(stage, wrapper);
    else renderStage1Faq(stage, wrapper);

    appViewShell.append(wrapper);
  }

  function createStage1Tabs(stage, activeTab) {
    const tabs = el("div", "stage-tabs");
    for (const tab of stage.tabs || []) {
      const button = createActionButton(tab.label, () => navigate(stage1Route(tab.id)), "stage-tab");
      button.classList.toggle("is-active", tab.id === activeTab);
      tabs.append(button);
    }
    return tabs;
  }

  function renderStage1Intro(stage, wrapper) {
    const pages = stage.intro.pages || [];
    state.stage1IntroPage = clamp(state.stage1IntroPage, 0, Math.max(0, pages.length - 1));
    const page = pages[state.stage1IntroPage];
    const reader = el("section", "reader-card page-reader");
    reader.append(createKicker(stage.intro.title || "서문"));

    const pageBody = el("div", "reader-body page-flip");
    for (const block of page.blocks || []) {
      pageBody.append(renderContentBlock(block));
    }

    const controls = el("div", "pager-controls");
    const prev = createActionButton("[◀ 이전]", () => {
      state.stage1IntroPage = clamp(state.stage1IntroPage - 1, 0, pages.length - 1);
      renderRoute(state.route);
    }, "ghost-button");
    const next = createActionButton("[다음 ▶]", () => {
      state.stage1IntroPage = clamp(state.stage1IntroPage + 1, 0, pages.length - 1);
      renderRoute(state.route);
    }, "ghost-button");
    prev.disabled = state.stage1IntroPage === 0;
    next.disabled = state.stage1IntroPage === pages.length - 1;
    controls.append(prev, createPageDots(pages.length, state.stage1IntroPage), next);

    reader.append(pageBody, controls, createHint("좌우 화살표로 페이지를 넘길 수 있습니다."));
    wrapper.append(reader);
  }

  function renderStage1Todo(stage, wrapper) {
    const panel = el("section", "reader-card todo-panel");
    panel.append(createKicker("해야 할 일"));
    const list = el("div", "todo-list");
    for (const item of stage.todos || []) {
      const label = el("label", "todo-item");
      const input = el("input");
      input.type = "checkbox";
      input.checked = safeGet(STORAGE_KEYS.checklist(stage.id, item.id)) === "1";
      input.addEventListener("change", () => {
        safeSet(STORAGE_KEYS.checklist(stage.id, item.id), input.checked ? "1" : "0");
      });
      label.append(input, el("span", "dot-checkbox"), createReadableSpan(item.text));
      list.append(label);
    }
    panel.append(list, createHint("체크 상태만 저장됩니다. 점수나 CLEAR 판정은 없습니다."));
    wrapper.append(panel);
  }

  function renderStage1Faq(stage, wrapper) {
    const panel = el("section", "reader-card faq-panel");
    panel.append(createKicker("자주 하는 질문"));
    for (const item of stage.faq || []) {
      const entry = el("article", "faq-entry");
      const button = createActionButton(item.question, () => {
        state.openFaqId = state.openFaqId === item.id ? "" : item.id;
        renderRoute(state.route);
      }, "faq-question");
      const answer = el("div", "faq-answer");
      answer.hidden = state.openFaqId !== item.id;
      answer.append(createReadableParagraph(item.answer));
      entry.append(button, answer);
      panel.append(entry);
    }
    wrapper.append(panel);
  }

  function renderStage1Diagram(stage, wrapper) {
    const diagram = stage.diagram;
    const section = el("section", "diagram-section");
    section.append(createKicker(diagram.title));
    section.append(createReadableParagraph(diagram.intro));

    const modeTabs = el("div", "diagram-mode-tabs");
    modeTabs.append(createDiagramModeButton("tour", "단계 투어"));
    for (const period of diagram.periods || []) {
      modeTabs.append(createDiagramModeButton(period.id, period.label));
    }

    const optionLabel = el("label", "bond-toggle");
    const optionInput = el("input");
    optionInput.type = "checkbox";
    optionInput.checked = state.showBondOption;
    optionInput.addEventListener("change", () => {
      state.showBondOption = optionInput.checked;
      renderRoute(state.route);
    });
    optionLabel.append(optionInput, el("span", "", "사채인수 방식 보기(미채택)"));
    section.append(modeTabs, optionLabel);

    const activeInfo = getActiveDiagramInfo(diagram);
    if (state.diagramMode === "tour") {
      section.append(createDiagramStepControls(diagram));
    }

    const layout = el("div", "diagram-layout");
    const svgWrap = el("div", "structure-svg-wrap");
    svgWrap.innerHTML = createStructureSvg(diagram, activeInfo.edgeIds);
    attachDiagramNodeHandlers(svgWrap, diagram);

    const info = el("aside", "diagram-info reader-card");
    info.append(createKicker(activeInfo.marker || activeInfo.label || "FLOW"), el("h3", "section-title", activeInfo.title || activeInfo.label));
    for (const paragraph of String(activeInfo.description || "").split("\n\n")) {
      if (paragraph.trim()) info.append(createReadableParagraph(paragraph.trim()));
    }

    layout.append(svgWrap, info);
    section.append(layout);

    const activeNode = diagram.nodes.find((node) => node.id === state.activeNodeId);
    if (activeNode) {
      section.append(createNodeRoleCard(activeNode));
    }

    section.addEventListener("click", (event) => {
      if (!state.activeNodeId) return;
      if (event.target.closest(".node-role-card") || event.target.closest(".diagram-node")) return;
      state.activeNodeId = "";
      renderRoute(state.route);
    });

    wrapper.append(section);
  }

  function createDiagramModeButton(mode, label) {
    const button = createActionButton(label, () => {
      state.diagramMode = mode;
      state.activeNodeId = "";
      renderRoute(state.route);
    }, "stage-tab");
    button.classList.toggle("is-active", state.diagramMode === mode);
    return button;
  }

  function createDiagramStepControls(diagram) {
    const steps = diagram.tourSteps || [];
    state.diagramStep = clamp(state.diagramStep, 0, Math.max(0, steps.length - 1));
    const controls = el("div", "diagram-step-controls");
    const prev = createActionButton("[◀ 이전]", () => {
      state.diagramStep = clamp(state.diagramStep - 1, 0, steps.length - 1);
      renderRoute(state.route);
    }, "ghost-button");
    const next = createActionButton("[다음 ▶]", () => {
      state.diagramStep = clamp(state.diagramStep + 1, 0, steps.length - 1);
      renderRoute(state.route);
    }, "ghost-button");
    prev.disabled = state.diagramStep === 0;
    next.disabled = state.diagramStep === steps.length - 1;
    controls.append(prev);
    for (let index = 0; index < steps.length; index += 1) {
      const step = steps[index];
      const button = createActionButton(step.marker, () => {
        state.diagramStep = index;
        renderRoute(state.route);
      }, "step-dot");
      button.classList.toggle("is-active", index === state.diagramStep);
      controls.append(button);
    }
    controls.append(next);
    return controls;
  }

  function getActiveDiagramInfo(diagram) {
    if (state.diagramMode !== "tour") {
      return diagram.periods.find((period) => period.id === state.diagramMode) || diagram.periods[0];
    }
    const steps = diagram.tourSteps || [];
    state.diagramStep = clamp(state.diagramStep, 0, Math.max(0, steps.length - 1));
    return steps[state.diagramStep];
  }

  function createStructureSvg(diagram, activeEdgeIds) {
    const activeSet = new Set(activeEdgeIds || []);
    const nodeMap = new Map(diagram.nodes.map((node) => [node.id, node]));
    const visibleEdges = diagram.edges.filter((edge) => {
      if (edge.optional && !state.showBondOption) return false;
      if (edge.virtual && !activeSet.has(edge.id)) return false;
      return true;
    });
    const activeNodeIds = new Set();
    for (const edge of visibleEdges) {
      if (activeSet.has(edge.id)) {
        activeNodeIds.add(edge.from);
        activeNodeIds.add(edge.to);
      }
    }
    const allOn = activeEdgeIds && activeEdgeIds.length > 4;
    const edgeMarkup = visibleEdges.map((edge) => {
      const from = nodeMap.get(edge.from);
      const to = nodeMap.get(edge.to);
      const path = `M ${from.x} ${from.y} L ${to.x} ${to.y}`;
      const active = activeSet.has(edge.id);
      const classes = ["structure-edge", active ? "is-active" : "is-dim", edge.dashed || edge.optional ? "is-dashed" : "", edge.virtual ? "is-virtual" : ""].join(" ");
      const coin = active && !reducedMotion ? `<circle r="7" class="flow-coin"><animateMotion dur="1.6s" repeatCount="indefinite" path="${path}" /></circle>` : "";
      return `<path id="${edge.id}" class="${classes}" d="${path}" marker-end="url(#arrow)" />${coin}`;
    }).join("");
    const nodeMarkup = diagram.nodes.filter((node) => !node.optional || state.showBondOption).map((node) => {
      const active = allOn || activeNodeIds.has(node.id) || activeSet.size === 0;
      const classes = ["diagram-node", `theme-${node.theme || "default"}`, active ? "is-active" : "is-dim", node.optional ? "is-optional" : ""].join(" ");
      const stack = node.stacked ? '<rect class="node-stack stack-a" x="-58" y="-34" width="116" height="68" /><rect class="node-stack stack-b" x="-52" y="-40" width="116" height="68" />' : "";
      const badge = node.badge ? `<text class="node-badge" x="45" y="-32">${escapeHtml(node.badge)}</text>` : "";
      const sub = node.subLabel ? `<text class="node-sub" y="15">${escapeHtml(node.subLabel)}</text>` : "";
      return `<g class="${classes}" data-node-id="${node.id}" tabindex="0" role="button" transform="translate(${node.x} ${node.y})">${stack}<rect class="node-box" x="-70" y="-30" width="140" height="60" />${badge}<text class="node-title" y="-4">${escapeHtml(node.name)}</text>${sub}<text class="node-role" y="22">${escapeHtml(node.role)}</text></g>`;
    }).join("");
    const maturityBubble = state.diagramMode === "maturity" ? '<g class="ownership-bubble" transform="translate(462 420)"><text>소유권 이전!</text><text y="28">⛴</text></g>' : "";
    return `<svg class="structure-svg" viewBox="0 0 720 560" role="img" aria-label="${escapeHtml(diagram.title)}"><defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z" /></marker></defs><g class="edge-layer">${edgeMarkup}</g><g class="node-layer">${nodeMarkup}</g>${maturityBubble}</svg>`;
  }

  function attachDiagramNodeHandlers(svgWrap, diagram) {
    svgWrap.querySelectorAll(".diagram-node").forEach((node) => {
      const open = () => {
        state.activeNodeId = node.dataset.nodeId;
        renderRoute(state.route);
      };
      node.addEventListener("click", open);
      node.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          open();
        }
      });
    });
    svgWrap.addEventListener("click", (event) => {
      if (event.target.closest(".diagram-node")) return;
      if (state.activeNodeId) {
        state.activeNodeId = "";
        renderRoute(state.route);
      }
    });
  }

  function createNodeRoleCard(node) {
    const card = el("aside", "node-role-card reader-card");
    const close = createActionButton("닫기", () => {
      state.activeNodeId = "";
      renderRoute(state.route);
    }, "ghost-button");
    card.append(createKicker(node.role), el("h3", "section-title", node.name), createReadableParagraph(node.excerpt), close);
    return card;
  }

  function renderContentBlock(block) {
    if (block.type === "prompt") {
      const box = el("div", "prompt-box");
      const header = el("div", "prompt-header");
      header.append(el("strong", "", block.label || "프롬프트 예시"), createActionButton("[복사]", () => copyText(block.text), "copy-button"));
      const code = el("pre", "prompt-code");
      code.textContent = block.text;
      box.append(header, code);
      return box;
    }
    return createReadableParagraph(block.text || "");
  }

  function createReadableParagraph(text) {
    const paragraph = el("p", "manual-copy readable-copy");
    appendRichText(paragraph, text);
    return paragraph;
  }

  function createReadableSpan(text) {
    const span = el("span", "readable-copy");
    appendRichText(span, text);
    return span;
  }

  function appendRichText(parent, text) {
    const parts = String(text || "").split("**");
    parts.forEach((part, index) => {
      if (!part) return;
      const node = index % 2 === 1 ? document.createElement("strong") : document.createTextNode(part);
      if (node.nodeType === Node.ELEMENT_NODE) node.textContent = part;
      parent.append(node);
    });
  }

  function createPageDots(total, activeIndex) {
    const dots = el("div", "page-dots");
    for (let index = 0; index < total; index += 1) {
      dots.append(el("span", index === activeIndex ? "is-active" : "", index === activeIndex ? "●" : "○"));
    }
    return dots;
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      document.body.append(area);
      area.select();
      document.execCommand("copy");
      area.remove();
    }
  }

  function renderStage2(route) {
    const stage = getStage2();
    const info = getStage2RouteInfo(route) || getStage2RouteInfo(ROUTES.stage2Hub);
    safeSet(STORAGE_KEYS.visitedStage(stage.id), "1");
    cleanupStage2Storage();

    const wrapper = createRouteLayout(`${stage.number} ${stage.title}:\n${stage.subtitle}`);
    wrapper.classList.add("stage2-panel");
    wrapper.append(createStage2Screen(stage, info));
    appViewShell.append(wrapper);
  }

  function createStage2Screen(stage, info) {
    const card = el("section", "reader-card stage2-page stage2-wide-page");
    if (info.type === "hub") renderStage2Hub(card, stage, info.page);
    else if (info.type === "contracts") renderStage2Contracts(card, stage, info.page);
    else if (info.type === "advice") renderStage2Advice(card, info.page);
    else renderStage2ContractPage(card, stage, info);
    return card;
  }

  function renderStage2Blocks(parent, blocks = []) {
    for (const block of blocks) {
      parent.append(renderContentBlock(block));
    }
  }

  function renderStage2Hub(parent, stage, page) {
    renderStage2Blocks(parent, page.introBlocks);
    const choices = el("div", "stage2-choice-grid");
    for (const choice of page.choices || []) {
      choices.append(createStage2Choice(choice.title, choice.description, choice.id === "contracts" ? ROUTES.stage2Contracts : ROUTES.stage2Advice));
    }
    parent.append(choices);
  }

  function renderStage2Contracts(parent, stage, page) {
    renderStage2Blocks(parent, page.blocks);
    const grid = el("div", "contract-list-large");
    for (const contract of stage.contracts) {
      const button = createActionButton("", () => navigate(ROUTES.stage2Contract(contract.id, 1)), "contract-item-card contract-list-button");
      button.innerHTML = "";
      button.append(el("strong", "contract-name", contract.name), el("span", "contract-subtitle", contract.subtitle));
      grid.append(button);
    }
    parent.append(grid, createTipBox(page.tips, "실무 팁"));
  }

  function renderStage2Advice(parent, page) {
    parent.append(createTipBox(page.blocks, "개별 자문 요청"));
  }

  function renderStage3(route) {
    const stage = getStage3();
    const info = getStage3RouteInfo(route) || getStage3RouteInfo(ROUTES.stage3Hub);
    safeSet(STORAGE_KEYS.visitedStage(stage.id), "1");

    const wrapper = createRouteLayout(`${stage.number} ${stage.title}`);
    wrapper.classList.add("stage3-panel");
    if (info.type === "hub") renderStage3Map(stage, wrapper);
    else renderStage3Room(stage, info.room, wrapper, info.docId, info.page);
    appViewShell.append(wrapper);
  }

  function renderStage4(route) {
    const stage = getStage4();
    const info = getStage4RouteInfo(route) || getStage4RouteInfo(ROUTES.stage4Hub);
    safeSet(STORAGE_KEYS.visitedStage(stage.id), "1");

    const wrapper = createRouteLayout(`${stage.number} ${stage.title}`);
    wrapper.classList.add("stage3-panel", "stage4-panel");
    if (info.type === "hub") renderStage4Harbor(stage, wrapper);
    else if (info.room.kind === "timeline") renderStage4Entrance(stage, info.room, wrapper);
    else renderStage4ZoneRoom(stage, info.room, wrapper, info.itemNo || 1);
    appViewShell.append(wrapper);
  }

  function isStage4ItemOpened(zone, itemNo) {
    if (safeGet(STORAGE_KEYS.stage4Item(zone.id, itemNo)) === "1") return true;
    return itemNo === 1 && (zone.aliases || []).concat(zone.id).some((id) => safeGet(STORAGE_KEYS.stage4Zone(id)) === "1") && getStage4ItemCount(zone) === 1;
  }

  function getStage4ItemCount(zone) {
    const room = getStage4().rooms.find((candidate) => candidate.id === zone.id);
    return room && room.items ? room.items.length : 1;
  }

  function isStage4ZoneCleared(zone) {
    const count = getStage4ItemCount(zone);
    for (let itemNo = 1; itemNo <= count; itemNo += 1) {
      if (!isStage4ItemOpened(zone, itemNo)) return false;
    }
    return true;
  }

  function getStage4ClearedCount(stage) {
    return stage.harbor.zones.filter((zone) => zone.kind === "zone" && isStage4ZoneCleared(zone)).length;
  }

  function renderStage4Harbor(stage, wrapper) {
    const harbor = stage.harbor;
    const card = el("section", "reader-card stage4-harbor-card");
    card.append(createKicker("HARBOR"), createReadableParagraph(harbor.intro));

    const scene = el("div", "harbor-scene");
    const entrance = harbor.zones.find((zone) => zone.kind === "entrance");
    if (entrance) {
      const board = createActionButton("", () => navigate(entrance.route), "harbor-board");
      board.innerHTML = "";
      board.append(el("span", "harbor-board-icon", entrance.icon), el("strong", "dungeon-title", `${entrance.floor}: ${entrance.title}`), el("span", "dungeon-label", `(${entrance.label})`));
      scene.append(board);
    }

    const pier = el("ol", "harbor-pier");
    const zones = harbor.zones.filter((zone) => zone.kind === "zone");
    for (const zone of zones) {
      const item = el("li", "harbor-slot");
      const building = createActionButton("", () => navigate(zone.route), "harbor-building");
      building.innerHTML = "";
      const cleared = isStage4ZoneCleared(zone);
      building.append(el("span", "harbor-roof"), el("span", "dungeon-floor", zone.floor), el("span", "harbor-building-icon", zone.icon), el("strong", "dungeon-title", zone.title));
      const chips = el("span", "dungeon-contracts");
      for (const contract of zone.contracts || []) chips.append(el("span", "dungeon-contract-chip", contract));
      building.append(chips);
      if (cleared) building.classList.add("is-cleared");
      item.append(building);
      pier.append(item);
    }

    const cleared = getStage4ClearedCount(stage);
    const ship = el("div", cleared === zones.length ? "harbor-ship is-ready" : "harbor-ship");
    ship.setAttribute("role", "img");
    ship.setAttribute("aria-label", `여객선 ${cleared} / ${zones.length} 점등`);
    const lights = el("span", "harbor-lights");
    zones.forEach((_, index) => lights.append(el("span", index < cleared ? "harbor-light is-on" : "harbor-light")));
    ship.append(el("span", "harbor-ship-icon", "🛳️"), lights);
    if (cleared === zones.length) ship.append(el("strong", "harbor-finish", harbor.finishLabel));

    scene.append(pier, ship, el("div", "harbor-sea"));
    card.append(scene);
    wrapper.append(card);
  }

  function renderStage4Entrance(stage, room, wrapper) {
    const card = el("section", "reader-card stage3-room-card");
    const zone = stage.harbor.zones.find((item) => item.id === room.id) || {};
    card.append(createKicker(zone.floor || "ROOM"), el("h3", "manual-title stage3-room-title", `${room.icon || zone.icon || ""} ${room.title}`.trim()));
    renderStage3Timeline(room, card);
    wrapper.append(card);
  }

  function renderStage4ZoneRoom(stage, room, wrapper, itemNo) {
    const card = el("section", "reader-card stage2-page stage2-wide-page floor-body-card");
    const sequence = stage.harbor.zones.filter((zone) => zone.kind === "zone").map((zone) => zone.id);
    const index = sequence.indexOf(room.id);
    const items = room.items || [];
    if (items.length) safeSet(STORAGE_KEYS.stage4Item(room.id, itemNo), "1");
    else safeSet(STORAGE_KEYS.stage4Zone(room.id), "1");

    const nav = el("div", "floor-nav");
    const actions = el("div", "floor-actions");
    actions.append(createActionButton("[항구로]", () => navigate(ROUTES.stage4Hub), "ghost-button"));
    const prev = createActionButton("[◀ 이전 구역]", () => navigate(ROUTES.stage4Room(sequence[index - 1])), "ghost-button");
    prev.disabled = index <= 0;
    const next = createActionButton("[다음 구역 ▶]", () => navigate(ROUTES.stage4Room(sequence[index + 1])), "ghost-button");
    next.disabled = index < 0 || index >= sequence.length - 1;
    actions.append(prev, next);
    nav.append(el("p", "manual-kicker floor-breadcrumb", `${stage.number} > ${room.floor} ${room.icon} ${room.title.replace(/^Z\d\s*/, "")}`), actions);
    card.append(nav);

    if (items.length > 1) card.append(createStage4ItemTabs(room, items, itemNo));

    const body = el("article", "floor-doc-body");
    if (items.length) {
      const item = items[itemNo - 1];
      body.append(createKicker(`${room.icon} ${room.title}`));
      const section = el("section", "doc-section");
      section.append(el("h3", "section-title", items.length > 1 ? `${toCircledNumber(itemNo)} ${item.title}` : item.title));
      item.blocks.forEach((block, blockIndex) => section.append(createStage4Block(room, itemNo, block, blockIndex)));
      body.append(section);
    } else {
      body.append(createKicker(`${room.icon} ${room.title}`), createArticleBadges(room.contracts || []));
      const section = el("section", "doc-section");
      section.append(el("h3", "section-title", room.readyTitle || "상세 설명 준비 중"), createReadableParagraph(room.readyText || ""));
      body.append(section);
    }
    card.append(body);
    if (items.length > 1) card.append(createStage4ItemPager(room, items.length, itemNo));
    if (state.stage3Toast) card.append(el("div", "stage3-copy-toast", state.stage3Toast));
    wrapper.append(card);
  }

  function createStage4ItemTabs(room, items, itemNo) {
    const tabs = el("div", "doc-tabs stage4-item-tabs");
    tabs.setAttribute("role", "group");
    tabs.setAttribute("aria-label", `${room.title} 하위 항목`);
    items.forEach((item, index) => {
      const button = createActionButton("", () => navigate(ROUTES.stage4Room(room.id, index + 1)), index + 1 === itemNo ? "contract-item-card doc-tab is-active" : "contract-item-card doc-tab");
      button.innerHTML = "";
      button.setAttribute("aria-pressed", index + 1 === itemNo ? "true" : "false");
      button.append(el("strong", "contract-name", `${toCircledNumber(index + 1)} ${item.title}`));
      tabs.append(button);
    });
    return tabs;
  }

  function createStage4ItemPager(room, count, itemNo) {
    const controls = el("div", "pager-controls");
    const prev = createActionButton("[◀ 이전]", () => navigate(ROUTES.stage4Room(room.id, itemNo - 1)), "ghost-button");
    const next = createActionButton("[다음 ▶]", () => navigate(ROUTES.stage4Room(room.id, itemNo + 1)), "ghost-button");
    prev.disabled = itemNo <= 1;
    next.disabled = itemNo >= count;
    controls.append(prev, createPageDots(count, itemNo - 1), next);
    return controls;
  }

  function createStage4Block(room, itemNo, block, blockIndex) {
    if (block.type === "prompt") return createStage3PromptBox("프롬프트", block.text);
    if (block.type === "todo") {
      const list = el("ul", "stage4-todo-list");
      list.setAttribute("aria-label", "해야 할 일");
      block.items.forEach((text, todoIndex) => {
        const li = el("li", "duty-card stage4-todo-item");
        const label = el("label", "doc-task-title");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.className = "doc-task-check";
        const key = STORAGE_KEYS.stage4Todo(room.id, itemNo, `${blockIndex}-${todoIndex}`);
        checkbox.checked = safeGet(key) === "1";
        checkbox.addEventListener("change", () => safeSet(key, checkbox.checked ? "1" : "0"));
        const copy = el("span", "readable-copy");
        appendRichText(copy, text);
        label.append(checkbox, copy);
        li.append(label);
        list.append(li);
      });
      return list;
    }
    if (block.type === "warn" || block.type === "tool" || block.type === "folder") {
      const meta = { warn: ["⚠️", "주의"], tool: ["🧰", "필수 툴"], folder: ["📁", "예제 폴더"] }[block.type];
      const box = el("div", `stage4-block stage4-${block.type}`);
      box.setAttribute("role", "note");
      box.setAttribute("aria-label", meta[1]);
      const icon = el("span", "stage4-block-icon", meta[0]);
      icon.setAttribute("aria-hidden", "true");
      const copy = el("p", "manual-copy readable-copy");
      appendRichText(copy, block.text);
      box.append(icon, copy);
      return box;
    }
    return createReadableParagraph(block.text);
  }

  function renderStage3Map(stage, wrapper) {
    const card = el("section", "reader-card stage3-map-card");
    card.append(createKicker("DUNGEON MAP"), createReadableParagraph(stage.dungeon.intro));

    const map = el("div", "dungeon-map");
    for (const zone of stage.dungeon.zones || []) {
      const zoneButton = createActionButton("", () => navigate(zone.route || ROUTES.stage3Room(zone.id)), `dungeon-zone dungeon-zone-${zone.status || "ready"}`);
      zoneButton.innerHTML = "";
      const icon = el("span", "dungeon-icon", zone.icon || "◆");
      const copy = el("span", "dungeon-copy");
      copy.append(
        el("span", "dungeon-floor", zone.floor || ""),
        el("strong", "dungeon-title", zone.title || ""),
        el("span", "dungeon-label", zone.label || ""),
      );
      const contracts = el("span", "dungeon-contracts");
      (zone.contracts || []).forEach((contract, index) => {
        const chipRoute = zone.contractRoutes && zone.contractRoutes[index];
        const chip = el("span", "dungeon-contract-chip", contract);
        if (chipRoute) {
          chip.classList.add("is-link");
          chip.setAttribute("role", "link");
          chip.tabIndex = 0;
          chip.addEventListener("click", (event) => {
            event.stopPropagation();
            navigate(chipRoute);
          });
          chip.addEventListener("keydown", (event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            event.stopPropagation();
            navigate(chipRoute);
          });
        }
        contracts.append(chip);
      });
      copy.append(contracts);
      zoneButton.append(icon, copy);
      map.append(zoneButton);
    }

    card.append(map);
    wrapper.append(card);
  }

  function renderStage3Room(stage, room, wrapper, docId = "", page = 0) {
    const floor = getStage3FloorForRoom(stage, room.id);
    if (floor) {
      renderStage3FloorRoom(stage, room, floor, docId, wrapper, page);
      return;
    }

    const card = el("section", "reader-card stage3-room-card");
    const zone = stage.dungeon.zones.find((item) => item.id === room.id) || {};
    card.append(createKicker(zone.floor || "ROOM"), el("h3", "manual-title stage3-room-title", `${room.icon || zone.icon || ""} ${room.title}`.trim()));
    if (room.kind === "timeline") renderStage3Timeline(room, card);
    else renderStage3ReadyRoom(room, card);
    if (room.link) card.append(createActionButton(room.link.label, () => navigate(room.link.route), "ghost-button portal-link"));
    wrapper.append(card);
  }

  function renderStage3Timeline(room, parent) {
    if (room.example) parent.append(el("p", "stage3-example", room.example));
    const timeline = el("ol", "deal-timeline");
    for (const step of room.timeline.steps || []) {
      const item = el("li", step.emphasis ? "timeline-step is-emphasis" : "timeline-step");
      const label = step.route ? createActionButton(step.label || "", () => navigate(step.route), "inline-link-button timeline-link") : el("strong", "timeline-label", step.label || "");
      item.append(el("span", "timeline-date", step.date || "→"), label);
      timeline.append(item);
    }
    parent.append(timeline);

    if (!room.point) return;
    const point = el("section", "stage3-point-box");
    point.append(createReadableParagraph(room.point.heading || "포인트"));
    for (const paragraph of room.point.paragraphs || []) {
      point.append(createReadableParagraph(paragraph));
    }
    parent.append(point);
  }

  function renderStage3FloorRoom(stage, room, floor, docId, wrapper, page = 0) {
    const activeDoc = floor.docs.find((doc) => doc.id === docId) || floor.docs[0];
    state.stage3RoutePage = page ? page - 1 : 0;
    const card = el("section", "reader-card stage2-page stage2-wide-page floor-body-card");
    card.append(createStage3FloorNav(stage, floor), createStage3DocDoors(floor, activeDoc), createStage3DocDetail(floor, activeDoc));
    if (state.stage3Toast) card.append(el("div", "stage3-copy-toast", state.stage3Toast));
    wrapper.classList.toggle("is-boss-room", floor.theme === "boss");
    wrapper.classList.toggle("is-chain-room", floor.theme === "chain");
    wrapper.append(card);
  }

  function createStage3FloorNav(stage, floor) {
    const nav = el("div", "floor-nav");
    const breadcrumb = el("p", "manual-kicker floor-breadcrumb", `${stage.number} > ${floor.id} ${floor.icon} ${floor.name}`);
    const actions = el("div", "floor-actions");
    actions.append(createActionButton("[던전 지도로]", () => navigate(ROUTES.stage3Hub), "ghost-button"));
    const sequence = (stage.dungeon.zones || []).filter((zone) => zone.id !== "entrance").map((zone) => zone.id);
    const currentIndex = sequence.indexOf(floor.routeId);
    const upperRoute = currentIndex > 0 ? getStage3FloorEntryRoute(sequence[currentIndex - 1]) : ROUTES.stage3Hub;
    const lowerRoute = currentIndex >= 0 && currentIndex < sequence.length - 1 ? getStage3FloorEntryRoute(sequence[currentIndex + 1]) : ROUTES.stage3Hub;
    const upper = createActionButton("[◀ 윗층]", () => navigate(upperRoute), "ghost-button");
    upper.disabled = currentIndex <= 0;
    upper.setAttribute("aria-label", "윗층으로 이동");
    const lower = createActionButton("[아랫층 ▶]", () => navigate(lowerRoute), "ghost-button");
    lower.setAttribute("aria-label", floor.id === "B2" ? "아랫층 B3 사슬의 방으로 이동" : floor.id === "B3" ? "아랫층 B4 보스 방으로 이동" : floor.id === "B4" ? "아랫층 출구 포탈로 이동" : "아랫층으로 이동");
    actions.append(upper, lower);
    nav.append(breadcrumb, actions);
    return nav;
  }

  function createStage3DocDoors(floor, activeDoc) {
    const isSequence = floor.id === "B2" || floor.id === "B3";
    const isB3 = floor.routeId === "b3-chain";
    const doors = el("div", isSequence ? "doc-tabs is-sequence" : "doc-tabs");
    floor.docs.forEach((doc, index) => {
      const button = createActionButton("", () => navigate(isB3 ? ROUTES.stage3B3(doc.id, 1) : ROUTES.stage3Room(floor.routeId, doc.id)), doc.id === activeDoc.id ? "contract-item-card doc-tab is-active" : "contract-item-card doc-tab");
      button.setAttribute("aria-label", `${doc.id} ${doc.title} 문서 선택`);
      button.innerHTML = "";
      button.setAttribute("aria-pressed", doc.id === activeDoc.id ? "true" : "false");
      button.append(el("strong", "contract-name", `📜 ${doc.id} ${doc.title}`));
      if (doc.isSideRoom) button.append(el("span", "contract-subtitle", "곁방"));
      doors.append(button);
      if (isSequence && index < floor.docs.length - 1) doors.append(el("span", "doc-tab-arrow", "→"));
    });
    return doors;
  }

  function createStage3DocDetail(floor, doc) {
    const detail = el("article", "floor-doc-body");
    detail.append(createKicker(doc.pageTitle || `${doc.id} ${doc.title}`));
    const pages = doc.pages && doc.pages.length ? doc.pages : [{ sections: doc.sections || {} }];
    const key = `${floor.id}-${doc.id}-page`;
    const isB3 = floor.routeId === "b3-chain";
    const pageIndex = clamp(isB3 ? state.stage3RoutePage : state.stage3TaskPages[key] || 0, 0, pages.length - 1);
    const sections = pages[pageIndex].sections || {};
    if (sections.what && sections.what.length) detail.append(createStage3WhatSection(doc, sections.what, pages[pageIndex].title));
    if (sections.notes && sections.notes.length) detail.append(createStage3WhatSection(doc, sections.notes, pages[pageIndex].title));
    if (sections.tasks && sections.tasks.length) detail.append(createStage3TasksSection(floor, doc, sections.tasks));
    if (sections.aiExamples && sections.aiExamples.length) detail.append(createStage3AiSection(floor, doc, sections.aiExamples));
    if (sections.mistakes && sections.mistakes.length) detail.append(createStage3MistakesSection(floor, doc, sections.mistakes));
    if (isB3) {
      detail.append(createStage3B3Pager(floor, doc, pageIndex));
    } else if (pages.length > 1) {
      const controls = el("div", "pager-controls");
      const go = (offset) => {
        state.stage3TaskPages[key] = clamp(pageIndex + offset, 0, pages.length - 1);
        renderRoute(state.route);
      };
      const prev = createActionButton("[◀ 이전]", () => go(-1), "ghost-button");
      const next = createActionButton("[다음 ▶]", () => go(1), "ghost-button");
      prev.disabled = pageIndex === 0;
      next.disabled = pageIndex === pages.length - 1;
      controls.append(prev, createPageDots(pages.length, pageIndex), next);
      detail.append(controls);
    }
    return detail;
  }

  function getStage3B3Steps() {
    const floor = getStage3FloorForRoom(getStage3(), "b3-chain");
    return floor.docs.flatMap((doc) => doc.pages.map((_, index) => ({ docId: doc.id, page: index + 1 })));
  }

  function getStage3B3Neighbor(docId, page, offset) {
    const steps = getStage3B3Steps();
    const index = steps.findIndex((step) => step.docId === docId && step.page === page);
    const next = steps[index + offset];
    if (next) return ROUTES.stage3B3(next.docId, next.page);
    return offset > 0 ? ROUTES.stage3Room("b4-boss") : null;
  }

  function createStage3B3Pager(floor, doc, pageIndex) {
    const controls = el("div", "pager-controls");
    const prevRoute = getStage3B3Neighbor(doc.id, pageIndex + 1, -1);
    const nextRoute = getStage3B3Neighbor(doc.id, pageIndex + 1, 1);
    const isLastPage = pageIndex === doc.pages.length - 1;
    const isLastDoc = floor.docs[floor.docs.length - 1].id === doc.id;
    const prev = createActionButton("[◀ 이전]", () => navigate(prevRoute), "ghost-button");
    prev.disabled = !prevRoute;
    const nextLabel = isLastPage ? (isLastDoc ? "[아랫층 B4 ▶]" : "[다음 문서 ▶]") : "[다음 ▶]";
    const next = createActionButton(nextLabel, () => navigate(nextRoute), "ghost-button");
    controls.append(prev, createPageDots(doc.pages.length, pageIndex), next);
    return controls;
  }

  function getStage3FloorEntryRoute(routeId) {
    return routeId === "b3-chain" ? ROUTES.stage3B3("3.1", 1) : ROUTES.stage3Room(routeId);
  }

  function createStage3WhatSection(doc, paragraphs, title) {
    const section = el("section", "doc-section");
    section.append(el("h3", "section-title", title || `📌 ${doc.title}란?`));
    let list = null;
    paragraphs.forEach((item) => {
      if (typeof item === "string") {
        list = null;
        section.append(createReadableParagraph(item));
        return;
      }
      if (item.type === "example") {
        list = null;
        const box = el("aside", "example-box");
        box.append(el("strong", "example-label", "📋 국고6호 예시"));
        const text = el("p", "manual-copy readable-copy");
        appendRichText(text, item.text);
        box.append(text);
        section.append(box);
        return;
      }
      if (!list) {
        list = el("ul", "doc-bullets");
        section.append(list);
      }
      list.append(createStage3BulletItem(item));
    });
    return section;
  }

  function createStage3BulletItem(item) {
    const li = el("li", "doc-bullet");
    const text = el("p", "manual-copy readable-copy");
    appendArticleText(text, item.text);
    li.append(text);
    if (item.children && item.children.length) {
      const sub = el("ul", "doc-bullets doc-sub-bullets");
      item.children.forEach((child) => {
        const subItem = el("li", child.icon ? "doc-bullet doc-sub-bullet" : "doc-bullet doc-sub-bullet is-plain");
        if (child.icon) subItem.append(createPixelIcon(child.icon));
        const childText = el("p", "manual-copy readable-copy");
        appendArticleText(childText, child.text);
        subItem.append(childText);
        sub.append(subItem);
      });
      li.append(sub);
    }
    return li;
  }

  function appendArticleText(parent, text) {
    String(text || "").split(/(\(제\d+조\))/).forEach((part) => {
      if (!part) return;
      if (/^\(제\d+조\)$/.test(part)) parent.append(el("span", "article-badge", part));
      else appendRichText(parent, part);
    });
  }

  const PIXEL_ICONS = {
    stop: ["..####..", ".######.", "########", "#oooooo#", "#oooooo#", "########", ".######.", "..####.."],
    lock: ["..####..", ".#....#.", ".#....#.", "########", "########", "###oo###", "########", "########"],
    return: ["..#.....", ".##.....", "#######.", ".##....#", "..#....#", "......##", "..#####.", "........"],
  };

  function createPixelIcon(name) {
    const rows = PIXEL_ICONS[name] || [];
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 8 8");
    svg.setAttribute("class", "pixel-icon");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("shape-rendering", "crispEdges");
    rows.forEach((row, y) => {
      [...row].forEach((cell, x) => {
        if (cell === ".") return;
        const rect = document.createElementNS(ns, "rect");
        rect.setAttribute("x", x);
        rect.setAttribute("y", y);
        rect.setAttribute("width", 1);
        rect.setAttribute("height", 1);
        rect.setAttribute("class", cell === "o" ? "px-accent" : "px-main");
        svg.append(rect);
      });
    });
    return svg;
  }

  function createStage3TasksSection(floor, doc, tasks) {
    const key = `${floor.id}-${doc.id}`;
    const activeIndex = clamp(state.stage3TaskPages[key] || 0, 0, tasks.length - 1);
    state.stage3TaskPages[key] = activeIndex;
    const task = tasks[activeIndex];
    const section = el("section", "doc-section");
    section.append(el("h3", "section-title", "🛠 해야 할 일"));
    const card = el("div", "duty-card doc-task-card");
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.className = "doc-task-check";
    checkbox.checked = safeGet(STORAGE_KEYS.stage3Task(floor.id, doc.id, activeIndex)) === "1";
    checkbox.addEventListener("change", () => safeSet(STORAGE_KEYS.stage3Task(floor.id, doc.id, activeIndex), checkbox.checked ? "1" : "0"));
    const label = el("label", "doc-task-title");
    label.append(checkbox, el("span", "", task.title));
    card.append(label);
    if (task.promptExample) card.append(createStage3PromptBox("프롬프트 예시", task.promptExample));
    if (task.footerNote) card.append(el("p", "doc-task-note manual-copy readable-copy", task.footerNote));
    if (task.followUpPromptExample) card.append(createStage3PromptBox(task.followUpLabel || "후속 프롬프트", task.followUpPromptExample));
    const controls = el("div", "pager-controls");
    const prev = createActionButton("[◀ 이전]", () => {
      state.stage3TaskPages[key] = clamp(activeIndex - 1, 0, tasks.length - 1);
      renderRoute(state.route);
    }, "ghost-button");
    const next = createActionButton("[다음 ▶]", () => {
      state.stage3TaskPages[key] = clamp(activeIndex + 1, 0, tasks.length - 1);
      renderRoute(state.route);
    }, "ghost-button");
    prev.disabled = activeIndex === 0;
    next.disabled = activeIndex === tasks.length - 1;
    controls.append(prev, el("span", "page-count", `${activeIndex + 1} / ${tasks.length}`), next);
    section.append(card, controls);
    return section;
  }

  function createStage3AiSection(floor, doc, examples) {
    const section = el("section", "doc-section");
    section.append(el("h3", "section-title", "🤖 AI 활용 예시"));
    examples.forEach((example) => {
      const details = el("details", "reason-card doc-accordion");
      details.id = `stage3-ai-${floor.id}-${doc.id}-${example.no}`;
      if (state.stage3OpenAi && state.stage3OpenAi.floorId === floor.id && state.stage3OpenAi.docId === doc.id && state.stage3OpenAi.no === example.no) {
        details.open = true;
      }
      const summary = el("summary", "doc-accordion-title", `${toCircledNumber(example.no)} ${example.title}`);
      details.append(summary, createStage3PromptBox("프롬프트", example.prompt));
      section.append(details);
    });
    return section;
  }

  function createStage3MistakesSection(floor, doc, mistakes) {
    const section = el("section", "doc-section");
    section.append(el("h3", "section-title", "💣 자주 하는(내가 한) 실수"));
    mistakes.forEach((mistake, index) => {
      const details = el("details", "reason-card doc-accordion trap-card");
      const summary = el("summary", "doc-accordion-title", `💣 ${index + 1}. ${mistake.title}`);
      const body = el("div", "trap-body");
      body.append(createKicker("무슨 일이 있었나"), createStage3LinkedParagraph(mistake.body), createKicker("✅ 교훈"), createStage3LinkedParagraph(mistake.lesson));
      details.append(summary, body);
      section.append(details);
    });
    return section;
  }

  function createStage3PromptBox(label, prompt) {
    const box = el("div", "prompt-box");
    const header = el("div", "prompt-header");
    const copy = createActionButton("[복사]", () => {
      copyText(prompt);
      showStage3Toast("복사됨!");
    }, "copy-button");
    copy.setAttribute("aria-label", `${label} 복사`);
    header.append(el("strong", "", label), copy);
    const code = el("pre", "prompt-code");
    appendPromptText(code, prompt);
    box.append(header, code);
    return box;
  }

  function appendPromptText(parent, text) {
    const pattern = /(\[[^\]]+\])/g;
    String(text || "").split(pattern).forEach((part) => {
      if (!part) return;
      if (/^\[[^\]]+\]$/.test(part)) parent.append(el("mark", "prompt-placeholder", part));
      else parent.append(document.createTextNode(part));
    });
  }

  function createStage3LinkedParagraph(text) {
    const paragraph = el("p", "manual-copy readable-copy");
    const parts = String(text || "").split("(AI 팁 ②)");
    parts.forEach((part, index) => {
      appendRichText(paragraph, part);
      if (index < parts.length - 1) {
        const link = createActionButton("(AI 팁 ②)", () => {
          state.stage3OpenAi = { floorId: "B2", docId: "2.2.1", no: 2 };
          navigate(ROUTES.stage3Room("b2-vault", "2.2.1"));
          window.setTimeout(() => {
            const target = document.getElementById("stage3-ai-B2-2.2.1-2");
            if (target) {
              target.open = true;
              target.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
            }
          }, 120);
        }, "inline-link-button");
        link.setAttribute("aria-label", "B2 AI 활용 예시 2번으로 이동");
        paragraph.append(link);
      }
    });
    return paragraph;
  }

  function showStage3Toast(message) {
    const routeAtShow = state.route;
    state.stage3Toast = message;
    renderRoute(state.route);
    window.setTimeout(() => {
      state.stage3Toast = "";
      if (state.route === routeAtShow) renderRoute(state.route);
    }, 1100);
  }

  function toCircledNumber(number) {
    return ["", "①", "②", "③", "④", "⑤", "⑥", "⑦", "⑧", "⑨"][number] || String(number);
  }

  function getStage3FloorForRoom(stage, roomId) {
    return (stage.stage3Content && stage.stage3Content.floors || []).find((floor) => floor.routeId === roomId);
  }

  function renderStage3ReadyRoom(room, parent) {
    parent.append(createReadableParagraph(room.label || ""));
    const contracts = el("div", "stage3-contract-grid");
    for (const contract of room.contracts || []) {
      contracts.append(el("span", "stage3-contract-chip", contract));
    }
    parent.append(contracts);

    if (Array.isArray(room.sections) && room.sections.length > 0) {
      for (const section of room.sections) {
        const sectionBox = el("section", "stage3-section");
        sectionBox.append(el("h4", "section-title", section.title || ""), createReadableParagraph(section.text || ""));
        parent.append(sectionBox);
      }
      return;
    }

    const ready = el("section", "stage3-ready-box");
    ready.append(createKicker("READY PAGE"), el("h4", "section-title", room.readyTitle || "상세 설명 준비 중"), createReadableParagraph(room.readyText || "상세 내용은 다음 업데이트에서 추가됩니다."));
    parent.append(ready);
  }

  function renderStage2ContractPage(parent, stage, info) {
    const page = info.page;
    parent.append(createKicker(page.title));
    if (page.kind === "contract-summary") renderStage2ContractSummary(parent, page);
    else if (page.kind === "reasons") renderStage2Reasons(parent, page);
    else if (page.kind === "duties") renderStage2Duties(parent, page);
    else if (page.kind === "novation-simple") renderStage2NovationSimple(parent, page);
    if (info.contract.pages.length > 1) {
      parent.append(createStage2ContractControls(info.contract, info.pageIndex));
    }
  }

  function renderStage2ContractSummary(parent, page) {
    parent.append(createSummaryBox(page.summary), el("h3", "section-title", page.heading));
    parent.append(createRichTable(page.table));
    for (const paragraph of page.paragraphs || []) parent.append(createReadableParagraph(paragraph));
  }

  function renderStage2Reasons(parent, page) {
    parent.append(el("h3", "section-title", page.heading));
    const grid = el("div", "reason-card-grid");
    for (const item of page.items || []) {
      const card = el("article", item.asBubble ? "reason-card analogy-card" : "reason-card");
      if (item.marker) card.append(el("span", "reason-marker", item.marker));
      card.append(createReadableParagraph(item.text));
      grid.append(card);
    }
    parent.append(grid);
  }

  function renderStage2Duties(parent, page) {
    const heading = el("h3", "section-title", page.heading.replace(/\s*\([^)]*\)/g, ""));
    parent.append(heading, createArticleBadges([page.articleBadge, ...(page.extraBadges || [])]));
    if (page.intro) parent.append(createReadableParagraph(page.intro));
    const grid = el("div", "duty-grid");
    for (const item of page.items || []) {
      const card = el("article", "duty-card");
      card.append(el("span", "duty-icon", item.icon), el("strong", "duty-title", item.title), createReadableParagraph(item.text));
      grid.append(card);
    }
    parent.append(grid);
    for (const paragraph of page.paragraphs || []) parent.append(createReadableParagraph(paragraph));
  }

  function renderStage2NovationSimple(parent, page) {
    parent.append(createSummaryBox(page.summary), el("h3", "section-title", page.heading));
    for (const item of page.items || []) {
      parent.append(createReadableParagraph(item.text));
    }
  }

  function createStage2ContractControls(contract, pageIndex) {
    const controls = el("div", "pager-controls");
    const prev = createActionButton("[◀ 이전]", () => navigateStage2ByOffset(-1), "ghost-button");
    const isLast = pageIndex >= contract.pages.length - 1;
    const next = createActionButton(isLast ? "[계약서 목록으로]" : "[다음 ▶]", () => {
      if (isLast) navigate(ROUTES.stage2Contracts);
      else navigateStage2ByOffset(1);
    }, "ghost-button");
    prev.disabled = pageIndex <= 0;
    controls.append(prev, createPageDots(contract.pages.length, pageIndex), next);
    return controls;
  }

  function navigateStage2ByOffset(offset) {
    const stage = getStage2();
    const info = getStage2RouteInfo(state.route);
    if (!info || info.type !== "contract-page") return;
    const nextIndex = clamp(info.pageIndex + offset, 0, info.contract.pages.length - 1);
    navigate(ROUTES.stage2Contract(info.contract.id, nextIndex + 1));
  }

  function createSummaryBox(text) {
    const box = el("div", "summary-box");
    box.append(createKicker("한 줄 요약"), createReadableParagraph(text));
    return box;
  }

  function createArticleBadges(badges) {
    const wrap = el("div", "article-badges");
    for (const badge of badges.filter(Boolean)) wrap.append(el("span", "article-badge", badge));
    return wrap;
  }

  function createRichTable(rows) {
    const table = el("table", "contract-table");
    rows.forEach((row, rowIndex) => {
      const tr = el("tr");
      row.forEach((cell) => {
        const node = document.createElement(rowIndex === 0 ? "th" : "td");
        appendRichText(node, cell);
        tr.append(node);
      });
      table.append(tr);
    });
    return table;
  }

  function createTipBox(blocks = [], label = "TIP") {
    const box = el("div", "note-box");
    box.append(createKicker(label));
    for (const block of blocks) {
      box.append(createReadableParagraph(block.text));
    }
    return box;
  }

  function createStage2Choice(title, description, route) {
    const button = createActionButton("", () => navigate(route), "stage2-choice-button");
    button.innerHTML = "";
    button.append(el("strong", "contract-name", title), el("span", "contract-subtitle", description));
    return button;
  }

  function cleanupStage2Storage() {
    try {
      Object.keys(window.localStorage)
        .filter((key) => key.startsWith("hsb-manual-item-stage-2-") || key.startsWith("hsb-manual-read-stage-2-"))
        .forEach((key) => window.localStorage.removeItem(key));
    } catch {
      // Storage is best-effort for local file usage.
    }
  }

  function createRouteLayout(title) {
    const wrapper = createPanel("route-panel");
    const nav = el("div", "route-nav");
    nav.append(createActionButton("[◀ 뒤로]", () => goBack(), "back-button"));
    nav.append(createActionButton("[⌂ 메뉴]", () => navigate(getMenuRouteForRoute(state.route)), "ghost-button"));
    wrapper.append(nav, createTitle(title));
    return wrapper;
  }

  function goBack() {
    playSelect();
    if (state.lockDialog) {
      closeLockDialog();
      return;
    }
    const parent = getParentRoute(state.route);
    if (parent) navigate(parent, { replace: true });
    else openLockDialog();
  }

  // Single source of truth for route hierarchy. null means "menu root": back asks to return to boot/lock.
  const ROUTE_PARENT_RULES = [
    [(r) => r === ROUTES.menu, () => null],
    [(r) => r === ROUTES.stages || r.startsWith("#/menu/"), () => ROUTES.menu],
    [(r) => r === ROUTES.stage0, () => menuRouteForStage("stage-0")],
    [(r) => r.startsWith("#/stage/1/"), () => menuRouteForStage("stage-1")],
    [(r) => r.startsWith("#/stage4/") && r !== ROUTES.stage4Hub, () => ROUTES.stage4Hub],
    [(r) => r === ROUTES.stage4Hub, () => menuRouteForStage("stage-4")],
    [(r) => r.startsWith("#/stage2/contracts/"), () => ROUTES.stage2Contracts],
    [(r) => r === ROUTES.stage2Contracts || r === ROUTES.stage2Advice, () => ROUTES.stage2Hub],
    [(r) => r === ROUTES.stage2Hub, () => menuRouteForStage("stage-2")],
    [(r) => r.startsWith("#/stage3/"), () => ROUTES.stage3Hub],
    [(r) => r === ROUTES.stage3Hub, () => menuRouteForStage("stage-3")],
    [(r) => r.includes("/npc/"), (r) => r.replace(/\/npc\/[^/]+$/, "")],
    [(r) => r.includes("/company/"), () => ROUTES.stage0],
  ];

  function getParentRoute(route) {
    if (!route) return null;
    const rule = ROUTE_PARENT_RULES.find(([match]) => match(route));
    return rule ? rule[1](route) : null;
  }

  function getMenuRouteForRoute(route) {
    const stageId = route.startsWith("#/stage/0") ? "stage-0"
      : route.startsWith("#/stage/1") ? "stage-1"
      : route.startsWith("#/stage2") ? "stage-2"
      : route.startsWith("#/stage3") ? "stage-3"
      : route.startsWith("#/stage4") ? "stage-4" : "";
    return stageId ? menuRouteForStage(stageId) : ROUTES.menuPage(getSavedMenuPage());
  }

  function openLockDialog() {
    if (state.lockDialog) return;
    const overlay = el("div", "lock-dialog-backdrop");
    const box = el("div", "panel lock-dialog");
    box.setAttribute("role", "dialog");
    box.setAttribute("aria-modal", "true");
    box.setAttribute("aria-label", "잠금 화면 확인");
    const cancel = createActionButton("[취소]", () => closeLockDialog(), "ghost-button");
    const confirm = createActionButton("[처음으로]", () => confirmLock(), "back-button");
    const actions = el("div", "route-nav");
    actions.append(cancel, confirm);
    box.append(el("p", "route-hint", "처음 화면(잠금)으로 돌아갈까요?"), actions);
    overlay.append(box);
    overlay.addEventListener("click", (event) => { if (event.target === overlay) closeLockDialog(); });
    app.append(overlay);
    state.lockDialog = overlay;
    window.history.pushState({ hsb: "modal" }, "", window.location.hash);
    cancel.focus({ preventScroll: true });
  }

  function removeLockDialog() {
    if (!state.lockDialog) return;
    state.lockDialog.remove();
    state.lockDialog = null;
  }

  function closeLockDialog() {
    if (!state.lockDialog) return;
    removeLockDialog();
    if (window.history.state && window.history.state.hsb === "modal") window.history.back();
  }

  function confirmLock() {
    removeLockDialog();
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    bootSequence();
  }

  function getStage(stageId) {
    return state.manual.stages.find((stage) => stage.id === stageId);
  }

  function getStage0() {
    return getStage("stage-0");
  }

  function getStage1() {
    return getStage("stage-1");
  }

  function getStage2() {
    return getStage("stage-2");
  }

  function getStage3() {
    return getStage("stage-3");
  }

  function getStage4() {
    return getStage("stage-4");
  }

  function getStage4RouteInfo(route) {
    const stage = getStage4();
    if (!stage) return null;
    if (route === ROUTES.stage4Hub) return { type: "hub" };
    const match = route.match(/^#\/stage4\/([^/]+)(?:\/([0-9]+))?$/);
    const room = match && stage.rooms.find((candidate) => candidate.id === match[1] || (candidate.aliases || []).includes(match[1]));
    if (!room) return null;
    if (!room.items) return match[2] ? null : { type: "room", room };
    const itemNo = match[2] ? Number(match[2]) : 1;
    return itemNo >= 1 && itemNo <= room.items.length ? { type: "room", room, itemNo } : null;
  }

  function getStageDefaultRoute(stageId) {
    if (stageId === "stage-0") return ROUTES.stage0;
    if (stageId === "stage-1") return ROUTES.stage1Intro;
    if (stageId === "stage-2") return ROUTES.stage2Hub;
    if (stageId === "stage-3") return ROUTES.stage3Hub;
    if (stageId === "stage-4") return ROUTES.stage4Hub;
    return null;
  }

  function getStage1TabFromRoute(route) {
    const match = route.match(/^#\/stage\/1\/(intro|todo|diagram|faq)$/);
    return match ? match[1] : "";
  }

  function getStage2RouteInfo(route) {
    const stage = getStage2();
    if (!stage) return null;
    if (route === ROUTES.stage2Hub) return { type: "hub", page: stage.pages.find((page) => page.id === "hub") };
    if (route === ROUTES.stage2Contracts) return { type: "contracts", page: stage.pages.find((page) => page.id === "contracts") };
    if (route === ROUTES.stage2Advice) return { type: "advice", page: stage.pages.find((page) => page.id === "advice") };
    const match = route.match(/^#\/stage2\/contracts\/([^/]+)\/([0-9]+)$/);
    if (!match) return null;
    const contract = stage.contracts.find((candidate) => candidate.id === match[1]);
    if (!contract) return null;
    const pageIndex = Number(match[2]) - 1;
    const pageId = contract.pages[pageIndex];
    const page = stage.pages.find((candidate) => candidate.id === pageId);
    return page ? { type: "contract-page", contract, page, pageIndex } : null;
  }

  function getStage3RouteInfo(route) {
    const stage = getStage3();
    if (!stage) return null;
    if (route === ROUTES.stage3Hub) return { type: "hub" };
    const b3Match = route.match(/^#\/stage3\/b3\/([^/]+)\/([0-9]+)$/);
    if (b3Match) {
      const floor = getStage3FloorForRoom(stage, "b3-chain");
      const room = stage.rooms.find((candidate) => candidate.id === "b3-chain");
      const docId = decodeURIComponent(b3Match[1]);
      const doc = floor && floor.docs.find((candidate) => candidate.id === docId);
      const page = Number(b3Match[2]);
      if (!room || !doc || page < 1 || page > doc.pages.length) return null;
      return { type: "room", room, docId, page };
    }
    const match = route.match(/^#\/stage3\/([^/]+)(?:\/([^/]+))?$/);
    if (!match) return null;
    const room = stage.rooms.find((candidate) => candidate.id === match[1]);
    return room ? { type: "room", room, docId: match[2] ? decodeURIComponent(match[2]) : "" } : null;
  }

  function getCompany(companyId) {
    const stage = getStage0();
    return stage && stage.companies.find((company) => company.id === companyId);
  }

  function getNpc(company, npcId) {
    return company.npcs.find((npc) => npc.id === npcId);
  }

  function companyRoute(companyId) {
    return `${ROUTES.stage0}/company/${companyId}`;
  }

  function npcRoute(companyId, npcId) {
    return `${companyRoute(companyId)}/npc/${npcId}`;
  }

  function stage1Route(tabId) {
    return `#/stage/1/${tabId}`;
  }

  function clamp(value, min, max) {
    return Math.min(Math.max(value, min), max);
  }

  function escapeHtml(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function createPanel(extraClass) {
    return el("article", `manual-card app-card ${extraClass || ""}`.trim());
  }

  function createKicker(text) {
    return el("p", "manual-kicker", text);
  }

  function createTitle(text) {
    return el("h2", "manual-title", text);
  }

  function createParagraph(text) {
    return el("p", "manual-copy", text);
  }

  function createHint(text) {
    return el("p", "route-hint", text);
  }

  function createActionButton(label, action, className = "pixel-button") {
    const button = el("button", className, label);
    button.type = "button";
    button.dataset.keynav = "true";
    button.addEventListener("click", () => {
      playSelect();
      action();
    });
    return button;
  }

  function el(tagName, className, text) {
    const node = document.createElement(tagName);
    if (className) node.className = className;
    if (typeof text === "string") node.textContent = text;
    return node;
  }

  function createPixelAvatar(seed, accent) {
    const hash = hashString(seed);
    const cells = [];
    const colors = ["#fff8d7", accent, "#071527", "#ffe66d"];
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 4; x += 1) {
        const bit = (hash >> ((x + y * 4) % 24)) & 1;
        const fill = bit ? colors[(x + y) % colors.length] : "transparent";
        if (fill !== "transparent") {
          cells.push(`<rect x="${x}" y="${y}" width="1" height="1" fill="${fill}"/>`);
          cells.push(`<rect x="${7 - x}" y="${y}" width="1" height="1" fill="${fill}"/>`);
        }
      }
    }

    return `<svg viewBox="0 0 8 8" role="img" aria-hidden="true" focusable="false">${cells.join("")}</svg>`;
  }

  function hashString(value) {
    let hash = 0;
    for (let index = 0; index < value.length; index += 1) {
      hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
    }
    return hash || 1;
  }

  function focusFirstRouteControl() {
    window.requestAnimationFrame(() => {
      const first = appViewShell.querySelector("[data-keynav]");
      if (first) first.focus({ preventScroll: true });
    });
  }

  function safeGet(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function safeSet(key, value) {
    if (!key.startsWith("hsb-manual-")) return;
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // Local files can run in restricted browser contexts; storage is a progressive enhancement.
    }
  }

  async function handleDenied() {
    statusText.textContent = "";
    showView("denied");
    app.classList.add("glitching");
    playNoise(1.5);
    await wait(1500);
    app.classList.remove("glitching");
    app.classList.add("powering-off");
    playPowerDown();
    await wait(920);
    showView("blackout");
    app.classList.remove("powering-off");
    await wait(3000);
    rebootButton.classList.add("is-visible");
    rebootButton.focus({ preventScroll: true });
  }

  function getAudioContext() {
    if (state.muted) return null;

    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (!AudioContext) return null;

    if (!state.audioContext) {
      state.audioContext = new AudioContext();
    }

    if (state.audioContext.state === "suspended") {
      state.audioContext.resume();
    }

    return state.audioContext;
  }

  function playTone(frequency, duration, type = "square", gainValue = 0.055, offset = 0) {
    const context = getAudioContext();
    if (!context) return;

    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const start = context.currentTime + offset;
    const end = start + duration;

    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(gainValue, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(end + 0.02);
  }

  function playBootChime() {
    playTone(330, 0.08, "square", 0.035);
    playTone(660, 0.08, "square", 0.035, 0.1);
  }

  function playSelect() {
    playTone(523.25, 0.06, "square", 0.045);
  }

  function playErrorBeep() {
    playTone(130.81, 0.1, "sawtooth", 0.05);
    playTone(98, 0.12, "sawtooth", 0.04, 0.09);
  }

  function playLevelUp() {
    [392, 523.25, 659.25, 783.99, 1046.5].forEach((note, index) => {
      playTone(note, 0.085, "square", 0.052, index * 0.09);
    });
  }

  function playPowerDown() {
    const context = getAudioContext();
    if (!context) return;

    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const start = context.currentTime;
    const end = start + 0.72;

    oscillator.type = "sawtooth";
    oscillator.frequency.setValueAtTime(180, start);
    oscillator.frequency.exponentialRampToValueAtTime(28, end);
    gain.gain.setValueAtTime(0.045, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(start);
    oscillator.stop(end + 0.04);
  }

  function playNoise(seconds) {
    const context = getAudioContext();
    if (!context) return;

    const sampleRate = context.sampleRate;
    const frameCount = Math.max(1, Math.floor(sampleRate * seconds));
    const buffer = context.createBuffer(1, frameCount, sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < frameCount; index += 1) {
      data[index] = (Math.random() * 2 - 1) * 0.42;
    }

    const source = context.createBufferSource();
    const gain = context.createGain();
    const filter = context.createBiquadFilter();

    filter.type = "bandpass";
    filter.frequency.value = 1400;
    gain.gain.value = 0.08;
    source.buffer = buffer;
    source.connect(filter).connect(gain).connect(context.destination);
    source.start();
  }

  function toggleMute() {
    state.muted = !state.muted;
    muteButton.textContent = state.muted ? "SOUND OFF" : "SOUND ON";
    muteButton.setAttribute("aria-pressed", String(state.muted));
    if (state.muted && state.audioContext) {
      state.audioContext.suspend();
    }
  }

  function handleRouteKeydown(event) {
    if (state.activeView !== "manual") return;

    if (state.lockDialog) {
      if (event.key === "Escape") {
        event.preventDefault();
        closeLockDialog();
      } else if (event.key === "Tab") {
        const buttons = [...state.lockDialog.querySelectorAll("button")];
        const idx = buttons.indexOf(document.activeElement);
        event.preventDefault();
        buttons[(idx + (event.shiftKey ? buttons.length - 1 : 1)) % buttons.length].focus();
      }
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      if (state.activeNodeId) {
        state.activeNodeId = "";
        renderRoute(state.route);
        return;
      }
      if (state.route !== ROUTES.menu) goBack();
      return;
    }

    const b3Info = state.route.startsWith("#/stage3/b3/") ? getStage3RouteInfo(state.route) : null;
    if (b3Info && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      const target = getStage3B3Neighbor(b3Info.docId, b3Info.page, event.key === "ArrowRight" ? 1 : -1);
      event.preventDefault();
      if (target) navigate(target);
      return;
    }

    const stage4Info = state.route.startsWith("#/stage4/") ? getStage4RouteInfo(state.route) : null;
    if (stage4Info && stage4Info.room && stage4Info.room.items && stage4Info.room.items.length > 1 && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      const nextNo = stage4Info.itemNo + (event.key === "ArrowRight" ? 1 : -1);
      event.preventDefault();
      if (nextNo >= 1 && nextNo <= stage4Info.room.items.length) navigate(ROUTES.stage4Room(stage4Info.room.id, nextNo));
      return;
    }

    if (state.route.startsWith("#/menu/") && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      const page = Number(state.route.split("/")[2]);
      const nextPage = page + (event.key === "ArrowRight" ? 1 : -1);
      event.preventDefault();
      if (nextPage >= 1 && nextPage <= getMenuPageCount()) navigate(ROUTES.menuPage(nextPage), { replace: true });
      return;
    }

    if (state.route === ROUTES.stage1Intro && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      const pageCount = getStage1().intro.pages.length;
      state.stage1IntroPage = clamp(state.stage1IntroPage + (event.key === "ArrowRight" ? 1 : -1), 0, pageCount - 1);
      event.preventDefault();
      renderRoute(state.route);
      return;
    }

    if (state.route === ROUTES.stage1Diagram && state.diagramMode === "tour" && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      const stepCount = getStage1().diagram.tourSteps.length;
      state.diagramStep = clamp(state.diagramStep + (event.key === "ArrowRight" ? 1 : -1), 0, stepCount - 1);
      event.preventDefault();
      renderRoute(state.route);
      return;
    }

    if (state.route.startsWith("#/stage2/contracts/") && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      navigateStage2ByOffset(event.key === "ArrowRight" ? 1 : -1);
      return;
    }

    if (!["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"].includes(event.key)) return;
    const controls = Array.from(appViewShell.querySelectorAll("[data-keynav]:not(:disabled)"));
    if (controls.length < 2) return;

    const direction = event.key === "ArrowRight" || event.key === "ArrowDown" ? 1 : -1;
    const currentIndex = Math.max(0, controls.indexOf(document.activeElement));
    const next = controls[(currentIndex + direction + controls.length) % controls.length];
    event.preventDefault();
    next.focus({ preventScroll: true });
  }

  startButton.addEventListener("click", openIdentityScreen);
  identityForm.addEventListener("submit", verifyIdentity);
  muteButton.addEventListener("click", toggleMute);
  rebootButton.addEventListener("click", bootSequence);

  window.addEventListener("popstate", (event) => {
    if (!state.unlocked) return;
    const marker = event.state && event.state.hsb;
    if (state.lockDialog && marker !== "modal") {
      removeLockDialog();
      return;
    }
    if (marker !== "base") return;
    const parent = getParentRoute(state.route);
    const target = parent || state.route || ROUTES.menu;
    window.history.pushState({ hsb: "app" }, "", target);
    state.route = "";
    renderRoute(target);
    if (!parent) openLockDialog();
  });

  window.addEventListener("hashchange", () => {
    if (!state.unlocked) return;
    const target = getValidRoute(window.location.hash) || ROUTES.menu;
    if (target !== window.location.hash) {
      window.location.replace(target);
      return;
    }
    if (state.routeHistory[state.routeHistory.length - 1] === target) {
      state.routeHistory.pop();
    }
    renderRoute(target);
  });

  document.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      if (state.activeView === "boot" && state.startReady) {
        event.preventDefault();
        openIdentityScreen();
      }
    }
    handleRouteKeydown(event);
  });

  document.addEventListener("click", (event) => {
    if (event.target === muteButton || event.target === rebootButton) return;
    if (state.activeView === "boot" && state.startReady) {
      openIdentityScreen();
    }
  });

  bootSequence();
})();
