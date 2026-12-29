import { parseRules, isReady } from "./parser.mjs";
import { buildPrintJob, printJobManifest, documentsNeedingConversion } from "./print-job.mjs";
import { bluetoothEnvironment, connectBleDevice } from "./bluetooth-printer.mjs";

const $ = (id) => document.getElementById(id);
const colorLabel = { bw: "黑白", color: "彩色" };
const sidesLabel = { single: "单面", double: "双面" };
const MAX_FILES = 8;
let nextFileId = 0;
const state = {
  files: [],
  result: { items: [], issues: [], hasSettings: false },
  quick: null,
  message: "",
  messageKind: "info",
  modelReady: false,
  version: 0,
  printJob: null,
  bluetoothConnection: null,
  bluetoothMessage: "",
};

function element(tag, className, textValue) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (textValue !== undefined) node.textContent = textValue;
  return node;
}

function setMessage(message, kind = "info") {
  state.message = message;
  state.messageKind = kind;
  renderMessages();
}

function showInputMessage(message) {
  const note = $("inputMessage");
  note.textContent = message;
  note.hidden = !message;
}

function showStage(stage) {
  $("inputPanel").hidden = stage !== "input";
  $("reviewPanel").hidden = stage !== "review";
  $("orderPanel").hidden = stage !== "order";
  $("stageLabel").textContent = {
    input: "01 / 描述需求",
    review: "02 / 核对设置",
    order: "03 / 设置完成",
  }[stage];
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function resetResult() {
  state.result = parseRules("", state.files);
  state.quick = null;
  state.printJob = null;
  state.version += 1;
}

function setFiles(files) {
  state.files = files.map((file, index) => ({
    id: file.id ?? `${Date.now()}-${index}`,
    name: file.name,
    source: file.source ?? "local",
    file: file.file ?? null,
  }));
  resetResult();
  showInputMessage("");
  setMessage(state.files.length ? "请逐份核对生成的设置。" : "请先添加文件。", "info");
  render();
}

function renderFileList() {
  const list = $("fileList");
  list.replaceChildren();
  $("fileCount").textContent = `${state.files.length} 份文件`;
  $("filesDetails").hidden = state.files.length === 0;
  if (!state.files.length) {
    return;
  }
  state.files.forEach((file, index) => {
    const row = element("li", "file-row");
    row.append(element("span", "file-number", String(index + 1)));
    const name = element("span", "file-name", file.name);
    name.title = file.name;
    row.append(name);
    const controls = element("div", "file-controls");
    const up = element("button", "small-icon", "↑");
    up.type = "button";
    up.title = `上移${file.name}`;
    up.setAttribute("aria-label", `上移第${index + 1}份文件`);
    up.disabled = index === 0;
    up.addEventListener("click", () => moveFile(index, -1));
    const down = element("button", "small-icon", "↓");
    down.type = "button";
    down.title = `下移${file.name}`;
    down.setAttribute("aria-label", `下移第${index + 1}份文件`);
    down.disabled = index === state.files.length - 1;
    down.addEventListener("click", () => moveFile(index, 1));
    const remove = element("button", "small-icon", "×");
    remove.type = "button";
    remove.title = `移除${file.name}`;
    remove.setAttribute("aria-label", `移除第${index + 1}份文件`);
    remove.addEventListener("click", () => {
      setFiles(state.files.filter((_, i) => i !== index));
      $("requestText").value = "";
    });
    controls.append(up, down, remove);
    row.append(controls);
    list.append(row);
  });
}

function moveFile(index, direction) {
  const next = [...state.files];
  [next[index], next[index + direction]] = [next[index + direction], next[index]];
  setFiles(next);
  $("requestText").value = "";
  setMessage("文件顺序已变化，请重新说明要求；“第一份”始终指当前列表的第一份。", "info");
}

function renderMessages() {
  const box = $("messageBox");
  box.replaceChildren();
  if (state.message) box.append(element("div", `message ${state.messageKind}`, state.message));
  for (const issue of state.result.issues) {
    const kind = issue.type === "pickup" ? "info" : "";
    box.append(element("div", `message ${kind}`, issue.message));
  }
  const missing = state.result.items.filter(item => item.sides === null).length;
  if (missing && state.files.length) {
    box.append(element("div", "message", `还有 ${missing} 份文件没有明确单双面，请点选后再确认。`));
  }
}

function makeSegment(item, field, choices) {
  const group = element("div", "setting-group");
  const label = element("label", "", field === "color" ? "打印颜色" : "单双面 · 必须确认");
  group.append(label);
  const segmented = element("div", "segmented");
  segmented.setAttribute("role", "group");
  segmented.setAttribute("aria-label", `${item.name}的${field === "color" ? "颜色" : "单双面"}`);
  for (const [value, textValue] of choices) {
    const button = element("button", item[field] === value ? `chosen ${field === "sides" ? `side-${value}` : ""}` : "", textValue);
    button.type = "button";
    button.setAttribute("aria-pressed", String(item[field] === value));
    button.addEventListener("click", () => updateItem(item.id, field, value));
    segmented.append(button);
  }
  group.append(segmented);
  if (field === "color" && item.origin.color === "default") group.append(element("div", "default-hint", "默认黑白，可修改"));
  return group;
}

function renderReview() {
  const list = $("reviewList");
  list.replaceChildren();
  const ready = state.result.items.filter(item => item.sides !== null).length;
  $("readyCount").textContent = `${ready} / ${state.files.length} 已明确单双面`;
  if (!state.files.length) {
    list.append(element("div", "file-empty", "添加文件后，这里会显示逐份设置。"));
  }
  state.result.items.forEach((item, index) => {
    const card = element("div", `review-card ${item.sides === null ? "missing" : ""}`);
    const head = element("div", "review-card-head");
    head.append(element("span", "file-number", String(index + 1)));
    const name = element("span", "file-name", item.name);
    name.title = item.name;
    head.append(name);
    head.append(element("span", "file-tag", item.sides ? `${colorLabel[item.color]} · ${sidesLabel[item.sides]}` : "待确认"));
    card.append(head);
    const body = element("div", "review-card-body");
    body.append(makeSegment(item, "color", [["bw", "黑白"], ["color", "彩色"]]));
    body.append(makeSegment(item, "sides", [["single", "单面"], ["double", "双面"]]));
    const copies = element("div", "setting-group copies");
    const copyLabel = element("label", "", "份数");
    const copyInput = element("input", "copies-input");
    copyInput.type = "number";
    copyInput.min = "1";
    copyInput.max = "99";
    copyInput.value = String(item.copies);
    copyInput.setAttribute("aria-label", `${item.name}的打印份数`);
    copyInput.addEventListener("change", () => updateItem(item.id, "copies", Number(copyInput.value)));
    copies.append(copyLabel, copyInput);
    if (item.origin.copies === "default") copies.append(element("div", "default-hint", "默认 1 份"));
    body.append(copies);
    card.append(body);
    list.append(card);
  });
  $("confirmButton").disabled = !isReady(state.result);
  document.querySelectorAll("[data-quick]").forEach(button => {
    button.classList.toggle("selected", button.dataset.quick === state.quick);
  });
  renderMessages();
}

function render() {
  renderFileList();
  renderReview();
}

function updateItem(id, field, value) {
  const item = state.result.items.find(entry => entry.id === id);
  if (!item) return;
  if (field === "copies" && (!Number.isInteger(value) || value < 1 || value > 99)) {
    setMessage("份数需是 1 到 99 之间的整数。", "info");
    renderReview();
    return;
  }
  item[field] = value;
  item.origin[field] = "manual";
  state.quick = null;
  state.result.issues = state.result.issues.filter(issue => !["conflict", "reference", "range"].includes(issue.type));
  state.version += 1;
  setMessage("设置已更新。请核对所有文件后确认。", "info");
  renderReview();
}

function setQuick(kind) {
  if (!state.files.length) return showInputMessage("请先添加文件。");
  resetResult();
  state.quick = kind;
  $("requestText").value = "";
  for (const item of state.result.items) {
    item.sides = kind === "separate" ? null : kind;
    item.origin.sides = kind === "separate" ? "missing" : "quick";
  }
  setMessage(kind === "separate" ? "请在下方逐份选择单双面。" : `已对所有文件设置${sidesLabel[kind]}，仍可单独修改某一份。`, kind === "separate" ? "info" : "success");
  renderReview();
  showStage("review");
}

function parseRequest() {
  const textValue = $("requestText").value.trim();
  if (!state.files.length) return showInputMessage("请先添加文件。");
  if (!textValue) return showInputMessage("先说一句打印要求，或展开“其他方式？”进行选择。");
  showInputMessage("");
  state.result = parseRules(textValue, state.files);
  state.quick = null;
  state.version += 1;
  const version = state.version;
  setMessage(isReady(state.result)
    ? `已将要求填入 ${state.files.length} 份文件，请逐份核对。`
    : "已提取能确定的设置；请补齐或修正黄色提示。",
    isReady(state.result) ? "success" : "info");
  renderReview();
  showStage("review");
  if (state.modelReady) reviewWithModel(textValue, version);
}

function safeModelObject(response) {
  const start = response.indexOf("{");
  const end = response.lastIndexOf("}");
  if (start < 0 || end < start) return null;
  try { return JSON.parse(response.slice(start, end + 1)); } catch { return null; }
}

async function reviewWithModel(request, version) {
  const status = $("modelStatus");
  status.textContent = "浏览器内置 AI 正在二次核对；当前设置已经可以先检查。";
  let session;
  try {
    session = await window.LanguageModel.create({
      expectedInputs: [{ type: "text", languages: ["zh"] }],
      expectedOutputs: [{ type: "text", languages: ["zh"] }],
    });
    const prompt = `请从中文打印要求中抽取每个文件的打印颜色和单双面。只返回 JSON，不要解释。\n文件顺序：${state.files.map((file, i) => `${i + 1}.${file.name}`).join("；")}\n用户要求：${request}\n输出格式：{"files":[{"index":1,"color":"bw或color或null","sides":"single或double或null"}]}。普通打印=黑白。不要猜未说明的单双面。`;
    const answer = await Promise.race([
      session.prompt(prompt),
      new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 4500)),
    ]);
    if (version !== state.version) return;
    const parsed = safeModelObject(String(answer));
    if (!parsed || !Array.isArray(parsed.files) || parsed.files.length !== state.files.length) throw new Error("invalid model result");
    const differences = [];
    parsed.files.forEach((row, index) => {
      const item = state.result.items[index];
      if (row.index !== index + 1) return;
      if (["bw", "color"].includes(row.color) && item.origin.color === "parsed" && row.color !== item.color) differences.push(`${item.name}的颜色`);
      if (["single", "double"].includes(row.sides) && item.origin.sides === "parsed" && row.sides !== item.sides) differences.push(`${item.name}的单双面`);
    });
    status.textContent = differences.length ? "本机 AI 复核发现不同理解，请人工检查。" : "本机 AI 已完成二次核对；结果仍以你的最终确认准。";
    if (differences.length) {
      state.result.issues.push({ type: "model", message: `本机 AI 对${differences.join("、")}有不同理解，请检查后再确认。` });
      renderMessages();
    }
  } catch {
    if (version === state.version) status.textContent = "本机 AI 此次未完成复核；快速解析结果仍可使用。";
  } finally {
    try { session?.destroy?.(); } catch { /* no cleanup needed */ }
  }
}

async function detectModel() {
  const status = $("modelStatus");
  if (!("LanguageModel" in window)) {
    status.textContent = "当前浏览器不提供内置 AI；使用快速解析，所有设置仍需你确认。";
    return;
  }
  try {
    const availability = await window.LanguageModel.availability({
      expectedInputs: [{ type: "text", languages: ["zh"] }],
      expectedOutputs: [{ type: "text", languages: ["zh"] }],
    });
    state.modelReady = availability === "available";
    status.textContent = state.modelReady
      ? "本机 AI 可用：文字解析后自动二次核对。"
      : "本机 AI 尚未就绪；使用快速解析，所有设置仍需你确认。";
  } catch {
    status.textContent = "本机 AI 不可用；使用快速解析，所有设置仍需你确认。";
  }
}

function openOrder() {
  if (!isReady(state.result)) {
    setMessage("每份文件的单双面都明确后，才能生成模拟订单。", "info");
    return;
  }
  try {
    state.printJob = buildPrintJob(state.files, state.result.items);
  } catch (error) {
    setMessage(error.message, "info");
    return;
  }
  const list = $("orderList");
  list.replaceChildren();
  state.result.items.forEach((item, index) => {
    const row = element("div", "order-row");
    row.append(element("strong", "", `${index + 1}. ${item.name}`));
    row.append(element("span", "", colorLabel[item.color]));
    row.append(element("span", "accent", sidesLabel[item.sides]));
    row.append(element("span", "", `${item.copies} 份`));
    list.append(row);
  });
  renderPrinterStatus();
  showStage("order");
}

function closeOrder() {
  showStage("review");
}

function downloadSummary() {
  const lines = ["页令 · 模拟打印设置清单", "本清单不会触发真实打印或付款。", ""];
  state.result.items.forEach((item, index) => {
    lines.push(`${index + 1}. ${item.name}｜${colorLabel[item.color]}｜${sidesLabel[item.sides]}｜${item.copies} 份`);
  });
  const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "页令-打印设置清单.txt";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function renderPrinterStatus() {
  const job = state.printJob;
  const conversion = job ? documentsNeedingConversion(job) : [];
  $("printJobStatus").textContent = job
    ? `${job.documents.length} 份原始文件已保留在本页；目标纸张为 A4。${conversion.length ? `其中 ${conversion.length} 份非 PDF 文件需要先转换。` : "PDF 文件可进入设备适配阶段。"}`
    : "确认设置后，这里会准备逐份打印任务。";
  const supported = window.isSecureContext && Boolean(navigator.bluetooth?.requestDevice);
  $("bluetoothStatus").textContent = state.bluetoothMessage || bluetoothEnvironment({
    secureContext: window.isSecureContext,
    bluetooth: navigator.bluetooth,
  });
  $("bluetoothButton").disabled = !supported;
  $("bluetoothButton").textContent = state.bluetoothConnection?.server.connected
    ? "断开蓝牙设备" : "选择附近的 BLE 设备";
}

async function toggleBluetoothConnection() {
  if (state.bluetoothConnection?.server.connected) {
    state.bluetoothConnection.server.disconnect();
    state.bluetoothConnection = null;
    state.bluetoothMessage = "蓝牙设备已断开。";
    renderPrinterStatus();
    return;
  }
  const button = $("bluetoothButton");
  button.disabled = true;
  state.bluetoothMessage = "等待选择设备…";
  $("bluetoothStatus").textContent = state.bluetoothMessage;
  try {
    const connection = await connectBleDevice(navigator.bluetooth);
    state.bluetoothConnection = connection;
    connection.device.addEventListener("gattserverdisconnected", () => {
      if (state.bluetoothConnection?.device !== connection.device) return;
      state.bluetoothConnection = null;
      state.bluetoothMessage = "蓝牙设备已断开。";
      renderPrinterStatus();
    });
    state.bluetoothMessage = `已连接 ${connection.device.name || "未命名设备"}；尚未适配打印指令，文件不会发送。`;
  } catch (error) {
    state.bluetoothMessage = error.name === "NotFoundError"
      ? "没有选择设备。"
      : `连接未完成：${error.message || "请检查设备与浏览器支持情况"}`;
  }
  renderPrinterStatus();
}

function downloadJobManifest() {
  if (!state.printJob) return;
  const content = JSON.stringify(printJobManifest(state.printJob), null, 2);
  const url = URL.createObjectURL(new Blob([content], { type: "application/json;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "页令-打印任务配置.json";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function addLocalFiles(fileList) {
  const selected = Array.from(fileList ?? []).filter(file => file?.name);
  if (!selected.length) {
    showInputMessage("没有收到文件。请先把文件保存到设备，再用“添加文件”选择。");
    return;
  }
  const valid = selected.filter(file => file.size > 0);
  const available = Math.max(0, MAX_FILES - state.files.length);
  const incoming = valid.slice(0, available).map(file => ({
    id: `file-${++nextFileId}`, name: file.name, source: "local", file,
  }));
  if (!incoming.length) {
    showInputMessage(available ? "所选文件为空，请换一份文件。" : `最多添加 ${MAX_FILES} 份文件，请先移除一份。`);
    return;
  }
  setFiles([...state.files, ...incoming]);
  $("filesDetails").open = true;
  $("requestText").value = "";
  const skipped = selected.length - incoming.length;
  setMessage(`已添加 ${incoming.length} 份文件，当前共 ${state.files.length} 份。${skipped ? `另有 ${skipped} 份未加入（空文件或超过 ${MAX_FILES} 份上限）。` : ""}文件内容仅留在当前页面。`, skipped ? "info" : "success");
}

function openFilePicker() {
  const picker = $("fileInput");
  try {
    if (typeof picker.showPicker === "function") picker.showPicker();
    else picker.click();
  } catch {
    try { picker.click(); }
    catch { showInputMessage("无法打开文件选择器。请在系统浏览器中打开本页，或从文件管理器拖入文件。"); }
  }
}

function setupFileDrop() {
  const bar = document.querySelector(".files-bar");
  bar.addEventListener("dragover", event => {
    if (!Array.from(event.dataTransfer?.types ?? []).includes("Files")) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "copy";
    bar.classList.add("drag-over");
  });
  bar.addEventListener("dragleave", event => {
    if (!bar.contains(event.relatedTarget)) bar.classList.remove("drag-over");
  });
  bar.addEventListener("drop", event => {
    event.preventDefault();
    bar.classList.remove("drag-over");
    addLocalFiles(event.dataTransfer?.files);
  });
}

function setupSpeech() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  const button = $("micButton");
  if (!Recognition) {
    button.disabled = true;
    button.title = "当前浏览器不支持语音识别，请打字输入";
    $("speechStatus").textContent = "当前浏览器请使用打字输入";
    return;
  }
  const recognition = new Recognition();
  recognition.lang = "zh-CN";
  recognition.continuous = false;
  recognition.interimResults = false;
  let listening = false;
  button.addEventListener("click", () => {
    if (listening) return recognition.stop();
    try { recognition.start(); } catch { $("speechStatus").textContent = "语音未能启动，请打字输入"; }
  });
  recognition.onstart = () => {
    listening = true;
    button.classList.add("listening");
    button.setAttribute("aria-label", "停止语音输入");
    $("speechStatus").textContent = "正在听，请说出打印要求…";
  };
  recognition.onend = () => {
    listening = false;
    button.classList.remove("listening");
    button.setAttribute("aria-label", "开始语音输入");
    $("speechStatus").textContent = "语音已结束，可修改文字再解析";
  };
  recognition.onerror = () => { $("speechStatus").textContent = "语音识别失败，请打字输入"; };
  recognition.onresult = (event) => {
    const transcript = Array.from(event.results).map(result => result[0]?.transcript ?? "").join(" ").trim();
    if (transcript) {
      $("requestText").value = [$("requestText").value.trim(), transcript].filter(Boolean).join("，");
      $("speechStatus").textContent = "已转成文字，请检查后点击解析";
    }
  };
}

$("addFilesButton").addEventListener("click", openFilePicker);
$("fileInput").addEventListener("change", event => {
  if (event.target.files?.length) addLocalFiles(event.target.files);
  event.target.value = "";
});
$("parseButton").addEventListener("click", parseRequest);
$("requestText").addEventListener("keydown", event => {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) parseRequest();
});
document.querySelectorAll("[data-quick]").forEach(button => button.addEventListener("click", () => setQuick(button.dataset.quick)));
document.querySelectorAll("[data-example]").forEach(button => button.addEventListener("click", () => {
  $("requestText").value = button.dataset.example;
  $("requestText").focus();
}));
$("confirmButton").addEventListener("click", openOrder);
$("editRequestButton").addEventListener("click", () => showStage("input"));
$("backButton").addEventListener("click", closeOrder);
$("downloadButton").addEventListener("click", downloadSummary);
$("downloadJobButton").addEventListener("click", downloadJobManifest);
$("bluetoothButton").addEventListener("click", toggleBluetoothConnection);

setupSpeech();
setupFileDrop();
detectModel();
setFiles([]);
showStage("input");

